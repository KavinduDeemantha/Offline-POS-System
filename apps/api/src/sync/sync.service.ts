import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { MovementType, PaymentMethod, PaymentStatus, Prisma, ReturnCondition, SyncEventType, SyncStatus } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { SyncEventDto } from './sync.dto';

type JsonRecord = Record<string, any>;
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value as object).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as JsonRecord)[key])}`).join(',')}}`;
  return JSON.stringify(value);
};
const payloadHash = (payload: unknown) => createHash('sha256').update(canonical(payload)).digest('hex');
export { canonical, payloadHash };
async function withTransactionRetry<T>(operation: () => Promise<T>, maxAttempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      const retryable = error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code);
      if (!retryable || attempt >= maxAttempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 30));
    }
  }
}
const cents = (value: unknown, field: string): number => {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new BadRequestException(`${field} must be a non-negative integer number of cents`);
  return value as number;
};
const decimal = (minor: number) => new Prisma.Decimal(minor).div(100);
const text = (value: unknown, field: string, max = 180): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new BadRequestException(`${field} is invalid`);
  return value;
};
const uuid = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new BadRequestException(`${field} must be a UUID`);
  return value;
};

@Injectable()
export class SyncService {
  constructor(private readonly prisma: PrismaService, private readonly inventory: InventoryService) {}

  async cursor(user: AuthUser) {
    const row = await this.prisma.syncCursor.findUnique({ where: { terminalId: user.terminalId } });
    return { terminalId: user.terminalId, lastSequence: row?.lastSequence ?? 0, lastEventAt: row?.lastEventAt ?? null };
  }

  async push(user: AuthUser, events: SyncEventDto[]) {
    if (!events.length || events.length > 50) throw new BadRequestException('Batch must contain between 1 and 50 events');
    const ordered = [...events].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
    for (const event of ordered) {
      if (event.terminalId !== user.terminalId) throw new BadRequestException('Event terminal does not match the authenticated terminal');
    }
    const results = [];
    for (const event of ordered) results.push(await this.processOne(user, event));
    return { acknowledgements: results };
  }

  private async processOne(user: AuthUser, event: SyncEventDto) {
    const hash = payloadHash({ eventType: event.eventType, terminalId: event.terminalId, sequenceNumber: event.sequenceNumber, schemaVersion: event.schemaVersion, aggregateId: event.aggregateId, occurredAt: event.occurredAt, payload: event.payload });
    try {
      return await withTransactionRetry(() => this.prisma.$transaction(async (tx) => {
        const terminal = await tx.terminal.findFirst({ where: { id: event.terminalId, storeId: user.storeId, active: true } });
        if (!terminal) throw new NotFoundException('Terminal is inactive or unavailable');
        const prior = await tx.syncEvent.findUnique({ where: { terminalId_eventId: { terminalId: terminal.id, eventId: event.eventId } } });
        if (prior) {
          if (prior.payloadHash !== hash) throw new ConflictException('Event ID was already used with a different payload');
          if (!prior.result) throw new ConflictException('Event is still being processed; retry shortly');
          const result = prior.result as JsonRecord;
          return { ...result, status: 'DUPLICATE' as const };
        }

        await tx.syncCursor.upsert({ where: { terminalId: terminal.id }, create: { terminalId: terminal.id, lastSequence: 0 }, update: {} });
        await tx.$queryRaw`SELECT "terminalId" FROM "SyncCursor" WHERE "terminalId" = ${terminal.id}::uuid FOR UPDATE`;
        const cursor = await tx.syncCursor.findUniqueOrThrow({ where: { terminalId: terminal.id } });
        if (event.sequenceNumber !== cursor.lastSequence + 1) throw new ConflictException(`Expected terminal sequence ${cursor.lastSequence + 1}`);
        const log = await tx.syncEvent.create({ data: { terminalId: terminal.id, eventId: event.eventId, eventType: event.eventType, sequenceNumber: event.sequenceNumber, schemaVersion: event.schemaVersion, payloadHash: hash, payload: event.payload as Prisma.InputJsonValue, status: SyncStatus.PROCESSING } });
        const occurredAt = new Date(event.occurredAt);
        if (!Number.isFinite(occurredAt.getTime())) throw new BadRequestException('Occurred timestamp is invalid');
        if (event.eventType === SyncEventType.SALE_COMPLETED) await this.applySale(tx, user, event, occurredAt);
        else if (event.eventType === SyncEventType.RETURN_COMPLETED) await this.applyReturn(tx, user, event, occurredAt);
        else throw new BadRequestException('Unsupported event type');
        const result = { eventId: event.eventId, status: 'SYNCED', aggregateId: event.aggregateId, processedAt: new Date().toISOString() };
        await tx.syncEvent.update({ where: { id: log.id }, data: { status: SyncStatus.PROCESSED, result, processedAt: new Date() } });
        await tx.syncCursor.update({ where: { terminalId: terminal.id }, data: { lastSequence: event.sequenceNumber, lastEventAt: occurredAt } });
        return result;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 8000, timeout: 15000 }));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2002' || error.code === 'P2034')) {
        const prior = await this.prisma.syncEvent.findUnique({ where: { terminalId_eventId: { terminalId: event.terminalId, eventId: event.eventId } } });
        if (prior) {
          if (prior.payloadHash !== hash) throw new ConflictException('Event ID was already used with a different payload');
          if (prior.result) return { ...(prior.result as JsonRecord), status: 'DUPLICATE' as const };
        }
      }
      throw error;
    }
  }

  private async applySale(tx: Prisma.TransactionClient, user: AuthUser, event: SyncEventDto, occurredAt: Date) {
    const p = event.payload as JsonRecord;
    const sale = p.sale as JsonRecord;
    const totals = p.totals as JsonRecord;
    const payment = p.payment as JsonRecord;
    if (!sale || !totals || !payment || !Array.isArray(p.items) || p.items.length < 1 || p.items.length > 200) throw new BadRequestException('Sale payload is incomplete');
    const saleId = uuid(sale.id, 'sale.id');
    const receiptNumber = text(sale.receiptNumber, 'sale.receiptNumber', 80);
    if (saleId !== event.aggregateId || Number(sale.sequenceNumber) !== event.sequenceNumber) throw new BadRequestException('Sale identity and sequence must match the event envelope');
    const cashierId = uuid(sale.cashierId, 'sale.cashierId');
    const cashier = await tx.user.findFirst({ where: { id: cashierId, storeId: user.storeId, active: true } });
    if (!cashier) throw new BadRequestException('Sale cashier is unavailable in this store');
    const subtotal = cents(totals.subtotalCents, 'subtotalCents');
    const discount = cents(totals.discountCents, 'discountCents');
    const tax = cents(totals.taxCents, 'taxCents');
    const total = cents(totals.grandTotalCents, 'grandTotalCents');
    let subtotalCheck = 0; let discountCheck = 0; let taxCheck = 0; let totalCheck = 0;
    const itemData = [];
    for (const raw of p.items as JsonRecord[]) {
      const variantId = uuid(raw.variantId, 'item.variantId');
      const quantity = raw.quantity;
      if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 10000) throw new BadRequestException('Item quantity is invalid');
      const unit = cents(raw.unitPriceCents, 'unitPriceCents');
      const lineDiscount = cents(raw.discountCents, 'item.discountCents');
      const lineTax = cents(raw.taxCents, 'item.taxCents');
      const lineTotal = cents(raw.lineTotalCents, 'item.lineTotalCents');
      const gross = unit * quantity;
      if (!Number.isSafeInteger(gross) || lineDiscount > gross || lineTotal !== gross - lineDiscount + lineTax) throw new BadRequestException('Sale line calculation is invalid');
      subtotalCheck += gross; discountCheck += lineDiscount; taxCheck += lineTax; totalCheck += lineTotal;
      itemData.push({ id: uuid(raw.id, 'item.id'), variantId, productName: text(raw.productName, 'item.productName'), variantName: text(raw.variantName, 'item.variantName'), sku: text(raw.sku, 'item.sku', 80), quantity, unitPrice: decimal(unit), discount: decimal(lineDiscount), tax: decimal(lineTax), lineTotal: decimal(lineTotal) });
    }
    if (subtotal !== subtotalCheck || discount !== discountCheck || tax !== taxCheck || total !== totalCheck) throw new BadRequestException('Sale totals do not match line snapshots');
    if (payment.method !== PaymentMethod.CASH) throw new BadRequestException('Only confirmed cash payments can be synchronized by this MVP');
    const amount = cents(payment.amountCents, 'payment.amountCents');
    const tendered = cents(payment.amountTenderedCents, 'payment.amountTenderedCents');
    const change = cents(payment.changeGivenCents, 'payment.changeGivenCents');
    if (amount !== total || tendered < total || tendered - total !== change) throw new BadRequestException('Cash payment does not match the sale total');

    await tx.sale.create({ data: {
      id: saleId, receiptNumber, storeId: user.storeId, terminalId: event.terminalId, cashierId, sequenceNumber: event.sequenceNumber,
      subtotal: decimal(subtotal), discount: decimal(discount), tax: decimal(tax), grandTotal: decimal(total), paymentStatus: PaymentStatus.PAID, createdAt: occurredAt,
      items: { create: itemData }, payments: { create: { method: PaymentMethod.CASH, amount: decimal(amount), amountTendered: decimal(tendered), changeGiven: decimal(change), confirmedAt: occurredAt } },
    } });
    for (const item of itemData) {
      const movementId = uuid((p.items as JsonRecord[]).find((raw) => raw.id === item.id)?.movementId ?? crypto.randomUUID(), 'movementId');
      await tx.inventoryMovement.create({ data: { id: movementId, storeId: user.storeId, variantId: item.variantId, type: MovementType.SALE, quantityDelta: -item.quantity, sourceRef: saleId, saleItemId: item.id, createdAt: occurredAt } });
      const projection = await tx.storeInventory.upsert({ where: { storeId_variantId: { storeId: user.storeId, variantId: item.variantId } }, create: { storeId: user.storeId, variantId: item.variantId, quantity: -item.quantity }, update: { quantity: { decrement: item.quantity } } });
      await this.inventory.refreshAlert(tx, user.storeId, item.variantId, projection.quantity);
    }
  }

  private async applyReturn(tx: Prisma.TransactionClient, user: AuthUser, event: SyncEventDto, occurredAt: Date) {
    const p = event.payload as JsonRecord;
    const ret = p.return as JsonRecord;
    if (!ret || !Array.isArray(p.items) || !p.items.length || p.items.length > 200) throw new BadRequestException('Return payload is incomplete');
    const returnId = uuid(ret.id, 'return.id');
    if (returnId !== event.aggregateId) throw new BadRequestException('Return ID must match the event aggregate');
    if (ret.refundMethod !== PaymentMethod.CASH || ret.cashHandedBack !== true) throw new BadRequestException('Cash refund must be confirmed before synchronization');
    const saleId = uuid(ret.saleId, 'return.saleId');
    await tx.$queryRaw`SELECT "id" FROM "Sale" WHERE "id" = ${saleId}::uuid AND "storeId" = ${user.storeId}::uuid FOR UPDATE`;
    const sale = await tx.sale.findFirst({ where: { id: saleId, storeId: user.storeId }, include: { items: true } });
    if (!sale) throw new NotFoundException('Original sale not found in this store');
    const cashierId = uuid(ret.cashierId, 'return.cashierId');
    if (!(await tx.user.findFirst({ where: { id: cashierId, storeId: user.storeId, active: true } }))) throw new BadRequestException('Return cashier is unavailable in this store');
    const refund = cents(ret.refundCents, 'return.refundCents');
    let refundCheck = 0;
    const itemData = [];
    if (new Set((p.items as JsonRecord[]).map((item) => item.saleItemId)).size !== (p.items as JsonRecord[]).length) throw new BadRequestException('Return payload must include each original sale line once');
    for (const raw of p.items as JsonRecord[]) {
      const saleItemId = uuid(raw.saleItemId, 'returnItem.saleItemId');
      const original = sale.items.find((item) => item.id === saleItemId);
      if (!original) throw new BadRequestException('Return item is not part of the original sale');
      const quantity = raw.quantity;
      if (!Number.isSafeInteger(quantity) || quantity < 1) throw new BadRequestException('Return quantity is invalid');
      const already = await tx.returnItem.aggregate({ where: { saleItemId }, _sum: { quantity: true } });
      if ((already._sum.quantity ?? 0) + quantity > original.quantity) throw new ConflictException('Returned quantity would exceed the original sale quantity');
      const refundAmount = cents(raw.refundCents, 'returnItem.refundCents');
      const condition = raw.condition;
      if (!Object.values(ReturnCondition).includes(condition as ReturnCondition)) throw new BadRequestException('Return condition is invalid');
      const priorReturns = await tx.returnItem.findMany({ where: { saleItemId } });
      const priorQuantity = priorReturns.reduce((sum, item) => sum + item.quantity, 0);
      const priorRefund = priorReturns.reduce((sum, item) => sum + item.refundAmount.mul(100).toDecimalPlaces(0).toNumber(), 0);
      const cumulativeRefund = original.lineTotal.mul(priorQuantity + quantity).div(original.quantity).mul(100).toDecimalPlaces(0).toNumber();
      if (refundAmount !== cumulativeRefund - priorRefund) throw new BadRequestException('Refund must follow the original sale line rounding');
      refundCheck += refundAmount;
      itemData.push({ id: uuid(raw.id, 'returnItem.id'), saleItemId, variantId: original.variantId, quantity, refundAmount: decimal(refundAmount), condition: condition as ReturnCondition });
    }
    if (refundCheck !== refund) throw new BadRequestException('Return refund total does not match its items');
    const created = await tx.return.create({ data: { id: returnId, receiptNumber: text(ret.receiptNumber, 'return.receiptNumber', 80), saleId, storeId: user.storeId, terminalId: event.terminalId, cashierId, refundAmount: decimal(refund), refundMethod: PaymentMethod.CASH, reason: text(ret.reason, 'return.reason', 300), cashHandedBack: true, createdAt: occurredAt, items: { create: itemData } } });
    for (const item of itemData) {
      if (item.condition !== ReturnCondition.SELLABLE || !item.variantId) continue;
      await tx.inventoryMovement.create({ data: { id: uuid((p.items as JsonRecord[]).find((raw) => raw.id === item.id)?.movementId ?? crypto.randomUUID(), 'movementId'), storeId: user.storeId, variantId: item.variantId, type: MovementType.RETURN, quantityDelta: item.quantity, sourceRef: created.id, returnItemId: item.id, createdAt: occurredAt } });
      const projection = await tx.storeInventory.upsert({ where: { storeId_variantId: { storeId: user.storeId, variantId: item.variantId } }, create: { storeId: user.storeId, variantId: item.variantId, quantity: item.quantity }, update: { quantity: { increment: item.quantity } } });
      await this.inventory.refreshAlert(tx, user.storeId, item.variantId, projection.quantity);
    }
    const returned = await tx.return.aggregate({ where: { saleId }, _sum: { refundAmount: true } });
    await tx.sale.update({ where: { id: saleId }, data: { paymentStatus: (returned._sum.refundAmount ?? new Prisma.Decimal(0)).gte(sale.grandTotal) ? PaymentStatus.REFUNDED : PaymentStatus.PARTIALLY_REFUNDED } });
  }
}

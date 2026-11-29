import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient, RoleCode, SyncEventType, ReturnCondition } from '@prisma/client';
import { ConflictException } from '@nestjs/common';
import { AuthUser } from '../src/auth/auth.types';
import { InventoryService } from '../src/inventory/inventory.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SyncEventDto } from '../src/sync/sync.dto';
import { SyncService } from '../src/sync/sync.service';

const prisma = new PrismaService();
const inventory = new InventoryService(prisma);
const sync = new SyncService(prisma, inventory);

interface Fixture { storeId: string; userId: string; variantId: string; terminals: string[]; users: AuthUser[] }

async function makeFixture(openingStock: number): Promise<Fixture> {
  const store = await prisma.store.create({ data: { code: `TEST-${randomUUID().slice(0, 8)}`, name: 'Sync Integration Store' } });
  const user = await prisma.user.create({ data: { email: `${randomUUID()}@test.invalid`, displayName: 'Integration Cashier', passwordHash: 'not-used', storeId: store.id } });
  const terminalRows = await Promise.all([0, 1].map((index) => prisma.terminal.create({ data: { code: `T${index + 1}`, name: `Test ${index + 1}`, storeId: store.id } })));
  await Promise.all(terminalRows.map((row) => prisma.syncCursor.create({ data: { terminalId: row.id, lastSequence: 0 } })));
  const product = await prisma.product.create({ data: { name: 'Integration Tee' } });
  const variant = await prisma.productVariant.create({ data: { productId: product.id, sku: `SKU-${randomUUID()}`, size: 'M', color: 'Black', retailPrice: new Prisma.Decimal('10.00') } });
  await prisma.storeInventory.create({ data: { storeId: store.id, variantId: variant.id, quantity: openingStock } });
  const authUsers: AuthUser[] = terminalRows.map((terminal) => ({ id: user.id, email: user.email, displayName: user.displayName, storeId: store.id, roles: [RoleCode.CASHIER], terminalId: terminal.id }));
  return { storeId: store.id, userId: user.id, variantId: variant.id, terminals: terminalRows.map((row) => row.id), users: authUsers };
}

function saleEvent(fixture: Fixture, terminalIndex: number, sequenceNumber: number, quantity = 1): SyncEventDto {
  const saleId = randomUUID(); const itemId = randomUUID(); const eventId = randomUUID(); const total = 1000 * quantity;
  return {
    eventId, eventType: SyncEventType.SALE_COMPLETED, terminalId: fixture.terminals[terminalIndex]!, sequenceNumber, schemaVersion: 1, aggregateId: saleId, occurredAt: new Date().toISOString(),
    payload: {
      sale: { id: saleId, receiptNumber: `TEST-${terminalIndex}-${sequenceNumber}-${saleId.slice(0, 8)}`, cashierId: fixture.userId, sequenceNumber },
      totals: { subtotalCents: total, discountCents: 0, taxCents: 0, grandTotalCents: total },
      items: [{ id: itemId, variantId: fixture.variantId, productName: 'Integration Tee', variantName: 'M / Black', sku: 'INTEGRATION', quantity, unitPriceCents: 1000, discountCents: 0, taxCents: 0, lineTotalCents: total }],
      payment: { method: 'CASH', amountCents: total, amountTenderedCents: total, changeGivenCents: 0 },
    },
  };
}

function returnEvent(fixture: Fixture, sale: SyncEventDto, sequenceNumber: number, saleItemId: string, quantity: number, refundCents: number): SyncEventDto {
  const saleData = sale.payload.sale as Record<string, unknown>;
  const returnId = randomUUID();
  return {
    eventId: randomUUID(), eventType: SyncEventType.RETURN_COMPLETED, terminalId: fixture.terminals[0]!, sequenceNumber, schemaVersion: 1, aggregateId: returnId, occurredAt: new Date().toISOString(),
    payload: {
      return: { id: returnId, receiptNumber: `R-${returnId}`, saleId: saleData.id, cashierId: fixture.userId, reason: 'Fit issue', refundMethod: 'CASH', refundCents, cashHandedBack: true },
      items: [{ id: randomUUID(), saleItemId, quantity, refundCents, condition: ReturnCondition.SELLABLE, variantId: fixture.variantId }],
    },
  };
}

async function cleanFixture(fixture: Fixture) {
  await prisma.$transaction(async (tx) => {
    await tx.syncEvent.deleteMany({ where: { terminalId: { in: fixture.terminals } } });
    await tx.inventoryMovement.deleteMany({ where: { storeId: fixture.storeId } });
    await tx.stockAlert.deleteMany({ where: { storeId: fixture.storeId } });
    await tx.returnItem.deleteMany({ where: { return: { storeId: fixture.storeId } } });
    await tx.return.deleteMany({ where: { storeId: fixture.storeId } });
    await tx.payment.deleteMany({ where: { sale: { storeId: fixture.storeId } } });
    await tx.saleItem.deleteMany({ where: { sale: { storeId: fixture.storeId } } });
    await tx.sale.deleteMany({ where: { storeId: fixture.storeId } });
    await tx.storeInventory.deleteMany({ where: { storeId: fixture.storeId } });
    await tx.productVariant.deleteMany({ where: { product: { name: 'Integration Tee' } } });
    await tx.product.deleteMany({ where: { name: 'Integration Tee' } });
    await tx.syncCursor.deleteMany({ where: { terminalId: { in: fixture.terminals } } });
    await tx.user.delete({ where: { id: fixture.userId } });
    await tx.terminal.deleteMany({ where: { id: { in: fixture.terminals } } });
    await tx.store.delete({ where: { id: fixture.storeId } });
  });
}

describe('transactional synchronization integration', () => {
  let fixture: Fixture | undefined;
  beforeAll(async () => prisma.$connect());
  afterAll(async () => prisma.$disconnect());
  afterEach(async () => { if (fixture) { await cleanFixture(fixture); fixture = undefined; } });

  it('acknowledges duplicate events once and rejects a changed payload for the same event ID', async () => {
    fixture = await makeFixture(2);
    const event = saleEvent(fixture, 0, 1);
    const first = await sync.push(fixture.users[0]!, [event]);
    const duplicate = await sync.push(fixture.users[0]!, [event]);
    expect(first.acknowledgements[0]?.status).toBe('SYNCED');
    expect(duplicate.acknowledgements[0]?.status).toBe('DUPLICATE');
    expect(await prisma.sale.count({ where: { storeId: fixture.storeId } })).toBe(1);
    expect(await prisma.inventoryMovement.count({ where: { storeId: fixture.storeId, type: 'SALE' } })).toBe(1);
    const changed = { ...event, payload: { ...event.payload, sale: { ...(event.payload.sale as object), receiptNumber: 'ALTERED' } } };
    await expect(sync.push(fixture.users[0]!, [changed])).rejects.toBeInstanceOf(ConflictException);
  });

  it('preserves disconnected last-unit sales and exposes negative stock', async () => {
    fixture = await makeFixture(1);
    await Promise.all([
      sync.push(fixture.users[0]!, [saleEvent(fixture, 0, 1)]),
      sync.push(fixture.users[1]!, [saleEvent(fixture, 1, 1)]),
    ]);
    const stock = await prisma.storeInventory.findUniqueOrThrow({ where: { storeId_variantId: { storeId: fixture.storeId, variantId: fixture.variantId } } });
    expect(stock.quantity).toBe(-1);
    expect(await prisma.inventoryMovement.count({ where: { storeId: fixture.storeId, type: 'SALE' } })).toBe(2);
    expect(await prisma.stockAlert.findFirst({ where: { storeId: fixture.storeId, variantId: fixture.variantId, kind: 'NEGATIVE', active: true } })).not.toBeNull();
  });

  it('uses original sale line prices and prevents cumulative over-refunds', async () => {
    fixture = await makeFixture(0);
    const sale = saleEvent(fixture, 0, 1, 2);
    await sync.push(fixture.users[0]!, [sale]);
    const item = await prisma.saleItem.findFirstOrThrow({ where: { saleId: sale.aggregateId } });
    const returned = returnEvent(fixture, sale, 2, item.id, 1, 1000);
    await sync.push(fixture.users[0]!, [returned]);
    const overReturn = returnEvent(fixture, sale, 3, item.id, 2, 2000);
    await expect(sync.push(fixture.users[0]!, [overReturn])).rejects.toBeInstanceOf(ConflictException);
    expect(await prisma.return.count({ where: { saleId: sale.aggregateId } })).toBe(1);
    const stock = await prisma.storeInventory.findUniqueOrThrow({ where: { storeId_variantId: { storeId: fixture.storeId, variantId: fixture.variantId } } });
    expect(stock.quantity).toBe(-1);
  });
});

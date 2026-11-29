import type { Totals } from '../domain/money';
import { returnRefundCents } from '../domain/money';
import type { PosDatabase } from './db';
import type { CatalogApiVariant, LocalReturnCondition, OutboxEvent, Session } from './types';

export interface CartLine { variantId: string; productName: string; variantName: string; sku: string; quantity: number; unitPriceCents: number }
const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();

export async function saveSessionMetadata(db: PosDatabase, session: Session) {
  await db.terminalMetadata.put({
    key: 'terminal', terminalId: session.terminal.id, terminalCode: session.terminal.code, terminalName: session.terminal.name,
    storeId: session.store.id, cashierId: session.user.id, cashierName: session.user.displayName,
    sequenceNumber: (await db.terminalMetadata.get('terminal'))?.sequenceNumber ?? 0,
  });
}

export async function replaceCatalog(db: PosDatabase, catalog: CatalogApiVariant[]) {
  const [oldRows, oldVariants, pending] = await Promise.all([db.inventory.toArray(), db.variants.toArray(), db.outbox.where('status').notEqual('SYNCED').toArray()]);
  const localDelta = new Map<string, number>();
  for (const event of pending) {
    const payload = event.payload;
    if (event.eventType === 'SALE_COMPLETED') {
      for (const item of payload.items as Array<{ variantId: string; quantity: number }>) localDelta.set(item.variantId, (localDelta.get(item.variantId) ?? 0) - item.quantity);
    } else if (event.eventType === 'RETURN_COMPLETED') {
      for (const item of payload.items as Array<{ variantId: string; quantity: number; condition: string }>) if (item.condition === 'SELLABLE') localDelta.set(item.variantId, (localDelta.get(item.variantId) ?? 0) + item.quantity);
    }
  }
  const oldById = new Map(oldRows.map((row) => [row.variantId, row]));
  await db.transaction('rw', [db.products, db.variants, db.inventory, db.catalogMetadata], async () => {
    const products = new Map<string, { id: string; name: string; categoryName: string | null; categoryId: null; active: boolean }>();
    const variants = catalog.map((item) => {
      products.set(item.productId, { id: item.productId, name: item.productName, categoryName: item.category, categoryId: null, active: true });
      return { id: item.id, productId: item.productId, productName: item.productName, categoryName: item.category, sku: item.sku, barcode: item.barcode, size: item.size, color: item.color, retailPriceCents: Math.round(Number(item.retailPrice) * 100), costPriceCents: item.costPrice === null ? null : Math.round(Number(item.costPrice) * 100), active: item.active };
    });
    await db.products.bulkPut([...products.values()]);
    const activeIds = new Set(variants.map((row) => row.id));
    await db.variants.bulkPut([...variants, ...oldVariants.filter((row) => !activeIds.has(row.id)).map((row) => ({ ...row, active: false }))]);
    const inventory = catalog.map((item) => {
      const old = oldById.get(item.id);
      const delta = localDelta.get(item.id) ?? 0;
      return { id: item.id, variantId: item.id, sku: item.sku, productName: item.productName, size: item.size, color: item.color, quantity: old && delta !== 0 ? item.stock + delta : item.stock, updatedAt: now() };
    });
    for (const old of oldRows) if (!catalog.some((item) => item.id === old.variantId) && localDelta.has(old.variantId)) inventory.push({ ...old, quantity: old.quantity });
    await db.inventory.bulkPut(inventory);
    await db.catalogMetadata.put({ key: 'catalog', lastSyncedAt: now(), itemCount: catalog.length });
  });
}

export async function commitSale(db: PosDatabase, cart: CartLine[], totals: Totals, tenderedCents: number) {
  if (!cart.length) throw new Error('Add an item before completing the sale');
  if (!Number.isSafeInteger(tenderedCents) || tenderedCents < totals.grandTotalCents) throw new Error('Amount tendered is less than the amount due');
  const eventId = newId(); const saleId = newId(); const occurredAt = now();
  let receiptNumber = '';
  await db.transaction('rw', [db.sales, db.saleItems, db.payments, db.inventory, db.inventoryMovements, db.outbox, db.terminalMetadata], async () => {
    const terminal = await db.terminalMetadata.get('terminal');
    if (!terminal) throw new Error('Terminal setup is missing. Sign in while online first.');
    const sequenceNumber = terminal.sequenceNumber + 1;
    receiptNumber = `${terminal.terminalCode}-${String(sequenceNumber).padStart(8, '0')}`;
    const sale = { id: saleId, receiptNumber, storeId: terminal.storeId, terminalId: terminal.terminalId, terminalCode: terminal.terminalCode, cashierId: terminal.cashierId, cashierName: terminal.cashierName, sequenceNumber, subtotalCents: totals.subtotalCents, discountCents: totals.discountCents, taxCents: totals.taxCents, grandTotalCents: totals.grandTotalCents, paymentStatus: 'PAID' as const, createdAt: occurredAt };
    const itemRecords = totals.lines.map((line) => ({ id: newId(), saleId, variantId: line.variantId, productName: line.productName, variantName: line.variantName, sku: line.sku, quantity: line.quantity, unitPriceCents: line.unitPriceCents, discountCents: line.discountCents, taxCents: line.taxCents, lineTotalCents: line.lineTotalCents }));
    const payment = { id: newId(), saleId, method: 'CASH' as const, amountCents: totals.grandTotalCents, amountTenderedCents: tenderedCents, changeGivenCents: tenderedCents - totals.grandTotalCents, createdAt: occurredAt };
    const event: OutboxEvent = { eventId, eventType: 'SALE_COMPLETED', terminalId: terminal.terminalId, sequenceNumber, schemaVersion: 1, aggregateId: saleId, occurredAt, payload: { sale: { id: saleId, receiptNumber, cashierId: terminal.cashierId, sequenceNumber }, totals: { subtotalCents: totals.subtotalCents, discountCents: totals.discountCents, taxCents: totals.taxCents, grandTotalCents: totals.grandTotalCents }, items: itemRecords.map((item) => ({ ...item, movementId: newId() })), payment: { method: 'CASH', amountCents: payment.amountCents, amountTenderedCents: payment.amountTenderedCents, changeGivenCents: payment.changeGivenCents } }, status: 'PENDING', attemptCount: 0, nextAttemptAt: Date.now(), leaseUntil: null, lastError: null, syncedAt: null };
    await db.sales.add(sale);
    await db.saleItems.bulkAdd(itemRecords);
    await db.payments.add(payment);
    for (const item of itemRecords) {
      const stock = await db.inventory.get(item.variantId);
      if (stock) await db.inventory.update(item.variantId, { quantity: stock.quantity - item.quantity, updatedAt: occurredAt });
      else await db.inventory.add({ id: item.variantId, variantId: item.variantId, sku: item.sku, productName: item.productName, size: item.variantName.split('/')[0]?.trim() ?? '', color: item.variantName.split('/')[1]?.trim() ?? '', quantity: -item.quantity, updatedAt: occurredAt });
      await db.inventoryMovements.add({ id: newId(), variantId: item.variantId, type: 'SALE', quantityDelta: -item.quantity, reference: saleId, createdAt: occurredAt });
    }
    await db.outbox.add(event);
    await db.terminalMetadata.update('terminal', { sequenceNumber });
  });
  return db.sales.get(saleId);
}

export interface ReturnSelection { saleItemId: string; quantity: number; condition: LocalReturnCondition }
export async function commitCashReturn(db: PosDatabase, saleId: string, selections: ReturnSelection[], reason: string, cashHandedBack: boolean) {
  if (!reason.trim()) throw new Error('Add a return reason');
  if (!cashHandedBack) throw new Error('Confirm that cash was handed back before completing the return');
  if (!selections.length) throw new Error('Select at least one item');
  const eventId = newId(); const returnId = newId(); const occurredAt = now(); let receiptNumber = '';
  if (new Set(selections.map((selection) => selection.saleItemId)).size !== selections.length) throw new Error('Choose each sale line once and combine its quantity');
  await db.transaction('rw', [db.sales, db.saleItems, db.returns, db.returnItems, db.inventory, db.inventoryMovements, db.outbox, db.terminalMetadata], async () => {
    const terminal = await db.terminalMetadata.get('terminal');
    const sale = await db.sales.get(saleId);
    if (!terminal || !sale || sale.storeId !== terminal.storeId) throw new Error('Original receipt is not available on this terminal');
    const sequenceNumber = terminal.sequenceNumber + 1;
    receiptNumber = `R-${terminal.terminalCode}-${String(sequenceNumber).padStart(8, '0')}`;
    let refundCents = 0;
    const itemEvents = [];
    for (const selection of selections) {
      const original = await db.saleItems.get(selection.saleItemId);
      if (!original || original.saleId !== saleId) throw new Error('Return item does not belong to this receipt');
      if (!Number.isSafeInteger(selection.quantity) || selection.quantity < 1) throw new Error('Return quantity must be a positive whole number');
      const previousReturns = await db.returnItems.where('saleItemId').equals(original.id).toArray();
      const returnedQuantity = previousReturns.reduce((sum, item) => sum + item.quantity, 0);
      const refundedCents = previousReturns.reduce((sum, item) => sum + item.refundCents, 0);
      const amount = returnRefundCents(original.lineTotalCents, original.quantity, returnedQuantity, refundedCents, selection.quantity);
      refundCents += amount;
      const id = newId();
      itemEvents.push({ id, saleItemId: original.id, variantId: original.variantId, quantity: selection.quantity, refundCents: amount, condition: selection.condition, movementId: newId() });
    }
    const returnRecord = { id: returnId, receiptNumber, saleId, cashierId: terminal.cashierId, cashierName: terminal.cashierName, terminalId: terminal.terminalId, reason: reason.trim(), refundCents, cashHandedBack: true as const, createdAt: occurredAt };
    await db.returns.add(returnRecord);
    await db.returnItems.bulkAdd(itemEvents.map(({ movementId: _movementId, ...item }) => ({ ...item, returnId })));
    for (const item of itemEvents) {
      if (item.condition !== 'SELLABLE') continue;
      const inventory = await db.inventory.get(item.variantId);
      if (inventory) await db.inventory.update(item.variantId, { quantity: inventory.quantity + item.quantity, updatedAt: occurredAt });
      else throw new Error('Inventory snapshot is missing for a sellable return');
      await db.inventoryMovements.add({ id: item.movementId, variantId: item.variantId, type: 'RETURN', quantityDelta: item.quantity, reference: returnId, createdAt: occurredAt });
    }
    const event: OutboxEvent = { eventId, eventType: 'RETURN_COMPLETED', terminalId: terminal.terminalId, sequenceNumber, schemaVersion: 1, aggregateId: returnId, occurredAt, payload: { return: { id: returnId, receiptNumber, saleId, cashierId: terminal.cashierId, reason: returnRecord.reason, refundMethod: 'CASH', refundCents, cashHandedBack: true }, items: itemEvents.map(({ movementId, ...item }) => ({ ...item, id: item.id, movementId })) }, status: 'PENDING', attemptCount: 0, nextAttemptAt: Date.now(), leaseUntil: null, lastError: null, syncedAt: null };
    await db.outbox.add(event);
    const saleLines = await db.saleItems.where('saleId').equals(saleId).toArray();
    let totalRefunded = 0;
    for (const saleLine of saleLines) totalRefunded += (await db.returnItems.where('saleItemId').equals(saleLine.id).toArray()).reduce((sum, item) => sum + item.refundCents, 0);
    await db.sales.update(saleId, { paymentStatus: totalRefunded >= sale.grandTotalCents ? 'REFUNDED' : totalRefunded > 0 ? 'PARTIALLY_REFUNDED' : 'PAID' });
    await db.terminalMetadata.update('terminal', { sequenceNumber });
  });
  return db.returns.get(returnId);
}


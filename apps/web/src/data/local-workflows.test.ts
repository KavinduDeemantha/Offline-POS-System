import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PosDatabase } from './db';
import { commitCashReturn, commitSale, type CartLine } from './local-workflows';
import { calculateTotals } from '../domain/money';

const terminalId = '10000000-0000-4000-8000-000000000099';
let db: PosDatabase;
let idCounter = 1;
const makeId = () => `20000000-0000-4000-8000-${String(idCounter++).padStart(12, '0')}`;
const cart: CartLine[] = [{ variantId: '30000000-0000-4000-8000-000000000001', productName: 'Everyday Tee', variantName: 'M / Navy', sku: 'TEE-M', quantity: 1, unitPriceCents: 2490 }];
const totals = calculateTotals(cart.map((item) => ({ id: item.variantId, ...item })), { kind: 'FIXED', cents: 0 }, 0);

beforeEach(async () => {
  idCounter = 1;
  vi.spyOn(globalThis.crypto, 'randomUUID').mockImplementation(makeId as Crypto['randomUUID']);
  db = new PosDatabase(terminalId); await db.open();
  await db.terminalMetadata.add({ key: 'terminal', terminalId, terminalCode: 'T01', terminalName: 'Front Counter', storeId: '40000000-0000-4000-8000-000000000001', cashierId: '50000000-0000-4000-8000-000000000001', cashierName: 'Test Cashier', sequenceNumber: 0 });
  await db.variants.add({ id: cart[0]!.variantId, productId: '60000000-0000-4000-8000-000000000001', productName: 'Everyday Tee', categoryName: 'Basics', sku: 'TEE-M', barcode: '200000000002', size: 'M', color: 'Navy', retailPriceCents: 2490, costPriceCents: 1100, active: true });
  await db.inventory.add({ id: cart[0]!.variantId, variantId: cart[0]!.variantId, sku: 'TEE-M', productName: 'Everyday Tee', size: 'M', color: 'Navy', quantity: 3, updatedAt: new Date().toISOString() });
});

afterEach(async () => {
  vi.restoreAllMocks(); await db.close(); await db.delete();
});

describe('local IndexedDB transactions', () => {
  it('commits a paid sale and outbox atomically, then keeps both after reopening', async () => {
    const sale = await commitSale(db, cart, totals, totals.grandTotalCents);
    expect(sale?.receiptNumber).toBe('T01-00000001');
    expect(await db.saleItems.where('saleId').equals(sale!.id).count()).toBe(1);
    expect(await db.payments.where('saleId').equals(sale!.id).count()).toBe(1);
    expect((await db.inventory.get(cart[0]!.variantId))?.quantity).toBe(2);
    expect((await db.outbox.toArray())[0]).toMatchObject({ aggregateId: sale!.id, sequenceNumber: 1, status: 'PENDING' });
    await db.close();
    const reopened = new PosDatabase(terminalId); await reopened.open();
    expect((await reopened.sales.get(sale!.id))?.receiptNumber).toBe(sale!.receiptNumber);
    expect(await reopened.outbox.count()).toBe(1);
    await reopened.close();
  });

  it('rolls back sale, payment, inventory, sequence and outbox if the event write fails', async () => {
    const failWrite = () => { throw new Error('storage write failed'); };
    db.outbox.hook('creating').subscribe(failWrite);
    await expect(commitSale(db, cart, totals, totals.grandTotalCents)).rejects.toThrow('storage write failed');
    db.outbox.hook('creating').unsubscribe(failWrite);
    expect(await db.sales.count()).toBe(0);
    expect(await db.saleItems.count()).toBe(0);
    expect(await db.payments.count()).toBe(0);
    expect(await db.inventoryMovements.count()).toBe(0);
    expect((await db.inventory.get(cart[0]!.variantId))?.quantity).toBe(3);
    expect((await db.terminalMetadata.get('terminal'))?.sequenceNumber).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  });

  it('rejects an insufficient cash tender before a local commit', async () => {
    await expect(commitSale(db, cart, totals, totals.grandTotalCents - 1)).rejects.toThrow('Amount tendered');
    expect(await db.sales.count()).toBe(0);
  });

  it('rejects returning more units than the original receipt sold', async () => {
    const sale = await commitSale(db, cart, totals, totals.grandTotalCents);
    const saleItem = await db.saleItems.where('saleId').equals(sale!.id).first();
    await expect(commitCashReturn(db, sale!.id, [{ saleItemId: saleItem!.id, quantity: 2, condition: 'SELLABLE' }], 'Too large', true)).rejects.toThrow('Return quantity exceeds');
    expect(await db.returns.count()).toBe(0);
    expect((await db.inventory.get(cart[0]!.variantId))?.quantity).toBe(2);
  });
});

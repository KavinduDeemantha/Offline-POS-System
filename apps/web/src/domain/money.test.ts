import { describe, expect, it } from 'vitest';
import { calculateTotals, returnRefundCents } from './money';

describe('money calculations', () => {
  const lines = [{ id: 'a', variantId: 'v1', productName: 'Tee', variantName: 'M / Navy', sku: 'TEE-M', quantity: 2, unitPriceCents: 2490 }];
  it('uses integer cents for discount and tax calculations', () => {
    expect(calculateTotals(lines, { kind: 'PERCENT', basisPoints: 1000 }, 800)).toMatchObject({ subtotalCents: 4980, discountCents: 498, taxCents: 359, grandTotalCents: 4841 });
  });
  it('caps fixed discounts at subtotal and prevents negative totals', () => {
    expect(calculateTotals(lines, { kind: 'FIXED', cents: 9000 }).grandTotalCents).toBe(0);
  });
  it('allocates a partial return from the original line total without exceeding it', () => {
    const amounts: number[] = []; let returned = 0; let refunded = 0;
    for (let index = 0; index < 3; index += 1) { const amount = returnRefundCents(5, 3, returned, refunded, 1); amounts.push(amount); returned += 1; refunded += amount; }
    expect(amounts.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(5);
  });
});

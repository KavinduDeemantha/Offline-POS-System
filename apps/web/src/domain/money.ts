export type Discount = { kind: 'PERCENT'; basisPoints: number } | { kind: 'FIXED'; cents: number };
export interface PricedLine {
  id: string;
  variantId: string;
  productName: string;
  variantName: string;
  sku: string;
  quantity: number;
  unitPriceCents: number;
}
export interface CalculatedLine extends PricedLine {
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  lineTotalCents: number;
}
export interface Totals { subtotalCents: number; discountCents: number; taxCents: number; grandTotalCents: number; lines: CalculatedLine[] }

const roundRatio = (numerator: number, denominator: number) => Math.floor((numerator + Math.floor(denominator / 2)) / denominator);

function allocateProportionally(total: number, weights: number[]): number[] {
  if (total <= 0 || weights.length === 0) return weights.map(() => 0);
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 0);
  const portions = weights.map((weight, index) => {
    const exact = total * weight;
    return { index, amount: Math.floor(exact / sum), remainder: exact % sum };
  });
  let remainder = total - portions.reduce((sumAmount, part) => sumAmount + part.amount, 0);
  for (const part of portions.slice().sort((a, b) => b.remainder - a.remainder || a.index - b.index)) {
    if (remainder <= 0) break;
    part.amount += 1; remainder -= 1;
  }
  return portions.sort((a, b) => a.index - b.index).map((part) => part.amount);
}

export function calculateTotals(lines: PricedLine[], discount: Discount, taxRateBasisPoints = 0): Totals {
  if (!Number.isSafeInteger(taxRateBasisPoints) || taxRateBasisPoints < 0 || taxRateBasisPoints > 10000) throw new Error('Tax rate is outside the supported range');
  for (const line of lines) {
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) throw new Error('Quantity must be a positive whole number');
    if (!Number.isSafeInteger(line.unitPriceCents) || line.unitPriceCents < 0) throw new Error('Price must be a non-negative amount in cents');
  }
  const subtotals = lines.map((line) => line.quantity * line.unitPriceCents);
  const subtotalCents = subtotals.reduce((sum, cents) => sum + cents, 0);
  let discountCents = discount.kind === 'PERCENT'
    ? roundRatio(subtotalCents * discount.basisPoints, 10000)
    : discount.cents;
  if (!Number.isSafeInteger(discountCents) || discountCents < 0) throw new Error('Discount is invalid');
  discountCents = Math.min(discountCents, subtotalCents);
  const allocated = allocateProportionally(discountCents, subtotals);
  const calculated = lines.map((line, index) => {
    const lineSubtotal = subtotals[index]!;
    const lineDiscount = allocated[index]!;
    const taxableCents = lineSubtotal - lineDiscount;
    const taxCents = roundRatio(taxableCents * taxRateBasisPoints, 10000);
    return { ...line, subtotalCents: lineSubtotal, discountCents: lineDiscount, taxCents, lineTotalCents: taxableCents + taxCents };
  });
  const taxCents = calculated.reduce((sum, line) => sum + line.taxCents, 0);
  return { subtotalCents, discountCents, taxCents, grandTotalCents: subtotalCents - discountCents + taxCents, lines: calculated };
}

export function returnRefundCents(lineTotalCents: number, soldQuantity: number, alreadyReturnedQuantity: number, alreadyRefundedCents: number, requestedQuantity: number): number {
  if (![lineTotalCents, soldQuantity, alreadyReturnedQuantity, alreadyRefundedCents, requestedQuantity].every(Number.isSafeInteger)) throw new Error('Return values must be whole numbers');
  if (lineTotalCents < 0 || soldQuantity < 1 || alreadyReturnedQuantity < 0 || requestedQuantity < 1 || alreadyReturnedQuantity + requestedQuantity > soldQuantity) throw new Error('Return quantity exceeds the sale');
  const cumulativeTarget = roundRatio(lineTotalCents * (alreadyReturnedQuantity + requestedQuantity), soldQuantity);
  return cumulativeTarget - alreadyRefundedCents;
}

export const formatMoney = (cents: number) => new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR' }).format(cents / 100);
export const parseMoneyToCents = (input: string) => {
  if (!/^\d*(?:\.\d{0,2})?$/.test(input)) throw new Error('Enter an amount with up to two decimal places');
  const [whole = '0', fractional = ''] = input.split('.');
  return Number(whole || '0') * 100 + Number((fractional + '00').slice(0, 2));
};

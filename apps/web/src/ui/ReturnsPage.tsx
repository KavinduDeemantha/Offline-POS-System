import { useMemo, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { formatMoney } from '../domain/money';
import { request } from '../data/api';
import { commitCashReturn, type ReturnSelection } from '../data/local-workflows';
import type { LocalReturnCondition, LocalSale, LocalSaleItem } from '../data/types';
import { useSession } from '../state/session';
import { ErrorMessage, PageHeading, usePosContext } from './common';
import { synchronize } from '../data/sync';

export function ReturnsPage() {
  const { db, session, apiUp } = usePosContext(); const token = useSession((state) => state.session?.accessToken);
  const [receipt, setReceipt] = useState(''); const [sale, setSale] = useState<LocalSale | null>(null); const [items, setItems] = useState<LocalSaleItem[]>([]);
  const [selection, setSelection] = useState<Record<string, { quantity: number; condition: LocalReturnCondition }>>({});
  const [reason, setReason] = useState(''); const [cashConfirmed, setCashConfirmed] = useState(false); const [error, setError] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const priorItems = useLiveQuery(() => db.returnItems.toArray(), [db], []);
  const priorById = useMemo(() => { const result = new Map<string, { quantity: number; cents: number }>(); for (const item of priorItems) { const before = result.get(item.saleItemId) ?? { quantity: 0, cents: 0 }; result.set(item.saleItemId, { quantity: before.quantity + item.quantity, cents: before.cents + item.refundCents }); } return result; }, [priorItems]);

  async function searchReceipt(event: FormEvent) {
    event.preventDefault(); setError(''); setMessage(''); setSale(null); setItems([]);
    try {
      let found = await db.sales.where('receiptNumber').equalsIgnoreCase(receipt.trim()).first();
      let saleItems = found ? await db.saleItems.where('saleId').equals(found.id).toArray() : [];
      if (!found && apiUp) {
        const raw = await request<Record<string, unknown>>(`/sales/receipt/${encodeURIComponent(receipt.trim())}`, {}, session.accessToken);
        const paymentRows = (raw.payments as Array<{ method: string }> | undefined) ?? [];
        if (!paymentRows.some((payment) => payment.method === 'CASH')) throw new Error('Card sale refunds need a connected payment provider.');
        const terminal = raw.terminal as { id: string; code: string }; const cashier = raw.cashier as { id: string; displayName: string };
        found = { id: String(raw.id), receiptNumber: String(raw.receiptNumber), storeId: String(raw.storeId), terminalId: terminal.id, terminalCode: terminal.code, cashierId: cashier.id, cashierName: cashier.displayName, sequenceNumber: Number(raw.sequenceNumber), subtotalCents: Math.round(Number(raw.subtotal) * 100), discountCents: Math.round(Number(raw.discount) * 100), taxCents: Math.round(Number(raw.tax) * 100), grandTotalCents: Math.round(Number(raw.grandTotal) * 100), paymentStatus: raw.paymentStatus as LocalSale['paymentStatus'], createdAt: String(raw.createdAt) };
        saleItems = ((raw.items as Array<Record<string, unknown>>) ?? []).map((item) => ({ id: String(item.id), saleId: found!.id, variantId: String(item.variantId ?? ''), productName: String(item.productName), variantName: String(item.variantName), sku: String(item.sku), quantity: Number(item.quantity), unitPriceCents: Math.round(Number(item.unitPrice) * 100), discountCents: Math.round(Number(item.discount) * 100), taxCents: Math.round(Number(item.tax) * 100), lineTotalCents: Math.round(Number(item.lineTotal) * 100) }));
        await db.transaction('rw', db.sales, db.saleItems, async () => { await db.sales.put(found!); await db.saleItems.bulkPut(saleItems); });
      }
      if (!found) throw new Error('Receipt was not found in this terminal or the connected store.');
      if (saleItems.length === 0) throw new Error('This receipt has no returnable item lines.');
      setSale(found); setItems(saleItems); setSelection(Object.fromEntries(saleItems.map((item) => [item.id, { quantity: 0, condition: 'SELLABLE' as const }])));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not find receipt'); }
  }

  async function submitReturn() {
    if (!sale) return; setBusy(true); setError(''); setMessage('');
    try {
      const chosen: ReturnSelection[] = items.filter((item) => (selection[item.id]?.quantity ?? 0) > 0).map((item) => ({ saleItemId: item.id, quantity: selection[item.id]!.quantity, condition: selection[item.id]!.condition }));
      const record = await commitCashReturn(db, sale.id, chosen, reason, cashConfirmed);
      setMessage(`Return ${record?.receiptNumber} saved. Refund: ${formatMoney(record?.refundCents ?? 0)}.`); setSale(null); setItems([]); setReceipt(''); setReason(''); setCashConfirmed(false);
      if (token) void synchronize(db, token);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save return'); }
    finally { setBusy(false); }
  }

  return <>
    <PageHeading eyebrow="AFTER-SALE CARE" title="Returns" description="Look up the original receipt and refund from its saved item prices." />
    <section className="surface return-search"><form onSubmit={(event) => void searchReceipt(event)}><label htmlFor="return-receipt">Original receipt number</label><div className="form-inline"><input id="return-receipt" value={receipt} onChange={(event) => setReceipt(event.target.value)} placeholder="e.g. T01-00000001" required /><button className="button button-primary" type="submit">Find receipt</button></div></form><ErrorMessage>{error}</ErrorMessage>{message && <div className="success-message">{message}</div>}</section>
    {sale && <section className="surface return-workflow"><div className="section-heading"><div><span className="eyebrow">ORIGINAL SALE</span><h2>{sale.receiptNumber}</h2></div><span className="pill pill-good">{new Date(sale.createdAt).toLocaleString()}</span></div>
      <div className="table-wrap"><table><thead><tr><th>Item</th><th>Sold</th><th>Already returned</th><th>Return qty</th><th>Condition</th></tr></thead><tbody>{items.map((item) => { const prior = priorById.get(item.id) ?? { quantity: 0, cents: 0 }; const remaining = Math.max(0, item.quantity - prior.quantity); return <tr key={item.id}><td><strong>{item.productName}</strong><small className="table-subline">{item.variantName} · {item.sku}</small></td><td>{item.quantity}</td><td>{prior.quantity}</td><td><input aria-label={`Return quantity for ${item.sku}`} className="small-number" type="number" min="0" max={remaining} value={selection[item.id]?.quantity ?? 0} onChange={(event) => setSelection((state) => ({ ...state, [item.id]: { ...(state[item.id] ?? { condition: 'SELLABLE' }), quantity: Math.min(remaining, Math.max(0, Number(event.target.value))) } }))} /></td><td><select aria-label={`Condition for ${item.sku}`} value={selection[item.id]?.condition ?? 'SELLABLE'} onChange={(event) => setSelection((state) => ({ ...state, [item.id]: { ...(state[item.id] ?? { quantity: 0 }), condition: event.target.value as LocalReturnCondition } }))}><option value="SELLABLE">Sellable</option><option value="DAMAGED">Damaged</option><option value="DISPOSED">Disposed</option></select></td></tr>; })}</tbody></table></div>
      <div className="return-bottom"><label>Reason<input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Why is this item being returned?" /></label><label className="check-field"><input type="checkbox" checked={cashConfirmed} onChange={(event) => setCashConfirmed(event.target.checked)} /> I confirm cash has been handed back to the customer.</label><button className="button button-primary" disabled={busy} onClick={() => void submitReturn()}>{busy ? 'Saving return…' : 'Complete cash refund'}</button></div>
    </section>}
  </>;
}

import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { formatMoney } from '../domain/money';
import { request } from '../data/api';
import type { LocalPayment, LocalReturnItem, LocalSale, LocalSaleItem } from '../data/types';
import { PageHeading, usePosContext } from './common';

export function ReceiptPage() {
  const { saleId = '' } = useParams(); const { db, session, apiUp } = usePosContext();
  const sale = useLiveQuery(() => db.sales.get(saleId), [db, saleId]);
  const items = useLiveQuery(() => db.saleItems.where('saleId').equals(saleId).toArray(), [db, saleId], []);
  const payments = useLiveQuery(() => db.payments.where('saleId').equals(saleId).toArray(), [db, saleId], []);
  const returns = useLiveQuery(() => db.returns.where('saleId').equals(saleId).toArray(), [db, saleId], []);
  const returnItems = useLiveQuery(() => db.returnItems.toArray(), [db], []);
  const [remote, setRemote] = useState<Record<string, unknown> | null>(null);
  const returnedQty = new Map<string, number>();
  for (const item of returnItems as LocalReturnItem[]) returnedQty.set(item.saleItemId, (returnedQty.get(item.saleItemId) ?? 0) + item.quantity);
  useEffect(() => { if (!sale && apiUp) void request<Record<string, unknown>>(`/sales/${encodeURIComponent(saleId)}`, {}, session.accessToken).then(setRemote).catch(() => setRemote(null)); }, [sale, apiUp, saleId, session.accessToken]);
  if (!sale && !remote) return <div className="surface receipt-loading">Loading receipt…</div>;
  const localSale = sale as LocalSale | undefined;
  const remoteItems = (remote?.items as Array<Record<string, unknown>> | undefined) ?? [];
  const displayItems: Array<Record<string, unknown>> = localSale ? (items as LocalSaleItem[]).map((item) => ({ ...item, price: item.unitPriceCents, discountValue: item.discountCents, taxValue: item.taxCents, total: item.lineTotalCents, name: item.productName })) : remoteItems.map((item) => ({ ...item, price: Math.round(Number(item.unitPrice) * 100), discountValue: Math.round(Number(item.discount) * 100), taxValue: Math.round(Number(item.tax) * 100), total: Math.round(Number(item.lineTotal) * 100), name: item.productName }));
  const terminalCode = localSale?.terminalCode ?? String((remote?.terminal as { code?: string } | undefined)?.code ?? '');
  const cashier = localSale?.cashierName ?? String((remote?.cashier as { displayName?: string } | undefined)?.displayName ?? '');
  const date = localSale?.createdAt ?? String(remote?.createdAt ?? '');
  const storeName = String((remote?.store as { name?: string } | undefined)?.name ?? 'Darimac Clothing');
  const payment = (payments as LocalPayment[])[0];
  const remotePayment = ((remote?.payments as Array<Record<string, unknown>> | undefined) ?? [])[0];
  const total = localSale?.grandTotalCents ?? Math.round(Number(remote?.grandTotal ?? 0) * 100);
  const subtotal = localSale?.subtotalCents ?? Math.round(Number(remote?.subtotal ?? 0) * 100);
  const discount = localSale?.discountCents ?? Math.round(Number(remote?.discount ?? 0) * 100);
  const tax = localSale?.taxCents ?? Math.round(Number(remote?.tax ?? 0) * 100);
  const receiptNo = localSale?.receiptNumber ?? String(remote?.receiptNumber ?? '');
  const tendered = payment?.amountTenderedCents ?? Math.round(Number(remotePayment?.amountTendered ?? remotePayment?.amount ?? total / 100) * 100);
  const change = payment?.changeGivenCents ?? Math.round(Number(remotePayment?.changeGiven ?? 0) * 100);
  const paymentMethod = payment?.method ?? String(remotePayment?.method ?? 'CASH');
  const printWidth = (width: '58' | '80') => { document.body.dataset.receiptWidth = width; window.print(); window.setTimeout(() => { delete document.body.dataset.receiptWidth; }, 1000); };
  return <>
    <PageHeading eyebrow="COMPLETED SALE" title="Receipt" description={`${receiptNo} · ${new Date(date).toLocaleString()}`} action={<button className="button button-secondary no-print" onClick={() => printWidth('80')}>Print receipt</button>} />
    <div className="receipt-layout">
      <article className="receipt-paper">
        <header className="receipt-brand"><div className="brand-mark">D</div><h2>{storeName}</h2><p>Thank you for shopping with us</p></header>
        <div className="receipt-meta"><span>Receipt <b>{receiptNo}</b></span><span>Terminal <b>{terminalCode}</b></span><span>Cashier <b>{cashier}</b></span><span>Date <b>{new Date(date).toLocaleString()}</b></span></div>
        <div className="receipt-items">{displayItems.map((item) => <div className="receipt-item" key={String(item.id)}><div className="receipt-item-top"><strong>{String(item.name)}</strong><b>{formatMoney(Number(item.total))}</b></div><small>{String(item.variantName)} · ${String(item.sku)}</small><small>{String(item.quantity)} × {formatMoney(Math.round(Number(item.price))) }{Number(item.discountValue) > 0 ? ` · discount ${formatMoney(Math.round(Number(item.discountValue)))}` : ''}</small></div>)}</div>
        <div className="receipt-totals"><div><span>Subtotal</span><span>{formatMoney(subtotal)}</span></div><div><span>Discount</span><span>−{formatMoney(discount)}</span></div><div><span>Tax</span><span>{formatMoney(tax)}</span></div><div className="receipt-grand"><b>Grand total</b><b>{formatMoney(total)}</b></div><div><span>Payment method</span><span>{paymentMethod}</span></div><div><span>Amount tendered</span><span>{formatMoney(tendered)}</span></div><div><span>Change</span><span>{formatMoney(change)}</span></div></div>
        {(returns?.length ?? 0) > 0 && <div className="receipt-return-note">Returns recorded: {returns?.length}</div>}
        <footer>ITEMS SOLD ARE SUBJECT TO STORE RETURN POLICY<br />Have a wonderful day!</footer>
      </article>
      <aside className="receipt-actions surface no-print"><span className="eyebrow">RECEIPT TOOLS</span><h2>Ready to go</h2><p>This receipt is built from the saved sale snapshot. It remains available on this terminal.</p><button className="button button-primary button-wide" onClick={() => printWidth('80')}>Print 80mm receipt</button><button className="button button-secondary button-wide" onClick={() => printWidth('58')}>Print 58mm receipt</button><Link className="button button-quiet button-wide" to="/pos">Start next sale</Link><small>For another roll width, choose the matching print dialog setting.</small></aside>
    </div>
  </>;
}

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { formatMoney } from '../domain/money';
import { request } from '../data/api';
import type { LocalInventoryMovement } from '../data/types';
import { usePosContext } from './common';
import { PageHeading } from './common';

interface MovementApi { id: string; type: string; quantityDelta: number; reason?: string | null; createdAt: string; variant: { sku: string; product: { name: string }; size: string; color: string } }

export function InventoryPage() {
  const { db, session, apiUp, refreshCatalog } = usePosContext(); const rows = useLiveQuery(() => db.inventory.orderBy('quantity').toArray(), [db], []); const localMoves = useLiveQuery(() => db.inventoryMovements.orderBy('createdAt').reverse().toArray(), [db], []);
  const [query, setQuery] = useState(''); const [variantId, setVariantId] = useState(''); const [delta, setDelta] = useState(''); const [reason, setReason] = useState(''); const [error, setError] = useState(''); const [remoteMoves, setRemoteMoves] = useState<MovementApi[]>([]);
  const canAdjust = ['ADMIN', 'MANAGER'].includes(session.user.role);
  const variants = useLiveQuery(() => db.variants.toArray(), [db], []);
  const visible = useMemo(() => rows.filter((row) => `${row.productName} ${row.sku} ${row.size} ${row.color}`.toLowerCase().includes(query.toLowerCase())), [rows, query]);
  useEffect(() => { if (apiUp) void request<MovementApi[]>('/inventory/movements', {}, session.accessToken).then(setRemoteMoves).catch(() => setRemoteMoves([])); }, [apiUp, session.accessToken]);
  async function adjust(event: FormEvent) {
    event.preventDefault(); setError('');
    try { await request('/inventory/adjustments', { method: 'POST', body: JSON.stringify({ variantId, quantityDelta: Number(delta), reason }) }, session.accessToken); setDelta(''); setReason(''); await refreshCatalog(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Adjustment failed'); }
  }
  const movementRows = [...(localMoves as LocalInventoryMovement[]).map((item) => ({ id: item.id, type: item.type, quantityDelta: item.quantityDelta, reason: item.reason ?? '', createdAt: item.createdAt, sku: rows.find((row) => row.variantId === item.variantId)?.sku ?? item.variantId, product: rows.find((row) => row.variantId === item.variantId)?.productName ?? '', local: true })), ...remoteMoves.map((item) => ({ id: item.id, type: item.type, quantityDelta: item.quantityDelta, reason: item.reason ?? '', createdAt: item.createdAt, sku: item.variant.sku, product: item.variant.product.name, local: false }))].slice(0, 50);
  return <>
    <PageHeading eyebrow="STOCK CONTROL" title="Inventory" description="Store balance combines stock snapshots with an append-only movement history." />
    {canAdjust && <section className="surface adjustment-panel"><div><span className="eyebrow">MANAGER ACTION</span><h2>Stock adjustment</h2><p>Adjustments add a new ledger entry and update the store projection.</p></div><form className="adjustment-form" onSubmit={(event) => void adjust(event)}><label>Variant<select value={variantId} onChange={(event) => setVariantId(event.target.value)} required><option value="">Select SKU</option>{variants.map((item) => <option value={item.id} key={item.id}>{item.sku} · {item.productName} · {item.size}/{item.color}</option>)}</select></label><label>Quantity change<input type="number" step="1" value={delta} onChange={(event) => setDelta(event.target.value)} required /></label><label>Reason<input value={reason} onChange={(event) => setReason(event.target.value)} minLength={3} required placeholder="Count correction, damage…" /></label><button className="button button-primary">Record adjustment</button></form>{error && <div className="form-error">{error}</div>}</section>}
    <section className="surface list-surface"><div className="list-toolbar"><div className="search-control compact"><span>⌕</span><input placeholder="Search SKU, product, size or color" value={query} onChange={(event) => setQuery(event.target.value)} /></div><span className="pill pill-neutral">{visible.length} variants</span></div><div className="table-wrap"><table><thead><tr><th>Product / variant</th><th>SKU</th><th>Retail price</th><th>On hand</th><th>Stock state</th></tr></thead><tbody>{visible.map((row) => { const variant = variants.find((item) => item.id === row.variantId); const negative = row.quantity < 0; return <tr key={row.variantId}><td><strong>{row.productName}</strong><small className="table-subline">{row.size} / {row.color}</small></td><td>{row.sku}</td><td>{variant ? formatMoney(variant.retailPriceCents) : '—'}</td><td className={negative ? 'negative-number' : ''}>{row.quantity}</td><td><span className={`pill ${negative ? 'pill-bad' : row.quantity <= 3 ? 'pill-warn' : 'pill-good'}`}>{negative ? 'Negative stock' : row.quantity <= 3 ? 'Low stock' : 'In stock'}</span></td></tr>; })}</tbody></table></div></section>
    <section className="surface list-surface movement-section"><div className="section-heading"><div><span className="eyebrow">AUDIT TRAIL</span><h2>Recent movements</h2></div><span className="pill pill-neutral">{movementRows.length} shown</span></div>{movementRows.length ? <div className="table-wrap"><table><thead><tr><th>When</th><th>SKU</th><th>Movement</th><th>Change</th><th>Reason / source</th></tr></thead><tbody>{movementRows.map((item) => <tr key={`${item.local ? 'local' : 'cloud'}-${item.id}`}><td>{new Date(item.createdAt).toLocaleString()}</td><td>{item.sku}</td><td>{item.type}{item.local ? ' · Local' : ''}</td><td>{item.quantityDelta > 0 ? '+' : ''}{item.quantityDelta}</td><td>{item.reason || item.product || 'Sale/return'}</td></tr>)}</tbody></table></div> : <p className="muted pad-20">No inventory movements recorded yet.</p>}</section>
  </>;
}

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { calculateTotals, formatMoney, parseMoneyToCents, type Discount } from '../domain/money';
import { commitSale } from '../data/local-workflows';
import { synchronize } from '../data/sync';
import type { LocalVariant } from '../data/types';
import { useCart } from '../state/session';
import { PageHeading, usePosContext } from './common';

export async function searchVariants(db: ReturnType<typeof usePosContext>['db'], value: string) {
  const q = value.trim();
  if (!q) return db.variants.toCollection().filter((variant) => variant.active).limit(60).toArray();
  const exact = await db.variants.where('sku').equalsIgnoreCase(q).first() ?? await db.variants.where('barcode').equals(q).first();
  if (exact) return [exact];
  const [sku, barcode, name] = await Promise.all([
    db.variants.where('sku').startsWithIgnoreCase(q).limit(40).toArray(),
    db.variants.where('barcode').startsWith(q).limit(40).toArray(),
    db.variants.where('productName').startsWithIgnoreCase(q).limit(60).toArray(),
  ]);
  const matches = new Map<string, LocalVariant>();
  for (const item of [...sku, ...barcode, ...name]) if (item.active) matches.set(item.id, item);
  if (matches.size < 10 && q.length > 2) for (const item of await db.variants.toArray()) if (item.active && `${item.productName} ${item.sku} ${item.barcode ?? ''}`.toLocaleLowerCase().includes(q.toLocaleLowerCase())) matches.set(item.id, item);
  return [...matches.values()].slice(0, 60);
}

export function PosPage() {
  const { db, session } = usePosContext();
  const navigate = useNavigate();
  const cart = useCart((state) => state.lines); const add = useCart((state) => state.add); const setQuantity = useCart((state) => state.setQuantity); const remove = useCart((state) => state.remove); const clear = useCart((state) => state.clear);
  const [search, setSearch] = useState(''); const [results, setResults] = useState<LocalVariant[]>([]); const [searching, setSearching] = useState(false);
  const [discountKind, setDiscountKind] = useState<'PERCENT' | 'FIXED'>('PERCENT'); const [discountInput, setDiscountInput] = useState('0');
  const [taxBps, setTaxBps] = useState(0); const [tendered, setTendered] = useState(''); const [tenderTouched, setTenderTouched] = useState(false);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const stockRows = useLiveQuery(() => db.inventory.toArray(), [db], []);
  const stock = useMemo(() => new Map(stockRows.map((item) => [item.variantId, item.quantity])), [stockRows]);
  const pricedLines = useMemo(() => cart.map((line) => ({ id: line.variantId, variantId: line.variantId, productName: line.productName, variantName: line.variantName, sku: line.sku, quantity: line.quantity, unitPriceCents: line.unitPriceCents })), [cart]);
  const discount: Discount = discountKind === 'PERCENT' ? { kind: 'PERCENT', basisPoints: Math.min(10000, Math.max(0, Math.round(Number(discountInput || 0) * 100))) } : { kind: 'FIXED', cents: discountInput ? parseMoneyToCents(discountInput) : 0 };
  const totals = useMemo(() => calculateTotals(pricedLines, discount, taxBps), [pricedLines, discountKind, discountInput, taxBps]);

  useEffect(() => { let active = true; void db.catalogMetadata.get('tax-rate-bps').then((row) => { if (active && row) setTaxBps(Number(row.lastSyncedAt) || 0); }); return () => { active = false; }; }, [db]);
  useEffect(() => { const timer = window.setTimeout(() => { setSearching(true); void searchVariants(db, search).then(setResults).finally(() => setSearching(false)); }, 80); return () => window.clearTimeout(timer); }, [db, search]);
  useEffect(() => { if (!tenderTouched) setTendered((totals.grandTotalCents / 100).toFixed(2)); }, [totals.grandTotalCents, tenderTouched]);
  useEffect(() => { searchRef.current?.focus(); }, []);

  function addVariant(variant: LocalVariant) {
    add({ variantId: variant.id, productName: variant.productName, variantName: `${variant.size} / ${variant.color}`, sku: variant.sku, quantity: 1, unitPriceCents: variant.retailPriceCents });
    setSearch(''); setError(''); searchRef.current?.focus();
  }
  async function scanEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault(); const value = search.trim(); if (!value) return;
    const exact = await db.variants.where('sku').equalsIgnoreCase(value).first() ?? await db.variants.where('barcode').equals(value).first();
    if (exact) addVariant(exact); else setError('No offline catalog match. Refresh the catalog while online or check the barcode.');
  }
  async function completeSale() {
    setError(''); setBusy(true);
    try {
      const cents = parseMoneyToCents(tendered || '0');
      const sale = await commitSale(db, cart, totals, cents);
      clear(); setTenderTouched(false);
      if (sale) navigate(`/receipt/${sale.id}`);
      void synchronize(db, session.accessToken);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save the sale'); }
    finally { setBusy(false); }
  }

  return <>
    <PageHeading eyebrow="POINT OF SALE" title="Checkout" description="Search or scan a product, then take cash and print the receipt." action={<span className="pill pill-neutral">{cart.length} {cart.length === 1 ? 'line' : 'lines'}</span>} />
    <div className="pos-grid">
      <section className="pos-catalog surface">
        <div className="search-panel"><label htmlFor="product-search">Find a product</label><div className="search-control"><span>⌕</span><input ref={searchRef} id="product-search" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => void scanEnter(event)} placeholder="Name, SKU or scan barcode" autoComplete="off"/><kbd>↵</kbd></div><small>Barcode scanners work as keyboard input. The field stays ready after each scan.</small></div>
        <div className="result-heading"><span>{search ? `Results for “${search}”` : 'Quick picks'}</span><small>{results.length} shown</small></div>
        <div className="product-results" aria-live="polite">
          {searching ? <div className="loading-state">Searching local catalog…</div> : results.length ? results.map((variant) => <button className="product-result" key={variant.id} onClick={() => addVariant(variant)}>
            <span className="product-swatch">{variant.productName.slice(0, 1)}</span><span className="product-result-info"><strong>{variant.productName}</strong><small>{variant.size} · {variant.color} <i>·</i> {variant.sku}</small></span><span className="result-price">{formatMoney(variant.retailPriceCents)}<small>{stock.get(variant.id) ?? 0} in local stock</small></span><span className="add-mark">＋</span>
          </button>) : <div className="loading-state">{search ? 'No matching variants found in the downloaded catalog.' : 'Download the catalog while online to start selling.'}</div>}
        </div>
      </section>
      <section className="cart-panel surface">
        <div className="cart-heading"><div><span className="eyebrow">CURRENT SALE</span><h2>Cart <span>{cart.length}</span></h2></div>{cart.length > 0 && <button className="text-button danger-text" onClick={clear}>Clear cart</button>}</div>
        <div className="cart-lines">
          {!cart.length ? <div className="cart-empty"><span>＋</span><strong>Your cart is empty</strong><small>Search for a product or scan a barcode to begin.</small></div> : cart.map((line) => <div className="cart-line" key={line.variantId}>
            <div className="cart-line-main"><strong>{line.productName}</strong><small>{line.variantName} · {line.sku}</small><b>{formatMoney(line.unitPriceCents * line.quantity)}</b></div>
            <div className="qty-stepper"><button aria-label={`Decrease ${line.productName}`} onClick={() => setQuantity(line.variantId, line.quantity - 1)}>−</button><span>{line.quantity}</span><button aria-label={`Increase ${line.productName}`} onClick={() => setQuantity(line.variantId, line.quantity + 1)}>＋</button></div>
            <button className="remove-line" aria-label={`Remove ${line.productName}`} onClick={() => remove(line.variantId)}>×</button>
          </div>)}
        </div>
        <div className="sale-controls">
          <div className="discount-row"><label>Discount</label><div className="discount-control"><select value={discountKind} onChange={(event) => setDiscountKind(event.target.value as 'PERCENT' | 'FIXED')} aria-label="Discount type"><option value="PERCENT">%</option><option value="FIXED">LKR</option></select><input value={discountInput} onChange={(event) => setDiscountInput(event.target.value)} inputMode="decimal" aria-label="Discount amount"/><small>{discountKind === 'PERCENT' ? '%' : 'LKR'}</small></div></div>
          <div className="totals-block"><div><span>Subtotal</span><span>{formatMoney(totals.subtotalCents)}</span></div><div><span>Discount</span><span>−{formatMoney(totals.discountCents)}</span></div><div><span>Tax <small>{(taxBps / 100).toFixed(2)}%</small></span><span>{formatMoney(totals.taxCents)}</span></div><div className="grand-total"><strong>Total due</strong><strong>{formatMoney(totals.grandTotalCents)}</strong></div></div>
          <div className="payment-choice"><span>Payment</span><button className="payment-option active"><b>Cash</b><small>Available offline</small></button><button className="payment-option disabled" disabled title="A real payment provider must be configured">Card<small>Provider setup required</small></button></div>
          <label className="tender-label">Cash received<input inputMode="decimal" type="number" min="0" step="0.01" value={tendered} onChange={(event) => { setTendered(event.target.value); setTenderTouched(true); }} /></label>
          <div className="change-row"><span>Change due</span><strong>{formatMoney(Math.max(0, (Number.isFinite(Number(tendered)) ? Math.round(Number(tendered) * 100) : 0) - totals.grandTotalCents))}</strong></div>
          {error && <div className="form-error" role="alert">{error}</div>}
          <button className="button button-primary button-wide checkout-button" onClick={() => void completeSale()} disabled={busy || cart.length === 0 || !tendered || Number(tendered) * 100 < totals.grandTotalCents}>{busy ? 'Saving sale…' : 'Complete cash sale'}<span>→</span></button>
          <small className="commit-note">Saved to this terminal before a receipt is shown.</small>
        </div>
      </section>
    </div>
  </>;
}

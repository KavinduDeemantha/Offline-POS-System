import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatMoney, parseMoneyToCents } from '../domain/money';
import { request } from '../data/api';
import { usePosContext, PageHeading } from './common';

interface Category { id: string; name: string }
interface ProductVariant {
  id: string; sku: string; barcode: string | null; size: string; color: string;
  retailPrice: string | number; costPrice: string | number | null; active: boolean;
}
interface Product {
  id: string; name: string; description: string | null; categoryId: string | null;
  category: Category | null; active: boolean; variants: ProductVariant[];
}
interface ProductPage { items: Product[]; nextCursor: string | null }
type FormMode = 'new-product' | 'edit-product' | 'new-variant' | 'edit-variant' | null;

function toMoney(value: string) { return parseMoneyToCents(value) / 100; }
function priceCents(value: string | number) { return Math.round(Number(value) * 100); }

export function ProductsPage() {
  const { session, refreshCatalog } = usePosContext();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [expandedProductId, setExpandedProductId] = useState<string | null>(null);
  const [mode, setMode] = useState<FormMode>(null);
  const [targetProductId, setTargetProductId] = useState('');
  const [targetVariantId, setTargetVariantId] = useState('');
  const [productName, setProductName] = useState('');
  const [productCategoryId, setProductCategoryId] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [size, setSize] = useState('');
  const [color, setColor] = useState('');
  const [price, setPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const canEdit = ['ADMIN', 'MANAGER'].includes(session.user.role);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ limit: '100' });
      if (query.trim()) params.set('q', query.trim());
      if (categoryFilter) params.set('categoryId', categoryFilter);
      const page = await request<ProductPage>(`/products?${params}`, {}, session.accessToken);
      setProducts(page.items);
      setNextCursor(page.nextCursor);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load products');
    } finally { setLoading(false); }
  }, [categoryFilter, query, session.accessToken]);

  const loadCategories = useCallback(async () => {
    try { setCategories(await request<Category[]>('/categories', {}, session.accessToken)); }
    catch { setCategories([]); }
  }, [session.accessToken]);

  useEffect(() => { void loadProducts(); }, [loadProducts]);
  useEffect(() => { void loadCategories(); }, [loadCategories]);

  function startForm(nextMode: Exclude<FormMode, null>, product?: Product, variant?: ProductVariant) {
    setError(''); setSuccess(''); setMode(nextMode);
    setTargetProductId(product?.id ?? ''); setTargetVariantId(variant?.id ?? '');
    setProductName(product?.name ?? ''); setProductCategoryId(product?.categoryId ?? '');
    setSku(variant?.sku ?? ''); setBarcode(variant?.barcode ?? '');
    setSize(variant?.size ?? ''); setColor(variant?.color ?? '');
    setPrice(variant ? Number(variant.retailPrice).toFixed(2) : '');
    setCostPrice(variant?.costPrice === null || variant?.costPrice === undefined ? '' : Number(variant.costPrice).toFixed(2));
  }

  function closeForm() { setMode(null); setTargetProductId(''); setTargetVariantId(''); }

  async function submitProductForm(event: FormEvent) {
    event.preventDefault();
    if (!mode) return;
    setBusy(true); setError(''); setSuccess('');
    const variantFields = { sku: sku.trim(), barcode: barcode.trim() || undefined, size: size.trim(), color: color.trim(), retailPrice: toMoney(price), ...(costPrice.trim() ? { costPrice: toMoney(costPrice) } : {}) };
    try {
      if (mode === 'new-product') {
        const result = await request<{ product: Product }>('/products/with-variant', {
          method: 'POST', body: JSON.stringify({ name: productName.trim(), categoryId: productCategoryId || undefined, variant: variantFields }),
        }, session.accessToken);
        setExpandedProductId(result.product.id);
        setSuccess(`Product and variant ${sku.trim()} created.`);
      } else if (mode === 'edit-product') {
        await request(`/products/${targetProductId}`, {
          method: 'PATCH', body: JSON.stringify({ name: productName.trim(), categoryId: productCategoryId || null }),
        }, session.accessToken);
        setSuccess('Product details updated.');
      } else if (mode === 'new-variant') {
        await request('/variants', {
          method: 'POST', body: JSON.stringify({ productId: targetProductId, ...variantFields }),
        }, session.accessToken);
        setExpandedProductId(targetProductId);
        setSuccess(`Variant ${sku.trim()} created.`);
      } else {
        await request(`/variants/${targetVariantId}`, {
          method: 'PATCH', body: JSON.stringify({ ...variantFields, barcode: barcode.trim() || null, costPrice: costPrice.trim() ? toMoney(costPrice) : null }),
        }, session.accessToken);
        setSuccess(`Variant ${sku.trim()} updated.`);
      }
      const productId = targetProductId;
      closeForm();
      await refreshCatalog();
      await Promise.all([loadProducts(), loadCategories()]);
      if (productId) setExpandedProductId(productId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save catalog changes');
    } finally { setBusy(false); }
  }

  async function addCategory(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(''); setSuccess('');
    try {
      const category = await request<Category>('/categories', { method: 'POST', body: JSON.stringify({ name: categoryName.trim() }) }, session.accessToken);
      setCategories((current) => [...current.filter((item) => item.id !== category.id), category].sort((a, b) => a.name.localeCompare(b.name)));
      setCategoryName(''); setShowCategoryForm(false); setProductCategoryId(category.id);
      setSuccess(`Category ${category.name} created.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create category'); }
    finally { setBusy(false); }
  }

  async function toggleProduct(product: Product) {
    setBusy(true); setError(''); setSuccess('');
    try {
      await request(`/products/${product.id}`, { method: 'PATCH', body: JSON.stringify({ active: !product.active }) }, session.accessToken);
      setSuccess(product.active ? 'Product archived.' : 'Product restored.');
      await Promise.all([loadProducts(), refreshCatalog()]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update product'); }
    finally { setBusy(false); }
  }

  async function toggleVariant(product: Product, variant: ProductVariant) {
    setBusy(true); setError(''); setSuccess('');
    try {
      await request(`/variants/${variant.id}`, { method: 'PATCH', body: JSON.stringify({ active: !variant.active }) }, session.accessToken);
      setSuccess(variant.active ? `Variant ${variant.sku} archived.` : `Variant ${variant.sku} restored.`);
      setExpandedProductId(product.id);
      await Promise.all([loadProducts(), refreshCatalog()]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update variant'); }
    finally { setBusy(false); }
  }

  async function loadMore() {
    if (!nextCursor) return;
    setBusy(true); setError('');
    try {
      const params = new URLSearchParams({ limit: '100', cursor: nextCursor });
      if (query.trim()) params.set('q', query.trim());
      if (categoryFilter) params.set('categoryId', categoryFilter);
      const page = await request<ProductPage>(`/products?${params}`, {}, session.accessToken);
      setProducts((current) => [...current, ...page.items]); setNextCursor(page.nextCursor);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load more products'); }
    finally { setBusy(false); }
  }

  const formTitle = mode === 'new-product' ? 'Product and first variant' : mode === 'edit-product' ? 'Edit product' : mode === 'new-variant' ? `Add variant to ${productName}` : 'Edit variant';
  const showProductFields = mode === 'new-product' || mode === 'edit-product';
  const showVariantFields = mode === 'new-product' || mode === 'new-variant' || mode === 'edit-variant';

  return <>
    <PageHeading eyebrow="CATALOG" title="Products & variants" description="Manage products, categories, sizes, colors, SKUs, barcodes and prices." action={canEdit ? <div className="catalog-actions"><button className="button button-secondary" onClick={() => setShowCategoryForm((value) => !value)}>Add category</button><button className="button button-primary" onClick={() => startForm('new-product')}>+ Add product</button></div> : undefined} />
    {error && <div className="form-error" role="alert">{error}</div>}
    {success && <div className="success-message" role="status">{success}</div>}
    {showCategoryForm && canEdit && <form className="surface create-form category-create-form" onSubmit={(event) => void addCategory(event)}>
      <label>New category<input value={categoryName} onChange={(event) => setCategoryName(event.target.value)} required maxLength={120} /></label>
      <button className="button button-primary" disabled={busy || !categoryName.trim()}>{busy ? 'Saving...' : 'Save category'}</button>
      <button className="button button-quiet" type="button" onClick={() => setShowCategoryForm(false)}>Cancel</button>
    </form>}
    {mode && <section className="surface create-form">
      <div className="section-heading"><div><span className="eyebrow">CATALOG ITEM</span><h2>{formTitle}</h2></div><button className="icon-button" type="button" onClick={closeForm} aria-label="Close">x</button></div>
      <form onSubmit={(event) => void submitProductForm(event)} className="form-grid">
        {showProductFields && <>
          <label>Product name<input value={productName} onChange={(event) => setProductName(event.target.value)} required maxLength={180} /></label>
          <label>Category<select value={productCategoryId} onChange={(event) => setProductCategoryId(event.target.value)}><option value="">Uncategorized</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        </>}
        {showVariantFields && <>
          <label>SKU<input value={sku} onChange={(event) => setSku(event.target.value)} required maxLength={80} /></label>
          <label>Barcode (optional)<input value={barcode} onChange={(event) => setBarcode(event.target.value)} maxLength={80} /></label>
          <label>Size<input value={size} onChange={(event) => setSize(event.target.value)} required maxLength={40} /></label>
          <label>Color<input value={color} onChange={(event) => setColor(event.target.value)} required maxLength={60} /></label>
          <label>Retail price (LKR)<input inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} required /></label>
          <label>Cost price (optional LKR)<input inputMode="decimal" value={costPrice} onChange={(event) => setCostPrice(event.target.value)} /></label>
        </>}
        <div className="form-span"><button className="button button-primary" disabled={busy}>{busy ? 'Saving...' : mode === 'new-product' ? 'Create product and variant' : mode === 'edit-product' ? 'Save product' : mode === 'new-variant' ? 'Create variant' : 'Save variant'}</button></div>
      </form>
    </section>}
    <section className="surface list-surface">
      <div className="list-toolbar">
        <form className="catalog-search" onSubmit={(event) => { event.preventDefault(); setQuery(searchText); }}>
          <div className="search-control compact"><input aria-label="Search products" placeholder="Search product name" value={searchText} onChange={(event) => setSearchText(event.target.value)} /></div>
          <select aria-label="Filter by category" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option value="">All categories</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
          <button className="button button-secondary">Search</button>
        </form>
        <span className="pill pill-neutral">{products.length} shown</span>
      </div>
      <div className="table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>Variants</th><th>Example SKU</th><th>Price</th><th>Status</th><th></th></tr></thead><tbody>
        {products.map((product) => {
          const first = product.variants[0]; const expanded = expandedProductId === product.id;
          return <FragmentProduct key={product.id} product={product} first={first} expanded={expanded} canEdit={canEdit} busy={busy} onExpand={() => setExpandedProductId(expanded ? null : product.id)} onEdit={() => startForm('edit-product', product)} onAddVariant={() => { setProductName(product.name); startForm('new-variant', product); }} onToggle={() => void toggleProduct(product)} onEditVariant={(variant) => startForm('edit-variant', product, variant)} onToggleVariant={(variant) => void toggleVariant(product, variant)} />;
        })}
        {!products.length && <tr><td colSpan={7}>{loading ? 'Loading products...' : 'No products match this search.'}</td></tr>}
      </tbody></table></div>
      {nextCursor && <button className="button button-secondary load-more" onClick={() => void loadMore()} disabled={busy}>{busy ? 'Loading...' : 'Load more products'}</button>}
    </section>
  </>;
}

function FragmentProduct({ product, first, expanded, canEdit, busy, onExpand, onEdit, onAddVariant, onToggle, onEditVariant, onToggleVariant }: {
  product: Product; first?: ProductVariant; expanded: boolean; canEdit: boolean; busy: boolean;
  onExpand: () => void; onEdit: () => void; onAddVariant: () => void; onToggle: () => void;
  onEditVariant: (variant: ProductVariant) => void; onToggleVariant: (variant: ProductVariant) => void;
}) {
  return <>
    <tr>
      <td><strong>{product.name}</strong></td><td>{product.category?.name ?? 'Uncategorized'}</td>
      <td>{product.variants.length}</td><td>{first?.sku ?? '-'}</td>
      <td>{first ? formatMoney(priceCents(first.retailPrice)) : '-'}</td>
      <td><span className={`pill ${product.active ? 'pill-good' : 'pill-neutral'}`}>{product.active ? 'Active' : 'Archived'}</span></td>
      <td className="align-right"><button className="text-button" onClick={onExpand}>{expanded ? 'Hide variants' : 'Manage variants'}</button>{canEdit && <><button className="text-button" onClick={onEdit}>Edit</button><button className="text-button" onClick={onAddVariant}>Add variant</button><button className="text-button" disabled={busy} onClick={onToggle}>{product.active ? 'Archive' : 'Restore'}</button></>}</td>
    </tr>
    {expanded && <tr><td colSpan={7}><div className="variant-admin-list">{product.variants.map((variant) => <div className="variant-admin-row" key={variant.id}>
      <div><strong>{variant.size} / {variant.color}</strong><small>{variant.barcode ? `Barcode ${variant.barcode}` : 'No barcode'}</small></div>
      <div><strong>{variant.sku}</strong><small>{formatMoney(priceCents(variant.retailPrice))}</small></div>
      <span className={`pill ${variant.active ? 'pill-good' : 'pill-neutral'}`}>{variant.active ? 'Active' : 'Archived'}</span>
      {canEdit && <div className="variant-actions"><button className="text-button" onClick={() => onEditVariant(variant)}>Edit</button><button className="text-button" disabled={busy} onClick={() => onToggleVariant(variant)}>{variant.active ? 'Archive' : 'Restore'}</button></div>}
    </div>)}{!product.variants.length && <span className="muted">No variants found on this product.</span>}</div></td></tr>}
  </>;
}

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { formatMoney } from '../domain/money';
import { request } from '../data/api';
import type { LocalSale } from '../data/types';
import { EmptyState, PageHeading, usePosContext } from './common';

interface DashboardData { todaySales: string; transactionCount: number; recentSales: Array<{ id: string; receiptNumber: string; grandTotal: string; createdAt: string; cashier?: { displayName: string }; terminal?: { code: string } }>; alerts: Array<{ id: string; kind: string; quantity: number }>; sync: Record<string, number>; terminals: Array<{ code: string; active: boolean; lastSequence: number; lastSyncAt: string | null }> }

export function Dashboard() {
  const { db, apiUp, session } = usePosContext();
  const sales = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), [db], []);
  const inventory = useLiveQuery(() => db.inventory.toArray(), [db], []);
  const pending = useLiveQuery(() => db.outbox.where('status').notEqual('SYNCED').count(), [db], 0);
  const [cloud, setCloud] = useState<DashboardData | null>(null);
  useEffect(() => { if (apiUp) void request<DashboardData>('/dashboard', {}, session.accessToken).then(setCloud).catch(() => setCloud(null)); }, [apiUp, session.accessToken]);
  const today = new Date().toISOString().slice(0, 10);
  const localToday = useMemo(() => sales.filter((sale) => sale.createdAt.slice(0, 10) === today), [sales, today]);
  const amount = cloud?.todaySales ? Math.round(Number(cloud.todaySales) * 100) : localToday.reduce((sum, sale) => sum + sale.grandTotalCents, 0);
  const count = cloud?.transactionCount ?? localToday.length;
  const warnings = inventory.filter((row) => row.quantity <= 3).sort((a, b) => a.quantity - b.quantity).slice(0, 6);
  const latest: LocalSale[] = sales.slice(0, 6);
  return <>
    <PageHeading eyebrow="STORE OVERVIEW" title="Good to see you" description={`${session.user.displayName} · ${new Intl.DateTimeFormat('en-LK', { dateStyle: 'full' }).format(new Date())}`} action={<Link to="/pos" className="button button-primary">Start a sale <span>↗</span></Link>} />
    <div className="metric-grid">
      <div className="metric-card"><span>Sales today</span><strong>{formatMoney(amount)}</strong><small>{apiUp ? 'Cloud-confirmed transactions' : 'From this terminal'}</small></div>
      <div className="metric-card"><span>Transactions</span><strong>{count}</strong><small>Completed sales today</small></div>
      <div className="metric-card"><span>Waiting to sync</span><strong>{pending}</strong><small>{pending ? 'Saved on this terminal' : 'All caught up'}</small></div>
      <div className="metric-card"><span>Stock alerts</span><strong>{warnings.length}</strong><small>Low or negative quantity</small></div>
    </div>
    <div className="dashboard-grid">
      <section className="surface"><div className="section-heading"><div><span className="eyebrow">LATEST</span><h2>Recent sales</h2></div><Link to="/sales" className="text-link">View all →</Link></div>
        {latest.length ? <div className="table-wrap"><table><thead><tr><th>Receipt</th><th>Cashier</th><th>Time</th><th className="align-right">Total</th></tr></thead><tbody>{latest.map((sale) => <tr key={sale.id}><td><Link to={`/receipt/${sale.id}`} className="receipt-link">{sale.receiptNumber}</Link></td><td>{sale.cashierName}</td><td>{new Date(sale.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td><td className="align-right">{formatMoney(sale.grandTotalCents)}</td></tr>)}</tbody></table></div> : <EmptyState title="No sales yet today" detail="Completed receipts will appear here." />}
      </section>
      <section className="surface alert-panel"><div className="section-heading"><div><span className="eyebrow">INVENTORY</span><h2>Stock watch</h2></div><Link to="/inventory" className="text-link">Inventory →</Link></div>
        {warnings.length ? <div className="alert-list">{warnings.map((item) => <div className={`alert-row ${item.quantity < 0 ? 'danger' : ''}`} key={item.variantId}><div><strong>{item.productName}</strong><small>{item.sku} · {item.size} / {item.color}</small></div><b>{item.quantity} {item.quantity === 1 ? 'left' : 'units'}</b></div>)}</div> : <EmptyState title="Stock looks healthy" detail="Low and negative stock will show here." />}
      </section>
    </div>
  </>;
}

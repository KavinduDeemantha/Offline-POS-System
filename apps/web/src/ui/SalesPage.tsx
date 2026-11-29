import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { formatMoney } from '../domain/money';
import { request } from '../data/api';
import type { LocalSale } from '../data/types';
import { EmptyState, PageHeading, usePosContext } from './common';

interface CloudSale { id: string; receiptNumber: string; grandTotal: string; createdAt: string; cashier?: { displayName?: string }; terminal?: { code?: string } }

export function SalesPage() {
  const { db, session, apiUp } = usePosContext(); const local = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), [db], []);
  const [query, setQuery] = useState(''); const [cloud, setCloud] = useState<CloudSale[]>([]);
  useEffect(() => { if (apiUp) void request<CloudSale[]>(`/sales${query ? `?q=${encodeURIComponent(query)}` : ''}`, {}, session.accessToken).then(setCloud).catch(() => setCloud([])); }, [apiUp, query, session.accessToken]);
  const rows = useMemo(() => {
    const merged = new Map<string, LocalSale | CloudSale>();
    for (const item of cloud) merged.set(item.id, item);
    for (const item of local as LocalSale[]) merged.set(item.id, item);
    return [...merged.values()].filter((item) => !query || item.receiptNumber.toLowerCase().includes(query.toLowerCase())).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [cloud, local, query]);
  return <>
    <PageHeading eyebrow="TRANSACTIONS" title="Sales history" description="Search receipts saved on this terminal and sales synced from the store." />
    <section className="surface list-surface"><div className="list-toolbar"><div className="search-control compact"><span>⌕</span><input placeholder="Search receipt number" value={query} onChange={(event) => setQuery(event.target.value)} /></div><span className="pill pill-neutral">{rows.length} receipts</span></div>
      {rows.length ? <div className="table-wrap"><table><thead><tr><th>Receipt</th><th>Cashier</th><th>Terminal</th><th>Date</th><th>Status</th><th className="align-right">Total</th></tr></thead><tbody>{rows.map((row) => {
        const localRow = 'grandTotalCents' in row; const total = localRow ? (row as LocalSale).grandTotalCents : Math.round(Number((row as CloudSale).grandTotal) * 100); const cashier = localRow ? (row as LocalSale).cashierName : (row as CloudSale).cashier?.displayName; const terminal = localRow ? (row as LocalSale).terminalCode : (row as CloudSale).terminal?.code;
        return <tr key={row.id}><td><Link to={`/receipt/${row.id}`} className="receipt-link">{row.receiptNumber}</Link></td><td>{cashier ?? '—'}</td><td>{terminal ?? '—'}</td><td>{new Date(row.createdAt).toLocaleString()}</td><td><span className="pill pill-good">Completed</span></td><td className="align-right">{formatMoney(total)}</td></tr>;
      })}</tbody></table></div> : <EmptyState title="No matching receipts" detail="Completed sales will be listed here, including sales made offline on this terminal." />}
    </section>
  </>;
}

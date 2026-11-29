import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { formatDistanceToNow } from './time';
import { retryEvent, synchronize } from '../data/sync';
import { usePosContext } from './common';
import { PageHeading } from './common';

export function SyncPage() {
  const { db, session, apiUp } = usePosContext(); const events = useLiveQuery(() => db.outbox.orderBy('sequenceNumber').reverse().toArray(), [db], []);
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  const pending = events.filter((event) => event.status !== 'SYNCED').length;
  const failures = events.filter((event) => event.status === 'NEEDS_REVIEW').length;
  async function syncNow() { setBusy(true); setMessage(''); try { const result = await synchronize(db, session.accessToken); setMessage(result.error ?? `${result.synced} event(s) acknowledged · ${result.pending} still waiting`); } finally { setBusy(false); } }
  async function retry(eventId: string) { await retryEvent(db, eventId); void syncNow(); }
  return <>
    <PageHeading eyebrow="TERMINAL HEALTH" title="Sync status" description="Events remain on this terminal until a durable cloud acknowledgement arrives." action={<button disabled={busy || !apiUp || pending === 0} className="button button-primary" onClick={() => void syncNow()}>{busy ? 'Syncing…' : 'Sync now ↻'}</button>} />
    <div className="metric-grid compact-metrics"><div className="metric-card"><span>Connection</span><strong className={apiUp ? 'text-good' : 'text-warn'}>{apiUp ? 'Connected' : 'Offline'}</strong><small>API reachability check</small></div><div className="metric-card"><span>Pending events</span><strong>{pending}</strong><small>Kept in terminal storage</small></div><div className="metric-card"><span>Needs review</span><strong className={failures ? 'text-danger' : ''}>{failures}</strong><small>Business data is retained</small></div><div className="metric-card"><span>Latest acknowledgement</span><strong className="small-metric">{events.find((event) => event.status === 'SYNCED') ? formatDistanceToNow(events.find((event) => event.status === 'SYNCED')!.syncedAt!) : '—'}</strong><small>Most recent local event</small></div></div>
    {message && <div className="success-message">{message}</div>}
    <section className="surface list-surface"><div className="section-heading"><div><span className="eyebrow">DURABLE OUTBOX</span><h2>Transaction events</h2></div><span className="pill pill-neutral">{events.length} total</span></div>
      {events.length ? <div className="table-wrap"><table><thead><tr><th>Event</th><th>Sequence</th><th>Created</th><th>Attempts</th><th>Status</th><th>Detail</th></tr></thead><tbody>{events.map((event) => <tr key={event.eventId}><td><strong>{event.eventType === 'SALE_COMPLETED' ? 'Sale' : 'Return'}</strong><small className="table-subline mono">{event.eventId.slice(0, 14)}…</small></td><td>{event.sequenceNumber}</td><td>{formatDistanceToNow(event.occurredAt)}</td><td>{event.attemptCount}</td><td><span className={`pill ${event.status === 'SYNCED' ? 'pill-good' : event.status === 'NEEDS_REVIEW' ? 'pill-bad' : event.status === 'IN_FLIGHT' ? 'pill-neutral' : 'pill-warn'}`}>{event.status.replace('_', ' ')}</span></td><td>{event.status === 'NEEDS_REVIEW' ? <button className="text-button" onClick={() => void retry(event.eventId)}>Review & retry</button> : event.lastError ?? (event.syncedAt ? `Acknowledged ${formatDistanceToNow(event.syncedAt)}` : 'Waiting for a connection')}</td></tr>)}</tbody></table></div> : <div className="empty-state"><div className="empty-icon">✓</div><strong>Nothing waiting to sync</strong><p>Completed local sales and returns will appear here.</p></div>}
    </section>
  </>;
}

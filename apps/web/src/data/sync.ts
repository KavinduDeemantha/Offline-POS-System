import { ApiRequestError, apiUrl, parseAcknowledgements, request } from './api';
import type { PosDatabase } from './db';
import type { OutboxEvent } from './types';

let syncing = false;
let retryTimer: number | undefined;
export interface SyncResult { synced: number; pending: number; error?: string }

export async function checkApiReachability() {
  const controller = new AbortController(); const timer = window.setTimeout(() => controller.abort(), 3500);
  try { const response = await fetch(apiUrl('/health'), { signal: controller.signal, cache: 'no-store' }); return response.ok; }
  catch { return false; }
  finally { window.clearTimeout(timer); }
}

function backoff(attempt: number) {
  const base = Math.min(1000 * 2 ** Math.min(attempt, 10), 5 * 60_000);
  return Math.floor(base * (0.75 + Math.random() * 0.5));
}

export async function synchronize(db: PosDatabase, token: string): Promise<SyncResult> {
  if (syncing) return { synced: 0, pending: await db.outbox.where('status').notEqual('SYNCED').count() };
  if (!(await checkApiReachability())) return { synced: 0, pending: await db.outbox.where('status').notEqual('SYNCED').count(), error: 'API unavailable' };
  syncing = true;
  let synced = 0;
  let errorMessage: string | undefined;
  try {
    while (true) {
      const unsynced = (await db.outbox.where('status').notEqual('SYNCED').toArray()).sort((a, b) => a.sequenceNumber - b.sequenceNumber);
      if (!unsynced.length) break;
      const next = unsynced[0]!; const now = Date.now();
      if (next.status === 'NEEDS_REVIEW') { errorMessage = next.lastError ?? 'A transaction needs review'; break; }
      if (next.status === 'IN_FLIGHT' && next.leaseUntil !== null && next.leaseUntil > now) break;
      if (next.status === 'RETRY' && next.nextAttemptAt > now) break;
      const batch: OutboxEvent[] = [];
      for (const event of unsynced) {
        if (batch.length >= 10) break;
        if (event.sequenceNumber > next.sequenceNumber + batch.length) break;
        if (event.status === 'NEEDS_REVIEW' || (event.status === 'RETRY' && event.nextAttemptAt > now) || (event.status === 'IN_FLIGHT' && event.leaseUntil !== null && event.leaseUntil > now)) break;
        batch.push(event);
      }
      const lease = now + 30_000;
      for (const event of batch) await db.outbox.update(event.eventId, { status: 'IN_FLIGHT', leaseUntil: lease, lastError: null });
      try {
        const result = await request<unknown>('/sync/batch', { method: 'POST', body: JSON.stringify({ events: batch.map(({ status: _status, attemptCount: _attempt, nextAttemptAt: _next, leaseUntil: _lease, lastError: _error, syncedAt: _syncedAt, ...envelope }) => envelope) }) }, token, 15_000);
        const acknowledgements = parseAcknowledgements(result);
        if (acknowledgements.length !== batch.length) throw new Error('Server acknowledgement count did not match the batch');
        const byId = new Map(acknowledgements.map((ack) => [ack.eventId, ack]));
        for (const event of batch) {
          if (!byId.has(event.eventId)) throw new Error('A transaction was missing its durable server acknowledgement');
          await db.outbox.update(event.eventId, { status: 'SYNCED', syncedAt: new Date().toISOString(), leaseUntil: null, lastError: null });
          synced += 1;
        }
      } catch (error) {
        errorMessage = error instanceof Error ? error.message : 'Sync failed';
        const permanent = error instanceof ApiRequestError && [400, 403, 404, 409, 422].includes(error.status);
        for (const event of batch) {
          const attempts = event.attemptCount + 1;
          await db.outbox.update(event.eventId, { status: permanent ? 'NEEDS_REVIEW' : 'RETRY', attemptCount: attempts, nextAttemptAt: Date.now() + backoff(attempts), leaseUntil: null, lastError: errorMessage });
        }
        if (!permanent) scheduleRetry(db, token, Math.min(backoff(batch[0]!.attemptCount + 1), 60_000));
        break;
      }
    }
  } finally { syncing = false; }
  const pending = await db.outbox.where('status').notEqual('SYNCED').count();
  return { synced, pending, ...(errorMessage ? { error: errorMessage } : {}) };
}

function scheduleRetry(db: PosDatabase, token: string, delay: number) {
  window.clearTimeout(retryTimer);
  retryTimer = window.setTimeout(() => { void synchronize(db, token); }, delay);
}

export async function retryEvent(db: PosDatabase, eventId: string) {
  const event = await db.outbox.get(eventId);
  if (!event) return;
  await db.outbox.update(eventId, { status: 'PENDING', nextAttemptAt: Date.now(), leaseUntil: null, lastError: null });
}

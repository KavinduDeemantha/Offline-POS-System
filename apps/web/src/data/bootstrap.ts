import { request } from './api';
import { saveSessionMetadata } from './local-workflows';
import type { PosDatabase } from './db';
import type { Session } from './types';

export async function bootstrapLocalSession(db: PosDatabase, session: Session, token: string) {
  const prior = await db.terminalMetadata.get('terminal');
  let sequence = prior?.sequenceNumber ?? 0;
  if (!prior) {
    try { const cursor = await request<{ lastSequence: number }>('/sync/cursor', {}, token); sequence = cursor.lastSequence; } catch { /* A previous local terminal record remains usable if the API is down. */ }
  }
  await saveSessionMetadata(db, session);
  if (!prior) await db.terminalMetadata.update('terminal', { sequenceNumber: sequence });
}

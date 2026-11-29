import { z } from 'zod';
import type { CatalogApiVariant, Session } from './types';

const root = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000/api';
const loginSchema = z.object({
  accessToken: z.string().min(20),
  user: z.object({ id: z.string().uuid(), email: z.string().email(), displayName: z.string(), storeId: z.string().uuid(), role: z.enum(['ADMIN', 'MANAGER', 'CASHIER']), terminalId: z.string().uuid() }),
  store: z.object({ id: z.string().uuid() }),
  terminal: z.object({ id: z.string().uuid(), code: z.string(), name: z.string() }),
});
const catalogPageSchema = z.object({ items: z.array(z.object({ id: z.string().uuid(), productId: z.string().uuid(), productName: z.string(), category: z.string().nullable(), sku: z.string(), barcode: z.string().nullable(), size: z.string(), color: z.string(), retailPrice: z.string(), costPrice: z.string().nullable(), stock: z.number().int(), active: z.boolean() })), nextCursor: z.string().uuid().nullable() });
const ackSchema = z.object({ acknowledgements: z.array(z.object({ eventId: z.string().uuid(), status: z.enum(['SYNCED', 'DUPLICATE']), aggregateId: z.string().uuid(), processedAt: z.string() })) });

export class ApiRequestError extends Error {
  constructor(message: string, public readonly status: number) { super(message); this.name = 'ApiRequestError'; }
}

export const apiUrl = (path: string) => `${root.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;

export async function request<T>(path: string, options: RequestInit = {}, token?: string, timeoutMs = 12_000): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(apiUrl(path), { ...options, signal: controller.signal, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } });
    const text = await response.text();
    const body = text ? JSON.parse(text) as unknown : null;
    if (!response.ok) {
      const message = body && typeof body === 'object' && 'message' in body ? String((body as { message: unknown }).message) : `Request failed (${response.status})`;
      throw new ApiRequestError(message, response.status);
    }
    return body as T;
  } catch (error) {
    if (error instanceof ApiRequestError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') throw new Error('Request timed out');
    throw new Error('API is unreachable. Local sales remain available.');
  } finally { window.clearTimeout(timer); }
}

export async function login(email: string, password: string, terminalId: string, terminalSecret: string): Promise<Session> {
  const raw = await request<unknown>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password, terminalId, terminalSecret }) });
  return loginSchema.parse(raw) as Session;
}

export async function downloadCatalog(token: string, onProgress?: (count: number) => void): Promise<CatalogApiVariant[]> {
  const all: CatalogApiVariant[] = [];
  let cursor: string | null = null;
  do {
    const params = new URLSearchParams({ limit: '500' }); if (cursor) params.set('cursor', cursor);
    const page = catalogPageSchema.parse(await request<unknown>(`/catalog?${params}`, {}, token));
    all.push(...page.items); onProgress?.(all.length); cursor = page.nextCursor;
  } while (cursor);
  return all;
}

export const parseAcknowledgements = (value: unknown) => ackSchema.parse(value).acknowledgements;

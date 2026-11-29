export type Role = 'ADMIN' | 'MANAGER' | 'CASHIER';
export type PaymentMethod = 'CASH' | 'CARD';
export type EventType = 'SALE_COMPLETED' | 'RETURN_COMPLETED';
export type OutboxStatus = 'PENDING' | 'IN_FLIGHT' | 'RETRY' | 'SYNCED' | 'NEEDS_REVIEW';

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  storeId: string;
  terminalId?: string;
}

export interface SyncAcknowledgement {
  eventId: string;
  status: 'SYNCED' | 'DUPLICATE';
  aggregateId: string;
  receiptNumber?: string;
  processedAt: string;
}

export interface ApiError {
  statusCode: number;
  message: string | string[];
  error?: string;
}

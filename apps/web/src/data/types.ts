export type Role = 'ADMIN' | 'MANAGER' | 'CASHIER';
export type EventType = 'SALE_COMPLETED' | 'RETURN_COMPLETED';
export type OutboxStatus = 'PENDING' | 'IN_FLIGHT' | 'RETRY' | 'SYNCED' | 'NEEDS_REVIEW';

export interface TerminalMetadata {
  key: 'terminal'; terminalId: string; terminalCode: string; terminalName: string; storeId: string;
  cashierId: string; cashierName: string; sequenceNumber: number;
}
export interface CatalogMetadata { key: string; lastSyncedAt: string; itemCount: number }
export interface LocalProduct { id: string; name: string; categoryId: string | null; categoryName: string | null; active: boolean }
export interface LocalVariant {
  id: string; productId: string; productName: string; categoryName: string | null; sku: string; barcode: string | null;
  size: string; color: string; retailPriceCents: number; costPriceCents: number | null; active: boolean;
}
export interface InventorySnapshot { id: string; variantId: string; sku: string; productName: string; size: string; color: string; quantity: number; updatedAt: string }
export interface LocalSale {
  id: string; receiptNumber: string; storeId: string; terminalId: string; terminalCode: string; cashierId: string; cashierName: string;
  sequenceNumber: number; subtotalCents: number; discountCents: number; taxCents: number; grandTotalCents: number;
  paymentStatus: 'PAID' | 'PARTIALLY_REFUNDED' | 'REFUNDED'; createdAt: string;
}
export interface LocalSaleItem {
  id: string; saleId: string; variantId: string; productName: string; variantName: string; sku: string; quantity: number;
  unitPriceCents: number; discountCents: number; taxCents: number; lineTotalCents: number;
}
export interface LocalPayment { id: string; saleId: string; method: 'CASH'; amountCents: number; amountTenderedCents: number; changeGivenCents: number; createdAt: string }
export type LocalReturnCondition = 'SELLABLE' | 'DAMAGED' | 'DISPOSED';
export interface LocalReturn { id: string; receiptNumber: string; saleId: string; cashierId: string; cashierName: string; terminalId: string; reason: string; refundCents: number; cashHandedBack: true; createdAt: string }
export interface LocalReturnItem { id: string; returnId: string; saleItemId: string; variantId: string; quantity: number; refundCents: number; condition: LocalReturnCondition }
export interface LocalInventoryMovement { id: string; variantId: string; type: 'SALE' | 'RETURN' | 'ADJUSTMENT'; quantityDelta: number; reason?: string; reference: string; createdAt: string }
export interface OutboxEvent {
  eventId: string; eventType: EventType; terminalId: string; sequenceNumber: number; schemaVersion: 1;
  aggregateId: string; occurredAt: string; payload: Record<string, unknown>; status: OutboxStatus;
  attemptCount: number; nextAttemptAt: number; leaseUntil: number | null; lastError: string | null; syncedAt: string | null;
}

export interface UserProfile { id: string; email: string; displayName: string; storeId: string; role: Role; terminalId: string }
export interface Session { accessToken: string; user: UserProfile; store: { id: string }; terminal: { id: string; code: string; name: string } }
export interface CatalogApiVariant {
  id: string; productId: string; productName: string; category: string | null; sku: string; barcode: string | null;
  size: string; color: string; retailPrice: string; costPrice: string | null; stock: number; active: boolean;
}

import Dexie, { type Table } from 'dexie';
import type { CatalogMetadata, InventorySnapshot, LocalInventoryMovement, LocalPayment, LocalProduct, LocalReturn, LocalReturnItem, LocalSale, LocalSaleItem, LocalVariant, OutboxEvent, TerminalMetadata } from './types';

export class PosDatabase extends Dexie {
  products!: Table<LocalProduct, string>;
  variants!: Table<LocalVariant, string>;
  inventory!: Table<InventorySnapshot, string>;
  sales!: Table<LocalSale, string>;
  saleItems!: Table<LocalSaleItem, string>;
  payments!: Table<LocalPayment, string>;
  returns!: Table<LocalReturn, string>;
  returnItems!: Table<LocalReturnItem, string>;
  inventoryMovements!: Table<LocalInventoryMovement, string>;
  outbox!: Table<OutboxEvent, string>;
  terminalMetadata!: Table<TerminalMetadata, string>;
  catalogMetadata!: Table<CatalogMetadata, string>;

  constructor(terminalId: string) {
    super(`darimac-pos-${terminalId.toLowerCase()}`);
    this.version(1).stores({ products: 'id', variants: 'id' });
    this.version(2).stores({
      products: 'id,name,categoryId',
      variants: 'id,&sku,&barcode,productId,productName',
      inventory: 'id,&variantId,sku,quantity',
      sales: 'id,&receiptNumber,terminalId,sequenceNumber,createdAt',
      saleItems: 'id,saleId,variantId,sku,[saleId+variantId]',
      payments: 'id,saleId,method',
      returns: 'id,&receiptNumber,saleId,createdAt',
      returnItems: 'id,returnId,saleItemId,[returnId+saleItemId]',
      inventoryMovements: 'id,variantId,type,createdAt,reference',
      outbox: 'eventId,[terminalId+sequenceNumber],status,nextAttemptAt,leaseUntil',
      terminalMetadata: 'key,terminalId', catalogMetadata: 'key',
    });
    this.version(3).stores({
      products: 'id,name,categoryId',
      variants: 'id,&sku,&barcode,productId,productName,size,color',
      inventory: 'id,&variantId,sku,quantity,updatedAt',
      sales: 'id,&receiptNumber,terminalId,sequenceNumber,createdAt,[terminalId+sequenceNumber]',
      saleItems: 'id,saleId,variantId,sku,[saleId+variantId]', payments: 'id,saleId,method',
      returns: 'id,&receiptNumber,saleId,createdAt', returnItems: 'id,returnId,saleItemId,[returnId+saleItemId]',
      inventoryMovements: 'id,variantId,type,createdAt,reference',
      outbox: 'eventId,[terminalId+sequenceNumber],status,nextAttemptAt,leaseUntil',
      terminalMetadata: 'key,terminalId', catalogMetadata: 'key',
    });
    this.version(4).stores({
      outbox: 'eventId,sequenceNumber,[terminalId+sequenceNumber],status,nextAttemptAt,leaseUntil',
    });
  }
}

const databases = new Map<string, PosDatabase>();
export function openPosDatabase(terminalId: string) {
  let db = databases.get(terminalId);
  if (!db) { db = new PosDatabase(terminalId); databases.set(terminalId, db); }
  return db;
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  return navigator.storage.persist();
}

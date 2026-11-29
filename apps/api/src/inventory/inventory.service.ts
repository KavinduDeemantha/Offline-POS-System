import { Injectable, NotFoundException } from '@nestjs/common';
import { MovementType, Prisma } from '@prisma/client';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { AdjustmentDto } from './inventory.dto';

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthUser, q?: string) {
    return this.prisma.storeInventory.findMany({
      where: { storeId: user.storeId, ...(q ? { variant: { OR: [{ sku: { contains: q, mode: 'insensitive' } }, { barcode: { contains: q } }, { product: { name: { contains: q, mode: 'insensitive' } } }] } } : {}) },
      include: { variant: { include: { product: true } } }, orderBy: [{ quantity: 'asc' }, { variant: { sku: 'asc' } }], take: 500,
    });
  }

  movements(user: AuthUser, variantId?: string) {
    return this.prisma.inventoryMovement.findMany({ where: { storeId: user.storeId, ...(variantId ? { variantId } : {}) }, include: { variant: { include: { product: true } } }, orderBy: { createdAt: 'desc' }, take: 200 });
  }

  async adjust(user: AuthUser, dto: AdjustmentDto) {
    const variant = await this.prisma.productVariant.findUnique({ where: { id: dto.variantId } });
    if (!variant) throw new NotFoundException('Variant not found');
    return this.prisma.$transaction(async (tx) => {
      await tx.inventoryMovement.create({ data: { storeId: user.storeId, variantId: dto.variantId, type: MovementType.ADJUSTMENT, quantityDelta: dto.quantityDelta, reason: dto.reason } });
      const projection = await tx.storeInventory.upsert({ where: { storeId_variantId: { storeId: user.storeId, variantId: dto.variantId } }, create: { storeId: user.storeId, variantId: dto.variantId, quantity: dto.quantityDelta }, update: { quantity: { increment: dto.quantityDelta } } });
      await this.refreshAlert(tx, user.storeId, dto.variantId, projection.quantity);
      await tx.auditLog.create({ data: { userId: user.id, action: 'INVENTORY_ADJUSTMENT', entityType: 'ProductVariant', entityId: dto.variantId, metadata: { quantityDelta: dto.quantityDelta, reason: dto.reason } } });
      return projection;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async refreshAlert(tx: Prisma.TransactionClient, storeId: string, variantId: string, quantity: number) {
    const kind = quantity < 0 ? 'NEGATIVE' : quantity <= 3 ? 'LOW' : null;
    const alerts = await tx.stockAlert.findMany({ where: { storeId, variantId, active: true } });
    if (!kind) { if (alerts.length) await tx.stockAlert.updateMany({ where: { id: { in: alerts.map((item) => item.id) } }, data: { active: false, resolvedAt: new Date() } }); return; }
    const current = alerts.find((item) => item.kind === kind);
    if (current) await tx.stockAlert.update({ where: { id: current.id }, data: { quantity } });
    else await tx.stockAlert.create({ data: { storeId, variantId, quantity, kind } });
    const stale = alerts.filter((item) => item.kind !== kind).map((item) => item.id);
    if (stale.length) await tx.stockAlert.updateMany({ where: { id: { in: stale } }, data: { active: false, resolvedAt: new Date() } });
  }
}

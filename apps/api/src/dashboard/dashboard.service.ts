import { Injectable } from '@nestjs/common';
import { PaymentStatus, Prisma } from '@prisma/client';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}
  async summary(user: AuthUser) {
    const start = new Date(); start.setUTCHours(0, 0, 0, 0);
    const [sales, count, recentSales, alerts, syncEvents, terminals] = await Promise.all([
      this.prisma.sale.aggregate({ where: { storeId: user.storeId, createdAt: { gte: start } }, _sum: { grandTotal: true } }),
      this.prisma.sale.count({ where: { storeId: user.storeId, createdAt: { gte: start } } }),
      this.prisma.sale.findMany({ where: { storeId: user.storeId }, include: { cashier: { select: { displayName: true } }, terminal: true }, orderBy: { createdAt: 'desc' }, take: 8 }),
      this.prisma.stockAlert.findMany({ where: { storeId: user.storeId, active: true }, orderBy: [{ kind: 'asc' }, { createdAt: 'desc' }], take: 50 }),
      this.prisma.syncEvent.groupBy({ by: ['status'], where: { terminal: { storeId: user.storeId } }, _count: { _all: true } }),
      this.prisma.terminal.findMany({ where: { storeId: user.storeId }, include: { syncCursor: true }, orderBy: { code: 'asc' } }),
    ]);
    return {
      todaySales: (sales._sum.grandTotal ?? new Prisma.Decimal(0)).toFixed(2), transactionCount: count,
      recentSales, alerts, sync: syncEvents.reduce((acc, row) => ({ ...acc, [row.status]: row._count._all }), {} as Record<string, number>),
      terminals: terminals.map((item) => ({ id: item.id, code: item.code, name: item.name, active: item.active, lastSequence: item.syncCursor?.lastSequence ?? 0, lastSyncAt: item.syncCursor?.lastEventAt ?? null })),
      paymentStatuses: Object.values(PaymentStatus),
    };
  }
}

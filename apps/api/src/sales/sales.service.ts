import { Injectable, NotFoundException } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class SalesService {
  constructor(private readonly prisma: PrismaService) {}
  list(user: AuthUser, q?: string) {
    return this.prisma.sale.findMany({ where: { storeId: user.storeId, ...(q ? { receiptNumber: { contains: q, mode: 'insensitive' } } : {}) }, include: { terminal: true, cashier: { select: { displayName: true } }, payments: true, items: true }, orderBy: { createdAt: 'desc' }, take: 100 });
  }
  async receipt(user: AuthUser, number: string) {
    const sale = await this.prisma.sale.findFirst({ where: { storeId: user.storeId, receiptNumber: number }, include: { store: true, terminal: true, cashier: { select: { displayName: true } }, items: true, payments: true } });
    if (!sale) throw new NotFoundException('Receipt not found');
    return sale;
  }
  async byId(user: AuthUser, id: string) {
    const sale = await this.prisma.sale.findFirst({ where: { id, storeId: user.storeId }, include: { store: true, terminal: true, cashier: { select: { id: true, displayName: true } }, items: true, payments: true } });
    if (!sale) throw new NotFoundException('Sale not found');
    return sale;
  }
}

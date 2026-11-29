import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('returns') @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Controller('returns')
export class ReturnsController {
  constructor(private readonly prisma: PrismaService) {}
  @Get() list(@CurrentUser() user: AuthUser, @Query('q') q?: string) {
    return this.prisma.return.findMany({ where: { storeId: user.storeId, ...(q ? { OR: [{ receiptNumber: { contains: q, mode: 'insensitive' } }, { sale: { receiptNumber: { contains: q, mode: 'insensitive' } } }] } : {}) }, include: { sale: { select: { receiptNumber: true } }, cashier: { select: { displayName: true } }, terminal: { select: { code: true } }, items: { include: { saleItem: { select: { sku: true, productName: true, variantName: true } } } } }, orderBy: { createdAt: 'desc' }, take: 100 });
  }
}

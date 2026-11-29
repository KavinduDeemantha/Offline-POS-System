import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('stores') @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Controller('stores')
export class StoresController {
  constructor(private readonly prisma: PrismaService) {}
  @Get('current') current(@CurrentUser() user: AuthUser) { return this.prisma.store.findFirstOrThrow({ where: { id: user.storeId, active: true }, select: { id: true, code: true, name: true, timezone: true, active: true } }); }
}

import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { AdjustmentDto } from './inventory.dto';
import { InventoryService } from './inventory.service';

@ApiTags('inventory') @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}
  @Get() list(@CurrentUser() user: AuthUser, @Query('q') q?: string) { return this.inventory.list(user, q); }
  @Get('movements') movements(@CurrentUser() user: AuthUser, @Query('variantId') variantId?: string) { return this.inventory.movements(user, variantId); }
  @Post('adjustments') @Roles(RoleCode.ADMIN, RoleCode.MANAGER) adjust(@CurrentUser() user: AuthUser, @Body() body: AdjustmentDto) { return this.inventory.adjust(user, body); }
}

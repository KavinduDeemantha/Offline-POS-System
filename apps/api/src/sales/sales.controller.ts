import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SalesService } from './sales.service';

@ApiTags('sales') @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Controller('sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}
  @Get() list(@CurrentUser() user: AuthUser, @Query('q') q?: string) { return this.sales.list(user, q); }
  @Get('receipt/:number') receipt(@CurrentUser() user: AuthUser, @Param('number') number: string) { return this.sales.receipt(user, number); }
  @Get(':id') byId(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.sales.byId(user, id); }
}

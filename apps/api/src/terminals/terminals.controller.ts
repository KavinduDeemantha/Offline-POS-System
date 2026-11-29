import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { CreateTerminalDto, UpdateTerminalDto } from './terminals.dto';
import { TerminalsService } from './terminals.service';

@ApiTags('terminals') @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Controller('terminals')
export class TerminalsController {
  constructor(private readonly terminals: TerminalsService) {}
  @Get() list(@CurrentUser() user: AuthUser) { return this.terminals.list(user); }
  @Post() @Roles(RoleCode.ADMIN) create(@CurrentUser() user: AuthUser, @Body() body: CreateTerminalDto) { return this.terminals.create(user, body); }
  @Patch(':id') @Roles(RoleCode.ADMIN) update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: UpdateTerminalDto) { return this.terminals.update(user, id, body); }
}

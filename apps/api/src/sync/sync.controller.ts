import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SyncBatchDto } from './sync.dto';
import { SyncService } from './sync.service';

@ApiTags('synchronization') @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Controller('sync')
export class SyncController {
  constructor(private readonly sync: SyncService) {}
  @Get('cursor') cursor(@CurrentUser() user: AuthUser) { return this.sync.cursor(user); }
  @Post('batch') push(@CurrentUser() user: AuthUser, @Body() body: SyncBatchDto) { return this.sync.push(user, body.events); }
}

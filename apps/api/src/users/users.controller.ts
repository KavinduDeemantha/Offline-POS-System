import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { CreateUserDto, UpdateUserDto } from './users.dto';
import { UsersService } from './users.service';

@ApiTags('users') @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Roles(RoleCode.ADMIN, RoleCode.MANAGER) @Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}
  @Get() list(@CurrentUser() user: AuthUser) { return this.users.list(user); }
  @Post() create(@CurrentUser() user: AuthUser, @Body() body: CreateUserDto) { return this.users.create(user, body); }
  @Patch(':id') @Roles(RoleCode.ADMIN) update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: UpdateUserDto) { return this.users.update(user, id, body); }
}

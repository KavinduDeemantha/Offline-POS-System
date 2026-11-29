import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { RoleCode } from '@prisma/client';
import * as argon2 from 'argon2';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto, UpdateUserDto } from './users.dto';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}
  list(user: AuthUser) {
    return this.prisma.user.findMany({ where: { storeId: user.storeId }, select: { id: true, email: true, displayName: true, active: true, createdAt: true, userRoles: { select: { role: { select: { code: true } } } } }, orderBy: { displayName: 'asc' } });
  }
  async create(actor: AuthUser, dto: CreateUserDto) {
    if (dto.role === RoleCode.ADMIN && !actor.roles.includes(RoleCode.ADMIN)) throw new ForbiddenException('Only an administrator can grant the admin role');
    try {
      const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({ data: { email: dto.email.toLowerCase(), displayName: dto.displayName, passwordHash, storeId: actor.storeId, userRoles: { create: { role: { connect: { code: dto.role } } } } }, select: { id: true, email: true, displayName: true, active: true, userRoles: { select: { role: { select: { code: true } } } } } });
        await tx.auditLog.create({ data: { userId: actor.id, action: 'USER_CREATED', entityType: 'User', entityId: created.id, metadata: { role: dto.role } } });
        return created;
      });
    } catch (error) { if ((error as { code?: string })?.code === 'P2002') throw new ConflictException('Email is already in use'); throw error; }
  }
  async update(actor: AuthUser, id: string, dto: UpdateUserDto) {
    if (id === actor.id && dto.active === false) throw new ForbiddenException('You cannot deactivate the current account');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.user.update({ where: { id }, data: dto, select: { id: true, email: true, displayName: true, active: true, userRoles: { select: { role: { select: { code: true } } } } } });
        if (updated.userRoles.length && !(await tx.user.findFirst({ where: { id, storeId: actor.storeId } }))) throw new NotFoundException('User not found in this store');
        await tx.auditLog.create({ data: { userId: actor.id, action: 'USER_UPDATED', entityType: 'User', entityId: id, metadata: { displayName: dto.displayName ?? null, active: dto.active ?? null } } });
        return updated;
      });
    } catch (error) { if ((error as { code?: string })?.code === 'P2025') throw new NotFoundException('User not found'); throw error; }
  }
}

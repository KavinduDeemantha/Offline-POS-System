import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTerminalDto, UpdateTerminalDto } from './terminals.dto';

@Injectable()
export class TerminalsService {
  constructor(private readonly prisma: PrismaService) {}
  list(user: AuthUser) {
    return this.prisma.terminal.findMany({ where: { storeId: user.storeId }, select: { id: true, code: true, name: true, active: true, createdAt: true, syncCursor: { select: { lastSequence: true, lastEventAt: true } } }, orderBy: { code: 'asc' } });
  }
  async create(user: AuthUser, dto: CreateTerminalDto) {
    try {
      const created = await this.prisma.terminal.create({ data: { storeId: user.storeId, code: dto.code.toUpperCase(), name: dto.name, secretHash: await argon2.hash(dto.setupSecret, { type: argon2.argon2id }), syncCursor: { create: { lastSequence: 0 } } }, select: { id: true, code: true, name: true, active: true } });
      await this.prisma.auditLog.create({ data: { userId: user.id, action: 'TERMINAL_CREATED', entityType: 'Terminal', entityId: created.id, metadata: { code: created.code } } });
      return created;
    } catch (error) { if ((error as { code?: string })?.code === 'P2002') throw new ConflictException('Terminal code already exists in this store'); throw error; }
  }
  async update(user: AuthUser, id: string, dto: UpdateTerminalDto) {
    if (id === user.terminalId && dto.active === false) throw new ForbiddenException('You cannot deactivate the terminal you are using');
    const terminal = await this.prisma.terminal.findFirst({ where: { id, storeId: user.storeId } });
    if (!terminal) throw new NotFoundException('Terminal not found in this store');
    const updated = await this.prisma.terminal.update({ where: { id }, data: dto, select: { id: true, code: true, name: true, active: true } });
    await this.prisma.auditLog.create({ data: { userId: user.id, action: 'TERMINAL_UPDATED', entityType: 'Terminal', entityId: id, metadata: { name: dto.name ?? null, active: dto.active ?? null } } });
    return updated;
  }
}

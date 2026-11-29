import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { RoleCode } from '@prisma/client';
import { ROLES_KEY } from './roles.decorator';
import { AuthUser } from './auth.types';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly reflector: Reflector, private readonly prisma: PrismaService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const token = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) throw new UnauthorizedException('Sign in is required');
    try {
      const claims = await this.jwt.verifyAsync<AuthUser>(token);
      if (!claims.id || !claims.storeId || !claims.terminalId || !Array.isArray(claims.roles)) throw new Error('Invalid claims');
      const [user, terminal] = await Promise.all([
        this.prisma.user.findFirst({ where: { id: claims.id, storeId: claims.storeId, active: true }, include: { userRoles: { include: { role: true } }, store: true } }),
        this.prisma.terminal.findFirst({ where: { id: claims.terminalId, storeId: claims.storeId, active: true } }),
      ]);
      if (!user?.store.active || !terminal) throw new Error('Account or terminal is inactive');
      request.user = { ...claims, roles: user.userRoles.map((entry) => entry.role.code) };
    } catch { throw new UnauthorizedException('Session expired or invalid'); }
    const required = this.reflector.getAllAndOverride<RoleCode[]>(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (required?.length && !required.some((role) => (request.user.roles as RoleCode[]).includes(role))) return false;
    return true;
  }
}

import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './auth.dto';

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() }, include: { userRoles: { include: { role: true } } } });
    if (!user?.active || !(await argon2.verify(user.passwordHash, dto.password))) throw new UnauthorizedException('Email or password is incorrect');
    const terminal = await this.prisma.terminal.findFirst({ where: { id: dto.terminalId, storeId: user.storeId, active: true } });
    if (!terminal?.secretHash || !(await argon2.verify(terminal.secretHash, dto.terminalSecret))) throw new UnauthorizedException('Terminal setup is invalid');
    const roles = user.userRoles.map((entry) => entry.role.code);
    const session = { id: user.id, email: user.email, displayName: user.displayName, storeId: user.storeId, roles, terminalId: terminal.id };
    const role = roles.includes('ADMIN') ? 'ADMIN' : roles.includes('MANAGER') ? 'MANAGER' : 'CASHIER';
    return { accessToken: await this.jwt.signAsync(session, { subject: user.id }), user: { ...session, role }, store: { id: user.storeId }, terminal: { id: terminal.id, code: terminal.code, name: terminal.name } };
  }
}

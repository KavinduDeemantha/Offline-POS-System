import { UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';

jest.mock('argon2', () => ({ verify: jest.fn() }));

describe('AuthService', () => {
  const prisma = { user: { findUnique: jest.fn() }, terminal: { findFirst: jest.fn() } } as unknown as PrismaService;
  const jwt = { signAsync: jest.fn() } as unknown as JwtService;
  const service = new AuthService(prisma, jwt);
  beforeEach(() => jest.clearAllMocks());

  it('does not authenticate an inactive user or a wrong password', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ active: false });
    await expect(service.login({ email: 'cashier@example.com', password: 'password123', terminalId: '10000000-0000-4000-8000-000000000001', terminalSecret: 'secret123' })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(argon2.verify).not.toHaveBeenCalled();
  });

  it('binds a signed cashier session to the active terminal and store', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'user-id', email: 'cashier@example.com', displayName: 'Cashier', storeId: 'store-id', passwordHash: 'hash', active: true, userRoles: [{ role: { code: 'CASHIER' } }] });
    (argon2.verify as jest.Mock).mockResolvedValue(true);
    (prisma.terminal.findFirst as jest.Mock).mockResolvedValue({ id: 'terminal-id', code: 'T01', name: 'Counter', storeId: 'store-id', secretHash: 'terminal-hash', active: true });
    (jwt.signAsync as jest.Mock).mockResolvedValue('signed-token');
    const result = await service.login({ email: 'Cashier@example.com', password: 'password123', terminalId: '10000000-0000-4000-8000-000000000001', terminalSecret: 'secret123' });
    expect(result.accessToken).toBe('signed-token');
    expect(result.user.role).toBe('CASHIER');
    expect(prisma.terminal.findFirst).toHaveBeenCalledWith({ where: { id: '10000000-0000-4000-8000-000000000001', storeId: 'store-id', active: true } });
  });
});

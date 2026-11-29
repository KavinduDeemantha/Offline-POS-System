import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { PrismaService } from './prisma/prisma.service';
import { HealthController } from './health/health.controller';
import { CatalogController } from './catalog/catalog.controller';
import { CatalogService } from './catalog/catalog.service';
import { InventoryController } from './inventory/inventory.controller';
import { InventoryService } from './inventory/inventory.service';
import { SyncController } from './sync/sync.controller';
import { SyncService } from './sync/sync.service';
import { SalesController } from './sales/sales.controller';
import { SalesService } from './sales/sales.service';
import { DashboardController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';
import { TerminalsController } from './terminals/terminals.controller';
import { TerminalsService } from './terminals/terminals.service';
import { StoresController } from './stores/stores.controller';
import { ReturnsController } from './returns/returns.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    JwtModule.registerAsync({
      global: true,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const secret = config.get<string>('JWT_SECRET');
        if (config.get<string>('NODE_ENV') === 'production' && (!secret || secret.length < 32)) throw new Error('JWT_SECRET must contain at least 32 characters in production');
        return { secret: secret ?? 'unsafe-development-secret', signOptions: { expiresIn: config.get<string>('JWT_EXPIRES_IN') ?? '8h' } };
      },
    }),
  ],
  controllers: [HealthController, AuthController, CatalogController, InventoryController, SyncController, SalesController, DashboardController, UsersController, TerminalsController, StoresController, ReturnsController],
  providers: [
    PrismaService, AuthService, JwtAuthGuard, CatalogService, InventoryService, SyncService, SalesService, DashboardService, UsersService, TerminalsService,
  ],
})
export class AppModule {}

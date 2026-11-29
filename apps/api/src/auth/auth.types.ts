import { RoleCode } from '@prisma/client';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  storeId: string;
  roles: RoleCode[];
  terminalId: string;
}

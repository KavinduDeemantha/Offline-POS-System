import 'dotenv/config';
import * as argon2 from 'argon2';
import { PrismaClient, RoleCode } from '@prisma/client';

const prisma = new PrismaClient();
const ids = {
  store: '10000000-0000-4000-8000-000000000001',
  terminalA: '10000000-0000-4000-8000-000000000002',
  terminalB: '10000000-0000-4000-8000-000000000003',
  admin: '10000000-0000-4000-8000-000000000004',
  category: '10000000-0000-4000-8000-000000000005',
  product: '10000000-0000-4000-8000-000000000006',
  variantS: '10000000-0000-4000-8000-000000000007',
  variantM: '10000000-0000-4000-8000-000000000008',
  variantL: '10000000-0000-4000-8000-000000000009',
};

async function main() {
  const store = await prisma.store.upsert({ where: { code: 'DARI' }, update: { name: 'Darimac Clothing' }, create: { id: ids.store, code: 'DARI', name: 'Darimac Clothing' } });
  for (const [code, name] of [[RoleCode.ADMIN, 'Administrator'], [RoleCode.MANAGER, 'Manager'], [RoleCode.CASHIER, 'Cashier']] as const) {
    await prisma.role.upsert({ where: { code }, update: { name }, create: { code, name } });
  }
  const terminalSecret = process.env.DEMO_TERMINAL_SECRET ?? 'Terminal123!';
  const terminalHash = await argon2.hash(terminalSecret);
  for (const [id, code, name] of [[ids.terminalA, 'T01', 'Front Counter'], [ids.terminalB, 'T02', 'Fitting Room Counter']]) {
    const terminal = await prisma.terminal.upsert({ where: { storeId_code: { storeId: store.id, code } }, update: { name, active: true, secretHash: terminalHash }, create: { id, storeId: store.id, code, name, secretHash: terminalHash } });
    await prisma.syncCursor.upsert({ where: { terminalId: terminal.id }, update: {}, create: { terminalId: terminal.id, lastSequence: 0 } });
  }
  const email = (process.env.DEMO_ADMIN_EMAIL ?? 'admin@darimac.local').toLowerCase();
  const passwordHash = await argon2.hash(process.env.DEMO_ADMIN_PASSWORD ?? 'ChangeMe123!');
  const user = await prisma.user.upsert({ where: { email }, update: { displayName: 'Demo Administrator', storeId: store.id, passwordHash, active: true }, create: { id: ids.admin, email, displayName: 'Demo Administrator', storeId: store.id, passwordHash } });
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: RoleCode.ADMIN } });
  await prisma.userRole.upsert({ where: { userId_roleId: { userId: user.id, roleId: adminRole.id } }, update: {}, create: { userId: user.id, roleId: adminRole.id } });
  const category = await prisma.category.upsert({ where: { id: ids.category }, update: { name: 'Basics', active: true }, create: { id: ids.category, name: 'Basics' } });
  const product = await prisma.product.upsert({ where: { id: ids.product }, update: { name: 'Everyday Cotton Tee', active: true, categoryId: category.id }, create: { id: ids.product, name: 'Everyday Cotton Tee', description: 'A soft cotton crew neck tee.', categoryId: category.id } });
  for (const [id, size, sku, barcode] of [
    [ids.variantS, 'S', 'TEE-NVY-S', '200000000001'], [ids.variantM, 'M', 'TEE-NVY-M', '200000000002'], [ids.variantL, 'L', 'TEE-NVY-L', '200000000003'],
  ]) {
    const variant = await prisma.productVariant.upsert({ where: { sku }, update: { barcode, size, color: 'Navy', retailPrice: '2490.00', active: true }, create: { id, productId: product.id, sku, barcode, size, color: 'Navy', retailPrice: '2490.00', costPrice: '1100.00' } });
    const priorInventory = await prisma.storeInventory.findUnique({ where: { storeId_variantId: { storeId: store.id, variantId: variant.id } } });
    if (!priorInventory) {
      await prisma.$transaction([
        prisma.storeInventory.create({ data: { storeId: store.id, variantId: variant.id, quantity: 10 } }),
        prisma.inventoryMovement.create({ data: { storeId: store.id, variantId: variant.id, type: 'OPENING_STOCK', quantityDelta: 10, reason: 'Development seed opening stock' } }),
      ]);
    }
    const openingMovement = await prisma.inventoryMovement.findFirst({ where: { storeId: store.id, variantId: variant.id, type: 'OPENING_STOCK' } });
    if (!openingMovement) await prisma.inventoryMovement.create({ data: { storeId: store.id, variantId: variant.id, type: 'OPENING_STOCK', quantityDelta: 10, reason: 'Development seed opening stock' } });
  }
  console.log(`Seeded demo store ${store.code}, terminals T01/T02, and ${email}. Password and terminal secret are environment-configurable development credentials.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => prisma.$disconnect());

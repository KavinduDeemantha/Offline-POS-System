import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { CatalogService } from '../src/catalog/catalog.service';

const prisma = new PrismaService();
const catalog = new CatalogService(prisma);

describe('catalog management integration', () => {
  beforeAll(async () => prisma.$connect());
  afterAll(async () => prisma.$disconnect());

  it('creates product and first variant atomically, filters by category, and rolls back a duplicate SKU', async () => {
    const suffix = randomUUID();
    const categoryName = `Catalog Test ${suffix}`;
    const productName = `Catalog Product ${suffix}`;
    const duplicateProductName = `Duplicate Product ${suffix}`;
    const sku = `CAT-${suffix}`;
    const category = await prisma.category.create({ data: { name: categoryName } });
    try {
      const created = await catalog.createProductWithVariant({
        name: productName,
        categoryId: category.id,
        variant: { sku, barcode: `BAR-${suffix}`, size: 'M', color: 'Navy', retailPrice: 49.95 },
      });
      expect(created.product.name).toBe(productName);
      expect(created.variant.sku).toBe(sku);
      const filtered = await catalog.listProducts({ q: productName, categoryId: category.id });
      expect(filtered.items.some((row) => row.id === created.product.id)).toBe(true);

      await expect(catalog.createProductWithVariant({
        name: duplicateProductName,
        variant: { sku, size: 'L', color: 'Navy', retailPrice: 49.95 },
      })).rejects.toBeInstanceOf(ConflictException);
      expect(await prisma.product.count({ where: { name: duplicateProductName } })).toBe(0);
    } finally {
      await prisma.$transaction(async (tx) => {
        const products = await tx.product.findMany({ where: { name: { in: [productName, duplicateProductName] } }, select: { id: true } });
        const ids = products.map((product) => product.id);
        if (ids.length) {
          await tx.productVariant.deleteMany({ where: { productId: { in: ids } } });
          await tx.product.deleteMany({ where: { id: { in: ids } } });
        }
        await tx.category.delete({ where: { id: category.id } });
      });
    }
  });
});

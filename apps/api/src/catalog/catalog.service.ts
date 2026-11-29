import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../auth/auth.types';
import { CreateCategoryDto, CreateProductDto, CreateProductWithVariantDto, CreateVariantDto, UpdateProductDto, UpdateVariantDto } from './catalog.dto';

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthUser, query: { q?: string; cursor?: string; limit?: number }) {
    const limit = Math.min(Math.max(query.limit ?? 100, 1), 500);
    const q = query.q?.trim();
    const rows = await this.prisma.productVariant.findMany({
      where: { active: true, product: { active: true }, ...(q ? { OR: [{ sku: { contains: q, mode: 'insensitive' } }, { barcode: { contains: q } }, { product: { name: { contains: q, mode: 'insensitive' } } }] } : {}) },
      include: { product: { include: { category: true } }, inventory: { where: { storeId: user.storeId }, select: { quantity: true } } },
      orderBy: { sku: 'asc' }, take: limit + 1, ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
    });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit).map((row) => ({
      id: row.id, productId: row.productId, productName: row.product.name, category: row.product.category?.name ?? null,
      sku: row.sku, barcode: row.barcode, size: row.size, color: row.color,
      retailPrice: row.retailPrice.toFixed(2), costPrice: row.costPrice?.toFixed(2) ?? null,
      stock: row.inventory[0]?.quantity ?? 0, active: row.active,
    }));
    return { items, nextCursor: hasMore ? rows[limit - 1]?.id : null };
  }

  categories() { return this.prisma.category.findMany({ where: { active: true }, orderBy: { name: 'asc' } }); }
  async createCategory(dto: CreateCategoryDto) {
    try { return await this.prisma.category.create({ data: dto }); }
    catch (error) { if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Category name already exists'); throw error; }
  }

  async createProduct(dto: CreateProductDto) {
    try { return await this.prisma.product.create({ data: dto, include: { category: true } }); }
    catch (error) { if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Product conflicts with an existing record'); throw error; }
  }

  async createProductWithVariant(dto: CreateProductWithVariantDto) {
    const { variant, ...productData } = dto;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const product = await tx.product.create({ data: productData });
        const createdVariant = await tx.productVariant.create({ data: {
          ...variant, productId: product.id, retailPrice: new Prisma.Decimal(variant.retailPrice),
          costPrice: variant.costPrice === undefined ? undefined : new Prisma.Decimal(variant.costPrice),
        } });
        return { product, variant: createdVariant };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('SKU or barcode already exists');
      throw error;
    }
  }

  async listProducts(query: { q?: string; categoryId?: string; cursor?: string; limit?: number }) {
    const limit = Math.min(Math.max(query.limit ?? 100, 1), 250);
    const rows = await this.prisma.product.findMany({
      where: { ...(query.q?.trim() ? { name: { contains: query.q.trim(), mode: 'insensitive' as const } } : {}), ...(query.categoryId ? { categoryId: query.categoryId } : {}) },
      include: { category: true, variants: { orderBy: { sku: 'asc' }, take: 100, select: { id: true, sku: true, barcode: true, size: true, color: true, retailPrice: true, costPrice: true, active: true } } },
      orderBy: { name: 'asc' }, take: limit + 1, ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
    });
    const hasMore = rows.length > limit;
    return { items: rows.slice(0, limit), nextCursor: hasMore ? rows[limit - 1]?.id : null };
  }

  async updateProduct(id: string, dto: UpdateProductDto) {
    try { return await this.prisma.product.update({ where: { id }, data: dto, include: { category: true } }); }
    catch (error) { if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') throw new NotFoundException('Product not found'); throw error; }
  }

  async createVariant(dto: CreateVariantDto) {
    try { return await this.prisma.productVariant.create({ data: { ...dto, retailPrice: new Prisma.Decimal(dto.retailPrice), costPrice: dto.costPrice === undefined ? undefined : new Prisma.Decimal(dto.costPrice) } }); }
    catch (error) { if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('SKU or barcode already exists'); throw error; }
  }

  async updateVariant(id: string, dto: UpdateVariantDto) {
    const { retailPrice, costPrice, ...rest } = dto;
    try { return await this.prisma.productVariant.update({ where: { id }, data: { ...rest, ...(retailPrice === undefined ? {} : { retailPrice: new Prisma.Decimal(retailPrice) }), ...(costPrice === undefined ? {} : { costPrice: costPrice === null ? null : new Prisma.Decimal(costPrice) }) } }); }
    catch (error) { if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('SKU or barcode already exists'); if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') throw new NotFoundException('Variant not found'); throw error; }
  }
}

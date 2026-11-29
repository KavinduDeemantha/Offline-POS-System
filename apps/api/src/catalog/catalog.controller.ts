import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthUser } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { CatalogService } from './catalog.service';
import { CreateCategoryDto, CreateProductDto, CreateProductWithVariantDto, CreateVariantDto, UpdateProductDto, UpdateVariantDto } from './catalog.dto';

@ApiTags('catalog') @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}
  @Get('catalog') list(@CurrentUser() user: AuthUser, @Query('q') q?: string, @Query('cursor') cursor?: string, @Query('limit') limit?: string) { return this.catalog.list(user, { q, cursor, limit: limit ? Number(limit) : undefined }); }
  @Get('categories') categories() { return this.catalog.categories(); }
  @Post('categories') @Roles(RoleCode.ADMIN, RoleCode.MANAGER) createCategory(@Body() body: CreateCategoryDto) { return this.catalog.createCategory(body); }
  @Get('products') listProducts(@Query('q') q?: string, @Query('categoryId') categoryId?: string, @Query('cursor') cursor?: string, @Query('limit') limit?: string) { return this.catalog.listProducts({ q, categoryId, cursor, limit: limit ? Number(limit) : undefined }); }
  @Post('products') @Roles(RoleCode.ADMIN, RoleCode.MANAGER) createProduct(@Body() body: CreateProductDto) { return this.catalog.createProduct(body); }
  @Post('products/with-variant') @Roles(RoleCode.ADMIN, RoleCode.MANAGER) createProductWithVariant(@Body() body: CreateProductWithVariantDto) { return this.catalog.createProductWithVariant(body); }
  @Patch('products/:id') @Roles(RoleCode.ADMIN, RoleCode.MANAGER) updateProduct(@Param('id') id: string, @Body() body: UpdateProductDto) { return this.catalog.updateProduct(id, body); }
  @Post('variants') @Roles(RoleCode.ADMIN, RoleCode.MANAGER) createVariant(@Body() body: CreateVariantDto) { return this.catalog.createVariant(body); }
  @Patch('variants/:id') @Roles(RoleCode.ADMIN, RoleCode.MANAGER) updateVariant(@Param('id') id: string, @Body() body: UpdateVariantDto) { return this.catalog.updateVariant(id, body); }
}

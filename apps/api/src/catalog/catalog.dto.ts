import { Type } from 'class-transformer';
import { IsBoolean, IsDefined, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class CreateProductDto {
  @IsString() @MinLength(1) @MaxLength(180) name!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsUUID() categoryId?: string;
}

export class VariantFieldsDto {
  @IsString() @MinLength(1) @MaxLength(80) sku!: string;
  @IsOptional() @IsString() @MaxLength(80) barcode?: string;
  @IsString() @MinLength(1) @MaxLength(40) size!: string;
  @IsString() @MinLength(1) @MaxLength(60) color!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) retailPrice!: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) costPrice?: number;
}

export class CreateVariantDto extends VariantFieldsDto {
  @IsString() @IsUUID() productId!: string;
}

export class CreateProductWithVariantDto extends CreateProductDto {
  @IsDefined() @ValidateNested() @Type(() => VariantFieldsDto) variant!: VariantFieldsDto;
}

export class UpdateProductDto {
  @IsOptional() @IsString() @MaxLength(180) name?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class CreateCategoryDto {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsOptional() @IsUUID() parentId?: string;
}

export class UpdateVariantDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) sku?: string;
  @IsOptional() @IsString() @MaxLength(80) barcode?: string | null;
  @IsOptional() @IsString() @MaxLength(40) size?: string;
  @IsOptional() @IsString() @MaxLength(60) color?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) retailPrice?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) costPrice?: number | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

import { IsInt, IsString, IsUUID, MaxLength, MinLength, NotEquals } from 'class-validator';

export class AdjustmentDto {
  @IsUUID() variantId!: string;
  @IsInt() @NotEquals(0) quantityDelta!: number;
  @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}

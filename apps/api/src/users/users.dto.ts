import { IsBoolean, IsEmail, IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { RoleCode } from '@prisma/client';

export class CreateUserDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(2) @MaxLength(160) displayName!: string;
  @IsString() @MinLength(12) @MaxLength(128) password!: string;
  @IsEnum(RoleCode) role!: RoleCode;
}
export class UpdateUserDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(160) displayName?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

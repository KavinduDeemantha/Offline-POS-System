import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
export class CreateTerminalDto {
  @IsString() @MinLength(2) @MaxLength(32) code!: string;
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @IsString() @MinLength(16) @MaxLength(128) setupSecret!: string;
}
export class UpdateTerminalDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

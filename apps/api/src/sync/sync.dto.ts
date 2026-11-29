import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsEnum, IsInt, IsObject, IsUUID, Max, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { SyncEventType } from '@prisma/client';

export class SyncEventDto {
  @IsUUID() eventId!: string;
  @IsEnum(SyncEventType) eventType!: SyncEventType;
  @IsUUID() terminalId!: string;
  @IsInt() @Min(1) sequenceNumber!: number;
  @IsInt() @Min(1) @Max(1) schemaVersion!: number;
  @IsUUID() aggregateId!: string;
  @IsDateString() occurredAt!: string;
  @IsObject() payload!: Record<string, unknown>;
}

export class SyncBatchDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => SyncEventDto)
  events!: SyncEventDto[];
}

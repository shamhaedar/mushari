import { Transform, Type } from 'class-transformer';
import {
    IsDate,IsInt,
    IsBoolean,IsNotEmpty,IsOptional,IsString,
    Max,MaxLength,Min,
} from 'class-validator';

export class CreateTaskDto {
    @Type(() => Number)
    @IsInt()
    @Min(1)
    assistantId: number;

    @Type(() => Number)
    @IsInt()
    @Min(1)
    categoryId: number;

    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @IsNotEmpty()
    @MaxLength(1000)
    description: string;

    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @IsOptional()
    @IsNotEmpty()
    @MaxLength(255)
    address: string;

    @IsOptional()
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @MaxLength(2048)
    attachmentUrl?: string;

    @IsOptional()
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @MaxLength(255)
    preferredStore?: string;

    @IsOptional()
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @MaxLength(255)
    pickupAddress?: string;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(0)
    estimatedBudget?: number;

    @IsOptional()
    @Transform(({ value }) =>
        value === 'true' ? true : value === 'false' ? false : value,
    )
    @IsBoolean()
    sendProgressUpdates?: boolean;

    @Type(() => Date)
    @IsDate()
    scheduledAt: Date;

    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(12)
    hours: number;
}
import { Transform, Type } from 'class-transformer';
import {
    IsDate,IsInt,
    IsNotEmpty,IsString,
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
    @IsNotEmpty()
    @MaxLength(255)
    address: string;

    @Type(() => Date)
    @IsDate()
    scheduledAt: Date;

    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(12)
    hours: number;
}
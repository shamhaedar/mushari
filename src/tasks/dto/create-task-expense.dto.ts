import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class CreateTaskExpenseDto {
    @ApiProperty({ example: 'Parking fee', maxLength: 500 })
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @IsNotEmpty()
    @MaxLength(500)
    description: string;

    @ApiProperty({ example: 2500, minimum: 1 })
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(2147483647)
    amount: number;

    @ApiPropertyOptional({ maxLength: 2048 })
    @IsOptional()
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @MaxLength(2048)
    receiptUrl?: string;
}

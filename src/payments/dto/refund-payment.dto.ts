import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {IsNotEmpty,IsOptional,IsString,MaxLength,} from 'class-validator';

export class RefundPaymentDto {
    @ApiProperty({ example: 'Refund issued after cancellation' })
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @IsNotEmpty()
    @MaxLength(500)
    reason: string;

    @ApiPropertyOptional({ example: 'SC-REF-2026-001' })
    @IsOptional()
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @MaxLength(255)
    transferReference?: string;
}

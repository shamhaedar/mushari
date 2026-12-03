import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export class RequestSettlementDto {
    @ApiProperty({ example: 500, minimum: 1 })
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(2147483647)
    amount: number;
}

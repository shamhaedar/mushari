import { Type } from 'class-transformer';
import { IsInt, IsNumber, Max, Min } from 'class-validator';

export class TopupDto {
    @Type(() => Number)
    @IsInt()
    @Min(100)
    @Max(10000000)
    amount: number;
}
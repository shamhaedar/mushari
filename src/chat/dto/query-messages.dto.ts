import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class QueryMessagesDto {
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(100)
    limit: number = 30;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    beforeId?: number;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    afterId?: number;
}
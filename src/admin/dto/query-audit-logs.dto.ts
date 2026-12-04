import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class QueryAuditLogsDto {
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    page: number = 1;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(100)
    limit: number = 20;

    @IsOptional()
    @IsString()
    action?: string;

    @IsOptional()
    @IsString()
    entityType?: string;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    actorId?: number;
}

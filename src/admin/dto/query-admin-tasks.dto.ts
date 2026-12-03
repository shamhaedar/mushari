import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { TaskStatus } from '../../generated/prisma/browser.js';
import { AdminPaginationDto } from './admin-pagination.dto.js';

export class QueryAdminTasksDto extends AdminPaginationDto {
    @ApiPropertyOptional({ enum: TaskStatus })
    @IsOptional()
    @IsEnum(TaskStatus)
    status?: TaskStatus;

    @ApiPropertyOptional({ example: 1, minimum: 1 })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    categoryId?: number;

    @ApiPropertyOptional({ example: 'Damascus' })
    @IsOptional()
    @IsString()
    @MaxLength(100)
    area?: string;
}

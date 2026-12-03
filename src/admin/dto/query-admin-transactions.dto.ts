import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { TransactionType } from '../../generated/prisma/browser.js';
import { AdminPaginationDto } from './admin-pagination.dto.js';

export class QueryAdminTransactionsDto extends AdminPaginationDto {
    @ApiPropertyOptional({ enum: TransactionType })
    @IsOptional()
    @IsEnum(TransactionType)
    type?: TransactionType;
}

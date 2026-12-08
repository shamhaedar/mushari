import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { UrgentRequestStatus } from '../../generated/prisma/browser.js';
import { AdminPaginationDto } from '../../admin/dto/admin-pagination.dto.js';

export class QueryAdminUrgentRequestsDto extends AdminPaginationDto {
    @ApiPropertyOptional({ enum: UrgentRequestStatus })
    @IsOptional()
    @IsEnum(UrgentRequestStatus)
    status?: UrgentRequestStatus;
}

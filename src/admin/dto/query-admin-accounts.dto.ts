import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { Role, UserStatus, VerificationStatus } from '../../generated/prisma/browser.js';
import { AdminPaginationDto } from './admin-pagination.dto.js';

export class QueryAdminAccountsDto extends AdminPaginationDto {
    @ApiPropertyOptional({ enum: Role })
    @IsOptional()
    @IsEnum(Role)
    role?: Role;

    @ApiPropertyOptional({ enum: UserStatus })
    @IsOptional()
    @IsEnum(UserStatus)
    status?: UserStatus;

    @ApiPropertyOptional({ enum: VerificationStatus })
    @IsOptional()
    @IsEnum(VerificationStatus)
    verificationStatus?: VerificationStatus;
}

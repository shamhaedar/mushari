import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { SupportStatus } from '../../generated/prisma/browser.js';

export class UpdateSupportTicketStatusDto {
    @ApiProperty({ enum: SupportStatus })
    @IsEnum(SupportStatus)
    status: SupportStatus;
}

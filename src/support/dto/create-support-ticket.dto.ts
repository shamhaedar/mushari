import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { SupportTopic } from '../../generated/prisma/browser.js';

export class CreateSupportTicketDto {
    @ApiProperty({ enum: SupportTopic })
    @IsEnum(SupportTopic)
    topic: SupportTopic;

    @ApiProperty({ example: 'I need help with my booking', maxLength: 4000 })
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @IsNotEmpty()
    @MaxLength(4000)
    message: string;
}

import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {ArrayMaxSize,IsArray,IsDate,IsEnum,IsString,MaxLength,} from 'class-validator';
import { ExperienceLevel } from '../../generated/prisma/browser.js';

export class UpdateAssistantDto {
    @ApiPropertyOptional({
        example: 'Experienced assistant helping with errands and daily tasks',
        maxLength: 500,
    })

    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @MaxLength(500)
    bio?: string;

    @Type(() => Date)
    @IsDate()
    @ApiPropertyOptional({ type: String, format: 'date-time' })
    dateOfBirth?: Date;

    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @MaxLength(100)
    @ApiPropertyOptional({ example: 'Aleppo', maxLength: 100 })
    city?: string;

    @IsEnum(ExperienceLevel)
    @ApiPropertyOptional({ enum: ExperienceLevel })
    experienceLevel?: ExperienceLevel;

    @IsArray()
    @ArrayMaxSize(20)
    @IsString({ each: true })
    @ApiPropertyOptional({ type: [String], example: ['Shopping', 'Delivery'] })
    extraServices?: string[];

    @IsString()
    @MaxLength(2048)
    @ApiPropertyOptional({ maxLength: 2048 })
    imageUrl?: string;

    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @MaxLength(255)
    @ApiPropertyOptional({ example: 'Aleppo city center', maxLength: 255 })
    workArea?: string;
}
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
    IsNotEmpty,
    IsOptional,
    IsString,
    Matches,
    MaxLength,
} from 'class-validator';

export class UpdateUserDto {
    @ApiPropertyOptional({ example: 'Ahmad Al-Mansoor', maxLength: 100 })
    @IsOptional()
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    fullName?: string;

    @ApiPropertyOptional({ example: 'Ahmad', maxLength: 100 })
    @IsOptional()
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    firstName?: string;

    @ApiPropertyOptional({ example: 'Al-Mansoor', maxLength: 100 })
    @IsOptional()
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    lastName?: string;

    @ApiPropertyOptional({ example: '+963991234567' })
    @IsOptional()
    @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s+/g, '') : value))
    @Matches(/^\+?[0-9]{8,15}$/, { message: 'phone must be a valid phone number' })
    phone?: string;

    @ApiPropertyOptional({ example: 'ar', maxLength: 10 })
    @IsOptional()
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @IsNotEmpty()
    @MaxLength(10)
    preferredLanguage?: string;
}
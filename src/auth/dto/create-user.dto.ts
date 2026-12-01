import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Role } from '../../generated/prisma/enums.js';

export class CreateUserDto {
    @ApiPropertyOptional({ example: 'Ahmad Al-Mansoor', maxLength: 100 })
    @IsOptional()
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @MaxLength(100)
    fullName?: string;

    @ApiProperty({ example: '+963991234567' })
    @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s+/g, '') : value))
    @Matches(/^\+?[0-9]{8,15}$/, { message: 'phone must be a valid phone number' })
    @IsNotEmpty()
    phone: string;

    @ApiProperty({ example: 'StrongPass123!', minLength: 8, maxLength: 64 })
    @IsString()
    @MinLength(8)
    @MaxLength(64)
    password: string;

    @ApiProperty({ enum: [Role.CLIENT, Role.ASSISTANT], example: Role.ASSISTANT })
    @IsIn([Role.CLIENT, Role.ASSISTANT])
    role: Role;
}
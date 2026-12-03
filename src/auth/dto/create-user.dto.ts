import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
    IsIn,
    IsNotEmpty,
    IsString,
    Matches,
    MaxLength,
    MinLength,
    ValidateIf,
} from 'class-validator';
import { Role } from '../../generated/prisma/enums.js';

export class CreateUserDto {
    @ApiProperty({
        example: 'Ahmad Al-Mansoor',
        maxLength: 100,
        required: false,
        description: 'Legacy combined name; use firstName and lastName for new clients.',
    })
    @ValidateIf((dto: CreateUserDto) => dto.firstName === undefined && dto.lastName === undefined)
    @IsNotEmpty()
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @MaxLength(100)
    fullName?: string;

    @ApiProperty({ example: 'Ahmad', maxLength: 100, required: false })
    @ValidateIf((dto: CreateUserDto) => dto.fullName === undefined || dto.firstName !== undefined)
    @IsNotEmpty()
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @MaxLength(100)
    firstName?: string;

    @ApiProperty({ example: 'Al-Mansoor', maxLength: 100, required: false })
    @ValidateIf((dto: CreateUserDto) => dto.fullName === undefined || dto.lastName !== undefined)
    @IsNotEmpty()
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @MaxLength(100)
    lastName?: string;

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
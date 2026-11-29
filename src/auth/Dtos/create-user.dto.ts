import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Role } from '../../generated/prisma/enums.js';


export class CreateUserDto {
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    fullName: string;

    @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s+/g, '') : value))
    @Matches(/^\+?[0-9]{8,15}$/, { message: 'phone must be a valid phone number' })
    @IsNotEmpty()
    phone: string;

    @IsString()
    @MinLength(8)
    @MaxLength(64)
    password: string;

    @IsIn([Role.CLIENT, Role.ASSISTANT])
    role: Role;
}
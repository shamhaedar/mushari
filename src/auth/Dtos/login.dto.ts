import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

export class LoginDto {
    @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s+/g, '') : value))
    @IsNotEmpty()
    @Matches(/^\+?[0-9]{8,15}$/, { message: 'phone must be a valid phone number' })
    phone: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(128)
    password: string;
}
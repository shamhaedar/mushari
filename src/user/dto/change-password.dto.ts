import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
    @ApiProperty({ example: 'OldPass123!' })
    @IsString()
    @IsNotEmpty()
    oldPassword: string;

    @ApiProperty({ example: 'NewStrongPass123!', minLength: 8, maxLength: 64 })
    @IsString()
    @MinLength(8)
    @MaxLength(64)
    newPassword: string;
}
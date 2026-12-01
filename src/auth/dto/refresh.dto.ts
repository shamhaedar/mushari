import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class RefreshDto {
    @ApiProperty({ example: '1.a1b2c3d4e5f6...' })
    @IsString()
    @IsNotEmpty()
    refreshToken: string;
}
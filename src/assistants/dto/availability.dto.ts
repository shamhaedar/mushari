import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class AvailabilityDto {
    @ApiProperty({ example: true })
    @IsBoolean()
    isAvailable: boolean;
}
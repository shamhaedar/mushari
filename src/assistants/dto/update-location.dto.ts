import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNumber, Max, Min } from 'class-validator';

export class UpdateLocationDto {
    @ApiProperty({ example: 33.5138, minimum: -90, maximum: 90 })
    @Type(() => Number)
    @IsNumber({ allowNaN: false, allowInfinity: false })
    @Min(-90)
    @Max(90)
    latitude: number;

    @ApiProperty({ example: 36.2765, minimum: -180, maximum: 180 })
    @Type(() => Number)
    @IsNumber({ allowNaN: false, allowInfinity: false })
    @Min(-180)
    @Max(180)
    longitude: number;
}

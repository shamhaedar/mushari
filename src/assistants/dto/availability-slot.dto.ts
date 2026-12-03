import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export class AvailabilitySlotDto {
    @ApiProperty({ minimum: 0, maximum: 6, description: '0 is Sunday, 6 is Saturday' })
    @Type(() => Number)
    @IsInt()
    @Min(0)
    @Max(6)
    dayOfWeek: number;

    @ApiProperty({ minimum: 0, maximum: 1439 })
    @Type(() => Number)
    @IsInt()
    @Min(0)
    @Max(1439)
    startMinute: number;

    @ApiProperty({ minimum: 1, maximum: 1440 })
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(1440)
    endMinute: number;
}

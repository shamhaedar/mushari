import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, ValidateNested } from 'class-validator';
import { AvailabilitySlotDto } from './availability-slot.dto.js';

export class SetAvailabilitySlotsDto {
    @ApiProperty({ type: [AvailabilitySlotDto] })
    @IsArray()
    @ArrayMaxSize(28)
    @ValidateNested({ each: true })
    @Type(() => AvailabilitySlotDto)
    slots: AvailabilitySlotDto[];
}

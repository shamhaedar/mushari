import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsInt, Min } from 'class-validator';

export class SetAssistantServicesDto {
    @ApiProperty({ type: [Number], example: [1, 2] })
    @IsArray()
    @ArrayMaxSize(30)
    @ArrayUnique()
    @Type(() => Number)
    @IsInt({ each: true })
    @Min(1, { each: true })
    categoryIds: number[];
}

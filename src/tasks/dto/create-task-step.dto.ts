import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, MaxLength, Min } from 'class-validator';

export class CreateTaskStepDto {
    @ApiProperty({ example: 'Purchase groceries', maxLength: 255 })
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @IsNotEmpty()
    @MaxLength(255)
    title: string;

    @ApiProperty({ example: 0, minimum: 0 })
    @Type(() => Number)
    @IsInt()
    @Min(0)
    order: number;
}

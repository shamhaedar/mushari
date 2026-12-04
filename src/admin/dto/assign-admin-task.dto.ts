import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

export class AssignAdminTaskDto {
    @Type(() => Number)
    @IsInt()
    @Min(1)
    assistantId: number;
}

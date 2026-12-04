import { Type } from 'class-transformer';
import {
    IsArray,
    IsInt,
    IsNumber,
    IsOptional,
    Min,
    Max,
    ValidateNested,
} from 'class-validator';

class CategoryRateDto {
    @Type(() => Number)
    @IsInt()
    @Min(1)
    categoryId: number;

    @Type(() => Number)
    @IsInt()
    @Min(1)
    hourlyRate: number;
}

export class UpdateFinanceSettingsDto {
    @IsOptional()
    @Type(() => Number)
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(100)
    commissionRatePercent?: number;

    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => CategoryRateDto)
    categoryRates?: CategoryRateDto[];
}

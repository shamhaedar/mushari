import {
    Body,
    Controller,
    Get,
    Param,
    ParseIntPipe,
    Post,
    Query,
} from '@nestjs/common';
import { ReviewsService } from './reviews.service.js';
import { Auth } from '../common/decorators/auth.decorator.js';
import { Role } from '../generated/prisma/enums.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { CreateReviewDto } from './dto/create-review.dto.js';
import { QueryReviewsDto } from './dto/query-reviews.dto.js';


@Controller('reviews')
export class ReviewsController {
    constructor(private readonly reviewsService: ReviewsService) {}
    
    @Post()
    @Auth(Role.CLIENT)
    create(@CurrentUser('id') clientId: number, @Body() d: CreateReviewDto) {
        return this.reviewsService.create(clientId, d);
    }

    @Get('assistant/:assistantId')
    @Auth()
    findByAssistant(
        @Param('assistantId', ParseIntPipe) assistantId: number,
        @Query() q: QueryReviewsDto,
    ) {
        return this.reviewsService.findByAssistant(assistantId, q);
    }
}
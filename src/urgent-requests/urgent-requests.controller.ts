import { Body, Controller, Get, Param, ParseIntPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Auth } from '../common/decorators/auth.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../generated/prisma/browser.js';
import { CreateUrgentRequestDto } from './dto/create-urgent-request.dto.js';
import { UrgentRequestsService } from './urgent-requests.service.js';

@ApiTags('Urgent requests')
@ApiBearerAuth()
@Controller('urgent-requests')
export class UrgentRequestsController {
    constructor(private readonly urgentRequestsService: UrgentRequestsService) {}

    @Post()
    @Auth(Role.CLIENT)
    @Throttle({ default: { limit: 3, ttl: 60000 } })
    @ApiOperation({
        summary: 'Create an urgent assistant request',
        description: 'Creates a location-based urgent request and offers it to eligible assistants.',
    })
    create(@CurrentUser('id') clientId: number, @Body() d: CreateUrgentRequestDto) {
        return this.urgentRequestsService.create(clientId, d);
    }

    @Get('assistant/offers')
    @Auth(Role.ASSISTANT)
    @Throttle({ default: { limit: 25, ttl: 60000 } })
    @ApiOperation({
        summary: 'Poll current urgent offers',
        description: 'Returns open offers for the signed-in assistant; poll at most once every three seconds.',
    })
    getOffers(@CurrentUser('id') assistantId: number) {
        return this.urgentRequestsService.getOffers(assistantId);
    }

    @Get('me/status')
    @Auth(Role.CLIENT)
    @ApiOperation({
        summary: 'Get current urgent request status',
        description: 'Returns the latest urgent request and its normal task after acceptance.',
    })
    getMyStatus(@CurrentUser('id') clientId: number) {
        return this.urgentRequestsService.getMyStatus(clientId);
    }

    @Post(':id/accept')
    @Auth(Role.ASSISTANT)
    @Throttle({ default: { limit: 10, ttl: 60000 } })
    @ApiOperation({
        summary: 'Accept an urgent request offer',
        description: 'Claims the request if it remains open and the assistant is still eligible.',
    })
    accept(
        @CurrentUser('id') assistantId: number,
        @Param('id', ParseIntPipe) requestId: number,
    ) {
        return this.urgentRequestsService.accept(assistantId, requestId);
    }

}

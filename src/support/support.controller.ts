import {
    Body,
    Controller,
    Get,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Query,
} from '@nestjs/common';
import { Auth } from '../common/decorators/auth.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../generated/prisma/browser.js';
import type { AuthUser } from '../common/types/auth-user.type.js';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto.js';
import { QuerySupportTicketsDto } from './dto/query-support-tickets.dto.js';
import { UpdateSupportTicketStatusDto } from './dto/update-support-ticket-status.dto.js';
import { SupportService } from './support.service.js';

@Controller('support-tickets')
export class SupportController {
    constructor(private readonly supportService: SupportService) {}

    @Post()
    @Auth()
    create(@CurrentUser('id') userId: number, @Body() d: CreateSupportTicketDto) {
        return this.supportService.create(userId, d);
    }

    @Get()
    @Auth()
    findAll(@CurrentUser() user: AuthUser, @Query() q: QuerySupportTicketsDto) {
        return this.supportService.findAll(user, q);
    }

    @Get(':id')
    @Auth()
    findOne(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
        return this.supportService.findOne(user, id);
    }

    @Patch(':id/status')
    @Auth(Role.ADMIN)
    updateStatus(
        @Param('id', ParseIntPipe) id: number,
        @Body() d: UpdateSupportTicketStatusDto,
    ) {
        return this.supportService.updateStatus(id, d);
    }
}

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
import { ChatService } from './chat.service.js';
import { Role } from '../generated/prisma/browser.js';
import { QueryRoomsDto } from './dto/query-rooms.dto.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { QueryMessagesDto } from './dto/query-messages.dto.js';
import { SendMessageDto } from './dto/send-message.dto.js';
import { Auth } from '../common/decorators/auth.decorator.js';
import { Throttle } from '@nestjs/throttler';


@Controller('chat')
export class ChatController {
    constructor(private readonly chatService: ChatService) {}

    @Get('rooms')
    @Auth(Role.CLIENT, Role.ASSISTANT)
    findRooms(@CurrentUser('id') userId: number, @Query() q: QueryRoomsDto) {
        return this.chatService.findRooms(userId, q);
    }

    @Get('tasks/:taskId/messages')
    @Auth(Role.CLIENT, Role.ASSISTANT)
    getMessages(
        @CurrentUser('id') userId: number,
        @Param('taskId', ParseIntPipe) taskId: number,
        @Query() q: QueryMessagesDto,
    ) {
        return this.chatService.getMessages(userId, taskId, q);
    }

    @Post('tasks/:taskId/messages')
    @Auth(Role.CLIENT, Role.ASSISTANT)
    @Throttle({ default: { limit: 20, ttl: 60000 } })
    send(
        @CurrentUser('id') userId: number,
        @Param('taskId', ParseIntPipe) taskId: number,
        @Body() d: SendMessageDto,
    ) {
        return this.chatService.send(userId, taskId, d);
    }

    @Patch('tasks/:taskId/read')
    @Auth(Role.CLIENT, Role.ASSISTANT)
    markRead(
        @CurrentUser('id') userId: number,
        @Param('taskId', ParseIntPipe) taskId: number,
    ) {
        return this.chatService.markRead(userId, taskId);
    }
}
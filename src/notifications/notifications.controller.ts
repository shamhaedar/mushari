import { Controller, Get, Param, ParseIntPipe, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationsService } from './notifications.service.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { QueryNotificationsDto } from './dto/query-notifications.dto.js';
import { Auth } from '../common/decorators/auth.decorator.js';


@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
    constructor(private readonly notificationsService: NotificationsService) {}

    @Get()
    @Auth()
    @ApiOperation({
        summary: 'List current user notifications',
        description: 'Returns paginated notifications for the authenticated user, optionally filtered to unread items.',
    })
    findAll(@CurrentUser('id') userId: number, @Query() q: QueryNotificationsDto) {
        return this.notificationsService.findAll(userId, q);
    }

    @Get('unread-count')
    @Auth()
    @ApiOperation({
        summary: 'Get unread notifications count',
    })
    unreadCount(@CurrentUser('id') userId: number) {
        return this.notificationsService.unreadCount(userId);
    }

    @Patch('read-all')
    @Auth()
    @ApiOperation({
        summary: 'Mark all current user notifications as read',
    })
    markAllRead(@CurrentUser('id') userId: number) {
        return this.notificationsService.markAllRead(userId);
    }

    @Patch(':id/read')
    @Auth()
    @ApiOperation({
        summary: 'Mark a specific notification as read',
    })
    markRead(
        @CurrentUser('id') userId: number,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.notificationsService.markRead(userId, id);
    }
}
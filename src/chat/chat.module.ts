import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';


@Module({
    imports: [NotificationsModule],
    controllers: [ChatController],
    providers: [ChatService],
})
export class ChatModule {}
import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SupportController } from './support.controller.js';
import { SupportService } from './support.service.js';

@Module({
    imports: [NotificationsModule],
    controllers: [SupportController],
    providers: [SupportService],
})
export class SupportModule {}

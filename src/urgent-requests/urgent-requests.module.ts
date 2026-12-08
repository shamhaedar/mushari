import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { UrgentRequestsController } from './urgent-requests.controller.js';
import { UrgentRequestsService } from './urgent-requests.service.js';

@Module({
    imports: [NotificationsModule],
    controllers: [UrgentRequestsController],
    providers: [UrgentRequestsService],
    exports: [UrgentRequestsService],
})
export class UrgentRequestsModule {}

import { Module } from '@nestjs/common';
import { WalletModule } from '../wallet/wallet.module.js';
import { TasksController } from './tasks.controller.js';
import { TasksService } from './tasks.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';


@Module({
    imports: [WalletModule,NotificationsModule],
    controllers: [TasksController],
    providers: [TasksService],
})
export class TasksModule {}
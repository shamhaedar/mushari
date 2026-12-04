import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { WalletModule } from '../wallet/wallet.module.js';

@Module({
    imports: [NotificationsModule, WalletModule],
    controllers: [AdminController],
    providers: [AdminService],
})
export class AdminModule {}

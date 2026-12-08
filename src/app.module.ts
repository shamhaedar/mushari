import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuthModule } from './auth/auth.module.js';
import { UserModule } from './user/user.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { WalletModule } from './wallet/wallet.module.js';
import { TasksModule } from './tasks/tasks.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { AssistantsModule } from './assistants/assistants.module.ts.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { ChatModule } from './chat/chat.module.js';
import { VerificationModule } from './verification/verification.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { SupportModule } from './support/support.module.js';
import { AdminModule } from './admin/admin.module.js';
import { UrgentRequestsModule } from './urgent-requests/urgent-requests.module.js';



@Module({
    imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        ThrottlerModule.forRoot([{ ttl: 60000, limit: 100 }]),
        PrismaModule,
        AuthModule,
        UserModule,
        CategoriesModule,
        WalletModule,
        TasksModule,
        ReviewsModule,
        AssistantsModule,
        NotificationsModule,
         ChatModule,
         VerificationModule,
         PaymentsModule,
         SupportModule,
         AdminModule,
         UrgentRequestsModule,
    ],
    controllers: [],
    providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
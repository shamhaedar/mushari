import { describe, expect, it, vi } from 'vitest';
import { NotificationType, Prisma } from '../generated/prisma/browser.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from './notifications.service.js';

describe('NotificationsService preferences', () => {
    it('skips task-offer notifications when the user opted out', async () => {
        const tx = {
            notificationPreference: {
                findUnique: vi.fn().mockResolvedValue({
                    taskOffers: false,
                    taskStatus: true,
                    productUpdates: false,
                }),
            },
            notification: { create: vi.fn() },
        };
        const service = new NotificationsService({} as PrismaService);

        await service.create(tx as unknown as Prisma.TransactionClient, {
            userId: 8,
            type: NotificationType.TASK_STATUS,
            title: 'New task',
            body: 'A new task is available',
            preference: 'taskOffers',
        });

        expect(tx.notification.create).not.toHaveBeenCalled();
    });
});

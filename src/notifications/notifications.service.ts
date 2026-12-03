import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { NotificationType, Prisma } from '../generated/prisma/browser.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueryNotificationsDto } from './dto/query-notifications.dto.js';
import { UpdateNotificationPreferencesDto } from './dto/update-notification-preferences.dto.js';

type NotificationPreferenceKey = 'taskOffers' | 'taskStatus' | 'productUpdates';

interface CreateNotificationInput {
    userId: number;
    type: NotificationType;
    title: string;
    body: string;
    taskId?: number;
    preference?: NotificationPreferenceKey;
}

const NOTIFICATION_SELECT = {
    id: true,
    type: true,
    title: true,
    body: true,
    taskId: true,
    readAt: true,
    createdAt: true,
} satisfies Prisma.NotificationSelect;

@Injectable()
export class NotificationsService {
    constructor(private readonly prisma: PrismaService) {}

    //1 used by other modules inside their own $transaction
    async create(tx: Prisma.TransactionClient, d: CreateNotificationInput) {
        const { preference, ...notification } = d;
        if (preference) {
            const preferences = await tx.notificationPreference.findUnique({
                where: { userId: d.userId },
                select: { taskOffers: true, taskStatus: true, productUpdates: true },
            });
            if (preferences && !preferences[preference]) {
                return;
            }
        }
        await tx.notification.create({ data: notification });
    }

    async getPreferences(userId: number) {
        const preferences = await this.prisma.notificationPreference.findUnique({
            where: { userId },
        });
        return preferences ?? {
            taskOffers: true,
            taskStatus: true,
            productUpdates: false,
        };
    }

    async updatePreferences(
        userId: number,
        d: UpdateNotificationPreferencesDto,
    ) {
        const data = {
            ...(d.taskOffers !== undefined && { taskOffers: d.taskOffers }),
            ...(d.taskStatus !== undefined && { taskStatus: d.taskStatus }),
            ...(d.productUpdates !== undefined && { productUpdates: d.productUpdates }),
        };
        if (Object.keys(data).length === 0) {
            throw new BadRequestException('at least one notification preference is required');
        }

        return this.prisma.notificationPreference.upsert({
            where: { userId },
            create: { userId, ...data },
            update: data,
        });
    }

    async findAll(userId: number, q: QueryNotificationsDto) {
        //1
        const where: Prisma.NotificationWhereInput = {
            userId,
            ...(q.unreadOnly && { readAt: null }),
        };

        //2
        const [items, total, unreadCount] = await this.prisma.$transaction([
            this.prisma.notification.findMany({
                where,
                select: NOTIFICATION_SELECT,
                orderBy: { id: 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
            }),
            this.prisma.notification.count({ where }),
            this.prisma.notification.count({ where: { userId, readAt: null } }),
        ]);

        return {
            items,
            meta: {
                total,
                page: q.page,
                limit: q.limit,
                totalPages: Math.ceil(total / q.limit),
                unreadCount,
            },
        };
    }

    async unreadCount(userId: number) {
        const count = await this.prisma.notification.count({
            where: { userId, readAt: null },
        });

        return { count };
    }

    async markRead(userId: number, id: number) {
        //1
        const notification = await this.prisma.notification.findFirst({
            where: { id, userId },
        });

        if (!notification) {
            throw new NotFoundException('notification not found');
        }

        //2
        if (!notification.readAt) {
            await this.prisma.notification.update({
                where: { id },
                data: { readAt: new Date() },
            });
        }

        return { message: 'notification marked as read' };
    }

    async markAllRead(userId: number) {
        const { count } = await this.prisma.notification.updateMany({
            where: { userId, readAt: null },
            data: { readAt: new Date() },
        });

        return { message: 'all notifications marked as read', updated: count };
    }
}
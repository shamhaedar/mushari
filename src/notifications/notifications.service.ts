import { Injectable, NotFoundException } from '@nestjs/common';
import { NotificationType, Prisma } from '../generated/prisma/browser.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueryNotificationsDto } from './dto/query-notifications.dto.js';


interface CreateNotificationInput {
    userId: number;
    type: NotificationType;
    title: string;
    body: string;
    taskId?: number;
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
        await tx.notification.create({ data: d });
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
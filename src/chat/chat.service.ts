import {BadRequestException,ConflictException,Injectable,NotFoundException,} from '@nestjs/common';
import { NotificationType, Prisma, TaskStatus } from '../generated/prisma/browser.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { QueryRoomsDto } from './dto/query-rooms.dto.js';
import { QueryMessagesDto } from './dto/query-messages.dto.js';
import { SendMessageDto } from './dto/send-message.dto.js';
import { formatUserName } from '../common/utils/user-name.js';


const OPEN_STATUSES: TaskStatus[] = [
    TaskStatus.PENDING,
    TaskStatus.ACCEPTED,
    TaskStatus.ON_THE_WAY,
    TaskStatus.IN_PROGRESS,
    TaskStatus.PENDING_CLIENT_REVIEW,
    TaskStatus.AWAITING_PAYMENT,
];

const MESSAGE_SELECT = {
    id: true,
    senderId: true,
    content: true,
    readAt: true,
    createdAt: true,
} satisfies Prisma.MessageSelect;

@Injectable()
export class ChatService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly notificationsService: NotificationsService,
    ) {}

   
    private async getRoom(userId: number, taskId: number) {
        const room = await this.prisma.chatRoom.findUnique({
            where: { taskId },
            include: {
                task: { select: { clientId: true, assistantId: true, status: true } },
            },
        });

        if (!room || (room.task.clientId !== userId && room.task.assistantId !== userId)) {
            throw new NotFoundException('chat not found');
        }

        return room;
    }

    async findRooms(userId: number, q: QueryRoomsDto) {
        
        const where: Prisma.ChatRoomWhereInput = {
            task: { OR: [{ clientId: userId }, { assistantId: userId }] },
            messages: { some: {} },
        };

        
        const [rooms, total] = await this.prisma.$transaction([
            this.prisma.chatRoom.findMany({
                where,
                orderBy: { id: 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
                select: {
                    id: true,
                    taskId: true,
                    task: {
                        select: {
                            status: true,
                            client: { select: { id: true, firstName: true, lastName: true } },
                            assistant: { select: { id: true, firstName: true, lastName: true } },
                        },
                    },
                    messages: {
                        orderBy: { id: 'desc' },
                        take: 1,
                        select: MESSAGE_SELECT,
                    },
                    _count: {
                        select: {
                            messages: { where: { senderId: { not: userId }, readAt: null } },
                        },
                    },
                },
            }),
            this.prisma.chatRoom.count({ where }),
        ]);

        
        const items = rooms.map((r) => ({
            roomId: r.id,
            taskId: r.taskId,
            taskStatus: r.task.status,
            otherUser: (() => {
                const other = r.task.client.id === userId ? r.task.assistant : r.task.client;
                return {
                    id: other.id,
                    fullName: formatUserName(other.firstName, other.lastName),
                };
            })(),
            lastMessage: r.messages[0] ?? null,
            unreadCount: r._count.messages,
        }));

        return {
            items,
            meta: {
                total,
                page: q.page,
                limit: q.limit,
                totalPages: Math.ceil(total / q.limit),
            },
        };
    }

    async getMessages(userId: number, taskId: number, q: QueryMessagesDto) {
       
        if (q.beforeId && q.afterId) {
            throw new BadRequestException('use beforeId or afterId, not both');
        }

        
        const room = await this.getRoom(userId, taskId);

       
        const rows = await this.prisma.message.findMany({
            where: {
                roomId: room.id,
                ...(q.afterId && { id: { gt: q.afterId } }),
                ...(q.beforeId && { id: { lt: q.beforeId } }),
            },
            orderBy: { id: q.afterId ? 'asc' : 'desc' },
            take: q.limit + 1,
            select: MESSAGE_SELECT,
        });

       
        const hasMore = rows.length > q.limit;
        const items = rows.slice(0, q.limit);

        if (!q.afterId) {
            items.reverse();
        }

        return {
            items,
            meta: {
                limit: q.limit,
                hasMore,
                isOpen: OPEN_STATUSES.includes(room.task.status),
            },
        };
    }

    async send(userId: number, taskId: number, d: SendMessageDto) {
       
        const room = await this.getRoom(userId, taskId);

        
        if (!OPEN_STATUSES.includes(room.task.status)) {
            throw new ConflictException('chat is closed for this task');
        }

      
        const recipientId =
            room.task.clientId === userId ? room.task.assistantId : room.task.clientId;

        return this.prisma.$transaction(async (tx) => {
           
            const message = await tx.message.create({
                data: { roomId: room.id, senderId: userId, content: d.content },
                select: MESSAGE_SELECT,
            });

            
            const pending = await tx.notification.findFirst({
                where: {
                    userId: recipientId,
                    taskId,
                    type: NotificationType.NEW_MESSAGE,
                    readAt: null,
                },
                select: { id: true },
            });

            if (!pending) {
                await this.notificationsService.create(tx, {
                    userId: recipientId,
                    type: NotificationType.NEW_MESSAGE,
                    title: `New message on task #${taskId}`,
                    body: 'You have a new message',
                    taskId,
                });
            }

            return message;
        });
    }

    async markRead(userId: number, taskId: number) {
        
        const room = await this.getRoom(userId, taskId);

        
        const [messages] = await this.prisma.$transaction([
            this.prisma.message.updateMany({
                where: { roomId: room.id, senderId: { not: userId }, readAt: null },
                data: { readAt: new Date() },
            }),
            this.prisma.notification.updateMany({
                where: {
                    userId,
                    taskId,
                    type: NotificationType.NEW_MESSAGE,
                    readAt: null,
                },
                data: { readAt: new Date() },
            }),
        ]);

        return { message: 'messages marked as read', updated: messages.count };
    }
}
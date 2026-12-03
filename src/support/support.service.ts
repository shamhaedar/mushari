import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { NotificationType, Prisma, Role } from '../generated/prisma/browser.js';
import { AuthUser } from '../common/types/auth-user.type.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto.js';
import { QuerySupportTicketsDto } from './dto/query-support-tickets.dto.js';
import { UpdateSupportTicketStatusDto } from './dto/update-support-ticket-status.dto.js';

@Injectable()
export class SupportService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly notificationsService: NotificationsService,
    ) {}

    create(userId: number, d: CreateSupportTicketDto) {
        return this.prisma.supportTicket.create({
            data: { userId, topic: d.topic, message: d.message },
        });
    }

    async findAll(user: AuthUser, q: QuerySupportTicketsDto) {
        const where: Prisma.SupportTicketWhereInput = {
            ...(user.role !== Role.ADMIN && { userId: user.id }),
            ...(q.status && { status: q.status }),
        };
        const [items, total] = await this.prisma.$transaction([
            this.prisma.supportTicket.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
            }),
            this.prisma.supportTicket.count({ where }),
        ]);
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

    async findOne(user: AuthUser, id: number) {
        const ticket = await this.prisma.supportTicket.findUnique({ where: { id } });
        if (!ticket) {
            throw new NotFoundException('support ticket not found');
        }
        if (user.role !== Role.ADMIN && ticket.userId !== user.id) {
            throw new NotFoundException('support ticket not found');
        }
        return ticket;
    }

    async updateStatus(id: number, d: UpdateSupportTicketStatusDto) {
        return this.prisma.$transaction(async (tx) => {
            const ticket = await tx.supportTicket.findUnique({ where: { id } });
            if (!ticket) {
                throw new NotFoundException('support ticket not found');
            }
            if (ticket.status === d.status) {
                return ticket;
            }

            const changed = await tx.supportTicket.updateMany({
                where: { id, status: ticket.status },
                data: { status: d.status },
            });
            if (changed.count === 0) {
                throw new ConflictException('support ticket status changed, reload and retry');
            }

            const updated = await tx.supportTicket.findUniqueOrThrow({ where: { id } });
            await this.notificationsService.create(tx, {
                userId: ticket.userId,
                type: NotificationType.SUPPORT,
                title: `Support ticket #${id} updated`,
                body: `Your support ticket status is now ${d.status}`,
            });
            return updated;
        });
    }
}

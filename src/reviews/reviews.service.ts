import {
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateReviewDto } from './dto/create-review.dto.js';
import { TaskStatus } from '../generated/prisma/browser.js';
import { QueryReviewsDto } from './dto/query-reviews.dto.js';
import { formatUserName } from '../common/utils/user-name.js';



@Injectable()   
export class ReviewsService {
    constructor(private readonly prisma: PrismaService) {}

    async create(clientId: number, d: CreateReviewDto) {
        //1
        const task = await this.prisma.task.findUnique({
            where: { id: d.taskId },
        });

        if (!task || task.clientId !== clientId) {
            throw new NotFoundException('task not found');
        }

        //2
        if (task.status !== TaskStatus.COMPLETED) {
            throw new ConflictException('only completed tasks can be reviewed');
        }

        try {
            return await this.prisma.$transaction(async (tx) => {
                //3
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(2, ${task.assistantId}::int)`;

                //4
                const review = await tx.review.create({
                    data: {
                        taskId: task.id,
                        clientId,
                        assistantId: task.assistantId,
                        rating: d.rating,
                        comment: d.comment,
                    },
                    select: {
                        id: true,
                        taskId: true,
                        rating: true,
                        comment: true,
                        createdAt: true,
                    },
                });

                //5
                const stats = await tx.review.aggregate({
                    where: { assistantId: task.assistantId },
                    _avg: { rating: true },
                    _count: { rating: true },
                });

                //6
                await tx.assistantProfile.update({
                    where: { userId: task.assistantId },
                    data: {
                        ratingAvg: Math.round((stats._avg.rating ?? 0) * 10) / 10,
                        ratingCount: stats._count.rating,
                    },
                });

                return review;
            });
        } catch (e) {
            if ((e as { code?: string }).code === 'P2002') {
                throw new ConflictException('task already reviewed');
            }
            throw e;
        
        }
    }

    async findByAssistant(assistantId: number, q: QueryReviewsDto) {
        //1
        const profile = await this.prisma.assistantProfile.findUnique({
            where: { userId: assistantId },
            select: { ratingAvg: true },
        });

        if (!profile) {
            throw new NotFoundException('assistant not found');
        }

        //2
        const [rows, total] = await this.prisma.$transaction([
            this.prisma.review.findMany({
                where: { assistantId },
                orderBy: { id: 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
                select: {
                    id: true,
                    rating: true,
                    comment: true,
                    createdAt: true,
                    client: { select: { id: true, firstName: true, lastName: true } },
                },
            }),
            this.prisma.review.count({ where: { assistantId } }),
        ]);
        const items = rows.map(({ client, ...review }) => ({
            ...review,
            client: {
                id: client.id,
                fullName: formatUserName(client.firstName, client.lastName),
            },
        }));

        //3
        const groups = await this.prisma.review.groupBy({
            by: ['rating'],
            where: { assistantId },
            _count: { _all: true },
        });

        const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

        for (const g of groups) {
            distribution[g.rating] = g._count._all;
        }

        return {
            items,
            meta: {
                total,
                page: q.page,
                limit: q.limit,
                totalPages: Math.ceil(total / q.limit),
                ratingAvg: profile.ratingAvg,
                distribution,
            },
        };
    }
}
import { Injectable } from '@nestjs/common';
import {
    PaymentStatus,
    Prisma,
    Role,
    TaskStatus,
    TransactionType,
    UserStatus,
    VerificationStatus,
} from '../generated/prisma/browser.js';
import { formatUserName } from '../common/utils/user-name.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueryAdminAccountsDto } from './dto/query-admin-accounts.dto.js';
import { QueryAdminTasksDto } from './dto/query-admin-tasks.dto.js';
import { QueryAdminTransactionsDto } from './dto/query-admin-transactions.dto.js';
import { QueryAdminReviewsDto } from './dto/query-admin-reviews.dto.js';

const TASK_INCLUDE = {
    category: { select: { id: true, name: true } },
    client: { select: { id: true, firstName: true, lastName: true, phone: true } },
    assistant: { select: { id: true, firstName: true, lastName: true, phone: true } },
} satisfies Prisma.TaskInclude;

const taskWithNames = <
    T extends {
        client: { id: number; firstName: string; lastName: string; phone: string };
        assistant: { id: number; firstName: string; lastName: string; phone: string };
    },
>(
    task: T,
) => ({
    ...task,
    client: {
        id: task.client.id,
        fullName: formatUserName(task.client.firstName, task.client.lastName),
        phone: task.client.phone,
    },
    assistant: {
        id: task.assistant.id,
        fullName: formatUserName(task.assistant.firstName, task.assistant.lastName),
        phone: task.assistant.phone,
    },
});

@Injectable()
export class AdminService {
    constructor(private readonly prisma: PrismaService) {}

    private dateRange(days: number) {
        const to = new Date();
        const from = new Date(to);
        from.setDate(from.getDate() - days);
        return { from, to };
    }

    async getAnalyticsOverview(days: number) {
        const { from, to } = this.dateRange(days);
        const createdAt = { gte: from, lte: to };

        const [
            totalRequests,
            completedRequests,
            grossBookingVolume,
            platformNetRevenue,
            totalPayouts,
            weeklyTrend,
            recentTasks,
        ] = await Promise.all([
            this.prisma.task.count({ where: { createdAt } }),
            this.prisma.task.count({
                where: { createdAt, status: TaskStatus.COMPLETED },
            }),
            this.prisma.payment.aggregate({
                where: { createdAt, status: PaymentStatus.VERIFIED },
                _sum: { amount: true },
            }),
            this.prisma.transaction.aggregate({
                where: { createdAt, type: TransactionType.COMMISSION },
                _sum: { amount: true },
            }),
            this.prisma.transaction.aggregate({
                where: { createdAt, type: TransactionType.PAYOUT },
                _sum: { amount: true },
            }),
            this.prisma.$queryRaw<
                { week: Date; requests: number; completed: number }[]
            >`
                SELECT date_trunc('week', "createdAt") AS week,
                    COUNT(*)::int AS requests,
                    COUNT(*) FILTER (WHERE "status" = 'COMPLETED')::int AS completed
                FROM "Task"
                WHERE "createdAt" >= ${from} AND "createdAt" <= ${to}
                GROUP BY week
                ORDER BY week
            `,
            this.prisma.task.findMany({
                where: { createdAt },
                include: TASK_INCLUDE,
                orderBy: { createdAt: 'desc' },
                take: 8,
            }),
        ]);

        return {
            periodDays: days,
            from,
            to,
            totalRequests,
            completedRequests,
            grossBookingVolumeCents: grossBookingVolume._sum.amount ?? 0,
            platformNetRevenueCents: platformNetRevenue._sum.amount ?? 0,
            payoutsCents: totalPayouts._sum.amount ?? 0,
            weeklyTrend,
            recentOperations: recentTasks.map(taskWithNames),
        };
    }

    async getOperationsSummary(days: number) {
        const { from, to } = this.dateRange(days);
        const groups = await this.prisma.task.groupBy({
            by: ['status'],
            where: { createdAt: { gte: from, lte: to } },
            _count: { _all: true },
        });
        const counts: Record<TaskStatus, number> = {
            [TaskStatus.PENDING]: 0,
            [TaskStatus.ACCEPTED]: 0,
            [TaskStatus.ON_THE_WAY]: 0,
            [TaskStatus.IN_PROGRESS]: 0,
            [TaskStatus.PENDING_CLIENT_REVIEW]: 0,
            [TaskStatus.AWAITING_PAYMENT]: 0,
            [TaskStatus.COMPLETED]: 0,
            [TaskStatus.CANCELLED]: 0,
            [TaskStatus.REJECTED]: 0,
        };

        for (const group of groups) {
            counts[group.status] = group._count._all;
        }

        return {
            periodDays: days,
            totalRequests: Object.values(counts).reduce((sum, count) => sum + count, 0),
            awaitingAssignment: counts[TaskStatus.PENDING],
            inProgress:
                counts[TaskStatus.ACCEPTED] +
                counts[TaskStatus.ON_THE_WAY] +
                counts[TaskStatus.IN_PROGRESS] +
                counts[TaskStatus.PENDING_CLIENT_REVIEW] +
                counts[TaskStatus.AWAITING_PAYMENT],
            completed: counts[TaskStatus.COMPLETED],
            countsByStatus: counts,
        };
    }

    async getOperationsRequests(q: QueryAdminTasksDto) {
        const where: Prisma.TaskWhereInput = {
            ...(q.status && { status: q.status }),
            ...(q.categoryId && { categoryId: q.categoryId }),
            ...(q.area && { address: { contains: q.area, mode: 'insensitive' } }),
            ...(q.search && {
                OR: [
                    {
                        client: {
                            is: {
                                OR: [
                                    { firstName: { contains: q.search, mode: 'insensitive' } },
                                    { lastName: { contains: q.search, mode: 'insensitive' } },
                                    { phone: { contains: q.search } },
                                ],
                            },
                        },
                    },
                    {
                        assistant: {
                            is: {
                                OR: [
                                    { firstName: { contains: q.search, mode: 'insensitive' } },
                                    { lastName: { contains: q.search, mode: 'insensitive' } },
                                    { phone: { contains: q.search } },
                                ],
                            },
                        },
                    },
                    { category: { is: { name: { contains: q.search, mode: 'insensitive' } } } },
                    { address: { contains: q.search, mode: 'insensitive' } },
                ],
            }),
        };

        const [rows, total] = await this.prisma.$transaction([
            this.prisma.task.findMany({
                where,
                include: TASK_INCLUDE,
                orderBy: { createdAt: 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
            }),
            this.prisma.task.count({ where }),
        ]);

        return {
            items: rows.map(taskWithNames),
            meta: {
                total,
                page: q.page,
                limit: q.limit,
                totalPages: Math.ceil(total / q.limit),
            },
        };
    }

    async getAccountSummary() {
        const [customers, verifiedAssistants, pendingApplications, activeAccounts] =
            await Promise.all([
                this.prisma.user.count({ where: { role: Role.CLIENT } }),
                this.prisma.assistantProfile.count({ where: { isVerified: true } }),
                this.prisma.identityVerification.count({
                    where: { status: VerificationStatus.PENDING },
                }),
                this.prisma.user.count({ where: { userStatus: UserStatus.ACTIVE } }),
            ]);

        return { customers, verifiedAssistants, pendingApplications, activeAccounts };
    }

    async getAccounts(q: QueryAdminAccountsDto) {
        const where: Prisma.UserWhereInput = {
            ...(q.role && { role: q.role }),
            ...(q.status && { userStatus: q.status }),
            ...(q.verificationStatus && {
                assistantProfile: {
                    is: { verifications: { some: { status: q.verificationStatus } } },
                },
            }),
            ...(q.search && {
                OR: [
                    { firstName: { contains: q.search, mode: 'insensitive' } },
                    { lastName: { contains: q.search, mode: 'insensitive' } },
                    { phone: { contains: q.search } },
                ],
            }),
        };

        const [rows, total] = await this.prisma.$transaction([
            this.prisma.user.findMany({
                where,
                select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    phone: true,
                    role: true,
                    userStatus: true,
                    createdAt: true,
                    assistantProfile: {
                        select: {
                            city: true,
                            workArea: true,
                            isVerified: true,
                            ratingAvg: true,
                            ratingCount: true,
                            tasksDone: true,
                            services: {
                                select: { category: { select: { id: true, name: true } } },
                            },
                            verifications: {
                                select: { id: true, status: true, createdAt: true, rejectReason: true },
                                orderBy: { createdAt: 'desc' },
                                take: 1,
                            },
                        },
                    },
                },
                orderBy: { createdAt: 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
            }),
            this.prisma.user.count({ where }),
        ]);

        return {
            items: rows.map(({ firstName, lastName, assistantProfile, ...user }) => ({
                ...user,
                fullName: formatUserName(firstName, lastName),
                assistantProfile: assistantProfile
                    ? (({ verifications, ...profile }) => ({
                          ...profile,
                          services: profile.services.map(({ category }) => category),
                          latestVerification: verifications[0] ?? null,
                      }))(assistantProfile)
                    : null,
            })),
            meta: {
                total,
                page: q.page,
                limit: q.limit,
                totalPages: Math.ceil(total / q.limit),
            },
        };
    }

    async getFinanceSummary(days: number) {
        const { from, to } = this.dateRange(days);
        const createdAt = { gte: from, lte: to };

        const [verifiedPayments, commissions, payouts, rating] = await Promise.all([
            this.prisma.payment.aggregate({
                where: { createdAt, status: PaymentStatus.VERIFIED },
                _sum: { amount: true },
                _count: { _all: true },
            }),
            this.prisma.transaction.aggregate({
                where: { createdAt, type: TransactionType.COMMISSION },
                _sum: { amount: true },
            }),
            this.prisma.transaction.aggregate({
                where: { createdAt, type: TransactionType.PAYOUT },
                _sum: { amount: true },
            }),
            this.prisma.review.aggregate({
                _avg: { rating: true },
                _count: { _all: true },
            }),
        ]);

        return {
            periodDays: days,
            grossBookingVolumeCents: verifiedPayments._sum.amount ?? 0,
            verifiedPaymentCount: verifiedPayments._count._all,
            platformFeesCents: commissions._sum.amount ?? 0,
            payoutsCents: payouts._sum.amount ?? 0,
            averageRating: Math.round((rating._avg.rating ?? 0) * 10) / 10,
            reviewCount: rating._count._all,
        };
    }

    async getFinanceTransactions(q: QueryAdminTransactionsDto) {
        const where: Prisma.TransactionWhereInput = {
            ...(q.type && { type: q.type }),
            ...(q.search && {
                OR: [
                    {
                        wallet: {
                            is: {
                                user: {
                                    is: {
                                        OR: [
                                            { firstName: { contains: q.search, mode: 'insensitive' } },
                                            { lastName: { contains: q.search, mode: 'insensitive' } },
                                            { phone: { contains: q.search } },
                                        ],
                                    },
                                },
                            },
                        },
                    },
                    ...(Number.isInteger(Number(q.search))
                        ? [{ id: Number(q.search) }, { taskId: Number(q.search) }]
                        : []),
                ],
            }),
        };

        const [rows, total] = await this.prisma.$transaction([
            this.prisma.transaction.findMany({
                where,
                include: {
                    wallet: {
                        select: {
                            user: { select: { id: true, firstName: true, lastName: true, phone: true } },
                        },
                    },
                    task: {
                        select: {
                            id: true,
                            address: true,
                            category: { select: { id: true, name: true } },
                        },
                    },
                    settlement: { select: { id: true, status: true, paidAt: true } },
                },
                orderBy: { createdAt: 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
            }),
            this.prisma.transaction.count({ where }),
        ]);

        return {
            items: rows.map(({ wallet, ...transaction }) => ({
                ...transaction,
                user: {
                    id: wallet.user.id,
                    fullName: formatUserName(wallet.user.firstName, wallet.user.lastName),
                    phone: wallet.user.phone,
                },
            })),
            meta: {
                total,
                page: q.page,
                limit: q.limit,
                totalPages: Math.ceil(total / q.limit),
            },
        };
    }

    async getQualitySummary(q: QueryAdminReviewsDto) {
        const [aggregate, groups, rows, total] = await Promise.all([
            this.prisma.review.aggregate({
                _avg: { rating: true },
                _count: { _all: true },
            }),
            this.prisma.review.groupBy({
                by: ['rating'],
                _count: { _all: true },
            }),
            this.prisma.review.findMany({
                include: {
                    client: { select: { id: true, firstName: true, lastName: true } },
                    assistant: { select: { id: true, firstName: true, lastName: true } },
                },
                orderBy: { createdAt: 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
            }),
            this.prisma.review.count(),
        ]);

        const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
        for (const group of groups) {
            distribution[group.rating] = group._count._all;
        }

        return {
            averageRating: Math.round((aggregate._avg.rating ?? 0) * 10) / 10,
            totalReviews: aggregate._count._all,
            distribution,
            items: rows.map(({ client, assistant, ...review }) => ({
                ...review,
                client: {
                    id: client.id,
                    fullName: formatUserName(client.firstName, client.lastName),
                },
                assistant: {
                    id: assistant.id,
                    fullName: formatUserName(assistant.firstName, assistant.lastName),
                },
            })),
            meta: {
                total,
                page: q.page,
                limit: q.limit,
                totalPages: Math.ceil(total / q.limit),
            },
        };
    }

    async getSettlementSummary() {
        return this.prisma.settlement.groupBy({
            by: ['status'],
            _sum: { amount: true },
            _count: { _all: true },
        });
    }
}

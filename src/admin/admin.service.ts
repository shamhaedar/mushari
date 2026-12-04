import {
    BadRequestException,
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import {
    NotificationType,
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
import { AssignAdminTaskDto } from './dto/assign-admin-task.dto.js';
import { UpdateAdminTaskDto } from './dto/update-admin-task.dto.js';
import { CancelAdminTaskDto } from './dto/cancel-admin-task.dto.js';
import { UpdateFinanceSettingsDto } from './dto/update-finance-settings.dto.js';
import { QueryAuditLogsDto } from './dto/query-audit-logs.dto.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RefundPaymentDto } from '../payments/dto/refund-payment.dto.js';
import { WalletService } from '../wallet/wallet.service.js';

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
    constructor(
        private readonly prisma: PrismaService,
        private readonly notificationsService: NotificationsService,
        private readonly walletService: WalletService,
    ) {}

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
            dailyTrend,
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
            this.prisma.$queryRaw<
                { date: Date; requests: number; completed: number }[]
            >`
                SELECT days.date,
                    COUNT(tasks.id)::int AS requests,
                    COUNT(tasks.id) FILTER (WHERE tasks."status" = 'COMPLETED')::int AS completed
                FROM generate_series(
                    date_trunc('day', ${from}::timestamp),
                    date_trunc('day', ${to}::timestamp),
                    INTERVAL '1 day'
                ) AS days(date)
                LEFT JOIN "Task" AS tasks
                    ON date_trunc('day', tasks."createdAt") = days.date
                    AND tasks."createdAt" >= ${from}
                    AND tasks."createdAt" <= ${to}
                GROUP BY days.date
                ORDER BY days.date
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
            series: dailyTrend,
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

    async assignRequest(adminId: number, id: number, dto: AssignAdminTaskDto) {
        return this.prisma.$transaction(async (tx) => {
            const task = await tx.task.findUnique({
                where: { id },
                select: {
                    id: true,
                    status: true,
                    assistantId: true,
                    scheduledAt: true,
                    endsAt: true,
                    clientId: true,
                },
            });
            if (!task) {
                throw new NotFoundException('request not found');
            }
            if (
                task.status !== TaskStatus.PENDING &&
                task.status !== TaskStatus.ACCEPTED
            ) {
                throw new ConflictException('only pending or accepted requests can be reassigned');
            }
            if (task.assistantId === dto.assistantId) {
                throw new ConflictException('request is already assigned to this assistant');
            }

            const assistant = await tx.user.findFirst({
                where: {
                    id: dto.assistantId,
                    role: Role.ASSISTANT,
                    userStatus: UserStatus.ACTIVE,
                    assistantProfile: { is: { isVerified: true } },
                },
                select: { id: true },
            });
            if (!assistant) {
                throw new BadRequestException('assistant must be active and verified');
            }

            const overlap = await tx.task.findFirst({
                where: {
                    id: { not: id },
                    assistantId: dto.assistantId,
                    status: {
                        in: [
                            TaskStatus.PENDING,
                            TaskStatus.ACCEPTED,
                            TaskStatus.ON_THE_WAY,
                            TaskStatus.IN_PROGRESS,
                            TaskStatus.PENDING_CLIENT_REVIEW,
                            TaskStatus.AWAITING_PAYMENT,
                        ],
                    },
                    scheduledAt: { lt: task.endsAt },
                    endsAt: { gt: task.scheduledAt },
                },
                select: { id: true },
            });
            if (overlap) {
                throw new ConflictException('assistant is busy at this time');
            }

            const previousStatus = task.status;
            const updated = await tx.task.update({
                where: { id },
                data: {
                    assistantId: dto.assistantId,
                    ...(task.status === TaskStatus.ACCEPTED && {
                        status: TaskStatus.PENDING,
                    }),
                },
                include: TASK_INCLUDE,
            });
            if (previousStatus !== updated.status) {
                await tx.taskStatusLog.create({
                    data: {
                        taskId: id,
                        fromStatus: previousStatus,
                        toStatus: updated.status,
                        changedById: adminId,
                    },
                });
            }

            await tx.auditLog.create({
                data: {
                    actorId: adminId,
                    action: 'REQUEST_ASSIGNED',
                    entityType: 'Task',
                    entityId: id,
                    metadata: { previousAssistantId: task.assistantId, assistantId: dto.assistantId },
                },
            });
            await Promise.all([
                this.notificationsService.create(tx, {
                    userId: task.clientId,
                    type: NotificationType.TASK_STATUS,
                    title: `Task #${id} assistant updated`,
                    body: 'An administrator changed the assistant assigned to your task',
                    taskId: id,
                }),
                this.notificationsService.create(tx, {
                    userId: dto.assistantId,
                    type: NotificationType.TASK_STATUS,
                    title: 'New booking request',
                    body: `An administrator assigned task #${id} to you`,
                    taskId: id,
                    preference: 'taskOffers',
                }),
                this.notificationsService.create(tx, {
                    userId: task.assistantId,
                    type: NotificationType.TASK_STATUS,
                    title: `Task #${id} reassigned`,
                    body: 'An administrator assigned this task to another assistant',
                    taskId: id,
                }),
            ]);
            return taskWithNames(updated);
        });
    }

    async updateRequest(adminId: number, id: number, dto: UpdateAdminTaskDto) {
        if (Object.keys(dto).length === 0) {
            throw new BadRequestException('at least one request field is required');
        }

        return this.prisma.$transaction(async (tx) => {
            const task = await tx.task.findUnique({
                where: { id },
                select: {
                    id: true,
                    status: true,
                    hours: true,
                    hourlyRate: true,
                    scheduledAt: true,
                    clientId: true,
                    assistantId: true,
                },
            });
            if (!task) {
                throw new NotFoundException('request not found');
            }
            if (
                task.status === TaskStatus.CANCELLED ||
                task.status === TaskStatus.COMPLETED ||
                task.status === TaskStatus.REJECTED
            ) {
                throw new ConflictException('closed requests cannot be modified');
            }
            if (
                dto.hours !== undefined &&
                task.status !== TaskStatus.PENDING &&
                task.status !== TaskStatus.ACCEPTED
            ) {
                throw new ConflictException('hours can only be changed before work starts');
            }

            const scheduledAt = dto.scheduledAt ?? task.scheduledAt;
            const hours = dto.hours ?? task.hours;
            const data: Prisma.TaskUpdateInput = {
                ...(dto.description !== undefined && { description: dto.description }),
                ...(dto.address !== undefined && { address: dto.address }),
                ...(dto.scheduledAt !== undefined && { scheduledAt }),
                ...(dto.hours !== undefined && {
                    hours,
                    totalPrice: hours * task.hourlyRate,
                }),
                ...((dto.scheduledAt !== undefined || dto.hours !== undefined) && {
                    endsAt: new Date(scheduledAt.getTime() + hours * 60 * 60 * 1000),
                }),
            };
            if (dto.hours !== undefined) {
                const settings = await tx.financeSetting.upsert({
                    where: { id: 1 },
                    create: { id: 1 },
                    update: {},
                    select: { commissionRateBps: true },
                });
                data.commissionAmount = Math.round(
                    (hours * task.hourlyRate * settings.commissionRateBps) / 10000,
                );
            }

            const updated = await tx.task.update({
                where: { id },
                data,
                include: TASK_INCLUDE,
            });
            await tx.auditLog.create({
                data: {
                    actorId: adminId,
                    action: 'REQUEST_MODIFIED',
                    entityType: 'Task',
                    entityId: id,
                    metadata: {
                        description: dto.description ?? null,
                        address: dto.address ?? null,
                        scheduledAt: dto.scheduledAt?.toISOString() ?? null,
                        hours: dto.hours ?? null,
                    },
                },
            });
            await Promise.all([task.clientId, task.assistantId].map((userId) =>
                this.notificationsService.create(tx, {
                    userId,
                    type: NotificationType.TASK_STATUS,
                    title: `Task #${id} updated by support`,
                    body: 'An administrator updated the request details',
                    taskId: id,
                }),
            ));
            return taskWithNames(updated);
        });
    }

    async cancelRequest(adminId: number, id: number, dto: CancelAdminTaskDto) {
        return this.prisma.$transaction(async (tx) => {
            const task = await tx.task.findUnique({
                where: { id },
                select: { id: true, status: true, clientId: true, assistantId: true },
            });
            if (!task) {
                throw new NotFoundException('request not found');
            }
            if (
                task.status === TaskStatus.CANCELLED ||
                task.status === TaskStatus.COMPLETED ||
                task.status === TaskStatus.REJECTED
            ) {
                throw new ConflictException('request is already closed');
            }

            const changed = await tx.task.updateMany({
                where: { id, status: task.status },
                data: { status: TaskStatus.CANCELLED, cancelReason: dto.reason },
            });
            if (changed.count === 0) {
                throw new ConflictException('request status changed, try again');
            }
            await tx.taskStatusLog.create({
                data: {
                    taskId: id,
                    fromStatus: task.status,
                    toStatus: TaskStatus.CANCELLED,
                    changedById: adminId,
                },
            });
            await tx.auditLog.create({
                data: {
                    actorId: adminId,
                    action: 'REQUEST_FORCE_CANCELLED',
                    entityType: 'Task',
                    entityId: id,
                    metadata: { reason: dto.reason },
                },
            });
            await Promise.all([task.clientId, task.assistantId].map((userId) =>
                this.notificationsService.create(tx, {
                    userId,
                    type: NotificationType.TASK_STATUS,
                    title: `Task #${id} cancelled`,
                    body: `An administrator cancelled the task: ${dto.reason}`,
                    taskId: id,
                }),
            ));
            return { message: 'request cancelled by administrator' };
        });
    }

    async getFinanceSettings() {
        const [settings, categories] = await Promise.all([
            this.prisma.financeSetting.findUnique({ where: { id: 1 } }),
            this.prisma.category.findMany({
                select: { id: true, name: true, hourlyRate: true, isActive: true },
                orderBy: { id: 'asc' },
            }),
        ]);
        return {
            commissionRatePercent: (settings?.commissionRateBps ?? 2000) / 100,
            categoryRates: categories,
            updatedAt: settings?.updatedAt ?? null,
        };
    }

    async updateFinanceSettings(adminId: number, dto: UpdateFinanceSettingsDto) {
        if (
            dto.commissionRatePercent === undefined &&
            dto.categoryRates === undefined
        ) {
            throw new BadRequestException('at least one finance setting is required');
        }
        if (dto.categoryRates) {
            const ids = dto.categoryRates.map(({ categoryId }) => categoryId);
            if (new Set(ids).size !== ids.length) {
                throw new BadRequestException('category rates must not contain duplicates');
            }
        }

        return this.prisma.$transaction(async (tx) => {
            if (dto.categoryRates?.length) {
                const count = await tx.category.count({
                    where: { id: { in: dto.categoryRates.map(({ categoryId }) => categoryId) } },
                });
                if (count !== dto.categoryRates.length) {
                    throw new NotFoundException('one or more categories were not found');
                }
                await Promise.all(dto.categoryRates.map(({ categoryId, hourlyRate }) =>
                    tx.category.update({ where: { id: categoryId }, data: { hourlyRate } }),
                ));
            }

            const settings = await tx.financeSetting.upsert({
                where: { id: 1 },
                create: {
                    id: 1,
                    ...(dto.commissionRatePercent !== undefined && {
                        commissionRateBps: Math.round(dto.commissionRatePercent * 100),
                    }),
                },
                update: dto.commissionRatePercent === undefined
                    ? {}
                    : { commissionRateBps: Math.round(dto.commissionRatePercent * 100) },
            });
            await tx.auditLog.create({
                data: {
                    actorId: adminId,
                    action: 'FINANCE_SETTINGS_UPDATED',
                    entityType: 'FinanceSetting',
                    entityId: settings.id,
                    metadata: {
                        commissionRatePercent: dto.commissionRatePercent ?? null,
                        categoryRates: dto.categoryRates?.map((rate) => ({
                            categoryId: rate.categoryId,
                            hourlyRate: rate.hourlyRate,
                        })) ?? [],
                    },
                },
            });
            return {
                commissionRatePercent: settings.commissionRateBps / 100,
                categoryRates: await tx.category.findMany({
                    select: { id: true, name: true, hourlyRate: true, isActive: true },
                    orderBy: { id: 'asc' },
                }),
                updatedAt: settings.updatedAt,
            };
        });
    }

    async getAuditLogs(q: QueryAuditLogsDto) {
        const where: Prisma.AuditLogWhereInput = {
            ...(q.action && { action: q.action }),
            ...(q.entityType && { entityType: q.entityType }),
            ...(q.actorId && { actorId: q.actorId }),
        };
        const [items, total] = await this.prisma.$transaction([
            this.prisma.auditLog.findMany({
                where,
                include: {
                    actor: { select: { id: true, firstName: true, lastName: true } },
                },
                orderBy: { createdAt: 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
            }),
            this.prisma.auditLog.count({ where }),
        ]);
        return {
            items: items.map(({ actor, ...entry }) => ({
                ...entry,
                actor: actor
                    ? {
                        id: actor.id,
                        fullName: formatUserName(actor.firstName, actor.lastName),
                    }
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

    async refundPayment(adminId: number, paymentId: number, dto: RefundPaymentDto) {
        return this.prisma.$transaction(async (tx) => {
            const payment = await tx.payment.findUnique({
                where: { id: paymentId },
                select: {
                    id: true,
                    taskId: true,
                    amount: true,
                    status: true,
                    task: {
                        select: {
                            id: true,
                            status: true,
                            clientId: true,
                        },
                    },
                },
            });

            if (!payment) {
                throw new NotFoundException('payment not found');
            }
            if (payment.status !== PaymentStatus.VERIFIED) {
                throw new BadRequestException('only verified payments can be refunded');
            }
            if (!Number.isSafeInteger(payment.amount) || payment.amount <= 0) {
                throw new BadRequestException('payment amount cannot be refunded');
            }

            const refundedAt = new Date();
            const paymentUpdate = await tx.payment.updateMany({
                where: { id: paymentId, status: PaymentStatus.VERIFIED },
                data: {
                    status: PaymentStatus.REFUNDED,
                    refundReason: dto.reason,
                    refundReference: dto.transferReference,
                    refundedById: adminId,
                    refundedAt,
                },
            });
            if (paymentUpdate.count === 0) {
                throw new ConflictException('payment status changed; refund was not applied');
            }

            if (payment.task.status !== TaskStatus.CANCELLED) {
                const taskUpdate = await tx.task.updateMany({
                    where: { id: payment.task.id, status: payment.task.status },
                    data: {
                        status: TaskStatus.CANCELLED,
                        cancelReason: dto.reason,
                    },
                });
                if (taskUpdate.count === 0) {
                    throw new ConflictException('task status changed; refund was not applied');
                }

                await tx.taskStatusLog.create({
                    data: {
                        taskId: payment.task.id,
                        fromStatus: payment.task.status,
                        toStatus: TaskStatus.CANCELLED,
                        changedById: adminId,
                    },
                });
            }

            const clientWallet = await tx.wallet.findUnique({
                where: { userId: payment.task.clientId },
                select: { id: true },
            });
            if (!clientWallet) {
                throw new NotFoundException('client wallet not found');
            }

            const wallet = await this.walletService.credit(
                tx,
                payment.task.clientId,
                payment.amount,
                TransactionType.REFUND,
                payment.taskId,
            );

            await tx.auditLog.create({
                data: {
                    actorId: adminId,
                    action: 'PAYMENT_REFUNDED',
                    entityType: 'Payment',
                    entityId: paymentId,
                    metadata: {
                        taskId: payment.taskId,
                        amount: payment.amount,
                        reason: dto.reason,
                        transferReference: dto.transferReference ?? null,
                    },
                },
            });
            await this.notificationsService.create(tx, {
                userId: payment.task.clientId,
                type: NotificationType.PAYMENT,
                title: 'Payment refunded',
                body: `Payment for task #${payment.taskId} was credited to your wallet`,
                taskId: payment.taskId,
            });

            return {
                message: 'payment refunded to client wallet',
                paymentId,
                taskId: payment.taskId,
                amount: payment.amount,
                walletBalance: wallet.balance,
                refundedAt,
            };
        });
    }
}

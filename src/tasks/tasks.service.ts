// @ts-nocheck
import {
    BadRequestException,
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import {
    ExpenseStatus,
    NotificationType,
    Prisma,
    Role,
    TaskStatus,
    UserStatus,
} from '../generated/prisma/browser.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateTaskDto } from './dto/create-task.dto.js';
import { QueryTasksDto } from './dto/query-tasks.dto.js';
import { AuthUser } from '../common/types/auth-user.type.js';
import { ReportDto } from './dto/report.dto.js';
import { ReasonDto } from './dto/reason.dto.js';
import { CreateTaskStepDto } from './dto/create-task-step.dto.js';
import { UpdateTaskStepDto } from './dto/update-task-step.dto.js';
import { CreateTaskExpenseDto } from './dto/create-task-expense.dto.js';
import { join } from 'node:path/win32';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { NotificationsService } from '../notifications/notifications.service.js';
import { formatUserName } from '../common/utils/user-name.js';



const BUSY_STATUSES: TaskStatus[] = [
    TaskStatus.PENDING,
    TaskStatus.ACCEPTED,
    TaskStatus.ON_THE_WAY,
    TaskStatus.IN_PROGRESS,
    TaskStatus.PENDING_CLIENT_REVIEW,
    TaskStatus.AWAITING_PAYMENT,
];

const TASK_INCLUDE = {
    category: { select: { id: true, name: true } },
    client: { select: { id: true, firstName: true, lastName: true } },
    assistant: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.TaskInclude;

const taskWithFullNames = <T extends {
    client: { id: number; firstName: string; lastName: string };
    assistant: { id: number; firstName: string; lastName: string };
}>(task: T) => ({
    ...task,
    client: { id: task.client.id, fullName: formatUserName(task.client.firstName, task.client.lastName) },
    assistant: {
        id: task.assistant.id,
        fullName: formatUserName(task.assistant.firstName, task.assistant.lastName),
    },
});
const PROOFS_DIR = join(process.cwd(), 'uploads', 'proofs');
const MAX_PROOFS = 5;
const STATUS_MESSAGES: Partial<Record<TaskStatus, string>> = {
    [TaskStatus.ACCEPTED]: 'Your task was accepted',
    [TaskStatus.REJECTED]: 'Your task was rejected',
    [TaskStatus.CANCELLED]: 'The task was cancelled',
    [TaskStatus.ON_THE_WAY]: 'Your assistant is on the way',
    [TaskStatus.IN_PROGRESS]: 'Your task has started',
    [TaskStatus.COMPLETED]: 'Your task is completed',
    [TaskStatus.PENDING_CLIENT_REVIEW]: 'Your task is ready for review',
    [TaskStatus.AWAITING_PAYMENT]: 'Your task is awaiting payment',
};

const IMAGE_TYPES = [
    {
        ext: 'jpg',
        check: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    },
    {
        ext: 'png',
        check: (b: Buffer) =>
            b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    },
    {
        ext: 'webp',
        check: (b: Buffer) =>
            b.subarray(0, 4).toString('ascii') === 'RIFF' &&
            b.subarray(8, 12).toString('ascii') === 'WEBP',
    },
];

@Injectable()
export class TasksService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly notificationsService: NotificationsService,
    ) {}

    async create(clientId: number, d: CreateTaskDto) {
        //1
        if (d.scheduledAt <= new Date()) {
            throw new BadRequestException('scheduledAt must be in the future');
        }

        //2
        const category = await this.prisma.category.findFirst({
            where: { id: d.categoryId, isActive: true },
        });

        if (!category) {
            throw new NotFoundException('category not found');
        }
        

        //3
        const assistant = await this.prisma.user.findFirst({
            where: { id: d.assistantId, role: Role.ASSISTANT, userStatus: UserStatus.ACTIVE },
            select: {
                id: true,
                assistantProfile: { select: { isVerified: true, isAvailable: true } },
            },
        });

        if (!assistant || !assistant.assistantProfile) {
            throw new NotFoundException('assistant not found');
        }

        if (!assistant.assistantProfile.isVerified) {
            throw new BadRequestException('assistant is not verified');
        }

        if (!assistant.assistantProfile.isAvailable) {
            throw new BadRequestException('assistant is not available');
        }

        //4 all amounts are integer cents
        const hourlyRate = category.hourlyRate;
        const totalPrice = d.hours * hourlyRate;
        const financeSettings = await this.prisma.financeSetting.findUnique({
            where: { id: 1 },
            select: { commissionRateBps: true },
        });
        const commissionRateBps = financeSettings?.commissionRateBps ?? 2000;
        const commissionAmount = Math.round((totalPrice * commissionRateBps) / 10000);
        const endsAt = new Date(d.scheduledAt.getTime() + d.hours * 60 * 60 * 1000);

        //5
        return this.prisma.$transaction(async (tx) => {
            //5.1
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(${d.assistantId})`;

            //5.2
            const conflict = await tx.task.findFirst({
                where: {
                    assistantId: d.assistantId,
                    status: { in: BUSY_STATUSES },
                    scheduledAt: { lt: endsAt },
                    endsAt: { gt: d.scheduledAt },
                },
                select: { id: true },
            });

            if (conflict) {
                throw new ConflictException('assistant is busy at this time');
            }

            //5.3
            const task = await tx.task.create({
                data: {
                    clientId,
                    assistantId: d.assistantId,
                    categoryId: d.categoryId,
                    description: d.description,
                    address: d.address,
                    attachmentUrl: d.attachmentUrl,
                    preferredStore: d.preferredStore,
                    pickupAddress: d.pickupAddress,
                    estimatedBudget: d.estimatedBudget,
                    sendProgressUpdates: d.sendProgressUpdates,
                    scheduledAt: d.scheduledAt,
                    hours: d.hours,
                    endsAt,
                    hourlyRate,
                    serviceFee: 0,
                    totalPrice,
                    commissionAmount,
                    statusLogs: {
                        create: { toStatus: TaskStatus.PENDING, changedById: clientId },
                    },
                    chatRoom: { create: {} },
                },
                include: TASK_INCLUDE,
            });

            //5.4
            await this.notificationsService.create(tx, {
                userId: d.assistantId,
                type: NotificationType.TASK_STATUS,
                title: 'New booking request',
                body: `You have a new booking request (task #${task.id})`,
                taskId: task.id,
                preference: 'taskOffers',
            });

            return taskWithFullNames(task);
        });
    }

    async findAll(user: AuthUser, q: QueryTasksDto) {
        //1
        const where: Prisma.TaskWhereInput = {
            ...(user.role === Role.CLIENT && { clientId: user.id }),
            ...(user.role === Role.ASSISTANT && { assistantId: user.id }),
            ...(q.status && { status: q.status }),
        };

        //2
        const [items, total] = await this.prisma.$transaction([
            this.prisma.task.findMany({
                where,
                include: TASK_INCLUDE,
                orderBy: { id: 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
            }),
            this.prisma.task.count({ where }),
        ]);

        return {
            items: items.map(taskWithFullNames),
            meta: {
                total,
                page: q.page,
                limit: q.limit,
                totalPages: Math.ceil(total / q.limit),
            },
        };
    }

    async findOne(user: AuthUser, id: number) {
        //1
        const task = await this.prisma.task.findUnique({
            where: { id },
            include: {
                ...TASK_INCLUDE,
                proofs: { select: { id: true, imageUrl: true, createdAt: true } },
                payments: {
                    orderBy: { createdAt: 'desc' },
                    select: {
                        id: true,
                        amount: true,
                        method: true,
                        transferReference: true,
                        status: true,
                        rejectReason: true,
                        reviewedAt: true,
                        createdAt: true,
                    },
                },
                statusLogs: {
                    orderBy: { createdAt: 'asc' },
                    select: {
                        id: true,
                        fromStatus: true,
                        toStatus: true,
                        changedById: true,
                        createdAt: true,
                    },
                },
                review: { select: { rating: true, comment: true, createdAt: true } },
                chatRoom: { select: { id: true } },
                steps: { orderBy: [{ order: 'asc' }, { id: 'asc' }] },
                expenses: { orderBy: { createdAt: 'asc' } },
            },
        });

        //2
        if (!task) {
            throw new NotFoundException('task not found');
        }
        

        //3
        const isParty = task.clientId === user.id || task.assistantId === user.id;

        if (user.role !== Role.ADMIN && !isParty) {
            throw new NotFoundException('task not found');
        }

        return taskWithFullNames(task);
    }

    async getSteps(user: AuthUser, taskId: number) {
        const task = await this.prisma.task.findUnique({
            where: { id: taskId },
            select: { clientId: true, assistantId: true },
        });
        if (
            !task ||
            (user.role !== Role.ADMIN &&
                task.clientId !== user.id &&
                task.assistantId !== user.id)
        ) {
            throw new NotFoundException('task not found');
        }

        return this.prisma.taskStep.findMany({
            where: { taskId },
            orderBy: [{ order: 'asc' }, { id: 'asc' }],
        });
    }

    async addStep(user: AuthUser, taskId: number, d: CreateTaskStepDto) {
        return this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(4, ${taskId}::int)`;
            const task = await tx.task.findUnique({
                where: { id: taskId },
                select: { assistantId: true, status: true },
            });
            if (!task || task.assistantId !== user.id) {
                throw new NotFoundException('task not found');
            }
            if (task.status !== TaskStatus.IN_PROGRESS) {
                throw new ConflictException('steps can only be added while the task is in progress');
            }

            return tx.taskStep.create({
                data: { taskId, title: d.title, order: d.order },
            });
        });
    }

    async updateStep(
        user: AuthUser,
        taskId: number,
        stepId: number,
        d: UpdateTaskStepDto,
    ) {
        if (
            d.title === undefined &&
            d.order === undefined &&
            d.isDone === undefined
        ) {
            throw new BadRequestException('at least one task step field is required');
        }

        return this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(4, ${taskId}::int)`;
            const task = await tx.task.findUnique({
                where: { id: taskId },
                select: { assistantId: true, status: true },
            });
            if (!task || task.assistantId !== user.id) {
                throw new NotFoundException('task not found');
            }
            if (task.status !== TaskStatus.IN_PROGRESS) {
                throw new ConflictException('steps can only be updated while the task is in progress');
            }

            const step = await tx.taskStep.findFirst({
                where: { id: stepId, taskId },
                select: { id: true },
            });
            if (!step) {
                throw new NotFoundException('task step not found');
            }

            return tx.taskStep.update({
                where: { id: stepId },
                data: {
                    ...(d.title !== undefined && { title: d.title }),
                    ...(d.order !== undefined && { order: d.order }),
                    ...(d.isDone !== undefined && {
                        isDone: d.isDone,
                        completedAt: d.isDone ? new Date() : null,
                    }),
                },
            });
        });
    }

    async getExpenses(user: AuthUser, taskId: number) {
        const task = await this.prisma.task.findUnique({
            where: { id: taskId },
            select: { clientId: true, assistantId: true },
        });
        if (
            !task ||
            (user.role !== Role.ADMIN &&
                task.clientId !== user.id &&
                task.assistantId !== user.id)
        ) {
            throw new NotFoundException('task not found');
        }

        return this.prisma.taskExpense.findMany({
            where: { taskId },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
    }

    async createExpense(user: AuthUser, taskId: number, d: CreateTaskExpenseDto) {
        return this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(4, ${taskId}::int)`;
            const task = await tx.task.findUnique({
                where: { id: taskId },
                select: { assistantId: true, clientId: true, status: true },
            });
            if (!task || task.assistantId !== user.id) {
                throw new NotFoundException('task not found');
            }
            if (
                task.status !== TaskStatus.IN_PROGRESS &&
                task.status !== TaskStatus.PENDING_CLIENT_REVIEW
            ) {
                throw new ConflictException('expenses can only be submitted before task payment');
            }

            const expense = await tx.taskExpense.create({
                data: {
                    taskId,
                    description: d.description,
                    amount: d.amount,
                    receiptUrl: d.receiptUrl,
                },
            });
            await this.notificationsService.create(tx, {
                userId: task.clientId,
                type: NotificationType.PAYMENT,
                title: `Expense submitted for task #${taskId}`,
                body: `An expense of ${d.amount} is waiting for your review`,
                taskId,
            });
            return expense;
        });
    }

    async reviewExpense(
        user: AuthUser,
        taskId: number,
        expenseId: number,
        approved: boolean,
    ) {
        return this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(4, ${taskId}::int)`;
            const task = await tx.task.findUnique({
                where: { id: taskId },
                select: { clientId: true, assistantId: true, status: true },
            });
            if (!task || task.clientId !== user.id) {
                throw new NotFoundException('task not found');
            }
            if (
                task.status !== TaskStatus.IN_PROGRESS &&
                task.status !== TaskStatus.PENDING_CLIENT_REVIEW
            ) {
                throw new ConflictException('expenses can no longer be reviewed');
            }

            const expense = await tx.taskExpense.findFirst({
                where: { id: expenseId, taskId },
            });
            if (!expense) {
                throw new NotFoundException('task expense not found');
            }
            if (expense.status !== ExpenseStatus.PENDING) {
                throw new ConflictException('expense is no longer pending review');
            }

            const status = approved ? ExpenseStatus.APPROVED : ExpenseStatus.REJECTED;
            const changed = await tx.taskExpense.updateMany({
                where: { id: expenseId, taskId, status: ExpenseStatus.PENDING },
                data: { status },
            });
            if (changed.count === 0) {
                throw new ConflictException('expense is no longer pending review');
            }

            if (approved) {
                const taskTotals = await tx.task.findUniqueOrThrow({
                    where: { id: taskId },
                    select: { totalPrice: true, expensesTotal: true },
                });
                if (
                    taskTotals.totalPrice + expense.amount > 2147483647 ||
                    taskTotals.expensesTotal + expense.amount > 2147483647
                ) {
                    throw new BadRequestException('approved expenses exceed the task amount limit');
                }
                await tx.task.update({
                    where: { id: taskId },
                    data: {
                        totalPrice: { increment: expense.amount },
                        expensesTotal: { increment: expense.amount },
                    },
                });
            }

            await this.notificationsService.create(tx, {
                userId: task.assistantId,
                type: NotificationType.PAYMENT,
                title: `Expense ${approved ? 'approved' : 'rejected'}`,
                body: `Your expense for task #${taskId} was ${approved ? 'approved' : 'rejected'}`,
                taskId,
            });
            return { message: `expense ${approved ? 'approved' : 'rejected'}` };
        });
    }

        async addProofs(user: AuthUser, id: number, files: { buffer: Buffer }[]) {
        //1
        if (!files?.length) {
            throw new BadRequestException('at least one image is required');
        }

        //2
        const task = await this.prisma.task.findUnique({
            where: { id },
            include: { _count: { select: { proofs: true } } },
        });
        

        if (!task || task.assistantId !== user.id) {
            throw new NotFoundException('task not found');
        }
        

        //3
        if (task.status !== TaskStatus.IN_PROGRESS) {
            throw new ConflictException('proofs can only be added while the task is in progress');
        }

        //4
        if (task._count.proofs + files.length > MAX_PROOFS) {
            throw new BadRequestException(`maximum ${MAX_PROOFS} proofs per task`);
        }

        //5
        const exts = files.map((f) => IMAGE_TYPES.find((t) => t.check(f.buffer))?.ext);

        if (exts.some((e) => !e)) {
            throw new BadRequestException('only jpg, png and webp images are allowed');
        }

        //6
        await mkdir(PROOFS_DIR, { recursive: true });

        const names: string[] = [];

        for (let i = 0; i < files.length; i++) {
            const name = `${randomUUID()}.${exts[i]}`;
            await writeFile(join(PROOFS_DIR, name), files[i].buffer);
            names.push(name);
        }

        //7
        try {
            await this.prisma.taskProof.createMany({
                data: names.map((n) => ({ taskId: id, imageUrl: `/uploads/proofs/${n}` })),
            });
        } catch (e) {
            await Promise.all(names.map((n) => unlink(join(PROOFS_DIR, n)).catch(() => null)));
            throw e;
        }

        //8
        return this.prisma.taskProof.findMany({
            where: { taskId: id },
            orderBy: { id: 'asc' },
            select: { id: true, imageUrl: true, createdAt: true },
        });
    }
        accept(user: AuthUser, id: number) {
        return this.changeStatus(user, id, TaskStatus.ACCEPTED, [TaskStatus.PENDING]);
    }

    reject(user: AuthUser, id: number, d: ReasonDto) {
        return this.changeStatus(user, id, TaskStatus.REJECTED, [TaskStatus.PENDING], {
            cancelReason: d.reason ?? null,
        });
    }

    cancel(user: AuthUser, id: number, d: ReasonDto) {
        return this.changeStatus(
            user,
            id,
            TaskStatus.CANCELLED,
            [TaskStatus.PENDING, TaskStatus.ACCEPTED],
            { cancelReason: d.reason ?? null },
        );
    }

    onTheWay(user: AuthUser, id: number) {
        return this.changeStatus(user, id, TaskStatus.ON_THE_WAY, [TaskStatus.ACCEPTED]);
    }

    start(user: AuthUser, id: number) {
        return this.changeStatus(user, id, TaskStatus.IN_PROGRESS, [TaskStatus.ON_THE_WAY]);
    }

    complete(user: AuthUser, id: number, d: ReportDto) {
        return this.changeStatus(user, id, TaskStatus.PENDING_CLIENT_REVIEW, [TaskStatus.IN_PROGRESS], {
            report: d.report,
        });
    }

    approveCompletion(user: AuthUser, id: number) {
        return this.changeStatus(
            user,
            id,
            TaskStatus.AWAITING_PAYMENT,
            [TaskStatus.PENDING_CLIENT_REVIEW],
        );
    }

    private async changeStatus(
        user: AuthUser,
        id: number,
        to: TaskStatus,
        from: TaskStatus[],
        data: Prisma.TaskUpdateManyMutationInput = {},
    ) {
        return this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(4, ${id}::int)`;
            //1
            const task = await tx.task.findUnique({ where: { id } });

            if (!task || (task.clientId !== user.id && task.assistantId !== user.id)) {
                throw new NotFoundException('task not found');
            }

            if (
                (to === TaskStatus.PENDING_CLIENT_REVIEW && task.assistantId !== user.id) ||
                (to === TaskStatus.AWAITING_PAYMENT && task.clientId !== user.id)
            ) {
                throw new NotFoundException('task not found');
            }

            //2
            if (!from.includes(task.status)) {
                throw new ConflictException(
                    `cannot change status from ${task.status} to ${to}`,
                );
            }

            if (to === TaskStatus.AWAITING_PAYMENT) {
                const pendingExpenses = await tx.taskExpense.count({
                    where: { taskId: id, status: ExpenseStatus.PENDING },
                });
                if (pendingExpenses > 0) {
                    throw new ConflictException('review all task expenses before approving completion');
                }
            }
                        //2.1
            if (to === TaskStatus.PENDING_CLIENT_REVIEW) {
                const proofs = await tx.taskProof.count({ where: { taskId: id } });

                if (proofs === 0) {
                    throw new BadRequestException(
                        'upload at least one proof image before completing',
                    );
                }
            }

            //3
            const { count } = await tx.task.updateMany({
                where: { id, status: task.status },
                data: { ...data, status: to },
            });

            if (count === 0) {
                throw new ConflictException('task status changed, try again');
            }

            //4
            await tx.taskStatusLog.create({
                data: {
                    taskId: id,
                    fromStatus: task.status,
                    toStatus: to,
                    changedById: user.id,
                },
            });

                        //4.1
            await this.notificationsService.create(tx, {
                userId: user.id === task.clientId ? task.assistantId : task.clientId,
                type: NotificationType.TASK_STATUS,
                title: `Task #${id} update`,
                body: STATUS_MESSAGES[to] ?? 'Task status changed',
                taskId: id,
                preference: 'taskStatus',
            });
            //5
            //6
            return taskWithFullNames(
                await tx.task.findUniqueOrThrow({ where: { id }, include: TASK_INCLUDE }),
            );
        });
    }
}
import {
    BadRequestException,
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { NotificationType, Prisma, Role, TaskStatus, TransactionType, UserStatus } from '../generated/prisma/browser.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { WalletService } from '../wallet/wallet.service.js';
import { CreateTaskDto } from './dto/create-task.dto.js';
import { QueryTasksDto } from './dto/query-tasks.dto.js';
import { AuthUser } from '../common/types/auth-user.type.js';
import { ReportDto } from './dto/report.dto.js';
import { ReasonDto } from './dto/reason.dto.js';
import { join } from 'node:path/win32';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { NotificationsService } from '../notifications/notifications.service.js';



const COMMISSION_BPS = 1000; 

const BUSY_STATUSES: TaskStatus[] = [
    TaskStatus.PENDING,
    TaskStatus.ACCEPTED,
    TaskStatus.ON_THE_WAY,
    TaskStatus.IN_PROGRESS,
];

const TASK_INCLUDE = {
    category: { select: { id: true, name: true } },
    client: { select: { id: true, fullName: true } },
    assistant: { select: { id: true, fullName: true } },
} satisfies Prisma.TaskInclude;
const PROOFS_DIR = join(process.cwd(), 'uploads', 'proofs');
const MAX_PROOFS = 5;
const STATUS_MESSAGES: Partial<Record<TaskStatus, string>> = {
    [TaskStatus.ACCEPTED]: 'Your task was accepted',
    [TaskStatus.REJECTED]: 'Your task was rejected and the amount was refunded',
    [TaskStatus.CANCELLED]: 'The task was cancelled',
    [TaskStatus.ON_THE_WAY]: 'Your assistant is on the way',
    [TaskStatus.IN_PROGRESS]: 'Your task has started',
    [TaskStatus.COMPLETED]: 'Your task is completed',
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
        private readonly walletService: WalletService,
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
            where: { id: d.assistantId, role: Role.ASSISTANT, status: UserStatus.ACTIVE },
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
        const commissionAmount = Math.round((totalPrice * COMMISSION_BPS) / 10000);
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
                    scheduledAt: d.scheduledAt,
                    hours: d.hours,
                    endsAt,
                    hourlyRate,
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
            await this.walletService.debit(
                tx,
                clientId,
                totalPrice,
                TransactionType.PAYMENT,
                task.id,
            );
                        //5.5
            await this.notificationsService.create(tx, {
                userId: d.assistantId,
                type: NotificationType.TASK_STATUS,
                title: 'New booking request',
                body: `You have a new booking request (task #${task.id})`,
                taskId: task.id,
            });

            return task;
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
        //1
        const task = await this.prisma.task.findUnique({
            where: { id },
            include: {
                ...TASK_INCLUDE,
                proofs: { select: { id: true, imageUrl: true, createdAt: true } },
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

        return task;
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
        return this.changeStatus(user, id, TaskStatus.COMPLETED, [TaskStatus.IN_PROGRESS], {
            report: d.report,
        });
    }

    private async changeStatus(
        user: AuthUser,
        id: number,
        to: TaskStatus,
        from: TaskStatus[],
        data: Prisma.TaskUpdateManyMutationInput = {},
    ) {
        return this.prisma.$transaction(async (tx) => {
            //1
            const task = await tx.task.findUnique({ where: { id } });

            if (!task || (task.clientId !== user.id && task.assistantId !== user.id)) {
                throw new NotFoundException('task not found');
            }

            //2
            if (!from.includes(task.status)) {
                throw new ConflictException(
                    `cannot change status from ${task.status} to ${to}`,
                );
            }
                        //2.1
            if (to === TaskStatus.COMPLETED) {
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
            });
            //5
            if (to === TaskStatus.REJECTED || to === TaskStatus.CANCELLED) {
                await this.walletService.credit(
                    tx,
                    task.clientId,
                    task.totalPrice,
                    TransactionType.REFUND,
                    id,
                );
            }

            if (to === TaskStatus.COMPLETED) {
                await this.walletService.credit(
                    tx,
                    task.assistantId,
                    task.totalPrice - task.commissionAmount,
                    TransactionType.EARNING,
                    id,
                );

                await tx.assistantProfile.update({
                    where: { userId: task.assistantId },
                    data: { tasksDone: { increment: 1 } },
                });
            }

            //6
            return tx.task.findUniqueOrThrow({ where: { id }, include: TASK_INCLUDE });
        });
    }
}
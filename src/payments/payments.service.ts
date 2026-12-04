import {BadRequestException,ConflictException,Injectable,NotFoundException,} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import {NotificationType,PaymentStatus,Prisma,TaskStatus,TransactionType,} from '../generated/prisma/browser.js';
import { formatUserName } from '../common/utils/user-name.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { WalletService } from '../wallet/wallet.service.js';
import { QueryPaymentsDto } from './dto/query-payments.dto.js';
import { RejectPaymentDto } from './dto/reject-payment.dto.js';
import { SubmitPaymentDto } from './dto/submit-payment.dto.js';

const PAYMENTS_DIR = join(process.cwd(), 'uploads', 'payments');

const IMAGE_TYPES = [
  {
    ext: 'jpg',
    check: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    ext: 'png',
    check: (b: Buffer) =>
      b
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    ext: 'webp',
    check: (b: Buffer) =>
      b.subarray(0, 4).toString('ascii') === 'RIFF' &&
      b.subarray(8, 12).toString('ascii') === 'WEBP',
  },
];

const MIME_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const PAYMENT_SELECT = {
  id: true,
  taskId: true,
  method: true,
  amount: true,
  transferReference: true,
  status: true,
  rejectReason: true,
  reviewedAt: true,
  refundReason: true,
  refundReference: true,
  refundedAt: true,
  createdAt: true,
} satisfies Prisma.PaymentSelect;

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly walletService: WalletService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async submit(
    clientId: number,
    taskId: number,
    file: { buffer: Buffer } | undefined,
    dto: SubmitPaymentDto,
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('payment proof image is required');
    }

    const ext = IMAGE_TYPES.find((type) => type.check(file.buffer))?.ext;
    if (!ext) {
      throw new BadRequestException(
        'only jpg, png and webp images are allowed',
      );
    }

    const task = await this.prisma.task.findUnique({
      where: { id: taskId },
      select: { id: true, clientId: true, status: true, totalPrice: true },
    });

    if (!task || task.clientId !== clientId) {
      throw new NotFoundException('task not found');
    }
    if (task.status !== TaskStatus.AWAITING_PAYMENT) {
      throw new ConflictException('task is not awaiting payment');
    }

    await mkdir(PAYMENTS_DIR, { recursive: true });
    const fileName = `${randomUUID()}.${ext}`;
    const filePath = join(PAYMENTS_DIR, fileName);
    await writeFile(filePath, file.buffer);

    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(4, ${taskId}::int)`;

        const pending = await tx.payment.findFirst({
          where: { taskId, status: PaymentStatus.PENDING },
          select: { id: true },
        });
        if (pending) {
          throw new ConflictException(
            'a payment proof is already pending review',
          );
        }

        return tx.payment.create({
          data: {
            taskId,
            amount: task.totalPrice,
            proofUrl: fileName,
            transferReference: dto.transferReference,
          },
          select: PAYMENT_SELECT,
        });
      });
    } catch (error) {
      try {
        await unlink(filePath);
      } catch (cleanupError) {
        throw new AggregateError(
          [error, cleanupError],
          'Payment record failed and the uploaded proof could not be removed',
        );
      }
      throw error;
    }
  }

  async findAll(q: QueryPaymentsDto) {
    const where: Prisma.PaymentWhereInput = {
      ...(q.status && { status: q.status }),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.payment.findMany({
        where,
        select: {
          ...PAYMENT_SELECT,
          task: {
            select: {
              id: true,
              status: true,
              client: { select: { id: true, firstName: true, lastName: true } },
              assistant: {
                select: { id: true, firstName: true, lastName: true },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
      this.prisma.payment.count({ where }),
    ]);

    return {
      items: rows.map(({ task, ...payment }) => ({
        ...payment,
        task: {
          id: task.id,
          status: task.status,
          client: {
            id: task.client.id,
            fullName: formatUserName(
              task.client.firstName,
              task.client.lastName,
            ),
          },
          assistant: {
            id: task.assistant.id,
            fullName: formatUserName(
              task.assistant.firstName,
              task.assistant.lastName,
            ),
          },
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

  async getProof(id: number) {
    const payment = await this.prisma.payment.findUnique({
      where: { id },
      select: { proofUrl: true },
    });
    if (!payment) {
      throw new NotFoundException('payment not found');
    }

    const fileName = basename(payment.proofUrl);
    let buffer: Buffer;
    try {
      buffer = await readFile(join(PAYMENTS_DIR, fileName));
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        throw new NotFoundException('payment proof not found');
      }
      throw error;
    }

    return {
      buffer,
      type:
        MIME_TYPES[extname(fileName).slice(1)] ?? 'application/octet-stream',
    };
  }

  async approve(adminId: number, id: number) {
    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({
        where: { id },
        select: {
          id: true,
          taskId: true,
          amount: true,
          status: true,
          task: {
            select: {
              id: true,
              clientId: true,
              assistantId: true,
              status: true,
              totalPrice: true,
              commissionAmount: true,
            },
          },
        },
      });

      if (!payment) {
        throw new NotFoundException('payment not found');
      }
      if (
        payment.status !== PaymentStatus.PENDING ||
        payment.task.status !== TaskStatus.AWAITING_PAYMENT
      ) {
        throw new ConflictException('payment is no longer pending');
      }
      if (payment.amount !== payment.task.totalPrice) {
        throw new ConflictException('payment amount does not match task total');
      }

      const { count } = await tx.payment.updateMany({
        where: { id, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.VERIFIED,
          rejectReason: null,
          reviewedById: adminId,
          reviewedAt: new Date(),
        },
      });
      if (count === 0) {
        throw new ConflictException('payment is no longer pending');
      }

      const changed = await tx.task.updateMany({
        where: { id: payment.task.id, status: TaskStatus.AWAITING_PAYMENT },
        data: { status: TaskStatus.COMPLETED, completedAt: new Date() },
      });
      if (changed.count === 0) {
        throw new ConflictException('task status changed, try again');
      }

      await tx.taskStatusLog.create({
        data: {
          taskId: payment.task.id,
          fromStatus: TaskStatus.AWAITING_PAYMENT,
          toStatus: TaskStatus.COMPLETED,
          changedById: adminId,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: adminId,
          action: 'PAYMENT_APPROVED',
          entityType: 'Payment',
          entityId: id,
          metadata: { taskId: payment.task.id, amount: payment.amount },
        },
      });

      await this.walletService.credit(
        tx,
        payment.task.assistantId,
        payment.task.totalPrice,
        TransactionType.EARNING,
        payment.task.id,
      );
      if (payment.task.commissionAmount > 0) {
        await this.walletService.debit(
          tx,
          payment.task.assistantId,
          payment.task.commissionAmount,
          TransactionType.COMMISSION,
          payment.task.id,
        );
      }

      await tx.assistantProfile.update({
        where: { userId: payment.task.assistantId },
        data: { tasksDone: { increment: 1 } },
      });

      await Promise.all([
        this.notificationsService.create(tx, {
          userId: payment.task.clientId,
          type: NotificationType.PAYMENT,
          title: 'Payment verified',
          body: `Payment for task #${payment.task.id} was verified`,
          taskId: payment.task.id,
        }),
        this.notificationsService.create(tx, {
          userId: payment.task.assistantId,
          type: NotificationType.PAYMENT,
          title: 'Task payment verified',
          body: `Payment for task #${payment.task.id} was verified`,
          taskId: payment.task.id,
        }),
      ]);

      return { message: 'payment verified and task completed' };
    });
  }

  async reject(adminId: number, id: number, dto: RejectPaymentDto) {
    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({
        where: { id },
        select: {
          taskId: true,
          status: true,
          task: { select: { clientId: true } },
        },
      });
      if (!payment) {
        throw new NotFoundException('payment not found');
      }
      if (payment.status !== PaymentStatus.PENDING) {
        throw new ConflictException('payment is no longer pending');
      }

      const { count } = await tx.payment.updateMany({
        where: { id, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.REJECTED,
          rejectReason: dto.reason,
          reviewedById: adminId,
          reviewedAt: new Date(),
        },
      });
      if (count === 0) {
        throw new ConflictException('payment is no longer pending');
      }

      await tx.auditLog.create({
        data: {
          actorId: adminId,
          action: 'PAYMENT_REJECTED',
          entityType: 'Payment',
          entityId: id,
          metadata: { taskId: payment.taskId, reason: dto.reason },
        },
      });
      await this.notificationsService.create(tx, {
        userId: payment.task.clientId,
        type: NotificationType.PAYMENT,
        title: 'Payment proof rejected',
        body: `Payment proof for task #${payment.taskId} was rejected: ${dto.reason}`,
        taskId: payment.taskId,
      });

      return { message: 'payment rejected' };
    });
  }

}

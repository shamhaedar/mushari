import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PaymentStatus,
  Prisma,
  TaskStatus,
  TransactionType,
} from '../generated/prisma/browser.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { WalletService } from '../wallet/wallet.service.js';
import { PaymentsService } from './payments.service.js';

vi.mock('node:fs/promises', () => ({
  mkdir: vi.fn(),
  readFile: vi.fn(),
  unlink: vi.fn(),
  writeFile: vi.fn(),
}));

describe('PaymentsService', () => {
  let service: PaymentsService;
  let prisma: {
    task: { findUnique: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let tx: {
    $executeRaw: ReturnType<typeof vi.fn>;
    payment: {
      findFirst: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
    task: { updateMany: ReturnType<typeof vi.fn> };
    taskStatusLog: { create: ReturnType<typeof vi.fn> };
    assistantProfile: { update: ReturnType<typeof vi.fn> };
  };
  let wallet: {
    credit: ReturnType<typeof vi.fn>;
    debit: ReturnType<typeof vi.fn>;
  };
  let notifications: { create: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    tx = {
      $executeRaw: vi.fn(),
      payment: {
        findFirst: vi.fn(),
        findUnique: vi.fn(),
        updateMany: vi.fn(),
        create: vi.fn(),
      },
      task: { updateMany: vi.fn() },
      taskStatusLog: { create: vi.fn() },
      assistantProfile: { update: vi.fn() },
    };
    prisma = {
      task: { findUnique: vi.fn() },
      $transaction: vi.fn(
        async (operation: (transaction: Prisma.TransactionClient) => unknown) =>
          operation(tx as unknown as Prisma.TransactionClient),
      ),
    };
    wallet = { credit: vi.fn(), debit: vi.fn() };
    notifications = { create: vi.fn() };
    service = new PaymentsService(
      prisma as unknown as PrismaService,
      wallet as unknown as WalletService,
      notifications as unknown as NotificationsService,
    );
  });

  it('saves payment proof only while the task awaits payment', async () => {
    prisma.task.findUnique.mockResolvedValue({
      id: 21,
      clientId: 7,
      status: TaskStatus.AWAITING_PAYMENT,
      totalPrice: 1200,
    });
    tx.payment.findFirst.mockResolvedValue(null);
    tx.payment.create.mockResolvedValue({
      id: 5,
      status: PaymentStatus.PENDING,
    });

    const result = await service.submit(
      7,
      21,
      { buffer: Buffer.from([0xff, 0xd8, 0xff]) },
      { transferReference: 'ref-123' },
    );

    expect(tx.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          taskId: 21,
          amount: 1200,
          transferReference: 'ref-123',
        }),
      }),
    );
    expect(result).toEqual({ id: 5, status: PaymentStatus.PENDING });
  });

  it('rejects payment proofs while a task is in another state', async () => {
    prisma.task.findUnique.mockResolvedValue({
      id: 21,
      clientId: 7,
      status: TaskStatus.IN_PROGRESS,
      totalPrice: 1200,
    });

    await expect(
      service.submit(7, 21, { buffer: Buffer.from([0xff, 0xd8, 0xff]) }, {}),
    ).rejects.toThrow('task is not awaiting payment');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('completes the task and settles assistant earnings after payment approval', async () => {
    tx.payment.findUnique.mockResolvedValue({
      id: 5,
      taskId: 21,
      amount: 1200,
      status: PaymentStatus.PENDING,
      task: {
        id: 21,
        clientId: 7,
        assistantId: 8,
        status: TaskStatus.AWAITING_PAYMENT,
        totalPrice: 1200,
        commissionAmount: 120,
      },
    });
    tx.payment.updateMany.mockResolvedValue({ count: 1 });
    tx.task.updateMany.mockResolvedValue({ count: 1 });

    await service.approve(1, 5);

    expect(tx.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: PaymentStatus.VERIFIED }),
      }),
    );
    expect(tx.task.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: TaskStatus.COMPLETED }),
      }),
    );
    expect(wallet.credit).toHaveBeenCalledWith(
      tx,
      8,
      1200,
      TransactionType.EARNING,
      21,
    );
    expect(wallet.debit).toHaveBeenCalledWith(
      tx,
      8,
      120,
      TransactionType.COMMISSION,
      21,
    );
  });
});

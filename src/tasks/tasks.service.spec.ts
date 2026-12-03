import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ExpenseStatus, Role, TaskStatus } from '../generated/prisma/browser.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TasksService } from './tasks.service.js';

describe('TasksService expense workflow', () => {
    let service: TasksService;
    let prisma: { $transaction: ReturnType<typeof vi.fn> };
    let tx: {
        $executeRaw: ReturnType<typeof vi.fn>;
        task: {
            findUnique: ReturnType<typeof vi.fn>;
            findUniqueOrThrow: ReturnType<typeof vi.fn>;
            update: ReturnType<typeof vi.fn>;
            updateMany: ReturnType<typeof vi.fn>;
        };
        taskExpense: {
            findFirst: ReturnType<typeof vi.fn>;
            updateMany: ReturnType<typeof vi.fn>;
            count: ReturnType<typeof vi.fn>;
        };
    };
    let notifications: { create: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        tx = {
            $executeRaw: vi.fn(),
            task: {
                findUnique: vi.fn(),
                findUniqueOrThrow: vi.fn(),
                update: vi.fn(),
                updateMany: vi.fn(),
            },
            taskExpense: {
                findFirst: vi.fn(),
                updateMany: vi.fn(),
                count: vi.fn(),
            },
        };
        prisma = {
            $transaction: vi.fn(
                async (operation: (transaction: unknown) => unknown) => operation(tx),
            ),
        };
        notifications = { create: vi.fn() };
        service = new TasksService(
            prisma as unknown as PrismaService,
            notifications as unknown as NotificationsService,
        );
    });

    it('adds an approved expense to the payable task total exactly once', async () => {
        tx.task.findUnique.mockResolvedValue({
            clientId: 7,
            assistantId: 8,
            status: TaskStatus.IN_PROGRESS,
        });
        tx.taskExpense.findFirst.mockResolvedValue({
            id: 5,
            amount: 250,
            status: ExpenseStatus.PENDING,
        });
        tx.taskExpense.updateMany.mockResolvedValue({ count: 1 });
        tx.task.findUniqueOrThrow.mockResolvedValue({
            totalPrice: 1000,
            expensesTotal: 0,
        });

        await service.reviewExpense(
            { id: 7, role: Role.CLIENT, sessionId: 1 },
            21,
            5,
            true,
        );

        expect(tx.task.update).toHaveBeenCalledWith({
            where: { id: 21 },
            data: {
                totalPrice: { increment: 250 },
                expensesTotal: { increment: 250 },
            },
        });
        expect(tx.taskExpense.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 5, taskId: 21, status: ExpenseStatus.PENDING },
                data: { status: ExpenseStatus.APPROVED },
            }),
        );
    });

    it('does not send a task for payment while an expense is pending review', async () => {
        tx.task.findUnique.mockResolvedValue({
            clientId: 7,
            assistantId: 8,
            status: TaskStatus.PENDING_CLIENT_REVIEW,
        });
        tx.taskExpense.count.mockResolvedValue(1);

        await expect(
            service.approveCompletion({
                id: 7,
                role: Role.CLIENT,
                sessionId: 1,
            }, 21),
        ).rejects.toThrow('review all task expenses before approving completion');
        expect(tx.task.updateMany).not.toHaveBeenCalled();
    });
});

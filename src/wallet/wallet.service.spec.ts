import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    Prisma,
    SettlementStatus,
    TransactionType,
} from '../generated/prisma/browser.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { WalletService } from './wallet.service.js';

describe('WalletService settlements', () => {
    let service: WalletService;
    let prisma: { $transaction: ReturnType<typeof vi.fn> };
    let tx: {
        $executeRaw: ReturnType<typeof vi.fn>;
        wallet: {
            findUnique: ReturnType<typeof vi.fn>;
            updateMany: ReturnType<typeof vi.fn>;
            findUniqueOrThrow: ReturnType<typeof vi.fn>;
        };
        transaction: { create: ReturnType<typeof vi.fn> };
        settlement: {
            aggregate: ReturnType<typeof vi.fn>;
            create: ReturnType<typeof vi.fn>;
            findUnique: ReturnType<typeof vi.fn>;
            updateMany: ReturnType<typeof vi.fn>;
        };
    };
    let notifications: { create: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        tx = {
            $executeRaw: vi.fn(),
            wallet: {
                findUnique: vi.fn(),
                updateMany: vi.fn(),
                findUniqueOrThrow: vi.fn(),
            },
            transaction: { create: vi.fn() },
            settlement: {
                aggregate: vi.fn(),
                create: vi.fn(),
                findUnique: vi.fn(),
                updateMany: vi.fn(),
            },
        };
        prisma = {
            $transaction: vi.fn(
                async (operation: (transaction: Prisma.TransactionClient) => unknown) =>
                    operation(tx as unknown as Prisma.TransactionClient),
            ),
        };
        notifications = { create: vi.fn() };
        service = new WalletService(
            prisma as unknown as PrismaService,
            notifications as unknown as NotificationsService,
        );
    });

    it('reserves pending requests when checking available settlement funds', async () => {
        tx.wallet.findUnique.mockResolvedValue({ id: 3, balance: 1000 });
        tx.settlement.aggregate.mockResolvedValue({ _sum: { amount: 400 } });

        await expect(service.requestSettlement(8, 601)).rejects.toThrow(
            'settlement amount exceeds available balance',
        );
        expect(tx.settlement.create).not.toHaveBeenCalled();

        tx.settlement.create.mockResolvedValue({ id: 9, amount: 600 });
        await service.requestSettlement(8, 600);
        expect(tx.settlement.create).toHaveBeenCalledWith({
            data: { walletId: 3, amount: 600 },
        });
    });

    it('records a payout transaction linked to the paid settlement', async () => {
        tx.settlement.findUnique
            .mockResolvedValueOnce({
                id: 9,
                status: SettlementStatus.PENDING,
                wallet: { userId: 8 },
            })
            .mockResolvedValueOnce({
                id: 9,
                amount: 600,
                status: SettlementStatus.PENDING,
                wallet: { userId: 8 },
            });
        tx.wallet.updateMany.mockResolvedValue({ count: 1 });
        tx.wallet.findUniqueOrThrow.mockResolvedValue({ id: 3, balance: 400 });
        tx.settlement.updateMany.mockResolvedValue({ count: 1 });

        await service.paySettlement(9);

        expect(tx.transaction.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
                walletId: 3,
                settlementId: 9,
                type: TransactionType.PAYOUT,
                amount: 600,
                balanceAfter: 400,
            }),
        });
        expect(tx.settlement.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 9, status: SettlementStatus.PENDING },
                data: expect.objectContaining({ status: SettlementStatus.PAID }),
            }),
        );
    });
});

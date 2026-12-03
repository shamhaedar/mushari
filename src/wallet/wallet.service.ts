import {
    BadRequestException,
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import {
    NotificationType,
    Prisma,
    SettlementStatus,
    TransactionType,
} from '../generated/prisma/browser.js';
import { QueryTransactionsDto } from './dto/query-transactions.dto.js';
import { QuerySettlementsDto } from './dto/query-settlements.dto.js';
import { NotificationsService } from '../notifications/notifications.service.js';


@Injectable()
export class WalletService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly notificationsService: NotificationsService,
    ) {}

    async getWallet(userId: number) {
        return this.prisma.wallet.findUniqueOrThrow({
            where: { userId },
            select: { id: true, balance: true },
        });
    }

    async getTransactions(userId: number, q: QueryTransactionsDto) {
        const where: Prisma.TransactionWhereInput = {
            wallet: { userId },
            ...(q.type && { type: q.type }),
        };

        const [items, total] = await this.prisma.$transaction([
            this.prisma.transaction.findMany({
                where,
                orderBy: { id: 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
            }),
            this.prisma.transaction.count({ where }),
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

    async requestSettlement(userId: number, amount: number) {
        return this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(5, ${userId}::int)`;
            const wallet = await tx.wallet.findUnique({
                where: { userId },
                select: { id: true, balance: true },
            });
            if (!wallet) {
                throw new NotFoundException('wallet not found');
            }

            const pending = await tx.settlement.aggregate({
                where: { walletId: wallet.id, status: SettlementStatus.PENDING },
                _sum: { amount: true },
            });
            const available = wallet.balance - (pending._sum.amount ?? 0);
            if (amount > available) {
                throw new BadRequestException('settlement amount exceeds available balance');
            }

            const settlement = await tx.settlement.create({
                data: { walletId: wallet.id, amount },
            });
            await this.notificationsService.create(tx, {
                userId,
                type: NotificationType.WALLET,
                title: 'Settlement requested',
                body: `Your settlement request #${settlement.id} is pending review`,
            });
            return settlement;
        });
    }

    async getSettlements(userId: number, q: QuerySettlementsDto) {
        const where: Prisma.SettlementWhereInput = {
            wallet: { userId },
            ...(q.status && { status: q.status }),
        };
        return this.findSettlements(where, q);
    }

    async getSettlementsForAdmin(q: QuerySettlementsDto) {
        return this.findSettlements(
            { ...(q.status && { status: q.status }) },
            q,
        );
    }

    private async findSettlements(
        where: Prisma.SettlementWhereInput,
        q: QuerySettlementsDto,
    ) {
        const [items, total] = await this.prisma.$transaction([
            this.prisma.settlement.findMany({
                where,
                include: {
                    wallet: {
                        select: {
                            user: { select: { id: true, firstName: true, lastName: true } },
                        },
                    },
                    transactions: { select: { id: true, type: true, amount: true, createdAt: true } },
                },
                orderBy: { createdAt: 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
            }),
            this.prisma.settlement.count({ where }),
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

    async paySettlement(settlementId: number) {
        return this.prisma.$transaction(async (tx) => {
            const firstRead = await tx.settlement.findUnique({
                where: { id: settlementId },
                select: { id: true, status: true, wallet: { select: { userId: true } } },
            });
            if (!firstRead) {
                throw new NotFoundException('settlement not found');
            }
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(5, ${firstRead.wallet.userId}::int)`;

            const settlement = await tx.settlement.findUnique({
                where: { id: settlementId },
                select: {
                    id: true,
                    amount: true,
                    status: true,
                    wallet: { select: { userId: true } },
                },
            });
            if (!settlement) {
                throw new NotFoundException('settlement not found');
            }
            if (settlement.status !== SettlementStatus.PENDING) {
                throw new ConflictException('settlement is no longer pending');
            }

            await this.debit(
                tx,
                settlement.wallet.userId,
                settlement.amount,
                TransactionType.PAYOUT,
                undefined,
                settlement.id,
            );
            const updated = await tx.settlement.updateMany({
                where: { id: settlement.id, status: SettlementStatus.PENDING },
                data: { status: SettlementStatus.PAID, paidAt: new Date() },
            });
            if (updated.count === 0) {
                throw new ConflictException('settlement is no longer pending');
            }

            await this.notificationsService.create(tx, {
                userId: settlement.wallet.userId,
                type: NotificationType.WALLET,
                title: 'Settlement paid',
                body: `Settlement request #${settlement.id} has been paid`,
            });
            return { message: 'settlement marked as paid' };
        });
    }

    // Used by Payments during verified payment settlement.
    async credit(
        tx: Prisma.TransactionClient,
        userId: number,
        amount: number,
        type: TransactionType,
        taskId?: number,
    ) {
        const wallet = await tx.wallet.update({
            where: { userId },
            data: { balance: { increment: amount } },
        });

        await tx.transaction.create({
            data: {
                walletId: wallet.id,
                taskId,
                type,
                amount,
                balanceAfter: wallet.balance,
            },
        });

        return { balance: wallet.balance };
    }

    // Used by Payments during verified payment settlement.
    async debit(
        tx: Prisma.TransactionClient,
        userId: number,
        amount: number,
        type: TransactionType,
        taskId?: number,
        settlementId?: number,
    ) {
        const { count } = await tx.wallet.updateMany({
            where: { userId, balance: { gte: amount } },
            data: { balance: { decrement: amount } },
        });

        if (count === 0) {
            throw new BadRequestException('insufficient balance');
        }

        const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId } });

        await tx.transaction.create({
            data: {
                walletId: wallet.id,
                taskId,
                settlementId,
                type,
                amount,
                balanceAfter: wallet.balance,
            },
        });

        return { balance: wallet.balance };
    }
}
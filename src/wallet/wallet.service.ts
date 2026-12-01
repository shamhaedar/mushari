import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { TopupDto } from './dto/topup.dto.js';
import { Prisma, TransactionType } from '../generated/prisma/browser.js';
import { QueryTransactionsDto } from './dto/query-transactions.dto.js';


@Injectable()
export class WalletService {
    constructor(private readonly prisma: PrismaService) {}

    async getWallet(userId: number) {
        return this.prisma.wallet.findUniqueOrThrow({
            where: { userId },
            select: { id: true, balance: true },
        });
    }

    async topup(userId: number, d: TopupDto) {
        return this.prisma.$transaction((tx) =>
            this.credit(tx, userId, d.amount, TransactionType.TOPUP),
        );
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

    //1 used by Tasks inside its own $transaction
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

    //2 used by Tasks inside its own $transaction
    async debit(
        tx: Prisma.TransactionClient,
        userId: number,
        amount: number,
        type: TransactionType,
        taskId?: number,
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
                type,
                amount,
                balanceAfter: wallet.balance,
            },
        });

        return { balance: wallet.balance };
    }
}
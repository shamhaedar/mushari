import { ConflictException } from '@nestjs/common';
import { Prisma, TaskStatus } from '../generated/prisma/browser.js';
import { formatUserName } from '../common/utils/user-name.js';

export const BUSY_STATUSES: TaskStatus[] = [
    TaskStatus.PENDING,
    TaskStatus.ACCEPTED,
    TaskStatus.ON_THE_WAY,
    TaskStatus.IN_PROGRESS,
    TaskStatus.PENDING_CLIENT_REVIEW,
    TaskStatus.AWAITING_PAYMENT,
];

export const TASK_INCLUDE = {
    category: { select: { id: true, name: true } },
    client: { select: { id: true, firstName: true, lastName: true } },
    assistant: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.TaskInclude;

export const taskWithFullNames = <T extends {
    client: { id: number; firstName: string; lastName: string };
    assistant: { id: number; firstName: string; lastName: string };
}>(task: T) => ({
    ...task,
    client: {
        id: task.client.id,
        fullName: formatUserName(task.client.firstName, task.client.lastName),
    },
    assistant: {
        id: task.assistant.id,
        fullName: formatUserName(task.assistant.firstName, task.assistant.lastName),
    },
});

export async function calculateTaskPricing(
    tx: Pick<Prisma.TransactionClient, 'financeSetting'>,
    hourlyRate: number,
    hours: number,
) {
    const totalPrice = hourlyRate * hours;
    const financeSettings = await tx.financeSetting.findUnique({
        where: { id: 1 },
        select: { commissionRateBps: true },
    });
    const commissionRateBps = financeSettings?.commissionRateBps ?? 2000;

    return {
        hourlyRate,
        serviceFee: 0,
        totalPrice,
        commissionAmount: Math.round((totalPrice * commissionRateBps) / 10000),
    };
}

export async function assertAssistantHasNoConflict(
    tx: Prisma.TransactionClient,
    assistantId: number,
    scheduledAt: Date,
    endsAt: Date,
) {
    const conflict = await tx.task.findFirst({
        where: {
            assistantId,
            status: { in: BUSY_STATUSES },
            scheduledAt: { lt: endsAt },
            endsAt: { gt: scheduledAt },
        },
        select: { id: true },
    });

    if (conflict) {
        throw new ConflictException('assistant is busy at this time');
    }
}

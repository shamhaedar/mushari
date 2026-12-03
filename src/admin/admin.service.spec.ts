import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskStatus } from '../generated/prisma/browser.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdminService } from './admin.service.js';

describe('AdminService dashboard summaries', () => {
    let service: AdminService;
    let prisma: {
        task: { groupBy: ReturnType<typeof vi.fn> };
        user: { count: ReturnType<typeof vi.fn> };
        assistantProfile: { count: ReturnType<typeof vi.fn> };
        identityVerification: { count: ReturnType<typeof vi.fn> };
    };

    beforeEach(() => {
        prisma = {
            task: { groupBy: vi.fn() },
            user: { count: vi.fn() },
            assistantProfile: { count: vi.fn() },
            identityVerification: { count: vi.fn() },
        };
        service = new AdminService(prisma as unknown as PrismaService);
    });

    it('combines active task states for the operations dashboard', async () => {
        prisma.task.groupBy.mockResolvedValue([
            { status: TaskStatus.PENDING, _count: { _all: 4 } },
            { status: TaskStatus.ACCEPTED, _count: { _all: 2 } },
            { status: TaskStatus.IN_PROGRESS, _count: { _all: 3 } },
            { status: TaskStatus.COMPLETED, _count: { _all: 8 } },
        ]);

        const summary = await service.getOperationsSummary(30);

        expect(summary.totalRequests).toBe(17);
        expect(summary.awaitingAssignment).toBe(4);
        expect(summary.inProgress).toBe(5);
        expect(summary.completed).toBe(8);
    });

    it('returns account and verification KPIs from the corresponding tables', async () => {
        prisma.user.count
            .mockResolvedValueOnce(12)
            .mockResolvedValueOnce(30);
        prisma.assistantProfile.count.mockResolvedValue(7);
        prisma.identityVerification.count.mockResolvedValue(3);

        await expect(service.getAccountSummary()).resolves.toEqual({
            customers: 12,
            verifiedAssistants: 7,
            pendingApplications: 3,
            activeAccounts: 30,
        });
    });
});

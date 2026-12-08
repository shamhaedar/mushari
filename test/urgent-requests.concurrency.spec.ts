import { PrismaPg } from '@prisma/adapter-pg';
import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationType, Role, UrgentOfferStatus, UrgentRequestStatus } from '../src/generated/prisma/browser.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { UrgentRequestsService } from '../src/urgent-requests/urgent-requests.service.js';

const testDatabaseUrl = process.env.URGENT_TEST_DATABASE_URL;
const describeWithTestDatabase = testDatabaseUrl ? describe : describe.skip;

describeWithTestDatabase('urgent request concurrent acceptance', () => {
    let db: PrismaClient;
    let service: UrgentRequestsService;
    let clientId: number;
    let categoryId: number;
    let requestId: number;
    let assistantIds: number[] = [];
    let assistantProfileIds: number[] = [];

    beforeAll(async () => {
        const url = new URL(testDatabaseUrl!);
        const configuredDatabase = decodeURIComponent(url.pathname.slice(1));
        if (!configuredDatabase.toLowerCase().includes('test')) {
            throw new Error('URGENT_TEST_DATABASE_URL must target a database with "test" in its name');
        }

        db = new PrismaClient({
            adapter: new PrismaPg({ connectionString: testDatabaseUrl! }),
        });
        await db.$connect();
        const [row] = await db.$queryRaw<{ databaseName: string }[]>`
            SELECT current_database() AS "databaseName"
        `;
        if (!row.databaseName.toLowerCase().includes('test')) {
            throw new Error('Connected database name must include "test"');
        }

        const suffix = `${Date.now()}${Math.floor(Math.random() * 10000)}`;
        const client = await db.user.create({
            data: {
                role: Role.CLIENT,
                firstName: 'Urgent',
                lastName: 'Client',
                phone: `+1555${suffix.slice(-10)}`,
                passwordHash: 'test-hash',
            },
            select: { id: true },
        });
        clientId = client.id;
        const category = await db.category.create({
            data: { name: `Urgent test ${suffix}`, hourlyRate: 1500 },
            select: { id: true },
        });
        categoryId = category.id;

        const assistants = await Promise.all(
            Array.from({ length: 5 }, (_, index) =>
                db.user.create({
                    data: {
                        role: Role.ASSISTANT,
                        firstName: `Urgent Assistant ${index}`,
                        lastName: 'Test',
                        phone: `+1666${String(Number(suffix.slice(-8)) + index).slice(-8)}`,
                        passwordHash: 'test-hash',
                        assistantProfile: {
                            create: {
                                isVerified: true,
                                isAvailable: true,
                                lastLatitude: 33.5138,
                                lastLongitude: 36.2765,
                                lastLocationUpdatedAt: new Date(),
                                services: { create: { categoryId } },
                            },
                        },
                    },
                    select: { id: true, assistantProfile: { select: { id: true } } },
                }),
            ),
        );
        assistantIds = assistants.map(({ id }) => id);
        assistantProfileIds = assistants.map(({ assistantProfile }) => assistantProfile!.id);

        const request = await db.urgentRequest.create({
            data: {
                clientId,
                categoryId,
                description: 'Concurrency test request',
                address: 'Test address',
                latitude: 33.5138,
                longitude: 36.2765,
                status: UrgentRequestStatus.SEARCHING,
                wave: 1,
                radiusKm: 2,
                expiresAt: new Date(Date.now() + 120000),
            },
            select: { id: true },
        });
        requestId = request.id;
        await db.urgentOffer.createMany({
            data: assistantIds.map((assistantId) => ({
                requestId,
                assistantId,
                status: UrgentOfferStatus.OFFERED,
                expiresAt: new Date(Date.now() + 120000),
            })),
        });

        const prisma = db as unknown as PrismaService;
        const notifications = new NotificationsService(prisma);
        const config = { get: () => undefined } as unknown as ConfigService;
        service = new UrgentRequestsService(prisma, notifications, config);
    }, 30000);

    afterAll(async () => {
        if (!db) {
            return;
        }
        const userIds = [clientId, ...assistantIds].filter(Boolean);
        if (userIds.length > 0) {
            await db.notification.deleteMany({ where: { userId: { in: userIds } } });
        }
        if (clientId) {
            await db.task.deleteMany({ where: { clientId } });
        }
        if (requestId) {
            await db.urgentRequest.deleteMany({ where: { id: requestId } });
        }
        if (assistantIds.length > 0) {
            await db.assistantService.deleteMany({
                where: { assistantId: { in: assistantProfileIds } },
            });
            await db.assistantProfile.deleteMany({ where: { userId: { in: assistantIds } } });
            await db.user.deleteMany({ where: { id: { in: assistantIds } } });
        }
        if (clientId) {
            await db.user.deleteMany({ where: { id: clientId } });
        }
        if (categoryId) {
            await db.category.deleteMany({ where: { id: categoryId } });
        }
        await db.$disconnect();
    });

    it('allows exactly one winner and leaves no task or client notification for losing claims', async () => {
        const results = await Promise.allSettled(
            assistantIds.map((assistantId) => service.accept(assistantId, requestId)),
        );
        const winners = results.filter((result) => result.status === 'fulfilled');
        const losers = results.filter((result) => result.status === 'rejected');

        expect(winners).toHaveLength(1);
        expect(losers).toHaveLength(assistantIds.length - 1);
        for (const loser of losers) {
            if (loser.status === 'rejected') {
                expect(loser.reason).toBeInstanceOf(ConflictException);
            }
        }

        const accepted = await db.urgentRequest.findUniqueOrThrow({
            where: { id: requestId },
            select: { status: true, taskId: true, acceptedAssistantId: true },
        });
        expect(accepted.status).toBe(UrgentRequestStatus.ACCEPTED);
        expect(accepted.taskId).not.toBeNull();
        expect(assistantIds).toContain(accepted.acceptedAssistantId);
        expect(await db.task.count({ where: { id: accepted.taskId } })).toBe(1);
        expect(await db.notification.count({
            where: {
                userId: clientId,
                taskId: accepted.taskId,
                title: 'Assistant is on the way',
                type: NotificationType.TASK_STATUS,
            },
        })).toBe(1);
        const losingAssistantIds = assistantIds.filter(
            (assistantId) => assistantId !== accepted.acceptedAssistantId,
        );
        expect(await db.task.count({
            where: { assistantId: { in: losingAssistantIds } },
        })).toBe(0);
        expect(await db.notification.count({
            where: {
                userId: { in: losingAssistantIds },
                title: 'Urgent request already taken',
            },
        })).toBe(losingAssistantIds.length);
        expect(await db.taskStatusLog.count({
            where: { taskId: accepted.taskId },
        })).toBe(1);
    }, 30000);
});

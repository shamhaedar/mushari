import { ConfigService } from '@nestjs/config';
import { NotificationType, TaskStatus, UrgentRequestStatus } from '../generated/prisma/browser.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { UrgentRequestsService } from './urgent-requests.service.js';

describe('UrgentRequestsService', () => {
    it('dispatches only in-radius assistants without a conflicting task', async () => {
        const request = {
            id: 20,
            clientId: 10,
            categoryId: 3,
            latitude: 33,
            longitude: 36,
            description: 'Pick up groceries',
            address: 'Main Street',
            status: UrgentRequestStatus.SEARCHING,
            wave: 1,
            radiusKm: 2,
            expiresAt: new Date(Date.now() + 90000),
        };
        const tx = {
            $executeRaw: vi.fn(),
            category: { findFirst: vi.fn().mockResolvedValue({ id: 3 }) },
            urgentRequest: {
                findFirst: vi.fn().mockResolvedValue(null),
                count: vi.fn().mockResolvedValue(0),
                create: vi.fn().mockResolvedValue(request),
            },
            urgentOffer: {
                findMany: vi.fn().mockResolvedValue([]),
                createMany: vi.fn().mockResolvedValue({ count: 1 }),
            },
            assistantProfile: {
                findMany: vi.fn().mockResolvedValue([
                    { userId: 101, lastLatitude: 33.01, lastLongitude: 36 },
                    { userId: 102, lastLatitude: 33.03, lastLongitude: 36 },
                    { userId: 103, lastLatitude: 33.005, lastLongitude: 36 },
                ]),
            },
            task: {
                findMany: vi.fn().mockResolvedValue([{ assistantId: 103 }]),
            },
        };
        const prisma = {
            $transaction: vi.fn(async (callback: (client: unknown) => unknown) => callback(tx)),
        } as unknown as PrismaService;
        const notifications = { create: vi.fn() } as unknown as NotificationsService;
        const config = { get: vi.fn().mockReturnValue(undefined) } as unknown as ConfigService;
        const service = new UrgentRequestsService(prisma, notifications, config);

        const result = await service.create(10, {
            categoryId: 3,
            address: 'Main Street',
            description: 'Pick up groceries',
            latitude: 33,
            longitude: 36,
        });

        expect(result).toMatchObject({ id: 20, wave: 1, radiusKm: 2 });
        expect(tx.urgentOffer.createMany).toHaveBeenCalledWith({
            data: [
                expect.objectContaining({
                    requestId: 20,
                    assistantId: 101,
                }),
            ],
        });
        expect(notifications.create).toHaveBeenCalledTimes(1);
        expect(notifications.create).toHaveBeenCalledWith(
            tx,
            expect.objectContaining({
                userId: 101,
                type: NotificationType.TASK_STATUS,
                preference: 'taskOffers',
            }),
        );
    });

    it('claims an eligible offer and creates a normal task in ON_THE_WAY state', async () => {
        const now = new Date();
        const request = {
            id: 20,
            clientId: 10,
            categoryId: 3,
            latitude: 33,
            longitude: 36,
            description: 'Pick up groceries',
            address: 'Main Street',
            status: UrgentRequestStatus.SEARCHING,
            wave: 1,
            radiusKm: 2,
            expiresAt: new Date(now.getTime() + 90000),
        };
        const task = {
            id: 55,
            status: TaskStatus.ON_THE_WAY,
            client: { id: 10, firstName: 'Client', lastName: 'One' },
            assistant: { id: 11, firstName: 'Assistant', lastName: 'One' },
        };
        const tx = {
            $executeRaw: vi.fn(),
            urgentRequest: {
                findUnique: vi.fn().mockResolvedValue(request),
                updateMany: vi.fn().mockResolvedValue({ count: 1 }),
                update: vi.fn(),
            },
            urgentOffer: {
                findFirst: vi.fn().mockResolvedValue({ id: 30 }),
                update: vi.fn(),
                findMany: vi.fn().mockResolvedValue([]),
                updateMany: vi.fn(),
            },
            assistantProfile: {
                findFirst: vi.fn().mockResolvedValue({
                    id: 1,
                    lastLatitude: 33.001,
                    lastLongitude: 36.001,
                }),
            },
            task: {
                findFirst: vi.fn().mockResolvedValue(null),
                create: vi.fn().mockResolvedValue(task),
            },
            category: { findFirst: vi.fn().mockResolvedValue({ id: 3, hourlyRate: 1200 }) },
            financeSetting: { findUnique: vi.fn().mockResolvedValue({ commissionRateBps: 2000 }) },
        };
        const prisma = {
            $transaction: vi.fn(async (callback: (client: unknown) => unknown) => callback(tx)),
        } as unknown as PrismaService;
        const notifications = { create: vi.fn() } as unknown as NotificationsService;
        const config = { get: vi.fn().mockReturnValue(undefined) } as unknown as ConfigService;
        const service = new UrgentRequestsService(prisma, notifications, config);

        const result = await service.accept(11, 20);

        expect(result).toMatchObject({
            requestId: 20,
            status: UrgentRequestStatus.ACCEPTED,
            task: {
                id: 55,
                status: TaskStatus.ON_THE_WAY,
                client: { id: 10, fullName: 'Client One' },
                assistant: { id: 11, fullName: 'Assistant One' },
            },
        });
        expect(tx.urgentRequest.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    id: 20,
                    status: UrgentRequestStatus.SEARCHING,
                    wave: 1,
                    expiresAt: expect.objectContaining({ gt: expect.any(Date) }),
                }),
            }),
        );
        expect(tx.task.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    clientId: 10,
                    assistantId: 11,
                    status: TaskStatus.ON_THE_WAY,
                    hours: 1,
                    totalPrice: 1200,
                    commissionAmount: 240,
                }),
            }),
        );
        expect(notifications.create).toHaveBeenCalledTimes(1);
        expect(notifications.create).toHaveBeenCalledWith(
            tx,
            expect.objectContaining({
                userId: 10,
                taskId: 55,
                title: 'Assistant is on the way',
            }),
        );
    });
});

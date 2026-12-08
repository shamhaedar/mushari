import {
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
    NotificationType,
    Prisma,
    Role,
    TaskStatus,
    UrgentOfferStatus,
    UrgentRequestStatus,
    UserStatus,
} from '../generated/prisma/browser.js';
import { formatUserName } from '../common/utils/user-name.js';
import { CancelAdminTaskDto } from '../admin/dto/cancel-admin-task.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
    assertAssistantHasNoConflict,
    BUSY_STATUSES,
    calculateTaskPricing,
    TASK_INCLUDE,
    taskWithFullNames,
} from '../tasks/task-helpers.js';
import { CreateUrgentRequestDto } from './dto/create-urgent-request.dto.js';
import { QueryAdminUrgentRequestsDto } from './dto/query-admin-urgent-requests.dto.js';

const DEFAULT_RADIUS_WAVES_KM = [2, 5, 10];
const DEFAULT_WAVE_TIMEOUT_SECONDS = 90;
const DEFAULT_LOCATION_MAX_AGE_SECONDS = 300;
const DEFAULT_REQUEST_LIMIT = 3;
const DEFAULT_REQUEST_WINDOW_SECONDS = 600;
const DEFAULT_TASK_HOURS = 1;
const CLIENT_LOCK_NAMESPACE = 7;
const REQUEST_LOCK_NAMESPACE = 8;
const OFFER_POLL_LIMIT = 50;
const DUE_REQUEST_BATCH_SIZE = 100;

interface GeoBounds {
    minLatitude: number;
    maxLatitude: number;
    longitudeConditions?: Prisma.AssistantProfileWhereInput[];
}

function parsePositiveNumber(value: string | undefined, key: string, fallback: number) {
    if (value === undefined) {
        return fallback;
    }

    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`${key} must be a positive number`);
    }
    return parsed;
}

function haversineKm(latitude1: number, longitude1: number, latitude2: number, longitude2: number) {
    const radians = (degrees: number) => (degrees * Math.PI) / 180;
    const latitudeDelta = radians(latitude2 - latitude1);
    const longitudeDelta = radians(longitude2 - longitude1);
    const rawA =
        Math.sin(latitudeDelta / 2) ** 2 +
        Math.cos(radians(latitude1)) *
            Math.cos(radians(latitude2)) *
            Math.sin(longitudeDelta / 2) ** 2;
    const a = Math.min(1, Math.max(0, rawA));
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getGeoBounds(latitude: number, longitude: number, radiusKm: number): GeoBounds {
    const latitudeDelta = radiusKm / 110.574;
    const minLatitude = Math.max(-90, latitude - latitudeDelta);
    const maxLatitude = Math.min(90, latitude + latitudeDelta);
    const cosine = Math.cos((latitude * Math.PI) / 180);
    const longitudeDelta = Math.abs(cosine) < 0.000001
        ? 180
        : radiusKm / (111.32 * Math.abs(cosine));

    if (longitudeDelta >= 180) {
        return { minLatitude, maxLatitude };
    }

    const west = longitude - longitudeDelta;
    const east = longitude + longitudeDelta;
    if (west < -180) {
        return {
            minLatitude,
            maxLatitude,
            longitudeConditions: [
                { lastLongitude: { gte: west + 360 } },
                { lastLongitude: { lte: east } },
            ],
        };
    }
    if (east > 180) {
        return {
            minLatitude,
            maxLatitude,
            longitudeConditions: [
                { lastLongitude: { gte: west } },
                { lastLongitude: { lte: east - 360 } },
            ],
        };
    }

    return {
        minLatitude,
        maxLatitude,
        longitudeConditions: [
            { lastLongitude: { gte: west, lte: east } },
        ],
    };
}

@Injectable()
export class UrgentRequestsService {
    private readonly radiusWavesKm: number[];
    private readonly waveTimeoutSeconds: number;
    private readonly locationMaxAgeSeconds: number;
    private readonly requestLimit: number;
    private readonly requestWindowSeconds: number;

    constructor(
        private readonly prisma: PrismaService,
        private readonly notificationsService: NotificationsService,
        config: ConfigService,
    ) {
        const waves = config.get<string>('URGENT_RADIUS_WAVES_KM');
        this.radiusWavesKm = waves === undefined
            ? DEFAULT_RADIUS_WAVES_KM
            : waves.split(',').map((value) => Number(value.trim()));
        if (
            this.radiusWavesKm.length === 0 ||
            this.radiusWavesKm.some((value, index, values) =>
                !Number.isFinite(value) ||
                value <= 0 ||
                (index > 0 && value <= values[index - 1]),
            )
        ) {
            throw new Error('URGENT_RADIUS_WAVES_KM must contain increasing positive values');
        }

        this.waveTimeoutSeconds = parsePositiveNumber(
            config.get<string>('URGENT_WAVE_TIMEOUT_SECONDS'),
            'URGENT_WAVE_TIMEOUT_SECONDS',
            DEFAULT_WAVE_TIMEOUT_SECONDS,
        );
        this.locationMaxAgeSeconds = parsePositiveNumber(
            config.get<string>('URGENT_LOCATION_MAX_AGE_SECONDS'),
            'URGENT_LOCATION_MAX_AGE_SECONDS',
            DEFAULT_LOCATION_MAX_AGE_SECONDS,
        );
        this.requestLimit = parsePositiveNumber(
            config.get<string>('URGENT_REQUEST_LIMIT'),
            'URGENT_REQUEST_LIMIT',
            DEFAULT_REQUEST_LIMIT,
        );
        this.requestWindowSeconds = parsePositiveNumber(
            config.get<string>('URGENT_REQUEST_WINDOW_SECONDS'),
            'URGENT_REQUEST_WINDOW_SECONDS',
            DEFAULT_REQUEST_WINDOW_SECONDS,
        );
    }

    async create(clientId: number, d: CreateUrgentRequestDto) {
        const now = new Date();
        return this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CLIENT_LOCK_NAMESPACE}, ${clientId}::int)`;

            const category = await tx.category.findFirst({
                where: { id: d.categoryId, isActive: true },
                select: { id: true },
            });
            if (!category) {
                throw new NotFoundException('category not found');
            }

            const openRequest = await tx.urgentRequest.findFirst({
                where: { clientId, status: UrgentRequestStatus.SEARCHING },
                select: { id: true },
            });
            if (openRequest) {
                throw new ConflictException('an urgent request is already open');
            }

            const since = new Date(now.getTime() - this.requestWindowSeconds * 1000);
            const recentRequests = await tx.urgentRequest.count({
                where: { clientId, createdAt: { gte: since } },
            });
            if (recentRequests >= this.requestLimit) {
                throw new ConflictException('urgent request limit reached');
            }

            const request = await tx.urgentRequest.create({
                data: {
                    clientId,
                    categoryId: d.categoryId,
                    address: d.address,
                    description: d.description,
                    latitude: d.latitude,
                    longitude: d.longitude,
                    wave: 1,
                    radiusKm: this.radiusWavesKm[0],
                    expiresAt: this.getWaveExpiry(now),
                },
            });

            await this.createOffersForWave(tx, request, now);
            return {
                id: request.id,
                status: request.status,
                wave: request.wave,
                radiusKm: request.radiusKm,
                expiresAt: request.expiresAt,
            };
        });
    }

    async getOffers(assistantId: number) {
        await this.advanceDueRequests();

        const now = new Date();
        const profile = await this.prisma.assistantProfile.findUnique({
            where: { userId: assistantId },
            select: {
                lastLatitude: true,
                lastLongitude: true,
                lastLocationUpdatedAt: true,
                isVerified: true,
                isAvailable: true,
                user: { select: { userStatus: true } },
            },
        });
        if (!profile) {
            throw new NotFoundException('assistant profile not found');
        }
        const freshAfter = new Date(now.getTime() - this.locationMaxAgeSeconds * 1000);
        if (
            !profile.isVerified ||
            !profile.isAvailable ||
            profile.user.userStatus !== UserStatus.ACTIVE ||
            profile.lastLatitude === null ||
            profile.lastLongitude === null ||
            !profile.lastLocationUpdatedAt ||
            profile.lastLocationUpdatedAt < freshAfter
        ) {
            return { items: [] };
        }

        const offers = await this.prisma.urgentOffer.findMany({
            where: {
                assistantId,
                status: UrgentOfferStatus.OFFERED,
                expiresAt: { gt: now },
                request: {
                    is: {
                        status: UrgentRequestStatus.SEARCHING,
                        expiresAt: { gt: now },
                    },
                },
            },
            select: {
                id: true,
                requestId: true,
                expiresAt: true,
                request: {
                    select: {
                        wave: true,
                        radiusKm: true,
                        latitude: true,
                        longitude: true,
                        address: true,
                        description: true,
                        category: { select: { id: true, name: true } },
                    },
                },
            },
            orderBy: [{ offeredAt: 'asc' }, { id: 'asc' }],
            take: OFFER_POLL_LIMIT,
        });

        return {
            items: offers.map((offer) => ({
                offerId: offer.id,
                requestId: offer.requestId,
                category: offer.request.category,
                address: offer.request.address,
                description: offer.request.description,
                distanceKm:
                    profile.lastLatitude === null ||
                    profile.lastLongitude === null
                        ? null
                        : Number(
                              haversineKm(
                                  profile.lastLatitude,
                                  profile.lastLongitude,
                                  offer.request.latitude,
                                  offer.request.longitude,
                              ).toFixed(2),
                          ),
                wave: offer.request.wave,
                radiusKm: offer.request.radiusKm,
                expiresAt: offer.expiresAt,
            })),
        };
    }

    async getMyStatus(clientId: number) {
        const latest = await this.prisma.urgentRequest.findFirst({
            where: { clientId },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { id: true, status: true },
        });
        if (!latest) {
            return { request: null };
        }

        if (latest.status === UrgentRequestStatus.SEARCHING) {
            await this.advanceDueRequest(latest.id);
        }

        const request = await this.prisma.urgentRequest.findFirst({
            where: { id: latest.id, clientId },
            select: {
                id: true,
                status: true,
                wave: true,
                radiusKm: true,
                expiresAt: true,
                task: { include: TASK_INCLUDE },
                acceptedAssistant: {
                    select: {
                        assistantProfile: {
                            select: {
                                lastLatitude: true,
                                lastLongitude: true,
                                lastLocationUpdatedAt: true,
                            },
                        },
                    },
                },
            },
        });
        if (!request) {
            throw new NotFoundException('urgent request not found');
        }

        const profile = request.acceptedAssistant?.assistantProfile;
        const assistantLocation =
            request.status === UrgentRequestStatus.ACCEPTED &&
            profile?.lastLatitude !== null &&
            profile?.lastLatitude !== undefined &&
            profile.lastLongitude !== null &&
            profile.lastLongitude !== undefined
                ? {
                      latitude: profile.lastLatitude,
                      longitude: profile.lastLongitude,
                      updatedAt: profile.lastLocationUpdatedAt,
                  }
                : null;

        return {
            request: {
                id: request.id,
                status: request.status,
                wave: request.wave,
                radiusKm: request.radiusKm,
                expiresAt: request.expiresAt,
                task: request.task ? taskWithFullNames(request.task) : null,
                assistantLocation,
            },
        };
    }

    async accept(assistantId: number, requestId: number) {
        await this.advanceDueRequest(requestId);

        const claim = await this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(${assistantId})`;
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(${REQUEST_LOCK_NAMESPACE}, ${requestId}::int)`;

            const now = new Date();
            const request = await tx.urgentRequest.findUnique({
                where: { id: requestId },
            });
            if (!request) {
                return { claimed: false as const, reason: 'not_found' as const };
            }
            if (
                request.status !== UrgentRequestStatus.SEARCHING ||
                request.expiresAt <= now
            ) {
                return { claimed: false as const, reason: 'taken' as const };
            }

            const offer = await tx.urgentOffer.findFirst({
                where: {
                    requestId,
                    assistantId,
                    status: UrgentOfferStatus.OFFERED,
                    expiresAt: { gt: now },
                },
                select: { id: true },
            });
            if (!offer) {
                return { claimed: false as const, reason: 'not_found' as const };
            }

            const profile = await tx.assistantProfile.findFirst({
                where: {
                    userId: assistantId,
                    isVerified: true,
                    isAvailable: true,
                    lastLatitude: { not: null },
                    lastLongitude: { not: null },
                    lastLocationUpdatedAt: {
                        gte: new Date(now.getTime() - this.locationMaxAgeSeconds * 1000),
                    },
                    user: {
                        is: { role: Role.ASSISTANT, userStatus: UserStatus.ACTIVE },
                    },
                    services: { some: { categoryId: request.categoryId } },
                },
                select: {
                    id: true,
                    lastLatitude: true,
                    lastLongitude: true,
                },
            });
            if (!profile) {
                return { claimed: false as const, reason: 'ineligible' as const };
            }
            if (
                profile.lastLatitude === null ||
                profile.lastLongitude === null ||
                haversineKm(
                    request.latitude,
                    request.longitude,
                    profile.lastLatitude,
                    profile.lastLongitude,
                ) > request.radiusKm
            ) {
                return { claimed: false as const, reason: 'ineligible' as const };
            }

            const scheduledAt = now;
            const endsAt = new Date(now.getTime() + DEFAULT_TASK_HOURS * 60 * 60 * 1000);
            await assertAssistantHasNoConflict(tx, assistantId, scheduledAt, endsAt);

            const changed = await tx.urgentRequest.updateMany({
                where: {
                    id: requestId,
                    status: UrgentRequestStatus.SEARCHING,
                    wave: request.wave,
                    expiresAt: { gt: now },
                },
                data: {
                    status: UrgentRequestStatus.ACCEPTED,
                    acceptedAssistantId: assistantId,
                    acceptedAt: now,
                },
            });
            if (changed.count === 0) {
                return { claimed: false as const, reason: 'taken' as const };
            }

            const category = await tx.category.findFirst({
                where: { id: request.categoryId, isActive: true },
                select: { id: true, hourlyRate: true },
            });
            if (!category) {
                throw new ConflictException('urgent request is no longer available');
            }
            const pricing = await calculateTaskPricing(
                tx,
                category.hourlyRate,
                DEFAULT_TASK_HOURS,
            );
            const task = await tx.task.create({
                data: {
                    clientId: request.clientId,
                    assistantId,
                    categoryId: request.categoryId,
                    description: request.description,
                    address: request.address,
                    scheduledAt,
                    hours: DEFAULT_TASK_HOURS,
                    endsAt,
                    ...pricing,
                    status: TaskStatus.ON_THE_WAY,
                    statusLogs: {
                        create: {
                            fromStatus: null,
                            toStatus: TaskStatus.ON_THE_WAY,
                            changedById: assistantId,
                        },
                    },
                    chatRoom: { create: {} },
                },
                include: TASK_INCLUDE,
            });

            await tx.urgentRequest.update({
                where: { id: requestId },
                data: { taskId: task.id },
            });
            await tx.urgentOffer.update({
                where: { id: offer.id },
                data: { status: UrgentOfferStatus.ACCEPTED, acceptedAt: now },
            });
            const otherOffers = await tx.urgentOffer.findMany({
                where: {
                    requestId,
                    status: UrgentOfferStatus.OFFERED,
                    id: { not: offer.id },
                },
                select: { assistantId: true },
            });
            await tx.urgentOffer.updateMany({
                where: {
                    requestId,
                    status: UrgentOfferStatus.OFFERED,
                    id: { not: offer.id },
                },
                data: { status: UrgentOfferStatus.CLOSED },
            });
            await this.notificationsService.create(tx, {
                userId: request.clientId,
                type: NotificationType.TASK_STATUS,
                title: 'Assistant is on the way',
                body: `An assistant accepted your urgent request (task #${task.id})`,
                taskId: task.id,
                preference: 'taskStatus',
            });

            return {
                claimed: true as const,
                task: taskWithFullNames(task),
                otherAssistantIds: otherOffers.map(({ assistantId: otherId }) => otherId),
            };
        });

        if (!claim.claimed) {
            await this.advanceDueRequest(requestId);
            if (claim.reason === 'not_found') {
                throw new NotFoundException('urgent request not found');
            }
            if (claim.reason === 'ineligible') {
                throw new ConflictException('assistant is no longer eligible for this offer');
            }
            throw new ConflictException('urgent request is no longer available');
        }

        if (claim.otherAssistantIds.length > 0) {
            await this.prisma.$transaction(async (tx) => {
                for (const otherAssistantId of claim.otherAssistantIds) {
                    await this.notificationsService.create(tx, {
                        userId: otherAssistantId,
                        type: NotificationType.TASK_STATUS,
                        title: 'Urgent request already taken',
                        body: `Urgent request #${requestId} was accepted by another assistant`,
                        preference: 'taskOffers',
                    });
                }
            });
        }

        return {
            requestId,
            status: UrgentRequestStatus.ACCEPTED,
            task: claim.task,
        };
    }

    async findAllForAdmin(q: QueryAdminUrgentRequestsDto) {
        await this.advanceDueRequests();

        const where: Prisma.UrgentRequestWhereInput = {
            ...(q.status && { status: q.status }),
            ...(q.search && {
                OR: [
                    { address: { contains: q.search, mode: 'insensitive' } },
                    { description: { contains: q.search, mode: 'insensitive' } },
                    { category: { is: { name: { contains: q.search, mode: 'insensitive' } } } },
                    {
                        client: {
                            is: {
                                OR: [
                                    { firstName: { contains: q.search, mode: 'insensitive' } },
                                    { lastName: { contains: q.search, mode: 'insensitive' } },
                                ],
                            },
                        },
                    },
                ],
            }),
        };
        const [items, total] = await this.prisma.$transaction([
            this.prisma.urgentRequest.findMany({
                where,
                select: {
                    id: true,
                    status: true,
                    wave: true,
                    radiusKm: true,
                    expiresAt: true,
                    createdAt: true,
                    acceptedAt: true,
                    taskId: true,
                    address: true,
                    description: true,
                    client: { select: { id: true, firstName: true, lastName: true } },
                    category: { select: { id: true, name: true } },
                    acceptedAssistant: {
                        select: { id: true, firstName: true, lastName: true },
                    },
                },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                skip: (q.page - 1) * q.limit,
                take: q.limit,
            }),
            this.prisma.urgentRequest.count({ where }),
        ]);

        return {
            items: items.map((item) => ({
                ...item,
                client: {
                    id: item.client.id,
                    fullName: formatUserName(item.client.firstName, item.client.lastName),
                },
                acceptedAssistant: item.acceptedAssistant
                    ? {
                          id: item.acceptedAssistant.id,
                          fullName: formatUserName(
                              item.acceptedAssistant.firstName,
                              item.acceptedAssistant.lastName,
                          ),
                      }
                    : null,
            })),
            meta: {
                total,
                page: q.page,
                limit: q.limit,
                totalPages: Math.ceil(total / q.limit),
            },
        };
    }

    async cancelForAdmin(adminId: number, requestId: number, d: CancelAdminTaskDto) {
        await this.advanceDueRequest(requestId);
        return this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(${REQUEST_LOCK_NAMESPACE}, ${requestId}::int)`;

            const request = await tx.urgentRequest.findUnique({
                where: { id: requestId },
                select: { id: true, clientId: true, status: true },
            });
            if (!request) {
                throw new NotFoundException('urgent request not found');
            }
            const changed = await tx.urgentRequest.updateMany({
                where: { id: requestId, status: UrgentRequestStatus.SEARCHING },
                data: { status: UrgentRequestStatus.CANCELLED },
            });
            if (changed.count === 0) {
                throw new ConflictException('urgent request is no longer open');
            }

            await tx.urgentOffer.updateMany({
                where: {
                    requestId,
                    status: UrgentOfferStatus.OFFERED,
                },
                data: { status: UrgentOfferStatus.CLOSED },
            });
            await tx.auditLog.create({
                data: {
                    actorId: adminId,
                    action: 'URGENT_REQUEST_CANCELLED',
                    entityType: 'UrgentRequest',
                    entityId: requestId,
                    metadata: { reason: d.reason },
                },
            });
            await this.notificationsService.create(tx, {
                userId: request.clientId,
                type: NotificationType.TASK_STATUS,
                title: 'Urgent request cancelled',
                body: `An administrator cancelled your urgent request: ${d.reason}`,
                preference: 'taskStatus',
            });

            return { message: 'urgent request cancelled' };
        });
    }

    private getWaveExpiry(from: Date) {
        return new Date(from.getTime() + this.waveTimeoutSeconds * 1000);
    }

    private async advanceDueRequests() {
        const now = new Date();
        const due = await this.prisma.urgentRequest.findMany({
            where: {
                status: UrgentRequestStatus.SEARCHING,
                expiresAt: { lte: now },
            },
            select: { id: true },
            orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
            take: DUE_REQUEST_BATCH_SIZE,
        });
        for (const request of due) {
            await this.advanceDueRequest(request.id, now);
        }
    }

    private async advanceDueRequest(requestId: number, now = new Date()) {
        return this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(${REQUEST_LOCK_NAMESPACE}, ${requestId}::int)`;

            const request = await tx.urgentRequest.findUnique({
                where: { id: requestId },
            });
            if (
                !request ||
                request.status !== UrgentRequestStatus.SEARCHING ||
                request.expiresAt > now
            ) {
                return;
            }

            await tx.urgentOffer.updateMany({
                where: {
                    requestId,
                    status: UrgentOfferStatus.OFFERED,
                    expiresAt: { lte: now },
                },
                data: { status: UrgentOfferStatus.EXPIRED },
            });

            const nextWave = request.wave + 1;
            const nextRadius = this.radiusWavesKm[nextWave - 1];
            if (nextRadius === undefined) {
                const changed = await tx.urgentRequest.updateMany({
                    where: {
                        id: requestId,
                        status: UrgentRequestStatus.SEARCHING,
                        wave: request.wave,
                        expiresAt: { lte: now },
                    },
                    data: { status: UrgentRequestStatus.EXPIRED },
                });
                if (changed.count > 0) {
                    await this.notificationsService.create(tx, {
                        userId: request.clientId,
                        type: NotificationType.TASK_STATUS,
                        title: 'No assistant found',
                        body: 'Your urgent request expired without an assistant accepting it',
                        preference: 'taskStatus',
                    });
                }
                return;
            }

            const changed = await tx.urgentRequest.updateMany({
                where: {
                    id: requestId,
                    status: UrgentRequestStatus.SEARCHING,
                    wave: request.wave,
                    expiresAt: { lte: now },
                },
                data: {
                    wave: nextWave,
                    radiusKm: nextRadius,
                    expiresAt: this.getWaveExpiry(now),
                },
            });
            if (changed.count === 0) {
                return;
            }

            await this.createOffersForWave(
                tx,
                {
                    ...request,
                    wave: nextWave,
                    radiusKm: nextRadius,
                    expiresAt: this.getWaveExpiry(now),
                },
                now,
            );
        });
    }

    private async createOffersForWave(
        tx: Prisma.TransactionClient,
        request: {
            id: number;
            categoryId: number;
            latitude: number;
            longitude: number;
            wave: number;
            radiusKm: number;
            expiresAt: Date;
        },
        now: Date,
    ) {
        const bounds = getGeoBounds(request.latitude, request.longitude, request.radiusKm);
        const previousOffers = await tx.urgentOffer.findMany({
            where: { requestId: request.id },
            select: { assistantId: true },
        });
        const previousAssistantIds = previousOffers.map((offer) => offer.assistantId);
        const candidates = await tx.assistantProfile.findMany({
            where: {
                isVerified: true,
                isAvailable: true,
                lastLatitude: { gte: bounds.minLatitude, lte: bounds.maxLatitude },
                lastLocationUpdatedAt: {
                    gte: new Date(now.getTime() - this.locationMaxAgeSeconds * 1000),
                },
                user: { is: { role: Role.ASSISTANT, userStatus: UserStatus.ACTIVE } },
                services: { some: { categoryId: request.categoryId } },
                ...(previousAssistantIds.length > 0 && {
                    userId: { notIn: previousAssistantIds },
                }),
                ...(bounds.longitudeConditions && { OR: bounds.longitudeConditions }),
            },
            select: {
                userId: true,
                lastLatitude: true,
                lastLongitude: true,
            },
        });
        if (candidates.length === 0) {
            return;
        }

        const nearby = candidates.filter(
            (candidate) =>
                candidate.lastLatitude !== null &&
                candidate.lastLongitude !== null &&
                haversineKm(
                    request.latitude,
                    request.longitude,
                    candidate.lastLatitude,
                    candidate.lastLongitude,
                ) <= request.radiusKm,
        );
        if (nearby.length === 0) {
            return;
        }

        const endsAt = new Date(now.getTime() + DEFAULT_TASK_HOURS * 60 * 60 * 1000);
        const conflicts = await tx.task.findMany({
            where: {
                assistantId: { in: nearby.map((assistant) => assistant.userId) },
                status: { in: BUSY_STATUSES },
                scheduledAt: { lt: endsAt },
                endsAt: { gt: now },
            },
            select: { assistantId: true },
        });
        const busyAssistantIds = new Set(conflicts.map((task) => task.assistantId));
        const eligible = nearby.filter((assistant) => !busyAssistantIds.has(assistant.userId));
        if (eligible.length === 0) {
            return;
        }

        await tx.urgentOffer.createMany({
            data: eligible.map((assistant) => ({
                requestId: request.id,
                assistantId: assistant.userId,
                status: UrgentOfferStatus.OFFERED,
                expiresAt: request.expiresAt,
            })),
        });

        for (const assistant of eligible) {
            await this.notificationsService.create(tx, {
                userId: assistant.userId,
                type: NotificationType.TASK_STATUS,
                title: 'Urgent request nearby',
                body: `Urgent request #${request.id} is open for ${request.radiusKm} km`,
                preference: 'taskOffers',
            });
        }
    }
}

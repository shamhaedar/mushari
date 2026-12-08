import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ExperienceLevel, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueryAssistantsDto } from './dto/query-assistants.dto.js';
import { UserStatus } from '../common/enum/userstatus.js';
import { UpdateAssistantDto } from './dto/update-assistant.dto.js';
import { AvailabilityDto } from './dto/availability.dto.js';
import { SetAssistantServicesDto } from './dto/set-assistant-services.dto.js';
import { SetAvailabilitySlotsDto } from './dto/set-availability-slots.dto.js';
import { UpdateLocationDto } from './dto/update-location.dto.js';
import { formatUserName } from '../common/utils/user-name.js';
import { join } from 'node:path';
import { removeStoredImage, storeImage } from '../common/utils/store-image.js';

const AVATARS_DIR = join(process.cwd(), 'uploads', 'avatars');
const PROFILE_SELECT = {
    userId: true,
    bio: true,
    city: true,
    experienceLevel: true,
    extraServices: true,
    imageUrl: true,
    workArea: true,
    ratingAvg: true,
    ratingCount: true,
    tasksDone: true,
    isAvailable: true,
    user: { select: { firstName: true, lastName: true, createdAt: true } },
    services: {
        select: { category: { select: { id: true, name: true, hourlyRate: true } } },
        orderBy: { categoryId: 'asc' },
    },
    availability: {
        select: { dayOfWeek: true, startMinute: true, endMinute: true },
        orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }],
    },
} satisfies Prisma.AssistantProfileSelect;

interface ProfileRow {
    userId: number;
    bio: string;
    city: string | null;
    experienceLevel: ExperienceLevel | null;
    extraServices: string[];
    imageUrl: string | null;
    workArea: string | null;
    ratingAvg: number;
    ratingCount: number;
    tasksDone: number;
    isAvailable: boolean;
    user: { firstName: string; lastName: string; createdAt: Date };
    services: { category: { id: number; name: string; hourlyRate: number } }[];
    availability: { dayOfWeek: number; startMinute: number; endMinute: number }[];
}

const toView = (p: ProfileRow) => ({
    id: p.userId,
    fullName: formatUserName(p.user.firstName, p.user.lastName),
    bio: p.bio,
    city: p.city,
    experienceLevel: p.experienceLevel,
    extraServices: p.extraServices,
    imageUrl: p.imageUrl,
    workArea: p.workArea,
    ratingAvg: p.ratingAvg,
    ratingCount: p.ratingCount,
    tasksDone: p.tasksDone,
    isAvailable: p.isAvailable,
    services: p.services.map(({ category }) => category),
    availability: p.availability,
    memberSince: p.user.createdAt,
});

@Injectable()
export class AssistantsService {
    constructor(private readonly prisma: PrismaService) {}

    async findAll(q: QueryAssistantsDto) {
        const where: Prisma.AssistantProfileWhereInput = {
            isVerified: true,
            user: {
                 userStatus: UserStatus.ACTIVE,
                ...(q.search && {
                    OR: [
                        { firstName: { contains: q.search, mode: 'insensitive' } },
                        { lastName: { contains: q.search, mode: 'insensitive' } },
                    ],
                }),
            },
            ...(q.minRating !== undefined && { ratingAvg: { gte: q.minRating } }),
            ...(q.availableOnly && { isAvailable: true }),
        };

        const orderBy: Prisma.AssistantProfileOrderByWithRelationInput[] =
            q.sort === 'tasks'
                ? [{ tasksDone: 'desc' }, { id: 'asc' }]
                : q.sort === 'newest'
                  ? [{ id: 'desc' }]
                  : [{ ratingAvg: 'desc' }, { ratingCount: 'desc' }, { id: 'asc' }];

        const [items, total] = await this.prisma.$transaction([
            this.prisma.assistantProfile.findMany({
                where,
                orderBy,
                skip: (q.page - 1) * q.limit,
                take: q.limit,
                select: PROFILE_SELECT,
            }),
            this.prisma.assistantProfile.count({ where }),
        ]);

        return {
            items: items.map(toView),
            meta: {
                total,
                page: q.page,
                limit: q.limit,
                totalPages: Math.ceil(total / q.limit),
            },
        };
    }

    async findOne(id: number) {
        const profile = await this.prisma.assistantProfile.findFirst({
            where: { userId: id, isVerified: true, user: { userStatus: UserStatus.ACTIVE } },
            select: PROFILE_SELECT,
        });

        if (!profile) {
            throw new NotFoundException('assistant not found');
        }

        return toView(profile);
    }

    async updateMe(userId: number, d: UpdateAssistantDto) {
        const profile = await this.prisma.assistantProfile.update({
            where: { userId },
            data: {
                ...(d.bio !== undefined && { bio: d.bio }),
                ...(d.dateOfBirth !== undefined && { dateOfBirth: d.dateOfBirth }),
                ...(d.city !== undefined && { city: d.city }),
                ...(d.experienceLevel !== undefined && { experienceLevel: d.experienceLevel }),
                ...(d.extraServices !== undefined && { extraServices: d.extraServices }),
                ...(d.imageUrl !== undefined && { imageUrl: d.imageUrl }),
                ...(d.workArea !== undefined && { workArea: d.workArea }),
            },
            select: PROFILE_SELECT,
        });

        return toView(profile);
    }

    async uploadAvatar(userId: number, file: { buffer: Buffer } | undefined) {
        const fileName = await storeImage(file, AVATARS_DIR);
        try {
            const profile = await this.prisma.assistantProfile.update({
                where: { userId },
                data: { imageUrl: `/uploads/avatars/${fileName}` },
                select: PROFILE_SELECT,
            });
            return toView(profile);
        } catch (error) {
            const failure =
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === 'P2025'
                    ? new NotFoundException('assistant profile not found')
                    : error;
            try {
                await removeStoredImage(AVATARS_DIR, fileName);
            } catch (cleanupError) {
                throw new AggregateError(
                    [failure, cleanupError],
                    'Avatar update failed and the uploaded image could not be removed',
                );
            }
            throw failure;
        }
    }

    async setAvailability(userId: number, d: AvailabilityDto) {
        const profile = await this.prisma.assistantProfile.update({
            where: { userId },
            data: { isAvailable: d.isAvailable },
            select: PROFILE_SELECT,
        });

        return toView(profile);
    }

    async updateLocation(userId: number, d: UpdateLocationDto) {
        const updatedAt = new Date();
        await this.prisma.assistantProfile.update({
            where: { userId },
            data: {
                lastLatitude: d.latitude,
                lastLongitude: d.longitude,
                lastLocationUpdatedAt: updatedAt,
            },
            select: { userId: true },
        });

        return { updatedAt };
    }

    async getServices(userId: number) {
        const profile = await this.prisma.assistantProfile.findUnique({
            where: { userId },
            select: { id: true },
        });
        if (!profile) {
            throw new NotFoundException('assistant profile not found');
        }

        return this.prisma.assistantService.findMany({
            where: { assistantId: profile.id },
            select: {
                category: { select: { id: true, name: true, hourlyRate: true } },
            },
            orderBy: { categoryId: 'asc' },
        }).then((services) => services.map(({ category }) => category));
    }

    async setServices(userId: number, d: SetAssistantServicesDto) {
        const profile = await this.prisma.assistantProfile.findUnique({
            where: { userId },
            select: { id: true },
        });
        if (!profile) {
            throw new NotFoundException('assistant profile not found');
        }

        const categoryIds = d.categoryIds ?? [];
        if (categoryIds.length > 0) {
            const activeCount = await this.prisma.category.count({
                where: { id: { in: categoryIds }, isActive: true },
            });
            if (activeCount !== categoryIds.length) {
                throw new BadRequestException('all selected categories must be active');
            }
        }

        return this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(6, ${profile.id}::int)`;
            await tx.assistantService.deleteMany({ where: { assistantId: profile.id } });
            if (categoryIds.length > 0) {
                await tx.assistantService.createMany({
                    data: categoryIds.map((categoryId) => ({
                        assistantId: profile.id,
                        categoryId,
                    })),
                });
            }
            return tx.assistantService.findMany({
                where: { assistantId: profile.id },
                select: {
                    category: { select: { id: true, name: true, hourlyRate: true } },
                },
                orderBy: { categoryId: 'asc' },
            }).then((services) => services.map(({ category }) => category));
        });
    }

    async getAvailabilitySlots(userId: number) {
        const profile = await this.prisma.assistantProfile.findUnique({
            where: { userId },
            select: { id: true },
        });
        if (!profile) {
            throw new NotFoundException('assistant profile not found');
        }

        return this.prisma.availabilitySlot.findMany({
            where: { assistantId: profile.id },
            select: { id: true, dayOfWeek: true, startMinute: true, endMinute: true },
            orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }],
        });
    }

    async setAvailabilitySlots(userId: number, d: SetAvailabilitySlotsDto) {
        const profile = await this.prisma.assistantProfile.findUnique({
            where: { userId },
            select: { id: true },
        });
        if (!profile) {
            throw new NotFoundException('assistant profile not found');
        }

        const slots = [...(d.slots ?? [])].sort(
            (a, b) => a.dayOfWeek - b.dayOfWeek || a.startMinute - b.startMinute,
        );
        for (let i = 0; i < slots.length; i++) {
            const slot = slots[i];
            if (slot.startMinute >= slot.endMinute) {
                throw new BadRequestException('availability slot start must be before its end');
            }
            const previous = slots[i - 1];
            if (
                previous &&
                previous.dayOfWeek === slot.dayOfWeek &&
                previous.endMinute > slot.startMinute
            ) {
                throw new BadRequestException('availability slots cannot overlap');
            }
        }

        return this.prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(6, ${profile.id}::int)`;
            await tx.availabilitySlot.deleteMany({ where: { assistantId: profile.id } });
            if (slots.length > 0) {
                await tx.availabilitySlot.createMany({
                    data: slots.map((slot) => ({
                        assistantId: profile.id,
                        dayOfWeek: slot.dayOfWeek,
                        startMinute: slot.startMinute,
                        endMinute: slot.endMinute,
                    })),
                });
            }
            return tx.availabilitySlot.findMany({
                where: { assistantId: profile.id },
                select: { id: true, dayOfWeek: true, startMinute: true, endMinute: true },
                orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }],
            });
        });
    }

    async verify(adminId: number, id: number) {
        const profile = await this.prisma.assistantProfile.findUnique({
            where: { userId: id },
        });

        if (!profile) {
            throw new NotFoundException('assistant not found');
        }

        await this.prisma.$transaction([
            this.prisma.assistantProfile.update({
                where: { userId: id },
                data: { isVerified: true },
            }),
            this.prisma.auditLog.create({
                data: {
                    actorId: adminId,
                    action: 'ASSISTANT_VERIFIED',
                    entityType: 'AssistantProfile',
                    entityId: profile.id,
                    metadata: { assistantUserId: id },
                },
            }),
        ]);

        return { message: 'assistant verified' };
    }
}
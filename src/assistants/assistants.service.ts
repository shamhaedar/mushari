import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueryAssistantsDto } from './dto/query-assistants.dto.js';
import { UserStatus } from '../common/enum/userstatus.js';
import { UpdateAssistantDto } from './dto/update-assistant.dto.js';
import { AvailabilityDto } from './dto/availability.dto.js';

const PROFILE_SELECT = {
    userId: true,
    bio: true,
    imageUrl: true,
    ratingAvg: true,
    ratingCount: true,
    tasksDone: true,
    isAvailable: true,
    user: { select: { fullName: true, createdAt: true } },
} satisfies Prisma.AssistantProfileSelect;

interface ProfileRow {
    userId: number;
    bio: string;
    imageUrl: string | null;
    ratingAvg: number;
    ratingCount: number;
    tasksDone: number;
    isAvailable: boolean;
    user: { fullName: string | null; createdAt: Date };
}

const toView = (p: ProfileRow) => ({
    id: p.userId,
    fullName: p.user.fullName,
    bio: p.bio,
    imageUrl: p.imageUrl,
    ratingAvg: p.ratingAvg,
    ratingCount: p.ratingCount,
    tasksDone: p.tasksDone,
    isAvailable: p.isAvailable,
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
                    fullName: { contains: q.search, mode: 'insensitive' },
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
            where: { userId: id, isVerified: true, user: { status: UserStatus.ACTIVE } },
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
            },
            select: PROFILE_SELECT,
        });

        return toView(profile);
    }

    async setAvailability(userId: number, d: AvailabilityDto) {
        const profile = await this.prisma.assistantProfile.update({
            where: { userId },
            data: { isAvailable: d.isAvailable },
            select: PROFILE_SELECT,
        });

        return toView(profile);
    }

    async verify(id: number) {
        const profile = await this.prisma.assistantProfile.findUnique({
            where: { userId: id },
        });

        if (!profile) {
            throw new NotFoundException('assistant not found');
        }

        await this.prisma.assistantProfile.update({
            where: { userId: id },
            data: { isVerified: true },
        });

        return { message: 'assistant verified' };
    }
}
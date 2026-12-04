import {
    BadRequestException,
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { join } from 'node:path';
import { Prisma, Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { CreateUserDto } from '../auth/dto/create-user.dto.js';
import { QueryUsersDto } from './dto/query-users.dto.js';
import { formatUserName, splitUserName } from '../common/utils/user-name.js';
import { removeStoredImage, storeImage } from '../common/utils/store-image.js';

const AVATARS_DIR = join(process.cwd(), 'uploads', 'avatars');

const USER_SELECT = {
    id: true,
    firstName: true,
    lastName: true,
    phone: true,
    avatarUrl: true,
    preferredLanguage: true,
    role: true,
    userStatus: true,
    createdAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class UserService {
    constructor(private readonly prisma: PrismaService) {}

    async createUser(d: CreateUserDto, passwordHash: string) {
        if (
            (d.firstName === undefined) !== (d.lastName === undefined) ||
            (d.fullName !== undefined && d.firstName !== undefined)
        ) {
            throw new BadRequestException(
                'provide either fullName or both firstName and lastName',
            );
        }

        const name =
            d.firstName !== undefined && d.lastName !== undefined
                ? { firstName: d.firstName, lastName: d.lastName }
                : splitUserName(d.fullName ?? '');
        const user = await this.prisma.user.create({
            data: {
                role: d.role,
                ...name,
                phone: d.phone,
                passwordHash,
                wallet: { create: {} },
                ...(d.role === Role.ASSISTANT && { assistantProfile: { create: {} } }),
            },
            select: { id: true, firstName: true, lastName: true, phone: true, role: true },
        });
        const { firstName, lastName, ...userData } = user;
        return { ...userData, fullName: formatUserName(firstName, lastName) };
    }

    async getMe(id: number) {
        const user = await this.prisma.user.findUniqueOrThrow({
            where: { id },
            select: {
                ...USER_SELECT,
                wallet: { select: { balance: true } },
                assistantProfile: {
                    select: {
                        id: true,
                        bio: true,
                        city: true,
                        dateOfBirth: true,
                        experienceLevel: true,
                        extraServices: true,
                        imageUrl: true,
                        workArea: true,
                        ratingAvg: true,
                        ratingCount: true,
                        tasksDone: true,
                        isVerified: true,
                        isAvailable: true,
                        services: {
                            select: {
                                category: {
                                    select: { id: true, name: true, hourlyRate: true },
                                },
                            },
                            orderBy: { categoryId: 'asc' },
                        },
                        availability: {
                            select: {
                                dayOfWeek: true,
                                startMinute: true,
                                endMinute: true,
                            },
                            orderBy: [
                                { dayOfWeek: 'asc' },
                                { startMinute: 'asc' },
                            ],
                        },
                    },
                },
            },
        });

        const { firstName, lastName, ...userData } = user;
        return { ...userData, fullName: formatUserName(firstName, lastName) };
    }

    async updateMe(id: number, d: UpdateUserDto) {
        if (
            (d.firstName === undefined) !== (d.lastName === undefined) ||
            (d.fullName !== undefined && d.firstName !== undefined)
        ) {
            throw new BadRequestException(
                'provide either fullName or both firstName and lastName',
            );
        }

        const name =
            d.firstName !== undefined && d.lastName !== undefined
                ? { firstName: d.firstName, lastName: d.lastName }
                : d.fullName === undefined
                  ? {}
                  : splitUserName(d.fullName);

        if (d.phone !== undefined) {
            const existingUser = await this.prisma.user.findUnique({
                where: { phone: d.phone },
                select: { id: true },
            });

            if (existingUser && existingUser.id !== id) {
                throw new ConflictException('phone already exists');
            }
        }

        const user = await this.prisma.user.update({
            where: { id },
            data: {
                ...name,
                ...(d.phone !== undefined && { phone: d.phone }),
                ...(d.preferredLanguage !== undefined && {
                    preferredLanguage: d.preferredLanguage,
                }),
            },
            select: USER_SELECT,
        });
        const { firstName, lastName, ...userData } = user;
        return { ...userData, fullName: formatUserName(firstName, lastName) };
    }

    async uploadAvatar(userId: number, file: { buffer: Buffer } | undefined) {
        const fileName = await storeImage(file, AVATARS_DIR);
        try {
            return await this.prisma.user.update({
                where: { id: userId },
                data: { avatarUrl: `/uploads/avatars/${fileName}` },
                select: { id: true, avatarUrl: true },
            });
        } catch (error) {
            try {
                await removeStoredImage(AVATARS_DIR, fileName);
            } catch (cleanupError) {
                throw new AggregateError(
                    [error, cleanupError],
                    'Avatar update failed and the uploaded image could not be removed',
                );
            }
            throw error;
        }
    }

    async changePassword(userId: number, sessionId: number, d: ChangePasswordDto) {
        const user = await this.prisma.user.findUniqueOrThrow({
            where: { id: userId },
        });

        const match = await bcrypt.compare(d.oldPassword, user.passwordHash);

        if (!match) {
            throw new BadRequestException('old password is incorrect');
        }

        if (d.oldPassword === d.newPassword) {
            throw new BadRequestException('new password must be different');
        }

        const passwordHash = await bcrypt.hash(d.newPassword, 10);

        await this.prisma.$transaction([
            this.prisma.user.update({
                where: { id: userId },
                data: { passwordHash },
            }),
            this.prisma.session.updateMany({
                where: { userId, id: { not: sessionId }, revokedAt: null },
                data: { revokedAt: new Date() },
            }),
        ]);

        return { message: 'password changed, other sessions logged out' };
    }

    async findAll(q: QueryUsersDto) {
        const where: Prisma.UserWhereInput = {
            ...(q.role && { role: q.role }),
            ...(q.status && { userStatus: q.status }),
            ...(q.search && {
                OR: [
                    { firstName: { contains: q.search, mode: 'insensitive' } },
                    { lastName: { contains: q.search, mode: 'insensitive' } },
                    { phone: { contains: q.search } },
                ],
            }),
        };

        const [items, total] = await this.prisma.$transaction([
            this.prisma.user.findMany({
                where,
                select: USER_SELECT,
                orderBy: { id: 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
            }),
            this.prisma.user.count({ where }),
        ]);

        return {
            items: items.map(({ firstName, lastName, ...item }) => ({
                ...item,
                fullName: formatUserName(firstName, lastName),
            })),
            meta: {
                total,
                page: q.page,
                limit: q.limit,
                totalPages: Math.ceil(total / q.limit),
            },
        };
    }

    async findOne(id: number) {
        const user = await this.prisma.user.findUnique({
            where: { id },
            select: USER_SELECT,
        });

        if (!user) {
            throw new NotFoundException('user not found');
        }

        const { firstName, lastName, ...userData } = user;
        return { ...userData, fullName: formatUserName(firstName, lastName) };
    }
}
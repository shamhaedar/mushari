import {
    BadRequestException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { Prisma, Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { CreateUserDto } from '../auth/dto/create-user.dto.js';
import { QueryUsersDto } from './dto/query-users.dto.js';


const USER_SELECT = {
    id: true,
    fullName: true,
    phone: true,
    role: true,
    userStatus: true,
    createdAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class UserService {
    constructor(private readonly prisma: PrismaService) {}

    async createUser(d: CreateUserDto, passwordHash: string) {
        return this.prisma.user.create({
            data: {
                role: d.role,
                fullName: d.fullName?.trim() || null,
                phone: d.phone,
                passwordHash,
                wallet: { create: {} },
                ...(d.role === Role.ASSISTANT && { assistantProfile: { create: {} } }),
            },
            select: { id: true, fullName: true, phone: true, role: true },
        });
    }

    async getMe(id: number) {
        return this.prisma.user.findUniqueOrThrow({
            where: { id },
            select: {
                ...USER_SELECT,
                wallet: { select: { balance: true } },
                assistantProfile: {
                    select: {
                        id: true,
                        bio: true,
                        city: true,
                        experienceYears: true,
                        imageUrl: true,
                        ratingAvg: true,
                        ratingCount: true,
                        tasksDone: true,
                        isVerified: true,
                        isAvailable: true,
                    },
                },
            },
        });
    }

    async updateMe(id: number, d: UpdateUserDto) {
        return this.prisma.user.update({
            where: { id },
            data: { fullName: d.fullName },
            select: USER_SELECT,
        });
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
            ...(q.status && { status: q.status }),
            ...(q.search && {
                OR: [
                    { fullName: { contains: q.search, mode: 'insensitive' } },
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
            items,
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

        return user;
    }
}
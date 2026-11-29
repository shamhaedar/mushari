import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateUserDto } from '../auth/Dtos/create-user.dto.js';
import { Role } from '../generated/prisma/enums.js';


@Injectable()
export class UserService {
    constructor(private readonly prisma: PrismaService) {}

    async createUser(d: CreateUserDto, passwordHash: string) {
        return this.prisma.user.create({
            data: {
                role: d.role,
                fullName: d.fullName,
                phone: d.phone,
                passwordHash,
                wallet: { create: {} },
                ...(d.role === Role.ASSISTANT && { assistantProfile: { create: {} } }),
            },
            select: { id: true, fullName: true, phone: true, role: true },
        });
    }
}
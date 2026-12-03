import { BadRequestException, ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { UserService } from './user.service.js';

describe('UserService profile updates', () => {
    let service: UserService;
    let prisma: {
        user: {
            findUnique: ReturnType<typeof vi.fn>;
            update: ReturnType<typeof vi.fn>;
        };
    };

    beforeEach(() => {
        prisma = {
            user: {
                findUnique: vi.fn(),
                update: vi.fn(),
            },
        };
        service = new UserService(prisma as unknown as PrismaService);
    });

    it('updates split names, phone, and preferred language', async () => {
        prisma.user.findUnique.mockResolvedValue(null);
        prisma.user.update.mockResolvedValue({
            id: 1,
            firstName: 'Sara',
            lastName: 'Ahmed',
            phone: '+963991234567',
            preferredLanguage: 'ar',
            role: 'CLIENT',
            userStatus: 'ACTIVE',
            createdAt: new Date(),
        });

        const result = await service.updateMe(1, {
            firstName: 'Sara',
            lastName: 'Ahmed',
            phone: '+963991234567',
            preferredLanguage: 'ar',
        });

        expect(prisma.user.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 1 },
                data: {
                    firstName: 'Sara',
                    lastName: 'Ahmed',
                    phone: '+963991234567',
                    preferredLanguage: 'ar',
                },
            }),
        );
        expect(result.fullName).toBe('Sara Ahmed');
        expect(result.preferredLanguage).toBe('ar');
    });

    it('rejects a partial split name without writing the profile', async () => {
        await expect(service.updateMe(1, { firstName: 'Sara' })).rejects.toThrow(
            BadRequestException,
        );
        expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('rejects a phone number already owned by another user', async () => {
        prisma.user.findUnique.mockResolvedValue({ id: 2 });

        await expect(
            service.updateMe(1, { phone: '+963991234567' }),
        ).rejects.toThrow(ConflictException);
        expect(prisma.user.update).not.toHaveBeenCalled();
    });
});

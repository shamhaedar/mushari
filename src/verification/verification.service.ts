import {BadRequestException,ConflictException,Injectable,NotFoundException,} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { mkdir, readFile, unlink, writeFile } from 'fs/promises';
import { basename, extname, join } from 'path';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationType, Prisma, Role, VerificationStatus } from '../generated/prisma/browser.js';
import { RejectVerificationDto } from './dto/reject-verification.dto.js';
import { AuthUser } from '../common/types/auth-user.type.js';
import { QueryVerificationsDto } from './dto/query-verifications.dto.js';
import { formatUserName } from '../common/utils/user-name.js';


const IDENTITY_DIR = join(process.cwd(), 'uploads', 'identity');

export type VerificationFileKind = 'front' | 'back' | 'selfie';

export type UploadedVerificationFiles = {
    front?: { buffer: Buffer };
    back?: { buffer: Buffer };
    selfie?: { buffer: Buffer };
};

const MIME: Record<string, string> = {
    jpg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
};

const IMAGE_TYPES = [
    {
        ext: 'jpg',
        check: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    },
    {
        ext: 'png',
        check: (b: Buffer) =>
            b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    },
    {
        ext: 'webp',
        check: (b: Buffer) =>
            b.subarray(0, 4).toString('ascii') === 'RIFF' &&
            b.subarray(8, 12).toString('ascii') === 'WEBP',
    },
];

const VERIFICATION_SELECT = {
    id: true,
    status: true,
    fileUrl: true,
    backFileUrl: true,
    selfieFileUrl: true,
    rejectReason: true,
    createdAt: true,
    reviewedAt: true,
} satisfies Prisma.IdentityVerificationSelect;

@Injectable()
export class VerificationService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly notificationsService: NotificationsService,
    ) {}

    private validateAndDetectExt(buffer: Buffer | undefined, label: string): string {
        if (!buffer?.length) {
            throw new BadRequestException(`${label} image is required`);
        }

        const ext = IMAGE_TYPES.find((t) => t.check(buffer))?.ext;
        if (!ext) {
            throw new BadRequestException(`only jpg, png and webp images are allowed for ${label}`);
        }

        return ext;
    }

    async submit(userId: number, files: UploadedVerificationFiles) {
       
        const frontExt = this.validateAndDetectExt(files?.front?.buffer, 'front identity');
        const backExt = this.validateAndDetectExt(files?.back?.buffer, 'back identity');
        const selfieExt = this.validateAndDetectExt(files?.selfie?.buffer, 'selfie');

       
        const profile = await this.prisma.assistantProfile.findUnique({
            where: { userId },
            select: { id: true, isVerified: true },
        });

        if (!profile) {
            throw new NotFoundException('assistant not found');
        }

        if (profile.isVerified) {
            throw new ConflictException('assistant is already verified');
        }

       
        await mkdir(IDENTITY_DIR, { recursive: true });

        const frontName = `${randomUUID()}.${frontExt}`;
        const backName = `${randomUUID()}.${backExt}`;
        const selfieName = `${randomUUID()}.${selfieExt}`;
        const writtenPaths = [
            join(IDENTITY_DIR, frontName),
            join(IDENTITY_DIR, backName),
            join(IDENTITY_DIR, selfieName),
        ];

        await Promise.all([
            writeFile(writtenPaths[0], files.front!.buffer),
            writeFile(writtenPaths[1], files.back!.buffer),
            writeFile(writtenPaths[2], files.selfie!.buffer),
        ]);

        
        try {
            return await this.prisma.$transaction(async (tx) => {
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(3, ${profile.id}::int)`;

                const pending = await tx.identityVerification.findFirst({
                    where: { assistantId: profile.id, status: VerificationStatus.PENDING },
                    select: { id: true },
                });

                if (pending) {
                    throw new ConflictException('a verification request is already pending');
                }

                return tx.identityVerification.create({
                    data: {
                        assistantId: profile.id,
                        fileUrl: frontName,
                        backFileUrl: backName,
                        selfieFileUrl: selfieName,
                    },
                    select: VERIFICATION_SELECT,
                });
            });
        } catch (e) {
            await Promise.all(writtenPaths.map((p) => unlink(p).catch(() => null)));
            throw e;
        }
    }

    async getMine(userId: number) {
        const profile = await this.prisma.assistantProfile.findUnique({
            where: { userId },
            select: { id: true, isVerified: true },
        });

        if (!profile) {
            throw new NotFoundException('assistant not found');
        }

        const latest = await this.prisma.identityVerification.findFirst({
            where: { assistantId: profile.id },
            orderBy: { id: 'desc' },
            select: VERIFICATION_SELECT,
        });

        return { isVerified: profile.isVerified, latest };
    }

    async findAll(q: QueryVerificationsDto) {
        const where: Prisma.IdentityVerificationWhereInput = {
            ...(q.status && { status: q.status }),
        };

        const [rows, total] = await this.prisma.$transaction([
            this.prisma.identityVerification.findMany({
                where,
                orderBy: { id: q.status === VerificationStatus.PENDING ? 'asc' : 'desc' },
                skip: (q.page - 1) * q.limit,
                take: q.limit,
                select: {
                    ...VERIFICATION_SELECT,
                    assistant: {
                        select: {
                            userId: true,
                            user: { select: { firstName: true, lastName: true, phone: true } },
                        },
                    },
                },
            }),
            this.prisma.identityVerification.count({ where }),
        ]);

        const items = rows.map((r) => ({
            id: r.id,
            status: r.status,
            fileUrl: r.fileUrl,
            backFileUrl: r.backFileUrl,
            selfieFileUrl: r.selfieFileUrl,
            rejectReason: r.rejectReason,
            createdAt: r.createdAt,
            reviewedAt: r.reviewedAt,
            assistantId: r.assistant.userId,
            fullName: formatUserName(r.assistant.user.firstName, r.assistant.user.lastName),
            phone: r.assistant.user.phone,
        }));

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

    async getFile(user: AuthUser, id: number, kind: VerificationFileKind = 'front') {
        const verification = await this.prisma.identityVerification.findUnique({
            where: { id },
            select: {
                fileUrl: true,
                backFileUrl: true,
                selfieFileUrl: true,
                assistant: { select: { userId: true } },
            },
        });

        if (
            !verification ||
            (user.role !== Role.ADMIN && verification.assistant.userId !== user.id)
        ) {
            throw new NotFoundException('file not found');
        }

        const storedFile =
            kind === 'back'
                ? verification.backFileUrl
                : kind === 'selfie'
                  ? verification.selfieFileUrl
                  : verification.fileUrl;

        if (!storedFile) {
            throw new NotFoundException('file not found');
        }

        const name = basename(storedFile);

        let buffer: Buffer;

        try {
            buffer = await readFile(join(IDENTITY_DIR, name));
        } catch {
            throw new NotFoundException('file not found');
        }

        return {
            buffer,
            type: MIME[extname(name).slice(1)] ?? 'application/octet-stream',
        };
    }

    async approve(adminId: number, id: number) {
        return this.prisma.$transaction(async (tx) => {
            const verification = await tx.identityVerification.findUnique({
                where: { id },
                select: { assistantId: true, assistant: { select: { userId: true } } },
            });

            if (!verification) {
                throw new NotFoundException('verification not found');
            }

            const { count } = await tx.identityVerification.updateMany({
                where: { id, status: VerificationStatus.PENDING },
                data: {
                    status: VerificationStatus.APPROVED,
                    rejectReason: null,
                    reviewedById: adminId,
                    reviewedAt: new Date(),
                },
            });

            if (count === 0) {
                throw new ConflictException('request already reviewed');
            }

            await tx.assistantProfile.update({
                where: { id: verification.assistantId },
                data: { isVerified: true },
            });
            await tx.auditLog.create({
                data: {
                    actorId: adminId,
                    action: 'IDENTITY_VERIFICATION_APPROVED',
                    entityType: 'IdentityVerification',
                    entityId: id,
                    metadata: { assistantId: verification.assistant.userId },
                },
            });

            await this.notificationsService.create(tx, {
                userId: verification.assistant.userId,
                type: NotificationType.VERIFICATION,
                title: 'Identity verified',
                body: 'Your identity was verified, you can now receive bookings',
            });

            return { message: 'verification approved' };
        });
    }

    async reject(adminId: number, id: number, d: RejectVerificationDto) {
        return this.prisma.$transaction(async (tx) => {
            const verification = await tx.identityVerification.findUnique({
                where: { id },
                select: { assistant: { select: { userId: true } } },
            });

            if (!verification) {
                throw new NotFoundException('verification not found');
            }

            const { count } = await tx.identityVerification.updateMany({
                where: { id, status: VerificationStatus.PENDING },
                data: {
                    status: VerificationStatus.REJECTED,
                    rejectReason: d.reason,
                    reviewedById: adminId,
                    reviewedAt: new Date(),
                },
            });

            if (count === 0) {
                throw new ConflictException('request already reviewed');
            }

            await tx.auditLog.create({
                data: {
                    actorId: adminId,
                    action: 'IDENTITY_VERIFICATION_REJECTED',
                    entityType: 'IdentityVerification',
                    entityId: id,
                    metadata: {
                        assistantId: verification.assistant.userId,
                        reason: d.reason,
                    },
                },
            });
            await this.notificationsService.create(tx, {
                userId: verification.assistant.userId,
                type: NotificationType.VERIFICATION,
                title: 'Identity request rejected',
                body: `Your identity request was rejected: ${d.reason}`,
            });

            return { message: 'verification rejected' };
        });
    }
}
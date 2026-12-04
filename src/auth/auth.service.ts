import {
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { UserService } from '../user/user.service.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { Role, UserStatus } from '../generated/prisma/enums.js';
import { RefreshDto } from './dto/refresh.dto.js';
import { AuthUser, JwtPayload } from '../common/types/auth-user.type.js';
import { formatUserName } from '../common/utils/user-name.js';


@Injectable()
export class AuthService {
    constructor(
        private readonly configService: ConfigService,
        private readonly prisma: PrismaService,
        private readonly jwtService: JwtService,
        private readonly userService: UserService,
    ) {}

    async register(dto: CreateUserDto) {
        const existingUser = await this.prisma.user.findUnique({
            where: { phone: dto.phone },
        });

        if (existingUser) {
            throw new ConflictException('phone already exists');
        }

        const passwordHash = await bcrypt.hash(dto.password, 10);

        const user = await this.userService.createUser(dto, passwordHash);

        return user;
    }

    
    private async validateUser(dto: LoginDto) {
        const user = await this.prisma.user.findUnique({
            where: { phone: dto.phone },
        });

        if (!user) {
            throw new UnauthorizedException('invalid phone or password');
        }

        const match = await bcrypt.compare(dto.password, user.passwordHash);

        if (!match) {
            throw new UnauthorizedException('invalid phone or password');
        }

        if (user.userStatus === UserStatus.BANNED) {
            throw new ForbiddenException('account is blocked');
        }

        return user;
    }

    
    private async signTokens(sessionId: number, userId: number, role: Role, secret: string) {
        const payload: JwtPayload = { sub: userId, role, sid: sessionId, state: UserStatus.ACTIVE };

        const accessToken = await this.jwtService.signAsync(payload);

        return {
            accessToken,
            refreshToken: `${sessionId}.${secret}`,
            expiresIn: Number(this.configService.get('JWT_ACCESS_TTL_SECONDS') ?? 900),
        };
    }

    
    private hash(value: string) {
        return createHash('sha256').update(value).digest('hex');
    }

    private refreshExpiry() {
        const days = Number(this.configService.get('REFRESH_TTL_DAYS') ?? 7);
        return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    }


    private async saveRefreshHash(
        userId: number, 
        secret: string, 
        userAgent?: string,
        ip?: string,
    ) {
        return this.prisma.session.create({
            data: {
                userId,
                refreshTokenHash: this.hash(secret),
                userAgent: userAgent?.slice(0, 255),
                ipAddress: ip?.replace('::ffff:', ''),
                expiresAt: this.refreshExpiry(),
            },
        });
    }

    async login(dto: LoginDto, 
        userAgent?: string,
        ip?: string
    ) {
        const user = await this.validateUser(dto);

        const secret = randomBytes(48).toString('hex');
        const session = await this.saveRefreshHash(user.id, secret, userAgent, ip);

        const tokens = await this.signTokens(session.id, user.id, user.role, secret);

        return {
            user: {
                id: user.id,
                fullName: formatUserName(user.firstName, user.lastName),
                phone: user.phone,
                role: user.role,
            },
            ...tokens,
        };
    }

    async refresh(dto: RefreshDto) {
        
        const [idPart, secret] = dto.refreshToken.split('.');
        const sessionId = Number(idPart);

        if (!Number.isInteger(sessionId) || !secret) {
            throw new UnauthorizedException('invalid refresh token');
        }

        
        const session = await this.prisma.session.findUnique({
            where: { id: sessionId },
            include: { user: true },
        });

        if (!session || session.revokedAt || session.expiresAt < new Date()) {
            throw new UnauthorizedException('invalid refresh token');
        }

        //3 old token used again => revoke every session of this user
        if (session.refreshTokenHash !== this.hash(secret)) {
            await this.prisma.session.updateMany({
                where: { userId: session.userId, revokedAt: null },
                data: { revokedAt: new Date() },
            });
            throw new UnauthorizedException('refresh token reused, all sessions revoked');
        }

        //4
        if (session.user.userStatus === UserStatus.BANNED) {
            throw new ForbiddenException('account is blocked');
        }

        //5 rotate
        const newSecret = randomBytes(48).toString('hex');

        const { count } = await this.prisma.session.updateMany({
            where: {
                id: session.id,
                refreshTokenHash: session.refreshTokenHash,
                revokedAt: null,
            },
            data: {
                refreshTokenHash: this.hash(newSecret),
                expiresAt: this.refreshExpiry(),
            },
        });

        if (count === 0) {
            throw new UnauthorizedException('invalid refresh token');
        }

        return this.signTokens(session.id, session.userId, session.user.role, newSecret);
    }

    async blockUser(adminId: number, id: number) {
        const user = await this.prisma.user.findUnique({ where: { id } });

        if (!user) {
            throw new NotFoundException('user not found');
        }

        if (user.role === Role.ADMIN) {
            throw new ForbiddenException('cannot block an admin');
        }

        await this.prisma.$transaction([
            this.prisma.user.update({
                where: { id },
                data: { userStatus: UserStatus.BANNED },
            }),
            this.prisma.session.updateMany({
                where: { userId: id, revokedAt: null },
                data: { revokedAt: new Date() },
            }),
            this.prisma.auditLog.create({
                data: {
                    actorId: adminId,
                    action: 'USER_BLOCKED',
                    entityType: 'User',
                    entityId: id,
                },
            }),
        ]);

        return { message: 'user blocked' };
    }

    async unban(adminId: number, id: number) {
        const user = await this.prisma.user.findUnique({ where: { id } });

        if (!user) {
            throw new NotFoundException('user not found');
        }

        await this.prisma.$transaction([
            this.prisma.user.update({
                where: { id },
                data: { userStatus: UserStatus.ACTIVE },
            }),
            this.prisma.auditLog.create({
                data: {
                    actorId: adminId,
                    action: 'USER_UNBLOCKED',
                    entityType: 'User',
                    entityId: id,
                },
            }),
        ]);

        return { message: 'user unblocked' };
    }

    async logout(sessionId: number) {
        await this.prisma.session.updateMany({
            where: { id: sessionId, revokedAt: null },
            data: { revokedAt: new Date() },
        });

        return { message: 'logged out' };
    }

    async logoutOthers(userId: number, currentSessionId: number) {
        const { count } = await this.prisma.session.updateMany({
            where: { userId, id: { not: currentSessionId }, revokedAt: null },
            data: { revokedAt: new Date() },
        });

        return { message: 'other sessions logged out', revoked: count };
    }

    async activeSessions(userId: number, currentSessionId: number) {
        const sessions = await this.prisma.session.findMany({
            where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
            orderBy: { createdAt: 'desc' },
            select: { 
                id: true, 
                userAgent: true,
                ipAddress: true,
                createdAt: true, 
                expiresAt: true },
        });

        return sessions.map((s) => ({ ...s, isCurrent: s.id === currentSessionId }));
    }

    async revokeSession(user: AuthUser, sessionId: number) {
        const session = await this.prisma.session.findUnique({
            where: { id: sessionId },
            select: { userId: true },
        });
        if (!session || session.userId !== user.id) {
            throw new NotFoundException('session not found');
        }

        const result = await this.prisma.session.deleteMany({
            where: { id: sessionId, userId: user.id },
        });
        if (result.count === 0) {
            throw new NotFoundException('session not found');
        }
        return { message: 'session deleted' };
    }
}
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthUser, JwtPayload } from '../common/types/auth-user.type.js';
import { UserStatus } from '../common/enum/userstatus.js';


@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
    constructor(
        configService: ConfigService,
        private readonly prisma: PrismaService,
    ) {
        super({
            jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
            ignoreExpiration: false,
            secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
        });
    }

    async validate(payload: JwtPayload): Promise<AuthUser> {
        const session = await this.prisma.session.findUnique({
            where: { id: payload.sid },
            include: { user: { select: { id: true, role: true , userStatus: true } } },
        });

        if (
            !session ||
            session.userId !== payload.sub ||
            session.revokedAt ||
            session.expiresAt < new Date()
        ) {
            throw new UnauthorizedException('session is no longer valid');
        }

        if (session.user.userStatus === UserStatus.BANNED) {
            throw new UnauthorizedException('account is blocked');
        }

        return { id: session.user.id, role: session.user.role, sessionId: session.id };
    }
}
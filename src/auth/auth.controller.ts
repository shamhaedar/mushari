import {
    Body,
    Controller,
    Delete,
    Get,
    Headers,
    HttpCode,
    Ip,
    Param,
    ParseIntPipe,
    Patch,
    Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { RefreshDto } from './dto/refresh.dto.js';
import { Auth } from '../common/decorators/auth.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../generated/prisma/enums.js';
import { LoginDto } from './dto/login.dto.js';
import { Throttle } from '@nestjs/throttler';
import * as authUserType from '../common/types/auth-user.type.js';


@ApiTags('Auth')
@Controller('auth')
export class AuthController {
    constructor(private readonly authService: AuthService) {}

    @Post('register')
    @Throttle({ default: { limit: 5, ttl: 60000 } })
    @ApiOperation({
        summary: 'Register a new user',
        description: 'Creates a client or assistant account using firstName and lastName, or the legacy fullName field.',
    })
    register(@Body() d: CreateUserDto) {
        return this.authService.register(d);
    }

    @Post('login')
    @HttpCode(200)
    @Throttle({ default: { limit: 5, ttl: 60000 } })
    @ApiOperation({ summary: 'Login with phone and password' })
    login(
        @Body() d: LoginDto,
        @Headers('user-agent') userAgent?: string,
        @Ip() ip?: string,
    ) {
        return this.authService.login(d, userAgent, ip);
    }

    @Post('refresh')
    @HttpCode(200)
    @Throttle({ default: { limit: 5, ttl: 60000 } })
    @ApiOperation({ summary: 'Rotate refresh token and issue new access token' })
    refresh(@Body() d: RefreshDto) {
        return this.authService.refresh(d);
    }

    @Post('logout')
    @HttpCode(200)
    @Auth()
    @ApiBearerAuth()
    @ApiOperation({ summary: 'Logout current session' })
    logout(@CurrentUser('sessionId') sessionId: number) {
        return this.authService.logout(sessionId);
    }

    @Post('logout-others')
    @HttpCode(200)
    @Auth()
    @ApiBearerAuth()
    @ApiOperation({ summary: 'Revoke all other active sessions for current user' })
    logoutOthers(@CurrentUser() user: authUserType.AuthUser) {
        return this.authService.logoutOthers(user.id, user.sessionId);
    }

    @Get('sessions')
    @Auth()
    @ApiBearerAuth()
    @ApiOperation({ summary: 'List active sessions for current user' })
    activeSessions(@CurrentUser() user: authUserType.AuthUser) {
        return this.authService.activeSessions(user.id, user.sessionId);
    }

    @Delete('sessions/:id')
    @Auth()
    @ApiBearerAuth()
    @ApiOperation({ summary: 'Revoke one active session for the current user' })
    revokeSession(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) sessionId: number,
    ) {
        return this.authService.revokeSession(user, sessionId);
    }

    @Patch('block/:id')
    @Auth(Role.ADMIN)
    @ApiBearerAuth()
    @ApiOperation({ summary: 'Block a user and revoke active sessions (Admin only)' })
    blockUser(
        @CurrentUser('id') adminId: number,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.authService.blockUser(adminId, id);
    }

    @Patch('unban/:id')
    @Auth(Role.ADMIN)
    @ApiBearerAuth()
    @ApiOperation({ summary: 'Unblock a user (Admin only)' })
    unban(
        @CurrentUser('id') adminId: number,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.authService.unban(adminId, id);
    }
}
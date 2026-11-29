import {
    Body,
    Controller,
    Get,
    Headers,
    HttpCode,
    Param,
    ParseIntPipe,
    Patch,
    Post,
} from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { CreateUserDto } from './Dtos/create-user.dto.js';
import { RefreshDto } from './Dtos/refresh.dto.js';
import { Auth } from '../common/decorators/auth.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../generated/prisma/enums.js';
import { LoginDto } from './Dtos/login.dto.js';
import { Throttle } from '@nestjs/throttler';
import * as authUserType from '../common/types/auth-user.type.js';


@Controller('auth')
export class AuthController {
    constructor(private readonly authService: AuthService) {}

    @Post('register')
    @Throttle({ default: { limit: 5, ttl: 60000 } })
    register(@Body() d: CreateUserDto) {
        return this.authService.register(d);
    }

    @Post('login')
    @HttpCode(200)
    @Throttle({ default: { limit: 5, ttl: 60000 } })
    login(@Body() d: LoginDto, @Headers('user-agent') userAgent?: string) {
        return this.authService.login(d, userAgent);
    }

    @Post('refresh')
    @HttpCode(200)
    @Throttle({ default: { limit: 5, ttl: 60000 } })
    refresh(@Body() d: RefreshDto) {
        return this.authService.refresh(d);
    }

    @Post('logout')
    @HttpCode(200)
    @Auth()
    logout(@CurrentUser('sessionId') sessionId: number) {
        return this.authService.logout(sessionId);
    }

    @Post('logout-others')
    @HttpCode(200)
    @Auth()
    logoutOthers(@CurrentUser() user: authUserType.AuthUser) {
        return this.authService.logoutOthers(user.id, user.sessionId);
    }

    @Get('sessions')
    @Auth()
    activeSessions(@CurrentUser() user: authUserType.AuthUser) {
        return this.authService.activeSessions(user.id, user.sessionId);
    }

    @Patch('block/:id')
    @Auth(Role.ADMIN)
    blockUser(@Param('id', ParseIntPipe) id: number) {
        return this.authService.blockUser(id);
    }

    @Patch('unban/:id')
    @Auth(Role.ADMIN)
    unban(@Param('id', ParseIntPipe) id: number) {
        return this.authService.unban(id);
    }
}

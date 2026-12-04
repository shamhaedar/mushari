import {
    Body,
    Controller,
    Get,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Query,
    UploadedFile,
    UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserService } from './user.service.js';
import { Auth } from '../common/decorators/auth.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { Role } from '../generated/prisma/browser.js';
import * as authUserType from '../common/types/auth-user.type.js';
import { QueryUsersDto } from './dto/query-users.dto.js';


@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UserController {
    constructor(private readonly userService: UserService) {}

    @Get('me')
    @Auth()
    @ApiOperation({
        summary: 'Get current authenticated user profile',
        description: 'Returns user details, wallet balance, and assistant profile fields when applicable.',
    })
    getMe(@CurrentUser('id') userId: number) {
        return this.userService.getMe(userId);
    }

    @Patch('me')
    @Auth()
    @ApiOperation({
        summary: 'Update current user profile',
        description: 'Updates the user name, phone number, and preferred language after registration.',
    })
    updateMe(@CurrentUser('id') userId: number, @Body() d: UpdateUserDto) {
        return this.userService.updateMe(userId, d);
    }

    @Post('me/avatar')
    @Auth()
    @ApiConsumes('multipart/form-data')
    @ApiBody({
        schema: {
            type: 'object',
            properties: { avatar: { type: 'string', format: 'binary' } },
            required: ['avatar'],
        },
    })
    @UseInterceptors(FileInterceptor('avatar', { limits: { fileSize: 5 * 1024 * 1024 } }))
    uploadAvatar(
        @CurrentUser('id') userId: number,
        @UploadedFile() file: { buffer: Buffer } | undefined,
    ) {
        return this.userService.uploadAvatar(userId, file);
    }

    @Patch('me/password')
    @Auth()
    @ApiOperation({
        summary: 'Change current user password',
        description: 'Updates password and revokes other active sessions.',
    })
    changePassword(@CurrentUser() user: authUserType.AuthUser, @Body() d: ChangePasswordDto) {
        return this.userService.changePassword(user.id, user.sessionId, d);
    }

    @Get()
    @Auth(Role.ADMIN)
    @ApiOperation({
        summary: 'List users with pagination and filters (Admin only)',
    })
    findAll(@Query() q: QueryUsersDto) {
        return this.userService.findAll(q);
    }

    @Get(':id')
    @Auth(Role.ADMIN)
    @ApiOperation({
        summary: 'Get user by ID (Admin only)',
    })
    findOne(@Param('id', ParseIntPipe) id: number) {
        return this.userService.findOne(id);
    }
}
import {
    BadRequestException,
    Body,
    Controller,
    Get,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Query,
    Res,
    StreamableFile,
    UploadedFiles,
    UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import {
    ApiBearerAuth,
    ApiBody,
    ApiConsumes,
    ApiOperation,
    ApiQuery,
    ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Role } from '../generated/prisma/browser.js';
import { Auth } from '../common/decorators/auth.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { QueryVerificationsDto } from './dto/query-verifications.dto.js';
import * as authUserType from '../common/types/auth-user.type.js';
import { RejectVerificationDto } from './dto/reject-verification.dto.js';
import {
    UploadedVerificationFiles,
    VerificationFileKind,
    VerificationService,
} from './verification.service.js';

const VERIFICATION_FILE_KINDS: VerificationFileKind[] = ['front', 'back', 'selfie'];

@ApiTags('Verification')
@ApiBearerAuth()
@Controller('verification')
export class VerificationController {
    constructor(private readonly verificationService: VerificationService) {}

    @Post()
    @Auth(Role.ASSISTANT)
    @Throttle({ default: { limit: 5, ttl: 60000 } })
    @UseInterceptors(
        FileFieldsInterceptor(
            [
                { name: 'front', maxCount: 1 },
                { name: 'back', maxCount: 1 },
                { name: 'selfie', maxCount: 1 },
            ],
            { limits: { fileSize: 5 * 1024 * 1024 } },
        ),
    )
    @ApiConsumes('multipart/form-data')
    @ApiOperation({
        summary: 'Submit identity verification request',
        description: 'Uploads front ID, back ID, and selfie images (up to 5 MB each, jpg/png/webp).',
    })
    @ApiBody({
        schema: {
            type: 'object',
            required: ['front', 'back', 'selfie'],
            properties: {
                front: { type: 'string', format: 'binary' },
                back: { type: 'string', format: 'binary' },
                selfie: { type: 'string', format: 'binary' },
            },
        },
    })
    submit(
        @CurrentUser('id') userId: number,
        @UploadedFiles()
        files:
            | {
                  front?: { buffer: Buffer }[];
                  back?: { buffer: Buffer }[];
                  selfie?: { buffer: Buffer }[];
              }
            | undefined,
    ) {
        const mappedFiles: UploadedVerificationFiles = {
            front: files?.front?.[0],
            back: files?.back?.[0],
            selfie: files?.selfie?.[0],
        };

        return this.verificationService.submit(userId, mappedFiles);
    }

    @Get('me')
    @Auth(Role.ASSISTANT)
    @ApiOperation({ summary: 'Get current assistant verification status and latest request' })
    getMine(@CurrentUser('id') userId: number) {
        return this.verificationService.getMine(userId);
    }

    @Get()
    @Auth(Role.ADMIN)
    @ApiOperation({ summary: 'List verification requests with pagination and status filter (Admin only)' })
    findAll(@Query() q: QueryVerificationsDto) {
        return this.verificationService.findAll(q);
    }

    @Get(':id/file')
    @Auth(Role.ASSISTANT, Role.ADMIN)
    @ApiOperation({ summary: 'Download a verification image (front, back, or selfie)' })
    @ApiQuery({
        name: 'kind',
        required: false,
        enum: VERIFICATION_FILE_KINDS,
        description: 'Verification image side/type (defaults to front)',
    })
    async getFile(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) id: number,
        @Query('kind') kind: string | undefined,
        @Res({ passthrough: true }) res: Response,
    ) {
        const resolvedKind: VerificationFileKind =
            kind === undefined ? 'front' : (kind as VerificationFileKind);

        if (!VERIFICATION_FILE_KINDS.includes(resolvedKind)) {
            throw new BadRequestException('kind must be one of: front, back, selfie');
        }

        const { buffer, type } = await this.verificationService.getFile(user, id, resolvedKind);

        res.set({
            'Content-Type': type,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
        });

        return new StreamableFile(buffer);
    }

    @Patch(':id/approve')
    @Auth(Role.ADMIN)
    @ApiOperation({ summary: 'Approve an identity verification request (Admin only)' })
    approve(
        @CurrentUser('id') adminId: number,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.verificationService.approve(adminId, id);
    }

    @Patch(':id/reject')
    @Auth(Role.ADMIN)
    @ApiOperation({ summary: 'Reject an identity verification request with a reason (Admin only)' })
    reject(
        @CurrentUser('id') adminId: number,
        @Param('id', ParseIntPipe) id: number,
        @Body() d: RejectVerificationDto,
    ) {
        return this.verificationService.reject(adminId, id, d);
    }
}
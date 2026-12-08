import {
    Body,
    Controller,
    Get,
    MaxFileSizeValidator,
    Param,
    ParseFilePipe,
    ParseIntPipe,
    Patch,
    Post,
    Put,
    Query,
    UploadedFile,
    UseInterceptors,
    FileTypeValidator,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AssistantsService } from './assistants.service.js';
import { QueryAssistantsDto } from './dto/query-assistants.dto.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { UpdateAssistantDto } from './dto/update-assistant.dto.js';
import { Role } from '../generated/prisma/enums.js';
import { AvailabilityDto } from './dto/availability.dto.js';
import { SetAssistantServicesDto } from './dto/set-assistant-services.dto.js';
import { SetAvailabilitySlotsDto } from './dto/set-availability-slots.dto.js';
import { Auth } from '../common/decorators/auth.decorator.js';
import { Throttle } from '@nestjs/throttler';
import { UpdateLocationDto } from './dto/update-location.dto.js';


@ApiTags('Assistants')
@ApiBearerAuth()
@Controller('assistants')
export class AssistantsController {
    constructor(private readonly assistantsService: AssistantsService) {}

    @Get()
    @Auth()
    @ApiOperation({
        summary: 'List verified active assistants',
        description: 'Returns paginated verified assistants with search, minimum rating, availability filter, and sorting.',
    })
    findAll(@Query() q: QueryAssistantsDto) {
        return this.assistantsService.findAll(q);
    }

    @Patch('me')
    @Auth(Role.ASSISTANT)
    @ApiOperation({
        summary: 'Update current assistant profile',
        description: 'Updates assistant profile details, experience, services, and work area.',
    })
    updateMe(@CurrentUser('id') userId: number, @Body() d: UpdateAssistantDto) {
        return this.assistantsService.updateMe(userId, d);
    }

    @Post('me/avatar')
    @Auth(Role.ASSISTANT)
    @ApiConsumes('multipart/form-data')
    @ApiBody({
        description:
            'Optional avatar image (PNG, JPG, or JPEG), up to 5 MB. PDF files are not accepted.',
        schema: {
            type: 'object',
            properties: {
                avatar: {
                    type: 'string',
                    format: 'binary',
                    description: 'Accepted image types: PNG, JPG, JPEG. PDF and other file types are rejected. Maximum size: 5 MB.',
                },
            },
        },
    })
    @UseInterceptors(FileInterceptor('avatar', { limits: { fileSize: 5 * 1024 * 1024 } }))
    uploadAvatar(
        @CurrentUser('id') userId: number,
        @UploadedFile(
            new ParseFilePipe({
                validators: [
                    new MaxFileSizeValidator({ maxSize: 5 * 1024 * 1024 }),
                    new FileTypeValidator({
                        fileType: /^image\/(?:png|jpe?g)$/i,
                    }),
                ],
                fileIsRequired: false,
            }),
        )
        file?: Express.Multer.File,
    ) {
        return this.assistantsService.uploadAvatar(userId, file);
    }

    @Patch('me/availability')
    @Auth(Role.ASSISTANT)
    @ApiOperation({
        summary: 'Toggle current assistant availability',
        description: 'Sets whether the assistant is currently available for tasks.',
    })
    setAvailability(@CurrentUser('id') userId: number, @Body() d: AvailabilityDto) {
        return this.assistantsService.setAvailability(userId, d);
    }

    @Put('me/location')
    @Auth(Role.ASSISTANT)
    @Throttle({ default: { limit: 12, ttl: 60000 } })
    @ApiOperation({
        summary: 'Update current assistant location',
        description: 'Stores the assistant location and refreshes its timestamp for urgent task matching.',
    })
    updateLocation(@CurrentUser('id') userId: number, @Body() d: UpdateLocationDto) {
        return this.assistantsService.updateLocation(userId, d);
    }

    @Get('me/services')
    @Auth(Role.ASSISTANT)
    getMyServices(@CurrentUser('id') userId: number) {
        return this.assistantsService.getServices(userId);
    }

    @Put('me/services')
    @Auth(Role.ASSISTANT)
    setMyServices(
        @CurrentUser('id') userId: number,
        @Body() d: SetAssistantServicesDto,
    ) {
        return this.assistantsService.setServices(userId, d);
    }

    @Get('me/availability-slots')
    @Auth(Role.ASSISTANT)
    getMyAvailabilitySlots(@CurrentUser('id') userId: number) {
        return this.assistantsService.getAvailabilitySlots(userId);
    }

    @Put('me/availability-slots')
    @Auth(Role.ASSISTANT)
    setMyAvailabilitySlots(
        @CurrentUser('id') userId: number,
        @Body() d: SetAvailabilitySlotsDto,
    ) {
        return this.assistantsService.setAvailabilitySlots(userId, d);
    }

    @Get(':id')
    @Auth()
    @ApiOperation({
        summary: 'Get verified assistant public profile by user ID',
    })
    findOne(@Param('id', ParseIntPipe) id: number) {
        return this.assistantsService.findOne(id);
    }

    @Patch(':id/verify')
    @Auth(Role.ADMIN)
    @ApiOperation({
        summary: 'Mark an assistant profile as verified (Admin only)',
    })
    verify(
        @CurrentUser('id') adminId: number,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.assistantsService.verify(adminId, id);
    }
}
import {
    Body,
    Controller,
    Get,
    Param,
    ParseIntPipe,
    Patch,
    Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AssistantsService } from './assistants.service.js';
import { QueryAssistantsDto } from './dto/query-assistants.dto.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { UpdateAssistantDto } from './dto/update-assistant.dto.js';
import { Role } from '../generated/prisma/enums.js';
import { AvailabilityDto } from './dto/availability.dto.js';
import { Auth } from '../common/decorators/auth.decorator.js';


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
        description: 'Updates assistant profile fields such as bio.',
    })
    updateMe(@CurrentUser('id') userId: number, @Body() d: UpdateAssistantDto) {
        return this.assistantsService.updateMe(userId, d);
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
    verify(@Param('id', ParseIntPipe) id: number) {
        return this.assistantsService.verify(id);
    }
}
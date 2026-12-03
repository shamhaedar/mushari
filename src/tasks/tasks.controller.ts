import {
    Body,
    Controller,
    Get,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Query,
    UploadedFiles,
    UseInterceptors,
} from '@nestjs/common';
import { TasksService } from './tasks.service.js';
import { Role } from '../generated/prisma/browser.js';
import { Auth } from '../common/decorators/auth.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { CreateTaskDto } from './dto/create-task.dto.js';
import { QueryTasksDto } from './dto/query-tasks.dto.js';
import * as authUserType from '../common/types/auth-user.type.js';
import { ReasonDto } from './dto/reason.dto.js';
import { ReportDto } from './dto/report.dto.js';
import { CreateTaskStepDto } from './dto/create-task-step.dto.js';
import { UpdateTaskStepDto } from './dto/update-task-step.dto.js';
import { CreateTaskExpenseDto } from './dto/create-task-expense.dto.js';
import { FilesInterceptor } from '@nestjs/platform-express/multer/interceptors/files.interceptor.js';



@Controller('tasks')
export class TasksController {
    constructor(private readonly tasksService: TasksService) {}

    @Post()
    @Auth(Role.CLIENT)
    create(@CurrentUser('id') clientId: number, @Body() d: CreateTaskDto) {
        return this.tasksService.create(clientId, d);
    }

    @Get()
    @Auth()
    findAll(@CurrentUser() user: authUserType.AuthUser, @Query() q: QueryTasksDto) {
        return this.tasksService.findAll(user, q);
    }

    @Get(':id')
    @Auth()
    findOne(@CurrentUser() user: authUserType.AuthUser, @Param('id', ParseIntPipe) id: number) {
        return this.tasksService.findOne(user, id);
    }

    @Patch(':id/accept')
    @Auth(Role.ASSISTANT)
    accept(@CurrentUser() user: authUserType.AuthUser, @Param('id', ParseIntPipe) id: number) {
        return this.tasksService.accept(user, id);
    }

    @Patch(':id/reject')
    @Auth(Role.ASSISTANT)
    reject(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) id: number,
        @Body() d: ReasonDto,
    ) {
        return this.tasksService.reject(user, id, d);
    }

    @Patch(':id/cancel')
    @Auth(Role.CLIENT, Role.ASSISTANT)
    cancel(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) id: number,
        @Body() d: ReasonDto,
    ) {
        return this.tasksService.cancel(user, id, d);
    }

    @Patch(':id/on-the-way')
    @Auth(Role.ASSISTANT)
    onTheWay(@CurrentUser() user: authUserType.AuthUser, @Param('id', ParseIntPipe) id: number) {
        return this.tasksService.onTheWay(user, id);
    }

    @Patch(':id/start')
    @Auth(Role.ASSISTANT)
    start(@CurrentUser() user: authUserType.AuthUser, @Param('id', ParseIntPipe) id: number) {
        return this.tasksService.start(user, id);
    }

    @Patch(':id/complete')
    @Auth(Role.ASSISTANT)
    complete(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) id: number,
        @Body() d: ReportDto,
    ) {
        return this.tasksService.complete(user, id, d);
    }

    @Patch(':id/approve-completion')
    @Auth(Role.CLIENT)
    approveCompletion(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.tasksService.approveCompletion(user, id);
    }

    @Get(':id/steps')
    @Auth()
    getSteps(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.tasksService.getSteps(user, id);
    }

    @Post(':id/steps')
    @Auth(Role.ASSISTANT)
    addStep(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) id: number,
        @Body() d: CreateTaskStepDto,
    ) {
        return this.tasksService.addStep(user, id, d);
    }

    @Patch(':id/steps/:stepId')
    @Auth(Role.ASSISTANT)
    updateStep(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) id: number,
        @Param('stepId', ParseIntPipe) stepId: number,
        @Body() d: UpdateTaskStepDto,
    ) {
        return this.tasksService.updateStep(user, id, stepId, d);
    }

    @Get(':id/expenses')
    @Auth()
    getExpenses(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.tasksService.getExpenses(user, id);
    }

    @Post(':id/expenses')
    @Auth(Role.ASSISTANT)
    createExpense(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) id: number,
        @Body() d: CreateTaskExpenseDto,
    ) {
        return this.tasksService.createExpense(user, id, d);
    }

    @Patch(':id/expenses/:expenseId/approve')
    @Auth(Role.CLIENT)
    approveExpense(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) id: number,
        @Param('expenseId', ParseIntPipe) expenseId: number,
    ) {
        return this.tasksService.reviewExpense(user, id, expenseId, true);
    }

    @Patch(':id/expenses/:expenseId/reject')
    @Auth(Role.CLIENT)
    rejectExpense(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) id: number,
        @Param('expenseId', ParseIntPipe) expenseId: number,
    ) {
        return this.tasksService.reviewExpense(user, id, expenseId, false);
    }

        @Post(':id/proofs')
    @Auth(Role.ASSISTANT)
    @UseInterceptors(
        FilesInterceptor('files', 5, {
            limits: { fileSize: 5 * 1024 * 1024 },
        }),
    )
    addProofs(
        @CurrentUser() user: authUserType.AuthUser,
        @Param('id', ParseIntPipe) id: number,
        @UploadedFiles() files: { buffer: Buffer }[],
    ) {
        return this.tasksService.addProofs(user, id, files);
    }
}

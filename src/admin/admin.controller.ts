import {
    Body,
    Controller,
    Get,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Auth } from '../common/decorators/auth.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../generated/prisma/browser.js';
import { AdminService } from './admin.service.js';
import { QueryAdminAccountsDto } from './dto/query-admin-accounts.dto.js';
import { QueryAdminTasksDto } from './dto/query-admin-tasks.dto.js';
import { QueryAdminTransactionsDto } from './dto/query-admin-transactions.dto.js';
import { QueryDashboardDto } from './dto/query-dashboard.dto.js';
import { QueryAdminReviewsDto } from './dto/query-admin-reviews.dto.js';
import { AssignAdminTaskDto } from './dto/assign-admin-task.dto.js';
import { UpdateAdminTaskDto } from './dto/update-admin-task.dto.js';
import { CancelAdminTaskDto } from './dto/cancel-admin-task.dto.js';
import { UpdateFinanceSettingsDto } from './dto/update-finance-settings.dto.js';
import { QueryAuditLogsDto } from './dto/query-audit-logs.dto.js';
import { RefundPaymentDto } from '../payments/dto/refund-payment.dto.js';
import { UrgentRequestsService } from '../urgent-requests/urgent-requests.service.js';
import { QueryAdminUrgentRequestsDto } from '../urgent-requests/dto/query-admin-urgent-requests.dto.js';

@ApiTags('Admin dashboards')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
    constructor(
        private readonly adminService: AdminService,
        private readonly urgentRequestsService: UrgentRequestsService,
    ) {}

    @Get('analytics/overview')
    @Auth(Role.ADMIN)
    getAnalyticsOverview(@Query() q: QueryDashboardDto) {
        return this.adminService.getAnalyticsOverview(q.days);
    }

    @Get('operations/summary')
    @Auth(Role.ADMIN)
    getOperationsSummary(@Query() q: QueryDashboardDto) {
        return this.adminService.getOperationsSummary(q.days);
    }

    @Get('operations/requests')
    @Auth(Role.ADMIN)
    getOperationsRequests(@Query() q: QueryAdminTasksDto) {
        return this.adminService.getOperationsRequests(q);
    }

    @Patch('operations/requests/:id/assign')
    @Auth(Role.ADMIN)
    assignRequest(
        @CurrentUser('id') adminId: number,
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: AssignAdminTaskDto,
    ) {
        return this.adminService.assignRequest(adminId, id, dto);
    }

    @Patch('operations/requests/:id')
    @Auth(Role.ADMIN)
    updateRequest(
        @CurrentUser('id') adminId: number,
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: UpdateAdminTaskDto,
    ) {
        return this.adminService.updateRequest(adminId, id, dto);
    }

    @Patch('operations/requests/:id/cancel')
    @Auth(Role.ADMIN)
    cancelRequest(
        @CurrentUser('id') adminId: number,
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: CancelAdminTaskDto,
    ) {
        return this.adminService.cancelRequest(adminId, id, dto);
    }

    @Get('accounts/summary')
    @Auth(Role.ADMIN)
    getAccountSummary() {
        return this.adminService.getAccountSummary();
    }

    @Get('accounts')
    @Auth(Role.ADMIN)
    getAccounts(@Query() q: QueryAdminAccountsDto) {
        return this.adminService.getAccounts(q);
    }

    @Get('finance/summary')
    @Auth(Role.ADMIN)
    getFinanceSummary(@Query() q: QueryDashboardDto) {
        return this.adminService.getFinanceSummary(q.days);
    }

    @Get('finance/settings')
    @Auth(Role.ADMIN)
    getFinanceSettings() {
        return this.adminService.getFinanceSettings();
    }

    @Patch('finance/settings')
    @Auth(Role.ADMIN)
    updateFinanceSettings(
        @CurrentUser('id') adminId: number,
        @Body() dto: UpdateFinanceSettingsDto,
    ) {
        return this.adminService.updateFinanceSettings(adminId, dto);
    }

    @Get('finance/transactions')
    @Auth(Role.ADMIN)
    getFinanceTransactions(@Query() q: QueryAdminTransactionsDto) {
        return this.adminService.getFinanceTransactions(q);
    }

    @Get('finance/settlements/summary')
    @Auth(Role.ADMIN)
    getSettlementSummary() {
        return this.adminService.getSettlementSummary();
    }

    @Get('quality')
    @Auth(Role.ADMIN)
    getQualitySummary(@Query() q: QueryAdminReviewsDto) {
        return this.adminService.getQualitySummary(q);
    }

    @Get('audit-logs')
    @Auth(Role.ADMIN)
    getAuditLogs(@Query() q: QueryAuditLogsDto) {
        return this.adminService.getAuditLogs(q);
    }

    @Get('urgent-requests')
    @Auth(Role.ADMIN)
    getUrgentRequests(@Query() q: QueryAdminUrgentRequestsDto) {
        return this.urgentRequestsService.findAllForAdmin(q);
    }

    @Patch('urgent-requests/:id/cancel')
    @Auth(Role.ADMIN)
    cancelUrgentRequest(
        @CurrentUser('id') adminId: number,
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: CancelAdminTaskDto,
    ) {
        return this.urgentRequestsService.cancelForAdmin(adminId, id, dto);
    }

    @Post('payments/:id/refund')
    @Auth(Role.ADMIN)
    refundPayment(
        @CurrentUser('id') adminId: number,
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: RefundPaymentDto,
    ) {
        return this.adminService.refundPayment(adminId, id, dto);
    }
}

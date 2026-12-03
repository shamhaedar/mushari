import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Auth } from '../common/decorators/auth.decorator.js';
import { Role } from '../generated/prisma/browser.js';
import { AdminService } from './admin.service.js';
import { QueryAdminAccountsDto } from './dto/query-admin-accounts.dto.js';
import { QueryAdminTasksDto } from './dto/query-admin-tasks.dto.js';
import { QueryAdminTransactionsDto } from './dto/query-admin-transactions.dto.js';
import { QueryDashboardDto } from './dto/query-dashboard.dto.js';
import { QueryAdminReviewsDto } from './dto/query-admin-reviews.dto.js';

@ApiTags('Admin dashboards')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
    constructor(private readonly adminService: AdminService) {}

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
}

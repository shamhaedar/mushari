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
import { WalletService } from './wallet.service.js';
import { Auth } from '../common/decorators/auth.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { QueryTransactionsDto } from './dto/query-transactions.dto.js';
import { Role } from '../generated/prisma/browser.js';
import { RequestSettlementDto } from './dto/request-settlement.dto.js';
import { QuerySettlementsDto } from './dto/query-settlements.dto.js';

@Controller('wallet')
export class WalletController {
    constructor(private readonly walletService: WalletService) {}

    @Get()
    @Auth()
    getWallet(@CurrentUser('id') userId: number) {
        return this.walletService.getWallet(userId);
    }

    @Get('transactions')
    @Auth()
    getTransactions(
        @CurrentUser('id') userId: number,
        @Query() q: QueryTransactionsDto,
    ) {
        return this.walletService.getTransactions(userId, q);
    }

    @Post('settlements')
    @Auth(Role.ASSISTANT)
    requestSettlement(
        @CurrentUser('id') userId: number,
        @Body() d: RequestSettlementDto,
    ) {
        return this.walletService.requestSettlement(userId, d.amount);
    }

    @Get('settlements')
    @Auth(Role.ASSISTANT)
    getSettlements(
        @CurrentUser('id') userId: number,
        @Query() q: QuerySettlementsDto,
    ) {
        return this.walletService.getSettlements(userId, q);
    }

    @Get('settlements/admin')
    @Auth(Role.ADMIN)
    getSettlementsForAdmin(@Query() q: QuerySettlementsDto) {
        return this.walletService.getSettlementsForAdmin(q);
    }

    @Patch('settlements/:id/pay')
    @Auth(Role.ADMIN)
    paySettlement(
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.walletService.paySettlement(id);
    }
}
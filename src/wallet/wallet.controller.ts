import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { WalletService } from './wallet.service.js';
import { Auth } from '../common/decorators/auth.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../generated/prisma/enums.js';
import { TopupDto } from './dto/topup.dto.js';
import { QueryTransactionsDto } from './dto/query-transactions.dto.js';

@Controller('wallet')
export class WalletController {
    constructor(private readonly walletService: WalletService) {}

    @Get()
    @Auth()
    getWallet(@CurrentUser('id') userId: number) {
        return this.walletService.getWallet(userId);
    }

    @Post('topup')
    @Auth(Role.CLIENT)
    topup(@CurrentUser('id') userId: number, @Body() d: TopupDto) {
        return this.walletService.topup(userId, d);
    }

    @Get('transactions')
    @Auth()
    getTransactions(
        @CurrentUser('id') userId: number,
        @Query() q: QueryTransactionsDto,
    ) {
        return this.walletService.getTransactions(userId, q);
    }
}
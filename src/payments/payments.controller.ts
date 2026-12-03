import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
  Body,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { Auth } from '../common/decorators/auth.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../generated/prisma/browser.js';
import { QueryPaymentsDto } from './dto/query-payments.dto.js';
import { RejectPaymentDto } from './dto/reject-payment.dto.js';
import { SubmitPaymentDto } from './dto/submit-payment.dto.js';
import { PaymentsService } from './payments.service.js';

@Controller('payments')
@ApiTags('Payments')
@ApiBearerAuth()
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('tasks/:taskId')
  @Auth(Role.CLIENT)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        proof: { type: 'string', format: 'binary' },
        transferReference: { type: 'string' },
      },
      required: ['proof'],
    },
  })
  @ApiOperation({ summary: 'Submit payment proof for a task' })
  @UseInterceptors(
    FileInterceptor('proof', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  submit(
    @CurrentUser('id') clientId: number,
    @Param('taskId', ParseIntPipe) taskId: number,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Body() dto: SubmitPaymentDto,
  ) {
    return this.paymentsService.submit(clientId, taskId, file, dto);
  }

  @Get()
  @Auth(Role.ADMIN)
  @ApiOperation({ summary: 'List task payments for admin review' })
  findAll(@Query() q: QueryPaymentsDto) {
    return this.paymentsService.findAll(q);
  }

  @Get(':id/proof')
  @Auth(Role.ADMIN)
  @ApiOperation({ summary: 'View submitted payment proof (Admin only)' })
  async getProof(
    @Param('id', ParseIntPipe) id: number,
    @Res() response: Response,
  ) {
    const proof = await this.paymentsService.getProof(id);
    response.type(proof.type).send(proof.buffer);
  }

  @Patch(':id/approve')
  @Auth(Role.ADMIN)
  @ApiOperation({
    summary: 'Verify payment and complete the task (Admin only)',
  })
  approve(
    @CurrentUser('id') adminId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.paymentsService.approve(adminId, id);
  }

  @Patch(':id/reject')
  @Auth(Role.ADMIN)
  @ApiOperation({ summary: 'Reject payment proof (Admin only)' })
  reject(
    @CurrentUser('id') adminId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RejectPaymentDto,
  ) {
    return this.paymentsService.reject(adminId, id, dto);
  }
}

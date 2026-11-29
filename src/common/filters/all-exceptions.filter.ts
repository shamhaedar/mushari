import {
    ArgumentsHost,
    Catch,
    ExceptionFilter,
    HttpException,
    HttpStatus,
    Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
    private readonly logger = new Logger(AllExceptionsFilter.name);

    catch(exception: unknown, host: ArgumentsHost) {
        const ctx = host.switchToHttp();
        const res = ctx.getResponse<Response>();
        const req = ctx.getRequest<Request>();

        let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
        let message = 'Internal server error';
        let errors: string[] | undefined;

        if (exception instanceof HttpException) {
            statusCode = exception.getStatus();
            const body = exception.getResponse();

            if (typeof body === 'string') {
                message = body;
            } else {
                const b = body as { message?: string | string[] };
                if (Array.isArray(b.message)) {
                    message = 'Validation failed';
                    errors = b.message;
                } else {
                    message = b.message ?? exception.message;
                }
            }
        } else {
            this.logger.error(exception);
        }

        res.status(statusCode).json({
            success: false,
            statusCode,
            message,
            errors,
            timestamp: new Date().toISOString(),
            path: req.url,
        });
    }
}
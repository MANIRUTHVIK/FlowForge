import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';
import { createLogger } from '@flowforge/shared';

const logger = createLogger('flowforge-http');

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();

      if (typeof body === 'object' && body !== null && 'success' in body) {
        response.status(status).json(body);
        return;
      }

      const rawMessage =
        typeof body === 'string'
          ? body
          : typeof body === 'object' && body !== null && 'message' in body
            ? Array.isArray((body as { message: unknown }).message)
              ? (body as { message: string[] }).message.join('; ')
              : String((body as { message: unknown }).message)
            : exception.message;

      response.status(status).json({
        success: false,
        error: HttpStatus[status] ?? 'RequestError',
        message: rawMessage || 'Request failed',
      });
      return;
    }

    // Handle malformed PostgreSQL UUID / syntax errors cleanly (e.g. /tasks/12)
    const pgCode =
      typeof exception === 'object' && exception !== null
        ? ((exception as { code?: unknown }).code ??
          (exception as { cause?: { code?: unknown } }).cause?.code)
        : undefined;
    if (pgCode === '22P02') {
      response.status(HttpStatus.BAD_REQUEST).json({
        success: false,
        error: 'BadRequest',
        message: 'Invalid ID format.',
      });
      return;
    }

    logger.error({ err: exception }, 'Unhandled API exception');
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: 'InternalServerError',
      message: 'An unexpected server error occurred. Please try again.',
    });
  }
}

import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';
import type { Response } from 'express';

const STATUS_CODE_MAP: Record<number, string> = {
  401: 'UNAUTHENTICATED',
  404: 'NOT_FOUND',
  429: 'RATE_LIMITED',
};

function extractHttpMessage(payload: unknown, fallback: string): string {
  if (typeof payload === 'string') {
    return payload;
  }
  if (payload && typeof payload === 'object' && 'message' in payload) {
    const rawMessage = (payload as { message?: unknown }).message;
    if (Array.isArray(rawMessage) && rawMessage.length > 0) {
      return String(rawMessage[0]);
    }
    if (rawMessage !== undefined) {
      return String(rawMessage);
    }
  }
  return fallback;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();

      if (typeof payload === 'object' && payload !== null && 'code' in payload) {
        return response.status(status).json(payload);
      }

      const code = STATUS_CODE_MAP[status] ?? 'REQUEST_FAILED';
      const message =
        status === 429
          ? 'Too many attempts. Please wait a minute and try again.'
          : extractHttpMessage(payload, exception.message);

      return response.status(status).json({ code, message });
    }

    this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    Sentry.captureException(exception);
    return response.status(500).json({
      code: 'INTERNAL',
      message: 'Something went wrong on our side. Please try again.',
    });
  }
}

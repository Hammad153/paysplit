import { HttpException, HttpStatus } from '@nestjs/common';

/** Domain-level HTTP exception serialized as `{ code, message, fields }`. */
export class AppError extends HttpException {
  constructor(
    public readonly code: string,
    message: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    public readonly fields?: Record<string, string>,
  ) {
    super({ code, message, fields }, status);
  }
}

export function notFound(resource = 'Record'): AppError {
  return new AppError('NOT_FOUND', `${resource} not found`, HttpStatus.NOT_FOUND);
}

export function conflict(code: string, message: string): AppError {
  return new AppError(code, message, HttpStatus.CONFLICT);
}

export function forbidden(code: string, message: string): AppError {
  return new AppError(code, message, HttpStatus.FORBIDDEN);
}

import { HttpStatus, PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';
import { AppError } from './errors';

export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(input: unknown): T {
    const result = this.schema.safeParse(input);
    if (result.success) {
      return result.data;
    }

    const fieldErrors: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const fieldKey = issue.path.join('.') || '_';
      fieldErrors[fieldKey] ??= issue.message;
    }

    throw new AppError('VALIDATION_FAILED', 'Please check the highlighted fields.', HttpStatus.UNPROCESSABLE_ENTITY, fieldErrors);
  }
}

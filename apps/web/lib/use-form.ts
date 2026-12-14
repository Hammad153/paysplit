'use client';

import { useState } from 'react';
import type { z } from 'zod';
import { ApiError, errorMessage } from './api';

/**
 * Client-side form controller backed by a shared Zod schema.
 * Maps both client validation issues and server `ApiError.fields` onto fields.
 */
export function useForm<Schema extends z.ZodType>(schema: Schema) {
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit<Result>(
    rawValues: unknown,
    onValidSubmit: (validated: z.output<Schema>) => Promise<Result>,
  ): Promise<Result | undefined> {
    if (busy) {
      return undefined;
    }

    setError(null);
    const validation = schema.safeParse(rawValues);
    if (!validation.success) {
      const nextFieldErrors: Record<string, string> = {};
      for (const issue of validation.error.issues) {
        const key = String(issue.path[0] ?? '_');
        nextFieldErrors[key] ??= issue.message;
      }
      setFieldErrors(nextFieldErrors);
      setError('Please fix the highlighted fields.');
      return undefined;
    }

    setFieldErrors({});
    setBusy(true);
    try {
      return await onValidSubmit(validation.data);
    } catch (caught) {
      if (caught instanceof ApiError && caught.fields) {
        setFieldErrors(caught.fields);
      }
      setError(errorMessage(caught));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  function clearField(fieldName: string): void {
    if (!fieldErrors[fieldName]) {
      return;
    }
    setFieldErrors((previous) => {
      const { [fieldName]: _removed, ...remaining } = previous;
      return remaining;
    });
  }

  return { submit, fieldErrors, error, busy, setError, clearField };
}

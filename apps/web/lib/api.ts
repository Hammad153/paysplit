import type { ApiError as ApiErrorPayload } from '@paysplit/contracts';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

const OFFLINE_MESSAGE = 'We could not reach PaySplit. Check your connection and try again.';

function redirectUnauthenticated(): void {
  if (typeof window === 'undefined') {
    return;
  }
  const currentPath = window.location.pathname;
  if (currentPath.startsWith('/auth') || currentPath.startsWith('/admin/sign-in')) {
    return;
  }
  const returnTarget = encodeURIComponent(currentPath);
  window.location.href = currentPath.startsWith('/admin') ? '/admin/sign-in' : `/auth/sign-in?next=${returnTarget}`;
}

/** Same-origin request helper targeting `/api/*` with automatic CSRF header on mutations. */
export async function api<T = unknown>(
  endpoint: string,
  options: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  let response: Response;

  try {
    response = await fetch(`/api${endpoint}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(method !== 'GET' ? { 'X-Requested-With': 'paysplit' } : {}),
        ...options.headers,
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', OFFLINE_MESSAGE);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const rawText = await response.text();
  let parsedBody: unknown = null;

  try {
    parsedBody = rawText ? JSON.parse(rawText) : null;
  } catch {
    if (!response.ok) {
      throw new ApiError(response.status, 'BAD_RESPONSE', 'Something went wrong on our side. Please try again.');
    }
  }

  if (!response.ok) {
    const errorPayload = (parsedBody ?? {}) as Partial<ApiErrorPayload>;
    if (response.status === 401) {
      redirectUnauthenticated();
    }
    throw new ApiError(
      response.status,
      errorPayload.code ?? 'ERROR',
      errorPayload.message ?? 'Something went wrong. Please try again.',
      errorPayload.fields,
    );
  }

  return parsedBody as T;
}

export function fetcher<T>(endpoint: string): Promise<T> {
  return api<T>(endpoint);
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) {
    return error.message;
  }
  return 'Something went wrong. Please try again.';
}

export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

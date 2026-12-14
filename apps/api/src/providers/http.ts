import { ProviderError } from './ports';

const DEFAULT_TIMEOUT_MS = 15_000;

/** JSON fetch wrapper with timeout; treats network errors and 5xx responses as retryable. */
export async function callJson<T>(
  providerName: string,
  endpointUrl: string,
  options: RequestInit & { timeoutMs?: number } = {},
): Promise<{ status: number; body: T }> {
  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(endpointUrl, { ...options, signal: abortController.signal });
    const rawText = await response.text();

    let parsedBody: unknown = null;
    try {
      parsedBody = rawText ? JSON.parse(rawText) : null;
    } catch {
      throw new ProviderError(providerName, `Non-JSON response (${response.status})`, response.status >= 500);
    }

    if (response.status >= 500) {
      throw new ProviderError(providerName, `Server error ${response.status}`, true);
    }

    return { status: response.status, body: parsedBody as T };
  } catch (error) {
    if (error instanceof ProviderError) {
      throw error;
    }
    const reason = error instanceof Error ? error.message : 'Network error';
    throw new ProviderError(providerName, reason, true);
  } finally {
    clearTimeout(timeoutHandle);
  }
}

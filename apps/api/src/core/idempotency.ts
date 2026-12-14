import { EntityManager, IsNull } from 'typeorm';
import { AppError } from '../common/errors';
import { IdempotencyKey } from '../entities';

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9-]{8,100}$/;

/** Validates the `Idempotency-Key` header required on state-changing financial endpoints. */
export function requireIdempotencyKey(rawKey: string | undefined): string {
  if (!rawKey || !IDEMPOTENCY_KEY_PATTERN.test(rawKey)) {
    throw new AppError('IDEMPOTENCY_KEY_REQUIRED', 'Missing Idempotency-Key header.', 400);
  }
  return rawKey;
}

/**
 * Executes `operation` at most once per `(userId, idempotencyKey)` pair.
 * Claims the key before execution, replays stored responses on retry, and releases
 * the key if the operation throws before completion.
 */
export async function onceForKey<T extends Record<string, unknown>>(
  manager: EntityManager,
  userId: string,
  idempotencyKey: string,
  scope: string,
  operation: () => Promise<T>,
): Promise<T> {
  const normalizedRoute = scope.slice(0, 100);
  const keyRepo = manager.getRepository(IdempotencyKey);
  const priorRecord = await keyRepo.findOne({ where: { userId, key: idempotencyKey } });

  if (priorRecord && priorRecord.route !== normalizedRoute) {
    throw new AppError('IDEMPOTENCY_KEY_REUSED', 'This request key was already used for a different request.', 422);
  }
  if (priorRecord?.response) {
    return priorRecord.response as T;
  }
  if (priorRecord) {
    throw new AppError('IN_PROGRESS', 'This request is already being processed.', 409);
  }

  const claimResult = await manager
    .createQueryBuilder()
    .insert()
    .into(IdempotencyKey)
    .values({ userId, key: idempotencyKey, route: normalizedRoute })
    .orIgnore()
    .returning(['key'])
    .execute();

  if (!Array.isArray(claimResult.raw) || claimResult.raw.length === 0) {
    throw new AppError('IN_PROGRESS', 'This request is already being processed.', 409);
  }

  try {
    const result = await operation();
    await keyRepo.update({ userId, key: idempotencyKey }, { response: result as Record<string, unknown> as never });
    return result;
  } catch (error) {
    await keyRepo.delete({ userId, key: idempotencyKey, response: IsNull() });
    throw error;
  }
}

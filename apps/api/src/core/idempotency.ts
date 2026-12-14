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

/** How long an unfinished claim is treated as a request that is still running. Requests time out well before this. */
export const STALE_CLAIM_MS = 2 * 60_000;

/**
 * Executes `operation` at most once per `(userId, idempotencyKey)` pair.
 * Claims the key before execution, replays stored responses on retry, and releases
 * the key if the operation throws before completion.
 *
 * A claim with no stored response is "in progress" for STALE_CLAIM_MS. After that the request is assumed
 * to have died, but it is never simply re-run: `recover` must first look at the real state and return the
 * committed result if the operation actually completed. Only when it returns null (nothing was committed)
 * is the stale claim released so the operation can run once. Without `recover` a stale claim stays blocked.
 */
export async function onceForKey<T extends Record<string, unknown>>(
  manager: EntityManager,
  userId: string,
  idempotencyKey: string,
  scope: string,
  operation: () => Promise<T>,
  recover?: () => Promise<T | null>,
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
    const isStale = Date.now() - priorRecord.createdAt.getTime() > STALE_CLAIM_MS;
    if (!isStale || !recover) {
      throw new AppError('IN_PROGRESS', 'This request is already being processed.', 409);
    }
    const committed = await recover();
    if (committed) {
      await keyRepo.update({ userId, key: idempotencyKey }, { response: committed as Record<string, unknown> as never });
      return committed;
    }
    // Nothing was committed. Release the stale claim and fall through to claim it afresh. The age check is
    // in SQL so a claim a concurrent retry has just made (fresh, so not stale) is never deleted.
    await manager.query(
      `DELETE FROM idempotency_keys WHERE user_id = $1 AND key = $2 AND response IS NULL AND created_at < now() - ($3 || ' milliseconds')::interval`,
      [userId, idempotencyKey, String(STALE_CLAIM_MS)],
    );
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

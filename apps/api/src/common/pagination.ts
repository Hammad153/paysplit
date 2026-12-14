import type { Paginated } from '@paysplit/contracts';

export function paginate<T>(items: T[], total: number, page: number, pageSize: number): Paginated<T> {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return { items, total, page, pageSize, totalPages };
}

/** Escapes SQL LIKE wildcards so user-supplied search terms match literally. */
export function likeEscape(rawQuery: string): string {
  const escaped = rawQuery.replace(/[\\%_]/g, (token) => `\\${token}`);
  return `%${escaped}%`;
}

/** Normalizes TypeORM's raw Postgres query output into a typed row array. */
export function returnedRows<T = Record<string, any>>(queryResult: unknown): T[] {
  if (Array.isArray(queryResult) && queryResult.length === 2 && Array.isArray(queryResult[0]) && typeof queryResult[1] === 'number') {
    return queryResult[0] as T[];
  }
  return Array.isArray(queryResult) ? (queryResult as T[]) : [];
}

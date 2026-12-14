import { ValueTransformer } from 'typeorm';

/** Maps Postgres `bigint` strings to JS numbers (safe for integer kobo amounts). */
export const bigintToNumber: ValueTransformer = {
  to: (value: number | null | undefined) => value,
  from: (raw: string | null) => (raw === null || raw === undefined ? raw : Number(raw)),
};

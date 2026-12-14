// Recreates the throwaway database used by the browser tests (never the dev or test databases).
import pg from 'pg';

const ADMIN_URL = process.env.E2E_PG_ADMIN_URL ?? 'postgres://paysplit:paysplit@localhost:55440/postgres';
const DB = 'paysplit_browser';

const client = new pg.Client({ connectionString: ADMIN_URL });
await client.connect();
await client.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
await client.query(`CREATE DATABASE ${DB}`);
await client.end();
console.log(`${DB} ready`);

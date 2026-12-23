import type { PgDatabase } from 'drizzle-orm/pg-core';
import {
  drizzle,
  type PostgresJsDatabase,
  type PostgresJsQueryResultHKT,
} from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as authSchema from './auth-schema';
import * as jobsSchema from './jobs-schema';
import * as catalogSchema from './schema';
import * as uploadsSchema from './uploads-schema';

const schema = { ...catalogSchema, ...authSchema, ...jobsSchema, ...uploadsSchema };

/** The connection or an open transaction: the class both extend. */
export type Database = PgDatabase<PostgresJsQueryResultHKT, typeof schema>;

/** The pooled connection itself, never a transaction. */
export type DatabaseConnection = PostgresJsDatabase<typeof schema>;

export interface DatabaseHandle {
  db: DatabaseConnection;
  close: () => Promise<void>;
}

/** Opens a pooled connection. Credentials come only from the URL; nothing is logged. */
export function openDatabase(url: string, options: { max?: number } = {}): DatabaseHandle {
  const client = postgres(url, { max: options.max ?? 10, onnotice: () => undefined });
  return {
    db: drizzle(client, { schema }),
    close: () => client.end({ timeout: 5 }),
  };
}

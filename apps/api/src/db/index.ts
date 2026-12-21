import path from 'node:path';
import fs from 'node:fs';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

export type AppDatabase =
  | PgliteDatabase<typeof schema>
  | NodePgDatabase<typeof schema>;

export interface DatabaseContext {
  db: AppDatabase;
  execRaw: (sqlText: string) => Promise<void>;
  close: () => Promise<void>;
  mode: 'postgres' | 'pglite';
}

let singleton: DatabaseContext | null = null;

export async function createDatabaseContext(options?: {
  databaseUrl?: string;
  pgliteDir?: string;
}): Promise<DatabaseContext> {
  const databaseUrl = options?.pgliteDir
    ? undefined
    : (options?.databaseUrl ?? process.env.DATABASE_URL);

  if (databaseUrl && databaseUrl.trim().length > 0) {
    const isRemoteSsl =
      databaseUrl.includes('supabase.co') ||
      databaseUrl.includes('supabase.com') ||
      databaseUrl.includes('sslmode=require') ||
      process.env.DB_SSL === 'true';
    const pool = new pg.Pool({
      connectionString: databaseUrl,
      ssl: isRemoteSsl ? { rejectUnauthorized: false } : undefined,
      max: process.env.VERCEL ? 5 : 10,
    });
    const db = drizzlePg(pool, { schema });
    return {
      db,
      mode: 'postgres',
      execRaw: async (sqlText: string) => {
        await pool.query(sqlText);
      },
      close: async () => {
        await pool.end();
      },
    };
  }

  const [{ PGlite }, { drizzle: drizzlePglite }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('drizzle-orm/pglite'),
  ]);

  const defaultPgliteDir = process.env.VERCEL
    ? '/tmp/proflux-pglite'
    : path.resolve(process.cwd(), 'data', 'pglite');
  const targetDir = options?.pgliteDir ?? process.env.PGLITE_DIR ?? defaultPgliteDir;
  if (targetDir !== 'memory://') {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  const client = targetDir === 'memory://' ? new PGlite() : new PGlite(targetDir);
  await client.waitReady;
  const db = drizzlePglite(client, { schema });

  return {
    db,
    mode: 'pglite',
    execRaw: async (sqlText: string) => {
      await client.exec(sqlText);
    },
    close: async () => {
      await client.close();
    },
  };
}

export async function getDatabaseContext(): Promise<DatabaseContext> {
  if (!singleton) {
    singleton = await createDatabaseContext();
  }
  return singleton;
}

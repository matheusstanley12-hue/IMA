import fs from 'node:fs';
import path from 'node:path';
import { getDatabaseContext } from './index.js';
import { runMigrations } from './migrations.js';

const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

async function main() {
  const ctx = await getDatabaseContext();
  await runMigrations(ctx);
  console.log(`[Proflux DB] Migrations applied successfully (${ctx.mode}).`);
  await ctx.close();
}

main().catch((err) => {
  console.error('[Proflux DB] Migration failed:', err);
  process.exit(1);
});

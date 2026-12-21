import fs from 'node:fs';
import path from 'node:path';
import { getDatabaseContext } from './db/index.js';
import { buildApp } from './app.js';

const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

async function start() {
  const dbCtx = await getDatabaseContext();
  const app = await buildApp(dbCtx);

  const port = Number(process.env.PORT ?? 4000);
  const host = process.env.HOST ?? '0.0.0.0';

  await app.listen({ port, host });
  console.log(`[Proflux API] Listening on http://${host}:${port} (DB: ${dbCtx.mode})`);
  console.log(`[Proflux API] Swagger UI available at http://localhost:${port}/docs`);
}

start().catch((err) => {
  console.error('[Proflux API] Fatal startup error:', err);
  process.exit(1);
});

import { getDatabaseContext } from './db/index.js';
import { buildApp } from './app.js';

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

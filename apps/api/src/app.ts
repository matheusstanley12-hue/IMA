import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { DatabaseContext } from './db/index.js';
import { runMigrations } from './db/migrations.js';
import { bootstrapSystemDefaults } from './db/seed.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerHierarchyRoutes } from './routes/hierarchy.js';
import { registerFormRoutes } from './routes/forms.js';
import { registerWorkOrderRoutes } from './routes/work-orders.js';
import { registerActivityRoutes } from './routes/activities.js';
import { registerAnalyticsRoutes } from './routes/analytics.js';
import { registerAlertRoutes } from './routes/alerts.js';
import { registerCommercialRoutes } from './routes/commercial.js';
import { registerReportRoutes } from './routes/reports.js';
import { registerPortalRoutes } from './routes/portal.js';
import { registerExecutiveDashboardRoutes } from './routes/executive-dashboard.js';

export async function buildApp(dbCtx: DatabaseContext): Promise<FastifyInstance> {
  await runMigrations(dbCtx);
  await bootstrapSystemDefaults(dbCtx);

  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
    bodyLimit: 25 * 1024 * 1024, // 25MB for base64 photos/signatures from offline sync
  });

  await app.register(cors, {
    origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : true,
    credentials: true,
  });

  await app.register(jwt, {
    secret: process.env.JWT_SECRET ?? 'proflux-dev-secret-change-in-production-2026',
  });

  await app.register(multipart, {
    limits: { fileSize: 20 * 1024 * 1024 },
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Proflux Tecnologia — API de Gestão Industrial',
        description:
          'API corporativa para gestão de inspeções, confiabilidade, parque instalado, ordens de serviço, sincronização offline, relatórios PDF e inteligência comercial.',
        version: '1.0.0',
      },
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          },
        },
      },
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
  });

  app.get('/api/health', async () => ({
    status: 'ok',
    service: 'proflux-api',
    databaseMode: dbCtx.mode,
    timestamp: new Date().toISOString(),
  }));

  await registerAuthRoutes(app, dbCtx.db);
  await registerHierarchyRoutes(app, dbCtx.db);
  await registerFormRoutes(app, dbCtx.db);
  await registerWorkOrderRoutes(app, dbCtx.db);
  await registerActivityRoutes(app, dbCtx.db);
  await registerAnalyticsRoutes(app, dbCtx.db);
  await registerAlertRoutes(app, dbCtx.db);
  await registerCommercialRoutes(app, dbCtx.db);
  await registerReportRoutes(app, dbCtx.db);
  await registerPortalRoutes(app, dbCtx.db);
  await registerExecutiveDashboardRoutes(app, dbCtx.db);

  return app;
}

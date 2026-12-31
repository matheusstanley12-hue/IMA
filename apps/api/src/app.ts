import fs from 'node:fs';
import path from 'node:path';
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
import { registerOperationsMapRoutes } from './routes/operations-map.js';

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

  // Safe authenticated download endpoint for locally stored media/attachments
  app.get('/api/uploads/:fileName', async (request, reply) => {
    try {
      await request.jwtVerify();
    } catch {
      return reply.code(401).send({ error: 'Não autenticado.' });
    }
    const { fileName } = request.params as { fileName: string };
    const safeName = path.basename(fileName || '');
    if (!safeName || safeName !== fileName || safeName.includes('..')) {
      return reply.code(400).send({ error: 'Nome de arquivo inválido.' });
    }
    const uploadDir = process.env.VERCEL
      ? '/tmp/proflux-uploads'
      : process.env.UPLOAD_DIR
        ? path.resolve(process.cwd(), process.env.UPLOAD_DIR)
        : path.resolve(process.cwd(), 'uploads');
    const resolvedBase = path.resolve(uploadDir);
    const target = path.resolve(uploadDir, safeName);
    if (!target.startsWith(resolvedBase + path.sep) || !fs.existsSync(target)) {
      return reply.code(404).send({ error: 'Arquivo não encontrado.' });
    }
    const ext = path.extname(safeName).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.pdf': 'application/pdf',
    };
    return reply
      .header('Content-Type', mimeMap[ext] ?? 'application/octet-stream')
      .header('X-Content-Type-Options', 'nosniff')
      .send(fs.readFileSync(target));
  });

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
  await registerOperationsMapRoutes(app, dbCtx.db);

  return app;
}

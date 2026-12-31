import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { DatabaseContext } from './db/index.js';
import { runMigrations } from './db/migrations.js';
import { activityMedia, fieldActivities, technicalReports } from './db/schema.js';
import { bootstrapSystemDefaults } from './db/seed.js';
import {
  authenticate,
  bindAuthDatabase,
  canAccessScope,
  resolveUserScope,
} from './middleware/auth.js';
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

let ephemeralJwtSecret: string | null = null;
function resolveJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  if (!ephemeralJwtSecret) {
    ephemeralJwtSecret = crypto.randomBytes(48).toString('hex');
    if (process.env.NODE_ENV !== 'test') {
      console.error(
        '[SECURITY WARNING] JWT_SECRET ausente ou curto (<16 chars). Usando segredo CSPRNG efêmero — configure JWT_SECRET (>=32 chars) em produção!'
      );
    }
  }
  return ephemeralJwtSecret;
}

export async function buildApp(dbCtx: DatabaseContext): Promise<FastifyInstance> {
  await runMigrations(dbCtx);
  await bootstrapSystemDefaults(dbCtx);
  bindAuthDatabase(dbCtx.db);

  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
    bodyLimit: 25 * 1024 * 1024, // 25MB for base64 photos/signatures from offline sync
    trustProxy: isProd,
  });

  // Global defensive security headers
  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'SAMEORIGIN');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header('X-XSS-Protection', '0');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    if (isProd) {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (request.url.startsWith('/api/')) {
      reply.header('Cache-Control', 'no-store');
    }
    return payload;
  });

  const allowedOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  await app.register(cors, {
    origin: (origin, cb) => {
      // Allow same-origin / non-browser requests (native APK, curl, SSR)
      if (!origin) return cb(null, true);
      if (allowedOrigins.includes(origin)) return cb(null, true);
      if (!isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        return cb(null, true);
      }
      return cb(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  await app.register(jwt, {
    secret: resolveJwtSecret(),
    sign: { algorithm: 'HS256' },
    verify: { algorithms: ['HS256'] },
  });

  await app.register(multipart, {
    limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  });

  const enableSwagger = !isProd || process.env.ENABLE_SWAGGER === 'true';
  if (enableSwagger) {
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
  }

  // Safe error handler that hides internal stack traces in production
  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown }, _request, reply) => {
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    if (status >= 500 && process.env.NODE_ENV !== 'test') {
      app.log.error(err);
    }
    return reply.code(status).send({
      error: status >= 500 ? 'Erro interno do servidor.' : err.message || 'Requisição inválida.',
    });
  });

  app.get('/api/health', async () => ({
    status: 'ok',
    service: 'proflux-api',
    timestamp: new Date().toISOString(),
  }));

  // Safe authenticated & tenant-scoped download endpoint for locally stored media/attachments
  app.get('/api/uploads/:fileName', { preHandler: [authenticate] }, async (request, reply) => {
    const { fileName } = request.params as { fileName: string };
    const safeName = path.basename(fileName || '');
    if (
      !safeName ||
      safeName !== fileName ||
      safeName.includes('..') ||
      !/^[a-zA-Z0-9._-]+$/.test(safeName)
    ) {
      return reply.code(400).send({ error: 'Nome de arquivo inválido.' });
    }

    // Tenant & RBAC authorization: verify ownership through activityMedia -> fieldActivities
    const [mediaRow] = await dbCtx.db
      .select()
      .from(activityMedia)
      .where(eq(activityMedia.storagePath, `/uploads/${safeName}`));
    if (!mediaRow) {
      return reply.code(404).send({ error: 'Arquivo não encontrado.' });
    }
    const [act] = await dbCtx.db
      .select()
      .from(fieldActivities)
      .where(eq(fieldActivities.id, mediaRow.activityId));
    if (!act) {
      return reply.code(404).send({ error: 'Arquivo não encontrado.' });
    }
    const scope = await resolveUserScope(dbCtx.db, request.user);
    if (
      !canAccessScope(scope, {
        clientId: act.clientId,
        unitId: act.unitId,
        areaId: act.areaId,
        equipmentId: act.equipmentId,
      })
    ) {
      return reply.code(403).send({ error: 'Acesso negado a este arquivo.' });
    }
    if (request.user.role === 'INSPECTOR' && act.executorUserId !== request.user.id) {
      return reply.code(403).send({ error: 'Acesso restrito aos próprios registros.' });
    }
    if (request.user.role === 'CLIENT') {
      const [rep] = await dbCtx.db
        .select({ approvalStatus: technicalReports.approvalStatus })
        .from(technicalReports)
        .where(eq(technicalReports.activityId, act.id));
      if (!rep || rep.approvalStatus !== 'PUBLICADO') {
        return reply.code(403).send({ error: 'Arquivo ainda não publicado para o portal.' });
      }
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
    const isKnownMime = Boolean(mimeMap[ext]);
    return reply
      .header('Content-Type', mimeMap[ext] ?? 'application/octet-stream')
      .header('Content-Disposition', isKnownMime ? `inline; filename="${safeName}"` : `attachment; filename="${safeName}"`)
      .header('Content-Security-Policy', "sandbox; default-src 'none'")
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, no-store')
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

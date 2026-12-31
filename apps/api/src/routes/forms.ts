import type { FastifyInstance } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import { createFormTemplateSchema, formFieldSchema } from '@proflux/shared';
import { z } from 'zod';
import type { AppDatabase } from '../db/index.js';
import { formTemplates, formTemplateVersions } from '../db/schema.js';
import { requirePermission } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { isValidUuid } from '../utils/validation.js';

export async function registerFormRoutes(app: FastifyInstance, db: AppDatabase) {
  app.get(
    '/api/forms',
    { preHandler: [requirePermission('forms:read')] },
    async () => {
      const templates = await db
        .select()
        .from(formTemplates)
        .orderBy(formTemplates.activityType, formTemplates.name);
      const versions = await db
        .select()
        .from(formTemplateVersions)
        .orderBy(desc(formTemplateVersions.version));

      const versionsByTemplate = new Map<string, typeof versions>();
      for (const v of versions) {
        const arr = versionsByTemplate.get(v.templateId) ?? [];
        arr.push(v);
        versionsByTemplate.set(v.templateId, arr);
      }

      return {
        items: templates.map((t) => {
          const tVersions = versionsByTemplate.get(t.id) ?? [];
          const activeVer = tVersions.find((v) => v.version === t.activeVersion) ?? tVersions[0];
          return {
            ...t,
            fields: activeVer?.fieldsJson ?? [],
            versions: tVersions,
          };
        }),
      };
    }
  );

  app.post(
    '/api/forms',
    { preHandler: [requirePermission('forms:manage')] },
    async (request, reply) => {
      const parsed = createFormTemplateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }
      const existing = await db
        .select()
        .from(formTemplates)
        .where(eq(formTemplates.code, parsed.data.code));
      if (existing.length > 0) {
        return reply.code(409).send({ error: 'Código de formulário já existente.' });
      }

      const [tpl] = await db
        .insert(formTemplates)
        .values({
          code: parsed.data.code,
          name: parsed.data.name,
          activityType: parsed.data.activityType,
          description: parsed.data.description ?? null,
          activeVersion: 1,
          active: true,
          createdByUserId: request.user.id,
        })
        .returning();

      const [ver] = await db
        .insert(formTemplateVersions)
        .values({
          templateId: tpl.id,
          version: 1,
          fieldsJson: parsed.data.fields,
          createdByUserId: request.user.id,
        })
        .returning();

      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'CREATE_FORM_TEMPLATE',
        entityType: 'FORM_TEMPLATE',
        entityId: tpl.id,
        after: { tpl, version: ver.version },
        ipAddress: request.ip,
      });

      return reply.code(201).send({ ...tpl, fields: ver.fieldsJson, versions: [ver] });
    }
  );

  app.post(
    '/api/forms/:id/versions',
    { preHandler: [requirePermission('forms:manage')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de formulário inválido.' });
      const parsed = z.object({ fields: z.array(formFieldSchema).min(1) }).safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Campos inválidos', details: parsed.error.flatten() });
      }

      const [tpl] = await db.select().from(formTemplates).where(eq(formTemplates.id, id));
      if (!tpl) return reply.code(404).send({ error: 'Formulário não encontrado.' });

      const nextVersion = tpl.activeVersion + 1;
      const [ver] = await db
        .insert(formTemplateVersions)
        .values({
          templateId: tpl.id,
          version: nextVersion,
          fieldsJson: parsed.data.fields,
          createdByUserId: request.user.id,
        })
        .returning();

      await db
        .update(formTemplates)
        .set({ activeVersion: nextVersion, updatedAt: new Date() })
        .where(eq(formTemplates.id, tpl.id));

      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'PUBLISH_FORM_VERSION',
        entityType: 'FORM_TEMPLATE',
        entityId: tpl.id,
        after: { version: nextVersion },
        ipAddress: request.ip,
      });

      return reply.code(201).send(ver);
    }
  );
}

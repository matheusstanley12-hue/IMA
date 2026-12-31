import type { FastifyInstance } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import { createUserSchema, loginSchema, USER_ROLES, type UserRole } from '@proflux/shared';
import type { AppDatabase } from '../db/index.js';
import { auditLogs, clients, userScopes, users } from '../db/schema.js';
import { authenticate, requirePermission, validateHierarchyChain } from '../middleware/auth.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import { writeAuditLog } from '../utils/audit.js';
import { isValidUuid } from '../utils/validation.js';

export async function registerAuthRoutes(app: FastifyInstance, db: AppDatabase) {
  app.post('/api/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
    }

    const emailNormalized = parsed.data.email.trim().toLowerCase();
    const [user] = await db.select().from(users).where(eq(users.email, emailNormalized));

    if (!user || !user.active || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return reply.code(401).send({ error: 'Credenciais inválidas ou usuário inativo.' });
    }

    const payload = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role as UserRole,
      clientId: user.clientId ?? null,
    };

    const token = app.jwt.sign(payload, { expiresIn: '12h' });

    await writeAuditLog(db, {
      userId: user.id,
      userRole: user.role,
      action: 'LOGIN',
      entityType: 'USER',
      entityId: user.id,
      clientId: user.clientId,
      ipAddress: request.ip,
    });

    return reply.send({ token, user: payload });
  });

  app.get('/api/auth/me', { preHandler: [authenticate] }, async (request) => {
    const scopes = await db
      .select()
      .from(userScopes)
      .where(eq(userScopes.userId, request.user.id));
    return { user: request.user, scopes };
  });

  app.get(
    '/api/users',
    { preHandler: [requirePermission('users:manage')] },
    async () => {
      const list = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          clientId: users.clientId,
          phone: users.phone,
          active: users.active,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt));

      const allScopes = await db.select().from(userScopes);
      const scopesByUser = new Map<string, typeof allScopes>();
      for (const s of allScopes) {
        const arr = scopesByUser.get(s.userId) ?? [];
        arr.push(s);
        scopesByUser.set(s.userId, arr);
      }

      return {
        items: list.map((u) => ({
          ...u,
          scopes: scopesByUser.get(u.id) ?? [],
        })),
      };
    }
  );

  app.post(
    '/api/users',
    { preHandler: [requirePermission('users:manage')] },
    async (request, reply) => {
      const parsed = createUserSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }

      if (parsed.data.role === 'CLIENT' && !parsed.data.clientId) {
        return reply.code(400).send({
          error: 'Usuários com perfil CLIENT devem estar vinculados a um cliente específico.',
        });
      }
      if (parsed.data.clientId) {
        const [cl] = await db.select({ id: clients.id }).from(clients).where(eq(clients.id, parsed.data.clientId));
        if (!cl) return reply.code(400).send({ error: 'Cliente vinculado não encontrado.' });
      }

      const emailNormalized = parsed.data.email.trim().toLowerCase();
      const existing = await db.select().from(users).where(eq(users.email, emailNormalized));
      if (existing.length > 0) {
        return reply.code(409).send({ error: 'E-mail já cadastrado no sistema.' });
      }

      const [inserted] = await db
        .insert(users)
        .values({
          name: parsed.data.name,
          email: emailNormalized,
          passwordHash: hashPassword(parsed.data.password),
          role: parsed.data.role,
          clientId: parsed.data.clientId ?? null,
          phone: parsed.data.phone ?? null,
          active: parsed.data.active,
        })
        .returning();

      const created = {
        id: inserted.id,
        name: inserted.name,
        email: inserted.email,
        role: inserted.role,
        clientId: inserted.clientId,
        phone: inserted.phone,
        active: inserted.active,
        createdAt: inserted.createdAt,
      };

      if (parsed.data.scopes && parsed.data.scopes.length > 0) {
        await db.insert(userScopes).values(
          parsed.data.scopes.map((sc) => ({
            userId: created.id,
            clientId: sc.clientId,
            unitId: sc.unitId ?? null,
            areaId: sc.areaId ?? null,
            equipmentId: sc.equipmentId ?? null,
          }))
        );
      }

      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'CREATE_USER',
        entityType: 'USER',
        entityId: created.id,
        clientId: created.clientId,
        after: { id: created.id, email: created.email, role: created.role },
        ipAddress: request.ip,
      });

      return reply.code(201).send(created);
    }
  );

  app.patch(
    '/api/users/:id',
    { preHandler: [requirePermission('users:manage')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de usuário inválido.' });
      const body = request.body as {
        name?: string;
        role?: string;
        active?: boolean;
        password?: string;
        phone?: string | null;
        clientId?: string | null;
      };
      const [existing] = await db.select().from(users).where(eq(users.id, id));
      if (!existing) return reply.code(404).send({ error: 'Usuário não encontrado.' });

      if (body.active === false && id === request.user.id) {
        return reply.code(400).send({ error: 'Você não pode desativar o próprio usuário.' });
      }
      if (body.role !== undefined && !(USER_ROLES as readonly string[]).includes(body.role)) {
        return reply.code(400).send({ error: 'Perfil de acesso inválido.' });
      }
      const nextRole = body.role ?? existing.role;
      const nextClientId = body.clientId !== undefined ? body.clientId : existing.clientId;
      if (nextRole === 'CLIENT' && !nextClientId) {
        return reply.code(400).send({
          error: 'Usuários com perfil CLIENT devem estar vinculados a um cliente específico.',
        });
      }
      if (nextClientId) {
        if (!isValidUuid(nextClientId)) {
          return reply.code(400).send({ error: 'Identificador de cliente inválido.' });
        }
        const [cl] = await db.select({ id: clients.id }).from(clients).where(eq(clients.id, nextClientId));
        if (!cl) return reply.code(400).send({ error: 'Cliente vinculado não encontrado.' });
      }
      if (body.password !== undefined && body.password.length > 0 && body.password.length < 8) {
        return reply.code(400).send({ error: 'A nova senha deve ter no mínimo 8 caracteres.' });
      }

      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (typeof body.name === 'string' && body.name.trim().length >= 2) updates.name = body.name.trim();
      if (typeof body.role === 'string') updates.role = body.role;
      if (typeof body.active === 'boolean') updates.active = body.active;
      if (body.phone !== undefined) updates.phone = body.phone ? String(body.phone).trim().slice(0, 30) : null;
      if (body.clientId !== undefined) updates.clientId = body.clientId;
      if (typeof body.password === 'string' && body.password.length >= 8) {
        updates.passwordHash = hashPassword(body.password);
      }

      const [updated] = await db.update(users).set(updates).where(eq(users.id, id)).returning();
      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'UPDATE_USER',
        entityType: 'USER',
        entityId: id,
        before: { role: existing.role, active: existing.active },
        after: { role: updated.role, active: updated.active },
        ipAddress: request.ip,
      });

      return reply.send({
        id: updated.id,
        name: updated.name,
        email: updated.email,
        role: updated.role,
        clientId: updated.clientId,
        phone: updated.phone,
        active: updated.active,
      });
    }
  );

  app.get(
    '/api/users/executors',
    { preHandler: [authenticate] },
    async (request, reply) => {
      if (request.user.role === 'CLIENT') {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }
      const list = await db
        .select({
          id: users.id,
          name: users.name,
          role: users.role,
          active: users.active,
        })
        .from(users)
        .orderBy(users.name);
      return {
        items: list.filter((u) => u.active && u.role !== 'CLIENT'),
      };
    }
  );

  app.put(
    '/api/users/:id/scopes',
    { preHandler: [requirePermission('users:manage')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de usuário inválido.' });
      const [targetUser] = await db.select({ id: users.id }).from(users).where(eq(users.id, id));
      if (!targetUser) return reply.code(404).send({ error: 'Usuário não encontrado.' });
      const body = request.body as {
        scopes?: Array<{
          clientId: string;
          unitId?: string | null;
          areaId?: string | null;
          equipmentId?: string | null;
        }>;
      };
      if (!Array.isArray(body?.scopes)) {
        return reply.code(400).send({ error: 'Campo "scopes" deve ser uma lista.' });
      }
      for (const sc of body.scopes) {
        const check = await validateHierarchyChain(db, {
          clientId: sc.clientId,
          unitId: sc.unitId ?? undefined,
          areaId: sc.areaId ?? undefined,
          equipmentId: sc.equipmentId ?? undefined,
        });
        if (!check.ok) return reply.code(400).send({ error: check.error ?? 'Escopo inválido.' });
      }
      await db.delete(userScopes).where(eq(userScopes.userId, id));
      if (body.scopes.length > 0) {
        await db.insert(userScopes).values(
          body.scopes.map((sc) => ({
            userId: id,
            clientId: sc.clientId,
            unitId: sc.unitId ?? null,
            areaId: sc.areaId ?? null,
            equipmentId: sc.equipmentId ?? null,
          }))
        );
      }
      const updated = await db.select().from(userScopes).where(eq(userScopes.userId, id));
      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'UPDATE_USER_SCOPES',
        entityType: 'USER',
        entityId: id,
        after: updated,
        ipAddress: request.ip,
      });
      return reply.send({ scopes: updated });
    }
  );

  app.get(
    '/api/audit-logs',
    { preHandler: [requirePermission('audit:read')] },
    async (request) => {
      const q = request.query as { limit?: string };
      const limit = Math.min(200, Math.max(1, Number(q.limit ?? 50)));
      const logs = await db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(limit);
      return { items: logs };
    }
  );
}

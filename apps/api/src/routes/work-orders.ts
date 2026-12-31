import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { createWorkOrderSchema, WORK_ORDER_STATUSES } from '@proflux/shared';
import type { AppDatabase } from '../db/index.js';
import { clients, equipments, operationalUnits, tags, workOrderHistory, workOrders } from '../db/schema.js';
import {
  canAccessClient,
  canAccessScope,
  requirePermission,
  resolveUserScope,
  validateHierarchyChain,
} from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { isValidUuid } from '../utils/validation.js';

export async function generateOrderNumber(db: AppDatabase): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `OS-${year}-`;
  const existing = await db.select({ orderNumber: workOrders.orderNumber }).from(workOrders);
  let maxSeq = 0;
  for (const row of existing) {
    if (row.orderNumber.startsWith(prefix)) {
      const n = parseInt(row.orderNumber.slice(prefix.length), 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(5, '0')}`;
}

export async function registerWorkOrderRoutes(app: FastifyInstance, db: AppDatabase) {
  app.get(
    '/api/work-orders',
    { preHandler: [requirePermission('work_orders:read')] },
    async (request, reply) => {
      const q = request.query as {
        clientId?: string;
        unitId?: string;
        status?: string;
        priority?: string;
      };
      if (q.clientId && !isValidUuid(q.clientId)) {
        return reply.code(400).send({ error: 'Identificador de cliente inválido.' });
      }
      if (q.unitId && !isValidUuid(q.unitId)) {
        return reply.code(400).send({ error: 'Identificador de unidade inválido.' });
      }
      const scope = await resolveUserScope(db, request.user);
      if (q.clientId && !canAccessClient(scope, q.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado a este cliente.' });
      }

      const conditions = [];
      if (q.clientId) conditions.push(eq(workOrders.clientId, q.clientId));
      else if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) return { items: [] };
        conditions.push(inArray(workOrders.clientId, scope.clientIds));
      }
      if (q.unitId) {
        if (!scope.unrestricted && scope.unitIds.length > 0 && !scope.unitIds.includes(q.unitId)) {
          return reply.code(403).send({ error: 'Acesso negado a esta unidade.' });
        }
        conditions.push(eq(workOrders.unitId, q.unitId));
      } else if (!scope.unrestricted && scope.unitIds.length > 0) {
        conditions.push(inArray(workOrders.unitId, scope.unitIds));
      }
      if (q.status) conditions.push(eq(workOrders.status, q.status));
      if (q.priority) conditions.push(eq(workOrders.priority, q.priority));

      const items =
        conditions.length > 0
          ? await db
              .select()
              .from(workOrders)
              .where(and(...conditions))
              .orderBy(desc(workOrders.createdAt))
          : await db.select().from(workOrders).orderBy(desc(workOrders.createdAt));

      const [clientList, unitList, tagList, eqList] = await Promise.all([
        db.select({ id: clients.id, tradeName: clients.tradeName }).from(clients),
        db.select({ id: operationalUnits.id, name: operationalUnits.name }).from(operationalUnits),
        db.select({ id: tags.id, code: tags.code }).from(tags),
        db.select({ id: equipments.id, model: equipments.model }).from(equipments),
      ]);
      const clientMap = new Map(clientList.map((c) => [c.id, c.tradeName]));
      const unitMap = new Map(unitList.map((u) => [u.id, u.name]));
      const tagMap = new Map(tagList.map((t) => [t.id, t.code]));
      const eqMap = new Map(eqList.map((e) => [e.id, e.model]));

      return {
        items: items.map((wo) => ({
          ...wo,
          clientName: clientMap.get(wo.clientId) ?? '-',
          unitName: unitMap.get(wo.unitId) ?? '-',
          tagCode: tagMap.get(wo.tagId) ?? '-',
          equipmentModel: wo.equipmentId ? eqMap.get(wo.equipmentId) ?? '-' : null,
        })),
      };
    }
  );

  app.post(
    '/api/work-orders',
    { preHandler: [requirePermission('work_orders:write')] },
    async (request, reply) => {
      const parsed = createWorkOrderSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }

      const check = await validateHierarchyChain(db, {
        clientId: parsed.data.clientId,
        unitId: parsed.data.unitId,
        areaId: parsed.data.areaId,
        tagId: parsed.data.tagId,
        equipmentId: parsed.data.equipmentId ?? undefined,
      });
      if (!check.ok || !check.resolved) {
        return reply.code(400).send({ error: check.error });
      }

      const scope = await resolveUserScope(db, request.user);
      if (
        !canAccessScope(scope, {
          clientId: check.resolved.clientId,
          unitId: check.resolved.unitId,
          areaId: check.resolved.areaId,
          equipmentId: check.resolved.equipmentId,
        })
      ) {
        return reply.code(403).send({ error: 'Sem permissão para criar OS neste escopo.' });
      }

      const orderNumber = await generateOrderNumber(db);
      const [created] = await db
        .insert(workOrders)
        .values({
          orderNumber,
          clientWorkOrderRef: parsed.data.clientWorkOrderRef ?? null,
          clientId: parsed.data.clientId,
          unitId: parsed.data.unitId,
          areaId: parsed.data.areaId,
          tagId: parsed.data.tagId,
          equipmentId: parsed.data.equipmentId ?? null,
          createdByUserId: request.user.id,
          assignedToUserId: parsed.data.assignedToUserId ?? null,
          teamMembersJson: parsed.data.teamMembers,
          priority: parsed.data.priority,
          activityType: parsed.data.activityType,
          description: parsed.data.description,
          scheduledDate: parsed.data.scheduledDate ? new Date(parsed.data.scheduledDate) : null,
          estimatedMinutes: parsed.data.estimatedMinutes ?? null,
          status:
            parsed.data.scheduledDate && parsed.data.status === 'ABERTA'
              ? 'PROGRAMADA'
              : parsed.data.status,
          openedFromField: parsed.data.openedFromField || request.user.role === 'INSPECTOR',
        })
        .returning();

      await db.insert(workOrderHistory).values({
        workOrderId: created.id,
        changedByUserId: request.user.id,
        fromStatus: null,
        toStatus: created.status,
        notes: created.openedFromField
          ? 'Ordem de serviço aberta em campo.'
          : 'Ordem de serviço criada pelo gestor.',
      });

      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'CREATE_WORK_ORDER',
        entityType: 'WORK_ORDER',
        entityId: created.id,
        clientId: created.clientId,
        after: created,
        ipAddress: request.ip,
      });

      return reply.code(201).send(created);
    }
  );

  app.patch(
    '/api/work-orders/:id/status',
    { preHandler: [requirePermission('work_orders:write')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de OS inválido.' });
      const parsed = z
        .object({
          status: z.enum(WORK_ORDER_STATUSES),
          actualMinutes: z.number().int().positive().nullable().optional(),
          conclusionReport: z.string().max(4000).nullable().optional(),
          notes: z.string().max(1000).nullable().optional(),
        })
        .safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }

      const [existing] = await db.select().from(workOrders).where(eq(workOrders.id, id));
      if (!existing) return reply.code(404).send({ error: 'Ordem de serviço não encontrada.' });

      const scope = await resolveUserScope(db, request.user);
      if (
        !canAccessScope(scope, {
          clientId: existing.clientId,
          unitId: existing.unitId,
          areaId: existing.areaId,
          equipmentId: existing.equipmentId,
        })
      ) {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }

      const now = new Date();
      let computedActualMinutes = parsed.data.actualMinutes ?? existing.actualMinutes;
      if (parsed.data.status === 'CONCLUIDA' && !computedActualMinutes && existing.startedAt) {
        computedActualMinutes = Math.max(
          1,
          Math.round((now.getTime() - existing.startedAt.getTime()) / 60000)
        );
      }

      const [updated] = await db
        .update(workOrders)
        .set({
          status: parsed.data.status,
          actualMinutes: computedActualMinutes,
          conclusionReport: parsed.data.conclusionReport ?? existing.conclusionReport,
          startedAt:
            parsed.data.status === 'EM_EXECUCAO' && !existing.startedAt ? now : existing.startedAt,
          completedAt:
            parsed.data.status === 'CONCLUIDA'
              ? (existing.completedAt ?? now)
              : existing.completedAt,
          updatedAt: now,
        })
        .where(eq(workOrders.id, id))
        .returning();

      await db.insert(workOrderHistory).values({
        workOrderId: id,
        changedByUserId: request.user.id,
        fromStatus: existing.status,
        toStatus: parsed.data.status,
        notes: parsed.data.notes ?? null,
      });

      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'UPDATE_WORK_ORDER_STATUS',
        entityType: 'WORK_ORDER',
        entityId: id,
        clientId: existing.clientId,
        before: { status: existing.status },
        after: { status: updated.status },
        ipAddress: request.ip,
      });

      return reply.send(updated);
    }
  );

  app.get(
    '/api/work-orders/:id/history',
    { preHandler: [requirePermission('work_orders:read')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de OS inválido.' });
      const [wo] = await db.select().from(workOrders).where(eq(workOrders.id, id));
      if (!wo) return reply.code(404).send({ error: 'Ordem de serviço não encontrada.' });
      const scope = await resolveUserScope(db, request.user);
      if (
        !canAccessScope(scope, {
          clientId: wo.clientId,
          unitId: wo.unitId,
          areaId: wo.areaId,
          equipmentId: wo.equipmentId,
        })
      ) {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }
      const history = await db
        .select()
        .from(workOrderHistory)
        .where(eq(workOrderHistory.workOrderId, id))
        .orderBy(desc(workOrderHistory.createdAt));
      return { workOrder: wo, history };
    }
  );
}

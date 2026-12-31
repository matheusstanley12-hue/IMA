import type { FastifyInstance } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import {
  clients,
  equipments,
  fieldActivities,
  operationalUnits,
  tags,
  technicalReports,
  workOrders,
} from '../db/schema.js';
import { canAccessClient, requirePermission, resolveUserScope } from '../middleware/auth.js';
import { isValidUuid } from '../utils/validation.js';

export async function registerPortalRoutes(app: FastifyInstance, db: AppDatabase) {
  app.get(
    '/api/portal/summary',
    { preHandler: [requirePermission('portal:access')] },
    async (request, reply) => {
      const targetClientId =
        request.user.role === 'CLIENT'
          ? request.user.clientId
          : (request.query as { clientId?: string }).clientId ?? null;

      if (!targetClientId) {
        return reply.code(400).send({
          error: 'Cliente não vinculado ou não selecionado para o portal.',
        });
      }
      if (!isValidUuid(targetClientId)) {
        return reply.code(400).send({ error: 'Identificador de cliente inválido.' });
      }

      // Strict tenant isolation: CLIENT and scoped internal roles can NEVER query another company
      const scope = await resolveUserScope(db, request.user);
      if (
        (request.user.role === 'CLIENT' && targetClientId !== request.user.clientId) ||
        !canAccessClient(scope, targetClientId)
      ) {
        return reply.code(403).send({ error: 'Acesso negado a dados de outra empresa.' });
      }

      const [clientRow] = await db.select().from(clients).where(eq(clients.id, targetClientId));
      if (!clientRow) return reply.code(404).send({ error: 'Cliente não encontrado.' });

      const [unitRowsRaw, tagRowsRaw, eqRowsRaw, actRowsRaw, woRowsRaw, reportRowsRaw] = await Promise.all([
        db.select().from(operationalUnits).where(eq(operationalUnits.clientId, targetClientId)),
        db.select().from(tags).where(eq(tags.clientId, targetClientId)),
        db.select().from(equipments).where(eq(equipments.clientId, targetClientId)),
        db
          .select()
          .from(fieldActivities)
          .where(eq(fieldActivities.clientId, targetClientId))
          .orderBy(desc(fieldActivities.startedAt)),
        db
          .select()
          .from(workOrders)
          .where(eq(workOrders.clientId, targetClientId))
          .orderBy(desc(workOrders.createdAt)),
        db
          .select()
          .from(technicalReports)
          .where(
            and(
              eq(technicalReports.clientId, targetClientId),
              eq(technicalReports.approvalStatus, 'PUBLICADO')
            )
          )
          .orderBy(desc(technicalReports.publishedAt)),
      ]);

      const unitRows =
        !scope.unrestricted && scope.unitIds.length > 0
          ? unitRowsRaw.filter((u) => scope.unitIds.includes(u.id))
          : unitRowsRaw;
      const allowedUnits = new Set(unitRows.map((u) => u.id));
      const tagRows = tagRowsRaw.filter(
        (t) =>
          allowedUnits.has(t.unitId) &&
          (scope.unrestricted || scope.areaIds.length === 0 || scope.areaIds.includes(t.areaId))
      );
      const allowedAreas = new Set(tagRows.map((t) => t.areaId));
      const eqRows = eqRowsRaw.filter(
        (e) =>
          allowedUnits.has(e.unitId) &&
          (scope.unrestricted || scope.areaIds.length === 0 || allowedAreas.has(e.areaId)) &&
          (scope.unrestricted || scope.equipmentIds.length === 0 || scope.equipmentIds.includes(e.id))
      );
      const allowedEqs = new Set(eqRows.map((e) => e.id));
      const actRows = actRowsRaw.filter((a) => allowedEqs.has(a.equipmentId));
      const woRows = woRowsRaw.filter(
        (w) => allowedUnits.has(w.unitId) && (!w.equipmentId || allowedEqs.has(w.equipmentId))
      );
      const reportRows = reportRowsRaw.filter((r) => allowedEqs.has(r.equipmentId));

      return {
        client: clientRow,
        kpis: {
          unitsCount: unitRows.length,
          installedEquipments: eqRows.length,
          criticalEquipments: eqRows.filter((e) => e.operationalCondition === 'CRITICO').length,
          attentionEquipments: eqRows.filter((e) => e.operationalCondition === 'ATENCAO').length,
          publishedReports: reportRows.length,
          scheduledWorkOrders: woRows.filter(
            (w) => w.status === 'PROGRAMADA' || w.status === 'ABERTA' || w.status === 'EM_EXECUCAO'
          ).length,
        },
        units: unitRows,
        tags: tagRows,
        equipments: eqRows,
        histories: {
          inspections: actRows.filter((a) => a.activityType === 'INSPECAO'),
          installations: actRows.filter(
            (a) =>
              a.activityType === 'INSTALACAO_RASPADOR' ||
              a.activityType === 'INSTALACAO_EQUIPAMENTO'
          ),
          replacements: actRows.filter(
            (a) =>
              a.activityType === 'SUBSTITUICAO_LAMINA' || a.activityType === 'TROCA_COMPONENTE'
          ),
        },
        workOrders: woRows,
        reports: reportRows,
        recommendations: actRows
          .filter((a) => Boolean(a.recommendations))
          .slice(0, 20)
          .map((a) => ({
            activityId: a.id,
            equipmentId: a.equipmentId,
            date: a.startedAt,
            recommendations: a.recommendations,
            remainingConditionPercent: a.remainingConditionPercent,
          })),
      };
    }
  );
}

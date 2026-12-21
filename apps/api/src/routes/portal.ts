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
import { requirePermission } from '../middleware/auth.js';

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

      // Strict tenant isolation: CLIENT role can NEVER query another company
      if (request.user.role === 'CLIENT' && targetClientId !== request.user.clientId) {
        return reply.code(403).send({ error: 'Acesso negado a dados de outra empresa.' });
      }

      const [clientRow] = await db.select().from(clients).where(eq(clients.id, targetClientId));
      if (!clientRow) return reply.code(404).send({ error: 'Cliente não encontrado.' });

      const [unitRows, tagRows, eqRows, actRows, woRows, reportRows] = await Promise.all([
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

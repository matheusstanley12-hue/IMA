import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { DEFAULT_CONDITION_THRESHOLDS } from '@proflux/shared';
import type { AppDatabase } from '../db/index.js';
import { alertParameters, alerts, clients, equipments, operationalUnits, workOrders } from '../db/schema.js';
import { canAccessClient, requirePermission, resolveUserScope } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { isValidUuid, redactSecrets } from '../utils/validation.js';
import { hasPermission } from '@proflux/shared';

export async function registerAlertRoutes(app: FastifyInstance, db: AppDatabase) {
  app.get(
    '/api/alerts',
    { preHandler: [requirePermission('alerts:read')] },
    async (request, reply) => {
      const q = request.query as { status?: string; severity?: string; clientId?: string };
      const scope = await resolveUserScope(db, request.user);

      if (q.clientId && !isValidUuid(q.clientId)) {
        return reply.code(400).send({ error: 'Identificador de cliente inválido.' });
      }
      if (q.clientId && !canAccessClient(scope, q.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado a este cliente.' });
      }

      const conditions = [];
      if (q.clientId) {
        conditions.push(eq(alerts.clientId, q.clientId));
      } else if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) return { items: [] };
        conditions.push(inArray(alerts.clientId, scope.clientIds));
      }
      if (q.status) conditions.push(eq(alerts.status, q.status));
      if (q.severity) conditions.push(eq(alerts.severity, q.severity));

      const items =
        conditions.length > 0
          ? await db
              .select()
              .from(alerts)
              .where(and(...conditions))
              .orderBy(desc(alerts.createdAt))
          : await db.select().from(alerts).orderBy(desc(alerts.createdAt));

      const [clientList, unitList, eqList] = await Promise.all([
        db.select({ id: clients.id, tradeName: clients.tradeName }).from(clients),
        db.select({ id: operationalUnits.id, name: operationalUnits.name }).from(operationalUnits),
        db.select({ id: equipments.id, model: equipments.model }).from(equipments),
      ]);
      const cMap = new Map(clientList.map((c) => [c.id, c.tradeName]));
      const uMap = new Map(unitList.map((u) => [u.id, u.name]));
      const eMap = new Map(eqList.map((e) => [e.id, e.model]));

      return {
        items: items.map((a) => ({
          ...a,
          clientName: cMap.get(a.clientId) ?? '-',
          unitName: a.unitId ? uMap.get(a.unitId) ?? '-' : null,
          equipmentModel: a.equipmentId ? eMap.get(a.equipmentId) ?? '-' : null,
        })),
      };
    }
  );

  app.get(
    '/api/alerts/parameters',
    { preHandler: [requirePermission('alerts:read')] },
    async (request) => {
      const [params] = await db
        .select()
        .from(alertParameters)
        .where(eq(alertParameters.key, 'DEFAULT'));
      const canSeeSecrets = hasPermission(request.user.role, 'alerts:configure');
      const base = params ?? {
        key: 'DEFAULT',
        ...DEFAULT_CONDITION_THRESHOLDS,
        emailEnabled: false,
        whatsappEnabled: false,
        emailConfigJson: {},
        whatsappConfigJson: {},
      };
      return {
        parameters: canSeeSecrets
          ? base
          : {
              ...base,
              emailConfigJson: {},
              whatsappConfigJson: {},
              costConfigJson: {},
            },
      };
    }
  );

  app.patch(
    '/api/alerts/parameters',
    { preHandler: [requirePermission('alerts:configure')] },
    async (request, reply) => {
      const parsed = z
        .object({
          greenMinPercent: z.number().min(1).max(100),
          yellowMinPercent: z.number().min(0).max(99),
          noReportAlertDays: z.number().int().min(1).max(365),
          escalationAlertDays: z.number().int().min(1).max(730),
          emailEnabled: z.boolean().optional(),
          whatsappEnabled: z.boolean().optional(),
          emailConfigJson: z.record(z.unknown()).optional(),
          whatsappConfigJson: z.record(z.unknown()).optional(),
        })
        .safeParse(request.body);

      if (!parsed.success) {
        return reply.code(400).send({ error: 'Parâmetros inválidos', details: parsed.error.flatten() });
      }
      if (parsed.data.yellowMinPercent >= parsed.data.greenMinPercent) {
        return reply.code(400).send({
          error: 'O limite mínimo Amarelo deve ser estritamente menor que o limite mínimo Verde.',
        });
      }
      if (parsed.data.escalationAlertDays <= parsed.data.noReportAlertDays) {
        return reply.code(400).send({
          error: 'O prazo de escalonamento crítico deve ser maior que o prazo de alerta sem relatório.',
        });
      }

      const [existing] = await db
        .select()
        .from(alertParameters)
        .where(eq(alertParameters.key, 'DEFAULT'));

      let updated;
      if (existing) {
        [updated] = await db
          .update(alertParameters)
          .set({
            ...parsed.data,
            updatedByUserId: request.user.id,
            updatedAt: new Date(),
          })
          .where(eq(alertParameters.id, existing.id))
          .returning();
      } else {
        [updated] = await db
          .insert(alertParameters)
          .values({
            key: 'DEFAULT',
            ...parsed.data,
            updatedByUserId: request.user.id,
          })
          .returning();
      }

      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'UPDATE_ALERT_PARAMETERS',
        entityType: 'ALERT_PARAMETERS',
        entityId: updated.id,
        before: existing ? redactSecrets(existing) : null,
        after: redactSecrets(updated),
        ipAddress: request.ip,
      });

      return reply.send({ parameters: updated });
    }
  );

  // Evaluates time-based rules: overdue inspection, >60d no report, >90d escalation, overdue work orders
  app.post(
    '/api/alerts/evaluate',
    { preHandler: [requirePermission('alerts:configure')] },
    async () => {
      const [params] = await db
        .select()
        .from(alertParameters)
        .where(eq(alertParameters.key, 'DEFAULT'));

      const noReportDays = params?.noReportAlertDays ?? 60;
      const escalationDays = params?.escalationAlertDays ?? 90;

      const eqList = await db.select().from(equipments).where(eq(equipments.active, true));
      const openAlerts = await db.select().from(alerts).where(eq(alerts.status, 'ABERTO'));
      const openAlertKeys = new Set(
        openAlerts
          .filter((a) => Boolean(a.equipmentId))
          .map((a) => `${a.equipmentId}:${a.alertType}`)
      );

      const hasOpenAlert = (equipmentId: string, alertType: string) =>
        openAlertKeys.has(`${equipmentId}:${alertType}`);
      const markOpenAlert = (equipmentId: string, alertType: string) => {
        openAlertKeys.add(`${equipmentId}:${alertType}`);
      };

      const now = Date.now();
      let createdCount = 0;

      for (const eqRow of eqList) {
        const lastRef = eqRow.lastInspectionAt ?? eqRow.installedAt ?? eqRow.createdAt;
        const daysSince = Math.floor((now - lastRef.getTime()) / 86400_000);

        if (daysSince >= escalationDays && !hasOpenAlert(eqRow.id, 'ESCALONAMENTO_90D')) {
          await db.insert(alerts).values({
            clientId: eqRow.clientId,
            unitId: eqRow.unitId,
            equipmentId: eqRow.id,
            alertType: 'ESCALONAMENTO_90D',
            severity: 'VERMELHO',
            title: `Escalonamento crítico: ${daysSince} dias sem relatório`,
            message: `Equipamento ${eqRow.model} ultrapassou o limite de escalonamento (${escalationDays} dias).`,
            status: 'ABERTO',
          });
          createdCount++;
          markOpenAlert(eqRow.id, 'ESCALONAMENTO_90D');
        } else if (daysSince >= noReportDays && !hasOpenAlert(eqRow.id, 'SEM_RELATORIO_60D')) {
          await db.insert(alerts).values({
            clientId: eqRow.clientId,
            unitId: eqRow.unitId,
            equipmentId: eqRow.id,
            alertType: 'SEM_RELATORIO_60D',
            severity: 'AMARELO',
            title: `Equipamento há ${daysSince} dias sem relatório`,
            message: `Equipamento ${eqRow.model} está há mais de ${noReportDays} dias sem inspeção/relatório.`,
            status: 'ABERTO',
          });
          createdCount++;
          markOpenAlert(eqRow.id, 'SEM_RELATORIO_60D');
        } else if (
          daysSince > eqRow.inspectionIntervalDays &&
          !hasOpenAlert(eqRow.id, 'INSPECAO_VENCIDA')
        ) {
          await db.insert(alerts).values({
            clientId: eqRow.clientId,
            unitId: eqRow.unitId,
            equipmentId: eqRow.id,
            alertType: 'INSPECAO_VENCIDA',
            severity: 'AMARELO',
            title: `Inspeção vencida (${daysSince} dias)`,
            message: `Periodicidade configurada de ${eqRow.inspectionIntervalDays} dias excedida para ${eqRow.model}.`,
            status: 'ABERTO',
          });
          createdCount++;
          markOpenAlert(eqRow.id, 'INSPECAO_VENCIDA');
        }
      }

      const openWos = await db.select().from(workOrders);
      const openWoTitles = new Set(
        openAlerts
          .filter((a) => a.alertType === 'ATRASO_ATIVIDADE')
          .map((a) => a.title)
      );
      for (const wo of openWos) {
        const alertTitle = `Ordem de serviço em atraso (${wo.orderNumber})`;
        if (
          wo.status !== 'CONCLUIDA' &&
          wo.status !== 'CANCELADA' &&
          wo.scheduledDate &&
          wo.scheduledDate.getTime() < now &&
          !openWoTitles.has(alertTitle) &&
          (!wo.equipmentId || !hasOpenAlert(wo.equipmentId, 'ATRASO_ATIVIDADE'))
        ) {
          await db.insert(alerts).values({
            clientId: wo.clientId,
            unitId: wo.unitId,
            equipmentId: wo.equipmentId ?? null,
            alertType: 'ATRASO_ATIVIDADE',
            severity: 'AMARELO',
            title: alertTitle,
            message: `A OS ${wo.orderNumber} estava programada para ${wo.scheduledDate.toISOString().slice(0, 10)}.`,
            status: 'ABERTO',
          });
          createdCount++;
          openWoTitles.add(alertTitle);
          if (wo.equipmentId) markOpenAlert(wo.equipmentId, 'ATRASO_ATIVIDADE');
        }
      }

      return { evaluatedEquipments: eqList.length, alertsCreated: createdCount };
    }
  );

  app.patch(
    '/api/alerts/:id/status',
    { preHandler: [requirePermission('alerts:resolve')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de alerta inválido.' });
      const parsed = z
        .object({ status: z.enum(['ABERTO', 'RECONHECIDO', 'RESOLVIDO']) })
        .safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Status inválido.' });
      }
      const [existing] = await db.select().from(alerts).where(eq(alerts.id, id));
      if (!existing) return reply.code(404).send({ error: 'Alerta não encontrado.' });

      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, existing.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado a este alerta.' });
      }

      const [updated] = await db
        .update(alerts)
        .set({
          status: parsed.data.status,
          resolvedByUserId: parsed.data.status === 'RESOLVIDO' ? request.user.id : null,
          resolvedAt: parsed.data.status === 'RESOLVIDO' ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(alerts.id, id))
        .returning();

      return reply.send(updated);
    }
  );
}

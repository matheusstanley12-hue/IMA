import type { FastifyInstance } from 'fastify';
import { and, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import {
  activityMedia,
  areas,
  clients,
  equipments,
  fieldActivities,
  operationalUnits,
  tags,
  technicalReports,
  users,
  workOrders,
} from '../db/schema.js';
import { canAccessClient, requirePermission, resolveUserScope } from '../middleware/auth.js';
import { isValidUuid } from '../utils/validation.js';

export type MapStatus = 'PARALISADO' | 'COM_RESTRICAO' | 'OPERANDO_OK' | 'SEM_CHECKLIST';

export async function registerOperationsMapRoutes(app: FastifyInstance, db: AppDatabase) {
  app.get(
    '/api/operations-map',
    { preHandler: [requirePermission('dashboard:read')] },
    async (request, reply) => {
      const q = request.query as {
        clientId?: string;
        unitId?: string;
        areaId?: string;
        state?: string;
        status?: string;
      };

      for (const [label, val] of [
        ['cliente', q.clientId],
        ['unidade', q.unitId],
        ['área', q.areaId],
      ] as const) {
        if (val && !isValidUuid(val)) {
          return reply.code(400).send({ error: `Identificador de ${label} inválido.` });
        }
      }

      const scope = await resolveUserScope(db, request.user);
      if (q.clientId && !canAccessClient(scope, q.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado a este cliente.' });
      }

      // Fast parallel path for unrestricted users + exclude heavy base64 signature blobs!
      const actCols = {
        id: fieldActivities.id,
        equipmentId: fieldActivities.equipmentId,
        executorUserId: fieldActivities.executorUserId,
        activityType: fieldActivities.activityType,
        startedAt: fieldActivities.startedAt,
        finishedAt: fieldActivities.finishedAt,
        remainingConditionPercent: fieldActivities.remainingConditionPercent,
        beltConditionObserved: fieldActivities.beltConditionObserved,
        beltDamageNotes: fieldActivities.beltDamageNotes,
        durationMinutes: fieldActivities.durationMinutes,
        measurementsJson: fieldActivities.measurementsJson,
        equipmentStatusObserved: fieldActivities.equipmentStatusObserved,
        statusReason: fieldActivities.statusReason,
        technicalNotes: fieldActivities.technicalNotes,
        recommendations: fieldActivities.recommendations,
        latitude: fieldActivities.latitude,
        longitude: fieldActivities.longitude,
        formResponsesJson: fieldActivities.formResponsesJson,
      };

      const [clientList, unitList, areaList, tagList, eqListRaw, actList, reportList, userList, woList, mediaList] =
        scope.unrestricted
          ? await Promise.all([
              db.select().from(clients),
              db.select().from(operationalUnits),
              db.select().from(areas),
              db.select().from(tags),
              db.select().from(equipments),
              db.select(actCols).from(fieldActivities),
              db
                .select({
                  id: technicalReports.id,
                  activityId: technicalReports.activityId,
                  reportCode: technicalReports.reportCode,
                })
                .from(technicalReports),
              db
                .select({
                  id: users.id,
                  name: users.name,
                  email: users.email,
                  role: users.role,
                })
                .from(users),
              db
                .select({
                  id: workOrders.id,
                  orderNumber: workOrders.orderNumber,
                  clientWorkOrderRef: workOrders.clientWorkOrderRef,
                  tagId: workOrders.tagId,
                  equipmentId: workOrders.equipmentId,
                  status: workOrders.status,
                  priority: workOrders.priority,
                  scheduledDate: workOrders.scheduledDate,
                  description: workOrders.description,
                  createdAt: workOrders.createdAt,
                })
                .from(workOrders),
              db
                .select({
                  activityId: activityMedia.activityId,
                  photoStage: activityMedia.photoStage,
                  category: activityMedia.category,
                })
                .from(activityMedia),
            ])
          : await (async () => {
              const cList =
                scope.clientIds.length > 0
                  ? await db.select().from(clients).where(inArray(clients.id, scope.clientIds))
                  : [];
              const cIds = cList.map((c) => c.id);
              if (cIds.length === 0) {
                return [cList, [], [], [], [], [], [], [], [], []] as const;
              }
              const unitConds = [inArray(operationalUnits.clientId, cIds)];
              if (scope.unitIds.length > 0) unitConds.push(inArray(operationalUnits.id, scope.unitIds));
              const uList = await db.select().from(operationalUnits).where(and(...unitConds));
              const uIds = uList.map((u) => u.id);
              const areaConds = uIds.length > 0 ? [inArray(areas.unitId, uIds)] : [];
              if (scope.areaIds.length > 0) areaConds.push(inArray(areas.id, scope.areaIds));
              const aList = uIds.length > 0 ? await db.select().from(areas).where(and(...areaConds)) : [];
              const aIds = aList.map((a) => a.id);
              const [tL, eL, acL, rL, usL, wL] = await Promise.all([
                aIds.length > 0 ? db.select().from(tags).where(inArray(tags.areaId, aIds)) : Promise.resolve([]),
                aIds.length > 0 ? db.select().from(equipments).where(inArray(equipments.areaId, aIds)) : Promise.resolve([]),
                db.select(actCols).from(fieldActivities).where(inArray(fieldActivities.clientId, cIds)),
                db
                  .select({
                    id: technicalReports.id,
                    activityId: technicalReports.activityId,
                    reportCode: technicalReports.reportCode,
                  })
                  .from(technicalReports)
                  .where(inArray(technicalReports.clientId, cIds)),
                db
                  .select({
                    id: users.id,
                    name: users.name,
                    email: users.email,
                    role: users.role,
                  })
                  .from(users),
                db
                  .select({
                    id: workOrders.id,
                    orderNumber: workOrders.orderNumber,
                    clientWorkOrderRef: workOrders.clientWorkOrderRef,
                    tagId: workOrders.tagId,
                    equipmentId: workOrders.equipmentId,
                    status: workOrders.status,
                    priority: workOrders.priority,
                    scheduledDate: workOrders.scheduledDate,
                    description: workOrders.description,
                    createdAt: workOrders.createdAt,
                  })
                  .from(workOrders)
                  .where(inArray(workOrders.clientId, cIds)),
              ]);
              const acIds = acL.map((a) => a.id);
              const mL =
                acIds.length > 0
                  ? await db
                      .select({
                        activityId: activityMedia.activityId,
                        photoStage: activityMedia.photoStage,
                        category: activityMedia.category,
                      })
                      .from(activityMedia)
                      .where(inArray(activityMedia.activityId, acIds))
                  : [];
              return [cList, uList, aList, tL, eL, acL, rL, usL, wL, mL] as const;
            })();

      const allowedClientIds = clientList.map((c) => c.id);

      if (allowedClientIds.length === 0) {
        return {
          generatedAt: new Date().toISOString(),
          summary: { total: 0, paralisado: 0, comRestricao: 0, ok: 0, semChecklist: 0, statesCount: 0 },
          filters: { clients: [], units: [], areas: [], states: [] },
          items: [],
        };
      }

      const activeWoByEq = new Map<string, (typeof woList)[number]>();
      const activeWoByTag = new Map<string, (typeof woList)[number]>();
      const woStatusRank: Record<string, number> = {
        EM_EXECUCAO: 4,
        ABERTA: 3,
        PROGRAMADA: 2,
        AGUARDANDO_PECA: 1,
      };
      for (const w of woList) {
        if (w.status === 'CONCLUIDA' || w.status === 'CANCELADA') continue;
        if (w.equipmentId) {
          const prev = activeWoByEq.get(w.equipmentId);
          if (!prev || (woStatusRank[w.status] ?? 0) > (woStatusRank[prev.status] ?? 0) || w.createdAt > prev.createdAt) {
            activeWoByEq.set(w.equipmentId, w);
          }
        } else {
          const prev = activeWoByTag.get(w.tagId);
          if (!prev || (woStatusRank[w.status] ?? 0) > (woStatusRank[prev.status] ?? 0) || w.createdAt > prev.createdAt) {
            activeWoByTag.set(w.tagId, w);
          }
        }
      }

      const mediaCountsByAct = new Map<string, { before: number; after: number; safetyDoc: number; total: number }>();
      for (const m of mediaList) {
        if (m.category !== 'PHOTO') continue;
        const cur = mediaCountsByAct.get(m.activityId) ?? { before: 0, after: 0, safetyDoc: 0, total: 0 };
        cur.total += 1;
        if (m.photoStage === 'BEFORE') cur.before += 1;
        else if (m.photoStage === 'AFTER') cur.after += 1;
        else if (m.photoStage === 'SAFETY_DOC') cur.safetyDoc += 1;
        mediaCountsByAct.set(m.activityId, cur);
      }

      let eqList = eqListRaw.filter((e) => e.active);
      if (!scope.unrestricted && scope.equipmentIds.length > 0) {
        eqList = eqList.filter((e) => scope.equipmentIds.includes(e.id));
      }

      const clientMap = new Map(clientList.map((c) => [c.id, c]));
      const unitMap = new Map(unitList.map((u) => [u.id, u]));
      const areaMap = new Map(areaList.map((a) => [a.id, a]));
      const tagMap = new Map(tagList.map((t) => [t.id, t]));
      const userMap = new Map(userList.map((u) => [u.id, u]));
      const reportByAct = new Map(reportList.map((r) => [r.activityId, r]));

      // Pick the latest checklist/activity for each equipment (by finishedAt ?? startedAt)
      const latestActByEq = new Map<string, (typeof actList)[number]>();
      const eventTs = (a: (typeof actList)[number]) =>
        new Date(a.finishedAt ?? a.startedAt).getTime();
      for (const act of actList) {
        const cur = latestActByEq.get(act.equipmentId);
        if (!cur || eventTs(act) > eventTs(cur)) {
          latestActByEq.set(act.equipmentId, act);
        }
      }

      const stateFilter = q.state?.trim().toUpperCase() || '';
      const statusFilter = q.status?.trim().toUpperCase() || '';

      const allItems = eqList.map((eqRow) => {
        const client = clientMap.get(eqRow.clientId);
        const unit = unitMap.get(eqRow.unitId);
        const area = areaMap.get(eqRow.areaId);
        const tag = tagMap.get(eqRow.tagId);
        const latest = latestActByEq.get(eqRow.id) ?? null;
        const executor = latest ? userMap.get(latest.executorUserId) ?? null : null;
        const report = latest ? reportByAct.get(latest.id) ?? null : null;

        let mapStatus: MapStatus;
        let statusReason: string | null = null;

        if (latest?.equipmentStatusObserved === 'PARALISADO') {
          mapStatus = 'PARALISADO';
          statusReason =
            latest.statusReason ||
            latest.technicalNotes ||
            latest.beltDamageNotes ||
            'Paralisação sinalizada no checklist operacional.';
        } else if (latest?.equipmentStatusObserved === 'COM_RESTRICAO') {
          mapStatus = 'COM_RESTRICAO';
          statusReason =
            latest.statusReason ||
            latest.technicalNotes ||
            latest.beltDamageNotes ||
            'Operação com restrição sinalizada no checklist operacional.';
        } else if (latest?.equipmentStatusObserved === 'OPERANDO_OK') {
          mapStatus = 'OPERANDO_OK';
          statusReason = latest.statusReason || latest.technicalNotes || 'Equipamento operando normalmente conforme checklist.';
        } else if (eqRow.operationalCondition === 'PARADO' || eqRow.operationalCondition === 'DESATIVADO') {
          mapStatus = 'PARALISADO';
          statusReason =
            latest?.technicalNotes ||
            eqRow.notes ||
            'Equipamento marcado como parado/desativado no cadastro.';
        } else if (eqRow.operationalCondition === 'CRITICO' || eqRow.operationalCondition === 'ATENCAO') {
          mapStatus = 'COM_RESTRICAO';
          const remPct = latest?.remainingConditionPercent ?? eqRow.currentRemainingPercent;
          statusReason =
            latest?.statusReason ||
            latest?.beltDamageNotes ||
            latest?.technicalNotes ||
            (remPct != null
              ? `Desgaste em ${eqRow.operationalCondition === 'CRITICO' ? 'nível crítico' : 'atenção'} (${remPct}% remanescente).`
              : `Condição operacional: ${eqRow.operationalCondition}.`);
        } else if (latest || eqRow.lastInspectionAt) {
          mapStatus = 'OPERANDO_OK';
          statusReason =
            latest?.technicalNotes || 'Equipamento operando normalmente na última inspeção.';
        } else {
          mapStatus = 'SEM_CHECKLIST';
          statusReason = 'Aguardando primeiro checklist operacional de campo.';
        }

        const latestResp = (latest?.formResponsesJson ?? {}) as Record<string, unknown>;
        const latestMeas = (latest?.measurementsJson ?? {}) as Record<string, unknown>;
        const mediaCounts = latest ? mediaCountsByAct.get(latest.id) ?? { before: 0, after: 0, safetyDoc: 0, total: 0 } : { before: 0, after: 0, safetyDoc: 0, total: 0 };

        return {
          equipmentId: eqRow.id,
          tagId: eqRow.tagId,
          tagCode: tag?.code ?? '-',
          conveyorName: tag?.conveyorName ?? '-',
          equipmentType: eqRow.equipmentType,
          model: eqRow.model,
          manufacturer: eqRow.manufacturer,
          bladeModel: eqRow.bladeModel,
          bladeQuantity: eqRow.bladeQuantity,
          clientId: eqRow.clientId,
          clientName: client?.tradeName ?? '-',
          unitId: eqRow.unitId,
          unitName: unit?.name ?? '-',
          city: unit?.city ?? '-',
          state: (unit?.state ?? 'MG').toUpperCase(),
          areaId: eqRow.areaId,
          areaName: area?.name ?? '-',
          mapStatus,
          operationalCondition: eqRow.operationalCondition,
          statusReason,
          remainingConditionPercent:
            latest?.remainingConditionPercent ?? eqRow.currentRemainingPercent ?? null,
          wearPercent:
            typeof latestResp.percentual_desgaste === 'number'
              ? latestResp.percentual_desgaste
              : typeof latestMeas.desgaste_percent === 'number'
                ? latestMeas.desgaste_percent
                : latest?.remainingConditionPercent != null
                  ? Math.max(0, Math.min(100, Math.round(100 - latest.remainingConditionPercent)))
                  : null,
          consultantName: typeof latestResp.consultor === 'string' ? latestResp.consultor : null,
          executorsTeam: Array.isArray(latestResp.equipe_executante)
            ? (latestResp.equipe_executante as string[])
            : null,
          clientWorkOrderRef: typeof latestResp.numero_om === 'string' ? latestResp.numero_om : null,
          workOrderType: typeof latestResp.tipo_om === 'string' ? latestResp.tipo_om : null,
          wearMaterialDescription:
            typeof latestResp.material_desgaste === 'string' ? latestResp.material_desgaste : null,
          partQuantity:
            typeof latestResp.quantidade_pecas === 'number'
              ? latestResp.quantidade_pecas
              : typeof latestMeas.quantidade_pecas === 'number'
                ? latestMeas.quantidade_pecas
                : null,
          nextSwapDays:
            typeof latestResp.proxima_troca_dias === 'number'
              ? latestResp.proxima_troca_dias
              : typeof latestMeas.proxima_troca_dias === 'number'
                ? latestMeas.proxima_troca_dias
                : null,
          areaResponsibleName:
            typeof latestResp.responsavel_area === 'string' ? latestResp.responsavel_area : null,
          photoCounts: mediaCounts,
          beltConditionObserved: latest?.beltConditionObserved ?? tag?.beltCondition ?? null,
          beltDamageNotes: latest?.beltDamageNotes ?? tag?.beltPreexistingDamage ?? null,
          technicalNotes: latest?.technicalNotes ?? null,
          recommendations: latest?.recommendations ?? null,
          checklistId: latest?.id ?? null,
          checklistActivityType: latest?.activityType ?? null,
          checklistDate: latest ? (latest.finishedAt ?? latest.startedAt).toISOString() : null,
          durationMinutes: latest?.durationMinutes ?? null,
          executorName: executor?.name ?? null,
          executorRole: executor?.role ?? null,
          executorEmail: scope.unrestricted ? (executor?.email ?? null) : null,
          gpsLatitude: latest?.latitude ?? null,
          gpsLongitude: latest?.longitude ?? null,
          reportId: report?.id ?? null,
          reportCode: report?.reportCode ?? null,
          activeWorkOrder: (() => {
            const w = activeWoByEq.get(eqRow.id) ?? activeWoByTag.get(eqRow.tagId) ?? null;
            if (!w) return null;
            return {
              id: w.id,
              orderNumber: w.orderNumber,
              clientWorkOrderRef: w.clientWorkOrderRef,
              status: w.status,
              priority: w.priority,
              scheduledDate: w.scheduledDate ? w.scheduledDate.toISOString() : null,
              description: w.description,
            };
          })(),
        };
      });

      const filtered = allItems.filter(
        (it) =>
          (!q.clientId || it.clientId === q.clientId) &&
          (!q.unitId || it.unitId === q.unitId) &&
          (!q.areaId || it.areaId === q.areaId) &&
          (!stateFilter || it.state === stateFilter) &&
          (!statusFilter || it.mapStatus === statusFilter)
      );

      // Sort by severity so Paralisados appear on top of lists & draw last (on top) on map
      const priority: Record<MapStatus, number> = {
        PARALISADO: 1,
        COM_RESTRICAO: 2,
        OPERANDO_OK: 3,
        SEM_CHECKLIST: 4,
      };
      filtered.sort((a, b) => {
        const pd = priority[a.mapStatus] - priority[b.mapStatus];
        if (pd !== 0) return pd;
        const da = a.checklistDate ? new Date(a.checklistDate).getTime() : 0;
        const dbTime = b.checklistDate ? new Date(b.checklistDate).getTime() : 0;
        return dbTime - da || a.tagCode.localeCompare(b.tagCode);
      });

      const availableStates = [...new Set(allItems.map((i) => i.state))].sort();

      return {
        generatedAt: new Date().toISOString(),
        summary: {
          total: filtered.length,
          paralisado: filtered.filter((i) => i.mapStatus === 'PARALISADO').length,
          comRestricao: filtered.filter((i) => i.mapStatus === 'COM_RESTRICAO').length,
          ok: filtered.filter((i) => i.mapStatus === 'OPERANDO_OK').length,
          semChecklist: filtered.filter((i) => i.mapStatus === 'SEM_CHECKLIST').length,
          statesCount: new Set(filtered.map((i) => i.state)).size,
        },
        filters: {
          clients: clientList
            .map((c) => ({ id: c.id, name: c.tradeName.trim() }))
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
          units: unitList
            .map((u) => ({ id: u.id, clientId: u.clientId, name: u.name.trim(), state: u.state.toUpperCase() }))
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
          areas: areaList
            .map((a) => ({ id: a.id, unitId: a.unitId, name: a.name.trim() }))
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
          states: availableStates,
        },
        items: filtered,
      };
    }
  );
}

import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { SUPPLY_MODES } from '@proflux/shared';
import type { AppDatabase } from '../db/index.js';
import {
  clients,
  commercialSales,
  components,
  equipments,
  fieldActivities,
  operationalUnits,
  supplyShipments,
  tags,
  technicalReports,
  users,
  workOrders,
} from '../db/schema.js';
import {
  canAccessClient,
  requirePermission,
  resolveUserScope,
  validateHierarchyChain,
} from '../middleware/auth.js';
import { isValidUuid } from '../utils/validation.js';

export async function registerAnalyticsRoutes(app: FastifyInstance, db: AppDatabase) {
  // ---------------- SECTION 12: OPERATIONAL DASHBOARD ----------------
  app.get(
    '/api/dashboard/operational',
    { preHandler: [requirePermission('dashboard:read')] },
    async (request, reply) => {
      const q = request.query as {
        clientId?: string;
        unitId?: string;
        areaId?: string;
        tagId?: string;
        equipmentId?: string;
        executorUserId?: string;
        activityType?: string;
        startDate?: string;
        endDate?: string;
      };

      for (const [label, val] of [
        ['cliente', q.clientId],
        ['unidade', q.unitId],
        ['área', q.areaId],
        ['TAG', q.tagId],
        ['equipamento', q.equipmentId],
        ['colaborador', q.executorUserId],
      ] as const) {
        if (val && !isValidUuid(val)) {
          return reply.code(400).send({ error: `Identificador de ${label} inválido.` });
        }
      }

      const scope = await resolveUserScope(db, request.user);
      if (q.clientId && !canAccessClient(scope, q.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado a este cliente.' });
      }
      const actConditions = [];
      const eqConditions = [];
      const woConditions = [];

      if (!scope.unrestricted && scope.unitIds.length > 0) {
        actConditions.push(inArray(fieldActivities.unitId, scope.unitIds));
        eqConditions.push(inArray(equipments.unitId, scope.unitIds));
        woConditions.push(inArray(workOrders.unitId, scope.unitIds));
      }

      if (q.clientId) {
        actConditions.push(eq(fieldActivities.clientId, q.clientId));
        eqConditions.push(eq(equipments.clientId, q.clientId));
        woConditions.push(eq(workOrders.clientId, q.clientId));
      } else if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) {
          return {
            kpis: {
              totalInspections: 0,
              weeklyInspections: 0,
              monthlyInspections: 0,
              installedEquipments: 0,
              replacedBlades: 0,
              occurrencesCount: 0,
              avgInspectionMinutes: 0,
              avgInstallationMinutes: 0,
              avgReplacementMinutes: 0,
              overdueInspections: 0,
              inProgressActivities: 0,
              completedActivities: 0,
              plannedWorkOrders: 0,
              completedWorkOrders: 0,
            },
            activitiesByExecutor: [],
            monthlyEvolution: [],
            records: [],
          };
        }
        actConditions.push(inArray(fieldActivities.clientId, scope.clientIds));
        eqConditions.push(inArray(equipments.clientId, scope.clientIds));
        woConditions.push(inArray(workOrders.clientId, scope.clientIds));
      }

      if (q.unitId) {
        actConditions.push(eq(fieldActivities.unitId, q.unitId));
        eqConditions.push(eq(equipments.unitId, q.unitId));
        woConditions.push(eq(workOrders.unitId, q.unitId));
      }
      if (q.areaId) {
        actConditions.push(eq(fieldActivities.areaId, q.areaId));
        eqConditions.push(eq(equipments.areaId, q.areaId));
      }
      if (q.tagId) {
        actConditions.push(eq(fieldActivities.tagId, q.tagId));
        eqConditions.push(eq(equipments.tagId, q.tagId));
      }
      if (q.equipmentId) {
        actConditions.push(eq(fieldActivities.equipmentId, q.equipmentId));
        eqConditions.push(eq(equipments.id, q.equipmentId));
      }
      if (q.executorUserId) {
        actConditions.push(eq(fieldActivities.executorUserId, q.executorUserId));
      }
      if (q.activityType) {
        actConditions.push(eq(fieldActivities.activityType, q.activityType));
      }

      let actList =
        actConditions.length > 0
          ? await db
              .select()
              .from(fieldActivities)
              .where(and(...actConditions))
              .orderBy(desc(fieldActivities.startedAt))
          : await db.select().from(fieldActivities).orderBy(desc(fieldActivities.startedAt));

      if (q.startDate) {
        const sd = new Date(q.startDate).getTime();
        if (Number.isFinite(sd)) {
          actList = actList.filter((a) => a.startedAt.getTime() >= sd);
        }
      }
      if (q.endDate) {
        const rawEnd = /^\d{4}-\d{2}-\d{2}$/.test(q.endDate)
          ? `${q.endDate}T23:59:59.999Z`
          : q.endDate;
        const ed = new Date(rawEnd).getTime();
        if (Number.isFinite(ed)) {
          actList = actList.filter((a) => a.startedAt.getTime() <= ed);
        }
      }

      const eqList =
        eqConditions.length > 0
          ? await db.select().from(equipments).where(and(...eqConditions))
          : await db.select().from(equipments);

      const woList =
        woConditions.length > 0
          ? await db.select().from(workOrders).where(and(...woConditions))
          : await db.select().from(workOrders);

      const userList = await db
        .select({ id: users.id, name: users.name, role: users.role })
        .from(users);
      const userMap = new Map(userList.map((u) => [u.id, u.name]));

      const now = Date.now();
      const sevenDaysAgo = now - 7 * 86400_000;
      const thirtyDaysAgo = now - 30 * 86400_000;

      const inspections = actList.filter((a) => a.activityType === 'INSPECAO');
      const installations = actList.filter(
        (a) =>
          a.activityType === 'INSTALACAO_RASPADOR' || a.activityType === 'INSTALACAO_EQUIPAMENTO'
      );
      const replacements = actList.filter(
        (a) => a.activityType === 'SUBSTITUICAO_LAMINA' || a.activityType === 'TROCA_COMPONENTE'
      );
      const occurrences = actList.filter((a) => a.activityType === 'REGISTRO_OCORRENCIA');

      const avg = (arr: typeof actList) => {
        const valid = arr.map((a) => a.durationMinutes).filter((v): v is number => typeof v === 'number');
        if (valid.length === 0) return 0;
        return Math.round(valid.reduce((s, v) => s + v, 0) / valid.length);
      };

      const overdueEquipments = eqList.filter((e) => {
        if (!e.active) return false;
        const refDate = e.lastInspectionAt ?? e.installedAt ?? e.createdAt;
        const daysSince = (now - refDate.getTime()) / 86400_000;
        return daysSince > e.inspectionIntervalDays;
      });

      const byExecutorMap = new Map<string, { executorId: string; name: string; count: number; avgMinutes: number; totalMinutes: number }>();
      for (const a of actList) {
        const cur = byExecutorMap.get(a.executorUserId) ?? {
          executorId: a.executorUserId,
          name: userMap.get(a.executorUserId) ?? 'Colaborador',
          count: 0,
          avgMinutes: 0,
          totalMinutes: 0,
        };
        cur.count++;
        cur.totalMinutes += a.durationMinutes ?? 0;
        cur.avgMinutes = Math.round(cur.totalMinutes / cur.count);
        byExecutorMap.set(a.executorUserId, cur);
      }

      const monthlyMap = new Map<string, { month: string; inspecoes: number; substituicoes: number; instalacoes: number; ocorrencias: number }>();
      for (const a of actList) {
        const ym = `${a.startedAt.getFullYear()}-${String(a.startedAt.getMonth() + 1).padStart(2, '0')}`;
        const cur = monthlyMap.get(ym) ?? {
          month: ym,
          inspecoes: 0,
          substituicoes: 0,
          instalacoes: 0,
          ocorrencias: 0,
        };
        if (a.activityType === 'INSPECAO') cur.inspecoes++;
        else if (a.activityType === 'SUBSTITUICAO_LAMINA' || a.activityType === 'TROCA_COMPONENTE') cur.substituicoes++;
        else if (a.activityType === 'INSTALACAO_RASPADOR' || a.activityType === 'INSTALACAO_EQUIPAMENTO') cur.instalacoes++;
        else if (a.activityType === 'REGISTRO_OCORRENCIA') cur.ocorrencias++;
        monthlyMap.set(ym, cur);
      }

      const [clientListAll, unitListAll, tagListAll, reportListAll] = await Promise.all([
        db.select({ id: clients.id, tradeName: clients.tradeName }).from(clients),
        db.select({ id: operationalUnits.id, name: operationalUnits.name }).from(operationalUnits),
        db.select({ id: tags.id, code: tags.code }).from(tags),
        db
          .select({
            id: technicalReports.id,
            activityId: technicalReports.activityId,
            reportCode: technicalReports.reportCode,
          })
          .from(technicalReports),
      ]);
      const clientNameMap = new Map(clientListAll.map((c) => [c.id, c.tradeName]));
      const unitNameMap = new Map(unitListAll.map((u) => [u.id, u.name]));
      const tagCodeMap = new Map(tagListAll.map((t) => [t.id, t.code]));
      const eqModelMap = new Map(eqList.map((e) => [e.id, `${e.manufacturer} ${e.model}`]));
      const reportByActMap = new Map(reportListAll.map((r) => [r.activityId, r]));

      return {
        kpis: {
          totalInspections: inspections.length,
          weeklyInspections: inspections.filter((i) => i.startedAt.getTime() >= sevenDaysAgo).length,
          monthlyInspections: inspections.filter((i) => i.startedAt.getTime() >= thirtyDaysAgo).length,
          installedEquipments: eqList.length,
          replacedBlades: replacements.length,
          occurrencesCount: occurrences.length,
          avgInspectionMinutes: avg(inspections),
          avgInstallationMinutes: avg(installations),
          avgReplacementMinutes: avg(replacements),
          overdueInspections: overdueEquipments.length,
          inProgressActivities: actList.filter((a) => a.status === 'EM_EXECUCAO').length,
          completedActivities: actList.filter((a) => a.status === 'CONCLUIDA' || a.status === 'APROVADA').length,
          plannedWorkOrders: woList.filter((w) => w.status !== 'CANCELADA').length,
          completedWorkOrders: woList.filter((w) => w.status === 'CONCLUIDA').length,
        },
        activitiesByExecutor: [...byExecutorMap.values()].sort((a, b) => b.count - a.count),
        monthlyEvolution: [...monthlyMap.values()].sort((a, b) => a.month.localeCompare(b.month)),
        overdueEquipmentIds: overdueEquipments.map((e) => e.id),
        records: actList.slice(0, 100).map((a) => {
          const rep = reportByActMap.get(a.id);
          return {
            ...a,
            clientName: clientNameMap.get(a.clientId) ?? '-',
            unitName: unitNameMap.get(a.unitId) ?? '-',
            tagCode: tagCodeMap.get(a.tagId) ?? '-',
            equipmentModel: eqModelMap.get(a.equipmentId) ?? '-',
            executorName: userMap.get(a.executorUserId) ?? '-',
            reportId: rep?.id ?? null,
            reportCode: rep?.reportCode ?? null,
          };
        }),
      };
    }
  );

  // ---------------- SECTION 10: RELIABILITY ENGINEERING ----------------
  app.get(
    '/api/reliability/overview',
    { preHandler: [requirePermission('reliability:read')] },
    async (request, reply) => {
      const { clientId } = request.query as { clientId?: string };
      if (clientId && !isValidUuid(clientId)) {
        return reply.code(400).send({ error: 'Identificador de cliente inválido.' });
      }
      const scope = await resolveUserScope(db, request.user);
      if (clientId && !canAccessClient(scope, clientId)) {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }

      const compConditions = [];
      const tagConditions = [];
      if (clientId) {
        compConditions.push(eq(components.clientId, clientId));
        tagConditions.push(eq(tags.clientId, clientId));
      } else if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) {
          return {
            summary: { totalCycles: 0, closedCycles: 0, activeCycles: 0, avgCalendarDays: null, avgOperatingHours: null },
            byModel: [],
            byMaterial: [],
            byTag: [],
            byClient: [],
            failureModes: [],
            beltConditions: [],
          };
        }
        compConditions.push(inArray(components.clientId, scope.clientIds));
        tagConditions.push(inArray(tags.clientId, scope.clientIds));
      }

      const compList =
        compConditions.length > 0
          ? await db.select().from(components).where(and(...compConditions))
          : await db.select().from(components);

      const eqList = await db.select().from(equipments);
      const tagList =
        tagConditions.length > 0
          ? await db.select().from(tags).where(and(...tagConditions))
          : await db.select().from(tags);
      const clientList = await db.select().from(clients);

      const eqMap = new Map(eqList.map((e) => [e.id, e]));
      const tagMap = new Map(tagList.map((t) => [t.id, t]));
      const clientMap = new Map(clientList.map((c) => [c.id, c.tradeName]));

      const closed = compList.filter((c) => c.status !== 'ATIVO');

      const aggregateGroup = (keyFn: (c: (typeof compList)[number]) => string) => {
        const map = new Map<
          string,
          {
            label: string;
            totalCycles: number;
            closedCycles: number;
            calendarDaysSum: number;
            calendarSamples: number;
            operatingHoursSum: number;
            operatingHoursSamples: number;
          }
        >();

        for (const c of compList) {
          const key = keyFn(c) || 'Não informado';
          const cur = map.get(key) ?? {
            label: key,
            totalCycles: 0,
            closedCycles: 0,
            calendarDaysSum: 0,
            calendarSamples: 0,
            operatingHoursSum: 0,
            operatingHoursSamples: 0,
          };
          cur.totalCycles++;
          if (c.status !== 'ATIVO') {
            cur.closedCycles++;
            if (typeof c.calendarDays === 'number') {
              cur.calendarDaysSum += c.calendarDays;
              cur.calendarSamples++;
            }
            if (typeof c.recordedOperatingHours === 'number') {
              cur.operatingHoursSum += c.recordedOperatingHours;
              cur.operatingHoursSamples++;
            }
          }
          map.set(key, cur);
        }

        return [...map.values()].map((g) => ({
          label: g.label,
          totalCycles: g.totalCycles,
          closedCycles: g.closedCycles,
          avgCalendarDays:
            g.calendarSamples > 0 ? Number((g.calendarDaysSum / g.calendarSamples).toFixed(1)) : null,
          avgOperatingHours:
            g.operatingHoursSamples > 0
              ? Number((g.operatingHoursSum / g.operatingHoursSamples).toFixed(1))
              : null,
          operatingHoursSamples: g.operatingHoursSamples,
        }));
      };

      const failureMap = new Map<string, number>();
      for (const c of closed) {
        if (c.failureMode) {
          failureMap.set(c.failureMode, (failureMap.get(c.failureMode) ?? 0) + 1);
        }
      }

      const calValid = closed.map((c) => c.calendarDays).filter((v): v is number => typeof v === 'number');
      const hrsValid = closed.map((c) => c.recordedOperatingHours).filter((v): v is number => typeof v === 'number');

      return {
        summary: {
          totalCycles: compList.length,
          closedCycles: closed.length,
          activeCycles: compList.length - closed.length,
          avgCalendarDays:
            calValid.length > 0
              ? Number((calValid.reduce((a, b) => a + b, 0) / calValid.length).toFixed(1))
              : null,
          avgOperatingHours:
            hrsValid.length > 0
              ? Number((hrsValid.reduce((a, b) => a + b, 0) / hrsValid.length).toFixed(1))
              : null,
          note: 'Dias corridos e horas reais de funcionamento são apurados separadamente.',
        },
        byModel: aggregateGroup((c) => c.model),
        byMaterial: aggregateGroup((c) => c.material ?? 'Não especificado'),
        byTag: aggregateGroup((c) => {
          const eqRow = eqMap.get(c.equipmentId);
          return eqRow ? tagMap.get(eqRow.tagId)?.code ?? 'Sem TAG' : 'Sem TAG';
        }),
        byClient: aggregateGroup((c) => clientMap.get(c.clientId) ?? 'Cliente'),
        failureModes: [...failureMap.entries()].map(([mode, count]) => ({ mode, count })),
        beltConditions: tagList.map((t) => ({
          tagId: t.id,
          code: t.code,
          conveyorName: t.conveyorName,
          beltCondition: t.beltCondition,
          beltPreexistingDamage: t.beltPreexistingDamage,
          dailyOperatingHours: t.dailyOperatingHours,
        })),
      };
    }
  );

  // ---------------- SECTION 13: INSTALLED BASE MANAGEMENT ----------------
  app.get(
    '/api/installed-base/overview',
    { preHandler: [requirePermission('installed_base:read')] },
    async (request) => {
      const scope = await resolveUserScope(db, request.user);

      const eqList = scope.unrestricted
        ? await db.select().from(equipments)
        : scope.clientIds.length > 0
          ? scope.unitIds.length > 0
            ? await db.select().from(equipments).where(and(inArray(equipments.clientId, scope.clientIds), inArray(equipments.unitId, scope.unitIds)))
            : await db.select().from(equipments).where(inArray(equipments.clientId, scope.clientIds))
          : [];

      const salesList = scope.unrestricted
        ? await db.select().from(commercialSales)
        : scope.clientIds.length > 0
          ? await db
              .select()
              .from(commercialSales)
              .where(inArray(commercialSales.clientId, scope.clientIds))
          : [];

      const shipmentsList = scope.unrestricted
        ? await db.select().from(supplyShipments)
        : scope.clientIds.length > 0
          ? await db
              .select()
              .from(supplyShipments)
              .where(inArray(supplyShipments.clientId, scope.clientIds))
          : [];

      const unitList = await db.select().from(operationalUnits);
      const clientList = await db.select().from(clients);
      const unitMap = new Map(unitList.map((u) => [u.id, u]));
      const clientMap = new Map(clientList.map((c) => [c.id, c.tradeName]));

      const totalSoldEquipments = salesList
        .filter((s) => s.itemType === 'EQUIPAMENTO')
        .reduce((sum, s) => sum + s.quantity, 0);
      const totalSuppliedEquipments = shipmentsList
        .filter((s) => s.itemType === 'EQUIPAMENTO')
        .reduce((sum, s) => sum + s.quantity, 0);
      const totalInstalled = eqList.length;
      const activeEquipments = eqList.filter((e) => e.active).length;
      const comodatoCount = eqList.filter((e) => e.supplyMode === 'COMODATO').length;
      const totalBladesInstalled = eqList.reduce((sum, e) => sum + (e.bladeQuantity ?? 0), 0);

      const byState = new Map<string, number>();
      const byClient = new Map<string, { clientId: string; name: string; count: number; blades: number }>();
      const byUnit = new Map<string, { unitId: string; name: string; state: string; clientName: string; count: number; blades: number }>();
      const byModel = new Map<string, number>();

      for (const e of eqList) {
        const unit = unitMap.get(e.unitId);
        const uf = unit?.state ?? 'N/I';
        byState.set(uf, (byState.get(uf) ?? 0) + 1);

        const cEntry = byClient.get(e.clientId) ?? {
          clientId: e.clientId,
          name: clientMap.get(e.clientId) ?? 'Cliente',
          count: 0,
          blades: 0,
        };
        cEntry.count++;
        cEntry.blades += e.bladeQuantity ?? 0;
        byClient.set(e.clientId, cEntry);

        const uEntry = byUnit.get(e.unitId) ?? {
          unitId: e.unitId,
          name: unit?.name ?? 'Unidade',
          state: uf,
          clientName: clientMap.get(e.clientId) ?? 'Cliente',
          count: 0,
          blades: 0,
        };
        uEntry.count++;
        uEntry.blades += e.bladeQuantity ?? 0;
        byUnit.set(e.unitId, uEntry);

        byModel.set(e.model, (byModel.get(e.model) ?? 0) + 1);
      }

      const soldBlades = salesList
        .filter((s) => s.itemType === 'LAMINA')
        .reduce((sum, s) => sum + s.quantity, 0);

      return {
        kpis: {
          totalSoldEquipments,
          totalSuppliedEquipments,
          totalInstalled,
          activeEquipments,
          comodatoCount,
          totalBladesInstalled,
          coverageRatePercent:
            totalSuppliedEquipments > 0
              ? Number(((totalInstalled / totalSuppliedEquipments) * 100).toFixed(1))
              : null,
          bladeReplacementRate:
            totalBladesInstalled > 0
              ? Number((soldBlades / totalBladesInstalled).toFixed(2))
              : null,
        },
        byState: [...byState.entries()].map(([state, count]) => ({ state, count })),
        byClient: [...byClient.values()].sort((a, b) => b.count - a.count),
        byUnit: [...byUnit.values()].sort((a, b) => b.count - a.count),
        byModel: [...byModel.entries()].map(([model, count]) => ({ model, count })),
      };
    }
  );

  app.get(
    '/api/installed-base/shipments',
    { preHandler: [requirePermission('installed_base:read')] },
    async (request) => {
      const scope = await resolveUserScope(db, request.user);
      const list = scope.unrestricted
        ? await db.select().from(supplyShipments).orderBy(desc(supplyShipments.shipmentDate))
        : scope.clientIds.length > 0
          ? await db
              .select()
              .from(supplyShipments)
              .where(inArray(supplyShipments.clientId, scope.clientIds))
              .orderBy(desc(supplyShipments.shipmentDate))
          : [];
      const clientList = await db.select({ id: clients.id, tradeName: clients.tradeName }).from(clients);
      const clientMap = new Map(clientList.map((c) => [c.id, c.tradeName]));
      return {
        items: list.map((s) => ({
          ...s,
          clientName: clientMap.get(s.clientId) ?? '-',
        })),
      };
    }
  );

  app.post(
    '/api/installed-base/shipments',
    { preHandler: [requirePermission('installed_base:write')] },
    async (request, reply) => {
      const parsed = z
        .object({
          clientId: z.string().uuid(),
          unitId: z.string().uuid().nullable().optional(),
          shipmentDate: z.string().datetime(),
          documentNumber: z.string().max(80).nullable().optional(),
          itemType: z.enum(['EQUIPAMENTO', 'LAMINA', 'COMPONENTE']),
          productModel: z.string().min(1).max(120),
          supplyMode: z.enum(SUPPLY_MODES).default('VENDA'),
          quantity: z.number().int().positive(),
          notes: z.string().max(1000).nullable().optional(),
        })
        .safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, parsed.data.clientId)) {
        return reply.code(403).send({ error: 'Sem permissão para registrar remessa neste cliente.' });
      }
      if (parsed.data.unitId) {
        const check = await validateHierarchyChain(db, {
          clientId: parsed.data.clientId,
          unitId: parsed.data.unitId,
        });
        if (!check.ok) return reply.code(400).send({ error: check.error });
      }
      const [created] = await db
        .insert(supplyShipments)
        .values({
          ...parsed.data,
          shipmentDate: new Date(parsed.data.shipmentDate),
          createdByUserId: request.user.id,
        })
        .returning();
      return reply.code(201).send(created);
    }
  );
}

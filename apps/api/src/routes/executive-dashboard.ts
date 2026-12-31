import type { FastifyInstance } from 'fastify';
import { and, eq, gte, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { AppDatabase } from '../db/index.js';
import {
  alertParameters,
  areas,
  clients,
  commercialOpportunities,
  commercialSales,
  components,
  equipments,
  fieldActivities,
  operationalUnits,
  tags,
} from '../db/schema.js';
import { canAccessClient, requirePermission, resolveUserScope } from '../middleware/auth.js';
import { isValidUuid } from '../utils/validation.js';

/**
 * Dashboard Gerencial (tela inicial).
 * Todos os indicadores são calculados a partir dos dados reais do banco, respeitando
 * o escopo de acesso do usuário (empresa / unidade / área / equipamento).
 * Parâmetros de custo (preço das lâminas e vida útil de referência) são configuráveis
 * pelo gestor e ficam em alert_parameters.cost_config_json.
 */

export interface CostConfig {
  defaultBladePriceBrl?: number | null;
  bladePriceByModel?: Record<string, number>;
  referenceLifeHoursByType?: Record<string, number>;
}

const costConfigSchema = z.object({
  defaultBladePriceBrl: z.number().nonnegative().nullable().optional(),
  bladePriceByModel: z.record(z.string().min(1).max(80), z.number().nonnegative()).optional(),
  referenceLifeHoursByType: z.record(z.string().min(1).max(120), z.number().positive()).optional(),
});

const PERIOD_MONTHS: Record<string, number> = { '1m': 1, '3m': 3, '6m': 6, '12m': 12 };

function parseCapacityTph(specs: Record<string, unknown> | null | undefined): number | null {
  if (!specs) return null;
  const candidates = [
    specs.capacidade,
    (specs.fase40Mtpa as Record<string, unknown> | undefined)?.capProj,
    (specs.situacaoAtual as Record<string, unknown> | undefined)?.capProj,
  ];
  for (const c of candidates) {
    if (typeof c !== 'string') continue;
    const m = c.replace(/\./g, '').replace(',', '.').match(/(\d+(?:\.\d+)?)/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export async function registerExecutiveDashboardRoutes(app: FastifyInstance, db: AppDatabase) {
  async function loadCostConfig(): Promise<CostConfig> {
    const [row] = await db
      .select({ cost: alertParameters.costConfigJson })
      .from(alertParameters)
      .where(eq(alertParameters.key, 'DEFAULT'))
      .limit(1);
    return (row?.cost as CostConfig) ?? {};
  }

  app.get(
    '/api/dashboard/cost-config',
    { preHandler: [requirePermission('dashboard:read')] },
    async () => ({ config: await loadCostConfig() })
  );

  app.put(
    '/api/dashboard/cost-config',
    { preHandler: [requirePermission('alerts:configure')] },
    async (request, reply) => {
      const parsed = costConfigSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Parâmetros de custo inválidos', details: parsed.error.flatten() });
      }
      const [existing] = await db
        .select({ id: alertParameters.id })
        .from(alertParameters)
        .where(eq(alertParameters.key, 'DEFAULT'))
        .limit(1);
      if (existing) {
        await db
          .update(alertParameters)
          .set({ costConfigJson: parsed.data, updatedByUserId: request.user.id, updatedAt: new Date() })
          .where(eq(alertParameters.id, existing.id));
      } else {
        await db
          .insert(alertParameters)
          .values({ key: 'DEFAULT', costConfigJson: parsed.data, updatedByUserId: request.user.id });
      }
      return { config: parsed.data };
    }
  );

  app.get(
    '/api/dashboard/executive',
    { preHandler: [requirePermission('dashboard:read')] },
    async (request, reply) => {
      const q = request.query as {
        period?: string;
        clientId?: string;
        unitId?: string;
        areaId?: string;
        equipmentType?: string;
        componentType?: string;
      };

      if (q.clientId && !isValidUuid(q.clientId)) {
        return reply.code(400).send({ error: 'Identificador de cliente inválido.' });
      }
      if (q.unitId && !isValidUuid(q.unitId)) {
        return reply.code(400).send({ error: 'Identificador de unidade inválido.' });
      }
      if (q.areaId && !isValidUuid(q.areaId)) {
        return reply.code(400).send({ error: 'Identificador de área inválido.' });
      }

      const scope = await resolveUserScope(db, request.user);
      if (q.clientId && !canAccessClient(scope, q.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado a este cliente.' });
      }

      const now = new Date();
      const months = PERIOD_MONTHS[q.period ?? '6m'] ?? 6;
      const periodStart =
        q.period === 'ytd'
          ? new Date(now.getFullYear(), 0, 1)
          : new Date(now.getFullYear(), now.getMonth() - months + 1, 1);
      const periodMs = now.getTime() - periodStart.getTime();
      const prevStart = new Date(periodStart.getTime() - periodMs);

      // ---------- 1. Scoped hierarchy (parallelized for unrestricted users) ----------
      const [allClients, paramsRow, preUnits, preAreas, preTags, preEqs, preComps, preOpps, preSales] =
        scope.unrestricted
          ? await Promise.all([
              db.select().from(clients),
              db.select().from(alertParameters).where(eq(alertParameters.key, 'DEFAULT')).limit(1).then((r) => r[0] ?? null),
              db.select().from(operationalUnits),
              db.select().from(areas),
              db.select().from(tags),
              db.select().from(equipments),
              db.select().from(components),
              db.select().from(commercialOpportunities),
              db
                .select({
                  productModel: commercialSales.productModel,
                  unitPriceBrl: commercialSales.unitPriceBrl,
                  itemType: commercialSales.itemType,
                })
                .from(commercialSales),
            ])
          : await (async () => {
              const [cl, pr] = await Promise.all([
                scope.clientIds.length > 0
                  ? db.select().from(clients).where(inArray(clients.id, scope.clientIds))
                  : Promise.resolve([]),
                db.select().from(alertParameters).where(eq(alertParameters.key, 'DEFAULT')).limit(1).then((r) => r[0] ?? null),
              ]);
              return [cl, pr, null, null, null, null, null, null, null] as const;
            })();
      const allowedClientIds = allClients.map((c) => c.id);

      const greenMin = paramsRow?.greenMinPercent ?? 60;
      const yellowMin = paramsRow?.yellowMinPercent ?? 40;
      const costConfig = ((paramsRow?.costConfigJson as CostConfig) ?? {}) as CostConfig;

      const emptyFilters = {
        clients: allClients.map((c) => ({ id: c.id, name: c.tradeName })),
        units: [],
        areas: [],
        equipmentTypes: [],
        componentTypes: [],
      };

      if (allowedClientIds.length === 0) {
        return {
          generatedAt: now.toISOString(),
          period: { start: periodStart.toISOString(), end: now.toISOString() },
          thresholds: { greenMin, yellowMin },
          filters: emptyFilters,
          kpis: {
            empresas: 0,
            unidades: 0,
            transportadores: 0,
            componentesIma: 0,
            inspecoesPeriodo: 0,
            intervencoesPeriodo: 0,
            economiaEstimadaBrl: null,
          },
          statusComponentes: { operacional: 0, atencao: 0, critico: 0, semInspecao: 0, total: 0 },
          proximasSubstituicoes: { ate30: 0, de31a60: 0, de61a90: 0, acima90: 0, semProjecao: 0, total: 0 },
          desempenhoProdutos: [],
          evolucaoDesgaste: { months: [], series: [] },
          custoOperacional: null,
          topAtencao: [],
          parquePorCliente: [],
          oportunidades: [],
          costConfig,
        };
      }

      const unitList =
        preUnits ??
        (await db
          .select()
          .from(operationalUnits)
          .where(
            and(
              inArray(operationalUnits.clientId, allowedClientIds),
              ...(scope.unitIds.length > 0 ? [inArray(operationalUnits.id, scope.unitIds)] : [])
            )
          ));
      const unitIdsAll = unitList.map((u) => u.id);

      const areaList =
        preAreas ??
        (unitIdsAll.length > 0
          ? await db
              .select()
              .from(areas)
              .where(
                and(
                  inArray(areas.unitId, unitIdsAll),
                  ...(scope.areaIds.length > 0 ? [inArray(areas.id, scope.areaIds)] : [])
                )
              )
          : []);
      const areaIdsAll = areaList.map((a) => a.id);

      const [tagListAll, eqListAll, compListAll, oppList, salesList] =
        preTags && preEqs && preComps && preOpps && preSales
          ? [preTags, preEqs, preComps, preOpps, preSales]
          : await Promise.all([
              areaIdsAll.length > 0
                ? db.select().from(tags).where(inArray(tags.areaId, areaIdsAll))
                : Promise.resolve([]),
              areaIdsAll.length > 0
                ? db.select().from(equipments).where(inArray(equipments.areaId, areaIdsAll))
                : Promise.resolve([]),
              db.select().from(components).where(inArray(components.clientId, allowedClientIds)),
              db
                .select()
                .from(commercialOpportunities)
                .where(inArray(commercialOpportunities.clientId, allowedClientIds)),
              db
                .select({
                  productModel: commercialSales.productModel,
                  unitPriceBrl: commercialSales.unitPriceBrl,
                  itemType: commercialSales.itemType,
                })
                .from(commercialSales)
                .where(inArray(commercialSales.clientId, allowedClientIds)),
            ]);

      // ---------- 2. Apply analysis filters ----------
      const clientMap = new Map(allClients.map((c) => [c.id, c]));
      const unitMap = new Map(unitList.map((u) => [u.id, u]));
      const tagMapAll = new Map(tagListAll.map((t) => [t.id, t]));

      const equipmentTypeOptions = [
        ...new Set(tagListAll.map((t) => t.conveyorName.trim()).filter(Boolean)),
      ].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      const componentTypeOptions = [
        ...new Set(eqListAll.filter((e) => e.active).map((e) => e.equipmentType.trim()).filter(Boolean)),
      ].sort((a, b) => a.localeCompare(b, 'pt-BR'));

      const qEqType = q.equipmentType?.trim() ?? '';
      const qCompType = q.componentType?.trim() ?? '';

      const tagsF = tagListAll.filter(
        (t) =>
          (!q.clientId || t.clientId === q.clientId) &&
          (!q.unitId || t.unitId === q.unitId) &&
          (!q.areaId || t.areaId === q.areaId) &&
          (!qEqType || t.conveyorName.trim() === qEqType)
      );
      const tagIdSetF = new Set(tagsF.map((t) => t.id));

      let eqsF = eqListAll.filter(
        (e) =>
          e.active &&
          tagIdSetF.has(e.tagId) &&
          (!qCompType || e.equipmentType.trim() === qCompType)
      );
      if (!scope.unrestricted && scope.equipmentIds.length > 0) {
        eqsF = eqsF.filter((e) => scope.equipmentIds.includes(e.id));
      }
      const eqIdSetF = new Set(eqsF.map((e) => e.id));
      const eqTagIdSetF = new Set(eqsF.map((e) => e.tagId));
      const eqMap = new Map(eqsF.map((e) => [e.id, e]));
      const compsF = compListAll.filter((c) => eqIdSetF.has(c.equipmentId));
      const tagsInView = qCompType ? tagsF.filter((t) => eqTagIdSetF.has(t.id)) : tagsF;

      // Activities restricted to the filtered equipments, last 2 periods (for trends)
      const activities =
        eqIdSetF.size > 0
          ? await db
              .select()
              .from(fieldActivities)
              .where(
                and(
                  inArray(fieldActivities.equipmentId, [...eqIdSetF]),
                  gte(fieldActivities.startedAt, prevStart)
                )
              )
          : [];
      const actsPeriod = activities.filter((a) => new Date(a.startedAt) >= periodStart);

      // Latest inspection or blade replacement for each equipment (any date)
      const latestEvents =
        eqIdSetF.size > 0
          ? await db
              .select()
              .from(fieldActivities)
              .where(
                and(
                  inArray(fieldActivities.equipmentId, [...eqIdSetF]),
                  inArray(fieldActivities.activityType, ['INSPECAO', 'SUBSTITUICAO_LAMINA', 'TROCA_COMPONENTE'])
                )
              )
          : [];
      const eventTs = (ev: (typeof latestEvents)[number]) =>
        new Date(ev.finishedAt ?? ev.startedAt).getTime();
      const lastInspByEq = new Map<string, (typeof latestEvents)[number]>();
      const lastSwapByEq = new Map<string, (typeof latestEvents)[number]>();
      for (const ev of latestEvents) {
        if (ev.activityType === 'INSPECAO') {
          const cur = lastInspByEq.get(ev.equipmentId);
          if (!cur || eventTs(ev) > eventTs(cur)) lastInspByEq.set(ev.equipmentId, ev);
        } else {
          const cur = lastSwapByEq.get(ev.equipmentId);
          if (!cur || eventTs(ev) > eventTs(cur)) lastSwapByEq.set(ev.equipmentId, ev);
        }
      }

      // ---------- 3. KPIs ----------
      const componentesIma = eqsF.reduce((s, e) => s + (e.bladeQuantity || 0), 0);
      const clientIdsInView = new Set(tagsInView.map((t) => t.clientId));
      const unitIdsInView = new Set(tagsInView.map((t) => t.unitId));
      const inspecoesPeriodo = actsPeriod.filter((a) => a.activityType === 'INSPECAO').length;
      const intervencoesPeriodo = actsPeriod.filter((a) => a.activityType !== 'INSPECAO').length;

      // ---------- 4. Status dos componentes (ponderado pela quantidade instalada) ----------
      const status = { operacional: 0, atencao: 0, critico: 0, semInspecao: 0, total: 0 };
      const remainingByEq = new Map<string, number | null>();
      const isResetBySwap = (eqId: string): boolean => {
        const swap = lastSwapByEq.get(eqId);
        if (!swap) return false;
        const insp = lastInspByEq.get(eqId);
        return !insp || eventTs(swap) >= eventTs(insp);
      };
      for (const e of eqsF) {
        const qty = e.bladeQuantity || 1;
        const activeComp = compsF.find((c) => c.equipmentId === e.id && c.status === 'ATIVO');
        const lastInsp = lastInspByEq.get(e.id);
        const swappedAfterInsp = isResetBySwap(e.id);
        const remaining = swappedAfterInsp
          ? (e.currentRemainingPercent ?? 100)
          : (lastInsp?.remainingConditionPercent ??
            (e.lastInspectionAt ? e.currentRemainingPercent ?? activeComp?.remainingConditionPercent ?? null : null));
        remainingByEq.set(e.id, remaining ?? null);
        status.total += qty;
        if (remaining === null || remaining === undefined || (!lastInsp && !swappedAfterInsp && !e.lastInspectionAt)) {
          status.semInspecao += qty;
        } else if (remaining >= greenMin) status.operacional += qty;
        else if (remaining >= yellowMin) status.atencao += qty;
        else status.critico += qty;
      }

      // ---------- 5. Projeção de troca por equipamento ----------
      type Projection = {
        equipmentId: string;
        currentPercent: number;
        daysToSwap: number;
        projectedDate: string;
      };
      const projections: Projection[] = [];
      for (const e of eqsF) {
        if (isResetBySwap(e.id)) continue; // Brand-new blade cycle has no wear projection yet
        if (e.operationalCondition === 'DESATIVADO' || e.operationalCondition === 'PARADO') continue;
        const tag = tagMapAll.get(e.tagId);
        const activeComp = compsF.find((c) => c.equipmentId === e.id && c.status === 'ATIVO');
        const lastInsp = lastInspByEq.get(e.id);
        if (!activeComp && !lastInsp) continue;
        const measurements = (lastInsp?.measurementsJson ?? {}) as Record<string, unknown>;
        const initialMm = activeComp?.initialThicknessMm ?? 100;
        const limitMm = (initialMm * yellowMin) / 100;
        // Prefer recorded remainingConditionPercent when present so Donut == Top 5 == Asset Card
        const explicitRemPct = remainingByEq.get(e.id);
        const currentMmRaw =
          explicitRemPct != null
            ? (initialMm * explicitRemPct) / 100
            : (typeof measurements.espessura_mm === 'number' ? measurements.espessura_mm : null) ??
              activeComp?.currentThicknessMm ??
              null;
        const hours = lastInsp?.operatingHoursAtEvent ?? activeComp?.recordedOperatingHours ?? null;
        if (currentMmRaw == null || hours == null || hours <= 0) continue;
        const wearMm = initialMm - currentMmRaw;
        if (wearMm <= 0) continue;
        const rate = wearMm / hours;
        const remainingHours = Math.max(0, (currentMmRaw - limitMm) / rate);
        const dailyHours = tag?.dailyOperatingHours && tag.dailyOperatingHours > 0 ? tag.dailyOperatingHours : 20;
        const refDate = lastInsp ? new Date(lastInsp.startedAt) : e.lastInspectionAt ? new Date(e.lastInspectionAt) : now;
        const daysFromRef = Math.round(remainingHours / dailyHours);
        const projected = new Date(refDate.getTime() + daysFromRef * 86400_000);
        const daysToSwap = Math.round((projected.getTime() - now.getTime()) / 86400_000);
        projections.push({
          equipmentId: e.id,
          currentPercent: explicitRemPct != null ? Math.round(explicitRemPct) : Math.round((currentMmRaw / initialMm) * 100),
          daysToSwap,
          projectedDate: projected.toISOString(),
        });
      }

      const prox = { ate30: 0, de31a60: 0, de61a90: 0, acima90: 0, semProjecao: 0, total: 0 };
      const projByEq = new Map(projections.map((p) => [p.equipmentId, p]));
      for (const e of eqsF) {
        const qty = e.bladeQuantity || 1;
        prox.total += qty;
        const p = projByEq.get(e.id);
        if (!p) prox.semProjecao += qty;
        else if (p.daysToSwap <= 30) prox.ate30 += qty;
        else if (p.daysToSwap <= 60) prox.de31a60 += qty;
        else if (p.daysToSwap <= 90) prox.de61a90 += qty;
        else prox.acima90 += qty;
      }

      // ---------- 6. Desempenho dos produtos (vida útil média de ciclos encerrados) ----------
      const closed = compsF.filter((c) => c.status !== 'ATIVO' && (c.recordedOperatingHours ?? 0) > 0);
      const lifeByType = new Map<string, { sum: number; n: number }>();
      for (const c of closed) {
        const type = eqMap.get(c.equipmentId)?.equipmentType ?? c.componentType;
        const cur = lifeByType.get(type) ?? { sum: 0, n: 0 };
        cur.sum += c.recordedOperatingHours ?? 0;
        cur.n += 1;
        lifeByType.set(type, cur);
      }
      const desempenhoProdutos = [...lifeByType.entries()]
        .map(([type, v]) => ({ type, avgLifeHours: Math.round(v.sum / v.n), cycles: v.n }))
        .sort((a, b) => b.avgLifeHours - a.avgLifeHours);

      // ---------- 7. Evolução do desgaste médio (inspeções por mês) ----------
      const monthsList: string[] = [];
      for (let d = new Date(periodStart); d <= now; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
        monthsList.push(monthKey(d));
      }
      const wearAgg = new Map<string, Map<string, { sum: number; n: number }>>();
      for (const a of actsPeriod) {
        if (a.activityType !== 'INSPECAO' || a.remainingConditionPercent == null) continue;
        const type = eqMap.get(a.equipmentId)?.equipmentType ?? 'Outros';
        const mk = monthKey(new Date(a.startedAt));
        const byMonth = wearAgg.get(type) ?? new Map();
        const cur = byMonth.get(mk) ?? { sum: 0, n: 0 };
        cur.sum += 100 - a.remainingConditionPercent;
        cur.n += 1;
        byMonth.set(mk, cur);
        wearAgg.set(type, byMonth);
      }
      const evolucaoDesgaste = {
        months: monthsList,
        series: [...wearAgg.entries()].map(([type, byMonth]) => ({
          type,
          points: monthsList.map((m) => {
            const v = byMonth.get(m);
            return v ? Math.round(v.sum / v.n) : null;
          }),
        })),
      };

      // ---------- 8. Custo operacional ----------
      const salesPriceByModel = new Map<string, { sum: number; n: number }>();
      for (const s of salesList) {
        if (!s.unitPriceBrl || s.unitPriceBrl <= 0) continue;
        const k = s.productModel.trim().toUpperCase();
        const cur = salesPriceByModel.get(k) ?? { sum: 0, n: 0 };
        cur.sum += s.unitPriceBrl;
        cur.n += 1;
        salesPriceByModel.set(k, cur);
      }
      const priceFor = (model: string): number | null => {
        const k = model.trim().toUpperCase();
        const cfg = costConfig.bladePriceByModel ?? {};
        const cfgHit = Object.entries(cfg).find(([m]) => m.trim().toUpperCase() === k);
        if (cfgHit) return cfgHit[1];
        const sale = salesPriceByModel.get(k);
        if (sale) return sale.sum / sale.n;
        return costConfig.defaultBladePriceBrl ?? null;
      };
      const referenceLifeFor = (c: (typeof compsF)[number]): number | null => {
        const e = eqMap.get(c.equipmentId);
        return (
          c.expectedLifeHours ??
          e?.expectedBladeLifeHours ??
          (e ? costConfig.referenceLifeHoursByType?.[e.equipmentType] ?? null : null)
        );
      };

      const costWindow = (start: Date, end: Date) => {
        let total = 0;
        let hours = 0;
        let tonnes = 0;
        let economy = 0;
        let priced = 0;
        let cycles = 0;
        for (const c of closed) {
          const removed = c.removedAt ? new Date(c.removedAt) : null;
          if (!removed || removed < start || removed > end) continue;
          cycles += 1;
          const price = priceFor(c.model);
          const h = c.recordedOperatingHours ?? 0;
          if (price == null) continue;
          priced += 1;
          const cost = price * (c.quantity || 1);
          total += cost;
          hours += h;
          const tag = tagMapAll.get(eqMap.get(c.equipmentId)?.tagId ?? '');
          const cap = parseCapacityTph(tag?.technicalSpecsJson as Record<string, unknown>);
          if (cap) tonnes += h * cap;
          const ref = referenceLifeFor(c);
          if (ref && h > ref) economy += (h / ref - 1) * cost;
        }
        return {
          total,
          perHour: hours > 0 && priced > 0 ? total / hours : null,
          perTonne: tonnes > 0 && priced > 0 ? total / tonnes : null,
          economy: priced > 0 ? economy : null,
          priced,
          cycles,
        };
      };
      const cur = costWindow(periodStart, now);
      const prev = costWindow(prevStart, periodStart);
      const pct = (a: number | null, b: number | null) =>
        a != null && b != null && b > 0 ? Math.round(((a - b) / b) * 100) : null;
      const custoOperacional = {
        configured: cur.priced > 0 || prev.priced > 0,
        cyclesInPeriod: cur.cycles,
        pricedCycles: cur.priced,
        custoPorHoraBrl: cur.perHour,
        custoPorHoraVarPct: pct(cur.perHour, prev.perHour),
        custoPorToneladaBrl: cur.perTonne,
        custoPorToneladaVarPct: pct(cur.perTonne, prev.perTonne),
        economiaAcumuladaBrl: cur.economy,
        custoTotalBrl: cur.priced > 0 ? cur.total : null,
      };

      // ---------- 9. Top 5 equipamentos em atenção ----------
      const topAtencao = eqsF
        .map((e) => {
          const p = projByEq.get(e.id);
          const remaining = p?.currentPercent ?? remainingByEq.get(e.id) ?? null;
          const wear = remaining != null ? Math.max(0, Math.min(100, Math.round(100 - remaining))) : null;
          const tag = tagMapAll.get(e.tagId);
          const unit = unitMap.get(e.unitId);
          return {
            equipmentId: e.id,
            tagId: e.tagId,
            clientId: e.clientId,
            clientName: clientMap.get(e.clientId)?.tradeName ?? '-',
            unitName: unit?.name ?? '-',
            tagCode: tag?.code ?? '-',
            component: `${e.equipmentType} ${e.model}`.trim(),
            equipmentType: e.equipmentType,
            model: e.model,
            remainingPercent: remaining != null ? Math.round(remaining) : null,
            wearPercent: wear,
            projectedDate: p?.projectedDate ?? null,
            daysToSwap: p?.daysToSwap ?? null,
          };
        })
        .filter((x) => x.remainingPercent != null)
        .sort((a, b) => {
          if (a.daysToSwap != null && b.daysToSwap != null) return a.daysToSwap - b.daysToSwap;
          if (a.daysToSwap != null) return -1;
          if (b.daysToSwap != null) return 1;
          return (b.wearPercent ?? 0) - (a.wearPercent ?? 0);
        })
        .slice(0, 5);

      // ---------- 10. Parque de ativos por cliente ----------
      const parquePorCliente = [...clientIdsInView]
        .map((cid) => {
          const cTags = tagsInView.filter((t) => t.clientId === cid);
          const cEqs = eqsF.filter((e) => e.clientId === cid);
          const cClosed = closed.filter((c) => c.clientId === cid);
          return {
            clientId: cid,
            clientName: clientMap.get(cid)?.tradeName ?? '-',
            unidades: new Set(cTags.map((t) => t.unitId)).size,
            transportadores: cTags.length,
            componentes: cEqs.reduce((s, e) => s + (e.bladeQuantity || 0), 0),
            vidaUtilMediaHoras:
              cClosed.length > 0
                ? Math.round(cClosed.reduce((s, c) => s + (c.recordedOperatingHours ?? 0), 0) / cClosed.length)
                : null,
          };
        })
        .sort((a, b) => b.transportadores - a.transportadores);

      // ---------- 11. Oportunidades de redução de custos ----------
      const oportunidades = oppList
        .filter(
          (o) =>
            (!q.clientId || o.clientId === q.clientId) &&
            (!q.unitId || o.unitId === q.unitId) &&
            eqIdSetF.has(o.equipmentId)
        )
        .filter((o) => o.status !== 'PERDIDA')
        .sort((a, b) => (b.estimatedValueBrl ?? 0) - (a.estimatedValueBrl ?? 0))
        .slice(0, 6)
        .map((o) => ({
          id: o.id,
          titulo: o.triggerReason,
          produto: o.recommendedProduct,
          clientName: clientMap.get(o.clientId)?.tradeName ?? '-',
          unitName: unitMap.get(o.unitId)?.name ?? '-',
          valorBrl: o.estimatedValueBrl,
          status: o.status,
        }));

      return {
        generatedAt: now.toISOString(),
        period: { start: periodStart.toISOString(), end: now.toISOString() },
        thresholds: { greenMin, yellowMin },
        filters: {
          clients: allClients
            .map((c) => ({ id: c.id, name: c.tradeName.trim() }))
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
          units: unitList
            .map((u) => ({ id: u.id, clientId: u.clientId, name: u.name.trim() }))
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
          areas: areaList
            .map((a) => ({
              id: a.id,
              unitId: a.unitId,
              clientId: unitMap.get(a.unitId)?.clientId ?? '',
              name: a.name.trim(),
            }))
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
          equipmentTypes: equipmentTypeOptions,
          componentTypes: componentTypeOptions,
        },
        kpis: {
          empresas: clientIdsInView.size,
          unidades: unitIdsInView.size,
          transportadores: tagsInView.length,
          componentesIma,
          inspecoesPeriodo,
          intervencoesPeriodo,
          economiaEstimadaBrl: custoOperacional.economiaAcumuladaBrl,
        },
        statusComponentes: status,
        proximasSubstituicoes: prox,
        desempenhoProdutos,
        evolucaoDesgaste,
        custoOperacional,
        topAtencao,
        parquePorCliente,
        oportunidades,
        costConfig,
      };
    }
  );
}

import type { FastifyInstance } from 'fastify';
import { desc, eq, inArray } from 'drizzle-orm';
import { createCommercialSaleSchema, updateOpportunitySchema } from '@proflux/shared';
import type { AppDatabase } from '../db/index.js';
import {
  clients,
  commercialOpportunities,
  commercialSales,
  components,
  equipments,
} from '../db/schema.js';
import { canAccessClient, requirePermission, resolveUserScope, validateHierarchyChain } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { isValidUuid } from '../utils/validation.js';

export async function registerCommercialRoutes(app: FastifyInstance, db: AppDatabase) {
  // ---------------- SALES (SEPARATE FROM FIELD REPLACEMENTS) ----------------
  app.get(
    '/api/commercial/sales',
    { preHandler: [requirePermission('commercial:read')] },
    async (request) => {
      const scope = await resolveUserScope(db, request.user);
      if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) return { items: [] };
        const items = await db
          .select()
          .from(commercialSales)
          .where(inArray(commercialSales.clientId, scope.clientIds))
          .orderBy(desc(commercialSales.saleDate));
        return { items };
      }
      const items = await db
        .select()
        .from(commercialSales)
        .orderBy(desc(commercialSales.saleDate));
      return { items };
    }
  );

  app.post(
    '/api/commercial/sales',
    { preHandler: [requirePermission('commercial:write')] },
    async (request, reply) => {
      const parsed = createCommercialSaleSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, parsed.data.clientId)) {
        return reply.code(403).send({ error: 'Sem permissão para registrar venda neste cliente.' });
      }
      if (parsed.data.unitId) {
        const check = await validateHierarchyChain(db, {
          clientId: parsed.data.clientId,
          unitId: parsed.data.unitId,
        });
        if (!check.ok) return reply.code(400).send({ error: check.error });
      }
      const totalPriceBrl = Number((parsed.data.quantity * parsed.data.unitPriceBrl).toFixed(2));

      const [created] = await db
        .insert(commercialSales)
        .values({
          ...parsed.data,
          saleDate: new Date(parsed.data.saleDate),
          totalPriceBrl,
          createdByUserId: request.user.id,
        })
        .returning();

      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'CREATE_COMMERCIAL_SALE',
        entityType: 'COMMERCIAL_SALE',
        entityId: created.id,
        clientId: created.clientId,
        after: created,
        ipAddress: request.ip,
      });

      return reply.code(201).send(created);
    }
  );

  // ---------------- OPPORTUNITIES (EVIDENCE-LINKED) ----------------
  app.get(
    '/api/commercial/opportunities',
    { preHandler: [requirePermission('commercial:read')] },
    async (request) => {
      const scope = await resolveUserScope(db, request.user);
      if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) return { items: [] };
        const items = await db
          .select()
          .from(commercialOpportunities)
          .where(inArray(commercialOpportunities.clientId, scope.clientIds))
          .orderBy(desc(commercialOpportunities.createdAt));
        return { items };
      }
      const items = await db
        .select()
        .from(commercialOpportunities)
        .orderBy(desc(commercialOpportunities.createdAt));
      return { items };
    }
  );

  app.patch(
    '/api/commercial/opportunities/:id',
    { preHandler: [requirePermission('commercial:write')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador inválido.' });
      const parsed = updateOpportunitySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }
      const [existing] = await db
        .select()
        .from(commercialOpportunities)
        .where(eq(commercialOpportunities.id, id));
      if (!existing) return reply.code(404).send({ error: 'Oportunidade não encontrada.' });
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, existing.clientId)) {
        return reply.code(403).send({ error: 'Sem permissão para alterar oportunidade deste cliente.' });
      }

      const [updated] = await db
        .update(commercialOpportunities)
        .set({
          status: parsed.data.status,
          estimatedValueBrl: parsed.data.estimatedValueBrl ?? existing.estimatedValueBrl,
          notes: parsed.data.notes ?? existing.notes,
          ownerUserId: request.user.id,
          updatedAt: new Date(),
        })
        .where(eq(commercialOpportunities.id, id))
        .returning();

      return reply.send(updated);
    }
  );

  // ---------------- COMMERCIAL INTELLIGENCE DASHBOARD ----------------
  app.get(
    '/api/commercial/intelligence',
    { preHandler: [requirePermission('commercial:read')] },
    async (request) => {
      const scope = await resolveUserScope(db, request.user);
      if (!scope.unrestricted && scope.clientIds.length === 0) {
        return {
          kpis: { totalRevenueBrl: 0, totalSalesCount: 0, openOpportunities: 0, equipmentsNeedingIntervention: 0 },
          demandForecast: { sufficientData: false, message: 'Sem dados disponíveis no escopo atual.', estimatedMonthlyBlades: null },
          topBladeBuyers: [],
          topSellingModels: [],
          monthlyConsumption: [],
          nearReplacement: [],
          opportunities: [],
        };
      }
      const [sales, opps, eqList, compList, clientList] = scope.unrestricted
        ? await Promise.all([
            db.select().from(commercialSales),
            db.select().from(commercialOpportunities),
            db.select().from(equipments),
            db.select().from(components),
            db.select().from(clients),
          ])
        : await Promise.all([
            db.select().from(commercialSales).where(inArray(commercialSales.clientId, scope.clientIds)),
            db.select().from(commercialOpportunities).where(inArray(commercialOpportunities.clientId, scope.clientIds)),
            db.select().from(equipments).where(inArray(equipments.clientId, scope.clientIds)),
            db.select().from(components).where(inArray(components.clientId, scope.clientIds)),
            db.select().from(clients).where(inArray(clients.id, scope.clientIds)),
          ]);

      const clientMap = new Map(clientList.map((c) => [c.id, c.tradeName]));

      // Top blade-buying clients (strictly from commercialSales, NOT field replacements)
      const bladeBuyers = new Map<string, { clientId: string; clientName: string; bladeQuantity: number; revenueBrl: number }>();
      const topModels = new Map<string, { model: string; quantity: number; revenueBrl: number }>();
      const monthlySales = new Map<string, { month: string; quantity: number; revenueBrl: number }>();

      for (const s of sales) {
        if (s.itemType === 'LAMINA') {
          const cur = bladeBuyers.get(s.clientId) ?? {
            clientId: s.clientId,
            clientName: clientMap.get(s.clientId) ?? 'Cliente',
            bladeQuantity: 0,
            revenueBrl: 0,
          };
          cur.bladeQuantity += s.quantity;
          cur.revenueBrl += s.totalPriceBrl;
          bladeBuyers.set(s.clientId, cur);
        }

        const m = topModels.get(s.productModel) ?? {
          model: s.productModel,
          quantity: 0,
          revenueBrl: 0,
        };
        m.quantity += s.quantity;
        m.revenueBrl += s.totalPriceBrl;
        topModels.set(s.productModel, m);

        const ym = `${s.saleDate.getFullYear()}-${String(s.saleDate.getMonth() + 1).padStart(2, '0')}`;
        const ms = monthlySales.get(ym) ?? { month: ym, quantity: 0, revenueBrl: 0 };
        ms.quantity += s.quantity;
        ms.revenueBrl += s.totalPriceBrl;
        monthlySales.set(ym, ms);
      }

      // Components near replacement (< 60% remaining condition)
      const nearReplacement = eqList
        .filter(
          (e) =>
            e.active &&
            typeof e.currentRemainingPercent === 'number' &&
            e.currentRemainingPercent < 60
        )
        .map((e) => ({
          equipmentId: e.id,
          clientId: e.clientId,
          clientName: clientMap.get(e.clientId) ?? 'Cliente',
          model: e.model,
          bladeModel: e.bladeModel,
          bladeQuantity: e.bladeQuantity,
          remainingConditionPercent: e.currentRemainingPercent,
          operationalCondition: e.operationalCondition,
        }));

      // Demand forecast: only compute when >= 3 closed blade cycles exist
      const closedBlades = compList.filter(
        (c) => c.componentType === 'LAMINA' && c.status !== 'ATIVO' && typeof c.calendarDays === 'number' && c.calendarDays > 0
      );

      let demandForecast: {
        sufficientData: boolean;
        message: string;
        estimatedMonthlyBlades: number | null;
      };
      if (closedBlades.length >= 3) {
        const avgDays =
          closedBlades.reduce((s, c) => s + (c.calendarDays ?? 0), 0) / closedBlades.length;
        const totalActiveBlades = eqList
          .filter((e) => e.active)
          .reduce((s, e) => s + (e.bladeQuantity ?? 0), 0);
        const monthlyRate = avgDays > 0 ? Number(((totalActiveBlades / avgDays) * 30).toFixed(1)) : 0;
        demandForecast = {
          sufficientData: true,
          message: `Baseado em ${closedBlades.length} ciclos encerrados (média de ${avgDays.toFixed(1)} dias corridos por ciclo).`,
          estimatedMonthlyBlades: monthlyRate,
        };
      } else {
        demandForecast = {
          sufficientData: false,
          message: `Dados históricos insuficientes (${closedBlades.length}/3 ciclos de substituição encerrados necessários para previsão estatística).`,
          estimatedMonthlyBlades: null,
        };
      }

      const eqMap = new Map(eqList.map((e) => [e.id, `${e.manufacturer} ${e.model}`]));

      return {
        kpis: {
          totalRevenueBrl: Number(sales.reduce((s, x) => s + x.totalPriceBrl, 0).toFixed(2)),
          totalSalesCount: sales.length,
          openOpportunities: opps.filter(
            (o) => o.status === 'IDENTIFICADA' || o.status === 'QUALIFICADA' || o.status === 'PROPOSTA_ENVIADA'
          ).length,
          equipmentsNeedingIntervention: nearReplacement.length,
        },
        demandForecast,
        topBladeBuyers: [...bladeBuyers.values()].sort((a, b) => b.bladeQuantity - a.bladeQuantity),
        topSellingModels: [...topModels.values()].sort((a, b) => b.quantity - a.quantity),
        monthlyConsumption: [...monthlySales.values()].sort((a, b) => a.month.localeCompare(b.month)),
        nearReplacement,
        opportunities: opps.map((o) => ({
          ...o,
          clientName: clientMap.get(o.clientId) ?? '-',
          equipmentModel: eqMap.get(o.equipmentId) ?? '-',
        })),
      };
    }
  );
}

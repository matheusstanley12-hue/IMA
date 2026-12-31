import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray } from 'drizzle-orm';
import * as XLSX from 'xlsx';
import {
  createAreaSchema,
  createClientSchema,
  createComponentSchema,
  createEquipmentSchema,
  createSubareaSchema,
  createTagSchema,
  createUnitSchema,
} from '@proflux/shared';
import type { AppDatabase } from '../db/index.js';
import {
  alerts,
  areas,
  clients,
  components,
  equipments,
  fieldActivities,
  operationalUnits,
  subareas,
  tags,
  technicalReports,
} from '../db/schema.js';
import {
  canAccessClient,
  requirePermission,
  resolveUserScope,
  validateHierarchyChain,
} from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { isValidExcelBuffer, isValidUuid } from '../utils/validation.js';
import { BRAZILIAN_STATES, OPERATIONAL_CONDITIONS, SCRAPER_POSITIONS, SUPPLY_MODES } from '@proflux/shared';
import { z } from 'zod';

export async function registerHierarchyRoutes(app: FastifyInstance, db: AppDatabase) {
  // ---------------- CLIENTS ----------------
  app.get(
    '/api/clients',
    { preHandler: [requirePermission('hierarchy:read')] },
    async (request) => {
      const scope = await resolveUserScope(db, request.user);
      if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) return { items: [] };
        const items = await db
          .select()
          .from(clients)
          .where(inArray(clients.id, scope.clientIds))
          .orderBy(clients.tradeName);
        return { items };
      }
      const items = await db.select().from(clients).orderBy(clients.tradeName);
      return { items };
    }
  );

  app.post(
    '/api/clients',
    { preHandler: [requirePermission('hierarchy:write')] },
    async (request, reply) => {
      const parsed = createClientSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }
      const cnpjClean = parsed.data.cnpj.replace(/\D/g, '');
      if (cnpjClean.length !== 14) {
        return reply.code(400).send({ error: 'CNPJ deve conter 14 dígitos.' });
      }
      const existing = await db.select().from(clients).where(eq(clients.cnpj, cnpjClean));
      if (existing.length > 0) {
        return reply.code(409).send({ error: 'Cliente com este CNPJ já cadastrado.' });
      }
      const [created] = await db
        .insert(clients)
        .values({ ...parsed.data, cnpj: cnpjClean })
        .returning();

      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'CREATE_CLIENT',
        entityType: 'CLIENT',
        entityId: created.id,
        clientId: created.id,
        after: created,
        ipAddress: request.ip,
      });

      return reply.code(201).send(created);
    }
  );

  app.patch(
    '/api/clients/:id',
    { preHandler: [requirePermission('hierarchy:write')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de cliente inválido.' });
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, id)) {
        return reply.code(403).send({ error: 'Acesso negado a este cliente.' });
      }
      const body = request.body as {
        legalName?: string;
        tradeName?: string;
        segment?: string | null;
        contactName?: string | null;
        contactEmail?: string | null;
        contactPhone?: string | null;
        active?: boolean;
      };
      const [existing] = await db.select().from(clients).where(eq(clients.id, id));
      if (!existing) return reply.code(404).send({ error: 'Cliente não encontrado.' });
      const [updated] = await db
        .update(clients)
        .set({
          legalName: body.legalName ?? existing.legalName,
          tradeName: body.tradeName ?? existing.tradeName,
          segment: body.segment !== undefined ? body.segment : existing.segment,
          contactName: body.contactName !== undefined ? body.contactName : existing.contactName,
          contactEmail: body.contactEmail !== undefined ? body.contactEmail : existing.contactEmail,
          contactPhone: body.contactPhone !== undefined ? body.contactPhone : existing.contactPhone,
          active: body.active !== undefined ? body.active : existing.active,
          updatedAt: new Date(),
        })
        .where(eq(clients.id, id))
        .returning();
      return reply.send(updated);
    }
  );

  app.delete(
    '/api/clients/:id',
    { preHandler: [requirePermission('hierarchy:write')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de cliente inválido.' });
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, id)) {
        return reply.code(403).send({ error: 'Acesso negado a este cliente.' });
      }
      const [existing] = await db.select().from(clients).where(eq(clients.id, id));
      if (!existing) return reply.code(404).send({ error: 'Cliente não encontrado.' });
      await db.delete(clients).where(eq(clients.id, id));
      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'DELETE_CLIENT',
        entityType: 'CLIENT',
        entityId: id,
        clientId: id,
        before: existing,
        ipAddress: request.ip,
      });
      return reply.send({ deleted: true });
    }
  );

  // ---------------- OPERATIONAL UNITS ----------------
  app.get(
    '/api/units',
    { preHandler: [requirePermission('hierarchy:read')] },
    async (request, reply) => {
      const { clientId } = request.query as { clientId?: string };
      if (clientId && !isValidUuid(clientId)) {
        return reply.code(400).send({ error: 'Identificador de cliente inválido.' });
      }
      const scope = await resolveUserScope(db, request.user);

      if (clientId && !canAccessClient(scope, clientId)) {
        return reply.code(403).send({ error: 'Sem permissão para acessar unidades deste cliente.' });
      }

      const conditions = [];
      if (clientId) conditions.push(eq(operationalUnits.clientId, clientId));
      else if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) return { items: [] };
        conditions.push(inArray(operationalUnits.clientId, scope.clientIds));
      }
      if (!scope.unrestricted && scope.unitIds.length > 0) {
        conditions.push(inArray(operationalUnits.id, scope.unitIds));
      }

      const items =
        conditions.length > 0
          ? await db
              .select()
              .from(operationalUnits)
              .where(and(...conditions))
              .orderBy(operationalUnits.name)
          : await db.select().from(operationalUnits).orderBy(operationalUnits.name);

      return { items };
    }
  );

  app.post(
    '/api/units',
    { preHandler: [requirePermission('hierarchy:write')] },
    async (request, reply) => {
      const parsed = createUnitSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }
      const [client] = await db
        .select()
        .from(clients)
        .where(eq(clients.id, parsed.data.clientId));
      if (!client) {
        return reply.code(404).send({ error: 'Cliente informado não existe.' });
      }
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, client.id)) {
        return reply.code(403).send({ error: 'Sem permissão para criar unidade neste cliente.' });
      }
      try {
        const [created] = await db.insert(operationalUnits).values(parsed.data).returning();
        await writeAuditLog(db, {
          userId: request.user.id,
          userRole: request.user.role,
          action: 'CREATE_UNIT',
          entityType: 'OPERATIONAL_UNIT',
          entityId: created.id,
          clientId: created.clientId,
          after: created,
          ipAddress: request.ip,
        });
        return reply.code(201).send(created);
      } catch {
        return reply.code(409).send({ error: 'Código de unidade já cadastrado para este cliente.' });
      }
    }
  );

  // ---------------- AREAS ----------------
  app.get(
    '/api/areas',
    { preHandler: [requirePermission('hierarchy:read')] },
    async (request, reply) => {
      const { unitId } = request.query as { unitId?: string };
      if (unitId && !isValidUuid(unitId)) {
        return reply.code(400).send({ error: 'Identificador de unidade inválido.' });
      }
      const scope = await resolveUserScope(db, request.user);

      if (unitId) {
        const check = await validateHierarchyChain(db, { unitId });
        if (!check.ok || !check.resolved) {
          return reply.code(404).send({ error: check.error });
        }
        if (!canAccessClient(scope, check.resolved.clientId)) {
          return reply.code(403).send({ error: 'Acesso negado a esta unidade.' });
        }
        const items = await db
          .select()
          .from(areas)
          .where(eq(areas.unitId, unitId))
          .orderBy(areas.name);
        return { items };
      }

      if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) return { items: [] };
        const allowedUnits = await db
          .select({ id: operationalUnits.id })
          .from(operationalUnits)
          .where(inArray(operationalUnits.clientId, scope.clientIds));
        const unitIds = allowedUnits.map((u) => u.id);
        if (unitIds.length === 0) return { items: [] };
        const items = await db
          .select()
          .from(areas)
          .where(inArray(areas.unitId, unitIds))
          .orderBy(areas.name);
        return { items };
      }

      const items = await db.select().from(areas).orderBy(areas.name);
      return { items };
    }
  );

  app.post(
    '/api/areas',
    { preHandler: [requirePermission('hierarchy:write')] },
    async (request, reply) => {
      const parsed = createAreaSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }
      const check = await validateHierarchyChain(db, { unitId: parsed.data.unitId });
      if (!check.ok || !check.resolved) {
        return reply.code(400).send({ error: check.error });
      }
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, check.resolved.clientId)) {
        return reply.code(403).send({ error: 'Sem permissão para criar área nesta unidade.' });
      }
      try {
        const [created] = await db.insert(areas).values(parsed.data).returning();
        await writeAuditLog(db, {
          userId: request.user.id,
          userRole: request.user.role,
          action: 'CREATE_AREA',
          entityType: 'AREA',
          entityId: created.id,
          clientId: check.resolved.clientId,
          after: created,
          ipAddress: request.ip,
        });
        return reply.code(201).send(created);
      } catch {
        return reply.code(409).send({ error: 'Código de área já cadastrado nesta unidade.' });
      }
    }
  );

  // ---------------- SUBAREAS (MULTI-LEVEL) ----------------
  app.get(
    '/api/subareas',
    { preHandler: [requirePermission('hierarchy:read')] },
    async (request, reply) => {
      const { areaId } = request.query as { areaId?: string };
      if (areaId && !isValidUuid(areaId)) {
        return reply.code(400).send({ error: 'Identificador de área inválido.' });
      }
      const scope = await resolveUserScope(db, request.user);

      if (areaId) {
        const check = await validateHierarchyChain(db, { areaId });
        if (!check.ok || !check.resolved) {
          return reply.code(404).send({ error: check.error });
        }
        if (!canAccessClient(scope, check.resolved.clientId)) {
          return reply.code(403).send({ error: 'Acesso negado a esta área.' });
        }
        const items = await db
          .select()
          .from(subareas)
          .where(eq(subareas.areaId, areaId))
          .orderBy(subareas.level, subareas.name);
        return { items };
      }

      if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) return { items: [] };
        const allowedUnits = await db
          .select({ id: operationalUnits.id })
          .from(operationalUnits)
          .where(inArray(operationalUnits.clientId, scope.clientIds));
        const unitIds = allowedUnits.map((u) => u.id);
        if (unitIds.length === 0) return { items: [] };
        const allowedAreas = await db
          .select({ id: areas.id })
          .from(areas)
          .where(inArray(areas.unitId, unitIds));
        const areaIds = allowedAreas.map((a) => a.id);
        if (areaIds.length === 0) return { items: [] };
        const items = await db
          .select()
          .from(subareas)
          .where(inArray(subareas.areaId, areaIds))
          .orderBy(subareas.level, subareas.name);
        return { items };
      }

      const items = await db
        .select()
        .from(subareas)
        .orderBy(subareas.level, subareas.name);
      return { items };
    }
  );

  app.post(
    '/api/subareas',
    { preHandler: [requirePermission('hierarchy:write')] },
    async (request, reply) => {
      const parsed = createSubareaSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }
      const areaCheck = await validateHierarchyChain(db, { areaId: parsed.data.areaId });
      if (!areaCheck.ok || !areaCheck.resolved) {
        return reply.code(400).send({ error: areaCheck.error });
      }
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, areaCheck.resolved.clientId)) {
        return reply.code(403).send({ error: 'Sem permissão para criar subárea nesta área.' });
      }
      let level = parsed.data.level;
      if (parsed.data.parentSubareaId) {
        const [parent] = await db
          .select()
          .from(subareas)
          .where(eq(subareas.id, parsed.data.parentSubareaId));
        if (!parent || parent.areaId !== parsed.data.areaId) {
          return reply.code(400).send({ error: 'Subárea pai não pertence à área selecionada.' });
        }
        level = parent.level + 1;
      }
      try {
        const [created] = await db
          .insert(subareas)
          .values({ ...parsed.data, level })
          .returning();
        return reply.code(201).send(created);
      } catch {
        return reply.code(409).send({ error: 'Código de subárea já cadastrado nesta área.' });
      }
    }
  );

  // ---------------- TAGS / CONVEYORS ----------------
  app.get(
    '/api/tags',
    { preHandler: [requirePermission('hierarchy:read')] },
    async (request, reply) => {
      const { clientId, unitId, areaId } = request.query as {
        clientId?: string;
        unitId?: string;
        areaId?: string;
      };
      for (const [lbl, val] of [['cliente', clientId], ['unidade', unitId], ['área', areaId]] as const) {
        if (val && !isValidUuid(val)) {
          return reply.code(400).send({ error: `Identificador de ${lbl} inválido.` });
        }
      }
      const scope = await resolveUserScope(db, request.user);
      if (clientId && !canAccessClient(scope, clientId)) {
        return reply.code(403).send({ error: 'Acesso negado a este cliente.' });
      }

      const conditions = [];
      if (clientId) conditions.push(eq(tags.clientId, clientId));
      else if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) return { items: [] };
        conditions.push(inArray(tags.clientId, scope.clientIds));
      }
      if (unitId) conditions.push(eq(tags.unitId, unitId));
      if (areaId) conditions.push(eq(tags.areaId, areaId));

      const items =
        conditions.length > 0
          ? await db.select().from(tags).where(and(...conditions)).orderBy(tags.code)
          : await db.select().from(tags).orderBy(tags.code);
      return { items };
    }
  );

  app.post(
    '/api/tags',
    { preHandler: [requirePermission('hierarchy:write')] },
    async (request, reply) => {
      const parsed = createTagSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }

      const check = await validateHierarchyChain(db, {
        unitId: parsed.data.unitId,
        areaId: parsed.data.areaId,
      });
      if (!check.ok || !check.resolved) {
        return reply.code(400).send({ error: check.error });
      }
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, check.resolved.clientId)) {
        return reply.code(403).send({ error: 'Sem permissão para criar TAG nesta unidade.' });
      }

      if (parsed.data.subareaId) {
        const [sub] = await db
          .select()
          .from(subareas)
          .where(eq(subareas.id, parsed.data.subareaId));
        if (!sub || sub.areaId !== parsed.data.areaId) {
          return reply.code(400).send({ error: 'Subárea não pertence à área selecionada.' });
        }
      }

      try {
        const [created] = await db
          .insert(tags)
          .values({
            ...parsed.data,
            clientId: check.resolved.clientId,
          })
          .returning();

        await writeAuditLog(db, {
          userId: request.user.id,
          userRole: request.user.role,
          action: 'CREATE_TAG',
          entityType: 'TAG',
          entityId: created.id,
          clientId: created.clientId,
          after: created,
          ipAddress: request.ip,
        });
        return reply.code(201).send(created);
      } catch {
        return reply.code(409).send({ error: 'Código de TAG já cadastrado nesta unidade.' });
      }
    }
  );

  // ---------------- EQUIPMENTS ----------------
  app.get(
    '/api/equipments',
    { preHandler: [requirePermission('equipment:read')] },
    async (request, reply) => {
      const { clientId, unitId, areaId, tagId } = request.query as {
        clientId?: string;
        unitId?: string;
        areaId?: string;
        tagId?: string;
      };
      for (const [lbl, val] of [['cliente', clientId], ['unidade', unitId], ['área', areaId], ['TAG', tagId]] as const) {
        if (val && !isValidUuid(val)) {
          return reply.code(400).send({ error: `Identificador de ${lbl} inválido.` });
        }
      }
      const scope = await resolveUserScope(db, request.user);
      if (clientId && !canAccessClient(scope, clientId)) {
        return reply.code(403).send({ error: 'Acesso negado a este cliente.' });
      }

      const conditions = [];
      if (clientId) conditions.push(eq(equipments.clientId, clientId));
      else if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) return { items: [] };
        conditions.push(inArray(equipments.clientId, scope.clientIds));
      }
      if (unitId) conditions.push(eq(equipments.unitId, unitId));
      if (areaId) conditions.push(eq(equipments.areaId, areaId));
      if (tagId) conditions.push(eq(equipments.tagId, tagId));

      const items =
        conditions.length > 0
          ? await db
              .select()
              .from(equipments)
              .where(and(...conditions))
              .orderBy(desc(equipments.createdAt))
          : await db.select().from(equipments).orderBy(desc(equipments.createdAt));

      return { items };
    }
  );

  app.post(
    '/api/equipments',
    { preHandler: [requirePermission('equipment:write')] },
    async (request, reply) => {
      const parsed = createEquipmentSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }

      const check = await validateHierarchyChain(db, { tagId: parsed.data.tagId });
      if (!check.ok || !check.resolved || !check.resolved.unitId || !check.resolved.areaId) {
        return reply.code(400).send({ error: check.error ?? 'TAG inválida.' });
      }
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, check.resolved.clientId)) {
        return reply.code(403).send({ error: 'Sem permissão para criar equipamento nesta TAG.' });
      }

      const [created] = await db
        .insert(equipments)
        .values({
          ...parsed.data,
          clientId: check.resolved.clientId,
          unitId: check.resolved.unitId,
          areaId: check.resolved.areaId,
          installedAt: parsed.data.installedAt ? new Date(parsed.data.installedAt) : null,
        })
        .returning();

      // Auto-register initial active blade component cycle if blade model is specified
      if (parsed.data.bladeModel) {
        await db.insert(components).values({
          equipmentId: created.id,
          clientId: created.clientId,
          componentType: 'LAMINA',
          manufacturer: parsed.data.manufacturer,
          model: parsed.data.bladeModel,
          material: parsed.data.bladeMaterial ?? null,
          quantity: parsed.data.bladeQuantity,
          cycleNumber: 1,
          installedAt: created.installedAt ?? new Date(),
          expectedLifeHours: parsed.data.expectedBladeLifeHours ?? null,
          initialThicknessMm: 100,
          currentThicknessMm: 100,
          remainingConditionPercent: 100,
          status: 'ATIVO',
        });
      }

      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'CREATE_EQUIPMENT',
        entityType: 'EQUIPMENT',
        entityId: created.id,
        clientId: created.clientId,
        after: created,
        ipAddress: request.ip,
      });

      return reply.code(201).send(created);
    }
  );

  app.get(
    '/api/equipments/:id/history',
    { preHandler: [requirePermission('equipment:read')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de equipamento inválido.' });
      const [eqRow] = await db.select().from(equipments).where(eq(equipments.id, id));
      if (!eqRow) return reply.code(404).send({ error: 'Equipamento não encontrado.' });

      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, eqRow.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado a este equipamento.' });
      }

      const [tagRow] = await db.select().from(tags).where(eq(tags.id, eqRow.tagId));
      const compRows = await db
        .select()
        .from(components)
        .where(eq(components.equipmentId, id))
        .orderBy(desc(components.cycleNumber), desc(components.installedAt));

      const actRows = await db
        .select()
        .from(fieldActivities)
        .where(eq(fieldActivities.equipmentId, id))
        .orderBy(desc(fieldActivities.startedAt));

      return {
        equipment: eqRow,
        tag: tagRow ?? null,
        components: compRows,
        histories: {
          installations: actRows.filter(
            (a) =>
              a.activityType === 'INSTALACAO_RASPADOR' ||
              a.activityType === 'INSTALACAO_EQUIPAMENTO'
          ),
          inspections: actRows.filter((a) => a.activityType === 'INSPECAO'),
          replacements: actRows.filter(
            (a) =>
              a.activityType === 'SUBSTITUICAO_LAMINA' || a.activityType === 'TROCA_COMPONENTE'
          ),
          occurrences: actRows.filter((a) => a.activityType === 'REGISTRO_OCORRENCIA'),
        },
      };
    }
  );

  // ---------------- COMPONENTS ----------------
  app.get(
    '/api/components',
    { preHandler: [requirePermission('equipment:read')] },
    async (request, reply) => {
      const { equipmentId } = request.query as { equipmentId?: string };
      if (equipmentId && !isValidUuid(equipmentId)) {
        return reply.code(400).send({ error: 'Identificador de equipamento inválido.' });
      }
      const scope = await resolveUserScope(db, request.user);

      if (equipmentId) {
        const check = await validateHierarchyChain(db, { equipmentId });
        if (!check.ok || !check.resolved) return reply.code(404).send({ error: check.error });
        if (!canAccessClient(scope, check.resolved.clientId)) {
          return reply.code(403).send({ error: 'Acesso negado.' });
        }
        const items = await db
          .select()
          .from(components)
          .where(eq(components.equipmentId, equipmentId))
          .orderBy(desc(components.cycleNumber));
        return { items };
      }

      const items = scope.unrestricted
        ? await db.select().from(components).orderBy(desc(components.createdAt))
        : scope.clientIds.length > 0
          ? await db
              .select()
              .from(components)
              .where(inArray(components.clientId, scope.clientIds))
              .orderBy(desc(components.createdAt))
          : [];
      return { items };
    }
  );

  app.post(
    '/api/components',
    { preHandler: [requirePermission('equipment:write')] },
    async (request, reply) => {
      const parsed = createComponentSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }
      const check = await validateHierarchyChain(db, { equipmentId: parsed.data.equipmentId });
      if (!check.ok || !check.resolved) {
        return reply.code(400).send({ error: check.error });
      }
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, check.resolved.clientId)) {
        return reply.code(403).send({ error: 'Sem permissão para criar componente neste equipamento.' });
      }
      const existingCycles = await db
        .select()
        .from(components)
        .where(
          and(
            eq(components.equipmentId, parsed.data.equipmentId),
            eq(components.componentType, parsed.data.componentType)
          )
        );
      const nextCycle =
        existingCycles.reduce((max, c) => Math.max(max, c.cycleNumber), 0) + 1;

      const [created] = await db
        .insert(components)
        .values({
          ...parsed.data,
          clientId: check.resolved.clientId,
          cycleNumber: nextCycle,
          installedAt: new Date(parsed.data.installedAt),
          currentThicknessMm: parsed.data.initialThicknessMm ?? null,
          status: 'ATIVO',
        })
        .returning();

      return reply.code(201).send(created);
    }
  );

  app.delete(
    '/api/units/:id',
    { preHandler: [requirePermission('hierarchy:write')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador inválido.' });
      const [existing] = await db.select().from(operationalUnits).where(eq(operationalUnits.id, id));
      if (!existing) return reply.code(404).send({ error: 'Unidade não encontrada.' });
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, existing.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }
      await db.delete(operationalUnits).where(eq(operationalUnits.id, id));
      return reply.send({ deleted: true });
    }
  );

  app.delete(
    '/api/areas/:id',
    { preHandler: [requirePermission('hierarchy:write')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador inválido.' });
      const check = await validateHierarchyChain(db, { areaId: id });
      if (!check.ok || !check.resolved) return reply.code(404).send({ error: 'Área não encontrada.' });
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, check.resolved.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }
      await db.delete(areas).where(eq(areas.id, id));
      return reply.send({ deleted: true });
    }
  );

  app.delete(
    '/api/subareas/:id',
    { preHandler: [requirePermission('hierarchy:write')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador inválido.' });
      const [existing] = await db.select().from(subareas).where(eq(subareas.id, id));
      if (!existing) return reply.code(404).send({ error: 'Subárea não encontrada.' });
      const check = await validateHierarchyChain(db, { areaId: existing.areaId });
      if (!check.ok || !check.resolved) return reply.code(404).send({ error: 'Área não encontrada.' });
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, check.resolved.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }
      await db.delete(subareas).where(eq(subareas.id, id));
      return reply.send({ deleted: true });
    }
  );

  app.delete(
    '/api/tags/:id',
    { preHandler: [requirePermission('hierarchy:write')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador inválido.' });
      const [existing] = await db.select().from(tags).where(eq(tags.id, id));
      if (!existing) return reply.code(404).send({ error: 'TAG não encontrada.' });
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, existing.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }
      await db.delete(tags).where(eq(tags.id, id));
      return reply.send({ deleted: true });
    }
  );

  app.patch(
    '/api/tags/:id',
    { preHandler: [requirePermission('hierarchy:write')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador inválido.' });
      const body = request.body as Record<string, unknown>;
      const patchSchema = z.object({
        code: z.string().min(1).max(60).optional(),
        name: z.string().min(1).max(160).optional(),
        conveyorName: z.string().min(1).max(160).optional(),
        conveyorLengthMeters: z.number().positive().nullable().optional(),
        beltWidthMm: z.number().positive().nullable().optional(),
        beltSpeedMs: z.number().positive().nullable().optional(),
        transportedMaterial: z.string().max(120).nullable().optional(),
        dailyOperatingHours: z.number().min(0).max(24).nullable().optional(),
        beltCondition: z.enum(OPERATIONAL_CONDITIONS).optional(),
        beltPreexistingDamage: z.string().max(500).nullable().optional(),
        technicalSpecsJson: z.record(z.unknown()).optional(),
      });
      const parsedPatch = patchSchema.safeParse(body);
      if (!parsedPatch.success) {
        return reply.code(400).send({ error: 'Dados da TAG inválidos.', details: parsedPatch.error.flatten() });
      }
      const [existing] = await db.select().from(tags).where(eq(tags.id, id));
      if (!existing) return reply.code(404).send({ error: 'TAG não encontrada.' });
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, existing.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }

      const [updated] = await db
        .update(tags)
        .set({
          code: typeof body.code === 'string' && body.code.trim() ? body.code.trim() : existing.code,
          name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : existing.name,
          conveyorName:
            typeof body.conveyorName === 'string' && body.conveyorName.trim()
              ? body.conveyorName.trim()
              : existing.conveyorName,
          conveyorLengthMeters:
            body.conveyorLengthMeters !== undefined
              ? (body.conveyorLengthMeters as number | null)
              : existing.conveyorLengthMeters,
          beltWidthMm:
            body.beltWidthMm !== undefined ? (body.beltWidthMm as number | null) : existing.beltWidthMm,
          beltSpeedMs:
            body.beltSpeedMs !== undefined ? (body.beltSpeedMs as number | null) : existing.beltSpeedMs,
          transportedMaterial:
            body.transportedMaterial !== undefined
              ? (body.transportedMaterial as string | null)
              : existing.transportedMaterial,
          dailyOperatingHours:
            body.dailyOperatingHours !== undefined
              ? (body.dailyOperatingHours as number | null)
              : existing.dailyOperatingHours,
          beltCondition:
            typeof body.beltCondition === 'string' ? body.beltCondition : existing.beltCondition,
          beltPreexistingDamage:
            body.beltPreexistingDamage !== undefined
              ? (body.beltPreexistingDamage as string | null)
              : existing.beltPreexistingDamage,
          technicalSpecsJson:
            body.technicalSpecsJson && typeof body.technicalSpecsJson === 'object'
              ? (body.technicalSpecsJson as Record<string, unknown>)
              : existing.technicalSpecsJson,
          updatedAt: new Date(),
        })
        .where(eq(tags.id, id))
        .returning();

      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'UPDATE_TAG',
        entityType: 'TAG',
        entityId: id,
        clientId: existing.clientId,
        before: existing,
        after: updated,
        ipAddress: request.ip,
      });

      return reply.send(updated);
    }
  );

  app.get(
    '/api/tags/:id/details',
    { preHandler: [requirePermission('hierarchy:read')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de TAG inválido.' });
      const [tagRow] = await db.select().from(tags).where(eq(tags.id, id));
      if (!tagRow) return reply.code(404).send({ error: 'TAG não encontrada.' });

      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, tagRow.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado a esta TAG.' });
      }

      const posOrder: Record<string, number> = {
        PRIMARIO: 1,
        SECUNDARIO: 2,
        TERCIARIO: 3,
        RETORNO_V: 4,
        RETORNO_DIAGONAL: 5,
        OUTRO: 6,
      };
      const eqRowsRaw = await db
        .select()
        .from(equipments)
        .where(eq(equipments.tagId, id));
      const eqRows = [...eqRowsRaw].sort(
        (a, b) =>
          (posOrder[a.scraperPosition ?? 'OUTRO'] ?? 9) -
            (posOrder[b.scraperPosition ?? 'OUTRO'] ?? 9) ||
          a.model.localeCompare(b.model)
      );

      const eqIds = eqRows.map((e) => e.id);
      const [compRows, actRows, reportRows, alertRows] = await Promise.all([
        eqIds.length > 0
          ? db
              .select()
              .from(components)
              .where(inArray(components.equipmentId, eqIds))
              .orderBy(desc(components.cycleNumber), desc(components.installedAt))
          : Promise.resolve([]),
        db
          .select()
          .from(fieldActivities)
          .where(eq(fieldActivities.tagId, id))
          .orderBy(desc(fieldActivities.startedAt)),
        eqIds.length > 0
          ? db
              .select()
              .from(technicalReports)
              .where(inArray(technicalReports.equipmentId, eqIds))
              .orderBy(desc(technicalReports.createdAt))
          : Promise.resolve([]),
        eqIds.length > 0
          ? db
              .select()
              .from(alerts)
              .where(inArray(alerts.equipmentId, eqIds))
              .orderBy(desc(alerts.createdAt))
          : Promise.resolve([]),
      ]);

      const eqMap = new Map(eqRows.map((e) => [e.id, `${e.equipmentType} – ${e.model}`]));

      const enrichAct = (a: (typeof actRows)[number]) => ({
        ...a,
        equipmentLabel: eqMap.get(a.equipmentId) ?? '-',
      });

      return {
        tag: tagRow,
        equipments: eqRows,
        components: compRows.map((c) => ({
          ...c,
          equipmentLabel: eqMap.get(c.equipmentId) ?? '-',
        })),
        reports: reportRows.map((r) => ({
          ...r,
          equipmentLabel: eqMap.get(r.equipmentId) ?? '-',
        })),
        alerts: alertRows.map((al) => ({
          ...al,
          equipmentLabel: al.equipmentId ? eqMap.get(al.equipmentId) ?? '-' : '-',
        })),
        histories: {
          replacements: actRows
            .filter(
              (a) =>
                a.activityType === 'SUBSTITUICAO_LAMINA' || a.activityType === 'TROCA_COMPONENTE'
            )
            .map(enrichAct),
          inspections: actRows.filter((a) => a.activityType === 'INSPECAO').map(enrichAct),
          installations: actRows
            .filter(
              (a) =>
                a.activityType === 'INSTALACAO_RASPADOR' ||
                a.activityType === 'INSTALACAO_EQUIPAMENTO'
            )
            .map(enrichAct),
          occurrences: actRows
            .filter((a) => a.activityType === 'REGISTRO_OCORRENCIA')
            .map(enrichAct),
        },
      };
    }
  );

  app.patch(
    '/api/equipments/:id',
    { preHandler: [requirePermission('equipment:write')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador inválido.' });
      const body = request.body as Record<string, unknown>;
      const eqPatchSchema = z.object({
        manufacturer: z.string().min(1).max(120).optional(),
        model: z.string().min(1).max(120).optional(),
        serialNumber: z.string().max(100).nullable().optional(),
        scraperPosition: z.enum(SCRAPER_POSITIONS).optional(),
        bladeModel: z.string().max(100).nullable().optional(),
        bladeMaterial: z.string().max(100).nullable().optional(),
        bladeQuantity: z.number().int().min(1).optional(),
        supplyMode: z.enum(SUPPLY_MODES).optional(),
        operationalCondition: z.enum(OPERATIONAL_CONDITIONS).optional(),
        inspectionIntervalDays: z.number().int().min(1).max(365).optional(),
        notes: z.string().max(1000).nullable().optional(),
      });
      const parsedEqPatch = eqPatchSchema.safeParse(body);
      if (!parsedEqPatch.success) {
        return reply.code(400).send({ error: 'Dados do equipamento inválidos.', details: parsedEqPatch.error.flatten() });
      }
      const [existing] = await db.select().from(equipments).where(eq(equipments.id, id));
      if (!existing) return reply.code(404).send({ error: 'Equipamento não encontrado.' });
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, existing.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }
      const [updated] = await db
        .update(equipments)
        .set({
          manufacturer: typeof body.manufacturer === 'string' && body.manufacturer.trim() ? body.manufacturer.trim() : existing.manufacturer,
          model: typeof body.model === 'string' && body.model.trim() ? body.model.trim() : existing.model,
          serialNumber: body.serialNumber !== undefined ? (body.serialNumber as string | null) : existing.serialNumber,
          scraperPosition: typeof body.scraperPosition === 'string' ? body.scraperPosition : existing.scraperPosition,
          bladeModel: body.bladeModel !== undefined ? (body.bladeModel as string | null) : existing.bladeModel,
          bladeMaterial: body.bladeMaterial !== undefined ? (body.bladeMaterial as string | null) : existing.bladeMaterial,
          bladeQuantity:
            typeof body.bladeQuantity === 'number' && Number.isInteger(body.bladeQuantity) && body.bladeQuantity >= 1
              ? body.bladeQuantity
              : existing.bladeQuantity,
          supplyMode: typeof body.supplyMode === 'string' ? body.supplyMode : existing.supplyMode,
          operationalCondition:
            typeof body.operationalCondition === 'string'
              ? body.operationalCondition
              : existing.operationalCondition,
          inspectionIntervalDays:
            typeof body.inspectionIntervalDays === 'number' &&
            Number.isInteger(body.inspectionIntervalDays) &&
            body.inspectionIntervalDays >= 1
              ? body.inspectionIntervalDays
              : existing.inspectionIntervalDays,
          notes: body.notes !== undefined ? (body.notes as string | null) : existing.notes,
          updatedAt: new Date(),
        })
        .where(eq(equipments.id, id))
        .returning();
      return reply.send(updated);
    }
  );

  app.delete(
    '/api/equipments/:id',
    { preHandler: [requirePermission('equipment:write')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador inválido.' });
      const [existing] = await db.select().from(equipments).where(eq(equipments.id, id));
      if (!existing) return reply.code(404).send({ error: 'Equipamento não encontrado.' });
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, existing.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }
      await db.delete(equipments).where(eq(equipments.id, id));
      return reply.send({ deleted: true });
    }
  );

  app.delete(
    '/api/components/:id',
    { preHandler: [requirePermission('equipment:write')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador inválido.' });
      const [existing] = await db.select().from(components).where(eq(components.id, id));
      if (!existing) return reply.code(404).send({ error: 'Componente não encontrado.' });
      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, existing.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }
      await db.delete(components).where(eq(components.id, id));
      return reply.send({ deleted: true });
    }
  );

  // ---------------- FULL ASSET TREE (TENANT-ISOLATED) ----------------
  app.get(
    '/api/hierarchy/tree',
    { preHandler: [requirePermission('hierarchy:read')] },
    async (request) => {
      const scope = await resolveUserScope(db, request.user);

      // Fast parallel path for unrestricted internal users (1 DB roundtrip instead of 4 sequential!)
      if (scope.unrestricted) {
        const [clientList, unitList, areaList, subareaList, tagList, eqList, compList, openAlertList] =
          await Promise.all([
            db.select().from(clients).orderBy(clients.tradeName),
            db.select().from(operationalUnits).orderBy(operationalUnits.code, operationalUnits.name),
            db.select().from(areas).orderBy(areas.code, areas.name),
            db.select().from(subareas).orderBy(subareas.level, subareas.code, subareas.name),
            db.select().from(tags).orderBy(tags.code),
            db.select().from(equipments).orderBy(equipments.model),
            db.select().from(components).orderBy(desc(components.cycleNumber)),
            db.select({ equipmentId: alerts.equipmentId }).from(alerts).where(eq(alerts.status, 'ABERTO')),
          ]);
        const openAlertCountsByEquipment: Record<string, number> = {};
        for (const a of openAlertList) {
          if (!a.equipmentId) continue;
          openAlertCountsByEquipment[a.equipmentId] =
            (openAlertCountsByEquipment[a.equipmentId] ?? 0) + 1;
        }
        return {
          clients: clientList,
          units: unitList,
          areas: areaList,
          subareas: subareaList,
          tags: tagList,
          equipments: eqList,
          components: compList,
          openAlertCountsByEquipment,
        };
      }

      const clientList =
        scope.clientIds.length > 0
          ? await db
              .select()
              .from(clients)
              .where(inArray(clients.id, scope.clientIds))
              .orderBy(clients.tradeName)
          : [];

      const allowedClientIds = clientList.map((c) => c.id);
      if (allowedClientIds.length === 0) {
        return {
          clients: [],
          units: [],
          areas: [],
          subareas: [],
          tags: [],
          equipments: [],
          components: [],
          openAlertCountsByEquipment: {},
        };
      }

      const unitConditions = [inArray(operationalUnits.clientId, allowedClientIds)];
      if (!scope.unrestricted && scope.unitIds.length > 0) {
        unitConditions.push(inArray(operationalUnits.id, scope.unitIds));
      }
      const unitList = await db
        .select()
        .from(operationalUnits)
        .where(and(...unitConditions))
        .orderBy(operationalUnits.code, operationalUnits.name);

      const unitIds = unitList.map((u) => u.id);

      const areaConditions = unitIds.length > 0 ? [inArray(areas.unitId, unitIds)] : [];
      if (!scope.unrestricted && scope.areaIds.length > 0) {
        areaConditions.push(inArray(areas.id, scope.areaIds));
      }
      const areaList =
        unitIds.length > 0
          ? await db
              .select()
              .from(areas)
              .where(and(...areaConditions))
              .orderBy(areas.code, areas.name)
          : [];
      const areaIds = areaList.map((a) => a.id);

      const [subareaList, tagList, eqList, compList, openAlertList] = await Promise.all([
        areaIds.length > 0
          ? db
              .select()
              .from(subareas)
              .where(inArray(subareas.areaId, areaIds))
              .orderBy(subareas.level, subareas.code, subareas.name)
          : Promise.resolve([]),
        areaIds.length > 0
          ? db.select().from(tags).where(inArray(tags.areaId, areaIds)).orderBy(tags.code)
          : Promise.resolve([]),
        areaIds.length > 0
          ? db
              .select()
              .from(equipments)
              .where(inArray(equipments.areaId, areaIds))
              .orderBy(equipments.model)
          : Promise.resolve([]),
        db
          .select()
          .from(components)
          .where(inArray(components.clientId, allowedClientIds))
          .orderBy(desc(components.cycleNumber)),
        db
          .select({ equipmentId: alerts.equipmentId })
          .from(alerts)
          .where(and(inArray(alerts.clientId, allowedClientIds), eq(alerts.status, 'ABERTO'))),
      ]);

      const filteredEqs =
        !scope.unrestricted && scope.equipmentIds.length > 0
          ? eqList.filter((e) => scope.equipmentIds.includes(e.id))
          : eqList;

      const eqIdSet = new Set(filteredEqs.map((e) => e.id));
      const filteredComps = compList.filter((c) => eqIdSet.has(c.equipmentId));

      const openAlertCountsByEquipment: Record<string, number> = {};
      for (const a of openAlertList) {
        if (!a.equipmentId || !eqIdSet.has(a.equipmentId)) continue;
        openAlertCountsByEquipment[a.equipmentId] =
          (openAlertCountsByEquipment[a.equipmentId] ?? 0) + 1;
      }

      return {
        clients: clientList,
        units: unitList,
        areas: areaList,
        subareas: subareaList,
        tags: tagList,
        equipments: filteredEqs,
        components: filteredComps,
        openAlertCountsByEquipment,
      };
    }
  );

  // ---------------- EXCEL IMPORT & TEMPLATE ----------------
  app.get(
    '/api/hierarchy/import-template',
    { preHandler: [requirePermission('hierarchy:import')] },
    async (_request, reply) => {
      const wb = XLSX.utils.book_new();
      const headers = [
        {
          cliente_razao_social: 'Mineradora Exemplo S.A.',
          cliente_fantasia: 'Mineradora Exemplo',
          cliente_cnpj: '12345678000199',
          unidade_codigo: 'UNI-MG-01',
          unidade_nome: 'Complexo Itabira',
          unidade_cidade: 'Itabira',
          unidade_uf: 'MG',
          area_codigo: 'BRIT-01',
          area_nome: 'Britagem Primária',
          subarea_codigo: 'SUB-01',
          subarea_nome: 'Linha 1',
          tag_codigo: 'TC-101',
          tag_nome: 'Transportador Correia 101',
          transportador_nome: 'TC-101 Alimentação',
          largura_correia_mm: 1200,
          velocidade_correia_ms: 3.5,
          material_transportado: 'Minério de Ferro',
          equipamento_fabricante: 'Proflux',
          equipamento_modelo: 'PFX-HD-1200',
          equipamento_tipo: 'Raspador',
          raspador_tipo: 'Lâmina Segmentada',
          raspador_posicao: 'PRIMARIO',
          lamina_modelo: 'LAM-PU-1200',
          lamina_material: 'Poliuretano 90 Shore A',
          lamina_quantidade: 6,
          modalidade_fornecimento: 'VENDA',
          numero_serie: 'SN-2026-001',
        },
      ];
      const ws = XLSX.utils.json_to_sheet(headers);
      XLSX.utils.book_append_sheet(wb, ws, 'CadastroHierarquico');
      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

      reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        .header('Content-Disposition', 'attachment; filename="proflux_modelo_importacao.xlsx"')
        .send(buf);
    }
  );

  app.post(
    '/api/hierarchy/import-excel',
    { preHandler: [requirePermission('hierarchy:import')] },
    async (request, reply) => {
      const file = await request.file();
      if (!file) {
        return reply.code(400).send({ error: 'Envie um arquivo Excel (.xlsx ou .xls).' });
      }
      let workbook: XLSX.WorkBook;
      try {
        const buffer = await file.toBuffer();
        if (!isValidExcelBuffer(buffer)) {
          return reply.code(400).send({ error: 'Arquivo Excel inválido ou corrompido. Envie um arquivo .xlsx ou .xls real.' });
        }
        workbook = XLSX.read(buffer, { type: 'buffer' });
      } catch {
        return reply.code(400).send({ error: 'Arquivo Excel inválido ou corrompido. Envie um arquivo .xlsx ou .xls válido.' });
      }
      if (!workbook.SheetNames.length) {
        return reply.code(400).send({ error: 'A planilha enviada não possui abas.' });
      }
      const scope = await resolveUserScope(db, request.user);
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
      if (rows.length > 2000) {
        return reply.code(400).send({
          error: 'Limite máximo excedido: importe no máximo 2.000 linhas por planilha.',
        });
      }

      const summary = {
        totalRows: rows.length,
        clientsCreated: 0,
        unitsCreated: 0,
        areasCreated: 0,
        subareasCreated: 0,
        tagsCreated: 0,
        equipmentsCreated: 0,
        duplicatesSkipped: 0,
        errors: [] as Array<{ row: number; message: string }>,
      };

      for (let i = 0; i < rows.length; i++) {
        const rowNum = i + 2;
        const r = rows[i];
        try {
          const cnpj = String(r.cliente_cnpj ?? '').replace(/\D/g, '');
          const legalName = String(r.cliente_razao_social ?? '').trim();
          const tradeName = String(r.cliente_fantasia ?? legalName).trim();
          const unitCode = String(r.unidade_codigo ?? '').trim();
          const unitName = String(r.unidade_nome ?? '').trim();
          const city = String(r.unidade_cidade ?? '').trim();
          const uf = String(r.unidade_uf ?? '').trim().toUpperCase();
          const areaCode = String(r.area_codigo ?? '').trim();
          const areaName = String(r.area_nome ?? '').trim();
          const tagCode = String(r.tag_codigo ?? '').trim();

          if (cnpj.length !== 14 || !legalName || !unitCode || !areaCode || !tagCode) {
            summary.errors.push({
              row: rowNum,
              message: 'Campos obrigatórios ausentes ou CNPJ inválido (14 dígitos).',
            });
            continue;
          }
          const normalizedUf = uf || 'MG';
          if (!(BRAZILIAN_STATES as readonly string[]).includes(normalizedUf)) {
            summary.errors.push({ row: rowNum, message: `UF inválida: "${normalizedUf}".` });
            continue;
          }
          const rawPos = String(r.raspador_posicao ?? 'PRIMARIO').trim().toUpperCase() || 'PRIMARIO';
          if (!(SCRAPER_POSITIONS as readonly string[]).includes(rawPos)) {
            summary.errors.push({ row: rowNum, message: `Posição de raspador inválida: "${rawPos}".` });
            continue;
          }
          const rawSupply = String(r.modalidade_fornecimento ?? 'VENDA').trim().toUpperCase() || 'VENDA';
          if (!(SUPPLY_MODES as readonly string[]).includes(rawSupply)) {
            summary.errors.push({ row: rowNum, message: `Modalidade inválida: "${rawSupply}".` });
            continue;
          }

          // 1. Client
          let [client] = await db.select().from(clients).where(eq(clients.cnpj, cnpj));
          if (client && !canAccessClient(scope, client.id)) {
            summary.errors.push({ row: rowNum, message: 'Sem permissão para importar dados neste cliente.' });
            continue;
          }
          if (!client) {
            if (!scope.unrestricted) {
              summary.errors.push({ row: rowNum, message: 'Sem permissão para criar novo cliente.' });
              continue;
            }
            [client] = await db
              .insert(clients)
              .values({ legalName, tradeName, cnpj })
              .returning();
            summary.clientsCreated++;
          }

          // 2. Unit
          let [unit] = await db
            .select()
            .from(operationalUnits)
            .where(
              and(eq(operationalUnits.clientId, client.id), eq(operationalUnits.code, unitCode))
            );
          if (!unit) {
            [unit] = await db
              .insert(operationalUnits)
              .values({
                clientId: client.id,
                code: unitCode,
                name: unitName || unitCode,
                city: city || 'Não informada',
                state: normalizedUf,
              })
              .returning();
            summary.unitsCreated++;
          }

          // 3. Area
          let [area] = await db
            .select()
            .from(areas)
            .where(and(eq(areas.unitId, unit.id), eq(areas.code, areaCode)));
          if (!area) {
            [area] = await db
              .insert(areas)
              .values({ unitId: unit.id, code: areaCode, name: areaName || areaCode })
              .returning();
            summary.areasCreated++;
          }

          // 4. Optional Subarea
          let subareaId: string | null = null;
          const subCode = String(r.subarea_codigo ?? '').trim();
          if (subCode) {
            let [sub] = await db
              .select()
              .from(subareas)
              .where(and(eq(subareas.areaId, area.id), eq(subareas.code, subCode)));
            if (!sub) {
              [sub] = await db
                .insert(subareas)
                .values({
                  areaId: area.id,
                  code: subCode,
                  name: String(r.subarea_nome ?? subCode).trim(),
                  level: 1,
                })
                .returning();
              summary.subareasCreated++;
            }
            subareaId = sub.id;
          }

          // 5. TAG
          let [tag] = await db
            .select()
            .from(tags)
            .where(and(eq(tags.unitId, unit.id), eq(tags.code, tagCode)));
          if (!tag) {
            [tag] = await db
              .insert(tags)
              .values({
                clientId: client.id,
                unitId: unit.id,
                areaId: area.id,
                subareaId,
                code: tagCode,
                name: String(r.tag_nome ?? tagCode).trim(),
                conveyorName: String(r.transportador_nome ?? tagCode).trim(),
                beltWidthMm: Number(r.largura_correia_mm) || null,
                beltSpeedMs: Number(r.velocidade_correia_ms) || null,
                transportedMaterial: String(r.material_transportado ?? '').trim() || null,
              })
              .returning();
            summary.tagsCreated++;
          }

          // 6. Equipment (dedup by tag + model + serialNumber)
          const model = String(r.equipamento_modelo ?? '').trim();
          const serial = String(r.numero_serie ?? '').trim() || null;
          if (model) {
            const existingEqs = await db
              .select()
              .from(equipments)
              .where(eq(equipments.tagId, tag.id));
            const isDup = existingEqs.some(
              (e) =>
                e.model.toLowerCase() === model.toLowerCase() &&
                (serial ? e.serialNumber === serial : e.scraperPosition === (String(r.raspador_posicao ?? '').trim() || null))
            );
            if (isDup) {
              summary.duplicatesSkipped++;
            } else {
              const bladeModelVal = String(r.lamina_modelo ?? '').trim() || null;
              const bladeMaterialVal = String(r.lamina_material ?? '').trim() || null;
              const bladeQtyRaw = Number(r.lamina_quantidade);
              const bladeQtyVal = Number.isFinite(bladeQtyRaw) && bladeQtyRaw >= 1 ? Math.round(bladeQtyRaw) : 1;
              const manufacturerVal = String(r.equipamento_fabricante ?? 'Proflux').trim();
              const [createdEq] = await db
                .insert(equipments)
                .values({
                  clientId: client.id,
                  unitId: unit.id,
                  areaId: area.id,
                  tagId: tag.id,
                  manufacturer: manufacturerVal,
                  model,
                  serialNumber: serial,
                  equipmentType: String(r.equipamento_tipo ?? 'Raspador').trim(),
                  scraperType: String(r.raspador_tipo ?? '').trim() || null,
                  scraperPosition: rawPos,
                  beltWidthMm: Number(r.largura_correia_mm) || null,
                  beltSpeedMs: Number(r.velocidade_correia_ms) || null,
                  transportedMaterial: String(r.material_transportado ?? '').trim() || null,
                  bladeModel: bladeModelVal,
                  bladeMaterial: bladeMaterialVal,
                  bladeQuantity: bladeQtyVal,
                  installedAt: new Date(),
                  supplyMode: rawSupply,
                })
                .returning();

              if (bladeModelVal) {
                await db.insert(components).values({
                  equipmentId: createdEq.id,
                  clientId: client.id,
                  componentType: 'LAMINA',
                  manufacturer: manufacturerVal,
                  model: bladeModelVal,
                  material: bladeMaterialVal,
                  quantity: bladeQtyVal,
                  cycleNumber: 1,
                  installedAt: new Date(),
                  initialThicknessMm: 100,
                  currentThicknessMm: 100,
                  remainingConditionPercent: 100,
                  status: 'ATIVO',
                });
              }
              summary.equipmentsCreated++;
            }
          }
        } catch (err) {
          summary.errors.push({
            row: rowNum,
            message: err instanceof Error ? err.message : 'Erro desconhecido ao importar linha.',
          });
        }
      }

      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'IMPORT_EXCEL_HIERARCHY',
        entityType: 'HIERARCHY',
        after: summary,
        ipAddress: request.ip,
      });

      return reply.send(summary);
    }
  );
}

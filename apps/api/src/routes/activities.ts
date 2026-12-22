import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  calculateComponentLifespan,
  classifyBladeCondition,
  createActivitySchema,
  DEFAULT_CONDITION_THRESHOLDS,
} from '@proflux/shared';
import type { AppDatabase } from '../db/index.js';
import {
  activityMedia,
  alertParameters,
  alerts,
  areas,
  clients,
  commercialOpportunities,
  components,
  equipments,
  fieldActivities,
  formTemplates,
  formTemplateVersions,
  operationalUnits,
  subareas,
  tags,
  technicalReports,
  workOrders,
} from '../db/schema.js';
import {
  canAccessClient,
  requirePermission,
  resolveUserScope,
  validateHierarchyChain,
  type AuthUser,
} from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';

async function getAlertThresholds(db: AppDatabase) {
  const [row] = await db
    .select()
    .from(alertParameters)
    .where(eq(alertParameters.key, 'DEFAULT'));
  return {
    greenMinPercent: row?.greenMinPercent ?? DEFAULT_CONDITION_THRESHOLDS.greenMinPercent,
    yellowMinPercent: row?.yellowMinPercent ?? DEFAULT_CONDITION_THRESHOLDS.yellowMinPercent,
    noReportAlertDays: row?.noReportAlertDays ?? DEFAULT_CONDITION_THRESHOLDS.noReportAlertDays,
    escalationAlertDays: row?.escalationAlertDays ?? DEFAULT_CONDITION_THRESHOLDS.escalationAlertDays,
  };
}

async function processSingleActivity(
  db: AppDatabase,
  user: AuthUser,
  rawBody: unknown,
  ipAddress?: string
): Promise<{ status: number; body: Record<string, unknown> }> {
  const parsed = createActivitySchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: 'Dados inválidos', details: parsed.error.flatten() },
    };
  }
  const data = parsed.data;

  // 1. Offline Sync Deduplication via clientUuid
  if (data.clientUuid) {
    const [existing] = await db
      .select()
      .from(fieldActivities)
      .where(eq(fieldActivities.clientUuid, data.clientUuid));
    if (existing) {
      return {
        status: 200,
        body: { activity: existing, deduplicated: true },
      };
    }
  }

  // 2. Strict Hierarchy & Tenant Scope Validation
  const check = await validateHierarchyChain(db, {
    clientId: data.clientId,
    unitId: data.unitId,
    areaId: data.areaId,
    tagId: data.tagId,
    equipmentId: data.equipmentId,
  });
  if (!check.ok || !check.resolved) {
    return { status: 400, body: { error: check.error } };
  }

  const scope = await resolveUserScope(db, user);
  if (!canAccessClient(scope, check.resolved.clientId)) {
    return { status: 403, body: { error: 'Sem permissão para registrar atividade neste cliente.' } };
  }

  const startedAt = new Date(data.startedAt);
  const finishedAt = data.finishedAt ? new Date(data.finishedAt) : new Date();
  const durationMinutes = Math.max(
    1,
    Math.round((finishedAt.getTime() - startedAt.getTime()) / 60000)
  );

  // 3. Insert Field Activity
  const [activity] = await db
    .insert(fieldActivities)
    .values({
      clientUuid: data.clientUuid ?? null,
      workOrderId: data.workOrderId ?? null,
      executorUserId: user.id,
      clientId: data.clientId,
      unitId: data.unitId,
      areaId: data.areaId,
      tagId: data.tagId,
      equipmentId: data.equipmentId,
      activityType: data.activityType,
      formTemplateId: data.formTemplateId ?? null,
      formVersion: data.formVersion ?? null,
      startedAt,
      finishedAt,
      durationMinutes,
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      technicalNotes: data.technicalNotes ?? null,
      recommendations: data.recommendations ?? null,
      measurementsJson: data.measurements,
      formResponsesJson: data.formResponses,
      remainingConditionPercent: data.remainingConditionPercent ?? null,
      operatingHoursAtEvent: data.operatingHoursAtEvent ?? null,
      beltConditionObserved: data.beltConditionObserved ?? null,
      beltDamageNotes: data.beltDamageNotes ?? null,
      signatureDataUrl: data.signatureDataUrl ?? null,
      status: data.status,
      syncedAt: new Date(),
    })
    .returning();

  // 4. Persist Media Attachments (Photos/Videos)
  if (data.media && data.media.length > 0) {
    const uploadDir =
      process.env.UPLOAD_DIR
        ? path.resolve(process.cwd(), process.env.UPLOAD_DIR)
        : process.env.VERCEL
          ? '/tmp/proflux-uploads'
          : path.resolve(process.cwd(), 'uploads');
    fs.mkdirSync(uploadDir, { recursive: true });

    for (const m of data.media) {
      let storagePath = m.url ?? '';
      let sizeBytes = 0;
      if (m.dataBase64) {
        const cleanB64 = m.dataBase64.replace(/^data:[^;]+;base64,/, '');
        const buf = Buffer.from(cleanB64, 'base64');
        sizeBytes = buf.length;
        const safeName = `${activity.id}_${crypto.randomBytes(4).toString('hex')}_${path.basename(m.fileName)}`;
        const fullPath = path.join(uploadDir, safeName);
        fs.writeFileSync(fullPath, buf);
        storagePath = `/uploads/${safeName}`;
      }
      await db.insert(activityMedia).values({
        activityId: activity.id,
        fileName: m.fileName,
        mimeType: m.mimeType,
        category: m.category,
        caption: m.caption ?? null,
        storagePath,
        dataBase64: m.category === 'PHOTO' && m.dataBase64 ? m.dataBase64 : null,
        sizeBytes,
      });
    }
  }

  // 5. Fetch Equipment, TAG & Alert Thresholds
  const [eqRow] = await db.select().from(equipments).where(eq(equipments.id, data.equipmentId));
  const [tagRow] = await db.select().from(tags).where(eq(tags.id, data.tagId));
  const thresholds = await getAlertThresholds(db);

  // 6. Blade Replacement Lifecycle Management (Close old cycle, open new cycle)
  if (
    (data.activityType === 'SUBSTITUICAO_LAMINA' || data.activityType === 'TROCA_COMPONENTE') &&
    data.bladeReplacement
  ) {
    const rep = data.bladeReplacement;
    const isScheduledReplacement =
      !rep.failureMode || /programad|preventiv|desgaste\s*normal/i.test(rep.failureMode);
    const activeBlades = await db
      .select()
      .from(components)
      .where(
        and(
          eq(components.equipmentId, data.equipmentId),
          eq(components.componentType, 'LAMINA'),
          eq(components.status, 'ATIVO')
        )
      );

    let nextCycle = 1;
    for (const prev of activeBlades) {
      nextCycle = Math.max(nextCycle, prev.cycleNumber + 1);
      const lifespan = calculateComponentLifespan({
        installedAt: prev.installedAt,
        removedAt: finishedAt,
        recordedOperatingHours: rep.operatingHoursAchieved ?? data.operatingHoursAtEvent ?? null,
        dailyOperatingHoursEstimate: tagRow?.dailyOperatingHours ?? null,
      });

      await db
        .update(components)
        .set({
          removedAt: finishedAt,
          status: isScheduledReplacement ? 'SUBSTITUIDO' : 'FALHA',
          failureMode: rep.failureMode ?? null,
          calendarDays: lifespan.calendarDays,
          recordedOperatingHours:
            lifespan.operatingHoursSource === 'REAL_MEDIDO' ? lifespan.operatingHours : null,
          remainingConditionPercent: data.remainingConditionPercent ?? 0,
          replacedByActivityId: activity.id,
          updatedAt: new Date(),
        })
        .where(eq(components.id, prev.id));

      // Check below-reference lifespan alert (only if real/expected hours available)
      if (
        prev.expectedLifeHours &&
        lifespan.operatingHours !== null &&
        lifespan.operatingHours < prev.expectedLifeHours * 0.8
      ) {
        await db.insert(alerts).values({
          clientId: data.clientId,
          unitId: data.unitId,
          equipmentId: data.equipmentId,
          activityId: activity.id,
          alertType: 'VIDA_UTIL_ABAIXO_REFERENCIA',
          severity: 'AMARELO',
          title: `Vida útil abaixo da referência (${eqRow?.model ?? 'Equipamento'})`,
          message: `Lâmina ${prev.model} atingiu ${lifespan.operatingHours}h (${lifespan.operatingHoursSource}) frente à referência de ${prev.expectedLifeHours}h.`,
          status: 'ABERTO',
        });
      }
    }

    // Create new active blade cycle
    await db.insert(components).values({
      equipmentId: data.equipmentId,
      clientId: data.clientId,
      componentType: 'LAMINA',
      manufacturer: rep.newManufacturer ?? eqRow?.manufacturer ?? 'Proflux',
      model: rep.newModel,
      material: rep.newMaterial ?? eqRow?.bladeMaterial ?? null,
      quantity: rep.newQuantity,
      cycleNumber: nextCycle,
      installedAt: finishedAt,
      expectedLifeHours: rep.expectedLifeHours ?? eqRow?.expectedBladeLifeHours ?? null,
      initialThicknessMm: 100,
      currentThicknessMm: 100,
      remainingConditionPercent: 100,
      status: 'ATIVO',
    });

    // Update equipment with new blade specs and reset remaining condition to 100%
    await db
      .update(equipments)
      .set({
        bladeModel: rep.newModel,
        bladeMaterial: rep.newMaterial ?? eqRow?.bladeMaterial,
        bladeQuantity: rep.newQuantity,
        currentRemainingPercent: 100,
        operationalCondition: 'NORMAL',
        lastInspectionAt: finishedAt,
        updatedAt: new Date(),
      })
      .where(eq(equipments.id, data.equipmentId));
  } else if (typeof data.remainingConditionPercent === 'number') {
    const severity = classifyBladeCondition(data.remainingConditionPercent, thresholds);
    const newOpCondition =
      severity === 'VERMELHO' ? 'CRITICO' : severity === 'AMARELO' ? 'ATENCAO' : 'NORMAL';

    await db
      .update(equipments)
      .set({
        currentRemainingPercent: data.remainingConditionPercent,
        operationalCondition: newOpCondition,
        lastInspectionAt: finishedAt,
        updatedAt: new Date(),
      })
      .where(eq(equipments.id, data.equipmentId));

    await db
      .update(components)
      .set({
        remainingConditionPercent: data.remainingConditionPercent,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(components.equipmentId, data.equipmentId),
          eq(components.componentType, 'LAMINA'),
          eq(components.status, 'ATIVO')
        )
      );

    // Smart Alerts + Commercial Opportunity generation
    if (severity === 'VERMELHO' || severity === 'AMARELO') {
      const alertType =
        severity === 'VERMELHO' ? 'CONDICAO_CRITICA_LAMINA' : 'NECESSIDADE_SUBSTITUICAO';
      const [createdAlert] = await db
        .insert(alerts)
        .values({
          clientId: data.clientId,
          unitId: data.unitId,
          equipmentId: data.equipmentId,
          activityId: activity.id,
          alertType,
          severity,
          title:
            severity === 'VERMELHO'
              ? `Condição crítica de lâmina (${data.remainingConditionPercent}%)`
              : `Atenção: desgaste avançado de lâmina (${data.remainingConditionPercent}%)`,
          message: `TAG ${tagRow?.code ?? ''} — Equipamento ${eqRow?.model ?? ''} apresentou condição remanescente de ${data.remainingConditionPercent}%.`,
          status: 'ABERTO',
        })
        .returning();

      if (severity === 'VERMELHO') {
        await db.insert(commercialOpportunities).values({
          clientId: data.clientId,
          unitId: data.unitId,
          equipmentId: data.equipmentId,
          sourceActivityId: activity.id,
          sourceAlertId: createdAlert.id,
          triggerReason: `Condição remanescente crítica (${data.remainingConditionPercent}%) detectada em campo.`,
          recommendedProduct: eqRow?.bladeModel ?? eqRow?.model ?? 'Lâmina de Reposição',
          recommendedQuantity: eqRow?.bladeQuantity ?? 1,
          remainingConditionPercent: data.remainingConditionPercent,
          status: 'IDENTIFICADA',
        });
      }
    }
  } else {
    await db
      .update(equipments)
      .set({ lastInspectionAt: finishedAt, updatedAt: new Date() })
      .where(eq(equipments.id, data.equipmentId));
  }

  // Critical Occurrence Alert
  if (data.activityType === 'REGISTRO_OCORRENCIA') {
    await db.insert(alerts).values({
      clientId: data.clientId,
      unitId: data.unitId,
      equipmentId: data.equipmentId,
      activityId: activity.id,
      alertType: 'OCORRENCIA_CRITICA',
      severity: 'VERMELHO',
      title: `Ocorrência registrada em ${tagRow?.code ?? 'Equipamento'}`,
      message: data.technicalNotes ?? 'Ocorrência técnica registrada em campo.',
      status: 'ABERTO',
    });
  }

  // Update belt condition on TAG if observed
  if (data.beltConditionObserved) {
    await db
      .update(tags)
      .set({
        beltCondition: data.beltConditionObserved,
        beltPreexistingDamage: data.beltDamageNotes ?? tagRow?.beltPreexistingDamage ?? null,
        updatedAt: new Date(),
      })
      .where(eq(tags.id, data.tagId));
  }

  // Auto-generate Technical Report organized by Client / Unit / Area / Year / Month (collision-safe max sequence)
  const year = finishedAt.getFullYear();
  const month = finishedAt.getMonth() + 1;
  const prefix = `REL-${year}${String(month).padStart(2, '0')}-`;
  const existingReports = await db
    .select({ reportCode: technicalReports.reportCode })
    .from(technicalReports);
  let maxSeq = 0;
  for (const r of existingReports) {
    if (r.reportCode.startsWith(prefix)) {
      const n = parseInt(r.reportCode.slice(prefix.length), 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const reportCode = `${prefix}${String(maxSeq + 1).padStart(5, '0')}`;

  const [report] = await db
    .insert(technicalReports)
    .values({
      reportCode,
      activityId: activity.id,
      clientId: data.clientId,
      unitId: data.unitId,
      areaId: data.areaId,
      equipmentId: data.equipmentId,
      year,
      month,
      approvalStatus: 'PENDENTE_VALIDACAO',
    })
    .returning();

  // Complete linked work order if applicable
  if (data.workOrderId && data.status === 'CONCLUIDA') {
    await db
      .update(workOrders)
      .set({
        status: 'CONCLUIDA',
        actualMinutes: durationMinutes,
        completedAt: finishedAt,
        conclusionReport: data.recommendations ?? data.technicalNotes ?? 'Concluída via aplicativo de campo.',
        updatedAt: new Date(),
      })
      .where(eq(workOrders.id, data.workOrderId));
  }

  await writeAuditLog(db, {
    userId: user.id,
    userRole: user.role,
    action: 'CREATE_FIELD_ACTIVITY',
    entityType: 'FIELD_ACTIVITY',
    entityId: activity.id,
    clientId: activity.clientId,
    after: {
      activityType: activity.activityType,
      equipmentId: activity.equipmentId,
      reportCode: report.reportCode,
    },
    ipAddress,
  });

  return {
    status: 201,
    body: { activity, report, deduplicated: false },
  };
}

export async function registerActivityRoutes(app: FastifyInstance, db: AppDatabase) {
  app.get(
    '/api/activities',
    { preHandler: [requirePermission('activities:read')] },
    async (request, reply) => {
      const q = request.query as {
        clientId?: string;
        unitId?: string;
        areaId?: string;
        tagId?: string;
        equipmentId?: string;
        activityType?: string;
      };
      const scope = await resolveUserScope(db, request.user);
      if (q.clientId && !canAccessClient(scope, q.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }

      const conditions = [];
      if (request.user.role === 'INSPECTOR') {
        // Inspectors see ONLY their own field records
        conditions.push(eq(fieldActivities.executorUserId, request.user.id));
      }
      if (q.clientId) conditions.push(eq(fieldActivities.clientId, q.clientId));
      else if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) return { items: [] };
        conditions.push(inArray(fieldActivities.clientId, scope.clientIds));
      }
      if (q.unitId) conditions.push(eq(fieldActivities.unitId, q.unitId));
      if (q.areaId) conditions.push(eq(fieldActivities.areaId, q.areaId));
      if (q.tagId) conditions.push(eq(fieldActivities.tagId, q.tagId));
      if (q.equipmentId) conditions.push(eq(fieldActivities.equipmentId, q.equipmentId));
      if (q.activityType) conditions.push(eq(fieldActivities.activityType, q.activityType));

      const items =
        conditions.length > 0
          ? await db
              .select()
              .from(fieldActivities)
              .where(and(...conditions))
              .orderBy(desc(fieldActivities.startedAt))
          : await db.select().from(fieldActivities).orderBy(desc(fieldActivities.startedAt));

      return { items };
    }
  );

  app.get(
    '/api/activities/:id',
    { preHandler: [requirePermission('activities:read')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const [activity] = await db
        .select()
        .from(fieldActivities)
        .where(eq(fieldActivities.id, id));
      if (!activity) return reply.code(404).send({ error: 'Atividade não encontrada.' });

      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, activity.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado.' });
      }
      if (request.user.role === 'INSPECTOR' && activity.executorUserId !== request.user.id) {
        return reply.code(403).send({ error: 'Acesso restrito aos próprios registros.' });
      }

      const [media, [report]] = await Promise.all([
        db.select().from(activityMedia).where(eq(activityMedia.activityId, id)),
        db.select().from(technicalReports).where(eq(technicalReports.activityId, id)),
      ]);
      return { activity, media, report: report ?? null };
    }
  );

  app.post(
    '/api/activities',
    { preHandler: [requirePermission('activities:create')] },
    async (request, reply) => {
      const result = await processSingleActivity(db, request.user, request.body, request.ip);
      return reply.code(result.status).send(result.body);
    }
  );

  // Batch Offline Sync Endpoint (Mobile & Field PWA)
  app.post(
    '/api/activities/sync-batch',
    { preHandler: [requirePermission('activities:create')] },
    async (request, reply) => {
      const body = request.body as { activities?: unknown[] };
      if (!Array.isArray(body?.activities)) {
        return reply.code(400).send({ error: 'Campo "activities" deve ser uma lista.' });
      }

      const results = [];
      for (const item of body.activities) {
        const res = await processSingleActivity(db, request.user, item, request.ip);
        results.push({
          clientUuid: (item as { clientUuid?: string })?.clientUuid ?? null,
          ok: res.status >= 200 && res.status < 300,
          status: res.status,
          ...res.body,
        });
      }

      return reply.send({
        syncedAt: new Date().toISOString(),
        total: results.length,
        succeeded: results.filter((r) => r.ok).length,
        failed: results.filter((r) => !r.ok).length,
        results,
      });
    }
  );

  // Offline Bundle Download for Mobile SQLite / PWA IndexedDB
  app.get(
    '/api/field/offline-bundle',
    { preHandler: [requirePermission('activities:create')] },
    async (request) => {
      const scope = await resolveUserScope(db, request.user);

      const clientList = scope.unrestricted
        ? await db.select().from(clients)
        : scope.clientIds.length > 0
          ? await db.select().from(clients).where(inArray(clients.id, scope.clientIds))
          : [];
      const allowedClientIds = clientList.map((c) => c.id);

      const unitList =
        allowedClientIds.length > 0
          ? await db
              .select()
              .from(operationalUnits)
              .where(inArray(operationalUnits.clientId, allowedClientIds))
          : [];
      const unitIds = unitList.map((u) => u.id);

      const areaList =
        unitIds.length > 0
          ? await db.select().from(areas).where(inArray(areas.unitId, unitIds))
          : [];
      const areaIds = areaList.map((a) => a.id);

      const subareaList =
        areaIds.length > 0
          ? await db.select().from(subareas).where(inArray(subareas.areaId, areaIds))
          : [];

      const tagList =
        allowedClientIds.length > 0
          ? await db.select().from(tags).where(inArray(tags.clientId, allowedClientIds))
          : [];

      const equipmentList =
        allowedClientIds.length > 0
          ? await db.select().from(equipments).where(inArray(equipments.clientId, allowedClientIds))
          : [];

      const templates = await db.select().from(formTemplates);
      const versions = await db.select().from(formTemplateVersions);

      const openWorkOrders =
        allowedClientIds.length > 0
          ? await db
              .select()
              .from(workOrders)
              .where(inArray(workOrders.clientId, allowedClientIds))
          : [];

      return {
        generatedAt: new Date().toISOString(),
        clients: clientList,
        units: unitList,
        areas: areaList,
        subareas: subareaList,
        tags: tagList,
        equipments: equipmentList,
        forms: templates.map((t) => ({
          ...t,
          fields:
            versions.find((v) => v.templateId === t.id && v.version === t.activeVersion)
              ?.fieldsJson ?? [],
        })),
        workOrders: openWorkOrders,
      };
    }
  );
}

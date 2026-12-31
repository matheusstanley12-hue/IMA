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
  workOrderHistory,
  workOrders,
} from '../db/schema.js';
import {
  canAccessClient,
  canAccessScope,
  requirePermission,
  resolveUserScope,
  validateHierarchyChain,
  type AuthUser,
} from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import {
  getAllowedMediaExt,
  isValidMediaMagicBytes,
  isValidSignatureDataUrl,
  isValidUuid,
  sanitizeUploadBaseName,
} from '../utils/validation.js';
import { generateOrderNumber } from './work-orders.js';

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
      const [existingReport] = await db
        .select()
        .from(technicalReports)
        .where(eq(technicalReports.activityId, existing.id));
      const [existingWo] = existing.workOrderId
        ? await db.select().from(workOrders).where(eq(workOrders.id, existing.workOrderId))
        : [undefined];
      return {
        status: 200,
        body: {
          activity: existing,
          report: existingReport ?? null,
          workOrder: existingWo ?? null,
          deduplicated: true,
        },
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
  if (
    !canAccessScope(scope, {
      clientId: check.resolved.clientId,
      unitId: check.resolved.unitId,
      areaId: check.resolved.areaId,
      equipmentId: check.resolved.equipmentId,
    })
  ) {
    return { status: 403, body: { error: 'Sem permissão para registrar atividade neste escopo.' } };
  }

  // Validate digital signatures strictly (PNG/JPEG/WEBP base64, max 1MB each)
  if (data.signatureDataUrl && !isValidSignatureDataUrl(data.signatureDataUrl)) {
    return { status: 400, body: { error: 'Assinatura do executante inválida ou maior que 1 MB.' } };
  }
  if (data.clientSignatureDataUrl && !isValidSignatureDataUrl(data.clientSignatureDataUrl)) {
    return { status: 400, body: { error: 'Assinatura do responsável da área inválida ou maior que 1 MB.' } };
  }
  // Validate media upload count, MIME allowlist, magic bytes, and per-file size caps before persisting
  if (data.media && data.media.length > 30) {
    return { status: 400, body: { error: 'Limite máximo de 30 anexos por atividade.' } };
  }
  if (data.media && data.media.length > 0) {
    for (const m of data.media) {
      const ext = getAllowedMediaExt(m.mimeType);
      if (!ext) {
        return {
          status: 400,
          body: { error: `Tipo de arquivo não permitido: ${m.mimeType}` },
        };
      }
      if (m.dataBase64) {
        const cleanB64 = m.dataBase64.replace(/^data:[^;]+;base64,/, '');
        const maxBytes = ext === '.mp4' || ext === '.webm' ? 15 * 1024 * 1024 : 10 * 1024 * 1024;
        const approxBytes = Math.ceil((cleanB64.length * 3) / 4);
        if (approxBytes > maxBytes) {
          return {
            status: 400,
            body: { error: `Arquivo "${m.fileName}" excede o tamanho máximo permitido.` },
          };
        }
        const buf = Buffer.from(cleanB64, 'base64');
        if (!isValidMediaMagicBytes(buf, ext)) {
          return {
            status: 400,
            body: { error: `Conteúdo do arquivo "${m.fileName}" não corresponde ao tipo ${m.mimeType}.` },
          };
        }
      }
    }
  }

  const startedAt = new Date(data.startedAt);
  const finishedAt = data.finishedAt ? new Date(data.finishedAt) : new Date();
  const durationMinutes = Math.max(
    1,
    Math.round((finishedAt.getTime() - startedAt.getTime()) / 60000)
  );

  const effectiveRemainingPercent =
    typeof data.remainingConditionPercent === 'number'
      ? data.remainingConditionPercent
      : typeof data.wearPercent === 'number'
        ? Math.max(0, Math.min(100, Number((100 - data.wearPercent).toFixed(1))))
        : null;
  const effectiveWearPercent =
    typeof data.wearPercent === 'number'
      ? data.wearPercent
      : effectiveRemainingPercent !== null
        ? Math.max(0, Math.min(100, Number((100 - effectiveRemainingPercent).toFixed(1))))
        : null;
  const nextSwapDateIso =
    typeof data.nextSwapDays === 'number'
      ? new Date(finishedAt.getTime() + data.nextSwapDays * 86400_000).toISOString()
      : null;

  const enrichedMeasurements: Record<string, unknown> = {
    ...data.measurements,
    ...(effectiveWearPercent !== null ? { desgaste_percent: effectiveWearPercent } : {}),
    ...(data.nextSwapDays ? { proxima_troca_dias: data.nextSwapDays, proxima_troca_data: nextSwapDateIso } : {}),
    ...(data.partQuantity ? { quantidade_pecas: data.partQuantity } : {}),
  };

  const enrichedResponses: Record<string, unknown> = {
    ...data.formResponses,
    ...(data.consultantName ? { consultor: data.consultantName } : {}),
    ...(data.executorsTeam && data.executorsTeam.length > 0 ? { equipe_executante: data.executorsTeam } : {}),
    ...(data.clientWorkOrderRef ? { numero_om: data.clientWorkOrderRef } : {}),
    ...(data.workOrderType ? { tipo_om: data.workOrderType } : {}),
    ...(data.wearMaterialDescription ? { material_desgaste: data.wearMaterialDescription } : {}),
    ...(data.partQuantity ? { quantidade_pecas: data.partQuantity } : {}),
    ...(effectiveWearPercent !== null ? { percentual_desgaste: effectiveWearPercent } : {}),
    ...(data.nextSwapDays ? { proxima_troca_dias: data.nextSwapDays, proxima_troca_data: nextSwapDateIso } : {}),
    ...(data.areaResponsibleName ? { responsavel_area: data.areaResponsibleName } : {}),
    ...(data.clientSignatureDataUrl ? { assinatura_cliente: data.clientSignatureDataUrl } : {}),
  };

  // 3. Enforce Work Order on EVERY service so 100% of executions are recorded as OS history!
  let resolvedWorkOrderId: string | null = null;
  let autoCreatedWo: typeof workOrders.$inferSelect | null = null;
  let existingWo: typeof workOrders.$inferSelect | null = null;

  if (data.workOrderId) {
    const [foundWo] = await db
      .select()
      .from(workOrders)
      .where(
        and(
          eq(workOrders.id, data.workOrderId),
          eq(workOrders.clientId, data.clientId),
          eq(workOrders.unitId, data.unitId),
          eq(workOrders.tagId, data.tagId)
        )
      );
    if (foundWo) {
      existingWo = foundWo;
      resolvedWorkOrderId = foundWo.id;
    }
  }

  if (!resolvedWorkOrderId) {
    const orderNumber = await generateOrderNumber(db);
    const woPriority =
      data.equipmentStatusObserved === 'PARALISADO'
        ? 'CRITICA'
        : data.equipmentStatusObserved === 'COM_RESTRICAO'
          ? 'ALTA'
          : 'MEDIA';
    const activityNames: Record<string, string> = {
      INSPECAO: 'Inspeção Operacional',
      INSTALACAO_RASPADOR: 'Instalação de Raspador',
      INSTALACAO_EQUIPAMENTO: 'Instalação de Equipamento',
      SUBSTITUICAO_LAMINA: 'Substituição de Lâmina',
      TROCA_COMPONENTE: 'Troca de Componente',
      REGISTRO_OCORRENCIA: 'Registro de Ocorrência',
      OUTRA: 'Outra Atividade',
    };
    const woDesc =
      data.statusReason?.trim() ||
      data.technicalNotes?.trim() ||
      `${activityNames[data.activityType] ?? data.activityType} aberta pelo executante em campo.`;

    const [createdWo] = await db
      .insert(workOrders)
      .values({
        orderNumber,
        clientWorkOrderRef: data.clientWorkOrderRef ?? null,
        clientId: data.clientId,
        unitId: data.unitId,
        areaId: data.areaId,
        tagId: data.tagId,
        equipmentId: data.equipmentId,
        createdByUserId: user.id,
        assignedToUserId: user.id,
        teamMembersJson: data.executorsTeam ?? [],
        priority: woPriority,
        activityType: data.activityType,
        description: woDesc,
        scheduledDate: startedAt,
        estimatedMinutes: durationMinutes,
        actualMinutes: data.status === 'CONCLUIDA' ? durationMinutes : null,
        completedAt: data.status === 'CONCLUIDA' ? finishedAt : null,
        conclusionReport:
          data.status === 'CONCLUIDA'
            ? data.recommendations?.trim() || data.technicalNotes?.trim() || 'Concluída via checklist de campo.'
            : null,
        status: data.status === 'CONCLUIDA' ? 'CONCLUIDA' : 'EM_EXECUCAO',
        openedFromField: true,
      })
      .returning();

    autoCreatedWo = createdWo;
    resolvedWorkOrderId = createdWo.id;

    await db.insert(workOrderHistory).values({
      workOrderId: createdWo.id,
      changedByUserId: user.id,
      fromStatus: null,
      toStatus: 'ABERTA',
      notes: 'Ordem de serviço aberta automaticamente pelo executante ao iniciar novo serviço em campo.',
    });
  }

  // 4. Insert Field Activity linked to the guaranteed Work Order
  const [activity] = await db
    .insert(fieldActivities)
    .values({
      clientUuid: data.clientUuid ?? null,
      workOrderId: resolvedWorkOrderId,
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
      measurementsJson: enrichedMeasurements,
      formResponsesJson: enrichedResponses,
      remainingConditionPercent: effectiveRemainingPercent,
      operatingHoursAtEvent: data.operatingHoursAtEvent ?? null,
      beltConditionObserved: data.beltConditionObserved ?? null,
      beltDamageNotes: data.beltDamageNotes ?? null,
      equipmentStatusObserved: data.equipmentStatusObserved ?? null,
      statusReason: data.statusReason ?? null,
      signatureDataUrl: data.signatureDataUrl ?? null,
      status: data.status,
      syncedAt: new Date(),
    })
    .returning();

  // 4. Persist Media Attachments (Photos/Videos) safely across local & serverless runtimes
  if (data.media && data.media.length > 0) {
    const uploadDir = process.env.VERCEL
      ? '/tmp/proflux-uploads'
      : process.env.UPLOAD_DIR
        ? path.resolve(process.cwd(), process.env.UPLOAD_DIR)
        : path.resolve(process.cwd(), 'uploads');
    try {
      fs.mkdirSync(uploadDir, { recursive: true });
    } catch {
      // Read-only filesystem fallback: dataBase64 stays persisted in Postgres
    }

    for (const m of data.media) {
      let storagePath = m.url ?? '';
      let sizeBytes = 0;
      if (m.dataBase64) {
        const cleanB64 = m.dataBase64.replace(/^data:[^;]+;base64,/, '');
        const buf = Buffer.from(cleanB64, 'base64');
        sizeBytes = buf.length;
        const forcedExt = getAllowedMediaExt(m.mimeType) ?? '.jpg';
        const safeBase = sanitizeUploadBaseName(m.fileName, forcedExt);
        const safeName = `${activity.id}_${crypto.randomBytes(6).toString('hex')}_${safeBase}`;
        storagePath = `/uploads/${safeName}`;
        try {
          fs.writeFileSync(path.join(uploadDir, safeName), buf);
        } catch {
          // Non-fatal on ephemeral/read-only runtimes; dataBase64 is stored in DB for PDF generation
        }
      }
      await db.insert(activityMedia).values({
        activityId: activity.id,
        fileName: m.fileName,
        mimeType: m.mimeType,
        category: m.category,
        photoStage: m.photoStage ?? 'GENERAL',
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
          remainingConditionPercent: effectiveRemainingPercent ?? 0,
          currentThicknessMm:
            typeof effectiveRemainingPercent === 'number' && prev.initialThicknessMm
              ? Number(((prev.initialThicknessMm * effectiveRemainingPercent) / 100).toFixed(1))
              : prev.currentThicknessMm,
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
  } else if (typeof effectiveRemainingPercent === 'number') {
    const severity = classifyBladeCondition(effectiveRemainingPercent, thresholds);
    const newOpCondition =
      severity === 'VERMELHO' ? 'CRITICO' : severity === 'AMARELO' ? 'ATENCAO' : 'NORMAL';

    await db
      .update(equipments)
      .set({
        currentRemainingPercent: effectiveRemainingPercent,
        operationalCondition: newOpCondition,
        lastInspectionAt: finishedAt,
        updatedAt: new Date(),
      })
      .where(eq(equipments.id, data.equipmentId));

    await db
      .update(components)
      .set({
        remainingConditionPercent: effectiveRemainingPercent,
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
              ? `Condição crítica de lâmina (${effectiveRemainingPercent}%)`
              : `Atenção: desgaste avançado de lâmina (${effectiveRemainingPercent}%)`,
          message: `TAG ${tagRow?.code ?? ''} — Equipamento ${eqRow?.model ?? ''} apresentou condição remanescente de ${effectiveRemainingPercent}%.`,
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
          triggerReason: `Condição remanescente crítica (${effectiveRemainingPercent}%) detectada em campo.`,
          recommendedProduct: eqRow?.bladeModel ?? eqRow?.model ?? 'Lâmina de Reposição',
          recommendedQuantity: data.partQuantity ?? eqRow?.bladeQuantity ?? 1,
          remainingConditionPercent: effectiveRemainingPercent,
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

  // Explicit Operational Checklist Status for Mapa de Operação (PARALISADO / COM_RESTRICAO / OPERANDO_OK)
  if (data.equipmentStatusObserved === 'PARALISADO') {
    await db
      .update(equipments)
      .set({ operationalCondition: 'PARADO', updatedAt: new Date() })
      .where(eq(equipments.id, data.equipmentId));
    await db.insert(alerts).values({
      clientId: data.clientId,
      unitId: data.unitId,
      equipmentId: data.equipmentId,
      activityId: activity.id,
      alertType: 'OCORRENCIA_CRITICA',
      severity: 'VERMELHO',
      title: `Equipamento PARALISADO: ${tagRow?.code ?? eqRow?.model ?? 'Equipamento'}`,
      message:
        data.statusReason?.trim() ||
        data.technicalNotes?.trim() ||
        'Equipamento sinalizado como paralisado no checklist operacional.',
      status: 'ABERTO',
    });
  } else if (data.equipmentStatusObserved === 'COM_RESTRICAO') {
    if (eqRow?.operationalCondition !== 'CRITICO') {
      await db
        .update(equipments)
        .set({ operationalCondition: 'ATENCAO', updatedAt: new Date() })
        .where(eq(equipments.id, data.equipmentId));
    }
    await db.insert(alerts).values({
      clientId: data.clientId,
      unitId: data.unitId,
      equipmentId: data.equipmentId,
      activityId: activity.id,
      alertType: 'OCORRENCIA_CRITICA',
      severity: 'AMARELO',
      title: `Operando com restrição: ${tagRow?.code ?? eqRow?.model ?? 'Equipamento'}`,
      message:
        data.statusReason?.trim() ||
        data.technicalNotes?.trim() ||
        'Equipamento sinalizado operando com restrição no checklist operacional.',
      status: 'ABERTO',
    });
  } else if (
    data.equipmentStatusObserved === 'OPERANDO_OK' &&
    data.activityType !== 'REGISTRO_OCORRENCIA' &&
    !(typeof effectiveRemainingPercent === 'number' && effectiveRemainingPercent < thresholds.greenMinPercent)
  ) {
    await db
      .update(equipments)
      .set({ operationalCondition: 'NORMAL', updatedAt: new Date() })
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

  // Complete linked work order / record automatic completion history!
  if (autoCreatedWo) {
    await db.insert(workOrderHistory).values({
      workOrderId: autoCreatedWo.id,
      changedByUserId: user.id,
      fromStatus: 'ABERTA',
      toStatus: data.status === 'CONCLUIDA' ? 'CONCLUIDA' : 'EM_EXECUCAO',
      notes:
        data.status === 'CONCLUIDA'
          ? `Concluída automaticamente pelo checklist de campo (Relatório ${report.reportCode}, ${durationMinutes} min).`
          : `Serviço em execução em campo (Relatório ${report.reportCode}).`,
    });
  } else if (existingWo && data.status === 'CONCLUIDA' && existingWo.status !== 'CONCLUIDA' && existingWo.status !== 'CANCELADA') {
    const reportText =
      data.recommendations?.trim() ||
      data.technicalNotes?.trim() ||
      'Concluída automaticamente via checklist de campo.';
    await db
      .update(workOrders)
      .set({
        status: 'CONCLUIDA',
        actualMinutes: durationMinutes,
        completedAt: finishedAt,
        conclusionReport: reportText,
        updatedAt: new Date(),
      })
      .where(eq(workOrders.id, existingWo.id));

    await db.insert(workOrderHistory).values({
      workOrderId: existingWo.id,
      changedByUserId: user.id,
      fromStatus: existingWo.status,
      toStatus: 'CONCLUIDA',
      notes: `Concluída automaticamente pelo checklist de campo (Relatório ${report.reportCode}, ${durationMinutes} min).`,
    });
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
    body: {
      activity,
      report,
      workOrder: autoCreatedWo ?? existingWo,
      deduplicated: false,
    },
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
      for (const [label, val] of [
        ['cliente', q.clientId],
        ['unidade', q.unitId],
        ['área', q.areaId],
        ['TAG', q.tagId],
        ['equipamento', q.equipmentId],
      ] as const) {
        if (val && !isValidUuid(val)) {
          return reply.code(400).send({ error: `Identificador de ${label} inválido.` });
        }
      }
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
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de atividade inválido.' });
      const [activity] = await db
        .select()
        .from(fieldActivities)
        .where(eq(fieldActivities.id, id));
      if (!activity) return reply.code(404).send({ error: 'Atividade não encontrada.' });

      const scope = await resolveUserScope(db, request.user);
      if (
        !canAccessScope(scope, {
          clientId: activity.clientId,
          unitId: activity.unitId,
          areaId: activity.areaId,
          equipmentId: activity.equipmentId,
        })
      ) {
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
      if (body.activities.length > 50) {
        return reply.code(400).send({ error: 'Limite máximo de 50 atividades por lote de sincronização.' });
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

  // Offline Bundle Download for Mobile SQLite / APK / PWA IndexedDB
  app.get(
    '/api/field/offline-bundle',
    { preHandler: [requirePermission('activities:create')] },
    async (request) => {
      const scope = await resolveUserScope(db, request.user);

      // Fast parallel path for unrestricted internal users
      if (scope.unrestricted) {
        const [clientList, unitList, areaList, subareaList, tagList, equipmentList, templates, versions, allWos] =
          await Promise.all([
            db.select().from(clients),
            db.select().from(operationalUnits),
            db.select().from(areas),
            db.select().from(subareas),
            db.select().from(tags),
            db.select().from(equipments),
            db.select().from(formTemplates),
            db.select().from(formTemplateVersions),
            db.select().from(workOrders),
          ]);
        const openWorkOrders = allWos.filter(
          (w) => w.status !== 'CONCLUIDA' && w.status !== 'CANCELADA'
        );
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

      const clientList =
        scope.clientIds.length > 0
          ? await db.select().from(clients).where(inArray(clients.id, scope.clientIds))
          : [];
      const allowedClientIds = clientList.map((c) => c.id);

      const unitList =
        allowedClientIds.length > 0
          ? await db
              .select()
              .from(operationalUnits)
              .where(
                and(
                  inArray(operationalUnits.clientId, allowedClientIds),
                  ...(scope.unitIds.length > 0 ? [inArray(operationalUnits.id, scope.unitIds)] : [])
                )
              )
          : [];
      const unitIds = unitList.map((u) => u.id);

      const areaList =
        unitIds.length > 0
          ? await db
              .select()
              .from(areas)
              .where(
                and(
                  inArray(areas.unitId, unitIds),
                  ...(scope.areaIds.length > 0 ? [inArray(areas.id, scope.areaIds)] : [])
                )
              )
          : [];
      const areaIds = areaList.map((a) => a.id);

      const [subareaList, tagList, equipmentListRaw, templates, versions, allWos] = await Promise.all([
        areaIds.length > 0 ? db.select().from(subareas).where(inArray(subareas.areaId, areaIds)) : Promise.resolve([]),
        areaIds.length > 0 ? db.select().from(tags).where(inArray(tags.areaId, areaIds)) : Promise.resolve([]),
        areaIds.length > 0 ? db.select().from(equipments).where(inArray(equipments.areaId, areaIds)) : Promise.resolve([]),
        db.select().from(formTemplates),
        db.select().from(formTemplateVersions),
        allowedClientIds.length > 0
          ? db.select().from(workOrders).where(inArray(workOrders.clientId, allowedClientIds))
          : Promise.resolve([]),
      ]);

      const unitIdSet = new Set(unitIds);
      const areaIdSet = new Set(areaIds);
      const equipmentList =
        scope.equipmentIds.length > 0
          ? equipmentListRaw.filter((e) => scope.equipmentIds.includes(e.id))
          : equipmentListRaw;
      const eqIdSet = new Set(equipmentList.map((e) => e.id));
      const openWorkOrders = allWos.filter(
        (w) =>
          w.status !== 'CONCLUIDA' &&
          w.status !== 'CANCELADA' &&
          unitIdSet.has(w.unitId) &&
          areaIdSet.has(w.areaId) &&
          (!w.equipmentId || eqIdSet.has(w.equipmentId))
      );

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

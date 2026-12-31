import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray } from 'drizzle-orm';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { hasPermission, REPORT_APPROVAL_STATUSES } from '@proflux/shared';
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
} from '../db/schema.js';
import { canAccessClient, requirePermission, resolveUserScope } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { isValidUuid } from '../utils/validation.js';

export async function registerReportRoutes(app: FastifyInstance, db: AppDatabase) {
  app.get(
    '/api/reports',
    { preHandler: [requirePermission('reports:read')] },
    async (request, reply) => {
      const q = request.query as {
        clientId?: string;
        unitId?: string;
        areaId?: string;
        year?: string;
        month?: string;
        approvalStatus?: string;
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
      const conditions = [];
      if (!scope.unrestricted && scope.unitIds.length > 0) {
        conditions.push(inArray(technicalReports.unitId, scope.unitIds));
      }
      if (!scope.unrestricted && scope.areaIds.length > 0) {
        conditions.push(inArray(technicalReports.areaId, scope.areaIds));
      }
      if (q.clientId) conditions.push(eq(technicalReports.clientId, q.clientId));
      else if (!scope.unrestricted) {
        if (scope.clientIds.length === 0) return { items: [] };
        conditions.push(inArray(technicalReports.clientId, scope.clientIds));
      }

      // Client Portal users see ONLY PUBLISHED reports
      if (request.user.role === 'CLIENT') {
        conditions.push(eq(technicalReports.approvalStatus, 'PUBLICADO'));
      } else if (q.approvalStatus) {
        conditions.push(eq(technicalReports.approvalStatus, q.approvalStatus));
      }

      if (q.unitId) conditions.push(eq(technicalReports.unitId, q.unitId));
      if (q.areaId) conditions.push(eq(technicalReports.areaId, q.areaId));
      if (q.year) {
        const y = Number(q.year);
        if (Number.isInteger(y) && y >= 2000 && y <= 2100) conditions.push(eq(technicalReports.year, y));
      }
      if (q.month) {
        const m = Number(q.month);
        if (Number.isInteger(m) && m >= 1 && m <= 12) conditions.push(eq(technicalReports.month, m));
      }

      const items =
        conditions.length > 0
          ? await db
              .select()
              .from(technicalReports)
              .where(and(...conditions))
              .orderBy(desc(technicalReports.createdAt))
          : await db.select().from(technicalReports).orderBy(desc(technicalReports.createdAt));

      const [clientList, unitList, areaList, eqList, tagList] = await Promise.all([
        db.select({ id: clients.id, tradeName: clients.tradeName }).from(clients),
        db.select({ id: operationalUnits.id, name: operationalUnits.name }).from(operationalUnits),
        db.select({ id: areas.id, name: areas.name }).from(areas),
        db.select({ id: equipments.id, model: equipments.model, tagId: equipments.tagId }).from(equipments),
        db.select({ id: tags.id, code: tags.code }).from(tags),
      ]);
      const clientMap = new Map(clientList.map((c) => [c.id, c.tradeName]));
      const unitMap = new Map(unitList.map((u) => [u.id, u.name]));
      const areaMap = new Map(areaList.map((a) => [a.id, a.name]));
      const tagMap = new Map(tagList.map((t) => [t.id, t.code]));
      const eqMap = new Map(eqList.map((e) => [e.id, e]));

      return {
        items: items.map((r) => {
          const eqRow = eqMap.get(r.equipmentId);
          return {
            ...r,
            clientName: clientMap.get(r.clientId) ?? '-',
            unitName: unitMap.get(r.unitId) ?? '-',
            areaName: areaMap.get(r.areaId) ?? '-',
            tagCode: eqRow ? tagMap.get(eqRow.tagId) ?? '-' : '-',
            equipmentModel: eqRow?.model ?? '-',
          };
        }),
      };
    }
  );

  app.patch(
    '/api/reports/:id/validate',
    { preHandler: [requirePermission('reports:validate')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de relatório inválido.' });
      const parsed = z
        .object({
          approvalStatus: z.enum(REPORT_APPROVAL_STATUSES),
          validationNotes: z.string().max(2000).nullable().optional(),
        })
        .safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Dados inválidos', details: parsed.error.flatten() });
      }
      if (
        parsed.data.approvalStatus === 'PUBLICADO' &&
        !hasPermission(request.user.role, 'reports:publish')
      ) {
        return reply.code(403).send({
          error: 'Apenas Gestores ou Administradores podem publicar relatórios no Portal do Cliente.',
        });
      }

      const [existing] = await db
        .select()
        .from(technicalReports)
        .where(eq(technicalReports.id, id));
      if (!existing) return reply.code(404).send({ error: 'Relatório não encontrado.' });

      const scope = await resolveUserScope(db, request.user);
      if (
        !canAccessClient(scope, existing.clientId) ||
        (!scope.unrestricted && scope.unitIds.length > 0 && !scope.unitIds.includes(existing.unitId)) ||
        (!scope.unrestricted && scope.areaIds.length > 0 && !scope.areaIds.includes(existing.areaId))
      ) {
        return reply.code(403).send({ error: 'Acesso negado a este relatório.' });
      }

      const now = new Date();
      const [updated] = await db
        .update(technicalReports)
        .set({
          approvalStatus: parsed.data.approvalStatus,
          validationNotes: parsed.data.validationNotes ?? existing.validationNotes,
          validatedByUserId: request.user.id,
          validatedAt: now,
          publishedAt: parsed.data.approvalStatus === 'PUBLICADO' ? now : existing.publishedAt,
          updatedAt: now,
        })
        .where(eq(technicalReports.id, id))
        .returning();

      await writeAuditLog(db, {
        userId: request.user.id,
        userRole: request.user.role,
        action: 'VALIDATE_TECHNICAL_REPORT',
        entityType: 'TECHNICAL_REPORT',
        entityId: id,
        clientId: existing.clientId,
        before: { approvalStatus: existing.approvalStatus },
        after: { approvalStatus: updated.approvalStatus },
        ipAddress: request.ip,
      });

      return reply.send(updated);
    }
  );

  // ---------------- PROFESSIONAL PDF GENERATION ----------------
  app.get(
    '/api/reports/:id/pdf',
    { preHandler: [requirePermission('reports:read')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!isValidUuid(id)) return reply.code(400).send({ error: 'Identificador de relatório inválido.' });
      const [report] = await db
        .select()
        .from(technicalReports)
        .where(eq(technicalReports.id, id));
      if (!report) return reply.code(404).send({ error: 'Relatório não encontrado.' });

      const scope = await resolveUserScope(db, request.user);
      if (
        !canAccessClient(scope, report.clientId) ||
        (!scope.unrestricted && scope.unitIds.length > 0 && !scope.unitIds.includes(report.unitId)) ||
        (!scope.unrestricted && scope.areaIds.length > 0 && !scope.areaIds.includes(report.areaId))
      ) {
        return reply.code(403).send({ error: 'Acesso negado a este relatório.' });
      }
      if (request.user.role === 'CLIENT' && report.approvalStatus !== 'PUBLICADO') {
        return reply.code(403).send({ error: 'Relatório ainda não publicado para o portal do cliente.' });
      }

      const [[activity], [client], [unit], [area], [eqRow], mediaRows] = await Promise.all([
        db.select().from(fieldActivities).where(eq(fieldActivities.id, report.activityId)),
        db.select().from(clients).where(eq(clients.id, report.clientId)),
        db.select().from(operationalUnits).where(eq(operationalUnits.id, report.unitId)),
        db.select().from(areas).where(eq(areas.id, report.areaId)),
        db.select().from(equipments).where(eq(equipments.id, report.equipmentId)),
        db.select().from(activityMedia).where(eq(activityMedia.activityId, report.activityId)),
      ]);

      const [tagRow] = eqRow
        ? await db.select().from(tags).where(eq(tags.id, eqRow.tagId))
        : [undefined];
      const [executor] = activity
        ? await db.select().from(users).where(eq(users.id, activity.executorUserId))
        : [undefined];

      const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));

      const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        const pageW = doc.page.width;
        const margin = 40;
        const contentW = pageW - margin * 2;
        const navy = '#041F3E';
        const royal = '#0B325B';
        const orange = '#F96302';

        const formResponses = (activity?.formResponsesJson ?? {}) as Record<string, unknown>;
        const measurements = (activity?.measurementsJson ?? {}) as Record<string, unknown>;

        const formatBrDate = (d?: Date | null) =>
          d
            ? d.toLocaleString('pt-BR', {
                timeZone: 'America/Sao_Paulo',
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : '-';

        const activityLabels: Record<string, string> = {
          INSPECAO: 'Inspeção Operacional',
          INSTALACAO_RASPADOR: 'Instalação de Raspador',
          INSTALACAO_EQUIPAMENTO: 'Instalação de Equipamento',
          SUBSTITUICAO_LAMINA: 'Substituição de Lâmina / Guia',
          TROCA_COMPONENTE: 'Troca de Componente',
          REGISTRO_OCORRENCIA: 'Registro de Ocorrência',
          OUTRA: 'Outra Atividade',
        };

        const ensureSpace = (minHeight: number) => {
          if (doc.y + minHeight > doc.page.height - 52) {
            doc.addPage();
            doc.y = margin;
          }
        };

        // ---- HEADER BANNER WITH REAL IMA LOGO ----
        doc.rect(0, 0, pageW, 74).fill(navy);
        doc.rect(0, 74, pageW, 4).fill(orange);

        const logoCandidates = [
          path.resolve(process.cwd(), 'apps/web/public/logo-ima.png'),
          path.resolve(process.cwd(), '../web/public/logo-ima.png'),
          path.resolve(process.cwd(), 'public/logo-ima.png'),
        ];
        const logoPath = logoCandidates.find((p) => fs.existsSync(p));
        let titleX = margin;
        if (logoPath) {
          try {
            doc.image(logoPath, margin, 21, { fit: [128, 34] });
            titleX = margin + 140;
          } catch {
            titleX = margin;
          }
        }
        doc.fillColor('#FFFFFF').fontSize(14).font('Helvetica-Bold').text('RELATÓRIO DIÁRIO DE SERVIÇO DETALHADO', titleX, 20, { width: pageW - titleX - margin });
        doc.fillColor('#CBD5E1').fontSize(8.5).font('Helvetica').text(
          `Código: ${report.reportCode}   |   Status: ${report.approvalStatus}   |   Emitido em: ${formatBrDate(new Date())}`,
          titleX,
          40,
          { width: pageW - titleX - margin }
        );
        doc.fillColor('#FDBA74').fontSize(8).font('Helvetica-Bold').text(
          'IMA Equipamentos Industriais • Plataforma Proflux Tecnologia',
          titleX,
          54,
          { width: pageW - titleX - margin }
        );

        doc.y = 90;

        // ---- TOP EXECUTIVE META BOX + OPERATIONAL STATUS BANNER ----
        const opStatus = activity?.equipmentStatusObserved ?? (eqRow?.operationalCondition === 'PARADO' ? 'PARALISADO' : eqRow?.operationalCondition === 'CRITICO' || eqRow?.operationalCondition === 'ATENCAO' ? 'COM_RESTRICAO' : 'OPERANDO_OK');
        const statusTheme =
          opStatus === 'PARALISADO'
            ? { bg: '#FEE2E2', border: '#EF4444', text: '#991B1B', label: 'PARALISADO' }
            : opStatus === 'COM_RESTRICAO'
              ? { bg: '#FEF3C7', border: '#F59E0B', text: '#92400E', label: 'OPERANDO COM RESTRIÇÃO' }
              : { bg: '#DCFCE7', border: '#22C55E', text: '#166534', label: 'OPERANDO OK' };

        const bannerY = doc.y;
        doc.rect(margin, bannerY, contentW, 34).fillAndStroke(statusTheme.bg, statusTheme.border);
        doc.fillColor(statusTheme.text).fontSize(9.5).font('Helvetica-Bold').text(`SITUAÇÃO OPERACIONAL: ${statusTheme.label}`, margin + 10, bannerY + 6, { width: contentW - 20, lineBreak: false });
        const reasonText =
          activity?.statusReason ||
          (opStatus === 'OPERANDO_OK' ? 'Equipamento operando dentro dos parâmetros normais.' : activity?.technicalNotes || 'Verificar observações técnicas abaixo.');
        doc.fillColor('#1E293B').fontSize(8).font('Helvetica').text(reasonText, margin + 10, bannerY + 19, { width: contentW - 20, ellipsis: true, lineBreak: false });
        doc.y = bannerY + 42;

        // ---- SECTION HELPER ----
        const sectionHeader = (title: string) => {
          ensureSpace(44);
          const secY = doc.y;
          doc.rect(margin, secY, contentW, 18).fill(royal);
          doc.fillColor('#FFFFFF').fontSize(9).font('Helvetica-Bold').text(title, margin + 8, secY + 5, { width: contentW - 16, lineBreak: false });
          doc.y = secY + 22;
        };

        // ---- ZEBRA TABLE HELPER ----
        const drawKvTable = (rows: Array<[string, string]>) => {
          const labelW = 165;
          const valW = contentW - labelW;
          let idx = 0;
          for (const [k, v] of rows) {
            const safeVal = v && v.trim() ? v.trim() : '—';
            doc.fontSize(8.5).font('Helvetica');
            const textH = Math.max(12, doc.heightOfString(safeVal, { width: valW - 14 }));
            const rowH = textH + 7;
            ensureSpace(rowH + 4);
            const rowY = doc.y;
            doc.rect(margin, rowY, contentW, rowH).fill(idx % 2 === 0 ? '#F8FAFC' : '#FFFFFF');
            doc.moveTo(margin, rowY + rowH).lineTo(margin + contentW, rowY + rowH).strokeColor('#E2E8F0').lineWidth(0.5).stroke();
            doc.fillColor('#334155').font('Helvetica-Bold').text(k, margin + 8, rowY + 4, { width: labelW - 14 });
            doc.moveTo(margin + labelW, rowY + 3).lineTo(margin + labelW, rowY + rowH - 3).strokeColor('#CBD5E1').lineWidth(1).stroke();
            doc.fillColor('#0F172A').font('Helvetica').text(safeVal, margin + labelW + 8, rowY + 4, { width: valW - 14 });
            doc.y = rowY + rowH;
            idx++;
          }
          doc.y += 6;
        };

        const teamList = Array.isArray(formResponses.equipe_executante)
          ? (formResponses.equipe_executante as string[]).filter(Boolean).join(', ')
          : '';
        const remPct = activity?.remainingConditionPercent;
        const wearPct =
          typeof formResponses.percentual_desgaste === 'number'
            ? formResponses.percentual_desgaste
            : typeof measurements.desgaste_percent === 'number'
              ? measurements.desgaste_percent
              : remPct !== null && remPct !== undefined
                ? Math.max(0, Math.min(100, Math.round(100 - remPct)))
                : null;
        const nextSwapDays =
          typeof formResponses.proxima_troca_dias === 'number'
            ? formResponses.proxima_troca_dias
            : typeof measurements.proxima_troca_dias === 'number'
              ? measurements.proxima_troca_dias
              : null;
        const nextSwapDateStr =
          nextSwapDays !== null && activity
            ? new Date((activity.finishedAt ?? activity.startedAt).getTime() + nextSwapDays * 86400_000).toLocaleDateString('pt-BR')
            : null;
        const specs = (tagRow?.technicalSpecsJson ?? {}) as Record<string, unknown>;
        const beltInches =
          typeof specs.larguraPolegadas === 'string' && specs.larguraPolegadas.trim()
            ? specs.larguraPolegadas
            : eqRow?.beltWidthMm
              ? `${Math.round(eqRow.beltWidthMm / 25.4)}" (${eqRow.beltWidthMm} mm)`
              : tagRow?.beltWidthMm
                ? `${Math.round(tagRow.beltWidthMm / 25.4)}" (${tagRow.beltWidthMm} mm)`
                : '—';
        const gpsStr =
          activity?.latitude !== null &&
          activity?.latitude !== undefined &&
          activity?.longitude !== null &&
          activity?.longitude !== undefined
            ? `${activity.latitude.toFixed(5)} / ${activity.longitude.toFixed(5)}`
            : 'Não coletada';

        let secNum = 1;
        sectionHeader(`${secNum++}. DADOS DO SERVIÇO, CLIENTE E EQUIPAMENTO`);
        drawKvTable([
          ['Consultor Responsável', typeof formResponses.consultor === 'string' ? formResponses.consultor : '—'],
          ['Inspetor / Executante(s)', teamList || executor?.name || '—'],
          ['Cliente', `${client?.tradeName ?? '-'}${client?.legalName ? ` (${client.legalName})` : ''}${client?.cnpj ? ` — CNPJ ${client.cnpj}` : ''}`],
          ['Mina / Unidade Operacional', `${unit?.name ?? '-'}${unit?.city ? ` (${unit.city}/${unit.state})` : ''}`],
          ['Área', area?.name ?? '—'],
          ['Número da OM / Tipo', `${typeof formResponses.numero_om === 'string' ? formResponses.numero_om : '—'}   |   Tipo: ${typeof formResponses.tipo_om === 'string' ? formResponses.tipo_om : '—'}`],
          ['TAG do Equipamento', `${tagRow?.code ?? '-'}${tagRow?.conveyorName ? ` — ${tagRow.conveyorName}` : ''}`],
          ['Equipamento / Modelo', `${eqRow?.equipmentType ?? '-'} — ${eqRow?.manufacturer ?? ''} ${eqRow?.model ?? ''}`.trim()],
          ['Largura da Correia (Polegadas)', beltInches],
          ['Início / Término / Duração', `${formatBrDate(activity?.startedAt)}  até  ${formatBrDate(activity?.finishedAt)}  (${activity?.durationMinutes ?? 0} min)`],
          ['Localização GPS', gpsStr],
          ['Atividade Executada', activity ? activityLabels[activity.activityType] ?? activity.activityType : '—'],
          ['Descrição do Material de Desgaste', typeof formResponses.material_desgaste === 'string' ? formResponses.material_desgaste : eqRow?.bladeModel ?? eqRow?.bladeMaterial ?? '—'],
          ['Quantidade de Peças', formResponses.quantidade_pecas !== undefined ? String(formResponses.quantidade_pecas) : measurements.quantidade_pecas !== undefined ? String(measurements.quantidade_pecas) : String(eqRow?.bladeQuantity ?? '—')],
          ['Desgaste / Condição Remanescente', wearPct !== null && remPct !== null && remPct !== undefined ? `Desgaste: ${wearPct}%   |   Remanescente: ${remPct}%` : 'Não aferida'],
          ['Próxima Troca Prevista', nextSwapDays !== null ? `${nextSwapDays} dias${nextSwapDateStr ? ` (prev. ${nextSwapDateStr})` : ''}` : '—'],
          ['Condição da Correia', activity?.beltConditionObserved ?? tagRow?.beltCondition ?? '—'],
          ['Responsável da Área (Cliente)', typeof formResponses.responsavel_area === 'string' ? formResponses.responsavel_area : '—'],
        ]);

        // Extra custom checklist answers (skip keys already displayed above)
        const hiddenKeys = new Set([
          'consultor', 'equipe_executante', 'numero_om', 'tipo_om', 'material_desgaste',
          'quantidade_pecas', 'percentual_desgaste', 'proxima_troca_dias', 'proxima_troca_data',
          'responsavel_area', 'assinatura_cliente',
        ]);
        const extraResp = Object.entries(formResponses).filter(([k, v]) => !hiddenKeys.has(k) && v !== '' && v !== null && v !== undefined);
        if (extraResp.length > 0) {
          sectionHeader(`${secNum++}. RESPOSTAS DO CHECKLIST PADRONIZADO`);
          drawKvTable(
            extraResp.map(([k, v]) => [
              k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
              Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'Sim' : 'Não') : String(v),
            ])
          );
        }

        // ---- OBSERVAÇÕES E RECOMENDAÇÕES ----
        sectionHeader(`${secNum++}. OBSERVAÇÕES TÉCNICAS E RECOMENDAÇÕES`);
        const notesText = activity?.technicalNotes?.trim() || 'Sem observações técnicas adicionais.';
        const recText = activity?.recommendations?.trim() || 'Manter plano preventivo de inspeções.';
        drawKvTable([
          ['Observações Técnicas', notesText],
          ['Recomendações', recText],
          ...(activity?.beltDamageNotes ? [['Danos na Correia', activity.beltDamageNotes] as [string, string]] : []),
        ]);

        // ---- COMPACT 3-COLUMN PHOTO GRIDS GROUPED BY STAGE ----
        const uploadDir = process.env.UPLOAD_DIR
          ? path.resolve(process.cwd(), process.env.UPLOAD_DIR)
          : process.env.VERCEL
            ? '/tmp/proflux-uploads'
            : path.resolve(process.cwd(), 'uploads');

        const photoRows = mediaRows.filter((m) => m.category === 'PHOTO');
        const stages: Array<{ key: string; title: string }> = [
          { key: 'BEFORE', title: 'FOTOS ANTES DA EXECUÇÃO DA ATIVIDADE' },
          { key: 'AFTER', title: 'FOTOS APÓS A EXECUÇÃO DA ATIVIDADE' },
          { key: 'SAFETY_DOC', title: 'DOCUMENTOS DE SMS (DSS, OS, ANÁLISE DE RISCO, PT, CHECKLIST)' },
          { key: 'GENERAL', title: 'OUTRAS EVIDÊNCIAS FOTOGRÁFICAS' },
        ];

        const renderPhotoGrid = (title: string, photos: typeof photoRows) => {
          if (photos.length === 0) return;
          sectionHeader(`${title} (${photos.length})`);
          const cols = 3;
          const gap = 10;
          const cellW = (contentW - gap * (cols - 1)) / cols;
          const imgH = 112;
          const cellH = imgH + 22;

          for (let i = 0; i < photos.length; i += cols) {
            ensureSpace(cellH + 8);
            const rowY = doc.y;
            const slice = photos.slice(i, i + cols);
            slice.forEach((m, cIdx) => {
              const x = margin + cIdx * (cellW + gap);
              doc.rect(x, rowY, cellW, cellH).fillAndStroke('#F8FAFC', '#E2E8F0');
              try {
                if (m.dataBase64) {
                  const clean = m.dataBase64.replace(/^data:[^;]+;base64,/, '');
                  doc.image(Buffer.from(clean, 'base64'), x + 4, rowY + 4, { fit: [cellW - 8, imgH - 4], align: 'center', valign: 'center' });
                } else {
                  const localFile = path.join(uploadDir, path.basename(m.storagePath));
                  if (fs.existsSync(localFile)) {
                    doc.image(localFile, x + 4, rowY + 4, { fit: [cellW - 8, imgH - 4], align: 'center', valign: 'center' });
                  }
                }
              } catch {
                doc.fillColor('#94A3B8').fontSize(7.5).text('Imagem indisponível', x + 8, rowY + 50, { width: cellW - 16, align: 'center' });
              }
              doc.fillColor('#334155').fontSize(7).font('Helvetica').text(
                m.caption?.trim() || m.fileName,
                x + 5,
                rowY + imgH + 4,
                { width: cellW - 10, height: 16, ellipsis: true, align: 'center' }
              );
            });
            doc.y = rowY + cellH + 8;
          }
        };

        if (photoRows.length > 0) {
          for (const st of stages) {
            const matched = photoRows.filter((m) => (m.photoStage || 'GENERAL') === st.key);
            renderPhotoGrid(st.title, matched);
          }
        }

        // ---- DUAL SIGNATURE BLOCK (NO WASTED BLANK PAGE!) ----
        ensureSpace(115);
        sectionHeader(`${secNum++}. ASSINATURAS E APROVAÇÃO`);
        const sigBoxW = (contentW - 18) / 2;
        const sigBoxY = doc.y;

        // Left: Executor
        doc.rect(margin, sigBoxY, sigBoxW, 82).fillAndStroke('#FFFFFF', '#CBD5E1');
        if (activity?.signatureDataUrl?.startsWith('data:image/')) {
          try {
            const sigBuf = Buffer.from(activity.signatureDataUrl.replace(/^data:[^;]+;base64,/, ''), 'base64');
            doc.image(sigBuf, margin + 12, sigBoxY + 6, { fit: [sigBoxW - 24, 52], align: 'center', valign: 'center' });
          } catch {
            // Skip invalid image
          }
        }
        doc.moveTo(margin + 14, sigBoxY + 62).lineTo(margin + sigBoxW - 14, sigBoxY + 62).strokeColor('#94A3B8').stroke();
        doc.fillColor('#334155').fontSize(7.5).font('Helvetica-Bold').text(
          `Executante: ${executor?.name ?? 'Não identificado'}`,
          margin + 8,
          sigBoxY + 66,
          { width: sigBoxW - 16, align: 'center' }
        );

        // Right: Area Responsible (Client)
        const rightX = margin + sigBoxW + 18;
        doc.rect(rightX, sigBoxY, sigBoxW, 82).fillAndStroke('#FFFFFF', '#CBD5E1');
        const clientSig = typeof formResponses.assinatura_cliente === 'string' ? formResponses.assinatura_cliente : null;
        if (clientSig?.startsWith('data:image/')) {
          try {
            const sigBuf2 = Buffer.from(clientSig.replace(/^data:[^;]+;base64,/, ''), 'base64');
            doc.image(sigBuf2, rightX + 12, sigBoxY + 6, { fit: [sigBoxW - 24, 52], align: 'center', valign: 'center' });
          } catch {
            // Skip invalid image
          }
        }
        doc.moveTo(rightX + 14, sigBoxY + 62).lineTo(rightX + sigBoxW - 14, sigBoxY + 62).strokeColor('#94A3B8').stroke();
        doc.fillColor('#334155').fontSize(7.5).font('Helvetica-Bold').text(
          `Responsável da Área: ${typeof formResponses.responsavel_area === 'string' ? formResponses.responsavel_area : 'Não coletada'}`,
          rightX + 8,
          sigBoxY + 66,
          { width: sigBoxW - 16, align: 'center' }
        );

        doc.y = sigBoxY + 90;
        if (report.validationNotes) {
          doc.fillColor('#475569').fontSize(8).font('Helvetica').text(`Parecer da Validação: ${report.validationNotes}`, margin);
        }

        // ---- PAGE FOOTERS (Página X / Y) ----
        const range = doc.bufferedPageRange();
        for (let p = 0; p < range.count; p++) {
          doc.switchToPage(range.start + p);
          const prevBottom = doc.page.margins.bottom;
          doc.page.margins.bottom = 0;
          doc.moveTo(margin, doc.page.height - 34).lineTo(pageW - margin, doc.page.height - 34).strokeColor('#CBD5E1').lineWidth(0.5).stroke();
          doc.fillColor('#64748B').fontSize(7.5).font('Helvetica').text(
            'IMA Equipamentos Industriais • Proflux Tecnologia — Documento Técnico Auditável',
            margin,
            doc.page.height - 28,
            { width: contentW - 80, lineBreak: false }
          );
          doc.text(
            `Página ${p + 1} / ${range.count}`,
            pageW - margin - 70,
            doc.page.height - 28,
            { width: 70, align: 'right', lineBreak: false }
          );
          doc.page.margins.bottom = prevBottom;
        }

        doc.end();
      });

      const safePdfName = String(report.reportCode || 'relatorio').replace(/[^a-zA-Z0-9._-]/g, '_');
      reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `inline; filename="${safePdfName}.pdf"`)
        .header('X-Content-Type-Options', 'nosniff')
        .header('Cache-Control', 'private, no-store')
        .send(pdfBuffer);
    }
  );
}

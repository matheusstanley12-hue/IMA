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
      const scope = await resolveUserScope(db, request.user);
      if (q.clientId && !canAccessClient(scope, q.clientId)) {
        return reply.code(403).send({ error: 'Acesso negado a este cliente.' });
      }

      const conditions = [];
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
      if (q.year) conditions.push(eq(technicalReports.year, Number(q.year)));
      if (q.month) conditions.push(eq(technicalReports.month, Number(q.month)));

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
      const [report] = await db
        .select()
        .from(technicalReports)
        .where(eq(technicalReports.id, id));
      if (!report) return reply.code(404).send({ error: 'Relatório não encontrado.' });

      const scope = await resolveUserScope(db, request.user);
      if (!canAccessClient(scope, report.clientId)) {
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

      const doc = new PDFDocument({ margin: 48, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));

      const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        // Header Banner
        doc.rect(0, 0, doc.page.width, 84).fill('#04132B');
        doc.fillColor('#F96302').fontSize(17).font('Helvetica-Bold').text('IMA EQUIPAMENTOS INDUSTRIAIS', 48, 22);
        doc
          .fillColor('#E2E8F0')
          .fontSize(10)
          .font('Helvetica')
          .text('RELATÓRIO TÉCNICO DE CONFIABILIDADE E MANUTENÇÃO INDUSTRIAL', 48, 46);
        doc
          .fillColor('#94A3B8')
          .fontSize(9)
          .text(`Código: ${report.reportCode}  |  Status: ${report.approvalStatus}`, 48, 62);

        doc.moveDown(3);
        doc.fillColor('#0F172A');

        const sectionHeader = (title: string) => {
          doc.moveDown(0.8);
          doc.fontSize(11).font('Helvetica-Bold').fillColor('#0F172A').text(title);
          doc.moveTo(48, doc.y + 2).lineTo(doc.page.width - 48, doc.y + 2).strokeColor('#CBD5E1').stroke();
          doc.moveDown(0.4);
          doc.fontSize(9.5).font('Helvetica').fillColor('#1E293B');
        };

        sectionHeader('1. IDENTIFICAÇÃO DO CLIENTE E ATIVO');
        doc.text(`Cliente: ${client?.tradeName ?? '-'} (${client?.legalName ?? '-'}) — CNPJ: ${client?.cnpj ?? '-'}`);
        doc.text(`Unidade Operacional: ${unit?.name ?? '-'} (${unit?.city ?? '-'}/${unit?.state ?? '-'})`);
        doc.text(`Área: ${area?.name ?? '-'}  |  TAG: ${tagRow?.code ?? '-'} (${tagRow?.conveyorName ?? '-'})`);
        doc.text(`Equipamento: ${eqRow?.manufacturer ?? '-'} ${eqRow?.model ?? '-'} (${eqRow?.equipmentType ?? '-'})`);
        doc.text(`Posição / Lâmina: ${eqRow?.scraperPosition ?? '-'}  |  Lâmina: ${eqRow?.bladeModel ?? '-'} (${eqRow?.bladeMaterial ?? '-'})`);

        sectionHeader('2. DADOS DA ATIVIDADE EM CAMPO');
        doc.text(`Tipo de Atividade: ${activity?.activityType ?? '-'}`);
        doc.text(`Executante Responsável: ${executor?.name ?? '-'}`);
        doc.text(`Início: ${activity?.startedAt?.toISOString() ?? '-'}  |  Término: ${activity?.finishedAt?.toISOString() ?? '-'}`);
        doc.text(`Tempo de Execução: ${activity?.durationMinutes ?? 0} minutos`);
        if (activity?.latitude && activity?.longitude) {
          doc.text(`Geolocalização: ${activity.latitude.toFixed(6)}, ${activity.longitude.toFixed(6)}`);
        }

        sectionHeader('3. MEDIÇÕES E CONDIÇÃO DOS COMPONENTES');
        doc.text(
          `Condição Remanescente da Lâmina: ${activity?.remainingConditionPercent !== null && activity?.remainingConditionPercent !== undefined ? `${activity.remainingConditionPercent}%` : 'Não aferida'}`
        );
        doc.text(`Condição Operacional do Equipamento: ${eqRow?.operationalCondition ?? '-'}`);
        doc.text(`Condição da Correia Observada: ${activity?.beltConditionObserved ?? tagRow?.beltCondition ?? '-'}`);
        if (activity?.beltDamageNotes) {
          doc.text(`Danos na Correia: ${activity.beltDamageNotes}`);
        }
        const measurements = (activity?.measurementsJson ?? {}) as Record<string, unknown>;
        if (Object.keys(measurements).length > 0) {
          doc.moveDown(0.3);
          for (const [k, v] of Object.entries(measurements)) {
            doc.text(`• ${k}: ${String(v)}`);
          }
        }
        const formResponses = (activity?.formResponsesJson ?? {}) as Record<string, unknown>;
        if (Object.keys(formResponses).length > 0) {
          doc.moveDown(0.3);
          doc.font('Helvetica-Bold').text('Respostas do Checklist:');
          doc.font('Helvetica');
          for (const [k, v] of Object.entries(formResponses)) {
            const formatted = Array.isArray(v)
              ? v.join(', ')
              : typeof v === 'boolean'
                ? v
                  ? 'Sim'
                  : 'Não'
                : String(v ?? '-');
            doc.text(`• ${k}: ${formatted}`);
          }
        }

        sectionHeader('4. OBSERVAÇÕES E RECOMENDAÇÕES TÉCNICAS');
        doc.text(`Observações Técnicas: ${activity?.technicalNotes ?? 'Sem observações adicionais.'}`);
        doc.moveDown(0.3);
        doc.text(`Recomendações: ${activity?.recommendations ?? 'Manter plano preventivo de inspeções.'}`);

        if (mediaRows.length > 0) {
          sectionHeader('5. EVIDÊNCIAS FOTOGRÁFICAS');
          const uploadDir = process.env.UPLOAD_DIR
            ? path.resolve(process.cwd(), process.env.UPLOAD_DIR)
            : process.env.VERCEL
              ? '/tmp/proflux-uploads'
              : path.resolve(process.cwd(), 'uploads');
          for (const m of mediaRows) {
            doc.text(`• ${m.fileName}${m.caption ? ` — ${m.caption}` : ''}`);
            if (m.category === 'PHOTO') {
              try {
                if (m.dataBase64) {
                  const clean = m.dataBase64.replace(/^data:[^;]+;base64,/, '');
                  doc.image(Buffer.from(clean, 'base64'), { fit: [240, 160] });
                  doc.moveDown(0.5);
                } else {
                  const localFile = path.join(uploadDir, path.basename(m.storagePath));
                  if (fs.existsSync(localFile)) {
                    doc.image(localFile, { fit: [240, 160] });
                    doc.moveDown(0.5);
                  }
                }
              } catch {
                // Skip invalid image buffers safely
              }
            }
          }
        }

        sectionHeader('6. ASSINATURA E APROVAÇÃO');
        if (activity?.signatureDataUrl?.startsWith('data:image/')) {
          doc.text('Assinatura Digital do Executante:');
          doc.moveDown(0.3);
          try {
            const sigBuf = Buffer.from(
              activity.signatureDataUrl.replace(/^data:[^;]+;base64,/, ''),
              'base64'
            );
            doc.image(sigBuf, { fit: [200, 70] });
            doc.moveDown(0.5);
          } catch {
            doc.text('Assinatura registrada digitalmente em campo.');
          }
        } else {
          doc.text(
            `Assinatura do Executante: ${activity?.signatureDataUrl ? activity.signatureDataUrl.replace(/^signed:/, '') : 'Não coletada'}`
          );
        }
        doc.text(`Status de Aprovação: ${report.approvalStatus}`);
        if (report.validationNotes) {
          doc.text(`Parecer da Validação: ${report.validationNotes}`);
        }

        doc.end();
      });

      reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `inline; filename="${report.reportCode}.pdf"`)
        .send(pdfBuffer);
    }
  );
}

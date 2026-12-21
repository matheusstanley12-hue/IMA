import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { DEFAULT_CONDITION_THRESHOLDS } from '@proflux/shared';
import type { DatabaseContext } from './index.js';
import { getDatabaseContext } from './index.js';
import { runMigrations } from './migrations.js';
import { alertParameters, formTemplates, formTemplateVersions, users } from './schema.js';
import { hashPassword } from '../utils/password.js';

/**
 * Bootstraps ONLY system configuration:
 * - Default Administrator account (if none exists)
 * - Default alert parameters (Verde >= 60%, Amarelo >= 40%, Vermelho < 40%, 60d/90d)
 * - Standardized versioned form templates for field activities
 * Does NOT insert fake production clients/equipment/sales.
 */
export async function bootstrapSystemDefaults(ctx: DatabaseContext): Promise<void> {
  const { db } = ctx;

  // 1. Default Admin user
  const adminEmail = process.env.DEFAULT_ADMIN_EMAIL ?? 'admin@proflux.com.br';
  const adminPassword = process.env.DEFAULT_ADMIN_PASSWORD ?? 'Proflux@2026';

  const existingAdmin = await db.select().from(users).where(eq(users.email, adminEmail));
  let adminId: string;

  if (existingAdmin.length === 0) {
    const [created] = await db
      .insert(users)
      .values({
        name: 'Administrador Proflux',
        email: adminEmail,
        passwordHash: hashPassword(adminPassword),
        role: 'ADMIN',
        active: true,
      })
      .returning();
    adminId = created.id;
  } else {
    adminId = existingAdmin[0].id;
  }

  // 2. Default Alert Parameters
  const existingParams = await db
    .select()
    .from(alertParameters)
    .where(eq(alertParameters.key, 'DEFAULT'));

  if (existingParams.length === 0) {
    await db.insert(alertParameters).values({
      key: 'DEFAULT',
      greenMinPercent: DEFAULT_CONDITION_THRESHOLDS.greenMinPercent,
      yellowMinPercent: DEFAULT_CONDITION_THRESHOLDS.yellowMinPercent,
      noReportAlertDays: DEFAULT_CONDITION_THRESHOLDS.noReportAlertDays,
      escalationAlertDays: DEFAULT_CONDITION_THRESHOLDS.escalationAlertDays,
      emailEnabled: false,
      whatsappEnabled: false,
      updatedByUserId: adminId,
    });
  }

  // 3. Standardized Versioned Form Templates
  const standardTemplates = [
    {
      code: 'FRM-INSP-RASP',
      name: 'Inspeção Padrão de Raspador de Correia',
      activityType: 'INSPECAO',
      description: 'Checklist padronizado Proflux para inspeção de raspadores primários, secundários e de retorno.',
      fields: [
        { key: 'condicao_remanescente', label: 'Condição Remanescente da Lâmina (%)', type: 'PERCENTAGE', required: true, min: 0, max: 100, unit: '%' },
        { key: 'espessura_medida_mm', label: 'Espessura / Altura Útil Medida (mm)', type: 'NUMBER', required: false, min: 0, unit: 'mm' },
        { key: 'alinhamento_raspador', label: 'Alinhamento e Pressão de Contato', type: 'SINGLE_SELECT', required: true, options: ['Adequado', 'Desalinhado', 'Pressão Excessiva', 'Sem Contato'] },
        { key: 'acumulo_material', label: 'Acúmulo de Material (Carryback)', type: 'SINGLE_SELECT', required: true, options: ['Nenhum', 'Leve', 'Moderado', 'Severo'] },
        { key: 'condicao_correia', label: 'Condição da Correia Transportadora', type: 'SINGLE_SELECT', required: true, options: ['Íntegra', 'Desgaste Superficial', 'Cortes/Danos', 'Emenda Danificada'] },
        { key: 'danos_preexistentes', label: 'Descrição de Danos Preexistentes na Correia', type: 'TEXTAREA', required: false, conditionalOn: { fieldKey: 'condicao_correia', operator: 'neq', value: 'Íntegra' } },
        { key: 'necessita_troca_proxima', label: 'Necessita Substituição de Lâmina na Próxima Parada?', type: 'BOOLEAN', required: true },
        { key: 'fotos_evidencia', label: 'Evidências Fotográficas', type: 'PHOTO', required: true },
        { key: 'assinatura_executante', label: 'Assinatura do Executante', type: 'SIGNATURE', required: true },
      ],
    },
    {
      code: 'FRM-INST-RASP',
      name: 'Instalação de Raspador',
      activityType: 'INSTALACAO_RASPADOR',
      description: 'Registro técnico de instalação e comissionamento de raspador em transportador.',
      fields: [
        { key: 'posicao_instalacao', label: 'Posição Instalada', type: 'SINGLE_SELECT', required: true, options: ['Primário', 'Secundário', 'Terciário', 'Retorno V', 'Retorno Diagonal'] },
        { key: 'torque_fixacao_nm', label: 'Torque de Fixação Aplicado (Nm)', type: 'NUMBER', required: false, min: 0, unit: 'Nm' },
        { key: 'ajuste_tensionador', label: 'Tensionador Calibrado', type: 'BOOLEAN', required: true },
        { key: 'teste_vazio_ok', label: 'Teste em Vazio Aprovado', type: 'BOOLEAN', required: true },
        { key: 'fotos_instalacao', label: 'Fotos Pós-Instalação', type: 'PHOTO', required: true },
        { key: 'assinatura_executante', label: 'Assinatura do Executante', type: 'SIGNATURE', required: true },
      ],
    },
    {
      code: 'FRM-SUBS-LAM',
      name: 'Substituição de Lâminas',
      activityType: 'SUBSTITUICAO_LAMINA',
      description: 'Encerramento de ciclo da lâmina anterior e abertura de novo ciclo de vida útil.',
      fields: [
        { key: 'motivo_substituicao', label: 'Motivo da Substituição', type: 'SINGLE_SELECT', required: true, options: ['Desgaste Normal', 'Desgaste Prematuro', 'Quebra/Impacto', 'Dano por Emenda', 'Preventiva Programada'] },
        { key: 'horas_operacao_ciclo', label: 'Horas Reais de Operação do Ciclo Encerrado', type: 'NUMBER', required: false, min: 0, unit: 'h' },
        { key: 'condicao_lamina_retirada', label: 'Condição Remanescente da Lâmina Retirada (%)', type: 'PERCENTAGE', required: true, min: 0, max: 100, unit: '%' },
        { key: 'modelo_nova_lamina', label: 'Modelo da Nova Lâmina Instalada', type: 'TEXT', required: true },
        { key: 'fotos_antes_depois', label: 'Fotos Antes e Depois', type: 'PHOTO', required: true },
        { key: 'assinatura_executante', label: 'Assinatura do Executante', type: 'SIGNATURE', required: true },
      ],
    },
    {
      code: 'FRM-OCOR-IND',
      name: 'Registro de Ocorrência Técnica',
      activityType: 'REGISTRO_OCORRENCIA',
      description: 'Registro de anomalias, falhas operacionais ou eventos críticos em campo.',
      fields: [
        { key: 'severidade_ocorrencia', label: 'Criticidade da Ocorrência', type: 'SINGLE_SELECT', required: true, options: ['Baixa', 'Média', 'Alta', 'Crítica'] },
        { key: 'causa_aparente', label: 'Causa Aparente', type: 'MULTI_SELECT', required: true, options: ['Emenda Solta', 'Material Fora de Especificação', 'Desalinhamento da Correia', 'Falha de Fixação', 'Impacto Mecânico', 'Outro'] },
        { key: 'acao_imediata', label: 'Ação Imediata Tomada', type: 'TEXTAREA', required: true },
        { key: 'fotos_ocorrencia', label: 'Evidências Fotográficas', type: 'PHOTO', required: true },
        { key: 'assinatura_executante', label: 'Assinatura do Executante', type: 'SIGNATURE', required: true },
      ],
    },
  ];

  for (const tpl of standardTemplates) {
    const existing = await db
      .select()
      .from(formTemplates)
      .where(eq(formTemplates.code, tpl.code));

    if (existing.length === 0) {
      const [createdTpl] = await db
        .insert(formTemplates)
        .values({
          code: tpl.code,
          name: tpl.name,
          activityType: tpl.activityType,
          description: tpl.description,
          activeVersion: 1,
          active: true,
          createdByUserId: adminId,
        })
        .returning();

      await db.insert(formTemplateVersions).values({
        templateId: createdTpl.id,
        version: 1,
        fieldsJson: tpl.fields,
        createdByUserId: adminId,
      });
    }
  }
}

// CLI execution
const isDirectRun = process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js');
if (isDirectRun) {
  const envPath = path.resolve(process.cwd(), '.env');
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }
  (async () => {
    const ctx = await getDatabaseContext();
    await runMigrations(ctx);
    await bootstrapSystemDefaults(ctx);
    console.log('[Proflux DB] System defaults bootstrapped successfully.');
    await ctx.close();
  })().catch((err) => {
    console.error('[Proflux DB] Seed failed:', err);
    process.exit(1);
  });
}

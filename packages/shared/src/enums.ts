export const USER_ROLES = [
  'ADMIN',
  'MANAGER',
  'SUPERVISOR',
  'PCM',
  'INSPECTOR',
  'CLIENT',
] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const SUPPLY_MODES = ['VENDA', 'COMODATO', 'LOCACAO', 'OUTRO'] as const;
export type SupplyMode = (typeof SUPPLY_MODES)[number];

export const OPERATIONAL_CONDITIONS = [
  'NORMAL',
  'ATENCAO',
  'CRITICO',
  'PARADO',
  'DESATIVADO',
] as const;
export type OperationalCondition = (typeof OPERATIONAL_CONDITIONS)[number];

export const EQUIPMENT_MAP_STATUSES = [
  'OPERANDO_OK',
  'COM_RESTRICAO',
  'PARALISADO',
] as const;
export type EquipmentMapStatus = (typeof EQUIPMENT_MAP_STATUSES)[number];

export const SCRAPER_POSITIONS = [
  'PRIMARIO',
  'SECUNDARIO',
  'TERCIARIO',
  'RETORNO_V',
  'RETORNO_DIAGONAL',
  'OUTRO',
] as const;
export type ScraperPosition = (typeof SCRAPER_POSITIONS)[number];

export const ACTIVITY_TYPES = [
  'INSPECAO',
  'INSTALACAO_RASPADOR',
  'INSTALACAO_EQUIPAMENTO',
  'SUBSTITUICAO_LAMINA',
  'TROCA_COMPONENTE',
  'REGISTRO_OCORRENCIA',
  'OUTRA',
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const ACTIVITY_STATUSES = [
  'RASCUNHO',
  'EM_EXECUCAO',
  'CONCLUIDA',
  'PENDENTE_APROVACAO',
  'APROVADA',
  'REJEITADA',
  'CANCELADA',
] as const;
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];

export const WORK_ORDER_STATUSES = [
  'ABERTA',
  'PROGRAMADA',
  'EM_EXECUCAO',
  'AGUARDANDO_PECA',
  'CONCLUIDA',
  'CANCELADA',
] as const;
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export const WORK_ORDER_PRIORITIES = ['BAIXA', 'MEDIA', 'ALTA', 'CRITICA'] as const;
export type WorkOrderPriority = (typeof WORK_ORDER_PRIORITIES)[number];

export const ALERT_SEVERITIES = ['VERDE', 'AMARELO', 'VERMELHO'] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export const ALERT_TYPES = [
  'INSPECAO_VENCIDA',
  'SEM_RELATORIO_60D',
  'ESCALONAMENTO_90D',
  'CONDICAO_CRITICA_LAMINA',
  'NECESSIDADE_SUBSTITUICAO',
  'DIVERGENCIA_INFORMACOES',
  'VIDA_UTIL_ABAIXO_REFERENCIA',
  'ATRASO_ATIVIDADE',
  'OCORRENCIA_CRITICA',
] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export const FORM_FIELD_TYPES = [
  'TEXT',
  'TEXTAREA',
  'NUMBER',
  'PERCENTAGE',
  'SINGLE_SELECT',
  'MULTI_SELECT',
  'SELECT_LIST',
  'BOOLEAN',
  'DATE',
  'PHOTO',
  'ATTACHMENT',
  'SIGNATURE',
] as const;
export type FormFieldType = (typeof FORM_FIELD_TYPES)[number];

export const REPORT_APPROVAL_STATUSES = [
  'RASCUNHO',
  'PENDENTE_VALIDACAO',
  'APROVADO',
  'PUBLICADO',
  'REJEITADO',
] as const;
export type ReportApprovalStatus = (typeof REPORT_APPROVAL_STATUSES)[number];

export const OPPORTUNITY_STATUSES = [
  'IDENTIFICADA',
  'QUALIFICADA',
  'PROPOSTA_ENVIADA',
  'GANHA',
  'PERDIDA',
  'DESCARTADA',
] as const;
export type OpportunityStatus = (typeof OPPORTUNITY_STATUSES)[number];

export const BRAZILIAN_STATES = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA',
  'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN',
  'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;
export type BrazilianState = (typeof BRAZILIAN_STATES)[number];

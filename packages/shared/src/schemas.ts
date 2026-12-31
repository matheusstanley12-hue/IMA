import { z } from 'zod';
import {
  ACTIVITY_STATUSES,
  ACTIVITY_TYPES,
  BRAZILIAN_STATES,
  EQUIPMENT_MAP_STATUSES,
  FORM_FIELD_TYPES,
  OPERATIONAL_CONDITIONS,
  OPPORTUNITY_STATUSES,
  SCRAPER_POSITIONS,
  SUPPLY_MODES,
  USER_ROLES,
  WORK_ORDER_PRIORITIES,
  WORK_ORDER_STATUSES,
} from './enums.js';

export const loginSchema = z.object({
  email: z.string().email('E-mail inválido'),
  password: z.string().min(6, 'Senha deve ter no mínimo 6 caracteres'),
});

export const createUserSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8, 'Senha deve ter no mínimo 8 caracteres'),
  role: z.enum(USER_ROLES),
  clientId: z.string().uuid().nullable().optional(),
  phone: z.string().max(30).nullable().optional(),
  active: z.boolean().default(true),
  scopes: z
    .array(
      z.object({
        clientId: z.string().uuid(),
        unitId: z.string().uuid().nullable().optional(),
        areaId: z.string().uuid().nullable().optional(),
        equipmentId: z.string().uuid().nullable().optional(),
      })
    )
    .optional(),
});

export const createClientSchema = z.object({
  legalName: z.string().min(2).max(180),
  tradeName: z.string().min(2).max(180),
  cnpj: z.string().min(14).max(18),
  segment: z.string().max(100).nullable().optional(),
  contactName: z.string().max(120).nullable().optional(),
  contactEmail: z.string().email().nullable().optional(),
  contactPhone: z.string().max(30).nullable().optional(),
  active: z.boolean().default(true),
});

export const createUnitSchema = z.object({
  clientId: z.string().uuid(),
  name: z.string().min(2).max(150),
  code: z.string().min(1).max(40),
  city: z.string().min(2).max(100),
  state: z.enum(BRAZILIAN_STATES),
  address: z.string().max(255).nullable().optional(),
  active: z.boolean().default(true),
});

export const createAreaSchema = z.object({
  unitId: z.string().uuid(),
  name: z.string().min(2).max(150),
  code: z.string().min(1).max(40),
  description: z.string().max(500).nullable().optional(),
});

export const createSubareaSchema = z.object({
  areaId: z.string().uuid(),
  parentSubareaId: z.string().uuid().nullable().optional(),
  name: z.string().min(2).max(150),
  code: z.string().min(1).max(40),
  level: z.number().int().min(1).max(10).default(1),
});

export const createTagSchema = z.object({
  unitId: z.string().uuid(),
  areaId: z.string().uuid(),
  subareaId: z.string().uuid().nullable().optional(),
  code: z.string().min(1).max(60),
  name: z.string().min(2).max(160),
  conveyorName: z.string().min(2).max(160),
  conveyorLengthMeters: z.number().positive().nullable().optional(),
  beltWidthMm: z.number().positive().nullable().optional(),
  beltSpeedMs: z.number().positive().nullable().optional(),
  transportedMaterial: z.string().max(120).nullable().optional(),
  dailyOperatingHours: z.number().min(0).max(24).nullable().optional(),
  beltCondition: z.enum(OPERATIONAL_CONDITIONS).default('NORMAL'),
  beltPreexistingDamage: z.string().max(500).nullable().optional(),
  technicalSpecsJson: z.record(z.unknown()).optional(),
});

export const createEquipmentSchema = z.object({
  tagId: z.string().uuid(),
  manufacturer: z.string().min(2).max(120),
  model: z.string().min(1).max(120),
  serialNumber: z.string().max(100).nullable().optional(),
  equipmentType: z.string().min(2).max(100),
  scraperType: z.string().max(100).nullable().optional(),
  scraperPosition: z.enum(SCRAPER_POSITIONS).nullable().optional(),
  beltWidthMm: z.number().positive().nullable().optional(),
  beltSpeedMs: z.number().positive().nullable().optional(),
  transportedMaterial: z.string().max(120).nullable().optional(),
  bladeType: z.string().max(100).nullable().optional(),
  bladeModel: z.string().max(100).nullable().optional(),
  bladeMaterial: z.string().max(100).nullable().optional(),
  bladeQuantity: z.number().int().min(1).default(1),
  installedAt: z.string().datetime().nullable().optional(),
  supplyMode: z.enum(SUPPLY_MODES).default('VENDA'),
  operationalCondition: z.enum(OPERATIONAL_CONDITIONS).default('NORMAL'),
  expectedBladeLifeHours: z.number().positive().nullable().optional(),
  inspectionIntervalDays: z.number().int().min(1).max(365).default(30),
  notes: z.string().max(1000).nullable().optional(),
});

export const createComponentSchema = z.object({
  equipmentId: z.string().uuid(),
  componentType: z.string().min(2).max(100),
  manufacturer: z.string().max(120).nullable().optional(),
  model: z.string().min(1).max(120),
  material: z.string().max(100).nullable().optional(),
  serialNumber: z.string().max(100).nullable().optional(),
  quantity: z.number().int().min(1).default(1),
  installedAt: z.string().datetime(),
  expectedLifeHours: z.number().positive().nullable().optional(),
  initialThicknessMm: z.number().positive().nullable().optional(),
  remainingConditionPercent: z.number().min(0).max(100).default(100),
});

export const formFieldSchema = z.object({
  key: z.string().min(1).max(80),
  label: z.string().min(1).max(160),
  type: z.enum(FORM_FIELD_TYPES),
  required: z.boolean().default(false),
  options: z.array(z.string()).optional(),
  unit: z.string().max(20).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  conditionalOn: z
    .object({
      fieldKey: z.string(),
      operator: z.enum(['eq', 'neq', 'gt', 'lt', 'in']),
      value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
    })
    .optional(),
});

export const createFormTemplateSchema = z.object({
  code: z.string().min(2).max(60),
  name: z.string().min(3).max(160),
  activityType: z.enum(ACTIVITY_TYPES),
  description: z.string().max(500).nullable().optional(),
  fields: z.array(formFieldSchema).min(1),
});

export const createActivitySchema = z.object({
  clientUuid: z.string().uuid().optional(),
  workOrderId: z.string().uuid().nullable().optional(),
  clientId: z.string().uuid(),
  unitId: z.string().uuid(),
  areaId: z.string().uuid(),
  tagId: z.string().uuid(),
  equipmentId: z.string().uuid(),
  activityType: z.enum(ACTIVITY_TYPES),
  formTemplateId: z.string().uuid().nullable().optional(),
  formVersion: z.number().int().positive().nullable().optional(),
  startedAt: z.string().datetime(),
  finishedAt: z.string().datetime().nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  technicalNotes: z.string().max(4000).nullable().optional(),
  recommendations: z.string().max(4000).nullable().optional(),
  measurements: z.record(z.unknown()).default({}),
  formResponses: z.record(z.unknown()).default({}),
  remainingConditionPercent: z.number().min(0).max(100).nullable().optional(),
  operatingHoursAtEvent: z.number().min(0).nullable().optional(),
  beltConditionObserved: z.enum(OPERATIONAL_CONDITIONS).nullable().optional(),
  beltDamageNotes: z.string().max(1000).nullable().optional(),
  equipmentStatusObserved: z.enum(EQUIPMENT_MAP_STATUSES).nullable().optional(),
  statusReason: z.string().max(1000).nullable().optional(),
  consultantName: z.string().max(120).nullable().optional(),
  executorsTeam: z.array(z.string().max(120)).optional(),
  clientWorkOrderRef: z.string().max(80).nullable().optional(),
  workOrderType: z.string().max(60).nullable().optional(),
  wearMaterialDescription: z.string().max(160).nullable().optional(),
  partQuantity: z.number().int().min(1).nullable().optional(),
  wearPercent: z.number().min(0).max(100).nullable().optional(),
  nextSwapDays: z.number().int().min(1).max(730).nullable().optional(),
  areaResponsibleName: z.string().max(120).nullable().optional(),
  clientSignatureDataUrl: z.string().nullable().optional(),
  signatureDataUrl: z.string().nullable().optional(),
  status: z.enum(ACTIVITY_STATUSES).default('CONCLUIDA'),
  bladeReplacement: z
    .object({
      previousComponentId: z.string().uuid().nullable().optional(),
      failureMode: z.string().max(160).nullable().optional(),
      operatingHoursAchieved: z.number().min(0).nullable().optional(),
      newModel: z.string().min(1).max(120),
      newMaterial: z.string().max(100).nullable().optional(),
      newManufacturer: z.string().max(120).nullable().optional(),
      newQuantity: z.number().int().min(1).default(1),
      expectedLifeHours: z.number().positive().nullable().optional(),
    })
    .optional(),
  media: z
    .array(
      z.object({
        fileName: z.string(),
        mimeType: z.string(),
        category: z.enum(['PHOTO', 'VIDEO', 'ATTACHMENT']),
        photoStage: z.enum(['BEFORE', 'AFTER', 'SAFETY_DOC', 'GENERAL']).optional(),
        caption: z.string().max(255).nullable().optional(),
        dataBase64: z.string().optional(),
        url: z.string().optional(),
      })
    )
    .optional(),
});

export const createWorkOrderSchema = z.object({
  clientWorkOrderRef: z.string().max(80).nullable().optional(),
  clientId: z.string().uuid(),
  unitId: z.string().uuid(),
  areaId: z.string().uuid(),
  tagId: z.string().uuid(),
  equipmentId: z.string().uuid().nullable().optional(),
  assignedToUserId: z.string().uuid().nullable().optional(),
  teamMembers: z.array(z.string()).default([]),
  priority: z.enum(WORK_ORDER_PRIORITIES).default('MEDIA'),
  activityType: z.enum(ACTIVITY_TYPES).default('INSPECAO'),
  description: z.string().min(5).max(2000),
  scheduledDate: z.string().datetime().nullable().optional(),
  estimatedMinutes: z.number().int().positive().nullable().optional(),
  status: z.enum(WORK_ORDER_STATUSES).default('ABERTA'),
  openedFromField: z.boolean().default(false),
});

export const createCommercialSaleSchema = z.object({
  clientId: z.string().uuid(),
  unitId: z.string().uuid().nullable().optional(),
  saleDate: z.string().datetime(),
  invoiceNumber: z.string().max(80).nullable().optional(),
  itemType: z.enum(['EQUIPAMENTO', 'LAMINA', 'COMPONENTE', 'SERVICO']),
  productModel: z.string().min(1).max(120),
  bladeMaterial: z.string().max(100).nullable().optional(),
  supplyMode: z.enum(SUPPLY_MODES).default('VENDA'),
  quantity: z.number().int().positive(),
  unitPriceBrl: z.number().nonnegative(),
  notes: z.string().max(1000).nullable().optional(),
});

export const updateOpportunitySchema = z.object({
  status: z.enum(OPPORTUNITY_STATUSES),
  estimatedValueBrl: z.number().nonnegative().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// 1. CLIENTS & HIERARCHY
export const clients = pgTable(
  'clients',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    legalName: text('legal_name').notNull(),
    tradeName: text('trade_name').notNull(),
    cnpj: text('cnpj').notNull(),
    segment: text('segment'),
    contactName: text('contact_name'),
    contactEmail: text('contact_email'),
    contactPhone: text('contact_phone'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('clients_cnpj_uidx').on(t.cnpj)]
);

export const operationalUnits = pgTable(
  'operational_units',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    code: text('code').notNull(),
    city: text('city').notNull(),
    state: text('state').notNull(),
    address: text('address'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('units_client_code_uidx').on(t.clientId, t.code),
    index('units_client_idx').on(t.clientId),
    index('units_state_idx').on(t.state),
  ]
);

export const areas = pgTable(
  'areas',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => operationalUnits.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    code: text('code').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('areas_unit_code_uidx').on(t.unitId, t.code),
    index('areas_unit_idx').on(t.unitId),
  ]
);

export const subareas = pgTable(
  'subareas',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    areaId: uuid('area_id')
      .notNull()
      .references(() => areas.id, { onDelete: 'cascade' }),
    parentSubareaId: uuid('parent_subarea_id'),
    name: text('name').notNull(),
    code: text('code').notNull(),
    level: integer('level').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('subareas_area_code_uidx').on(t.areaId, t.code),
    index('subareas_area_idx').on(t.areaId),
  ]
);

export const tags = pgTable(
  'tags',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => operationalUnits.id, { onDelete: 'cascade' }),
    areaId: uuid('area_id')
      .notNull()
      .references(() => areas.id, { onDelete: 'cascade' }),
    subareaId: uuid('subarea_id').references(() => subareas.id, { onDelete: 'set null' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    conveyorName: text('conveyor_name').notNull(),
    conveyorLengthMeters: doublePrecision('conveyor_length_meters'),
    beltWidthMm: doublePrecision('belt_width_mm'),
    beltSpeedMs: doublePrecision('belt_speed_ms'),
    transportedMaterial: text('transported_material'),
    dailyOperatingHours: doublePrecision('daily_operating_hours'),
    beltCondition: text('belt_condition').notNull().default('NORMAL'),
    beltPreexistingDamage: text('belt_preexisting_damage'),
    technicalSpecsJson: jsonb('technical_specs_json').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('tags_unit_code_uidx').on(t.unitId, t.code),
    index('tags_client_idx').on(t.clientId),
    index('tags_area_idx').on(t.areaId),
  ]
);

// 2. EQUIPMENTS & COMPONENTS (LIFECYCLE TRACKED)
export const equipments = pgTable(
  'equipments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => operationalUnits.id, { onDelete: 'cascade' }),
    areaId: uuid('area_id')
      .notNull()
      .references(() => areas.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
    manufacturer: text('manufacturer').notNull(),
    model: text('model').notNull(),
    serialNumber: text('serial_number'),
    equipmentType: text('equipment_type').notNull(),
    scraperType: text('scraper_type'),
    scraperPosition: text('scraper_position'),
    beltWidthMm: doublePrecision('belt_width_mm'),
    beltSpeedMs: doublePrecision('belt_speed_ms'),
    transportedMaterial: text('transported_material'),
    bladeType: text('blade_type'),
    bladeModel: text('blade_model'),
    bladeMaterial: text('blade_material'),
    bladeQuantity: integer('blade_quantity').notNull().default(1),
    installedAt: timestamp('installed_at', { withTimezone: true }),
    supplyMode: text('supply_mode').notNull().default('VENDA'),
    operationalCondition: text('operational_condition').notNull().default('NORMAL'),
    currentRemainingPercent: doublePrecision('current_remaining_percent').default(100),
    expectedBladeLifeHours: doublePrecision('expected_blade_life_hours'),
    inspectionIntervalDays: integer('inspection_interval_days').notNull().default(30),
    lastInspectionAt: timestamp('last_inspection_at', { withTimezone: true }),
    notes: text('notes'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('equipments_client_idx').on(t.clientId),
    index('equipments_unit_idx').on(t.unitId),
    index('equipments_tag_idx').on(t.tagId),
  ]
);

export const components = pgTable(
  'components',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    equipmentId: uuid('equipment_id')
      .notNull()
      .references(() => equipments.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    componentType: text('component_type').notNull(),
    manufacturer: text('manufacturer'),
    model: text('model').notNull(),
    material: text('material'),
    serialNumber: text('serial_number'),
    quantity: integer('quantity').notNull().default(1),
    cycleNumber: integer('cycle_number').notNull().default(1),
    installedAt: timestamp('installed_at', { withTimezone: true }).notNull(),
    removedAt: timestamp('removed_at', { withTimezone: true }),
    recordedOperatingHours: doublePrecision('recorded_operating_hours'),
    calendarDays: doublePrecision('calendar_days'),
    expectedLifeHours: doublePrecision('expected_life_hours'),
    initialThicknessMm: doublePrecision('initial_thickness_mm'),
    currentThicknessMm: doublePrecision('current_thickness_mm'),
    remainingConditionPercent: doublePrecision('remaining_condition_percent').notNull().default(100),
    failureMode: text('failure_mode'),
    status: text('status').notNull().default('ATIVO'),
    replacedByActivityId: uuid('replaced_by_activity_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('components_equipment_idx').on(t.equipmentId),
    index('components_client_idx').on(t.clientId),
    index('components_status_idx').on(t.status),
  ]
);

// 3. USERS, RBAC SCOPES, REFRESH TOKENS & AUDIT
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').notNull(),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    phone: text('phone'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('users_email_uidx').on(t.email)]
);

export const userScopes = pgTable(
  'user_scopes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id').references(() => operationalUnits.id, { onDelete: 'cascade' }),
    areaId: uuid('area_id').references(() => areas.id, { onDelete: 'cascade' }),
    equipmentId: uuid('equipment_id').references(() => equipments.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('user_scopes_user_idx').on(t.userId)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    userRole: text('user_role'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    clientId: uuid('client_id'),
    beforeJson: jsonb('before_json'),
    afterJson: jsonb('after_json'),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('audit_entity_idx').on(t.entityType, t.entityId),
    index('audit_created_idx').on(t.createdAt),
  ]
);

// 4. VERSIONED FORMS & CHECKLISTS
export const formTemplates = pgTable(
  'form_templates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    activityType: text('activity_type').notNull(),
    description: text('description'),
    activeVersion: integer('active_version').notNull().default(1),
    active: boolean('active').notNull().default(true),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('form_templates_code_uidx').on(t.code)]
);

export const formTemplateVersions = pgTable(
  'form_template_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    templateId: uuid('template_id')
      .notNull()
      .references(() => formTemplates.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    fieldsJson: jsonb('fields_json').notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }).defaultNow().notNull(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [uniqueIndex('form_template_ver_uidx').on(t.templateId, t.version)]
);

// 5. WORK ORDERS
export const workOrders = pgTable(
  'work_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderNumber: text('order_number').notNull(),
    clientWorkOrderRef: text('client_work_order_ref'),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => operationalUnits.id, { onDelete: 'cascade' }),
    areaId: uuid('area_id')
      .notNull()
      .references(() => areas.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
    equipmentId: uuid('equipment_id').references(() => equipments.id, { onDelete: 'set null' }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    assignedToUserId: uuid('assigned_to_user_id').references(() => users.id, { onDelete: 'set null' }),
    teamMembersJson: jsonb('team_members_json').notNull().default([]),
    priority: text('priority').notNull().default('MEDIA'),
    activityType: text('activity_type').notNull().default('INSPECAO'),
    description: text('description').notNull(),
    scheduledDate: timestamp('scheduled_date', { withTimezone: true }),
    estimatedMinutes: integer('estimated_minutes'),
    actualMinutes: integer('actual_minutes'),
    status: text('status').notNull().default('ABERTA'),
    openedFromField: boolean('opened_from_field').notNull().default(false),
    conclusionReport: text('conclusion_report'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('work_orders_number_uidx').on(t.orderNumber),
    index('work_orders_client_idx').on(t.clientId),
    index('work_orders_status_idx').on(t.status),
  ]
);

export const workOrderHistory = pgTable(
  'work_order_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => workOrders.id, { onDelete: 'cascade' }),
    changedByUserId: uuid('changed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('wo_history_wo_idx').on(t.workOrderId)]
);

// 6. FIELD ACTIVITIES, MEDIA & TECHNICAL REPORTS
export const fieldActivities = pgTable(
  'field_activities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientUuid: uuid('client_uuid'),
    workOrderId: uuid('work_order_id').references(() => workOrders.id, { onDelete: 'set null' }),
    executorUserId: uuid('executor_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => operationalUnits.id, { onDelete: 'cascade' }),
    areaId: uuid('area_id')
      .notNull()
      .references(() => areas.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
    equipmentId: uuid('equipment_id')
      .notNull()
      .references(() => equipments.id, { onDelete: 'cascade' }),
    activityType: text('activity_type').notNull(),
    formTemplateId: uuid('form_template_id').references(() => formTemplates.id, { onDelete: 'set null' }),
    formVersion: integer('form_version'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    durationMinutes: integer('duration_minutes'),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    technicalNotes: text('technical_notes'),
    recommendations: text('recommendations'),
    measurementsJson: jsonb('measurements_json').notNull().default({}),
    formResponsesJson: jsonb('form_responses_json').notNull().default({}),
    remainingConditionPercent: doublePrecision('remaining_condition_percent'),
    operatingHoursAtEvent: doublePrecision('operating_hours_at_event'),
    beltConditionObserved: text('belt_condition_observed'),
    beltDamageNotes: text('belt_damage_notes'),
    equipmentStatusObserved: text('equipment_status_observed'),
    statusReason: text('status_reason'),
    signatureDataUrl: text('signature_data_url'),
    status: text('status').notNull().default('CONCLUIDA'),
    syncedAt: timestamp('synced_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('activities_client_uuid_uidx').on(t.clientUuid),
    index('activities_client_idx').on(t.clientId),
    index('activities_equipment_idx').on(t.equipmentId),
    index('activities_executor_idx').on(t.executorUserId),
  ]
);

export const activityMedia = pgTable(
  'activity_media',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    activityId: uuid('activity_id')
      .notNull()
      .references(() => fieldActivities.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    category: text('category').notNull(),
    photoStage: text('photo_stage').notNull().default('GENERAL'),
    caption: text('caption'),
    storagePath: text('storage_path').notNull(),
    dataBase64: text('data_base64'),
    sizeBytes: integer('size_bytes').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('activity_media_activity_idx').on(t.activityId)]
);

export const technicalReports = pgTable(
  'technical_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reportCode: text('report_code').notNull(),
    activityId: uuid('activity_id')
      .notNull()
      .references(() => fieldActivities.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => operationalUnits.id, { onDelete: 'cascade' }),
    areaId: uuid('area_id')
      .notNull()
      .references(() => areas.id, { onDelete: 'cascade' }),
    equipmentId: uuid('equipment_id')
      .notNull()
      .references(() => equipments.id, { onDelete: 'cascade' }),
    year: integer('year').notNull(),
    month: integer('month').notNull(),
    approvalStatus: text('approval_status').notNull().default('PENDENTE_VALIDACAO'),
    validatedByUserId: uuid('validated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    validatedAt: timestamp('validated_at', { withTimezone: true }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    validationNotes: text('validation_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('reports_code_uidx').on(t.reportCode),
    uniqueIndex('reports_activity_uidx').on(t.activityId),
    index('reports_client_ym_idx').on(t.clientId, t.year, t.month),
  ]
);

// 7. ALERTS & CONFIGURABLE PARAMETERS
export const alertParameters = pgTable(
  'alert_parameters',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    key: text('key').notNull().default('DEFAULT'),
    greenMinPercent: doublePrecision('green_min_percent').notNull().default(60),
    yellowMinPercent: doublePrecision('yellow_min_percent').notNull().default(40),
    noReportAlertDays: integer('no_report_alert_days').notNull().default(60),
    escalationAlertDays: integer('escalation_alert_days').notNull().default(90),
    emailEnabled: boolean('email_enabled').notNull().default(false),
    whatsappEnabled: boolean('whatsapp_enabled').notNull().default(false),
    emailConfigJson: jsonb('email_config_json').notNull().default({}),
    whatsappConfigJson: jsonb('whatsapp_config_json').notNull().default({}),
    costConfigJson: jsonb('cost_config_json').notNull().default({}),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('alert_parameters_key_uidx').on(t.key)]
);

export const alerts = pgTable(
  'alerts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id').references(() => operationalUnits.id, { onDelete: 'cascade' }),
    equipmentId: uuid('equipment_id').references(() => equipments.id, { onDelete: 'cascade' }),
    activityId: uuid('activity_id').references(() => fieldActivities.id, { onDelete: 'set null' }),
    alertType: text('alert_type').notNull(),
    severity: text('severity').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    status: text('status').notNull().default('ABERTO'),
    resolvedByUserId: uuid('resolved_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('alerts_client_idx').on(t.clientId),
    index('alerts_status_idx').on(t.status),
  ]
);

// 8. COMMERCIAL INTELLIGENCE & INSTALLED BASE SEPARATION
export const commercialSales = pgTable(
  'commercial_sales',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id').references(() => operationalUnits.id, { onDelete: 'set null' }),
    saleDate: timestamp('sale_date', { withTimezone: true }).notNull(),
    invoiceNumber: text('invoice_number'),
    itemType: text('item_type').notNull(),
    productModel: text('product_model').notNull(),
    bladeMaterial: text('blade_material'),
    supplyMode: text('supply_mode').notNull().default('VENDA'),
    quantity: integer('quantity').notNull(),
    unitPriceBrl: doublePrecision('unit_price_brl').notNull(),
    totalPriceBrl: doublePrecision('total_price_brl').notNull(),
    notes: text('notes'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('sales_client_idx').on(t.clientId),
    index('sales_date_idx').on(t.saleDate),
  ]
);

export const supplyShipments = pgTable(
  'supply_shipments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id').references(() => operationalUnits.id, { onDelete: 'set null' }),
    shipmentDate: timestamp('shipment_date', { withTimezone: true }).notNull(),
    documentNumber: text('document_number'),
    itemType: text('item_type').notNull(),
    productModel: text('product_model').notNull(),
    supplyMode: text('supply_mode').notNull().default('VENDA'),
    quantity: integer('quantity').notNull(),
    notes: text('notes'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('shipments_client_idx').on(t.clientId)]
);

export const commercialOpportunities = pgTable(
  'commercial_opportunities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => operationalUnits.id, { onDelete: 'cascade' }),
    equipmentId: uuid('equipment_id')
      .notNull()
      .references(() => equipments.id, { onDelete: 'cascade' }),
    sourceActivityId: uuid('source_activity_id').references(() => fieldActivities.id, { onDelete: 'set null' }),
    sourceAlertId: uuid('source_alert_id').references(() => alerts.id, { onDelete: 'set null' }),
    triggerReason: text('trigger_reason').notNull(),
    recommendedProduct: text('recommended_product').notNull(),
    recommendedQuantity: integer('recommended_quantity').notNull().default(1),
    remainingConditionPercent: doublePrecision('remaining_condition_percent'),
    estimatedValueBrl: doublePrecision('estimated_value_brl'),
    status: text('status').notNull().default('IDENTIFICADA'),
    notes: text('notes'),
    ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('opps_client_idx').on(t.clientId),
    index('opps_status_idx').on(t.status),
  ]
);

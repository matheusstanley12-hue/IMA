import type { DatabaseContext } from './index.js';

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name TEXT NOT NULL,
  trade_name TEXT NOT NULL,
  cnpj TEXT NOT NULL UNIQUE,
  segment TEXT,
  contact_name TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS operational_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  address TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (client_id, code)
);
CREATE INDEX IF NOT EXISTS units_client_idx ON operational_units(client_id);
CREATE INDEX IF NOT EXISTS units_state_idx ON operational_units(state);

CREATE TABLE IF NOT EXISTS areas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id UUID NOT NULL REFERENCES operational_units(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (unit_id, code)
);
CREATE INDEX IF NOT EXISTS areas_unit_idx ON areas(unit_id);

CREATE TABLE IF NOT EXISTS subareas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  area_id UUID NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  parent_subarea_id UUID REFERENCES subareas(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (area_id, code)
);
CREATE INDEX IF NOT EXISTS subareas_area_idx ON subareas(area_id);

CREATE TABLE IF NOT EXISTS tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES operational_units(id) ON DELETE CASCADE,
  area_id UUID NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  subarea_id UUID REFERENCES subareas(id) ON DELETE SET NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  conveyor_name TEXT NOT NULL,
  conveyor_length_meters DOUBLE PRECISION,
  belt_width_mm DOUBLE PRECISION,
  belt_speed_ms DOUBLE PRECISION,
  transported_material TEXT,
  daily_operating_hours DOUBLE PRECISION,
  belt_condition TEXT NOT NULL DEFAULT 'NORMAL',
  belt_preexisting_damage TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (unit_id, code)
);
CREATE INDEX IF NOT EXISTS tags_client_idx ON tags(client_id);
CREATE INDEX IF NOT EXISTS tags_area_idx ON tags(area_id);

CREATE TABLE IF NOT EXISTS equipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES operational_units(id) ON DELETE CASCADE,
  area_id UUID NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  manufacturer TEXT NOT NULL,
  model TEXT NOT NULL,
  serial_number TEXT,
  equipment_type TEXT NOT NULL,
  scraper_type TEXT,
  scraper_position TEXT,
  belt_width_mm DOUBLE PRECISION,
  belt_speed_ms DOUBLE PRECISION,
  transported_material TEXT,
  blade_type TEXT,
  blade_model TEXT,
  blade_material TEXT,
  blade_quantity INTEGER NOT NULL DEFAULT 1,
  installed_at TIMESTAMPTZ,
  supply_mode TEXT NOT NULL DEFAULT 'VENDA',
  operational_condition TEXT NOT NULL DEFAULT 'NORMAL',
  current_remaining_percent DOUBLE PRECISION DEFAULT 100,
  expected_blade_life_hours DOUBLE PRECISION,
  inspection_interval_days INTEGER NOT NULL DEFAULT 30,
  last_inspection_at TIMESTAMPTZ,
  notes TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS equipments_client_idx ON equipments(client_id);
CREATE INDEX IF NOT EXISTS equipments_unit_idx ON equipments(unit_id);
CREATE INDEX IF NOT EXISTS equipments_tag_idx ON equipments(tag_id);

CREATE TABLE IF NOT EXISTS components (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  equipment_id UUID NOT NULL REFERENCES equipments(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  component_type TEXT NOT NULL,
  manufacturer TEXT,
  model TEXT NOT NULL,
  material TEXT,
  serial_number TEXT,
  quantity INTEGER NOT NULL DEFAULT 1,
  cycle_number INTEGER NOT NULL DEFAULT 1,
  installed_at TIMESTAMPTZ NOT NULL,
  removed_at TIMESTAMPTZ,
  recorded_operating_hours DOUBLE PRECISION,
  calendar_days DOUBLE PRECISION,
  expected_life_hours DOUBLE PRECISION,
  initial_thickness_mm DOUBLE PRECISION,
  current_thickness_mm DOUBLE PRECISION,
  remaining_condition_percent DOUBLE PRECISION NOT NULL DEFAULT 100,
  failure_mode TEXT,
  status TEXT NOT NULL DEFAULT 'ATIVO',
  replaced_by_activity_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS components_equipment_idx ON components(equipment_id);
CREATE INDEX IF NOT EXISTS components_client_idx ON components(client_id);
CREATE INDEX IF NOT EXISTS components_status_idx ON components(status);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  phone TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_scopes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  unit_id UUID REFERENCES operational_units(id) ON DELETE CASCADE,
  area_id UUID REFERENCES areas(id) ON DELETE CASCADE,
  equipment_id UUID REFERENCES equipments(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_scopes_user_idx ON user_scopes(user_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  user_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  client_id UUID,
  before_json JSONB,
  after_json JSONB,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_entity_idx ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS audit_created_idx ON audit_logs(created_at);

CREATE TABLE IF NOT EXISTS form_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  activity_type TEXT NOT NULL,
  description TEXT,
  active_version INTEGER NOT NULL DEFAULT 1,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS form_template_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id UUID NOT NULL REFERENCES form_templates(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  fields_json JSONB NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (template_id, version)
);

CREATE TABLE IF NOT EXISTS work_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT NOT NULL UNIQUE,
  client_work_order_ref TEXT,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES operational_units(id) ON DELETE CASCADE,
  area_id UUID NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  equipment_id UUID REFERENCES equipments(id) ON DELETE SET NULL,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  assigned_to_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  team_members_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  priority TEXT NOT NULL DEFAULT 'MEDIA',
  activity_type TEXT NOT NULL DEFAULT 'INSPECAO',
  description TEXT NOT NULL,
  scheduled_date TIMESTAMPTZ,
  estimated_minutes INTEGER,
  actual_minutes INTEGER,
  status TEXT NOT NULL DEFAULT 'ABERTA',
  opened_from_field BOOLEAN NOT NULL DEFAULT FALSE,
  conclusion_report TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS work_orders_client_idx ON work_orders(client_id);
CREATE INDEX IF NOT EXISTS work_orders_status_idx ON work_orders(status);

CREATE TABLE IF NOT EXISTS work_order_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id UUID NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  changed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS wo_history_wo_idx ON work_order_history(work_order_id);

CREATE TABLE IF NOT EXISTS field_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_uuid UUID UNIQUE,
  work_order_id UUID REFERENCES work_orders(id) ON DELETE SET NULL,
  executor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES operational_units(id) ON DELETE CASCADE,
  area_id UUID NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  equipment_id UUID NOT NULL REFERENCES equipments(id) ON DELETE CASCADE,
  activity_type TEXT NOT NULL,
  form_template_id UUID REFERENCES form_templates(id) ON DELETE SET NULL,
  form_version INTEGER,
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  duration_minutes INTEGER,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  technical_notes TEXT,
  recommendations TEXT,
  measurements_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  form_responses_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  remaining_condition_percent DOUBLE PRECISION,
  operating_hours_at_event DOUBLE PRECISION,
  belt_condition_observed TEXT,
  belt_damage_notes TEXT,
  signature_data_url TEXT,
  status TEXT NOT NULL DEFAULT 'CONCLUIDA',
  synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS activities_client_idx ON field_activities(client_id);
CREATE INDEX IF NOT EXISTS activities_equipment_idx ON field_activities(equipment_id);
CREATE INDEX IF NOT EXISTS activities_executor_idx ON field_activities(executor_user_id);

CREATE TABLE IF NOT EXISTS activity_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_id UUID NOT NULL REFERENCES field_activities(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  category TEXT NOT NULL,
  caption TEXT,
  storage_path TEXT NOT NULL,
  data_base64 TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE activity_media ADD COLUMN IF NOT EXISTS data_base64 TEXT;
CREATE INDEX IF NOT EXISTS activity_media_activity_idx ON activity_media(activity_id);

CREATE TABLE IF NOT EXISTS technical_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_code TEXT NOT NULL UNIQUE,
  activity_id UUID NOT NULL UNIQUE REFERENCES field_activities(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES operational_units(id) ON DELETE CASCADE,
  area_id UUID NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  equipment_id UUID NOT NULL REFERENCES equipments(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'PENDENTE_VALIDACAO',
  validated_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  validated_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  validation_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS reports_client_ym_idx ON technical_reports(client_id, year, month);

CREATE TABLE IF NOT EXISTS alert_parameters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT NOT NULL UNIQUE DEFAULT 'DEFAULT',
  green_min_percent DOUBLE PRECISION NOT NULL DEFAULT 60,
  yellow_min_percent DOUBLE PRECISION NOT NULL DEFAULT 40,
  no_report_alert_days INTEGER NOT NULL DEFAULT 60,
  escalation_alert_days INTEGER NOT NULL DEFAULT 90,
  email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  email_config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  whatsapp_config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  unit_id UUID REFERENCES operational_units(id) ON DELETE CASCADE,
  equipment_id UUID REFERENCES equipments(id) ON DELETE CASCADE,
  activity_id UUID REFERENCES field_activities(id) ON DELETE SET NULL,
  alert_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ABERTO',
  resolved_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS alerts_client_idx ON alerts(client_id);
CREATE INDEX IF NOT EXISTS alerts_status_idx ON alerts(status);

CREATE TABLE IF NOT EXISTS commercial_sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  unit_id UUID REFERENCES operational_units(id) ON DELETE SET NULL,
  sale_date TIMESTAMPTZ NOT NULL,
  invoice_number TEXT,
  item_type TEXT NOT NULL,
  product_model TEXT NOT NULL,
  blade_material TEXT,
  supply_mode TEXT NOT NULL DEFAULT 'VENDA',
  quantity INTEGER NOT NULL,
  unit_price_brl DOUBLE PRECISION NOT NULL,
  total_price_brl DOUBLE PRECISION NOT NULL,
  notes TEXT,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sales_client_idx ON commercial_sales(client_id);
CREATE INDEX IF NOT EXISTS sales_date_idx ON commercial_sales(sale_date);

CREATE TABLE IF NOT EXISTS supply_shipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  unit_id UUID REFERENCES operational_units(id) ON DELETE SET NULL,
  shipment_date TIMESTAMPTZ NOT NULL,
  document_number TEXT,
  item_type TEXT NOT NULL,
  product_model TEXT NOT NULL,
  supply_mode TEXT NOT NULL DEFAULT 'VENDA',
  quantity INTEGER NOT NULL,
  notes TEXT,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS shipments_client_idx ON supply_shipments(client_id);

CREATE TABLE IF NOT EXISTS commercial_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES operational_units(id) ON DELETE CASCADE,
  equipment_id UUID NOT NULL REFERENCES equipments(id) ON DELETE CASCADE,
  source_activity_id UUID REFERENCES field_activities(id) ON DELETE SET NULL,
  source_alert_id UUID REFERENCES alerts(id) ON DELETE SET NULL,
  trigger_reason TEXT NOT NULL,
  recommended_product TEXT NOT NULL,
  recommended_quantity INTEGER NOT NULL DEFAULT 1,
  remaining_condition_percent DOUBLE PRECISION,
  estimated_value_brl DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'IDENTIFICADA',
  notes TEXT,
  owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS opps_client_idx ON commercial_opportunities(client_id);
CREATE INDEX IF NOT EXISTS opps_status_idx ON commercial_opportunities(status);

ALTER TABLE tags ADD COLUMN IF NOT EXISTS technical_specs_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE alert_parameters ADD COLUMN IF NOT EXISTS cost_config_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE field_activities ADD COLUMN IF NOT EXISTS equipment_status_observed TEXT;
ALTER TABLE field_activities ADD COLUMN IF NOT EXISTS status_reason TEXT;
ALTER TABLE activity_media ADD COLUMN IF NOT EXISTS photo_stage TEXT NOT NULL DEFAULT 'GENERAL';
`;

export async function runMigrations(ctx: DatabaseContext): Promise<void> {
  await ctx.execRaw(SCHEMA_SQL);
}

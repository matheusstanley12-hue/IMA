import type { AlertSeverity, UserRole } from './enums.js';

export type Permission =
  | 'users:manage'
  | 'hierarchy:read'
  | 'hierarchy:write'
  | 'hierarchy:import'
  | 'equipment:read'
  | 'equipment:write'
  | 'forms:read'
  | 'forms:manage'
  | 'activities:read'
  | 'activities:create'
  | 'activities:approve'
  | 'work_orders:read'
  | 'work_orders:write'
  | 'reliability:read'
  | 'alerts:read'
  | 'alerts:configure'
  | 'alerts:resolve'
  | 'dashboard:read'
  | 'installed_base:read'
  | 'installed_base:write'
  | 'commercial:read'
  | 'commercial:write'
  | 'reports:read'
  | 'reports:validate'
  | 'reports:publish'
  | 'audit:read'
  | 'portal:access';

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  ADMIN: [
    'users:manage',
    'hierarchy:read',
    'hierarchy:write',
    'hierarchy:import',
    'equipment:read',
    'equipment:write',
    'forms:read',
    'forms:manage',
    'activities:read',
    'activities:create',
    'activities:approve',
    'work_orders:read',
    'work_orders:write',
    'reliability:read',
    'alerts:read',
    'alerts:configure',
    'alerts:resolve',
    'dashboard:read',
    'installed_base:read',
    'installed_base:write',
    'commercial:read',
    'commercial:write',
    'reports:read',
    'reports:validate',
    'reports:publish',
    'audit:read',
    'portal:access',
  ],
  MANAGER: [
    'users:manage',
    'hierarchy:read',
    'hierarchy:write',
    'hierarchy:import',
    'equipment:read',
    'equipment:write',
    'forms:read',
    'forms:manage',
    'activities:read',
    'activities:create',
    'activities:approve',
    'work_orders:read',
    'work_orders:write',
    'reliability:read',
    'alerts:read',
    'alerts:configure',
    'alerts:resolve',
    'dashboard:read',
    'installed_base:read',
    'installed_base:write',
    'commercial:read',
    'commercial:write',
    'reports:read',
    'reports:validate',
    'reports:publish',
    'audit:read',
  ],
  SUPERVISOR: [
    'hierarchy:read',
    'hierarchy:write',
    'equipment:read',
    'equipment:write',
    'forms:read',
    'activities:read',
    'activities:create',
    'activities:approve',
    'work_orders:read',
    'work_orders:write',
    'reliability:read',
    'alerts:read',
    'alerts:resolve',
    'dashboard:read',
    'installed_base:read',
    'reports:read',
    'reports:validate',
  ],
  PCM: [
    'hierarchy:read',
    'equipment:read',
    'forms:read',
    'activities:read',
    'work_orders:read',
    'work_orders:write',
    'reliability:read',
    'alerts:read',
    'dashboard:read',
    'installed_base:read',
    'reports:read',
  ],
  INSPECTOR: [
    'hierarchy:read',
    'equipment:read',
    'forms:read',
    'activities:read',
    'activities:create',
    'work_orders:read',
    'work_orders:write',
    'alerts:read',
    'reports:read',
  ],
  CLIENT: [
    'hierarchy:read',
    'equipment:read',
    'activities:read',
    'work_orders:read',
    'reliability:read',
    'reports:read',
    'portal:access',
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/**
 * Default blade condition thresholds (configurable per tenant/system).
 * Interpreted as REMAINING blade useful condition (%):
 * - VERDE: remainingPercent >= greenMinPercent (default 60%)
 * - AMARELO: redMaxPercent <= remainingPercent < greenMinPercent (default 40%..59.99%)
 * - VERMELHO: remainingPercent < redMaxPercent (default < 40%)
 */
export interface ConditionThresholds {
  greenMinPercent: number;
  yellowMinPercent: number;
  noReportAlertDays: number;
  escalationAlertDays: number;
}

export const DEFAULT_CONDITION_THRESHOLDS: ConditionThresholds = {
  greenMinPercent: 60,
  yellowMinPercent: 40,
  noReportAlertDays: 60,
  escalationAlertDays: 90,
};

export function classifyBladeCondition(
  remainingPercent: number,
  thresholds: Pick<ConditionThresholds, 'greenMinPercent' | 'yellowMinPercent'> = DEFAULT_CONDITION_THRESHOLDS
): AlertSeverity {
  if (remainingPercent >= thresholds.greenMinPercent) {
    return 'VERDE';
  }
  if (remainingPercent >= thresholds.yellowMinPercent) {
    return 'AMARELO';
  }
  return 'VERMELHO';
}

export interface LifespanCalculationInput {
  installedAt: Date;
  removedAt?: Date | null;
  recordedOperatingHours?: number | null;
  dailyOperatingHoursEstimate?: number | null;
}

export interface LifespanMetrics {
  calendarDays: number;
  operatingHours: number | null;
  operatingHoursSource: 'REAL_MEDIDO' | 'ESTIMADO_REGIME' | 'INDISPONIVEL';
}

/**
 * Explicitly separates calendar days from real operating hours.
 * Never treats calendar days * 24 as real operating hours unless an explicit
 * daily operating regime is provided, and marks the source transparently.
 */
export function calculateComponentLifespan(input: LifespanCalculationInput): LifespanMetrics {
  const endDate = input.removedAt ?? new Date();
  const diffMs = Math.max(0, endDate.getTime() - input.installedAt.getTime());
  const calendarDays = Number((diffMs / (1000 * 60 * 60 * 24)).toFixed(1));

  if (
    typeof input.recordedOperatingHours === 'number' &&
    Number.isFinite(input.recordedOperatingHours) &&
    input.recordedOperatingHours >= 0
  ) {
    return {
      calendarDays,
      operatingHours: Number(input.recordedOperatingHours.toFixed(1)),
      operatingHoursSource: 'REAL_MEDIDO',
    };
  }

  if (
    typeof input.dailyOperatingHoursEstimate === 'number' &&
    Number.isFinite(input.dailyOperatingHoursEstimate) &&
    input.dailyOperatingHoursEstimate > 0
  ) {
    return {
      calendarDays,
      operatingHours: Number((calendarDays * input.dailyOperatingHoursEstimate).toFixed(1)),
      operatingHoursSource: 'ESTIMADO_REGIME',
    };
  }

  return {
    calendarDays,
    operatingHours: null,
    operatingHoursSource: 'INDISPONIVEL',
  };
}

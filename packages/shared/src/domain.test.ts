import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateComponentLifespan,
  classifyBladeCondition,
  DEFAULT_CONDITION_THRESHOLDS,
  hasPermission,
} from './domain.js';

test('classifyBladeCondition applies configurable Verde/Amarelo/Vermelho thresholds', () => {
  assert.equal(classifyBladeCondition(100), 'VERDE');
  assert.equal(classifyBladeCondition(60), 'VERDE');
  assert.equal(classifyBladeCondition(59.9), 'AMARELO');
  assert.equal(classifyBladeCondition(40), 'AMARELO');
  assert.equal(classifyBladeCondition(39.9), 'VERMELHO');
  assert.equal(classifyBladeCondition(0), 'VERMELHO');

  const custom = { ...DEFAULT_CONDITION_THRESHOLDS, greenMinPercent: 70, yellowMinPercent: 50 };
  assert.equal(classifyBladeCondition(65, custom), 'AMARELO');
  assert.equal(classifyBladeCondition(45, custom), 'VERMELHO');
});

test('calculateComponentLifespan never confuses calendar days with real operating hours', () => {
  const installedAt = new Date('2026-01-01T00:00:00Z');
  const removedAt = new Date('2026-01-31T00:00:00Z'); // 30 calendar days

  const noHours = calculateComponentLifespan({ installedAt, removedAt });
  assert.equal(noHours.calendarDays, 30);
  assert.equal(noHours.operatingHours, null);
  assert.equal(noHours.operatingHoursSource, 'INDISPONIVEL');

  const realHours = calculateComponentLifespan({
    installedAt,
    removedAt,
    recordedOperatingHours: 480,
  });
  assert.equal(realHours.calendarDays, 30);
  assert.equal(realHours.operatingHours, 480);
  assert.equal(realHours.operatingHoursSource, 'REAL_MEDIDO');

  const estimatedHours = calculateComponentLifespan({
    installedAt,
    removedAt,
    dailyOperatingHoursEstimate: 16,
  });
  assert.equal(estimatedHours.calendarDays, 30);
  assert.equal(estimatedHours.operatingHours, 480);
  assert.equal(estimatedHours.operatingHoursSource, 'ESTIMADO_REGIME');
});

test('RBAC enforces strict client and inspector isolation permissions', () => {
  assert.equal(hasPermission('ADMIN', 'users:manage'), true);
  assert.equal(hasPermission('CLIENT', 'portal:access'), true);
  assert.equal(hasPermission('CLIENT', 'users:manage'), false);
  assert.equal(hasPermission('CLIENT', 'commercial:read'), false);
  assert.equal(hasPermission('INSPECTOR', 'forms:manage'), false);
  assert.equal(hasPermission('INSPECTOR', 'activities:create'), true);
});

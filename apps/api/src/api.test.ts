import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createDatabaseContext } from './db/index.js';
import { buildApp } from './app.js';

test('Proflux API full end-to-end industrial workflow, security, and regression suite', async () => {
  process.env.NODE_ENV = 'test';
  const dbCtx = await createDatabaseContext({ pgliteDir: 'memory://' });
  const app = await buildApp(dbCtx);

  try {
    // 1. Admin Login & Health
    const healthRes = await app.inject({ method: 'GET', url: '/api/health' });
    assert.equal(healthRes.statusCode, 200);

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'admin@proflux.com.br', password: 'Proflux@2026' },
    });
    assert.equal(loginRes.statusCode, 200);
    const adminToken = loginRes.json().token as string;
    const adminHeaders = { authorization: `Bearer ${adminToken}` };

    // 2. Create Two Clients (for multi-tenant isolation verification)
    const c1Res = await app.inject({
      method: 'POST',
      url: '/api/clients',
      headers: adminHeaders,
      payload: {
        legalName: 'Mineradora Alfa S.A.',
        tradeName: 'Mineradora Alfa',
        cnpj: '11.222.333/0001-81',
        segment: 'Mineração',
      },
    });
    assert.equal(c1Res.statusCode, 201);
    const clientA = c1Res.json();

    const c2Res = await app.inject({
      method: 'POST',
      url: '/api/clients',
      headers: adminHeaders,
      payload: {
        legalName: 'Siderúrgica Beta Ltda.',
        tradeName: 'Siderúrgica Beta',
        cnpj: '44.555.666/0001-92',
        segment: 'Siderurgia',
      },
    });
    assert.equal(c2Res.statusCode, 201);
    const clientB = c2Res.json();

    // 3. Create Units, Areas, Multi-level Subareas, TAGs, Equipment
    const uARes = await app.inject({
      method: 'POST',
      url: '/api/units',
      headers: adminHeaders,
      payload: { clientId: clientA.id, name: 'Planta Itabira', code: 'ITA-01', city: 'Itabira', state: 'MG' },
    });
    assert.equal(uARes.statusCode, 201);
    const unitA = uARes.json();

    const uBRes = await app.inject({
      method: 'POST',
      url: '/api/units',
      headers: adminHeaders,
      payload: { clientId: clientB.id, name: 'Usina Ipatinga', code: 'IPA-01', city: 'Ipatinga', state: 'MG' },
    });
    assert.equal(uBRes.statusCode, 201);
    const unitB = uBRes.json();

    const areaARes = await app.inject({
      method: 'POST',
      url: '/api/areas',
      headers: adminHeaders,
      payload: { unitId: unitA.id, name: 'Britagem Primária', code: 'BRIT-01' },
    });
    assert.equal(areaARes.statusCode, 201);
    const areaA = areaARes.json();

    // Multi-level subareas (Level 1 -> Level 2)
    const sub1Res = await app.inject({
      method: 'POST',
      url: '/api/subareas',
      headers: adminHeaders,
      payload: { areaId: areaA.id, name: 'Linha 1', code: 'L1' },
    });
    assert.equal(sub1Res.statusCode, 201);
    const sub1 = sub1Res.json();
    assert.equal(sub1.level, 1);

    const sub2Res = await app.inject({
      method: 'POST',
      url: '/api/subareas',
      headers: adminHeaders,
      payload: { areaId: areaA.id, parentSubareaId: sub1.id, name: 'Transferência A', code: 'L1-TA' },
    });
    assert.equal(sub2Res.statusCode, 201);
    assert.equal(sub2Res.json().level, 2);

    // Hierarchy mismatch protection: TAG using unitB + areaA MUST FAIL
    const badTagRes = await app.inject({
      method: 'POST',
      url: '/api/tags',
      headers: adminHeaders,
      payload: {
        unitId: unitB.id,
        areaId: areaA.id,
        code: 'TC-BAD',
        name: 'TAG Inválida',
        conveyorName: 'TC-BAD',
      },
    });
    assert.equal(badTagRes.statusCode, 400);

    // Valid TAG
    const tagRes = await app.inject({
      method: 'POST',
      url: '/api/tags',
      headers: adminHeaders,
      payload: {
        unitId: unitA.id,
        areaId: areaA.id,
        subareaId: sub1.id,
        code: 'TC-101',
        name: 'Transportador Principal 101',
        conveyorName: 'TC-101 Alimentação',
        beltWidthMm: 1200,
        beltSpeedMs: 3.5,
        transportedMaterial: 'Minério de Ferro',
        dailyOperatingHours: 18,
      },
    });
    assert.equal(tagRes.statusCode, 201);
    const tagA = tagRes.json();

    // Valid Equipment (auto-creates blade component cycle #1)
    const eqRes = await app.inject({
      method: 'POST',
      url: '/api/equipments',
      headers: adminHeaders,
      payload: {
        tagId: tagA.id,
        manufacturer: 'Proflux',
        model: 'PFX-HD-1200',
        serialNumber: 'SN-1001',
        equipmentType: 'Raspador',
        scraperType: 'Lâmina Segmentada',
        scraperPosition: 'PRIMARIO',
        bladeModel: 'LAM-PU-1200',
        bladeMaterial: 'Poliuretano 90A',
        bladeQuantity: 6,
        installedAt: new Date(Date.now() - 45 * 86400_000).toISOString(),
        supplyMode: 'VENDA',
        expectedBladeLifeHours: 1200,
      },
    });
    assert.equal(eqRes.statusCode, 201);
    const eqA = eqRes.json();

    // 4. Create Inspector, Supervisor, and Client B Portal User
    await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: adminHeaders,
      payload: {
        name: 'Inspetor Campo',
        email: 'inspetor@proflux.com.br',
        password: 'Password@123',
        role: 'INSPECTOR',
      },
    });

    await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: adminHeaders,
      payload: {
        name: 'Supervisor Campo',
        email: 'supervisor@proflux.com.br',
        password: 'Password@123',
        role: 'SUPERVISOR',
      },
    });

    await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: adminHeaders,
      payload: {
        name: 'Gestor Cliente Beta',
        email: 'portal@beta.com.br',
        password: 'Password@123',
        role: 'CLIENT',
        clientId: clientB.id,
      },
    });

    const inspectorLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'inspetor@proflux.com.br', password: 'Password@123' },
    });
    const inspectorHeaders = { authorization: `Bearer ${inspectorLogin.json().token}` };

    const supervisorLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'supervisor@proflux.com.br', password: 'Password@123' },
    });
    const supervisorHeaders = { authorization: `Bearer ${supervisorLogin.json().token}` };

    const clientBLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'portal@beta.com.br', password: 'Password@123' },
    });
    const clientBHeaders = { authorization: `Bearer ${clientBLogin.json().token}` };

    // Strict Multi-Tenant Isolation: Client B CANNOT query Client A's equipments OR subareas!
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/equipments?clientId=${clientA.id}`, headers: clientBHeaders })).statusCode,
      403
    );
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/subareas?areaId=${areaA.id}`, headers: clientBHeaders })).statusCode,
      403
    );
    assert.equal(
      (await app.inject({ method: 'GET', url: '/api/subareas', headers: clientBHeaders })).json().items.length,
      0
    );

    // Inspector CANNOT manage forms
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: '/api/forms',
          headers: inspectorHeaders,
          payload: {
            code: 'FRM-HACK',
            name: 'Hack',
            activityType: 'INSPECAO',
            fields: [{ key: 'a', label: 'A', type: 'TEXT', required: false }],
          },
        })
      ).statusCode,
      403
    );

    // Admin CAN create & version forms
    const formCreateRes = await app.inject({
      method: 'POST',
      url: '/api/forms',
      headers: adminHeaders,
      payload: {
        code: 'FRM-QA-01',
        name: 'Checklist QA',
        activityType: 'OUTRA',
        fields: [{ key: 'obs', label: 'Observação', type: 'TEXT', required: true }],
      },
    });
    assert.equal(formCreateRes.statusCode, 201);
    const formId = formCreateRes.json().id;
    const formVer2Res = await app.inject({
      method: 'POST',
      url: `/api/forms/${formId}/versions`,
      headers: adminHeaders,
      payload: {
        fields: [
          { key: 'obs', label: 'Observação', type: 'TEXT', required: true },
          { key: 'extra', label: 'Medição Extra', type: 'NUMBER', required: false },
        ],
      },
    });
    assert.equal(formVer2Res.statusCode, 201);
    assert.equal(formVer2Res.json().version, 2);

    // 5. Work Order lifecycle + History
    const woRes = await app.inject({
      method: 'POST',
      url: '/api/work-orders',
      headers: adminHeaders,
      payload: {
        clientId: clientA.id,
        unitId: unitA.id,
        areaId: areaA.id,
        tagId: tagA.id,
        equipmentId: eqA.id,
        priority: 'ALTA',
        activityType: 'INSPECAO',
        description: 'Inspeção trimestral completa no raspador primário.',
        scheduledDate: new Date().toISOString(),
        estimatedMinutes: 45,
      },
    });
    assert.equal(woRes.statusCode, 201);
    const wo = woRes.json();

    assert.equal(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/work-orders/${wo.id}/status`,
          headers: adminHeaders,
          payload: { status: 'EM_EXECUCAO' },
        })
      ).statusCode,
      200
    );

    const woCompleteRes = await app.inject({
      method: 'PATCH',
      url: `/api/work-orders/${wo.id}/status`,
      headers: adminHeaders,
      payload: { status: 'CONCLUIDA', conclusionReport: 'Inspeção concluída sem desvios.' },
    });
    assert.equal(woCompleteRes.statusCode, 200);
    assert.ok(woCompleteRes.json().actualMinutes >= 1);

    // 6. Offline Sync Batch with Idempotency (critical blade condition 32% -> alert, opportunity & report)
    const offlineUuid = crypto.randomUUID();
    const activityPayload = {
      clientUuid: offlineUuid,
      clientId: clientA.id,
      unitId: unitA.id,
      areaId: areaA.id,
      tagId: tagA.id,
      equipmentId: eqA.id,
      activityType: 'INSPECAO',
      startedAt: new Date(Date.now() - 35 * 60_000).toISOString(),
      finishedAt: new Date().toISOString(),
      remainingConditionPercent: 32,
      beltConditionObserved: 'ATENCAO',
      beltDamageNotes: 'Desgaste leve na borda esquerda.',
      technicalNotes: 'Desgaste severo na região central das lâminas.',
      recommendations: 'Programar substituição imediata na próxima parada.',
      signatureDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    };

    const sync1 = await app.inject({
      method: 'POST',
      url: '/api/activities/sync-batch',
      headers: adminHeaders,
      payload: { activities: [activityPayload] },
    });
    assert.equal(sync1.statusCode, 200);
    assert.equal(sync1.json().succeeded, 1);
    assert.equal(sync1.json().results[0].deduplicated, false);
    const reportId = sync1.json().results[0].report.id as string;

    // Resend same clientUuid -> MUST deduplicate
    const sync2 = await app.inject({
      method: 'POST',
      url: '/api/activities/sync-batch',
      headers: adminHeaders,
      payload: { activities: [activityPayload] },
    });
    assert.equal(sync2.json().results[0].deduplicated, true);

    // 7. Blade Replacement closes Cycle #1 and opens Cycle #2
    const replaceRes = await app.inject({
      method: 'POST',
      url: '/api/activities',
      headers: adminHeaders,
      payload: {
        clientId: clientA.id,
        unitId: unitA.id,
        areaId: areaA.id,
        tagId: tagA.id,
        equipmentId: eqA.id,
        activityType: 'SUBSTITUICAO_LAMINA',
        startedAt: new Date(Date.now() - 60 * 60_000).toISOString(),
        finishedAt: new Date().toISOString(),
        remainingConditionPercent: 18,
        operatingHoursAtEvent: 720,
        bladeReplacement: {
          failureMode: 'Desgaste Normal',
          operatingHoursAchieved: 720,
          newModel: 'LAM-PU-1200-HD',
          newMaterial: 'Poliuretano 95A',
          newQuantity: 6,
          expectedLifeHours: 1400,
        },
      },
    });
    assert.equal(replaceRes.statusCode, 201);

    // 8. Commercial Sales & Installed Base Shipments (with cross-client unit rejection!)
    const badSaleRes = await app.inject({
      method: 'POST',
      url: '/api/commercial/sales',
      headers: adminHeaders,
      payload: {
        clientId: clientA.id,
        unitId: unitB.id,
        saleDate: new Date().toISOString(),
        itemType: 'LAMINA',
        productModel: 'LAM-PU-1200',
        quantity: 6,
        unitPriceBrl: 450,
      },
    });
    assert.equal(badSaleRes.statusCode, 400);

    const goodSaleRes = await app.inject({
      method: 'POST',
      url: '/api/commercial/sales',
      headers: adminHeaders,
      payload: {
        clientId: clientA.id,
        unitId: unitA.id,
        saleDate: new Date().toISOString(),
        invoiceNumber: 'NF-9901',
        itemType: 'LAMINA',
        productModel: 'LAM-PU-1200',
        quantity: 6,
        unitPriceBrl: 450,
      },
    });
    assert.equal(goodSaleRes.statusCode, 201);

    const goodShipRes = await app.inject({
      method: 'POST',
      url: '/api/installed-base/shipments',
      headers: adminHeaders,
      payload: {
        clientId: clientA.id,
        unitId: unitA.id,
        shipmentDate: new Date().toISOString(),
        itemType: 'EQUIPAMENTO',
        productModel: 'PFX-HD-1200',
        quantity: 1,
      },
    });
    assert.equal(goodShipRes.statusCode, 201);

    // Verify all analytics & new detail/CRUD endpoints respond 200 cleanly
    assert.equal((await app.inject({ method: 'GET', url: '/api/dashboard/operational', headers: adminHeaders })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/api/reliability/overview', headers: adminHeaders })).statusCode, 200);
    const installedRes = await app.inject({ method: 'GET', url: '/api/installed-base/overview', headers: adminHeaders });
    assert.equal(installedRes.statusCode, 200);
    assert.ok(Array.isArray(installedRes.json().byUnit));
    assert.equal((await app.inject({ method: 'GET', url: '/api/installed-base/shipments', headers: adminHeaders })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/api/commercial/intelligence', headers: adminHeaders })).statusCode, 200);
    assert.equal((await app.inject({ method: 'POST', url: '/api/alerts/evaluate', headers: adminHeaders })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/api/field/offline-bundle', headers: adminHeaders })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/api/audit-logs', headers: adminHeaders })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/api/users/executors', headers: adminHeaders })).statusCode, 200);
    const treeRes = await app.inject({ method: 'GET', url: '/api/hierarchy/tree', headers: adminHeaders });
    assert.equal(treeRes.statusCode, 200);
    assert.ok(Array.isArray(treeRes.json().clients));
    assert.ok(Array.isArray(treeRes.json().equipments));
    const treeClientB = await app.inject({ method: 'GET', url: '/api/hierarchy/tree', headers: clientBHeaders });
    assert.equal(treeClientB.statusCode, 200);
    assert.equal(treeClientB.json().clients.length, 1);
    assert.equal(treeClientB.json().clients[0].id, clientB.id);

    const actId = sync1.json().results[0].activity.id as string;
    const actDetailRes = await app.inject({ method: 'GET', url: `/api/activities/${actId}`, headers: adminHeaders });
    assert.equal(actDetailRes.statusCode, 200);
    assert.equal(actDetailRes.json().activity.id, actId);

    const eqPatchRes = await app.inject({
      method: 'PATCH',
      url: `/api/equipments/${eqA.id}`,
      headers: adminHeaders,
      payload: { notes: 'Equipamento verificado em teste automatizado.' },
    });
    assert.equal(eqPatchRes.statusCode, 200);
    assert.equal(eqPatchRes.json().notes, 'Equipamento verificado em teste automatizado.');

    const inspectorId = inspectorLogin.json().user.id as string;
    const scopeRes = await app.inject({
      method: 'PUT',
      url: `/api/users/${inspectorId}/scopes`,
      headers: adminHeaders,
      payload: { scopes: [{ clientId: clientA.id, unitId: unitA.id }] },
    });
    assert.equal(scopeRes.statusCode, 200);
    assert.equal(scopeRes.json().scopes.length, 1);

    // 9. Report approval workflow: Supervisor can APROVAR but NOT PUBLICAR (403); Admin can PUBLICAR (200)
    assert.equal(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/reports/${reportId}/validate`,
          headers: supervisorHeaders,
          payload: { approvalStatus: 'APROVADO' },
        })
      ).statusCode,
      200
    );
    assert.equal(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/reports/${reportId}/validate`,
          headers: supervisorHeaders,
          payload: { approvalStatus: 'PUBLICADO' },
        })
      ).statusCode,
      403
    );
    assert.equal(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/reports/${reportId}/validate`,
          headers: adminHeaders,
          payload: { approvalStatus: 'PUBLICADO', validationNotes: 'Validado pela engenharia.' },
        })
      ).statusCode,
      200
    );

    // PDF download & multi-tenant isolation
    const pdfRes = await app.inject({ method: 'GET', url: `/api/reports/${reportId}/pdf`, headers: adminHeaders });
    assert.equal(pdfRes.statusCode, 200);
    assert.equal(pdfRes.headers['content-type'], 'application/pdf');
    assert.ok(pdfRes.rawPayload.subarray(0, 5).toString('utf8').startsWith('%PDF-'));

    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/reports/${reportId}/pdf`, headers: clientBHeaders })).statusCode,
      403
    );

    // 10. Excel template download returns valid .xlsx zip header (PK)
    const tplRes = await app.inject({ method: 'GET', url: '/api/hierarchy/import-template', headers: adminHeaders });
    assert.equal(tplRes.statusCode, 200);
    assert.equal(tplRes.rawPayload.subarray(0, 2).toString('utf8'), 'PK');

    // 10b. Executive Dashboard KPIs, cost config persistence & tenant isolation
    const costPutRes = await app.inject({
      method: 'PUT',
      url: '/api/dashboard/cost-config',
      headers: adminHeaders,
      payload: {
        defaultBladePriceBrl: 450,
        bladePriceByModel: { PC10: 500 },
        referenceLifeHoursByType: { Raspador: 1000 },
      },
    });
    assert.equal(costPutRes.statusCode, 200);
    assert.equal(costPutRes.json().config.defaultBladePriceBrl, 450);

    const execAdminRes = await app.inject({
      method: 'GET',
      url: '/api/dashboard/executive?period=6m',
      headers: adminHeaders,
    });
    assert.equal(execAdminRes.statusCode, 200);
    const execAdmin = execAdminRes.json();
    assert.ok(execAdmin.kpis.transportadores >= 1);
    assert.ok(execAdmin.kpis.componentesIma >= 1);
    assert.equal(execAdmin.costConfig.defaultBladePriceBrl, 450);

    // Client B cannot filter by Client A
    const execCrossRes = await app.inject({
      method: 'GET',
      url: `/api/dashboard/executive?clientId=${clientA.id}`,
      headers: clientBHeaders,
    });
    assert.equal(execCrossRes.statusCode, 403);

    // Invalid UUID params return clean 400 (not 500)
    assert.equal(
      (await app.inject({ method: 'GET', url: '/api/tags/not-a-uuid/details', headers: adminHeaders })).statusCode,
      400
    );
    assert.equal(
      (await app.inject({ method: 'GET', url: '/api/reports/not-a-uuid/pdf', headers: adminHeaders })).statusCode,
      400
    );
    assert.equal(
      (await app.inject({ method: 'PATCH', url: '/api/alerts/not-a-uuid/status', headers: adminHeaders, payload: { status: 'RESOLVIDO' } })).statusCode,
      400
    );

    // Alert parameters redact SMTP/WhatsApp/cost secrets for non-config roles (CLIENT)
    await app.inject({
      method: 'PATCH',
      url: '/api/alerts/parameters',
      headers: adminHeaders,
      payload: {
        greenMinPercent: 60,
        yellowMinPercent: 40,
        noReportAlertDays: 60,
        escalationAlertDays: 90,
        emailEnabled: true,
        emailConfigJson: { host: 'smtp.secret.local', user: 'alertas' },
      },
    });
    const clientParamsRes = await app.inject({
      method: 'GET',
      url: '/api/alerts/parameters',
      headers: clientBHeaders,
    });
    assert.equal(clientParamsRes.statusCode, 403);

    const inspectorParamsRes = await app.inject({
      method: 'GET',
      url: '/api/alerts/parameters',
      headers: inspectorHeaders,
    });
    assert.equal(inspectorParamsRes.statusCode, 200);
    assert.deepEqual(inspectorParamsRes.json().parameters.emailConfigJson, {});

    // Forbidden clientId on GET /api/alerts returns 403 for scoped inspector
    assert.equal(
      (await app.inject({ method: 'GET', url: `/api/alerts?clientId=${clientB.id}`, headers: inspectorHeaders })).statusCode,
      403
    );

    // Short password on PATCH /api/users/:id returns 400 instead of silently ignoring
    assert.equal(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/users/${inspectorId}`,
          headers: adminHeaders,
          payload: { password: '123' },
        })
      ).statusCode,
      400
    );

    // Admin cannot deactivate themselves
    assert.equal(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/users/${loginRes.json().user.id}`,
          headers: adminHeaders,
          payload: { active: false },
        })
      ).statusCode,
      400
    );

    // Deleting nonexistent unit returns 404 (not 200)
    assert.equal(
      (
        await app.inject({
          method: 'DELETE',
          url: '/api/units/00000000-0000-0000-0000-000000000000',
          headers: adminHeaders,
        })
      ).statusCode,
      404
    );

    // Filter options stay complete for instant frontend cascading even when clientId filter is active
    const execFilteredRes = await app.inject({
      method: 'GET',
      url: `/api/dashboard/executive?period=6m&clientId=${clientA.id}`,
      headers: adminHeaders,
    });
    assert.equal(execFilteredRes.statusCode, 200);
    assert.ok(execFilteredRes.json().filters.clients.length >= 2);
    assert.ok(execFilteredRes.json().filters.units.length >= 1);
    assert.ok(execFilteredRes.json().filters.areas.every((a: { clientId?: string }) => typeof a.clientId === 'string'));

    // Filtering by componentType updates transportadores/empresas/unidades KPIs accurately
    const execMissingCompRes = await app.inject({
      method: 'GET',
      url: '/api/dashboard/executive?period=6m&componentType=INEXISTENTE',
      headers: adminHeaders,
    });
    assert.equal(execMissingCompRes.statusCode, 200);
    assert.equal(execMissingCompRes.json().kpis.transportadores, 0);
    assert.equal(execMissingCompRes.json().kpis.componentesIma, 0);
    assert.equal(execMissingCompRes.json().kpis.empresas, 0);

    // Scheduled replacement via TROCA_COMPONENTE closes cycle with SUBSTITUIDO (not FALHA)
    const scheduledSwapRes = await app.inject({
      method: 'POST',
      url: '/api/activities',
      headers: adminHeaders,
      payload: {
        clientId: clientA.id,
        unitId: unitA.id,
        areaId: areaA.id,
        tagId: tagA.id,
        equipmentId: eqA.id,
        activityType: 'TROCA_COMPONENTE',
        startedAt: new Date(Date.now() - 3600_000).toISOString(),
        finishedAt: new Date().toISOString(),
        remainingConditionPercent: 0,
        operatingHoursAtEvent: 1200,
        bladeReplacement: {
          failureMode: 'Programada',
          operatingHoursAchieved: 1200,
          newModel: 'LAM-PU-1200-V2',
          newQuantity: 6,
          expectedLifeHours: 1400,
        },
      },
    });
    assert.equal(scheduledSwapRes.statusCode, 201);
    const histAfterSwap = await app.inject({
      method: 'GET',
      url: `/api/equipments/${eqA.id}/history`,
      headers: adminHeaders,
    });
    assert.equal(histAfterSwap.statusCode, 200);
    const compsAfter = histAfterSwap.json().components as Array<{ status: string; failureMode: string | null; initialThicknessMm: number | null }>;
    assert.ok(compsAfter.some((c) => c.failureMode === 'Programada' && c.status === 'SUBSTITUIDO'));
    assert.ok(compsAfter.some((c) => c.status === 'ATIVO' && c.initialThicknessMm === 100));

    // After scheduled blade replacement, executive dashboard MUST show operational (not stale pre-swap 32%!)
    const execAfterSwapRes = await app.inject({
      method: 'GET',
      url: `/api/dashboard/executive?period=6m&clientId=${clientA.id}`,
      headers: adminHeaders,
    });
    assert.equal(execAfterSwapRes.statusCode, 200);
    assert.ok(execAfterSwapRes.json().statusComponentes.operacional >= 1);
    assert.equal(execAfterSwapRes.json().statusComponentes.critico, 0);

    // Invalid UUIDs MUST return 400 (never PostgreSQL 500)
    for (const badPath of [
      '/api/equipments/not-a-uuid/history',
      '/api/portal/summary?clientId=not-a-uuid',
      '/api/units?clientId=not-a-uuid',
      '/api/areas?unitId=not-a-uuid',
      '/api/tags?clientId=not-a-uuid',
      '/api/equipments?tagId=not-a-uuid',
      '/api/dashboard/operational?clientId=not-a-uuid',
      '/api/dashboard/executive?clientId=not-a-uuid',
      '/api/reports?clientId=not-a-uuid',
      '/api/work-orders?clientId=not-a-uuid',
      '/api/activities?clientId=not-a-uuid',
      '/api/reliability/overview?clientId=not-a-uuid',
    ]) {
      assert.equal(
        (await app.inject({ method: 'GET', url: badPath, headers: adminHeaders })).statusCode,
        400,
        `Expected 400 for GET ${badPath}`
      );
    }
    assert.equal(
      (await app.inject({ method: 'PATCH', url: '/api/clients/not-a-uuid', headers: adminHeaders, payload: {} })).statusCode,
      400
    );
    assert.equal(
      (await app.inject({ method: 'DELETE', url: '/api/clients/not-a-uuid', headers: adminHeaders })).statusCode,
      400
    );

    // Inverted alert escalation threshold MUST return 400
    assert.equal(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/alerts/parameters',
          headers: adminHeaders,
          payload: { greenMinPercent: 60, yellowMinPercent: 40, noReportAlertDays: 90, escalationAlertDays: 30 },
        })
      ).statusCode,
      400
    );

    // Corrupt non-Excel file upload MUST return 400 (never 200)
    const boundary = '----profluxtestboundary';
    const corruptBody = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="bad.xlsx"\r\nContent-Type: application/octet-stream\r\n\r\nnot-an-excel-file\r\n--${boundary}--\r\n`
    );
    const badExcelRes = await app.inject({
      method: 'POST',
      url: '/api/hierarchy/import-excel',
      headers: {
        ...adminHeaders,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: corruptBody,
    });
    assert.equal(badExcelRes.statusCode, 400);

    // Operations Map reflects explicit checklist statuses (PARALISADO -> COM_RESTRICAO -> OPERANDO_OK)
    const stoppedActRes = await app.inject({
      method: 'POST',
      url: '/api/activities',
      headers: adminHeaders,
      payload: {
        clientId: clientA.id,
        unitId: unitA.id,
        areaId: areaA.id,
        tagId: tagA.id,
        equipmentId: eqA.id,
        activityType: 'INSPECAO',
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        remainingConditionPercent: 45,
        equipmentStatusObserved: 'PARALISADO',
        statusReason: 'Emenda rompida no tambor de descarga',
        technicalNotes: 'Paralisação imediata para segurança operacional.',
      },
    });
    assert.equal(stoppedActRes.statusCode, 201);

    const mapRes = await app.inject({
      method: 'GET',
      url: `/api/operations-map?clientId=${clientA.id}`,
      headers: adminHeaders,
    });
    assert.equal(mapRes.statusCode, 200);
    const mapJson = mapRes.json();
    assert.equal(mapJson.summary.paralisado, 1);
    const stoppedItem = mapJson.items.find((it: { equipmentId: string }) => it.equipmentId === eqA.id);
    assert.equal(stoppedItem.mapStatus, 'PARALISADO');
    assert.equal(stoppedItem.statusReason, 'Emenda rompida no tambor de descarga');
    assert.ok(Boolean(stoppedItem.executorName));

    assert.equal(
      (await app.inject({ method: 'GET', url: '/api/operations-map?clientId=not-a-uuid', headers: adminHeaders })).statusCode,
      400
    );

    // Ewitec-equivalent enriched checklist (wearPercent inversion, Ewitec metadata, stage-tagged photos & PDF)
    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const ewitecRes = await app.inject({
      method: 'POST',
      url: '/api/activities',
      headers: adminHeaders,
      payload: {
        clientId: clientA.id,
        unitId: unitA.id,
        areaId: areaA.id,
        tagId: tagA.id,
        equipmentId: eqA.id,
        activityType: 'SUBSTITUICAO_LAMINA',
        startedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
        finishedAt: new Date().toISOString(),
        equipmentStatusObserved: 'COM_RESTRICAO',
        statusReason: 'Guia lateral substituída; acompanhar tensionamento por 7 dias',
        consultantName: 'Carlos Silva',
        executorsTeam: ['João Pereira', 'Marcos Lima'],
        clientWorkOrderRef: 'OM-444010',
        workOrderType: 'CORRETIVA PROGRAMADA',
        wearMaterialDescription: 'Guia de Vedação - Guia lateral 1000x150x45',
        partQuantity: 8,
        wearPercent: 100,
        nextSwapDays: 90,
        areaResponsibleName: 'Giovani',
        technicalNotes: 'Substituição completa das 8 peças com ajuste de alinhamento.',
        recommendations: 'Reinspecionar em 90 dias.',
        signatureDataUrl: tinyPngDataUrl,
        media: [
          {
            category: 'PHOTO',
            photoStage: 'BEFORE',
            fileName: 'antes.png',
            mimeType: 'image/png',
            dataBase64: tinyPngDataUrl,
            caption: 'Desgaste inicial',
          },
          {
            category: 'PHOTO',
            photoStage: 'AFTER',
            fileName: 'depois.png',
            mimeType: 'image/png',
            dataBase64: tinyPngDataUrl,
            caption: 'Após troca',
          },
          {
            category: 'PHOTO',
            photoStage: 'SAFETY_DOC',
            fileName: 'sms.png',
            mimeType: 'image/png',
            dataBase64: tinyPngDataUrl,
            caption: 'PT assinada',
          },
        ],
      },
    });
    assert.equal(ewitecRes.statusCode, 201);
    const ewitecBody = ewitecRes.json();
    assert.equal(ewitecBody.activity.remainingConditionPercent, 0);

    const ewitecMapRes = await app.inject({
      method: 'GET',
      url: `/api/operations-map?clientId=${clientA.id}`,
      headers: adminHeaders,
    });
    assert.equal(ewitecMapRes.statusCode, 200);
    const ewitecItem = ewitecMapRes.json().items.find((it: { equipmentId: string }) => it.equipmentId === eqA.id);
    assert.equal(ewitecItem.mapStatus, 'COM_RESTRICAO');
    assert.equal(ewitecItem.consultantName, 'Carlos Silva');
    assert.deepEqual(ewitecItem.executorsTeam, ['João Pereira', 'Marcos Lima']);
    assert.equal(ewitecItem.clientWorkOrderRef, 'OM-444010');
    assert.equal(ewitecItem.workOrderType, 'CORRETIVA PROGRAMADA');
    assert.equal(ewitecItem.wearMaterialDescription, 'Guia de Vedação - Guia lateral 1000x150x45');
    assert.equal(ewitecItem.partQuantity, 8);
    assert.equal(ewitecItem.wearPercent, 100);
    assert.equal(ewitecItem.remainingConditionPercent, 0);
    assert.equal(ewitecItem.nextSwapDays, 90);
    assert.equal(ewitecItem.areaResponsibleName, 'Giovani');
    assert.deepEqual(ewitecItem.photoCounts, { before: 1, after: 1, safetyDoc: 1, total: 3 });

    const ewitecPdfRes = await app.inject({
      method: 'GET',
      url: `/api/reports/${ewitecBody.report.id}/pdf`,
      headers: adminHeaders,
    });
    assert.equal(ewitecPdfRes.statusCode, 200);
    assert.equal(ewitecPdfRes.headers['content-type'], 'application/pdf');
    const ewitecPdfText = ewitecPdfRes.rawPayload.toString('latin1');
    assert.ok(ewitecPdfText.startsWith('%PDF-'));
    // Must not generate extra blank trailing pages for 3 tiny photos
    const pageMatches = ewitecPdfText.match(/\/Type\s*\/Page\b(?!s)/g) ?? [];
    assert.ok(pageMatches.length <= 2, `Expected compact <=2 page PDF, got ${pageMatches.length} pages`);

    // End-to-end OS <-> Map <-> Checklist automatic completion & history audit
    const mapWoCreate = await app.inject({
      method: 'POST',
      url: '/api/work-orders',
      headers: adminHeaders,
      payload: {
        clientId: clientA.id,
        unitId: unitA.id,
        areaId: areaA.id,
        tagId: tagA.id,
        equipmentId: eqA.id,
        priority: 'CRITICA',
        activityType: 'SUBSTITUICAO_LAMINA',
        description: 'Atendimento emergencial disparado direto do Mapa de Operação.',
      },
    });
    assert.equal(mapWoCreate.statusCode, 201);
    const linkedWo = mapWoCreate.json();

    const mapWithWoRes = await app.inject({
      method: 'GET',
      url: `/api/operations-map?clientId=${clientA.id}`,
      headers: adminHeaders,
    });
    assert.equal(mapWithWoRes.statusCode, 200);
    const eqWithWo = mapWithWoRes.json().items.find((it: { equipmentId: string }) => it.equipmentId === eqA.id);
    assert.ok(eqWithWo.activeWorkOrder);
    assert.equal(eqWithWo.activeWorkOrder.orderNumber, linkedWo.orderNumber);

    const closeViaFieldRes = await app.inject({
      method: 'POST',
      url: '/api/activities',
      headers: adminHeaders,
      payload: {
        workOrderId: linkedWo.id,
        clientId: clientA.id,
        unitId: unitA.id,
        areaId: areaA.id,
        tagId: tagA.id,
        equipmentId: eqA.id,
        activityType: 'INSPECAO',
        status: 'CONCLUIDA',
        startedAt: new Date(Date.now() - 20 * 60_000).toISOString(),
        finishedAt: new Date().toISOString(),
        equipmentStatusObserved: 'OPERANDO_OK',
        statusReason: 'Equipamento normalizado após ajuste.',
        technicalNotes: 'Validado em campo e liberado para operação.',
      },
    });
    assert.equal(closeViaFieldRes.statusCode, 201);

    const woHistRes = await app.inject({
      method: 'GET',
      url: `/api/work-orders/${linkedWo.id}/history`,
      headers: adminHeaders,
    });
    assert.equal(woHistRes.statusCode, 200);
    assert.equal(woHistRes.json().workOrder.status, 'CONCLUIDA');
    assert.ok(
      woHistRes.json().history.some(
        (h: { toStatus: string; notes: string | null }) =>
          h.toStatus === 'CONCLUIDA' && (h.notes ?? '').includes('automaticamente pelo checklist')
      )
    );

    const mapAfterCloseRes = await app.inject({
      method: 'GET',
      url: `/api/operations-map?clientId=${clientA.id}`,
      headers: adminHeaders,
    });
    const eqAfterClose = mapAfterCloseRes.json().items.find((it: { equipmentId: string }) => it.equipmentId === eqA.id);
    assert.equal(eqAfterClose.activeWorkOrder, null);
    assert.equal(eqAfterClose.mapStatus, 'OPERANDO_OK');

    // Submitting a new service WITHOUT workOrderId MUST auto-open a Work Order + audit history!
    const unscheduledRes = await app.inject({
      method: 'POST',
      url: '/api/activities',
      headers: adminHeaders,
      payload: {
        clientId: clientA.id,
        unitId: unitA.id,
        areaId: areaA.id,
        tagId: tagA.id,
        equipmentId: eqA.id,
        activityType: 'INSPECAO',
        status: 'CONCLUIDA',
        startedAt: new Date(Date.now() - 15 * 60_000).toISOString(),
        finishedAt: new Date().toISOString(),
        equipmentStatusObserved: 'COM_RESTRICAO',
        statusReason: 'Inspeção avulsa deve gerar OS obrigatória no histórico',
      },
    });
    assert.equal(unscheduledRes.statusCode, 201);
    const autoBody = unscheduledRes.json();
    assert.ok(autoBody.activity.workOrderId);
    assert.ok(autoBody.workOrder);
    assert.equal(autoBody.workOrder.openedFromField, true);
    assert.equal(autoBody.workOrder.priority, 'ALTA');
    assert.equal(autoBody.workOrder.status, 'CONCLUIDA');

    const autoHistRes = await app.inject({
      method: 'GET',
      url: `/api/work-orders/${autoBody.activity.workOrderId}/history`,
      headers: adminHeaders,
    });
    assert.equal(autoHistRes.statusCode, 200);
    assert.ok(autoHistRes.json().history.some((h: { toStatus: string }) => h.toStatus === 'ABERTA'));
    assert.ok(autoHistRes.json().history.some((h: { toStatus: string }) => h.toStatus === 'CONCLUIDA'));

    // 11. Deleting client cascades cleanly across all linked tables without FK errors
    const delClientRes = await app.inject({
      method: 'DELETE',
      url: `/api/clients/${clientA.id}`,
      headers: adminHeaders,
    });
    assert.equal(delClientRes.statusCode, 200);
    assert.equal(delClientRes.json().deleted, true);
  } finally {
    await app.close();
    await dbCtx.close();
  }
});

test('APK Android exact contract: offline queue, auto-OS creation, retry idempotency, and full system sync', async () => {
  process.env.NODE_ENV = 'test';
  const dbCtx = await createDatabaseContext({ pgliteDir: 'memory://' });
  const app = await buildApp(dbCtx);

  try {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'admin@proflux.com.br', password: 'Proflux@2026' },
    });
    assert.equal(loginRes.statusCode, 200);
    const headers = { authorization: `Bearer ${loginRes.json().token}` };

    // Setup hierarchy (Client -> Unit PA/Parauapebas -> Area -> TAG -> Equipment)
    const client = (await app.inject({
      method: 'POST',
      url: '/api/clients',
      headers,
      payload: { legalName: 'Vale S.A.', tradeName: 'VALE', cnpj: '33.592.510/0001-54', segment: 'Mineração' },
    })).json();
    const unit = (await app.inject({
      method: 'POST',
      url: '/api/units',
      headers,
      payload: { clientId: client.id, name: 'Carajás', code: 'CKS', city: 'Parauapebas', state: 'PA' },
    })).json();
    const area = (await app.inject({
      method: 'POST',
      url: '/api/areas',
      headers,
      payload: { unitId: unit.id, name: 'Britagem', code: 'BR-01' },
    })).json();
    const tag = (await app.inject({
      method: 'POST',
      url: '/api/tags',
      headers,
      payload: {
        unitId: unit.id,
        areaId: area.id,
        code: 'TC-1201',
        name: 'Transportador 1201',
        conveyorName: 'TC-1201',
        beltWidthMm: 1524,
        dailyOperatingHours: 20,
      },
    })).json();
    const eq = (await app.inject({
      method: 'POST',
      url: '/api/equipments',
      headers,
      payload: {
        tagId: tag.id,
        manufacturer: 'IMA',
        model: 'PU12',
        equipmentType: 'Raspador',
        scraperPosition: 'PRIMARIO',
        bladeModel: 'LAM-PU12',
        bladeMaterial: 'Poliuretano 90A',
        bladeQuantity: 8,
        supplyMode: 'VENDA',
      },
    })).json();

    // 1. APK downloads offline bundle
    const bundleRes = await app.inject({ method: 'GET', url: '/api/field/offline-bundle', headers });
    assert.equal(bundleRes.statusCode, 200);
    const bundle = bundleRes.json();
    assert.equal(bundle.clients.length, 1);
    assert.equal(bundle.equipments.length, 1);
    assert.ok(bundle.forms.length >= 1);

    // 2. Simulate EXACT JSON payload emitted by apps/android-campo/assets/www/app.js + MainActivity.java while offline
    const tinyJpg =
      'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';
    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const apkClientUuid = crypto.randomUUID();
    const apkPayload = {
      clientUuid: apkClientUuid,
      workOrderId: null, // Offline unscheduled service with inline "+ Abrir Nova OS"
      clientId: client.id,
      unitId: unit.id,
      areaId: area.id,
      tagId: tag.id,
      equipmentId: eq.id,
      activityType: 'INSPECAO',
      formTemplateId: bundle.forms[0].id,
      formVersion: bundle.forms[0].activeVersion,
      startedAt: new Date(Date.now() - 25 * 60_000).toISOString(),
      finishedAt: new Date().toISOString(),
      latitude: -6.079,
      longitude: -49.903,
      technicalNotes: 'Inspeção executada offline em área sem sinal.',
      recommendations: 'Programar troca imediata de 8 lâminas.',
      measurements: { espessura_mm: 18 },
      formResponses: { condicao_remanescente: 30, espessura_medida_mm: 18 },
      remainingConditionPercent: 30,
      wearPercent: 70,
      operatingHoursAtEvent: 980,
      beltConditionObserved: 'ATENCAO',
      beltDamageNotes: 'Leve sulco lateral',
      equipmentStatusObserved: 'PARALISADO',
      statusReason: 'Lâmina rompida com risco à correia',
      consultantName: 'Carlos Silva',
      executorsTeam: ['João Campo', 'Pedro Técnico'],
      clientWorkOrderRef: 'OM-998877',
      workOrderType: 'Emergencial',
      wearMaterialDescription: 'Lâmina PU12 1000x150x45',
      partQuantity: 8,
      nextSwapDays: 60,
      areaResponsibleName: 'Marcos Eng.',
      signatureDataUrl: tinyPng,
      status: 'CONCLUIDA',
      media: [
        { fileName: 'before.jpg', mimeType: 'image/jpeg', category: 'PHOTO', photoStage: 'BEFORE', caption: 'Antes', dataBase64: tinyJpg },
        { fileName: 'after.jpg', mimeType: 'image/jpeg', category: 'PHOTO', photoStage: 'AFTER', caption: 'Depois', dataBase64: tinyJpg },
        { fileName: 'sms.jpg', mimeType: 'image/jpeg', category: 'PHOTO', photoStage: 'SAFETY_DOC', caption: 'PT', dataBase64: tinyJpg },
      ],
    };

    // First sync (simulates APK MainActivity.java posting POST /api/activities on reconnect)
    const firstSync = await app.inject({
      method: 'POST',
      url: '/api/activities',
      headers,
      payload: apkPayload,
    });
    assert.equal(firstSync.statusCode, 201);
    const s1 = firstSync.json();
    assert.equal(s1.deduplicated, false);
    assert.ok(s1.workOrder?.orderNumber?.startsWith('OS-'));
    assert.equal(s1.workOrder.priority, 'CRITICA');
    assert.equal(s1.workOrder.status, 'CONCLUIDA');
    assert.ok(s1.report?.reportCode?.startsWith('REL-'));

    // Retry exact same clientUuid (simulates radio drop before client got 200 OK!)
    const retrySync = await app.inject({
      method: 'POST',
      url: '/api/activities',
      headers,
      payload: apkPayload,
    });
    assert.equal(retrySync.statusCode, 200);
    const s2 = retrySync.json();
    assert.equal(s2.deduplicated, true);
    assert.equal(s2.report?.reportCode, s1.report.reportCode);
    assert.equal(s2.workOrder?.orderNumber, s1.workOrder.orderNumber);

    // Assert ZERO duplicates in DB across activities, work orders & reports
    assert.equal((await app.inject({ method: 'GET', url: '/api/activities', headers })).json().items.length, 1);
    assert.equal((await app.inject({ method: 'GET', url: '/api/work-orders', headers })).json().items.length, 1);
    assert.equal((await app.inject({ method: 'GET', url: '/api/reports', headers })).json().items.length, 1);

    // Assert ALL downstream modules updated instantly from that single APK sync!
    const mapRes = (await app.inject({ method: 'GET', url: '/api/operations-map', headers })).json();
    assert.equal(mapRes.summary.paralisado, 1);
    assert.equal(mapRes.items[0].state, 'PA');
    assert.equal(mapRes.items[0].wearPercent, 70);
    assert.deepEqual(mapRes.items[0].photoCounts, { before: 1, after: 1, safetyDoc: 1, total: 3 });

    const execDash = (await app.inject({ method: 'GET', url: '/api/dashboard/executive?period=6m', headers })).json();
    assert.equal(execDash.kpis.inspecoesPeriodo, 1);
    assert.equal(execDash.statusComponentes.critico, 8); // bladeQuantity = 8 critical IMA components!

    const opDash = (await app.inject({ method: 'GET', url: '/api/dashboard/operational', headers })).json();
    assert.equal(opDash.kpis.totalInspections, 1);

    const comm = (await app.inject({ method: 'GET', url: '/api/commercial/intelligence', headers })).json();
    assert.ok(comm.opportunities.length >= 1);

    const alertsRes = (await app.inject({ method: 'GET', url: '/api/alerts', headers })).json();
    assert.ok(alertsRes.items.length >= 1);

    const pdfRes = await app.inject({ method: 'GET', url: `/api/reports/${s1.report.id}/pdf`, headers });
    assert.equal(pdfRes.statusCode, 200);
    assert.equal(pdfRes.headers['content-type'], 'application/pdf');
    assert.ok(pdfRes.rawPayload.subarray(0, 5).toString('utf8').startsWith('%PDF-'));
  } finally {
    await app.close();
    await dbCtx.close();
  }
});

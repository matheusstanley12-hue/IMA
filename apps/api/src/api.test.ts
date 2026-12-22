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

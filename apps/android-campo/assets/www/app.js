/* IMA Campo — Aplicativo Mobile Online/Offline (Proflux Tecnologia) */
(function () {
  'use strict';

  var ACTIVITY_TYPES = [
    { value: 'INSPECAO', label: 'Inspeção' },
    { value: 'SUBSTITUICAO_LAMINA', label: 'Subst. de Lâmina' },
    { value: 'TROCA_COMPONENTE', label: 'Troca Componente' },
    { value: 'INSTALACAO_RASPADOR', label: 'Inst. de Raspador' },
    { value: 'INSTALACAO_EQUIPAMENTO', label: 'Inst. Equipamento' },
    { value: 'REGISTRO_OCORRENCIA', label: 'Ocorrência' },
    { value: 'OUTRA', label: 'Outra Atividade' }
  ];

  var hasBridge = typeof window.IMABridge !== 'undefined' && window.IMABridge !== null;

  var state = {
    online: true,
    serverUrl: 'https://ima-eight.vercel.app',
    token: '',
    user: null,
    lastSyncAt: '',
    bundleGeneratedAt: '',
    bundle: { clients: [], units: [], areas: [], tags: [], equipments: [], forms: [], workOrders: [] },
    activityType: 'INSPECAO',
    equipmentStatusObserved: 'OPERANDO_OK',
    photoStage: 'BEFORE',
    remainingPct: 80, // null when N/A
    startedAt: new Date().toISOString(),
    formResponses: {},
    photos: [], // { localFile, fileName, mimeType, category, sizeBytes, thumbDataUrl, caption }
    gps: null, // { latitude, longitude }
    hasSignature: false,
    pendingSyncCallbacks: {},
    httpCallbacks: {},
    photoCallbacks: {},
    locCallbacks: {},
    activeTab: 'checklist',
    cbCounter: 1,
    isSyncing: false
  };

  function el(id) { return document.getElementById(id); }

  function esc(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function uuidV4() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function normalizeUrl(raw) {
    var s = String(raw || '').trim();
    while (s.endsWith('/')) s = s.slice(0, -1);
    return s;
  }

  function nextId(prefix) {
    state.cbCounter += 1;
    return prefix + '_' + state.cbCounter + '_' + Date.now();
  }

  function toast(msg) {
    if (hasBridge && IMABridge.toast) {
      IMABridge.toast(String(msg));
    }
  }

  function vibrate(ms) {
    if (hasBridge && IMABridge.vibrate) {
      try { IMABridge.vibrate(ms || 35); } catch (e) {}
    }
  }

  function showLoading(text) {
    el('loading-text').textContent = text || 'Processando...';
    el('loading-overlay').classList.remove('hidden');
  }

  function hideLoading() {
    el('loading-overlay').classList.add('hidden');
  }

  var bannerTimer = null;
  function showBanner(msg, kind) {
    var b = el('global-banner');
    b.className = 'banner banner-' + (kind || 'ok');
    b.textContent = msg;
    b.classList.remove('hidden');
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () {
      b.classList.add('hidden');
    }, 6000);
  }

  function formatDateTime(iso) {
    if (!iso) return '-';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  // Native HTTP wrapper (no CORS issues)
  function nativeRequest(method, url, token, bodyObj) {
    return new Promise(function (resolve) {
      var reqId = nextId('http');
      var bodyStr = bodyObj !== undefined && bodyObj !== null ? JSON.stringify(bodyObj) : '';
      if (hasBridge && IMABridge.nativeHttp) {
        state.httpCallbacks[reqId] = resolve;
        IMABridge.nativeHttp(reqId, method, url, token || '', bodyStr);
      } else {
        var headers = { Accept: 'application/json' };
        if (token) headers.Authorization = 'Bearer ' + token;
        if (bodyStr) headers['Content-Type'] = 'application/json';
        fetch(url, { method: method, headers: headers, body: bodyStr || undefined })
          .then(function (r) {
            return r.text().then(function (t) {
              resolve({ ok: r.ok, status: r.status, body: t, error: '' });
            });
          })
          .catch(function (err) {
            resolve({ ok: false, status: 0, body: '', error: err && err.message ? err.message : 'Erro de rede' });
          });
      }
    });
  }

  window.__onNativeHttp = function (reqId, res) {
    var fn = state.httpCallbacks[reqId];
    if (fn) {
      delete state.httpCallbacks[reqId];
      fn(res);
    }
  };

  window.__onPhotoResult = function (cbId, res) {
    var fn = state.photoCallbacks[cbId];
    if (fn) {
      delete state.photoCallbacks[cbId];
      fn(res);
    }
  };

  window.__onLocationResult = function (cbId, res) {
    var fn = state.locCallbacks[cbId];
    if (fn) {
      delete state.locCallbacks[cbId];
      fn(res);
    }
  };

  window.__onSyncComplete = function (reqId, summary) {
    state.isSyncing = false;
    refreshDeviceState();
    renderQueueTab();
    var fn = state.pendingSyncCallbacks[reqId];
    if (fn) {
      delete state.pendingSyncCallbacks[reqId];
      fn(summary);
    } else if (summary) {
      if (summary.authExpired) {
        showBanner('Sessão expirada. Faça login novamente para enviar a fila pendente.', 'err');
      } else if ((summary.syncedActivities || 0) + (summary.syncedWorkOrders || 0) > 0) {
        var total = (summary.syncedActivities || 0) + (summary.syncedWorkOrders || 0);
        var parts = [];
        if (summary.lastOrderNumber) parts.push('OS ' + summary.lastOrderNumber);
        if (summary.lastReportCode) parts.push('Relatório ' + summary.lastReportCode);
        var extra = parts.length ? ' (' + parts.join(' · ') + ')' : '';
        showBanner('Sincronizado automaticamente: ' + total + ' item(ns) enviado(s)!' + extra, 'ok');
        fetchOfflineBundle(true);
      } else if (summary.failed > 0) {
        showBanner(summary.failed + ' item(ns) com erro na fila. Verifique a aba Fila.', 'warn');
      }
    }
  };

  window.__onNetworkChange = function (isOnline) {
    var wasOffline = !state.online;
    state.online = !!isOnline;
    updateConnectionBadge();
    if (state.online && wasOffline && state.token) {
      var st = getBridgeState();
      if ((st.pendingCount || 0) + (st.pendingWoCount || 0) > 0) {
        showBanner('Conexão restabelecida! Sincronizando registros pendentes...', 'ok');
        // Small settle delay so DHCP/DNS finishes initializing after radio reconnect
        setTimeout(function () {
          if (state.online && state.token && !state.isSyncing) triggerSync(false);
        }, 2500);
      } else {
        setTimeout(function () {
          if (state.online && state.token) fetchOfflineBundle(true);
        }, 2500);
      }
    }
  };

  window.__handleBack = function () {
    if (!el('tag-search-results').classList.contains('hidden')) {
      el('tag-search-results').classList.add('hidden');
      return true;
    }
    if (state.activeTab !== 'checklist' && !el('app-screen').classList.contains('hidden')) {
      switchTab('checklist');
      return true;
    }
    return false;
  };

  function getBridgeState() {
    if (hasBridge && IMABridge.getDeviceState) {
      try { return JSON.parse(IMABridge.getDeviceState() || '{}'); } catch (e) {}
    }
    return {
      online: navigator.onLine,
      serverUrl: localStorage.getItem('ima_server') || state.serverUrl,
      token: localStorage.getItem('ima_token') || '',
      userJson: localStorage.getItem('ima_user') || '',
      lastSyncAt: '',
      bundleGeneratedAt: '',
      pendingCount: 0,
      pendingWoCount: 0,
      syncedCount: 0,
      errorCount: 0,
      appVersion: '1.0.2'
    };
  }

  function refreshDeviceState() {
    var st = getBridgeState();
    state.online = !!st.online;
    state.serverUrl = normalizeUrl(st.serverUrl || state.serverUrl);
    state.token = st.token || '';
    state.lastSyncAt = st.lastSyncAt || '';
    state.bundleGeneratedAt = st.bundleGeneratedAt || '';
    if (st.userJson) {
      try { state.user = JSON.parse(st.userJson); } catch (e) { state.user = null; }
    } else {
      state.user = null;
    }
    var pendingTotal = (st.pendingCount || 0) + (st.pendingWoCount || 0);
    var topBadge = el('top-pending-badge');
    var navPill = el('nav-pending-pill');
    if (pendingTotal > 0) {
      topBadge.textContent = String(pendingTotal);
      topBadge.classList.remove('hidden');
      navPill.textContent = String(pendingTotal);
      navPill.classList.remove('hidden');
    } else {
      topBadge.classList.add('hidden');
      navPill.classList.add('hidden');
    }
    el('q-pending-count').textContent = String(pendingTotal);
    el('q-synced-count').textContent = String(st.syncedCount || 0);
    el('q-error-count').textContent = String(st.errorCount || 0);
    if (state.lastSyncAt) {
      var ts = Number(state.lastSyncAt);
      var lbl = isNaN(ts) ? state.lastSyncAt : new Date(ts).toLocaleString('pt-BR');
      el('last-sync-info').textContent = 'Último envio concluído: ' + lbl;
    } else {
      el('last-sync-info').textContent = 'Nenhum envio registrado ainda.';
    }
    el('login-version').textContent = st.appVersion || '1.0.2';
    updateConnectionBadge();
  }

  function updateConnectionBadge() {
    var pill = el('conn-pill');
    if (state.online) {
      pill.textContent = '● ONLINE';
      pill.className = 'pill pill-online';
    } else {
      pill.textContent = '○ OFFLINE';
      pill.className = 'pill pill-offline';
    }
  }

  function loadStoredBundle() {
    var raw = '';
    if (hasBridge && IMABridge.loadBundle) {
      raw = IMABridge.loadBundle() || '';
    } else {
      raw = localStorage.getItem('ima_bundle') || '';
    }
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        state.bundle = {
          clients: parsed.clients || [],
          units: parsed.units || [],
          areas: parsed.areas || [],
          tags: parsed.tags || [],
          equipments: parsed.equipments || [],
          forms: parsed.forms || [],
          workOrders: parsed.workOrders || []
        };
      } catch (e) {}
    }
    updateBundleStats();
  }

  function updateBundleStats() {
    var b = state.bundle;
    if (!b.clients.length && !b.tags.length) {
      el('bundle-stats').textContent = 'Nenhuma base baixada. Conecte-se à internet e toque em Atualizar.';
      return;
    }
    var dateTxt = state.bundleGeneratedAt ? formatDateTime(state.bundleGeneratedAt) : 'agora';
    el('bundle-stats').textContent =
      b.clients.length + ' clientes • ' +
      b.units.length + ' unidades • ' +
      b.tags.length + ' TAGs • ' +
      b.equipments.length + ' equipamentos • ' +
      b.forms.length + ' formulários (atualizado: ' + dateTxt + ')';
  }

  function parseJsonSafe(str) {
    try { return JSON.parse(str || '{}'); } catch (e) { return {}; }
  }

  function testServerConnection(url, statusEl) {
    var base = normalizeUrl(url);
    if (!base || (base.indexOf('http://') !== 0 && base.indexOf('https://') !== 0)) {
      statusEl.textContent = 'Informe uma URL válida começando com http:// ou https://';
      statusEl.style.color = '#B91C1C';
      return;
    }
    statusEl.textContent = 'Testando ' + base + '/api/health ...';
    statusEl.style.color = '#475569';
    nativeRequest('GET', base + '/api/health', '', null).then(function (resp) {
      if (resp.ok) {
        statusEl.textContent = '✓ Conectado ao servidor Proflux/IMA!';
        statusEl.style.color = '#15803D';
      } else if (resp.status === 0) {
        statusEl.textContent = '✗ Sem resposta do servidor (' + (resp.error || 'verifique Wi-Fi / URL') + ')';
        statusEl.style.color = '#B91C1C';
      } else {
        statusEl.textContent = '✗ Servidor retornou HTTP ' + resp.status;
        statusEl.style.color = '#B91C1C';
      }
    });
  }

  function fetchOfflineBundle(silent) {
    if (!state.token) return Promise.resolve(false);
    if (!silent) showLoading('Baixando clientes, TAGs e checklists...');
    return nativeRequest('GET', state.serverUrl + '/api/field/offline-bundle', state.token, null).then(function (resp) {
      if (!silent) hideLoading();
      if (resp.status === 401) {
        showBanner('Sessão expirada. Entre novamente.', 'err');
        return false;
      }
      if (!resp.ok) {
        if (!silent) showBanner('Falha ao baixar base offline (HTTP ' + resp.status + ').', 'warn');
        return false;
      }
      var parsed = parseJsonSafe(resp.body);
      var genAt = parsed.generatedAt || new Date().toISOString();
      if (hasBridge && IMABridge.saveBundle) {
        IMABridge.saveBundle(resp.body, genAt);
      } else {
        localStorage.setItem('ima_bundle', resp.body);
      }
      state.bundleGeneratedAt = genAt;
      state.bundle = {
        clients: parsed.clients || [],
        units: parsed.units || [],
        areas: parsed.areas || [],
        tags: parsed.tags || [],
        equipments: parsed.equipments || [],
        forms: parsed.forms || [],
        workOrders: parsed.workOrders || []
      };
      updateBundleStats();
      populateHierarchy('sel', true);
      populateHierarchy('wo', false);
      renderDynamicForm();
      renderAssetLookup('');
      if (!silent) showBanner('Base offline atualizada! ' + state.bundle.tags.length + ' TAGs prontas para uso sem internet.', 'ok');
      return true;
    });
  }

  // LOGIN
  function doLogin() {
    var email = el('login-email').value.trim();
    var password = el('login-password').value;
    var serverUrl = normalizeUrl(el('login-server-url').value || state.serverUrl);
    var errEl = el('login-error');
    errEl.classList.add('hidden');

    if (!email || !password) {
      errEl.textContent = 'Informe e-mail e senha.';
      errEl.classList.remove('hidden');
      return;
    }
    if (!serverUrl || (serverUrl.indexOf('http://') !== 0 && serverUrl.indexOf('https://') !== 0)) {
      errEl.textContent = 'Configure um endereço de API válido (http:// ou https://).';
      errEl.classList.remove('hidden');
      el('login-server-box').classList.remove('hidden');
      return;
    }

    showLoading('Autenticando...');
    nativeRequest('POST', serverUrl + '/api/auth/login', '', { email: email, password: password }).then(function (resp) {
      hideLoading();
      if (!resp.ok) {
        var errData = parseJsonSafe(resp.body);
        var msg = errData.error || (resp.status === 0 ? 'Sem conexão com o servidor ' + serverUrl : 'Credenciais inválidas (HTTP ' + resp.status + ')');
        errEl.textContent = msg;
        errEl.classList.remove('hidden');
        return;
      }
      var data = parseJsonSafe(resp.body);
      if (!data.token || !data.user) {
        errEl.textContent = 'Resposta inválida do servidor.';
        errEl.classList.remove('hidden');
        return;
      }
      state.serverUrl = serverUrl;
      state.token = data.token;
      state.user = data.user;
      if (hasBridge && IMABridge.saveSession) {
        IMABridge.saveSession(serverUrl, data.token, JSON.stringify(data.user));
      } else {
        localStorage.setItem('ima_server', serverUrl);
        localStorage.setItem('ima_token', data.token);
        localStorage.setItem('ima_user', JSON.stringify(data.user));
      }
      enterApp();
      fetchOfflineBundle(false).then(function () {
        var st = getBridgeState();
        if ((st.pendingCount || 0) + (st.pendingWoCount || 0) > 0) {
          triggerSync(false);
        }
      });
    });
  }

  function enterApp() {
    el('login-screen').classList.add('hidden');
    el('app-screen').classList.remove('hidden');
    el('topbar-user').textContent = state.user ? (state.user.name || state.user.email) : 'Operador';
    el('cfg-server-url').value = state.serverUrl;
    refreshDeviceState();
    loadStoredBundle();
    populateHierarchy('sel', false);
    populateHierarchy('wo', false);
    renderActivityTypes();
    renderDynamicForm();
    renderAssetLookup('');
    renderQueueTab();
    initSignaturePad();
    initClientSignaturePad();
  }

  // TABS
  function switchTab(tab) {
    state.activeTab = tab;
    ['checklist', 'queue', 'assets'].forEach(function (t) {
      el('tab-' + t).classList.toggle('hidden', t !== tab);
    });
    var btns = document.querySelectorAll('.nav-btn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-tab') === tab);
    }
    if (tab === 'queue') {
      refreshDeviceState();
      renderQueueTab();
    } else if (tab === 'assets') {
      updateBundleStats();
      el('cfg-server-url').value = state.serverUrl;
    }
    window.scrollTo(0, 0);
  }

  // CASCADING HIERARCHY
  function fillSelect(selectEl, items, placeholder, labelFn, preserveVal) {
    var prev = preserveVal ? selectEl.value : '';
    var html = '<option value="">' + esc(placeholder) + '</option>';
    for (var i = 0; i < items.length; i++) {
      html += '<option value="' + esc(items[i].id) + '">' + esc(labelFn(items[i])) + '</option>';
    }
    selectEl.innerHTML = html;
    if (prev && items.some(function (it) { return it.id === prev; })) {
      selectEl.value = prev;
    }
  }

  function populateHierarchy(prefix, preserve) {
    var b = state.bundle;
    var cEl = el(prefix + '-client');
    var uEl = el(prefix + '-unit');
    var aEl = el(prefix + '-area');
    var tEl = el(prefix + '-tag');
    var eEl = el(prefix + '-equipment');

    fillSelect(cEl, b.clients, 'Selecione o cliente...', function (c) { return c.tradeName || c.legalName || c.id; }, preserve);
    var cid = cEl.value;
    var units = cid ? b.units.filter(function (u) { return u.clientId === cid; }) : [];
    fillSelect(uEl, units, cid ? 'Selecione a unidade...' : 'Escolha o cliente primeiro', function (u) { return u.name + (u.state ? ' (' + u.state + ')' : ''); }, preserve);

    var uid = uEl.value;
    var areas = uid ? b.areas.filter(function (a) { return a.unitId === uid; }) : [];
    fillSelect(aEl, areas, uid ? 'Selecione a área...' : 'Escolha a unidade primeiro', function (a) { return a.name; }, preserve);

    var aid = aEl.value;
    var tags = aid ? b.tags.filter(function (t) { return t.areaId === aid; }) : [];
    fillSelect(tEl, tags, aid ? 'Selecione a TAG...' : 'Escolha a área primeiro', function (t) { return t.code + (t.conveyorName ? ' — ' + t.conveyorName : ''); }, preserve);

    var tid = tEl.value;
    var eqs = tid ? b.equipments.filter(function (e) { return e.tagId === tid; }) : [];
    fillSelect(eEl, eqs, tid ? (prefix === 'wo' ? 'Opcional / Todos' : 'Selecione o equipamento...') : 'Escolha a TAG primeiro', function (e) {
      return (e.equipmentType || 'Equip.') + ' • ' + e.model + (e.scraperPosition ? ' (' + e.scraperPosition + ')' : '');
    }, preserve);

    if (prefix === 'sel') {
      updateSelectedEquipmentInfo();
      populateWorkOrderOptions();
    }
  }

  function updateSelectedEquipmentInfo() {
    var eid = el('sel-equipment').value;
    var box = el('selected-eq-info');
    if (!eid) {
      box.classList.add('hidden');
      return;
    }
    var eq = state.bundle.equipments.find(function (x) { return x.id === eid; });
    if (!eq) {
      box.classList.add('hidden');
      return;
    }
    var rem = eq.currentRemainingPercent !== null && eq.currentRemainingPercent !== undefined ? eq.currentRemainingPercent + '%' : '-';
    box.textContent =
      (eq.manufacturer || 'IMA') + ' • Lâmina: ' + (eq.bladeModel || eq.model || '-') +
      ' (' + (eq.bladeQuantity || 1) + 'x) • Últ. condição: ' + rem +
      ' • Material: ' + (eq.bladeMaterial || '-');
    box.classList.remove('hidden');

    el('rep-model').value = eq.bladeModel || eq.model || '';
    el('rep-material').value = eq.bladeMaterial || '';
    el('rep-manufacturer').value = eq.manufacturer || 'IMA';
    el('rep-qty').value = String(eq.bladeQuantity || 1);
  }

  function populateWorkOrderOptions() {
    var cid = el('sel-client').value;
    var uid = el('sel-unit').value;
    var tid = el('sel-tag').value;
    var eid = el('sel-equipment').value;
    var openWos = (state.bundle.workOrders || []).filter(function (w) {
      if (w.status === 'CONCLUIDA' || w.status === 'CANCELADA') return false;
      if (cid && w.clientId !== cid) return false;
      if (uid && w.unitId !== uid) return false;
      if (tid && w.tagId !== tid) return false;
      if (eid && w.equipmentId && w.equipmentId !== eid) return false;
      return true;
    });
    fillSelect(el('sel-wo'), openWos, 'Selecione uma OS aberta...', function (w) {
      return (w.orderNumber || 'OS') + ' — ' + String(w.description || '').slice(0, 40);
    }, true);
  }

  // QUICK TAG SEARCH
  function handleTagSearch(query) {
    var resEl = el('tag-search-results');
    var q = String(query || '').trim().toLowerCase();
    if (q.length < 1) {
      resEl.classList.add('hidden');
      return;
    }
    var matches = state.bundle.tags.filter(function (t) {
      return (t.code || '').toLowerCase().indexOf(q) !== -1 || (t.conveyorName || '').toLowerCase().indexOf(q) !== -1;
    }).slice(0, 20);
    if (!matches.length) {
      resEl.innerHTML = '<div class="search-item"><span>Nenhuma TAG encontrada para "' + esc(query) + '".</span></div>';
      resEl.classList.remove('hidden');
      return;
    }
    var html = '';
    for (var i = 0; i < matches.length; i++) {
      var t = matches[i];
      var c = state.bundle.clients.find(function (x) { return x.id === t.clientId; });
      var u = state.bundle.units.find(function (x) { return x.id === t.unitId; });
      html += '<div class="search-item" data-tag-id="' + esc(t.id) + '">'
        + '<strong>' + esc(t.code) + (t.conveyorName ? ' — ' + esc(t.conveyorName) : '') + '</strong>'
        + '<span>' + esc(c ? c.tradeName : '') + ' • ' + esc(u ? u.name : '') + '</span>'
        + '</div>';
    }
    resEl.innerHTML = html;
    resEl.classList.remove('hidden');
  }

  function applyQuickTag(tagId) {
    var t = state.bundle.tags.find(function (x) { return x.id === tagId; });
    if (!t) return;
    el('sel-client').value = t.clientId;
    populateHierarchy('sel', true);
    el('sel-unit').value = t.unitId;
    populateHierarchy('sel', true);
    el('sel-area').value = t.areaId;
    populateHierarchy('sel', true);
    el('sel-tag').value = t.id;
    populateHierarchy('sel', true);
    var firstEq = state.bundle.equipments.find(function (e) { return e.tagId === t.id; });
    if (firstEq) {
      el('sel-equipment').value = firstEq.id;
      updateSelectedEquipmentInfo();
      populateWorkOrderOptions();
    }
    el('tag-search').value = '';
    el('tag-search-results').classList.add('hidden');
    toast('TAG ' + t.code + ' selecionada!');
  }

  // ACTIVITY TYPE CHIPS
  function renderActivityTypes() {
    var html = '';
    for (var i = 0; i < ACTIVITY_TYPES.length; i++) {
      var at = ACTIVITY_TYPES[i];
      html += '<button type="button" class="type-btn ' + (state.activityType === at.value ? 'active' : '') + '" data-type="' + esc(at.value) + '">' + esc(at.label) + '</button>';
    }
    el('activity-type-grid').innerHTML = html;
    var isRep = state.activityType === 'SUBSTITUICAO_LAMINA' || state.activityType === 'TROCA_COMPONENTE';
    el('replacement-box').classList.toggle('hidden', !isRep);
  }

  // CONDITION %
  function updateConditionUI() {
    var badge = el('condition-badge');
    var btns = document.querySelectorAll('.pct-btn');
    for (var i = 0; i < btns.length; i++) {
      var val = btns[i].getAttribute('data-pct');
      var active = (val === 'na' && state.remainingPct === null) || (state.remainingPct !== null && Number(val) === state.remainingPct);
      btns[i].classList.toggle('active', active);
    }
    if (state.remainingPct === null) {
      badge.textContent = 'N/A • Não informar';
      badge.className = 'cond-pill cond-gray';
      return;
    }
    var wear = Math.max(0, Math.min(100, 100 - state.remainingPct));
    el('range-condition').value = String(state.remainingPct);
    if (state.remainingPct >= 60) {
      badge.textContent = 'Desgaste ' + wear + '% • Reman. ' + state.remainingPct + '% (OK)';
      badge.className = 'cond-pill cond-green';
    } else if (state.remainingPct >= 40) {
      badge.textContent = 'Desgaste ' + wear + '% • Reman. ' + state.remainingPct + '% (ATENÇÃO)';
      badge.className = 'cond-pill cond-amber';
    } else {
      badge.textContent = 'Desgaste ' + wear + '% • Reman. ' + state.remainingPct + '% (CRÍTICO)';
      badge.className = 'cond-pill cond-red';
    }
  }

  // DYNAMIC VERSIONED FORM
  function getActiveTemplate() {
    var forms = state.bundle.forms || [];
    for (var i = 0; i < forms.length; i++) {
      if (forms[i].activityType === state.activityType && forms[i].active !== false) {
        return forms[i];
      }
    }
    return null;
  }

  function isFieldVisible(field, responses) {
    if (!field.conditionalOn) return true;
    var cond = field.conditionalOn;
    var cur = responses[cond.fieldKey];
    if (cur === undefined || cur === null || cur === '') return false;
    switch (cond.operator) {
      case 'eq': return String(cur).toLowerCase() === String(cond.value).toLowerCase();
      case 'neq': return String(cur).toLowerCase() !== String(cond.value).toLowerCase();
      case 'gt': return Number(cur) > Number(cond.value);
      case 'lt': return Number(cur) < Number(cond.value);
      case 'in':
        if (Array.isArray(cond.value)) {
          return cond.value.map(function (v) { return String(v).toLowerCase(); }).indexOf(String(cur).toLowerCase()) !== -1;
        }
        return String(cond.value).toLowerCase().indexOf(String(cur).toLowerCase()) !== -1;
      default: return true;
    }
  }

  var DUPLICATED_FIELD_KEYS = {
    condicao_remanescente: true,
    espessura_medida_mm: true,
    condicao_lamina_retirada: true
  };
  var MAX_PHOTOS_PER_CHECKLIST = 12;

  function renderDynamicForm() {
    var tpl = getActiveTemplate();
    var box = el('dynamic-form-box');
    var container = el('dynamic-form-fields');
    if (!tpl || !tpl.fields || !tpl.fields.length) {
      box.classList.add('hidden');
      container.innerHTML = '';
      return;
    }
    el('dynamic-form-title').textContent = 'Checklist: ' + tpl.name + ' (v' + (tpl.activeVersion || 1) + ')';
    var html = '';
    for (var i = 0; i < tpl.fields.length; i++) {
      var f = tpl.fields[i];
      // Photos, signature, condition % and thickness have dedicated native sections above/below
      if (f.type === 'PHOTO' || f.type === 'SIGNATURE' || f.type === 'ATTACHMENT' || DUPLICATED_FIELD_KEYS[f.key]) continue;
      if (!isFieldVisible(f, state.formResponses)) continue;
      var val = state.formResponses[f.key];
      var reqMark = f.required ? ' *' : '';
      var unitMark = f.unit ? ' (' + f.unit + ')' : '';
      html += '<div class="field-group">';
      html += '<label class="field-label">' + esc(f.label + unitMark + reqMark) + '</label>';

      if (f.type === 'TEXTAREA') {
        html += '<textarea class="textarea" data-fkey="' + esc(f.key) + '" rows="2">' + esc(val || '') + '</textarea>';
      } else if (f.type === 'NUMBER' || f.type === 'PERCENTAGE') {
        html += '<input class="input" type="number" step="0.1" inputmode="decimal" data-fkey="' + esc(f.key) + '" data-fnum="1" value="' + esc(val !== undefined && val !== null ? val : '') + '" />';
      } else if (f.type === 'DATE') {
        html += '<input class="input" type="date" data-fkey="' + esc(f.key) + '" value="' + esc(val || '') + '" />';
      } else if (f.type === 'BOOLEAN') {
        var isTrue = val === true || val === 'true';
        var isFalse = val === false || val === 'false';
        html += '<div class="bool-row">'
          + '<button type="button" class="bool-btn ' + (isTrue ? 'active' : '') + '" data-bkey="' + esc(f.key) + '" data-bval="true">Sim</button>'
          + '<button type="button" class="bool-btn ' + (isFalse ? 'active' : '') + '" data-bkey="' + esc(f.key) + '" data-bval="false">Não</button>'
          + '</div>';
      } else if (f.type === 'SINGLE_SELECT' || f.type === 'SELECT_LIST') {
        html += '<select class="select" data-fkey="' + esc(f.key) + '"><option value="">Selecione...</option>';
        var opts = f.options || [];
        for (var o = 0; o < opts.length; o++) {
          var sel = String(val || '') === opts[o] ? ' selected' : '';
          html += '<option value="' + esc(opts[o]) + '"' + sel + '>' + esc(opts[o]) + '</option>';
        }
        html += '</select>';
      } else if (f.type === 'MULTI_SELECT') {
        var arr = Array.isArray(val) ? val : [];
        html += '<div class="multi-grid">';
        var mopts = f.options || [];
        for (var mo = 0; mo < mopts.length; mo++) {
          var act = arr.indexOf(mopts[mo]) !== -1 ? 'active' : '';
          html += '<button type="button" class="multi-chip ' + act + '" data-mkey="' + esc(f.key) + '" data-mval="' + esc(mopts[mo]) + '">' + esc(mopts[mo]) + '</button>';
        }
        html += '</div>';
      } else {
        html += '<input class="input" type="text" data-fkey="' + esc(f.key) + '" value="' + esc(val || '') + '" />';
      }
      html += '</div>';
    }
    if (!html) {
      box.classList.add('hidden');
      container.innerHTML = '';
    } else {
      container.innerHTML = html;
      box.classList.remove('hidden');
    }
  }

  // PHOTOS
  function stageLabel(s) {
    if (s === 'BEFORE') return 'ANTES';
    if (s === 'AFTER') return 'DEPOIS';
    if (s === 'SAFETY_DOC') return 'SMS';
    return 'GERAL';
  }

  function renderPhotos() {
    el('photo-count').textContent = String(state.photos.length);
    var cBefore = 0, cAfter = 0, cSms = 0;
    for (var c = 0; c < state.photos.length; c++) {
      if (state.photos[c].photoStage === 'BEFORE') cBefore++;
      else if (state.photos[c].photoStage === 'AFTER') cAfter++;
      else if (state.photos[c].photoStage === 'SAFETY_DOC') cSms++;
    }
    if (el('cnt-before')) el('cnt-before').textContent = String(cBefore);
    if (el('cnt-after')) el('cnt-after').textContent = String(cAfter);
    if (el('cnt-sms')) el('cnt-sms').textContent = String(cSms);

    var sBtns = document.querySelectorAll('.stage-btn[data-stage]');
    for (var s = 0; s < sBtns.length; s++) {
      sBtns[s].classList.toggle('active', sBtns[s].getAttribute('data-stage') === state.photoStage);
    }

    if (!state.photos.length) {
      el('photo-list').innerHTML = '';
      return;
    }
    var html = '';
    for (var i = 0; i < state.photos.length; i++) {
      var p = state.photos[i];
      var kb = p.sizeBytes ? Math.max(1, Math.round(p.sizeBytes / 1024)) + ' KB' : '';
      html += '<div class="photo-card">'
        + '<img class="photo-thumb" src="' + esc(p.thumbDataUrl) + '" alt="Foto" />'
        + '<span class="photo-stage-tag">' + stageLabel(p.photoStage) + '</span>'
        + '<button type="button" class="photo-del" data-pidx="' + i + '">×</button>'
        + '<input class="photo-caption" type="text" data-cap-idx="' + i + '" placeholder="Legenda opcional..." value="' + esc(p.caption || '') + '" />'
        + (kb ? '<div class="photo-size">' + esc(kb) + ' • salva no aparelho</div>' : '')
        + '</div>';
    }
    el('photo-list').innerHTML = html;
  }

  function requestPhoto(source) {
    if (!hasBridge) {
      toast('Câmera nativa disponível no aplicativo Android instalado.');
      return;
    }
    if (state.photos.length >= MAX_PHOTOS_PER_CHECKLIST) {
      showBanner('Limite de ' + MAX_PHOTOS_PER_CHECKLIST + ' fotos por checklist atingido (para envio estável em rede móvel).', 'warn');
      return;
    }
    var cbId = nextId('photo');
    var activeStage = state.photoStage;
    state.photoCallbacks[cbId] = function (res) {
      if (res && res.ok && res.photo) {
        res.photo.caption = '';
        res.photo.photoStage = activeStage;
        state.photos.push(res.photo);
        renderPhotos();
        vibrate(25);
        toast('Foto [' + stageLabel(activeStage) + '] anexada!');
      } else if (res && res.error && res.error.indexOf('cancelada') === -1) {
        showBanner(res.error, 'warn');
      }
    };
    if (source === 'camera') IMABridge.capturePhoto(cbId);
    else IMABridge.pickPhoto(cbId);
  }

  // GPS
  function requestGps() {
    if (!hasBridge) {
      toast('GPS nativo disponível no APK Android.');
      return;
    }
    el('gps-label').textContent = 'Obtendo coordenadas...';
    var cbId = nextId('gps');
    state.locCallbacks[cbId] = function (res) {
      if (res && res.ok) {
        state.gps = { latitude: Number(res.latitude), longitude: Number(res.longitude) };
        el('gps-label').textContent = state.gps.latitude.toFixed(5) + ', ' + state.gps.longitude.toFixed(5);
        el('btn-gps-clear').classList.remove('hidden');
        toast('GPS capturado!');
      } else {
        el('gps-label').textContent = (res && res.error) ? res.error : 'Não capturado';
      }
    };
    IMABridge.requestLocation(cbId);
  }

  // SIGNATURE PAD
  var sigInitialized = false;
  var sigDrawing = false;
  var sigCtx = null;

  function initSignaturePad() {
    if (sigInitialized) return;
    var canvas = el('sig-canvas');
    if (!canvas) return;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(260, Math.round(rect.width || window.innerWidth - 52));
    var h = 150;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    sigCtx = canvas.getContext('2d');
    sigCtx.scale(dpr, dpr);
    sigCtx.fillStyle = '#FFFFFF';
    sigCtx.fillRect(0, 0, w, h);
    sigCtx.strokeStyle = '#041F3E';
    sigCtx.lineWidth = 2.4;
    sigCtx.lineCap = 'round';
    sigCtx.lineJoin = 'round';

    function getPos(evt) {
      var r = canvas.getBoundingClientRect();
      var touch = evt.touches && evt.touches[0] ? evt.touches[0] : (evt.changedTouches && evt.changedTouches[0] ? evt.changedTouches[0] : evt);
      return { x: touch.clientX - r.left, y: touch.clientY - r.top };
    }

    function start(evt) {
      evt.preventDefault();
      sigDrawing = true;
      var p = getPos(evt);
      sigCtx.beginPath();
      sigCtx.moveTo(p.x, p.y);
      state.hasSignature = true;
      el('sig-placeholder').classList.add('hidden');
    }

    function move(evt) {
      if (!sigDrawing) return;
      evt.preventDefault();
      var p = getPos(evt);
      sigCtx.lineTo(p.x, p.y);
      sigCtx.stroke();
    }

    function end() { sigDrawing = false; }

    canvas.addEventListener('touchstart', start, { passive: false });
    canvas.addEventListener('touchmove', move, { passive: false });
    canvas.addEventListener('touchend', end);
    canvas.addEventListener('mousedown', start);
    canvas.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);
    sigInitialized = true;
  }

  function clearSignature() {
    var canvas = el('sig-canvas');
    if (!canvas || !sigCtx) return;
    sigCtx.save();
    sigCtx.setTransform(1, 0, 0, 1, 0, 0);
    sigCtx.fillStyle = '#FFFFFF';
    sigCtx.fillRect(0, 0, canvas.width, canvas.height);
    sigCtx.restore();
    state.hasSignature = false;
    el('sig-placeholder').classList.remove('hidden');
  }

  function getSignatureDataUrl() {
    if (!state.hasSignature) return null;
    try { return el('sig-canvas').toDataURL('image/png'); } catch (e) { return null; }
  }

  var clientSigInitialized = false;
  var clientSigDrawing = false;
  var clientSigCtx = null;

  function initClientSignaturePad() {
    if (clientSigInitialized) return;
    var canvas = el('client-sig-canvas');
    if (!canvas) return;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(260, Math.round(rect.width || window.innerWidth - 52));
    var h = 150;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    clientSigCtx = canvas.getContext('2d');
    clientSigCtx.scale(dpr, dpr);
    clientSigCtx.fillStyle = '#FFFFFF';
    clientSigCtx.fillRect(0, 0, w, h);
    clientSigCtx.strokeStyle = '#041F3E';
    clientSigCtx.lineWidth = 2.4;
    clientSigCtx.lineCap = 'round';
    clientSigCtx.lineJoin = 'round';

    function getPos(evt) {
      var r = canvas.getBoundingClientRect();
      var touch = evt.touches && evt.touches[0] ? evt.touches[0] : (evt.changedTouches && evt.changedTouches[0] ? evt.changedTouches[0] : evt);
      return { x: touch.clientX - r.left, y: touch.clientY - r.top };
    }
    function start(evt) {
      evt.preventDefault();
      clientSigDrawing = true;
      var p = getPos(evt);
      clientSigCtx.beginPath();
      clientSigCtx.moveTo(p.x, p.y);
      state.hasClientSignature = true;
      el('client-sig-placeholder').classList.add('hidden');
    }
    function move(evt) {
      if (!clientSigDrawing) return;
      evt.preventDefault();
      var p = getPos(evt);
      clientSigCtx.lineTo(p.x, p.y);
      clientSigCtx.stroke();
    }
    function end() { clientSigDrawing = false; }

    canvas.addEventListener('touchstart', start, { passive: false });
    canvas.addEventListener('touchmove', move, { passive: false });
    canvas.addEventListener('touchend', end);
    canvas.addEventListener('mousedown', start);
    canvas.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);
    clientSigInitialized = true;
  }

  function clearClientSignature() {
    var canvas = el('client-sig-canvas');
    if (!canvas || !clientSigCtx) return;
    clientSigCtx.save();
    clientSigCtx.setTransform(1, 0, 0, 1, 0, 0);
    clientSigCtx.fillStyle = '#FFFFFF';
    clientSigCtx.fillRect(0, 0, canvas.width, canvas.height);
    clientSigCtx.restore();
    state.hasClientSignature = false;
    el('client-sig-placeholder').classList.remove('hidden');
  }

  function getClientSignatureDataUrl() {
    if (!state.hasClientSignature) return null;
    try { return el('client-sig-canvas').toDataURL('image/png'); } catch (e) { return null; }
  }

  // SAVE CHECKLIST
  function saveChecklist() {
    var clientId = el('sel-client').value;
    var unitId = el('sel-unit').value;
    var areaId = el('sel-area').value;
    var tagId = el('sel-tag').value;
    var equipmentId = el('sel-equipment').value;

    if (!clientId || !unitId || !areaId || !tagId || !equipmentId) {
      showBanner('Selecione Cliente, Unidade, Área, TAG e Equipamento antes de salvar.', 'err');
      vibrate(80);
      return;
    }

    var selectedWoId = el('sel-wo').value || '';
    var newWoBoxOpen = !el('new-wo-box').classList.contains('hidden');
    var newWoDesc = el('inp-new-wo-desc').value.trim();
    if (!selectedWoId && !(newWoBoxOpen && newWoDesc.length >= 5)) {
      el('new-wo-box').classList.remove('hidden');
      showBanner('Obrigatório: selecione uma OS aberta ou preencha "+ Abrir Nova OS" (mín. 5 caracteres) para manter o histórico.', 'err');
      vibrate(80);
      return;
    }

    var isRep = state.activityType === 'SUBSTITUICAO_LAMINA' || state.activityType === 'TROCA_COMPONENTE';
    var statusReasonVal = el('inp-status-reason').value.trim() || (!selectedWoId ? newWoDesc : '');
    if ((state.equipmentStatusObserved === 'COM_RESTRICAO' || state.equipmentStatusObserved === 'PARALISADO') && !statusReasonVal) {
      showBanner('Informe o motivo da ' + (state.equipmentStatusObserved === 'PARALISADO' ? 'paralisação' : 'restrição') + ' para atualizar o Mapa de Operação.', 'err');
      vibrate(80);
      return;
    }
    var bladeReplacement = undefined;
    if (isRep) {
      var newModel = el('rep-model').value.trim();
      var newQty = Math.max(1, parseInt(el('rep-qty').value || '1', 10) || 1);
      if (!newModel) {
        showBanner('Informe o Novo Modelo da lâmina/componente para registrar a troca.', 'err');
        return;
      }
      var prevHrsRaw = el('rep-hours').value.trim();
      bladeReplacement = {
        failureMode: el('rep-reason').value || 'Desgaste normal (Preventiva)',
        operatingHoursAchieved: prevHrsRaw !== '' && !isNaN(Number(prevHrsRaw)) ? Number(prevHrsRaw) : null,
        newModel: newModel,
        newMaterial: el('rep-material').value.trim() || null,
        newManufacturer: el('rep-manufacturer').value.trim() || null,
        newQuantity: newQty
      };
    }

    // Validate required visible fields of active dynamic template (auto-sync duplicated dedicated fields first)
    var thickPreview = el('inp-thickness').value.trim();
    var syncedResponses = {};
    for (var rk in state.formResponses) {
      if (Object.prototype.hasOwnProperty.call(state.formResponses, rk)) {
        syncedResponses[rk] = state.formResponses[rk];
      }
    }
    if (state.remainingPct !== null) {
      syncedResponses.condicao_remanescente = state.remainingPct;
      if (isRep) syncedResponses.condicao_lamina_retirada = state.remainingPct;
    }
    if (thickPreview !== '' && !isNaN(Number(thickPreview))) {
      syncedResponses.espessura_medida_mm = Number(thickPreview);
    }

    var tpl = getActiveTemplate();
    if (tpl && tpl.fields) {
      for (var i = 0; i < tpl.fields.length; i++) {
        var f = tpl.fields[i];
        if (f.type === 'PHOTO' || f.type === 'SIGNATURE' || f.type === 'ATTACHMENT') continue;
        if (DUPLICATED_FIELD_KEYS[f.key]) continue;
        if (!f.required || !isFieldVisible(f, syncedResponses)) continue;
        var fv = syncedResponses[f.key];
        var empty = fv === undefined || fv === null || fv === '' || (Array.isArray(fv) && fv.length === 0);
        if (empty) {
          showBanner('Preencha o campo obrigatório: ' + f.label, 'err');
          return;
        }
      }
    }

    // Build measurements (always map espessura_mm numerically for Curva de Desgaste!)
    var measurements = {};
    var thickRaw = el('inp-thickness').value.trim();
    if (thickRaw !== '' && !isNaN(Number(thickRaw))) {
      measurements.espessura_mm = Number(thickRaw);
    } else if (state.formResponses.espessura_medida_mm !== undefined && state.formResponses.espessura_medida_mm !== '') {
      var n = Number(state.formResponses.espessura_medida_mm);
      if (!isNaN(n)) measurements.espessura_mm = n;
    }

    var hoursRaw = el('inp-hours').value.trim();
    var opHours = hoursRaw !== '' && !isNaN(Number(hoursRaw)) ? Number(hoursRaw) : null;

    var clientUuid = uuidV4();
    var finishedAt = new Date().toISOString();
    var mediaPayload = state.photos.map(function (p) {
      return {
        localFile: p.localFile,
        fileName: p.fileName,
        mimeType: p.mimeType || 'image/jpeg',
        category: 'PHOTO',
        photoStage: p.photoStage || 'GENERAL',
        caption: p.caption && p.caption.trim() ? p.caption.trim() : null
      };
    });

    var teamRaw = el('inp-team').value.trim();
    var teamArr = teamRaw ? teamRaw.split(',').map(function (s) { return s.trim(); }).filter(Boolean) : (state.user && state.user.name ? [state.user.name] : []);
    var partQtyRaw = parseInt(el('inp-part-qty').value || '1', 10);
    var nextSwapRaw = el('inp-next-swap').value.trim();

    var payload = {
      clientUuid: clientUuid,
      workOrderId: el('sel-wo').value || null,
      clientId: clientId,
      unitId: unitId,
      areaId: areaId,
      tagId: tagId,
      equipmentId: equipmentId,
      activityType: state.activityType,
      formTemplateId: tpl ? tpl.id : null,
      formVersion: tpl ? (tpl.activeVersion || 1) : null,
      startedAt: state.startedAt,
      finishedAt: finishedAt,
      latitude: state.gps ? state.gps.latitude : null,
      longitude: state.gps ? state.gps.longitude : null,
      technicalNotes: el('txt-notes').value.trim() || null,
      recommendations: el('txt-recs').value.trim() || null,
      measurements: measurements,
      formResponses: syncedResponses,
      remainingConditionPercent: state.remainingPct,
      wearPercent: state.remainingPct !== null ? Math.max(0, Math.min(100, 100 - state.remainingPct)) : null,
      operatingHoursAtEvent: opHours,
      beltConditionObserved: el('sel-belt-cond').value || null,
      beltDamageNotes: el('inp-belt-notes').value.trim() || null,
      equipmentStatusObserved: state.equipmentStatusObserved || 'OPERANDO_OK',
      statusReason: statusReasonVal || null,
      consultantName: el('inp-consultant').value.trim() || null,
      executorsTeam: teamArr,
      clientWorkOrderRef: el('inp-om-ref').value.trim() || null,
      workOrderType: el('sel-om-type').value || null,
      wearMaterialDescription: el('inp-material-desc').value.trim() || null,
      partQuantity: partQtyRaw >= 1 ? partQtyRaw : null,
      nextSwapDays: nextSwapRaw !== '' && parseInt(nextSwapRaw, 10) >= 1 ? Math.min(730, parseInt(nextSwapRaw, 10)) : null,
      areaResponsibleName: el('inp-area-resp').value.trim() || null,
      signatureDataUrl: getSignatureDataUrl(),
      clientSignatureDataUrl: getClientSignatureDataUrl(),
      status: 'CONCLUIDA',
      media: mediaPayload
    };
    if (bladeReplacement) payload.bladeReplacement = bladeReplacement;

    var tagObj = state.bundle.tags.find(function (t) { return t.id === tagId; });
    var eqObj = state.bundle.equipments.find(function (e) { return e.id === equipmentId; });
    var typeLabel = (ACTIVITY_TYPES.find(function (a) { return a.value === state.activityType; }) || {}).label || state.activityType;
    var title = typeLabel + ' • TAG ' + (tagObj ? tagObj.code : '');
    var subtitle = (eqObj ? eqObj.model : '') + (state.remainingPct !== null ? ' • ' + state.remainingPct + '%' : '');

    if (hasBridge && IMABridge.enqueueActivity) {
      var ok = IMABridge.enqueueActivity(clientUuid, JSON.stringify(payload), title, subtitle, mediaPayload.length);
      if (!ok) {
        showBanner('Erro ao gravar no banco offline do aparelho.', 'err');
        return;
      }
    }

    vibrate(45);
    resetChecklistFormKeepLocation();
    refreshDeviceState();
    renderQueueTab();

    if (state.online && state.token && hasBridge) {
      showBanner('Checklist salvo! Enviando automaticamente ao sistema...', 'ok');
      triggerSync(true);
    } else {
      showBanner('Checklist salvo OFFLINE no celular! Será enviado assim que houver sinal.', 'warn');
    }
  }

  function resetChecklistFormKeepLocation() {
    state.startedAt = new Date().toISOString();
    state.formResponses = {};
    state.photos = [];
    state.gps = null;
    state.remainingPct = 80;
    state.equipmentStatusObserved = 'OPERANDO_OK';
    state.photoStage = 'BEFORE';
    el('inp-status-reason').value = '';
    el('inp-om-ref').value = '';
    el('inp-material-desc').value = '';
    el('inp-part-qty').value = '1';
    el('inp-next-swap').value = '';
    updateOpStatusUI();
    el('inp-thickness').value = '';
    el('inp-hours').value = '';
    el('sel-belt-cond').value = '';
    el('inp-belt-notes').value = '';
    el('txt-notes').value = '';
    el('txt-recs').value = '';
    el('rep-hours').value = '';
    el('gps-label').textContent = 'Não capturado';
    el('btn-gps-clear').classList.add('hidden');
    el('sel-wo').value = '';
    el('inp-new-wo-desc').value = '';
    el('new-wo-box').classList.add('hidden');
    renderPhotos();
    updateConditionUI();
    renderDynamicForm();
    clearSignature();
    clearClientSignature();
    window.scrollTo(0, 0);
  }

  // SYNC
  function triggerSync(interactive) {
    if (!hasBridge || !IMABridge.syncPendingNow) {
      toast('Sincronização nativa ativa no APK Android.');
      return;
    }
    if (!state.online) {
      if (interactive) showBanner('Sem conexão no momento. Seus registros continuam seguros na Fila.', 'warn');
      return;
    }
    if (state.isSyncing) {
      // Safety watchdog: release stale lock after 90s so sync can never freeze permanently
      if (state.syncStartedAt && Date.now() - state.syncStartedAt > 90000) {
        state.isSyncing = false;
      } else {
        return;
      }
    }
    state.isSyncing = true;
    state.syncStartedAt = Date.now();
    var reqId = nextId('sync');
    state.pendingSyncCallbacks[reqId] = function (summary) {
      if (!summary) return;
      if (summary.authExpired) {
        showBanner('Sessão expirada. Saia e entre novamente para enviar os itens pendentes.', 'err');
      } else if (summary.networkError) {
        showBanner('Conexão instável. Os itens continuam pendentes para reenvio automático.', 'warn');
      } else {
        var sent = (summary.syncedActivities || 0) + (summary.syncedWorkOrders || 0);
        if (sent > 0 && summary.failed === 0) {
          var meta = [];
          if (summary.lastOrderNumber) meta.push('OS ' + summary.lastOrderNumber);
          if (summary.lastReportCode) meta.push('Relatório ' + summary.lastReportCode);
          var extra = meta.length ? ' (' + meta.join(' · ') + ')' : '';
          showBanner('✓ ' + sent + ' registro(s) atualizado(s) no sistema!' + extra, 'ok');
          // Refresh offline bundle quietly so equipment % and WOs stay current
          fetchOfflineBundle(true);
        } else if (summary.failed > 0) {
          showBanner(sent + ' enviado(s), ' + summary.failed + ' com erro. Veja os detalhes na aba Fila.', 'warn');
        } else if (interactive) {
          showBanner('Tudo já está sincronizado com o sistema!', 'ok');
        }
      }
    };
    IMABridge.syncPendingNow(reqId);
  }

  function renderQueueTab() {
    if (!hasBridge || !IMABridge.listQueues) return;
    var data = parseJsonSafe(IMABridge.listQueues());
    var acts = data.activities || [];
    var wos = data.workOrders || [];

    var actHtml = '';
    if (!acts.length) {
      actHtml = '<div class="hint-text">Nenhum checklist registrado ainda neste aparelho.</div>';
    } else {
      for (var i = 0; i < acts.length; i++) {
        var a = acts[i];
        var stLabel = a.syncStatus === 'SYNCED' ? 'ENVIADO' : (a.syncStatus === 'ERROR' ? 'ERRO' : 'PENDENTE');
        actHtml += '<div class="q-item">'
          + '<div class="q-top">'
          + '<div><div class="q-title">' + esc(a.summaryTitle || 'Checklist') + '</div>'
          + '<div class="q-sub">' + esc(a.summarySubtitle || '') + (a.photoCount ? ' • ' + a.photoCount + ' foto(s)' : '') + '</div></div>'
          + '<span class="q-status q-' + esc(a.syncStatus) + '">' + stLabel + '</span>'
          + '</div>'
          + (a.errorMessage ? '<div class="q-err">' + esc(a.errorMessage) + '</div>' : '')
          + '<div class="q-meta"><span>' + esc(formatDateTime(a.createdAt)) + (a.reportCode ? ' • ' + esc(a.reportCode) : '') + '</span>'
          + (a.syncStatus !== 'SYNCED' ? '<button type="button" class="chip" data-del-act="' + esc(a.clientUuid) + '">Excluir</button>' : '')
          + '</div></div>';
      }
    }
    el('queue-activities-list').innerHTML = actHtml;

    var woHtml = '';
    if (!wos.length) {
      woHtml = '<div class="hint-text">Nenhuma ordem de serviço aberta por este aparelho.</div>';
    } else {
      for (var j = 0; j < wos.length; j++) {
        var w = wos[j];
        var wst = w.syncStatus === 'SYNCED' ? 'ENVIADA' : (w.syncStatus === 'ERROR' ? 'ERRO' : 'PENDENTE');
        woHtml += '<div class="q-item">'
          + '<div class="q-top">'
          + '<div class="q-title">' + esc(w.summaryTitle || 'Nova OS') + '</div>'
          + '<span class="q-status q-' + esc(w.syncStatus) + '">' + wst + '</span>'
          + '</div>'
          + (w.errorMessage ? '<div class="q-err">' + esc(w.errorMessage) + '</div>' : '')
          + '<div class="q-meta"><span>' + esc(formatDateTime(w.createdAt)) + (w.orderNumber ? ' • ' + esc(w.orderNumber) : '') + '</span>'
          + (w.syncStatus !== 'SYNCED' ? '<button type="button" class="chip" data-del-wo="' + esc(w.localId) + '">Excluir</button>' : '')
          + '</div></div>';
      }
    }
    el('queue-wos-list').innerHTML = woHtml;
  }

  // CREATE WORK ORDER FROM FIELD
  function createWorkOrder() {
    var clientId = el('wo-client').value;
    var unitId = el('wo-unit').value;
    var areaId = el('wo-area').value;
    var tagId = el('wo-tag').value;
    var desc = el('wo-desc').value.trim();

    if (!clientId || !unitId || !areaId || !tagId) {
      showBanner('Selecione Cliente, Unidade, Área e TAG para abrir a OS.', 'err');
      return;
    }
    if (desc.length < 5) {
      showBanner('Descreva a demanda com pelo menos 5 caracteres.', 'err');
      return;
    }

    var payload = {
      clientId: clientId,
      unitId: unitId,
      areaId: areaId,
      tagId: tagId,
      equipmentId: el('wo-equipment').value || null,
      priority: el('wo-priority').value,
      activityType: el('wo-type').value,
      description: desc,
      status: 'ABERTA',
      openedFromField: true
    };
    var tagObj = state.bundle.tags.find(function (t) { return t.id === tagId; });
    var title = 'OS TAG ' + (tagObj ? tagObj.code : '') + ' (' + payload.priority + ')';
    var localId = uuidV4();

    if (hasBridge && IMABridge.enqueueWorkOrder) {
      IMABridge.enqueueWorkOrder(localId, JSON.stringify(payload), title);
    }
    el('wo-desc').value = '';
    vibrate(40);
    refreshDeviceState();
    renderQueueTab();

    if (state.online && state.token && hasBridge) {
      showBanner('OS registrada! Enviando ao sistema...', 'ok');
      triggerSync(true);
    } else {
      showBanner('OS salva OFFLINE! Será aberta automaticamente ao conectar.', 'warn');
    }
  }

  // OFFLINE ASSET LOOKUP
  function renderAssetLookup(query) {
    var q = String(query || '').trim().toLowerCase();
    var list = state.bundle.tags.filter(function (t) {
      if (!q) return true;
      return (t.code || '').toLowerCase().indexOf(q) !== -1 ||
        (t.conveyorName || '').toLowerCase().indexOf(q) !== -1 ||
        (t.transportedMaterial || '').toLowerCase().indexOf(q) !== -1;
    }).slice(0, 30);

    if (!list.length) {
      el('asset-lookup-list').innerHTML = '<div class="hint-text">Nenhum ativo encontrado.</div>';
      return;
    }
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      var c = state.bundle.clients.find(function (x) { return x.id === t.clientId; });
      var u = state.bundle.units.find(function (x) { return x.id === t.unitId; });
      var eqs = state.bundle.equipments.filter(function (e) { return e.tagId === t.id; });
      var eqSummary = eqs.map(function (e) {
        var rem = e.currentRemainingPercent !== null && e.currentRemainingPercent !== undefined ? e.currentRemainingPercent + '%' : '-';
        return e.model + ' (' + rem + ')';
      }).join(', ');
      html += '<div class="asset-item">'
        + '<strong>' + esc(t.code) + (t.conveyorName ? ' — ' + esc(t.conveyorName) : '') + '</strong>'
        + '<div class="asset-item-meta">' + esc(c ? c.tradeName : '') + ' • ' + esc(u ? u.name : '') + (t.beltWidthMm ? ' • ' + esc(t.beltWidthMm) + ' mm' : '') + '</div>'
        + (eqSummary ? '<div class="asset-item-meta">Equipamentos: ' + esc(eqSummary) + '</div>' : '')
        + '</div>';
    }
    el('asset-lookup-list').innerHTML = html;
  }

  function updateOpStatusUI() {
    var btns = document.querySelectorAll('.op-btn[data-op-status]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-op-status') === state.equipmentStatusObserved);
    }
    var needsReason = state.equipmentStatusObserved === 'COM_RESTRICAO' || state.equipmentStatusObserved === 'PARALISADO';
    el('op-reason-wrap').classList.toggle('hidden', !needsReason);
  }

  // EVENT WIRING
  function bindEvents() {
    el('btn-login').addEventListener('click', doLogin);
    el('btn-toggle-server').addEventListener('click', function () {
      el('login-server-box').classList.toggle('hidden');
    });
    el('btn-test-login-server').addEventListener('click', function () {
      testServerConnection(el('login-server-url').value, el('login-server-status'));
    });

    document.addEventListener('click', function (e) {
      var target = e.target;
      if (!target) return;

      // Server presets on login
      var preset = target.getAttribute && target.getAttribute('data-preset');
      if (preset) {
        el('login-server-url').value = preset;
        el('login-server-url').focus();
        return;
      }
      var cfgPreset = target.getAttribute && target.getAttribute('data-cfg-preset');
      if (cfgPreset) {
        el('cfg-server-url').value = cfgPreset;
        el('cfg-server-url').focus();
        return;
      }

      // Bottom nav
      var navBtn = target.closest ? target.closest('.nav-btn') : null;
      if (navBtn) {
        switchTab(navBtn.getAttribute('data-tab'));
        return;
      }

      // Quick TAG search result
      var sItem = target.closest ? target.closest('.search-item[data-tag-id]') : null;
      if (sItem) {
        applyQuickTag(sItem.getAttribute('data-tag-id'));
        return;
      }

      // Photo stage selector tabs
      var stBtn = target.closest ? target.closest('.stage-btn[data-stage]') : null;
      if (stBtn) {
        state.photoStage = stBtn.getAttribute('data-stage');
        renderPhotos();
        return;
      }

      // Quick next swap days chip
      var nd = target.getAttribute && target.getAttribute('data-next-days');
      if (nd) {
        el('inp-next-swap').value = nd;
        return;
      }

      // Operational Map status buttons
      var opBtn = target.closest ? target.closest('.op-btn[data-op-status]') : null;
      if (opBtn) {
        state.equipmentStatusObserved = opBtn.getAttribute('data-op-status');
        updateOpStatusUI();
        return;
      }

      // Quick status reason chips
      var rsn = target.getAttribute && target.getAttribute('data-reason');
      if (rsn) {
        el('inp-status-reason').value = rsn;
        return;
      }

      // Activity type chip
      var typeBtn = target.closest ? target.closest('.type-btn[data-type]') : null;
      if (typeBtn) {
        state.activityType = typeBtn.getAttribute('data-type');
        state.formResponses = {};
        renderActivityTypes();
        renderDynamicForm();
        return;
      }

      // Quick % buttons
      var pctBtn = target.closest ? target.closest('.pct-btn[data-pct]') : null;
      if (pctBtn) {
        var pv = pctBtn.getAttribute('data-pct');
        state.remainingPct = pv === 'na' ? null : Number(pv);
        updateConditionUI();
        return;
      }

      // Boolean field button
      var bBtn = target.closest ? target.closest('.bool-btn[data-bkey]') : null;
      if (bBtn) {
        state.formResponses[bBtn.getAttribute('data-bkey')] = bBtn.getAttribute('data-bval') === 'true';
        renderDynamicForm();
        return;
      }

      // Multi-select chip
      var mBtn = target.closest ? target.closest('.multi-chip[data-mkey]') : null;
      if (mBtn) {
        var mk = mBtn.getAttribute('data-mkey');
        var mv = mBtn.getAttribute('data-mval');
        var cur = Array.isArray(state.formResponses[mk]) ? state.formResponses[mk].slice() : [];
        var idx = cur.indexOf(mv);
        if (idx === -1) cur.push(mv);
        else cur.splice(idx, 1);
        state.formResponses[mk] = cur;
        renderDynamicForm();
        return;
      }

      // Remove photo
      var pDel = target.closest ? target.closest('.photo-del[data-pidx]') : null;
      if (pDel) {
        var pi = parseInt(pDel.getAttribute('data-pidx'), 10);
        var removed = state.photos.splice(pi, 1)[0];
        if (removed && removed.localFile && hasBridge && IMABridge.deleteMediaFile) {
          IMABridge.deleteMediaFile(removed.localFile);
        }
        renderPhotos();
        return;
      }

      // Delete queued items
      var delAct = target.getAttribute && target.getAttribute('data-del-act');
      if (delAct && hasBridge && IMABridge.deleteQueueItem) {
        IMABridge.deleteQueueItem(delAct);
        refreshDeviceState();
        renderQueueTab();
        return;
      }
      var delWo = target.getAttribute && target.getAttribute('data-del-wo');
      if (delWo && hasBridge && IMABridge.deleteWorkOrderQueueItem) {
        IMABridge.deleteWorkOrderQueueItem(delWo);
        refreshDeviceState();
        renderQueueTab();
        return;
      }
    });

    // Dynamic form input changes
    el('dynamic-form-fields').addEventListener('change', function (e) {
      var t = e.target;
      var k = t && t.getAttribute('data-fkey');
      if (!k) return;
      if (t.getAttribute('data-fnum') === '1') {
        state.formResponses[k] = t.value === '' ? '' : Number(t.value);
      } else {
        state.formResponses[k] = t.value;
      }
      renderDynamicForm();
    });

    el('dynamic-form-fields').addEventListener('input', function (e) {
      var t = e.target;
      var k = t && t.getAttribute('data-fkey');
      if (!k || t.tagName === 'SELECT') return;
      if (t.getAttribute('data-fnum') === '1') {
        state.formResponses[k] = t.value === '' ? '' : Number(t.value);
      } else {
        state.formResponses[k] = t.value;
      }
    });

    // Photo caption inputs
    el('photo-list').addEventListener('input', function (e) {
      var idx = e.target && e.target.getAttribute('data-cap-idx');
      if (idx !== null && idx !== undefined) {
        var i = parseInt(idx, 10);
        if (state.photos[i]) state.photos[i].caption = e.target.value;
      }
    });

    // Hierarchy cascades
    ['sel', 'wo'].forEach(function (prefix) {
      el(prefix + '-client').addEventListener('change', function () {
        el(prefix + '-unit').value = '';
        el(prefix + '-area').value = '';
        el(prefix + '-tag').value = '';
        el(prefix + '-equipment').value = '';
        populateHierarchy(prefix, false);
      });
      el(prefix + '-unit').addEventListener('change', function () {
        el(prefix + '-area').value = '';
        el(prefix + '-tag').value = '';
        el(prefix + '-equipment').value = '';
        populateHierarchy(prefix, true);
      });
      el(prefix + '-area').addEventListener('change', function () {
        el(prefix + '-tag').value = '';
        el(prefix + '-equipment').value = '';
        populateHierarchy(prefix, true);
      });
      el(prefix + '-tag').addEventListener('change', function () {
        el(prefix + '-equipment').value = '';
        populateHierarchy(prefix, true);
      });
    });
    el('sel-equipment').addEventListener('change', function () {
      updateSelectedEquipmentInfo();
      populateWorkOrderOptions();
    });

    // Tag search
    el('tag-search').addEventListener('input', function (e) {
      handleTagSearch(e.target.value);
    });

    // Slider
    el('range-condition').addEventListener('input', function (e) {
      state.remainingPct = Number(e.target.value);
      updateConditionUI();
    });

    // Buttons
    el('btn-camera').addEventListener('click', function () { requestPhoto('camera'); });
    el('btn-gallery').addEventListener('click', function () { requestPhoto('gallery'); });
    el('btn-gps').addEventListener('click', requestGps);
    el('btn-gps-clear').addEventListener('click', function () {
      state.gps = null;
      el('gps-label').textContent = 'Não capturado';
      el('btn-gps-clear').classList.add('hidden');
    });
    el('btn-sig-clear').addEventListener('click', clearSignature);
    el('btn-client-sig-clear').addEventListener('click', clearClientSignature);
    el('btn-toggle-new-wo').addEventListener('click', function () {
      var box = el('new-wo-box');
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) {
        el('sel-wo').value = '';
      }
    });
    el('btn-save-checklist').addEventListener('click', saveChecklist);
    el('btn-top-sync').addEventListener('click', function () {
      switchTab('queue');
      triggerSync(true);
    });
    el('btn-sync-now').addEventListener('click', function () { triggerSync(true); });
    el('btn-retry-errors').addEventListener('click', function () {
      if (hasBridge && IMABridge.retryErrors) {
        IMABridge.retryErrors();
        refreshDeviceState();
        renderQueueTab();
        triggerSync(true);
      }
    });
    el('btn-clear-synced').addEventListener('click', function () {
      if (hasBridge && IMABridge.clearSynced) {
        IMABridge.clearSynced();
        refreshDeviceState();
        renderQueueTab();
        toast('Itens sincronizados limpos da lista.');
      }
    });
    el('btn-refresh-bundle').addEventListener('click', function () { fetchOfflineBundle(false); });
    el('btn-create-wo').addEventListener('click', createWorkOrder);
    el('asset-lookup-input').addEventListener('input', function (e) { renderAssetLookup(e.target.value); });
    el('btn-save-server').addEventListener('click', function () {
      var u = normalizeUrl(el('cfg-server-url').value);
      if (!u || (u.indexOf('http://') !== 0 && u.indexOf('https://') !== 0)) {
        el('cfg-server-status').textContent = 'URL inválida.';
        el('cfg-server-status').style.color = '#B91C1C';
        return;
      }
      state.serverUrl = u;
      if (hasBridge && IMABridge.saveServerUrl) IMABridge.saveServerUrl(u);
      else localStorage.setItem('ima_server', u);
      el('cfg-server-status').textContent = 'Servidor salvo: ' + u;
      el('cfg-server-status').style.color = '#15803D';
    });
    el('btn-test-server').addEventListener('click', function () {
      testServerConnection(el('cfg-server-url').value, el('cfg-server-status'));
    });
    el('btn-logout').addEventListener('click', function () {
      if (hasBridge && IMABridge.clearSession) IMABridge.clearSession();
      else {
        localStorage.removeItem('ima_token');
        localStorage.removeItem('ima_user');
      }
      state.token = '';
      state.user = null;
      el('app-screen').classList.add('hidden');
      el('login-screen').classList.remove('hidden');
      el('login-server-url').value = state.serverUrl;
    });
  }

  // BOOT
  function boot() {
    refreshDeviceState();
    el('login-server-url').value = state.serverUrl;
    bindEvents();
    updateConditionUI();
    if (state.token) {
      enterApp();
    }
    // Periodic auto-sync retry every 20s while online so transient server drops recover automatically!
    setInterval(function () {
      if (!state.online || !state.token || state.isSyncing) return;
      var st = getBridgeState();
      if ((st.pendingCount || 0) + (st.pendingWoCount || 0) > 0) {
        triggerSync(false);
      }
    }, 20000);
  }

  boot();
})();

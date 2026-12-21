'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, Eye, Trash2, Upload, X } from 'lucide-react';
import { BRAZILIAN_STATES, SCRAPER_POSITIONS, SUPPLY_MODES } from '@proflux/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch, downloadProtectedFile } from '@/lib/api';

interface Client { id: string; legalName: string; tradeName: string; cnpj: string; segment: string | null; }
interface Unit { id: string; clientId: string; name: string; code: string; city: string; state: string; }
interface Area { id: string; unitId: string; name: string; code: string; }
interface Subarea { id: string; areaId: string; parentSubareaId: string | null; name: string; code: string; level: number; }
interface Tag { id: string; unitId: string; areaId: string; code: string; name: string; conveyorName: string; }
interface Equipment {
  id: string;
  tagId: string;
  manufacturer: string;
  model: string;
  serialNumber: string | null;
  equipmentType: string;
  scraperPosition: string | null;
  bladeModel: string | null;
  bladeMaterial: string | null;
  bladeQuantity: number;
  supplyMode: string;
  operationalCondition: string;
  currentRemainingPercent: number | null;
}
interface EquipmentHistory {
  equipment: Equipment;
  tag: Tag | null;
  components: Array<{
    id: string;
    componentType: string;
    model: string;
    material: string | null;
    cycleNumber: number;
    status: string;
    installedAt: string;
    removedAt: string | null;
    calendarDays: number | null;
    recordedOperatingHours: number | null;
    remainingConditionPercent: number;
  }>;
  histories: {
    installations: Array<{ id: string; startedAt: string; technicalNotes: string | null }>;
    inspections: Array<{ id: string; startedAt: string; remainingConditionPercent: number | null; technicalNotes: string | null }>;
    replacements: Array<{ id: string; startedAt: string; technicalNotes: string | null }>;
    occurrences: Array<{ id: string; startedAt: string; technicalNotes: string | null }>;
  };
}

export default function CadastrosPage() {
  const [clients, setClients] = useState<Client[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [subareas, setSubareas] = useState<Subarea[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [equipments, setEquipments] = useState<Equipment[]>([]);
  const [allEquipments, setAllEquipments] = useState<Equipment[]>([]);

  const [selectedClient, setSelectedClient] = useState('');
  const [selectedUnit, setSelectedUnit] = useState('');
  const [selectedArea, setSelectedArea] = useState('');
  const [selectedSubarea, setSelectedSubarea] = useState('');
  const [selectedTag, setSelectedTag] = useState('');

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [historyModal, setHistoryModal] = useState<EquipmentHistory | null>(null);

  // Forms
  const [clientForm, setClientForm] = useState({ legalName: '', tradeName: '', cnpj: '', segment: '' });
  const [unitForm, setUnitForm] = useState({ name: '', code: '', city: '', state: 'MG' });
  const [areaForm, setAreaForm] = useState({ name: '', code: '' });
  const [subareaForm, setSubareaForm] = useState({ name: '', code: '', parentSubareaId: '' });
  const [tagForm, setTagForm] = useState({
    code: '',
    name: '',
    conveyorName: '',
    beltWidthMm: '1200',
    beltSpeedMs: '3.5',
    transportedMaterial: '',
    dailyOperatingHours: '18',
  });
  const [eqForm, setEqForm] = useState({
    manufacturer: 'Proflux',
    model: '',
    serialNumber: '',
    equipmentType: 'Raspador',
    scraperType: 'Lâmina Segmentada',
    scraperPosition: 'PRIMARIO',
    bladeModel: '',
    bladeMaterial: 'Poliuretano 90A',
    bladeQuantity: '4',
    supplyMode: 'VENDA',
    expectedBladeLifeHours: '1200',
  });

  const notify = (message: string, isError = false) => {
    if (isError) {
      setErr(message);
      setMsg(null);
    } else {
      setMsg(message);
      setErr(null);
    }
  };

  const refreshBase = useCallback(async () => {
    const [cRes, eRes] = await Promise.all([
      apiFetch<{ items: Client[] }>('/api/clients'),
      apiFetch<{ items: Equipment[] }>('/api/equipments'),
    ]);
    setClients(cRes.items);
    setAllEquipments(eRes.items);
  }, []);

  useEffect(() => {
    refreshBase().catch((e) => notify(e instanceof Error ? e.message : 'Erro ao carregar dados.', true));
  }, [refreshBase]);

  useEffect(() => {
    setSelectedUnit('');
    setSelectedArea('');
    setSelectedSubarea('');
    setSelectedTag('');
    setUnits([]);
    setAreas([]);
    setSubareas([]);
    setTags([]);
    setEquipments([]);
    if (!selectedClient) return;
    apiFetch<{ items: Unit[] }>(`/api/units?clientId=${selectedClient}`)
      .then((r) => setUnits(r.items))
      .catch((e) => notify(e.message, true));
  }, [selectedClient]);

  useEffect(() => {
    setSelectedArea('');
    setSelectedSubarea('');
    setSelectedTag('');
    setAreas([]);
    setSubareas([]);
    setTags([]);
    setEquipments([]);
    if (!selectedUnit) return;
    apiFetch<{ items: Area[] }>(`/api/areas?unitId=${selectedUnit}`)
      .then((r) => setAreas(r.items))
      .catch((e) => notify(e.message, true));
  }, [selectedUnit]);

  useEffect(() => {
    setSelectedSubarea('');
    setSelectedTag('');
    setSubareas([]);
    setTags([]);
    setEquipments([]);
    if (!selectedArea) return;
    Promise.all([
      apiFetch<{ items: Subarea[] }>(`/api/subareas?areaId=${selectedArea}`),
      apiFetch<{ items: Tag[] }>(`/api/tags?areaId=${selectedArea}`),
    ])
      .then(([sRes, tRes]) => {
        setSubareas(sRes.items);
        setTags(tRes.items);
      })
      .catch((e) => notify(e.message, true));
  }, [selectedArea]);

  useEffect(() => {
    setEquipments([]);
    if (!selectedTag) return;
    apiFetch<{ items: Equipment[] }>(`/api/equipments?tagId=${selectedTag}`)
      .then((r) => setEquipments(r.items))
      .catch((e) => notify(e.message, true));
  }, [selectedTag]);

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('client');
    try {
      const created = await apiFetch<Client>('/api/clients', {
        method: 'POST',
        body: JSON.stringify(clientForm),
      });
      setClientForm({ legalName: '', tradeName: '', cnpj: '', segment: '' });
      await refreshBase();
      setSelectedClient(created.id);
      notify(`Cliente "${created.tradeName}" cadastrado e selecionado automaticamente.`);
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao cadastrar cliente.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteClient = async (client: Client) => {
    if (!window.confirm(`Deseja remover o cliente "${client.tradeName}" e toda sua hierarquia?`)) return;
    try {
      await apiFetch(`/api/clients/${client.id}`, { method: 'DELETE' });
      if (selectedClient === client.id) setSelectedClient('');
      await refreshBase();
      notify(`Cliente "${client.tradeName}" removido.`);
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao remover cliente.', true);
    }
  };

  const handleCreateUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient) return notify('Selecione um cliente primeiro.', true);
    setBusy('unit');
    try {
      const created = await apiFetch<Unit>('/api/units', {
        method: 'POST',
        body: JSON.stringify({ ...unitForm, clientId: selectedClient }),
      });
      setUnitForm({ name: '', code: '', city: '', state: 'MG' });
      const res = await apiFetch<{ items: Unit[] }>(`/api/units?clientId=${selectedClient}`);
      setUnits(res.items);
      setSelectedUnit(created.id);
      notify(`Unidade "${created.name}" cadastrada e selecionada.`);
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao cadastrar unidade.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleCreateArea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUnit) return notify('Selecione uma unidade operacional primeiro.', true);
    setBusy('area');
    try {
      const created = await apiFetch<Area>('/api/areas', {
        method: 'POST',
        body: JSON.stringify({ ...areaForm, unitId: selectedUnit }),
      });
      setAreaForm({ name: '', code: '' });
      const res = await apiFetch<{ items: Area[] }>(`/api/areas?unitId=${selectedUnit}`);
      setAreas(res.items);
      setSelectedArea(created.id);
      notify(`Área "${created.name}" cadastrada e selecionada.`);
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao cadastrar área.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleCreateSubarea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedArea) return notify('Selecione uma área primeiro.', true);
    setBusy('subarea');
    try {
      const created = await apiFetch<Subarea>('/api/subareas', {
        method: 'POST',
        body: JSON.stringify({
          areaId: selectedArea,
          parentSubareaId: subareaForm.parentSubareaId || null,
          name: subareaForm.name,
          code: subareaForm.code,
        }),
      });
      setSubareaForm({ name: '', code: '', parentSubareaId: '' });
      const res = await apiFetch<{ items: Subarea[] }>(`/api/subareas?areaId=${selectedArea}`);
      setSubareas(res.items);
      setSelectedSubarea(created.id);
      notify(`Subárea "${created.name}" (Nível ${created.level}) cadastrada.`);
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao cadastrar subárea.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUnit || !selectedArea) return notify('Selecione Unidade e Área primeiro.', true);
    setBusy('tag');
    try {
      const created = await apiFetch<Tag>('/api/tags', {
        method: 'POST',
        body: JSON.stringify({
          unitId: selectedUnit,
          areaId: selectedArea,
          subareaId: selectedSubarea || null,
          code: tagForm.code,
          name: tagForm.name,
          conveyorName: tagForm.conveyorName,
          beltWidthMm: Number(tagForm.beltWidthMm) || null,
          beltSpeedMs: Number(tagForm.beltSpeedMs) || null,
          transportedMaterial: tagForm.transportedMaterial || null,
          dailyOperatingHours: Number(tagForm.dailyOperatingHours) || null,
        }),
      });
      setTagForm({
        code: '',
        name: '',
        conveyorName: '',
        beltWidthMm: '1200',
        beltSpeedMs: '3.5',
        transportedMaterial: '',
        dailyOperatingHours: '18',
      });
      const res = await apiFetch<{ items: Tag[] }>(`/api/tags?areaId=${selectedArea}`);
      setTags(res.items);
      setSelectedTag(created.id);
      notify(`TAG "${created.code}" cadastrada e selecionada.`);
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao cadastrar TAG.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleCreateEquipment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTag) return notify('Selecione uma TAG primeiro.', true);
    setBusy('equipment');
    try {
      await apiFetch('/api/equipments', {
        method: 'POST',
        body: JSON.stringify({
          tagId: selectedTag,
          manufacturer: eqForm.manufacturer,
          model: eqForm.model,
          serialNumber: eqForm.serialNumber || null,
          equipmentType: eqForm.equipmentType,
          scraperType: eqForm.scraperType || null,
          scraperPosition: eqForm.scraperPosition,
          bladeModel: eqForm.bladeModel || null,
          bladeMaterial: eqForm.bladeMaterial || null,
          bladeQuantity: Number(eqForm.bladeQuantity) || 1,
          supplyMode: eqForm.supplyMode,
          expectedBladeLifeHours: Number(eqForm.expectedBladeLifeHours) || null,
          installedAt: new Date().toISOString(),
        }),
      });
      setEqForm({ ...eqForm, model: '', serialNumber: '', bladeModel: '' });
      const [tagEqs] = await Promise.all([
        apiFetch<{ items: Equipment[] }>(`/api/equipments?tagId=${selectedTag}`),
        refreshBase(),
      ]);
      setEquipments(tagEqs.items);
      notify('Equipamento cadastrado com ciclo inicial de lâmina.');
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao cadastrar equipamento.', true);
    } finally {
      setBusy(null);
    }
  };

  const openHistory = async (equipmentId: string) => {
    try {
      const h = await apiFetch<EquipmentHistory>(`/api/equipments/${equipmentId}/history`);
      setHistoryModal(h);
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao abrir histórico técnico.', true);
    }
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    setBusy('excel');
    try {
      const summary = await apiFetch<{
        totalRows: number;
        clientsCreated: number;
        equipmentsCreated: number;
        duplicatesSkipped: number;
        errors: Array<{ row: number; message: string }>;
      }>('/api/hierarchy/import-excel', { method: 'POST', body: fd });
      await refreshBase();
      notify(
        `Importação concluída: ${summary.totalRows} linhas | ${summary.clientsCreated} clientes | ${summary.equipmentsCreated} equipamentos | ${summary.duplicatesSkipped} duplicidades ignoradas | ${summary.errors.length} erros.`
      );
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro na importação Excel.', true);
    } finally {
      setBusy(null);
      e.target.value = '';
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      await downloadProtectedFile('/api/hierarchy/import-template', 'proflux_modelo_importacao.xlsx');
      notify('Planilha modelo baixada com sucesso.');
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao baixar modelo Excel.', true);
    }
  };

  const visibleEquipments = selectedTag ? equipments : allEquipments;

  return (
    <AppShell
      title="Cadastro Hierárquico & Ativos Técnicos"
      subtitle="Cliente → Unidade → Área → Subárea → TAG / Transportador → Equipamentos (validação estrita em cascata)"
    >
      {/* Excel Import Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-bold text-slate-900">Importação em Lote via Excel (.xlsx)</div>
          <div className="text-xs text-slate-500">
            Validação automática de hierarquia, CNPJ e detecção de duplicidades.
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Baixar Planilha Modelo
          </button>
          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#04132B] text-white text-xs font-semibold hover:bg-[#0A2246] cursor-pointer">
            <Upload className="w-4 h-4" />
            {busy === 'excel' ? 'Importando...' : 'Importar Excel'}
            <input type="file" accept=".xlsx,.xls" onChange={handleExcelUpload} className="hidden" />
          </label>
        </div>
      </div>

      {msg && (
        <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
          {msg}
        </div>
      )}
      {err && (
        <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {err}
        </div>
      )}

      {/* Cascading Selection Bar */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3 mb-6 bg-[#04132B] p-4 rounded-xl text-white">
        <div>
          <label className="block text-[11px] uppercase text-slate-400 mb-1">1. Cliente ({clients.length})</label>
          <select
            value={selectedClient}
            onChange={(e) => setSelectedClient(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm"
          >
            <option value="">Selecione um cliente</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>{c.tradeName}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] uppercase text-slate-400 mb-1">2. Unidade ({units.length})</label>
          <select
            value={selectedUnit}
            onChange={(e) => setSelectedUnit(e.target.value)}
            disabled={!selectedClient}
            className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm disabled:opacity-40"
          >
            <option value="">Selecione uma unidade</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>{u.code} — {u.name} ({u.state})</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] uppercase text-slate-400 mb-1">3. Área ({areas.length})</label>
          <select
            value={selectedArea}
            onChange={(e) => setSelectedArea(e.target.value)}
            disabled={!selectedUnit}
            className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm disabled:opacity-40"
          >
            <option value="">Selecione uma área</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] uppercase text-slate-400 mb-1">4. Subárea ({subareas.length})</label>
          <select
            value={selectedSubarea}
            onChange={(e) => setSelectedSubarea(e.target.value)}
            disabled={!selectedArea}
            className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm disabled:opacity-40"
          >
            <option value="">Opcional</option>
            {subareas.map((s) => (
              <option key={s.id} value={s.id}>N{s.level} · {s.code} — {s.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] uppercase text-slate-400 mb-1">5. TAG / Correia ({tags.length})</label>
          <select
            value={selectedTag}
            onChange={(e) => setSelectedTag(e.target.value)}
            disabled={!selectedArea}
            className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm disabled:opacity-40"
          >
            <option value="">Todas / Selecione TAG</option>
            {tags.map((t) => (
              <option key={t.id} value={t.id}>{t.code} — {t.conveyorName}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Creation Forms Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {/* New Client */}
        <form onSubmit={handleCreateClient} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">1. Novo Cliente</h3>
          <div className="grid grid-cols-2 gap-3">
            <input
              required
              placeholder="Razão Social *"
              value={clientForm.legalName}
              onChange={(e) => setClientForm({ ...clientForm, legalName: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              required
              placeholder="Nome Fantasia *"
              value={clientForm.tradeName}
              onChange={(e) => setClientForm({ ...clientForm, tradeName: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              required
              placeholder="CNPJ (14 dígitos) *"
              value={clientForm.cnpj}
              onChange={(e) => setClientForm({ ...clientForm, cnpj: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              placeholder="Segmento (ex: Mineração)"
              value={clientForm.segment}
              onChange={(e) => setClientForm({ ...clientForm, segment: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={busy === 'client'}
            className="px-4 py-2 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
          >
            {busy === 'client' ? 'Salvando...' : 'Cadastrar Cliente'}
          </button>
        </form>

        {/* New Unit */}
        <form onSubmit={handleCreateUnit} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">
            2. Nova Unidade Operacional {!selectedClient && <span className="text-xs font-normal text-amber-600">(selecione um cliente na barra acima)</span>}
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <input
              required
              disabled={!selectedClient}
              placeholder="Nome da Unidade *"
              value={unitForm.name}
              onChange={(e) => setUnitForm({ ...unitForm, name: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
            />
            <input
              required
              disabled={!selectedClient}
              placeholder="Código (ex: UNI-01) *"
              value={unitForm.code}
              onChange={(e) => setUnitForm({ ...unitForm, code: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
            />
            <input
              required
              disabled={!selectedClient}
              placeholder="Cidade *"
              value={unitForm.city}
              onChange={(e) => setUnitForm({ ...unitForm, city: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
            />
            <select
              disabled={!selectedClient}
              value={unitForm.state}
              onChange={(e) => setUnitForm({ ...unitForm, state: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
            >
              {BRAZILIAN_STATES.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
            </select>
          </div>
          <button
            type="submit"
            disabled={!selectedClient || busy === 'unit'}
            className="px-4 py-2 rounded-lg bg-[#04132B] text-white font-semibold text-xs disabled:opacity-40 cursor-pointer"
          >
            {busy === 'unit' ? 'Salvando...' : 'Cadastrar Unidade'}
          </button>
        </form>

        {/* Area + Subarea + TAG */}
        <div className="space-y-4">
          <form onSubmit={handleCreateArea} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              3. Nova Área {!selectedUnit && <span className="text-xs font-normal text-amber-600">(selecione uma unidade)</span>}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                disabled={!selectedUnit}
                placeholder="Nome da Área *"
                value={areaForm.name}
                onChange={(e) => setAreaForm({ ...areaForm, name: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
              <input
                required
                disabled={!selectedUnit}
                placeholder="Código (ex: BRIT-01) *"
                value={areaForm.code}
                onChange={(e) => setAreaForm({ ...areaForm, code: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={!selectedUnit || busy === 'area'}
              className="px-4 py-2 rounded-lg bg-[#04132B] text-white font-semibold text-xs disabled:opacity-40 cursor-pointer"
            >
              {busy === 'area' ? 'Salvando...' : 'Cadastrar Área'}
            </button>
          </form>

          <form onSubmit={handleCreateSubarea} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              3b. Nova Subárea Multinível (opcional)
            </h3>
            <div className="grid grid-cols-3 gap-2">
              <input
                required
                disabled={!selectedArea}
                placeholder="Nome Subárea"
                value={subareaForm.name}
                onChange={(e) => setSubareaForm({ ...subareaForm, name: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
              <input
                required
                disabled={!selectedArea}
                placeholder="Código (SUB-01)"
                value={subareaForm.code}
                onChange={(e) => setSubareaForm({ ...subareaForm, code: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
              <select
                disabled={!selectedArea}
                value={subareaForm.parentSubareaId}
                onChange={(e) => setSubareaForm({ ...subareaForm, parentSubareaId: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              >
                <option value="">Nível 1 (Raiz)</option>
                {subareas.map((s) => (
                  <option key={s.id} value={s.id}>Filha de {s.code} (N{s.level})</option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={!selectedArea || busy === 'subarea'}
              className="px-4 py-2 rounded-lg bg-slate-700 text-white font-semibold text-xs disabled:opacity-40 cursor-pointer"
            >
              {busy === 'subarea' ? 'Salvando...' : 'Cadastrar Subárea'}
            </button>
          </form>

          <form onSubmit={handleCreateTag} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              4. Nova TAG / Transportador de Correia {!selectedArea && <span className="text-xs font-normal text-amber-600">(selecione uma área)</span>}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                disabled={!selectedArea}
                placeholder="Código TAG (ex: TC-101) *"
                value={tagForm.code}
                onChange={(e) => setTagForm({ ...tagForm, code: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
              <input
                required
                disabled={!selectedArea}
                placeholder="Nome da TAG *"
                value={tagForm.name}
                onChange={(e) => setTagForm({ ...tagForm, name: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
              <input
                required
                disabled={!selectedArea}
                placeholder="Transportador *"
                value={tagForm.conveyorName}
                onChange={(e) => setTagForm({ ...tagForm, conveyorName: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
              <input
                disabled={!selectedArea}
                placeholder="Material transportado"
                value={tagForm.transportedMaterial}
                onChange={(e) => setTagForm({ ...tagForm, transportedMaterial: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={!selectedArea || busy === 'tag'}
              className="px-4 py-2 rounded-lg bg-[#04132B] text-white font-semibold text-xs disabled:opacity-40 cursor-pointer"
            >
              {busy === 'tag' ? 'Salvando...' : 'Cadastrar TAG'}
            </button>
          </form>
        </div>

        {/* New Equipment + Clients list */}
        <div className="space-y-4">
          <form onSubmit={handleCreateEquipment} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              5. Novo Equipamento / Raspador {!selectedTag && <span className="text-xs font-normal text-amber-600">(selecione uma TAG)</span>}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                disabled={!selectedTag}
                placeholder="Fabricante *"
                value={eqForm.manufacturer}
                onChange={(e) => setEqForm({ ...eqForm, manufacturer: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
              <input
                required
                disabled={!selectedTag}
                placeholder="Modelo (ex: PFX-HD-1200) *"
                value={eqForm.model}
                onChange={(e) => setEqForm({ ...eqForm, model: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
              <select
                disabled={!selectedTag}
                value={eqForm.scraperPosition}
                onChange={(e) => setEqForm({ ...eqForm, scraperPosition: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              >
                {SCRAPER_POSITIONS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <select
                disabled={!selectedTag}
                value={eqForm.supplyMode}
                onChange={(e) => setEqForm({ ...eqForm, supplyMode: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              >
                {SUPPLY_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <input
                disabled={!selectedTag}
                placeholder="Modelo da Lâmina"
                value={eqForm.bladeModel}
                onChange={(e) => setEqForm({ ...eqForm, bladeModel: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
              <input
                disabled={!selectedTag}
                placeholder="Material da Lâmina"
                value={eqForm.bladeMaterial}
                onChange={(e) => setEqForm({ ...eqForm, bladeMaterial: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
              <input
                type="number"
                min={1}
                disabled={!selectedTag}
                placeholder="Qtd. Lâminas"
                value={eqForm.bladeQuantity}
                onChange={(e) => setEqForm({ ...eqForm, bladeQuantity: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
              <input
                type="number"
                disabled={!selectedTag}
                placeholder="Vida Útil Ref. (horas)"
                value={eqForm.expectedBladeLifeHours}
                onChange={(e) => setEqForm({ ...eqForm, expectedBladeLifeHours: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={!selectedTag || busy === 'equipment'}
              className="px-4 py-2 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white font-bold text-xs disabled:opacity-40 cursor-pointer"
            >
              {busy === 'equipment' ? 'Salvando...' : 'Cadastrar Equipamento na TAG'}
            </button>
          </form>

          {/* Clients quick list */}
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Clientes Cadastrados ({clients.length})</h3>
            {clients.length === 0 ? (
              <p className="text-xs text-slate-400">Nenhum cliente cadastrado ainda. Use o formulário 1 ao lado.</p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {clients.map((c) => (
                  <div
                    key={c.id}
                    className={`flex items-center justify-between p-2.5 rounded-lg border text-xs ${
                      selectedClient === c.id ? 'border-[#2B7FFF] bg-blue-50/50' : 'border-slate-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedClient(c.id)}
                      className="text-left flex-1 cursor-pointer"
                    >
                      <div className="font-bold text-slate-900">{c.tradeName}</div>
                      <div className="text-slate-500">CNPJ: {c.cnpj} {c.segment ? `· ${c.segment}` : ''}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteClient(c)}
                      title="Remover cliente"
                      className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Equipment List */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 font-bold text-sm flex items-center justify-between">
          <span>
            {selectedTag
              ? `Equipamentos da TAG Selecionada (${visibleEquipments.length})`
              : `Todos os Equipamentos Cadastrados (${visibleEquipments.length})`}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Fabricante / Modelo</th>
                <th className="px-4 py-3">Posição</th>
                <th className="px-4 py-3">Lâmina (Qtd)</th>
                <th className="px-4 py-3">Modalidade</th>
                <th className="px-4 py-3">Condição</th>
                <th className="px-4 py-3">Remanescente</th>
                <th className="px-4 py-3">Histórico</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleEquipments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                    Nenhum equipamento cadastrado ainda. Complete a cascata Cliente → Unidade → Área → TAG → Equipamento acima.
                  </td>
                </tr>
              ) : (
                visibleEquipments.map((eq) => (
                  <tr key={eq.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium">{eq.manufacturer} {eq.model}</td>
                    <td className="px-4 py-3">{eq.scraperPosition ?? '-'}</td>
                    <td className="px-4 py-3">{eq.bladeModel ?? '-'} ({eq.bladeQuantity})</td>
                    <td className="px-4 py-3">{eq.supplyMode}</td>
                    <td className="px-4 py-3">{eq.operationalCondition}</td>
                    <td className="px-4 py-3 font-bold">{eq.currentRemainingPercent ?? '-'}%</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => openHistory(eq.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#04132B] text-white text-xs font-semibold hover:bg-[#0A2246] cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Ficha Técnica
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Equipment History Modal */}
      {historyModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto shadow-2xl border border-slate-200">
            <div className="px-6 py-4 bg-[#04132B] text-white flex items-center justify-between sticky top-0">
              <div>
                <h3 className="font-bold text-base">
                  {historyModal.equipment.manufacturer} {historyModal.equipment.model}
                </h3>
                <p className="text-xs text-slate-300">
                  TAG: {historyModal.tag?.code ?? '-'} · Condição: {historyModal.equipment.operationalCondition} ({historyModal.equipment.currentRemainingPercent}%)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-5 text-sm">
              <div>
                <h4 className="font-bold text-xs uppercase text-slate-500 mb-2">
                  Ciclos de Componentes / Lâminas ({historyModal.components.length})
                </h4>
                {historyModal.components.length === 0 ? (
                  <p className="text-xs text-slate-400">Nenhum componente registrado.</p>
                ) : (
                  <div className="space-y-2">
                    {historyModal.components.map((c) => (
                      <div key={c.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs flex justify-between">
                        <div>
                          <div className="font-bold">Ciclo #{c.cycleNumber} — {c.model} ({c.componentType})</div>
                          <div className="text-slate-500">
                            Instalado: {new Date(c.installedAt).toLocaleDateString('pt-BR')}
                            {c.removedAt ? ` · Retirado: ${new Date(c.removedAt).toLocaleDateString('pt-BR')}` : ''}
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="font-bold text-slate-800">{c.status}</span>
                          <div className="text-slate-500">
                            {c.calendarDays ? `${c.calendarDays}d` : `${c.remainingConditionPercent}% rem.`}
                            {c.recordedOperatingHours ? ` / ${c.recordedOperatingHours}h` : ''}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg border border-slate-200">
                  <div className="font-bold text-slate-700">Inspeções</div>
                  <div className="text-lg font-black">{historyModal.histories.inspections.length}</div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200">
                  <div className="font-bold text-slate-700">Substituições</div>
                  <div className="text-lg font-black">{historyModal.histories.replacements.length}</div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200">
                  <div className="font-bold text-slate-700">Instalações</div>
                  <div className="text-lg font-black">{historyModal.histories.installations.length}</div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200">
                  <div className="font-bold text-slate-700">Ocorrências</div>
                  <div className="text-lg font-black">{historyModal.histories.occurrences.length}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

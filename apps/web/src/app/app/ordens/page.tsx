'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Calendar, CheckCircle2, History, List, Play, X } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface WorkOrder {
  id: string;
  orderNumber: string;
  clientWorkOrderRef: string | null;
  clientName?: string;
  unitName?: string;
  tagCode?: string;
  equipmentModel?: string | null;
  priority: string;
  activityType: string;
  description: string;
  scheduledDate: string | null;
  estimatedMinutes: number | null;
  actualMinutes: number | null;
  status: string;
  openedFromField: boolean;
  conclusionReport: string | null;
}
interface WorkOrderHistoryEntry {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  notes: string | null;
  createdAt: string;
}
interface OptionItem { id: string; name?: string; tradeName?: string; code?: string; model?: string; }

export default function OrdensPage() {
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [clients, setClients] = useState<OptionItem[]>([]);
  const [units, setUnits] = useState<OptionItem[]>([]);
  const [areas, setAreas] = useState<OptionItem[]>([]);
  const [tags, setTags] = useState<OptionItem[]>([]);
  const [equipments, setEquipments] = useState<OptionItem[]>([]);
  const [executors, setExecutors] = useState<OptionItem[]>([]);
  const [filterStatus, setFilterStatus] = useState('');
  const [viewMode, setViewMode] = useState<'LISTA' | 'CALENDARIO'>('LISTA');
  const [historyModal, setHistoryModal] = useState<{ wo: WorkOrder; history: WorkOrderHistoryEntry[] } | null>(null);
  const [completeModal, setCompleteModal] = useState<{
    wo: WorkOrder;
    conclusionReport: string;
    actualMinutes: string;
  } | null>(null);

  const [form, setForm] = useState({
    clientId: '',
    unitId: '',
    areaId: '',
    tagId: '',
    equipmentId: '',
    assignedToUserId: '',
    teamMembersText: '',
    clientWorkOrderRef: '',
    priority: 'MEDIA',
    activityType: 'INSPECAO',
    description: '',
    scheduledDate: '',
    estimatedMinutes: '60',
  });
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadOrders = useCallback(async () => {
    const qs = filterStatus ? `?status=${filterStatus}` : '';
    const res = await apiFetch<{ items: WorkOrder[] }>(`/api/work-orders${qs}`);
    setOrders(res.items);
  }, [filterStatus]);

  useEffect(() => {
    loadOrders().catch((e) => setError(e.message));
    apiFetch<{ items: OptionItem[] }>('/api/clients').then((r) => setClients(r.items)).catch(() => {});
    apiFetch<{ items: OptionItem[] }>('/api/users/executors').then((r) => setExecutors(r.items)).catch(() => {});
  }, [loadOrders]);

  useEffect(() => {
    if (!form.clientId) { setUnits([]); return; }
    apiFetch<{ items: OptionItem[] }>(`/api/units?clientId=${form.clientId}`).then((r) => setUnits(r.items)).catch(() => {});
  }, [form.clientId]);

  useEffect(() => {
    if (!form.unitId) { setAreas([]); return; }
    apiFetch<{ items: OptionItem[] }>(`/api/areas?unitId=${form.unitId}`).then((r) => setAreas(r.items)).catch(() => {});
  }, [form.unitId]);

  useEffect(() => {
    if (!form.areaId) { setTags([]); return; }
    apiFetch<{ items: OptionItem[] }>(`/api/tags?areaId=${form.areaId}`).then((r) => setTags(r.items)).catch(() => {});
  }, [form.areaId]);

  useEffect(() => {
    if (!form.tagId) { setEquipments([]); return; }
    apiFetch<{ items: OptionItem[] }>(`/api/equipments?tagId=${form.tagId}`).then((r) => setEquipments(r.items)).catch(() => {});
  }, [form.tagId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    setSaving(true);
    try {
      await apiFetch('/api/work-orders', {
        method: 'POST',
        body: JSON.stringify({
          clientId: form.clientId,
          unitId: form.unitId,
          areaId: form.areaId,
          tagId: form.tagId,
          equipmentId: form.equipmentId || null,
          assignedToUserId: form.assignedToUserId || null,
          teamMembers: form.teamMembersText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          clientWorkOrderRef: form.clientWorkOrderRef || null,
          priority: form.priority,
          activityType: form.activityType,
          description: form.description,
          scheduledDate: form.scheduledDate ? new Date(form.scheduledDate).toISOString() : null,
          estimatedMinutes: Number(form.estimatedMinutes) || null,
        }),
      });
      setForm({ ...form, description: '', clientWorkOrderRef: '' });
      setMessage('Ordem de serviço criada e integrada ao calendário operacional.');
      await loadOrders();
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Erro ao criar ordem de serviço.');
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (id: string, status: string) => {
    if (status === 'CONCLUIDA') {
      const target = orders.find((o) => o.id === id);
      if (target) {
        setCompleteModal({
          wo: target,
          conclusionReport: target.conclusionReport ?? '',
          actualMinutes: target.actualMinutes ? String(target.actualMinutes) : target.estimatedMinutes ? String(target.estimatedMinutes) : '',
        });
        return;
      }
    }
    setError(null);
    try {
      await apiFetch(`/api/work-orders/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setMessage(`Status da OS atualizado para ${status}.`);
      await loadOrders();
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Erro ao atualizar status da OS.');
    }
  };

  const confirmCompleteOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeModal) return;
    setError(null);
    setSaving(true);
    try {
      const mins = Number(completeModal.actualMinutes);
      await apiFetch(`/api/work-orders/${completeModal.wo.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'CONCLUIDA',
          conclusionReport: completeModal.conclusionReport.trim() || undefined,
          actualMinutes: Number.isFinite(mins) && mins >= 1 ? Math.round(mins) : undefined,
        }),
      });
      setMessage(`OS ${completeModal.wo.orderNumber} concluída com sucesso.`);
      setCompleteModal(null);
      await loadOrders();
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Erro ao concluir ordem de serviço.');
    } finally {
      setSaving(false);
    }
  };

  const openHistory = async (id: string) => {
    try {
      const data = await apiFetch<{ workOrder: WorkOrder; history: WorkOrderHistoryEntry[] }>(
        `/api/work-orders/${id}/history`
      );
      setHistoryModal({ wo: data.workOrder, history: data.history });
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Erro ao abrir histórico da OS.');
    }
  };

  // Group scheduled orders by YYYY-MM-DD for calendar view
  const calendarGroups = orders.reduce<Record<string, WorkOrder[]>>((acc, wo) => {
    const key = wo.scheduledDate ? new Date(wo.scheduledDate).toLocaleDateString('pt-BR') : 'Sem data programada';
    acc[key] = acc[key] ?? [];
    acc[key].push(wo);
    return acc;
  }, {});

  return (
    <AppShell
      title="Ordens de Serviço & Calendário Operacional"
      subtitle="Programação de manutenção, abertura em campo, controle de tempo previsto vs realizado"
      actions={
        <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setViewMode('LISTA')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
              viewMode === 'LISTA' ? 'bg-[#04132B] text-white' : 'text-slate-600'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Lista
          </button>
          <button
            type="button"
            onClick={() => setViewMode('CALENDARIO')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
              viewMode === 'CALENDARIO' ? 'bg-[#04132B] text-white' : 'text-slate-600'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            Calendário
          </button>
        </div>
      }
    >
      {message && (
        <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
          {message}
        </div>
      )}
      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleCreate} className="bg-white rounded-xl border border-slate-200 p-5 mb-6 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Nova Ordem de Serviço</h2>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <select
            required
            value={form.clientId}
            onChange={(e) => setForm({ ...form, clientId: e.target.value, unitId: '', areaId: '', tagId: '', equipmentId: '' })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          >
            <option value="">1. Cliente *</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.tradeName}</option>)}
          </select>
          <select
            required
            disabled={!form.clientId}
            value={form.unitId}
            onChange={(e) => setForm({ ...form, unitId: e.target.value, areaId: '', tagId: '', equipmentId: '' })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
          >
            <option value="">2. Unidade *</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <select
            required
            disabled={!form.unitId}
            value={form.areaId}
            onChange={(e) => setForm({ ...form, areaId: e.target.value, tagId: '', equipmentId: '' })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
          >
            <option value="">3. Área *</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select
            required
            disabled={!form.areaId}
            value={form.tagId}
            onChange={(e) => setForm({ ...form, tagId: e.target.value, equipmentId: '' })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
          >
            <option value="">4. TAG *</option>
            {tags.map((t) => <option key={t.id} value={t.id}>{t.code}</option>)}
          </select>
          <select
            disabled={!form.tagId}
            value={form.equipmentId}
            onChange={(e) => setForm({ ...form, equipmentId: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
          >
            <option value="">5. Equipamento (opcional)</option>
            {equipments.map((eq) => <option key={eq.id} value={eq.id}>{eq.model}</option>)}
          </select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nº OS do Cliente (ref.)</label>
            <input
              placeholder="Ex: OM-444010"
              value={form.clientWorkOrderRef}
              onChange={(e) => setForm({ ...form, clientWorkOrderRef: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Prioridade</label>
            <select
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            >
              <option value="BAIXA">Prioridade Baixa</option>
              <option value="MEDIA">Prioridade Média</option>
              <option value="ALTA">Prioridade Alta</option>
              <option value="CRITICA">Prioridade Crítica</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Data / Hora Programada</label>
            <input
              type="datetime-local"
              value={form.scheduledDate}
              onChange={(e) => setForm({ ...form, scheduledDate: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tempo Previsto (min)</label>
            <input
              type="number"
              min={5}
              placeholder="Ex: 60"
              value={form.estimatedMinutes}
              onChange={(e) => setForm({ ...form, estimatedMinutes: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <select
            value={form.activityType}
            onChange={(e) => setForm({ ...form, activityType: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          >
            <option value="INSPECAO">Inspeção</option>
            <option value="INSTALACAO_RASPADOR">Instalação de Raspador</option>
            <option value="SUBSTITUICAO_LAMINA">Substituição de Lâminas</option>
            <option value="TROCA_COMPONENTE">Troca de Componente</option>
            <option value="REGISTRO_OCORRENCIA">Ocorrência</option>
          </select>
          <select
            value={form.assignedToUserId}
            onChange={(e) => setForm({ ...form, assignedToUserId: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          >
            <option value="">Responsável (opcional)</option>
            {executors.map((ex) => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
          </select>
          <input
            placeholder="Equipe executante (separar por vírgula)"
            value={form.teamMembersText}
            onChange={(e) => setForm({ ...form, teamMembersText: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>

        <textarea
          required
          minLength={5}
          rows={2}
          placeholder="Descrição detalhada do serviço programado (mín. 5 caracteres)..."
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
        />

        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
        >
          {saving ? 'Criando OS...' : 'Criar Ordem de Serviço'}
        </button>
      </form>

      {viewMode === 'CALENDARIO' ? (
        <div className="space-y-4">
          {Object.keys(calendarGroups).length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-400">
              Nenhuma OS programada no calendário operacional.
            </div>
          ) : (
            Object.entries(calendarGroups).map(([dateLabel, items]) => (
              <div key={dateLabel} className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase text-slate-700">
                  {dateLabel} ({items.length})
                </div>
                <div className="divide-y divide-slate-100">
                  {items.map((wo) => (
                    <div key={wo.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                      <div>
                        <span className="font-bold text-slate-900">{wo.orderNumber}</span>{' '}
                        <span className="text-xs px-2 py-0.5 rounded bg-slate-100 font-semibold">{wo.priority}</span>
                        <div className="text-xs text-slate-600 mt-0.5">{wo.description}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold">{wo.status}</span>
                        {wo.status !== 'CONCLUIDA' && wo.status !== 'CANCELADA' && (
                          <button
                            type="button"
                            onClick={() => updateStatus(wo.id, 'CANCELADA')}
                            className="text-xs px-2 py-1 rounded bg-red-600 text-white font-semibold cursor-pointer"
                          >
                            Cancelar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openHistory(wo.id)}
                          className="text-xs px-2 py-1 rounded border border-slate-300 hover:bg-slate-50 cursor-pointer"
                        >
                          Histórico
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 font-bold text-sm flex flex-wrap items-center justify-between gap-2">
            <span>Ordens de Serviço ({orders.length})</span>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-normal"
            >
              <option value="">Todos os status</option>
              <option value="ABERTA">Aberta</option>
              <option value="PROGRAMADA">Programada</option>
              <option value="EM_EXECUCAO">Em Execução</option>
              <option value="CONCLUIDA">Concluída</option>
              <option value="CANCELADA">Cancelada</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Nº OS</th>
                  <th className="px-4 py-3">Ref. Cliente</th>
                  <th className="px-4 py-3">Prioridade</th>
                  <th className="px-4 py-3">Programação</th>
                  <th className="px-4 py-3">Tempo (Prev/Real)</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      Nenhuma ordem de serviço cadastrada.
                    </td>
                  </tr>
                ) : (
                  orders.map((wo) => (
                    <tr key={wo.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-bold text-slate-900">
                        <div>
                          {wo.orderNumber}
                          {wo.openedFromField && (
                            <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800">
                              CAMPO
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-normal text-slate-500">
                          {wo.clientName ?? ''} {wo.unitName ? `· ${wo.unitName}` : ''} {wo.tagCode ? `· ${wo.tagCode}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3">{wo.clientWorkOrderRef ?? '-'}</td>
                      <td className="px-4 py-3">{wo.priority}</td>
                      <td className="px-4 py-3">
                        {wo.scheduledDate ? new Date(wo.scheduledDate).toLocaleString('pt-BR') : 'Sem data'}
                      </td>
                      <td className="px-4 py-3">
                        {wo.estimatedMinutes ?? '-'}m / {wo.actualMinutes ?? '-'}m
                      </td>
                      <td className="px-4 py-3 font-semibold">{wo.status}</td>
                      <td className="px-4 py-3 flex flex-wrap gap-1.5">
                        {wo.status !== 'EM_EXECUCAO' && wo.status !== 'CONCLUIDA' && (
                          <button
                            type="button"
                            onClick={() => updateStatus(wo.id, 'EM_EXECUCAO')}
                            className="text-xs px-2 py-1 rounded bg-[#2B7FFF] text-white font-semibold cursor-pointer"
                          >
                            Iniciar
                          </button>
                        )}
                        {wo.status !== 'CONCLUIDA' && wo.status !== 'CANCELADA' && (
                          <Link
                            href={`/campo?workOrderId=${wo.id}`}
                            className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-[#F96302] hover:bg-orange-600 text-white font-semibold"
                          >
                            <Play className="w-3 h-3" />
                            Executar
                          </Link>
                        )}
                        {wo.status !== 'CONCLUIDA' && (
                          <button
                            type="button"
                            onClick={() => updateStatus(wo.id, 'CONCLUIDA')}
                            className="text-xs px-2 py-1 rounded bg-emerald-600 text-white font-semibold cursor-pointer"
                          >
                            Concluir
                          </button>
                        )}
                        {wo.status !== 'CONCLUIDA' && wo.status !== 'CANCELADA' && (
                          <button
                            type="button"
                            onClick={() => updateStatus(wo.id, 'CANCELADA')}
                            className="text-xs px-2 py-1 rounded bg-red-600 text-white font-semibold cursor-pointer"
                          >
                            Cancelar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openHistory(wo.id)}
                          className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-slate-300 hover:bg-slate-100 cursor-pointer"
                        >
                          <History className="w-3 h-3" />
                          Histórico
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Work Order History Modal */}
      {completeModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={confirmCompleteOrder}
            className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl border border-slate-200"
          >
            <div className="px-5 py-3.5 bg-emerald-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                <div>
                  <h3 className="font-bold text-sm">Concluir OS {completeModal.wo.orderNumber}</h3>
                  <p className="text-[11px] text-emerald-100 line-clamp-1">{completeModal.wo.description}</p>
                </div>
              </div>
              <button type="button" onClick={() => setCompleteModal(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Serviço concluído sem desvios.',
                  'Lâmina substituída e tensionamento ajustado.',
                  'Inspeção realizada e equipamento liberado.',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCompleteModal({ ...completeModal, conclusionReport: preset })}
                    className="px-2 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 text-[10.5px] font-semibold cursor-pointer"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Relatório de Conclusão</label>
                <textarea
                  rows={3}
                  value={completeModal.conclusionReport}
                  onChange={(e) => setCompleteModal({ ...completeModal, conclusionReport: e.target.value })}
                  placeholder="Descreva o serviço executado, peças trocadas e condição final..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Tempo real executado (minutos)</label>
                <input
                  type="number"
                  min={1}
                  value={completeModal.actualMinutes}
                  onChange={(e) => setCompleteModal({ ...completeModal, actualMinutes: e.target.value })}
                  placeholder="Ex: 45"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCompleteModal(null)}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Concluindo...' : 'Confirmar Conclusão'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {historyModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-200">
            <div className="px-5 py-4 bg-[#04132B] text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm">Histórico — {historyModal.wo.orderNumber}</h3>
                <p className="text-xs text-slate-300">{historyModal.wo.description}</p>
              </div>
              <button type="button" onClick={() => setHistoryModal(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 max-h-[70vh] overflow-y-auto">
              {historyModal.wo.conclusionReport && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  <strong>Relatório de Conclusão:</strong> {historyModal.wo.conclusionReport}
                </div>
              )}
              {historyModal.history.map((h) => (
                <div key={h.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                  <div className="font-bold text-slate-900">
                    {h.fromStatus ? `${h.fromStatus} → ` : ''}{h.toStatus}
                  </div>
                  {h.notes && <div className="text-slate-600 mt-0.5">{h.notes}</div>}
                  <div className="text-[10px] text-slate-400 mt-1">
                    {new Date(h.createdAt).toLocaleString('pt-BR')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

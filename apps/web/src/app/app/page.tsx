'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Building2, Eye, FileDown, Plus, RefreshCw, Smartphone, Wrench, X } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch, downloadProtectedFile } from '@/lib/api';

interface OptionItem { id: string; name?: string; tradeName?: string; code?: string; model?: string; manufacturer?: string; }
interface ActivityRecord {
  id: string;
  activityType: string;
  startedAt: string;
  finishedAt: string | null;
  durationMinutes: number | null;
  remainingConditionPercent: number | null;
  status: string;
  technicalNotes: string | null;
  recommendations: string | null;
  clientName?: string;
  unitName?: string;
  tagCode?: string;
  equipmentModel?: string;
  executorName?: string;
  reportId?: string | null;
  reportCode?: string | null;
}
interface DashboardData {
  kpis: {
    totalInspections: number;
    weeklyInspections: number;
    monthlyInspections: number;
    installedEquipments: number;
    replacedBlades: number;
    occurrencesCount: number;
    avgInspectionMinutes: number;
    avgInstallationMinutes: number;
    avgReplacementMinutes: number;
    overdueInspections: number;
    inProgressActivities: number;
    completedActivities: number;
    plannedWorkOrders: number;
    completedWorkOrders: number;
  };
  activitiesByExecutor: Array<{ executorId: string; name: string; count: number; avgMinutes: number }>;
  monthlyEvolution: Array<{
    month: string;
    inspecoes: number;
    substituicoes: number;
    instalacoes: number;
    ocorrencias: number;
  }>;
  records: ActivityRecord[];
}

export default function OperationalDashboardPage() {
  const [clients, setClients] = useState<OptionItem[]>([]);
  const [units, setUnits] = useState<OptionItem[]>([]);
  const [areas, setAreas] = useState<OptionItem[]>([]);
  const [tags, setTags] = useState<OptionItem[]>([]);
  const [equipments, setEquipments] = useState<OptionItem[]>([]);
  const [executors, setExecutors] = useState<OptionItem[]>([]);

  const [clientId, setClientId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [tagId, setTagId] = useState('');
  const [equipmentId, setEquipmentId] = useState('');
  const [executorUserId, setExecutorUserId] = useState('');
  const [activityType, setActivityType] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [data, setData] = useState<DashboardData | null>(null);
  const [drillFilter, setDrillFilter] = useState<string | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<ActivityRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (clientId) qs.set('clientId', clientId);
      if (unitId) qs.set('unitId', unitId);
      if (areaId) qs.set('areaId', areaId);
      if (tagId) qs.set('tagId', tagId);
      if (equipmentId) qs.set('equipmentId', equipmentId);
      if (executorUserId) qs.set('executorUserId', executorUserId);
      if (activityType) qs.set('activityType', activityType);
      if (startDate) qs.set('startDate', new Date(startDate).toISOString());
      if (endDate) qs.set('endDate', new Date(`${endDate}T23:59:59`).toISOString());
      const res = await apiFetch<DashboardData>(`/api/dashboard/operational?${qs.toString()}`);
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar indicadores.');
    } finally {
      setLoading(false);
    }
  }, [clientId, unitId, areaId, tagId, equipmentId, executorUserId, activityType, startDate, endDate]);

  useEffect(() => {
    apiFetch<{ items: OptionItem[] }>('/api/clients').then((r) => setClients(r.items)).catch(() => {});
    apiFetch<{ items: OptionItem[] }>('/api/users/executors').then((r) => setExecutors(r.items)).catch(() => {});
  }, []);

  useEffect(() => {
    setUnitId(''); setAreaId(''); setTagId(''); setEquipmentId('');
    setUnits([]); setAreas([]); setTags([]); setEquipments([]);
    if (!clientId) return;
    apiFetch<{ items: OptionItem[] }>(`/api/units?clientId=${clientId}`).then((r) => setUnits(r.items)).catch(() => {});
  }, [clientId]);

  useEffect(() => {
    setAreaId(''); setTagId(''); setEquipmentId('');
    setAreas([]); setTags([]); setEquipments([]);
    if (!unitId) return;
    apiFetch<{ items: OptionItem[] }>(`/api/areas?unitId=${unitId}`).then((r) => setAreas(r.items)).catch(() => {});
  }, [unitId]);

  useEffect(() => {
    setTagId(''); setEquipmentId('');
    setTags([]); setEquipments([]);
    if (!areaId) return;
    apiFetch<{ items: OptionItem[] }>(`/api/tags?areaId=${areaId}`).then((r) => setTags(r.items)).catch(() => {});
  }, [areaId]);

  useEffect(() => {
    setEquipmentId('');
    setEquipments([]);
    if (!tagId) return;
    apiFetch<{ items: OptionItem[] }>(`/api/equipments?tagId=${tagId}`).then((r) => setEquipments(r.items)).catch(() => {});
  }, [tagId]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const clearFilters = () => {
    setClientId(''); setUnitId(''); setAreaId(''); setTagId(''); setEquipmentId('');
    setExecutorUserId(''); setActivityType(''); setStartDate(''); setEndDate(''); setDrillFilter(null);
  };

  const filteredRecords = (data?.records ?? []).filter((r) =>
    drillFilter ? r.activityType === drillFilter : true
  );

  return (
    <AppShell
      title="Dashboard Operacional"
      subtitle="Indicadores em tempo real diretamente do PostgreSQL — clique nos cards ou linhas para detalhar"
      actions={
        <button
          type="button"
          onClick={loadDashboard}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </button>
      }
    >
      {/* Quick Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
        <Link
          href="/app/cadastros"
          className="flex items-center justify-between p-3.5 rounded-xl bg-white border border-slate-200 hover:border-[#2B7FFF] hover:shadow-sm transition"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-50 text-[#2B7FFF] flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-900">Cadastrar Cliente / Equipamento</div>
              <div className="text-[11px] text-slate-500">Hierarquia completa ou Excel</div>
            </div>
          </div>
          <Plus className="w-4 h-4 text-slate-400" />
        </Link>

        <Link
          href="/app/ordens"
          className="flex items-center justify-between p-3.5 rounded-xl bg-white border border-slate-200 hover:border-[#2B7FFF] hover:shadow-sm transition"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-orange-50 text-[#F96302] flex items-center justify-center">
              <Wrench className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-900">Abrir Ordem de Serviço</div>
              <div className="text-[11px] text-slate-500">Programação & calendário</div>
            </div>
          </div>
          <Plus className="w-4 h-4 text-slate-400" />
        </Link>

        <Link
          href="/campo"
          className="flex items-center justify-between p-3.5 rounded-xl bg-[#04132B] text-white border border-slate-800 hover:bg-[#0A2246] transition"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#2B7FFF]/20 text-[#38BDF8] flex items-center justify-center">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold">Iniciar Atividade em Campo</div>
              <div className="text-[11px] text-slate-300">Checklist, assinatura, foto e offline</div>
            </div>
          </div>
          <Plus className="w-4 h-4 text-[#38BDF8]" />
        </Link>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {/* Full Filters (Section 12) */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-6 space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <select value={clientId} onChange={(e) => setClientId(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white">
            <option value="">Cliente ({clients.length})</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.tradeName}</option>)}
          </select>
          <select value={unitId} onChange={(e) => setUnitId(e.target.value)} disabled={!clientId} className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white disabled:bg-slate-100">
            <option value="">Unidade</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <select value={areaId} onChange={(e) => setAreaId(e.target.value)} disabled={!unitId} className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white disabled:bg-slate-100">
            <option value="">Área</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select value={tagId} onChange={(e) => setTagId(e.target.value)} disabled={!areaId} className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white disabled:bg-slate-100">
            <option value="">TAG</option>
            {tags.map((t) => <option key={t.id} value={t.id}>{t.code}</option>)}
          </select>
          <select value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)} disabled={!tagId} className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white disabled:bg-slate-100">
            <option value="">Equipamento</option>
            {equipments.map((e) => <option key={e.id} value={e.id}>{e.manufacturer} {e.model}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 items-center">
          <select value={executorUserId} onChange={(e) => setExecutorUserId(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white">
            <option value="">Colaborador</option>
            {executors.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <select value={activityType} onChange={(e) => setActivityType(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white">
            <option value="">Tipo de Atividade</option>
            <option value="INSPECAO">Inspeção</option>
            <option value="INSTALACAO_RASPADOR">Instalação de Raspador</option>
            <option value="SUBSTITUICAO_LAMINA">Substituição de Lâminas</option>
            <option value="TROCA_COMPONENTE">Troca de Componentes</option>
            <option value="REGISTRO_OCORRENCIA">Ocorrência</option>
          </select>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} title="Data inicial" className="px-3 py-2 rounded-lg border border-slate-300 text-xs" />
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} title="Data final" className="px-3 py-2 rounded-lg border border-slate-300 text-xs" />
          <button type="button" onClick={clearFilters} className="px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
            Limpar Filtros
          </button>
        </div>
      </div>

      {loading || !data ? (
        <div className="bg-white rounded-xl p-12 text-center text-slate-500 border border-slate-200">
          Carregando indicadores operacionais...
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            <button
              type="button"
              onClick={() => setDrillFilter(drillFilter === 'INSPECAO' ? null : 'INSPECAO')}
              className={`text-left bg-white rounded-xl p-4 border transition cursor-pointer ${
                drillFilter === 'INSPECAO' ? 'border-[#2B7FFF] ring-2 ring-[#2B7FFF]/20' : 'border-slate-200 hover:border-[#2B7FFF]'
              }`}
            >
              <div className="text-xs font-semibold text-slate-500 uppercase">Inspeções Realizadas</div>
              <div className="text-2xl font-bold text-slate-900 mt-1">{data.kpis.totalInspections}</div>
              <div className="text-xs text-slate-500 mt-1">
                Semana: {data.kpis.weeklyInspections} | Mês: {data.kpis.monthlyInspections}
              </div>
            </button>

            <Link href="/app/parque" className="text-left bg-white rounded-xl p-4 border border-slate-200 hover:border-[#2B7FFF] transition">
              <div className="text-xs font-semibold text-slate-500 uppercase">Equipamentos Instalados</div>
              <div className="text-2xl font-bold text-slate-900 mt-1">{data.kpis.installedEquipments}</div>
              <div className="text-xs text-red-600 font-medium mt-1">Inspeções vencidas: {data.kpis.overdueInspections}</div>
            </Link>

            <button
              type="button"
              onClick={() => setDrillFilter(drillFilter === 'SUBSTITUICAO_LAMINA' ? null : 'SUBSTITUICAO_LAMINA')}
              className={`text-left bg-white rounded-xl p-4 border transition cursor-pointer ${
                drillFilter === 'SUBSTITUICAO_LAMINA' ? 'border-[#F96302] ring-2 ring-[#F96302]/20' : 'border-slate-200 hover:border-[#F96302]'
              }`}
            >
              <div className="text-xs font-semibold text-slate-500 uppercase">Lâminas Substituídas</div>
              <div className="text-2xl font-bold text-[#F96302] mt-1">{data.kpis.replacedBlades}</div>
              <div className="text-xs text-slate-500 mt-1">Tempo médio: {data.kpis.avgReplacementMinutes} min</div>
            </button>

            <button
              type="button"
              onClick={() => setDrillFilter(drillFilter === 'REGISTRO_OCORRENCIA' ? null : 'REGISTRO_OCORRENCIA')}
              className={`text-left bg-white rounded-xl p-4 border transition cursor-pointer ${
                drillFilter === 'REGISTRO_OCORRENCIA' ? 'border-red-500 ring-2 ring-red-500/20' : 'border-slate-200 hover:border-red-400'
              }`}
            >
              <div className="text-xs font-semibold text-slate-500 uppercase">Ocorrências / OS</div>
              <div className="text-2xl font-bold text-slate-900 mt-1">{data.kpis.occurrencesCount}</div>
              <div className="text-xs text-slate-500 mt-1">
                OS Concluídas: {data.kpis.completedWorkOrders}/{data.kpis.plannedWorkOrders}
              </div>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <div className="bg-white rounded-xl p-4 border border-slate-200 flex justify-between items-center">
              <span className="text-xs font-semibold text-slate-600">Tempo Médio de Inspeção</span>
              <span className="text-lg font-bold text-slate-900">{data.kpis.avgInspectionMinutes} min</span>
            </div>
            <div className="bg-white rounded-xl p-4 border border-slate-200 flex justify-between items-center">
              <span className="text-xs font-semibold text-slate-600">Tempo Médio de Instalação</span>
              <span className="text-lg font-bold text-slate-900">{data.kpis.avgInstallationMinutes} min</span>
            </div>
            <div className="bg-white rounded-xl p-4 border border-slate-200 flex justify-between items-center">
              <span className="text-xs font-semibold text-slate-600">Atividades Concluídas / Em Execução</span>
              <span className="text-lg font-bold text-emerald-700">
                {data.kpis.completedActivities} / {data.kpis.inProgressActivities}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            <div className="bg-white rounded-xl p-5 border border-slate-200">
              <h2 className="text-sm font-bold text-slate-800 mb-4">Evolução Mensal de Serviços</h2>
              <div className="h-64">
                {data.monthlyEvolution.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-sm text-slate-400 gap-2">
                    <span>Nenhuma atividade registrada no período selecionado.</span>
                    <Link href="/campo" className="text-xs font-semibold text-[#2B7FFF] hover:underline">
                      Registrar primeira atividade em campo →
                    </Link>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.monthlyEvolution}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="month" fontSize={12} />
                      <YAxis fontSize={12} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="inspecoes" name="Inspeções" fill="#2B7FFF" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="substituicoes" name="Substituições" fill="#F96302" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="ocorrencias" name="Ocorrências" fill="#ef4444" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl p-5 border border-slate-200">
              <h2 className="text-sm font-bold text-slate-800 mb-4">Produtividade por Colaborador</h2>
              {data.activitiesByExecutor.length === 0 ? (
                <div className="h-64 flex items-center justify-center text-sm text-slate-400">
                  Sem registros de produtividade ainda.
                </div>
              ) : (
                <div className="space-y-3">
                  {data.activitiesByExecutor.map((ex) => (
                    <div key={ex.executorId} className="flex items-center justify-between p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{ex.name}</div>
                        <div className="text-xs text-slate-500">Tempo médio: {ex.avgMinutes} min</div>
                      </div>
                      <span className="px-3 py-1 rounded-full bg-[#04132B] text-white text-xs font-bold">
                        {ex.count} ativ.
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Drill-down Records Table */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-800">
                Registros Originadores {drillFilter ? `(Filtro: ${drillFilter})` : `(${filteredRecords.length})`}
              </h2>
              {drillFilter && (
                <button type="button" onClick={() => setDrillFilter(null)} className="text-xs text-[#2B7FFF] font-semibold hover:underline cursor-pointer">
                  Limpar filtro do card
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Data</th>
                    <th className="px-4 py-3">Cliente / Unidade</th>
                    <th className="px-4 py-3">TAG / Equipamento</th>
                    <th className="px-4 py-3">Atividade / Executor</th>
                    <th className="px-4 py-3">Remanescente</th>
                    <th className="px-4 py-3">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRecords.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        Nenhum registro encontrado para os filtros selecionados.
                      </td>
                    </tr>
                  ) : (
                    filteredRecords.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 whitespace-nowrap text-xs">
                          {new Date(r.startedAt).toLocaleString('pt-BR')}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-semibold text-slate-900">{r.clientName ?? '-'}</div>
                          <div className="text-slate-500">{r.unitName ?? '-'}</div>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-bold">{r.tagCode ?? '-'}</div>
                          <div className="text-slate-500">{r.equipmentModel ?? '-'}</div>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-medium">{r.activityType}</div>
                          <div className="text-slate-500">{r.executorName ?? '-'} ({r.durationMinutes ?? '-'} min)</div>
                        </td>
                        <td className="px-4 py-3">
                          {r.remainingConditionPercent !== null ? (
                            <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                              r.remainingConditionPercent >= 60 ? 'bg-emerald-100 text-emerald-800'
                                : r.remainingConditionPercent >= 40 ? 'bg-amber-100 text-amber-800'
                                  : 'bg-red-100 text-red-800'
                            }`}>
                              {r.remainingConditionPercent}%
                            </span>
                          ) : '-'}
                        </td>
                        <td className="px-4 py-3 flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedRecord(r)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Ver
                          </button>
                          {r.reportId && (
                            <button
                              type="button"
                              onClick={() =>
                                downloadProtectedFile(`/api/reports/${r.reportId}/pdf`, `${r.reportCode ?? 'relatorio'}.pdf`).catch((e) =>
                                  setError(e instanceof Error ? e.message : 'Erro ao baixar PDF.')
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#04132B] text-white text-xs font-semibold cursor-pointer"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                              PDF
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Activity Detail Modal */}
      {selectedRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-200">
            <div className="px-5 py-4 bg-[#04132B] text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm">{selectedRecord.activityType} — {selectedRecord.tagCode}</h3>
                <p className="text-xs text-slate-300">{selectedRecord.clientName} · {selectedRecord.unitName}</p>
              </div>
              <button type="button" onClick={() => setSelectedRecord(null)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div><strong>Equipamento:</strong> {selectedRecord.equipmentModel}</div>
              <div><strong>Executante:</strong> {selectedRecord.executorName} · <strong>Duração:</strong> {selectedRecord.durationMinutes ?? '-'} min</div>
              <div><strong>Data/Hora:</strong> {new Date(selectedRecord.startedAt).toLocaleString('pt-BR')}</div>
              <div><strong>Condição Remanescente:</strong> {selectedRecord.remainingConditionPercent ?? '-'}%</div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="font-bold text-slate-700 mb-1">Observações Técnicas</div>
                <div>{selectedRecord.technicalNotes || 'Sem observações.'}</div>
              </div>
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                <div className="font-bold text-amber-900 mb-1">Recomendações</div>
                <div>{selectedRecord.recommendations || 'Sem recomendações registradas.'}</div>
              </div>
              {selectedRecord.reportId && (
                <button
                  type="button"
                  onClick={() => downloadProtectedFile(`/api/reports/${selectedRecord.reportId}/pdf`, `${selectedRecord.reportCode ?? 'relatorio'}.pdf`)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#04132B] text-white font-semibold cursor-pointer"
                >
                  <FileDown className="w-4 h-4" />
                  Baixar Relatório PDF ({selectedRecord.reportCode})
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

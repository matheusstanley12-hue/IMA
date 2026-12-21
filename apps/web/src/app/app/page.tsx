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
import { Plus, RefreshCw, Smartphone, Wrench, Building2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface ClientItem {
  id: string;
  tradeName: string;
}
interface UnitItem {
  id: string;
  name: string;
  clientId: string;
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
  records: Array<{
    id: string;
    activityType: string;
    startedAt: string;
    durationMinutes: number | null;
    remainingConditionPercent: number | null;
    status: string;
    technicalNotes: string | null;
  }>;
}

export default function OperationalDashboardPage() {
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [units, setUnits] = useState<UnitItem[]>([]);
  const [clientId, setClientId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [activityType, setActivityType] = useState('');
  const [data, setData] = useState<DashboardData | null>(null);
  const [drillFilter, setDrillFilter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (clientId) qs.set('clientId', clientId);
      if (unitId) qs.set('unitId', unitId);
      if (activityType) qs.set('activityType', activityType);
      const res = await apiFetch<DashboardData>(`/api/dashboard/operational?${qs.toString()}`);
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar indicadores.');
    } finally {
      setLoading(false);
    }
  }, [clientId, unitId, activityType]);

  useEffect(() => {
    apiFetch<{ items: ClientItem[] }>('/api/clients')
      .then((r) => setClients(r.items))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setUnitId('');
    if (!clientId) {
      setUnits([]);
      return;
    }
    apiFetch<{ items: UnitItem[] }>(`/api/units?clientId=${clientId}`)
      .then((r) => setUnits(r.items))
      .catch(() => {});
  }, [clientId]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const filteredRecords = (data?.records ?? []).filter((r) =>
    drillFilter ? r.activityType === drillFilter : true
  );

  return (
    <AppShell
      title="Dashboard Operacional"
      subtitle="Indicadores em tempo real diretamente do PostgreSQL — clique nos cards para detalhar registros"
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
              <div className="text-[11px] text-slate-300">Inspeção, troca de lâmina e offline</div>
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

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-6 flex flex-wrap gap-3 items-end">
        <div className="min-w-[200px] flex-1">
          <label className="block text-xs font-semibold text-slate-600 mb-1">Cliente</label>
          <select
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="">Todos os clientes ({clients.length})</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.tradeName}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-[200px] flex-1">
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Unidade Operacional
          </label>
          <select
            value={unitId}
            onChange={(e) => setUnitId(e.target.value)}
            disabled={!clientId}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white disabled:bg-slate-100"
          >
            <option value="">Todas as unidades</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-[200px] flex-1">
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Tipo de Atividade
          </label>
          <select
            value={activityType}
            onChange={(e) => setActivityType(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="">Todas as atividades</option>
            <option value="INSPECAO">Inspeção</option>
            <option value="INSTALACAO_RASPADOR">Instalação de Raspador</option>
            <option value="SUBSTITUICAO_LAMINA">Substituição de Lâminas</option>
            <option value="REGISTRO_OCORRENCIA">Ocorrência</option>
          </select>
        </div>
      </div>

      {loading || !data ? (
        <div className="bg-white rounded-xl p-12 text-center text-slate-500 border border-slate-200">
          Carregando indicadores operacionais...
        </div>
      ) : (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            <button
              type="button"
              onClick={() => setDrillFilter(drillFilter === 'INSPECAO' ? null : 'INSPECAO')}
              className={`text-left bg-white rounded-xl p-4 border transition cursor-pointer ${
                drillFilter === 'INSPECAO'
                  ? 'border-[#2B7FFF] ring-2 ring-[#2B7FFF]/20'
                  : 'border-slate-200 hover:border-[#2B7FFF]'
              }`}
            >
              <div className="text-xs font-semibold text-slate-500 uppercase">
                Inspeções Realizadas
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-1">
                {data.kpis.totalInspections}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Semana: {data.kpis.weeklyInspections} | Mês: {data.kpis.monthlyInspections}
              </div>
            </button>

            <Link
              href="/app/parque"
              className="text-left bg-white rounded-xl p-4 border border-slate-200 hover:border-[#2B7FFF] transition"
            >
              <div className="text-xs font-semibold text-slate-500 uppercase">
                Equipamentos Instalados
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-1">
                {data.kpis.installedEquipments}
              </div>
              <div className="text-xs text-red-600 font-medium mt-1">
                Inspeções vencidas: {data.kpis.overdueInspections}
              </div>
            </Link>

            <button
              type="button"
              onClick={() =>
                setDrillFilter(
                  drillFilter === 'SUBSTITUICAO_LAMINA' ? null : 'SUBSTITUICAO_LAMINA'
                )
              }
              className={`text-left bg-white rounded-xl p-4 border transition cursor-pointer ${
                drillFilter === 'SUBSTITUICAO_LAMINA'
                  ? 'border-[#F96302] ring-2 ring-[#F96302]/20'
                  : 'border-slate-200 hover:border-[#F96302]'
              }`}
            >
              <div className="text-xs font-semibold text-slate-500 uppercase">
                Lâminas Substituídas
              </div>
              <div className="text-2xl font-bold text-[#F96302] mt-1">
                {data.kpis.replacedBlades}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Tempo médio: {data.kpis.avgReplacementMinutes} min
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setDrillFilter(
                  drillFilter === 'REGISTRO_OCORRENCIA' ? null : 'REGISTRO_OCORRENCIA'
                )
              }
              className={`text-left bg-white rounded-xl p-4 border transition cursor-pointer ${
                drillFilter === 'REGISTRO_OCORRENCIA'
                  ? 'border-red-500 ring-2 ring-red-500/20'
                  : 'border-slate-200 hover:border-red-400'
              }`}
            >
              <div className="text-xs font-semibold text-slate-500 uppercase">
                Ocorrências / OS
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-1">
                {data.kpis.occurrencesCount}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                OS Concluídas: {data.kpis.completedWorkOrders}/{data.kpis.plannedWorkOrders}
              </div>
            </button>
          </div>

          {/* Secondary Execution Times */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <div className="bg-white rounded-xl p-4 border border-slate-200 flex justify-between items-center">
              <span className="text-xs font-semibold text-slate-600">Tempo Médio de Inspeção</span>
              <span className="text-lg font-bold text-slate-900">
                {data.kpis.avgInspectionMinutes} min
              </span>
            </div>
            <div className="bg-white rounded-xl p-4 border border-slate-200 flex justify-between items-center">
              <span className="text-xs font-semibold text-slate-600">Tempo Médio de Instalação</span>
              <span className="text-lg font-bold text-slate-900">
                {data.kpis.avgInstallationMinutes} min
              </span>
            </div>
            <div className="bg-white rounded-xl p-4 border border-slate-200 flex justify-between items-center">
              <span className="text-xs font-semibold text-slate-600">Atividades Concluídas / Em Execução</span>
              <span className="text-lg font-bold text-emerald-700">
                {data.kpis.completedActivities} / {data.kpis.inProgressActivities}
              </span>
            </div>
          </div>

          {/* Charts */}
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
                    <div
                      key={ex.executorId}
                      className="flex items-center justify-between p-3 rounded-lg bg-slate-50 border border-slate-200"
                    >
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{ex.name}</div>
                        <div className="text-xs text-slate-500">
                          Tempo médio: {ex.avgMinutes} min
                        </div>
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
                <button
                  type="button"
                  onClick={() => setDrillFilter(null)}
                  className="text-xs text-[#2B7FFF] font-semibold hover:underline cursor-pointer"
                >
                  Limpar filtro do card
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Data</th>
                    <th className="px-4 py-3">Atividade</th>
                    <th className="px-4 py-3">Duração</th>
                    <th className="px-4 py-3">Cond. Remanescente</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Observações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRecords.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        Nenhum registro encontrado. Cadastre um cliente/equipamento em{' '}
                        <Link href="/app/cadastros" className="text-[#2B7FFF] font-semibold hover:underline">
                          Cadastros & Ativos
                        </Link>{' '}
                        e inicie sua primeira inspeção no{' '}
                        <Link href="/campo" className="text-[#2B7FFF] font-semibold hover:underline">
                          App de Campo
                        </Link>.
                      </td>
                    </tr>
                  ) : (
                    filteredRecords.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 whitespace-nowrap">
                          {new Date(r.startedAt).toLocaleString('pt-BR')}
                        </td>
                        <td className="px-4 py-3 font-medium">{r.activityType}</td>
                        <td className="px-4 py-3">{r.durationMinutes ?? '-'} min</td>
                        <td className="px-4 py-3">
                          {r.remainingConditionPercent !== null ? (
                            <span
                              className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                                r.remainingConditionPercent >= 60
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : r.remainingConditionPercent >= 40
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-red-100 text-red-800'
                              }`}
                            >
                              {r.remainingConditionPercent}%
                            </span>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className="px-4 py-3">{r.status}</td>
                        <td className="px-4 py-3 max-w-xs truncate text-slate-600">
                          {r.technicalNotes ?? '-'}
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
    </AppShell>
  );
}

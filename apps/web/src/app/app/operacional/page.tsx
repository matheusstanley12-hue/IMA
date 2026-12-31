'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileDown } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch, downloadProtectedFile } from '@/lib/api';

interface OperationalData {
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
  activitiesByExecutor: Array<{
    executorId: string;
    name: string;
    count: number;
    avgMinutes: number;
    totalMinutes: number;
  }>;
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
    clientName: string;
    unitName: string;
    tagCode: string;
    equipmentModel: string;
    executorName: string;
    reportId: string | null;
    reportCode: string | null;
  }>;
}

export default function OperacionalPage() {
  const [data, setData] = useState<OperationalData | null>(null);
  const [clients, setClients] = useState<Array<{ id: string; tradeName: string }>>([]);
  const [units, setUnits] = useState<Array<{ id: string; clientId: string; name: string }>>([]);
  const [executors, setExecutors] = useState<Array<{ id: string; name: string }>>([]);
  const [clientId, setClientId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [executorUserId, setExecutorUserId] = useState('');
  const [activityType, setActivityType] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    const qs = new URLSearchParams();
    if (clientId) qs.set('clientId', clientId);
    if (unitId) qs.set('unitId', unitId);
    if (executorUserId) qs.set('executorUserId', executorUserId);
    if (activityType) qs.set('activityType', activityType);
    if (startDate) qs.set('startDate', startDate);
    if (endDate) qs.set('endDate', endDate);
    const res = await apiFetch<OperationalData>(`/api/dashboard/operational?${qs.toString()}`);
    setData(res);
  }, [clientId, unitId, executorUserId, activityType, startDate, endDate]);

  useEffect(() => {
    Promise.all([
      apiFetch<{ items: Array<{ id: string; tradeName: string }> }>('/api/clients'),
      apiFetch<{ items: Array<{ id: string; clientId: string; name: string }> }>('/api/units'),
      apiFetch<{ items: Array<{ id: string; name: string }> }>('/api/users/executors'),
    ])
      .then(([c, u, ex]) => {
        setClients(c.items);
        setUnits(u.items);
        setExecutors(ex.items);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    load().catch((e) => setErr(e instanceof Error ? e.message : 'Erro ao carregar indicadores operacionais.'));
  }, [load]);

  const filteredUnits = clientId ? units.filter((u) => u.clientId === clientId) : units;

  return (
    <AppShell
      title="Dashboard Operacional"
      subtitle="Produtividade de campo, tempos médios, vencimentos e planejado vs realizado"
    >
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

      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 grid grid-cols-2 md:grid-cols-6 gap-3">
        <select
          value={clientId}
          onChange={(e) => {
            setClientId(e.target.value);
            setUnitId('');
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
        >
          <option value="">Todos os clientes</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.tradeName}</option>)}
        </select>
        <select
          value={unitId}
          onChange={(e) => setUnitId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
        >
          <option value="">Todas as unidades</option>
          {filteredUnits.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <select
          value={executorUserId}
          onChange={(e) => setExecutorUserId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
        >
          <option value="">Todos colaboradores</option>
          {executors.map((ex) => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
        </select>
        <select
          value={activityType}
          onChange={(e) => setActivityType(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
        >
          <option value="">Todas atividades</option>
          <option value="INSPECAO">Inspeção</option>
          <option value="SUBSTITUICAO_LAMINA">Substituição de Lâmina</option>
          <option value="TROCA_COMPONENTE">Troca de Componente</option>
          <option value="INSTALACAO_RASPADOR">Instalação de Raspador</option>
          <option value="REGISTRO_OCORRENCIA">Ocorrência</option>
        </select>
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
        />
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
        />
      </div>

      {!data ? (
        <div className="bg-white rounded-xl p-10 text-center text-slate-500 border border-slate-200">
          Carregando indicadores operacionais...
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 mb-6">
            {[
              { label: 'Inspeções Totais', value: data.kpis.totalInspections, sub: `7d: ${data.kpis.weeklyInspections} · 30d: ${data.kpis.monthlyInspections}` },
              { label: 'Lâminas Trocadas', value: data.kpis.replacedBlades, sub: `Ocorrências: ${data.kpis.occurrencesCount}` },
              { label: 'T. Médio Inspeção', value: `${data.kpis.avgInspectionMinutes} min` },
              { label: 'T. Médio Instalação', value: `${data.kpis.avgInstallationMinutes} min` },
              { label: 'T. Médio Troca', value: `${data.kpis.avgReplacementMinutes} min` },
              { label: 'Inspeções Vencidas', value: data.kpis.overdueInspections, danger: data.kpis.overdueInspections > 0 },
              { label: 'OS Planej. / Concl.', value: `${data.kpis.plannedWorkOrders} / ${data.kpis.completedWorkOrders}` },
            ].map((k) => (
              <div key={k.label} className="bg-white rounded-xl p-3.5 border border-slate-200">
                <div className="text-[11px] font-semibold text-slate-500 uppercase">{k.label}</div>
                <div className={`text-xl font-black mt-1 ${k.danger ? 'text-red-600' : 'text-[#04132B]'}`}>{k.value}</div>
                {k.sub && <div className="text-[11px] text-slate-500 mt-0.5">{k.sub}</div>}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                Produtividade por Colaborador ({data.activitiesByExecutor.length})
              </div>
              <div className="divide-y divide-slate-100">
                {data.activitiesByExecutor.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">Nenhuma atividade registrada no período.</div>
                ) : (
                  data.activitiesByExecutor.map((ex) => (
                    <div key={ex.executorId} className="px-5 py-3 flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900">{ex.name}</span>
                      <span className="text-slate-600">
                        <strong>{ex.count}</strong> ativ. · média <strong>{ex.avgMinutes} min</strong> · total {ex.totalMinutes} min
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                Evolução Mensal dos Serviços
              </div>
              <div className="divide-y divide-slate-100">
                {data.monthlyEvolution.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">Sem registros mensais.</div>
                ) : (
                  data.monthlyEvolution.map((m) => (
                    <div key={m.month} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-[#04132B]">{m.month}</span>
                      <span className="text-slate-600">
                        Insp.: <strong>{m.inspecoes}</strong> · Trocas: <strong>{m.substituicoes}</strong> · Inst.: <strong>{m.instalacoes}</strong> · Ocorr.: <strong>{m.ocorrencias}</strong>
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
              Atividades que Originaram os Indicadores ({data.records.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Data</th>
                    <th className="px-4 py-2.5">Cliente / Unidade</th>
                    <th className="px-4 py-2.5">TAG / Equipamento</th>
                    <th className="px-4 py-2.5">Atividade</th>
                    <th className="px-4 py-2.5">Colaborador</th>
                    <th className="px-4 py-2.5">Duração / Condição</th>
                    <th className="px-4 py-2.5">Relatório</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.records.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                        Nenhuma atividade encontrada.
                      </td>
                    </tr>
                  ) : (
                    data.records.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {new Date(r.startedAt).toLocaleString('pt-BR')}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold">{r.clientName}</div>
                          <div className="text-slate-500">{r.unitName}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-bold">{r.tagCode}</div>
                          <div className="text-slate-500">{r.equipmentModel}</div>
                        </td>
                        <td className="px-4 py-2.5 font-semibold">{r.activityType}</td>
                        <td className="px-4 py-2.5">{r.executorName}</td>
                        <td className="px-4 py-2.5">
                          {r.durationMinutes ?? 0} min ·{' '}
                          {r.remainingConditionPercent !== null ? `${r.remainingConditionPercent}%` : '-'}
                        </td>
                        <td className="px-4 py-2.5">
                          {r.reportId ? (
                            <button
                              type="button"
                              onClick={() => {
                                setErr(null);
                                setMsg(`Gerando ${r.reportCode ?? 'relatorio'}.pdf...`);
                                downloadProtectedFile(
                                  `/api/reports/${r.reportId}/pdf`,
                                  `${r.reportCode ?? 'relatorio'}.pdf`
                                )
                                  .then(() => setMsg(`PDF ${r.reportCode ?? 'relatorio'}.pdf baixado com sucesso.`))
                                  .catch((e) => {
                                    setMsg(null);
                                    setErr(e instanceof Error ? e.message : 'Erro ao baixar PDF.');
                                  });
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#04132B] text-white font-semibold cursor-pointer"
                            >
                              <FileDown className="w-3 h-3" />
                              {r.reportCode}
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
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
    </AppShell>
  );
}

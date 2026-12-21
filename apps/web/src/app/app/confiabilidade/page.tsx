'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface LifespanRow {
  label: string;
  totalCycles: number;
  closedCycles: number;
  avgCalendarDays: number | null;
  avgOperatingHours: number | null;
  operatingHoursSamples: number;
}
interface ReliabilityData {
  summary: {
    totalCycles: number;
    closedCycles: number;
    activeCycles: number;
    avgCalendarDays: number | null;
    avgOperatingHours: number | null;
    note?: string;
  };
  byModel: LifespanRow[];
  byMaterial: LifespanRow[];
  byTag: LifespanRow[];
  byClient: LifespanRow[];
  failureModes: Array<{ mode: string; count: number }>;
  beltConditions: Array<{
    tagId: string;
    code: string;
    conveyorName: string;
    beltCondition: string;
    beltPreexistingDamage: string | null;
    dailyOperatingHours: number | null;
  }>;
}

export default function ConfiabilidadePage() {
  const [clients, setClients] = useState<Array<{ id: string; tradeName: string }>>([]);
  const [clientId, setClientId] = useState('');
  const [data, setData] = useState<ReliabilityData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    const qs = clientId ? `?clientId=${clientId}` : '';
    const res = await apiFetch<ReliabilityData>(`/api/reliability/overview${qs}`);
    setData(res);
  }, [clientId]);

  useEffect(() => {
    apiFetch<{ items: Array<{ id: string; tradeName: string }> }>('/api/clients')
      .then((r) => setClients(r.items))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load().catch((e) => setErr(e instanceof Error ? e.message : 'Erro ao carregar confiabilidade.'));
  }, [load]);

  const renderTable = (title: string, rows: LifespanRow[]) => (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">{title}</div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Grupo</th>
              <th className="px-4 py-2.5">Ciclos (Enc./Total)</th>
              <th className="px-4 py-2.5">Média Dias Corridos</th>
              <th className="px-4 py-2.5">Média Horas Reais</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-5 text-center text-slate-400">
                  Sem dados suficientes neste agrupamento.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.label}>
                  <td className="px-4 py-2.5 font-medium">{r.label}</td>
                  <td className="px-4 py-2.5">
                    {r.closedCycles} / {r.totalCycles}
                  </td>
                  <td className="px-4 py-2.5">
                    {r.avgCalendarDays !== null ? `${r.avgCalendarDays} dias` : 'Em andamento'}
                  </td>
                  <td className="px-4 py-2.5 font-semibold text-[#F96302]">
                    {r.avgOperatingHours !== null
                      ? `${r.avgOperatingHours} h (${r.operatingHoursSamples} med.)`
                      : 'Sem horímetro'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <AppShell
      title="Engenharia de Confiabilidade"
      subtitle="Análise de vida útil de lâminas separando estritamente dias corridos de horas reais de operação"
    >
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 flex flex-wrap items-center gap-3">
        <label className="text-xs font-semibold text-slate-600">Filtrar por Cliente:</label>
        <select
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm min-w-[240px]"
        >
          <option value="">Todos os clientes</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.tradeName}</option>)}
        </select>
      </div>

      {err && (
        <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {err}
        </div>
      )}

      {!data ? (
        <div className="bg-white rounded-xl p-10 text-center text-slate-500 border border-slate-200">
          Carregando indicadores de confiabilidade...
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            <div className="bg-white rounded-xl p-4 border border-slate-200">
              <div className="text-xs font-semibold text-slate-500 uppercase">Ciclos Totais</div>
              <div className="text-2xl font-bold mt-1">{data.summary.totalCycles}</div>
              <div className="text-xs text-slate-500">
                Ativos: {data.summary.activeCycles} | Encerrados: {data.summary.closedCycles}
              </div>
            </div>
            <div className="bg-white rounded-xl p-4 border border-slate-200">
              <div className="text-xs font-semibold text-slate-500 uppercase">
                Vida Útil Média (Dias Corridos)
              </div>
              <div className="text-2xl font-bold mt-1">
                {data.summary.avgCalendarDays !== null ? `${data.summary.avgCalendarDays} d` : '-'}
              </div>
            </div>
            <div className="bg-white rounded-xl p-4 border border-slate-200">
              <div className="text-xs font-semibold text-slate-500 uppercase">
                Vida Útil Média (Horas Reais)
              </div>
              <div className="text-2xl font-bold text-[#F96302] mt-1">
                {data.summary.avgOperatingHours !== null ? `${data.summary.avgOperatingHours} h` : '-'}
              </div>
            </div>
            <div className="bg-white rounded-xl p-4 border border-slate-200">
              <div className="text-xs font-semibold text-slate-500 uppercase">Modos de Falha</div>
              <div className="text-2xl font-bold mt-1">{data.failureModes.length}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            {renderTable('Vida Útil por Modelo de Lâmina', data.byModel)}
            {renderTable('Vida Útil por Tipo de Material', data.byMaterial)}
            {renderTable('Vida Útil por TAG / Transportador', data.byTag)}
            {renderTable('Vida Útil por Cliente', data.byClient)}
          </div>

          {data.failureModes.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
              <h3 className="text-sm font-bold mb-3">Histórico de Modos de Falha / Substituição</h3>
              <div className="flex flex-wrap gap-2">
                {data.failureModes.map((fm) => (
                  <span
                    key={fm.mode}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800"
                  >
                    {fm.mode}: <strong>{fm.count}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
              Condição das Correias Transportadoras & Danos Preexistentes ({data.beltConditions.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">TAG</th>
                    <th className="px-4 py-2.5">Transportador</th>
                    <th className="px-4 py-2.5">Regime Diário</th>
                    <th className="px-4 py-2.5">Condição Correia</th>
                    <th className="px-4 py-2.5">Danos Preexistentes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.beltConditions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                        Nenhuma TAG / transportador cadastrado ainda.
                      </td>
                    </tr>
                  ) : (
                    data.beltConditions.map((b) => (
                      <tr key={b.tagId}>
                        <td className="px-4 py-2.5 font-bold">{b.code}</td>
                        <td className="px-4 py-2.5">{b.conveyorName}</td>
                        <td className="px-4 py-2.5">
                          {b.dailyOperatingHours ? `${b.dailyOperatingHours} h/dia` : '-'}
                        </td>
                        <td className="px-4 py-2.5">{b.beltCondition}</td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {b.beltPreexistingDamage ?? 'Nenhum dano registrado'}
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

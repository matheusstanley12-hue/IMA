'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, FileDown, LogOut, ShieldCheck } from 'lucide-react';
import { apiFetch, clearSession, downloadProtectedFile, getSession, type StoredSession } from '@/lib/api';

interface PortalSummary {
  client: { id: string; tradeName: string; legalName: string; cnpj: string };
  kpis: {
    unitsCount: number;
    installedEquipments: number;
    criticalEquipments: number;
    attentionEquipments: number;
    publishedReports: number;
    scheduledWorkOrders: number;
  };
  equipments: Array<{
    id: string;
    manufacturer: string;
    model: string;
    scraperPosition: string | null;
    bladeModel: string | null;
    operationalCondition: string;
    currentRemainingPercent: number | null;
  }>;
  histories: {
    inspections: Array<{ id: string; startedAt: string; remainingConditionPercent: number | null; recommendations: string | null }>;
    installations: Array<{ id: string; startedAt: string; technicalNotes: string | null }>;
    replacements: Array<{ id: string; startedAt: string; technicalNotes: string | null }>;
  };
  workOrders: Array<{
    id: string;
    orderNumber: string;
    description: string;
    scheduledDate: string | null;
    status: string;
  }>;
  reports: Array<{
    id: string;
    reportCode: string;
    year: number;
    month: number;
    publishedAt: string | null;
  }>;
  recommendations: Array<{
    activityId: string;
    date: string;
    recommendations: string;
    remainingConditionPercent: number | null;
  }>;
}

export default function ClientPortalPage() {
  const router = useRouter();
  const [session, setSessionState] = useState<StoredSession | null>(null);
  const [clients, setClients] = useState<Array<{ id: string; tradeName: string }>>([]);
  const [selectedClientId, setSelectedClientId] = useState('');
  const [data, setData] = useState<PortalSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace('/login');
      return;
    }
    setSessionState(s);
    if (s.user.role === 'CLIENT' && s.user.clientId) {
      setSelectedClientId(s.user.clientId);
    } else if (s.user.role === 'ADMIN') {
      apiFetch<{ items: Array<{ id: string; tradeName: string }> }>('/api/clients')
        .then((r) => {
          setClients(r.items);
          if (r.items[0]) setSelectedClientId(r.items[0].id);
        })
        .catch(() => {});
    }
  }, [router]);

  const loadPortal = useCallback(async () => {
    if (!selectedClientId) return;
    setError(null);
    try {
      const qs = session?.user.role === 'ADMIN' ? `?clientId=${selectedClientId}` : '';
      const res = await apiFetch<PortalSummary>(`/api/portal/summary${qs}`);
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar portal.');
    }
  }, [selectedClientId, session]);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  if (!session) return null;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="bg-[#04132B] text-white px-6 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-[#2B7FFF]/40">
        <div className="flex items-center gap-3">
          {session.user.role === 'ADMIN' && (
            <Link
              href="/app"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Voltar ao Painel
            </Link>
          )}
          <svg width="32" height="32" viewBox="0 0 100 100" fill="none" className="shrink-0">
            <circle cx="50" cy="50" r="46" fill="#F96302" />
            <path d="M23 23 C38 30 62 30 77 23 L77 77 C62 70 38 70 23 77 Z" fill="#002D6B" />
          </svg>
          <div>
            <div className="text-sm font-bold tracking-wide">PORTAL DO CLIENTE — IMA</div>
            <div className="text-xs text-slate-400">
              {data ? `${data.client.tradeName} (CNPJ ${data.client.cnpj})` : 'Ambiente Exclusivo Isolado'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {session.user.role === 'ADMIN' && clients.length > 0 && (
            <select
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white"
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  Visualizar: {c.tradeName}
                </option>
              ))}
            </select>
          )}
          <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
            <ShieldCheck className="w-4 h-4" />
            Dados isolados
          </span>
          <button
            type="button"
            onClick={() => {
              clearSession();
              router.replace('/login');
            }}
            className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-red-400 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sair
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-6 space-y-6">
        {error && (
          <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
            {error}
          </div>
        )}

        {!data ? (
          <div className="bg-white rounded-xl p-10 text-center text-slate-500 border border-slate-200 space-y-2">
            <div>
              {selectedClientId ? 'Carregando dados do portal...' : 'Nenhum cliente vinculado/cadastrado ainda.'}
            </div>
            {session.user.role === 'ADMIN' && !selectedClientId && (
              <Link href="/app/cadastros" className="inline-block text-xs font-bold text-[#2B7FFF] hover:underline">
                Cadastrar primeiro cliente →
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-white rounded-xl p-4 border border-slate-200">
                <div className="text-xs font-semibold text-slate-500 uppercase">Parque Instalado</div>
                <div className="text-2xl font-bold mt-1">{data.kpis.installedEquipments}</div>
                <div className="text-xs text-slate-500">{data.kpis.unitsCount} unidades</div>
              </div>
              <div className="bg-white rounded-xl p-4 border border-slate-200">
                <div className="text-xs font-semibold text-slate-500 uppercase">Equipamentos Críticos</div>
                <div className="text-2xl font-bold text-red-600 mt-1">{data.kpis.criticalEquipments}</div>
                <div className="text-xs text-amber-700">Atenção: {data.kpis.attentionEquipments}</div>
              </div>
              <div className="bg-white rounded-xl p-4 border border-slate-200">
                <div className="text-xs font-semibold text-slate-500 uppercase">Relatórios Publicados</div>
                <div className="text-2xl font-bold text-emerald-700 mt-1">{data.kpis.publishedReports}</div>
              </div>
              <div className="bg-white rounded-xl p-4 border border-slate-200">
                <div className="text-xs font-semibold text-slate-500 uppercase">OS Programadas</div>
                <div className="text-2xl font-bold mt-1">{data.kpis.scheduledWorkOrders}</div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                Relatórios Técnicos Disponíveis (PDF)
              </div>
              <div className="divide-y divide-slate-100">
                {data.reports.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-400">
                    Nenhum relatório publicado ainda.
                  </div>
                ) : (
                  data.reports.map((r) => (
                    <div key={r.id} className="p-4 flex items-center justify-between">
                      <div>
                        <div className="font-mono font-bold text-sm">{r.reportCode}</div>
                        <div className="text-xs text-slate-500">
                          Competência {String(r.month).padStart(2, '0')}/{r.year}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          downloadProtectedFile(`/api/reports/${r.id}/pdf`, `${r.reportCode}.pdf`).catch((e) =>
                            setError(e instanceof Error ? e.message : 'Erro ao baixar PDF.')
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#04132B] text-white text-xs font-semibold cursor-pointer"
                      >
                        <FileDown className="w-4 h-4" />
                        Baixar PDF
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                  Condição do Parque Instalado ({data.equipments.length})
                </div>
                <div className="divide-y divide-slate-100">
                  {data.equipments.length === 0 ? (
                    <div className="p-6 text-center text-sm text-slate-400">Nenhum equipamento instalado.</div>
                  ) : (
                    data.equipments.map((eq) => (
                      <div key={eq.id} className="p-4 flex items-center justify-between text-sm">
                        <div>
                          <div className="font-bold">
                            {eq.manufacturer} {eq.model}
                          </div>
                          <div className="text-xs text-slate-500">
                            {eq.scraperPosition ?? '-'} | Lâmina: {eq.bladeModel ?? '-'}
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                            eq.operationalCondition === 'CRITICO'
                              ? 'bg-red-100 text-red-800'
                              : eq.operationalCondition === 'ATENCAO'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {eq.operationalCondition} ({eq.currentRemainingPercent ?? '-'}%)
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                  Recomendações Técnicas & Atividades Programadas
                </div>
                <div className="divide-y divide-slate-100">
                  {data.recommendations.length === 0 ? (
                    <div className="p-6 text-center text-sm text-slate-400">
                      Nenhuma recomendação técnica pendente.
                    </div>
                  ) : (
                    data.recommendations.map((rec) => (
                      <div key={rec.activityId} className="p-4 text-sm">
                        <div className="text-xs text-slate-400">
                          {new Date(rec.date).toLocaleDateString('pt-BR')}
                        </div>
                        <div className="text-slate-800 mt-0.5">{rec.recommendations}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

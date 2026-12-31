'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
  units: Array<{ id: string; name: string; code: string; city: string; state: string }>;
  tags: Array<{ id: string; code: string; conveyorName: string }>;
  equipments: Array<{
    id: string;
    unitId: string;
    tagId: string;
    manufacturer: string;
    model: string;
    scraperPosition: string | null;
    bladeModel: string | null;
    supplyMode: string;
    operationalCondition: string;
    currentRemainingPercent: number | null;
  }>;
  histories: {
    inspections: Array<{
      id: string;
      equipmentId: string;
      startedAt: string;
      remainingConditionPercent: number | null;
      technicalNotes: string | null;
      recommendations: string | null;
    }>;
    installations: Array<{ id: string; equipmentId: string; startedAt: string; technicalNotes: string | null }>;
    replacements: Array<{ id: string; equipmentId: string; startedAt: string; technicalNotes: string | null }>;
  };
  workOrders: Array<{
    id: string;
    orderNumber: string;
    clientWorkOrderRef: string | null;
    activityType: string;
    priority: string;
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
    equipmentId: string;
    date: string;
    recommendations: string;
    remainingConditionPercent: number | null;
  }>;
}

type PortalTab = 'parque' | 'relatorios' | 'historicos' | 'ordens' | 'recomendacoes';

export default function ClientPortalPage() {
  const router = useRouter();
  const [session, setSessionState] = useState<StoredSession | null>(null);
  const [clients, setClients] = useState<Array<{ id: string; tradeName: string }>>([]);
  const [clientsLoaded, setClientsLoaded] = useState(false);
  const [loadingPortal, setLoadingPortal] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState('');
  const [data, setData] = useState<PortalSummary | null>(null);
  const [tab, setTab] = useState<PortalTab>('parque');
  const [error, setError] = useState<string | null>(null);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace('/login');
      return;
    }
    setSessionState(s);
    if (s.user.role === 'CLIENT' && s.user.clientId) {
      setSelectedClientId(s.user.clientId);
      setClientsLoaded(true);
    } else if (s.user.role === 'ADMIN' || s.user.role === 'MANAGER') {
      apiFetch<{ items: Array<{ id: string; tradeName: string }> }>('/api/clients')
        .then((r) => {
          setClients(r.items);
          if (r.items[0]) setSelectedClientId(r.items[0].id);
        })
        .catch(() => {})
        .finally(() => setClientsLoaded(true));
    } else {
      setClientsLoaded(true);
    }
  }, [router]);

  const loadPortal = useCallback(async () => {
    if (!selectedClientId) return;
    const seq = ++reqSeqRef.current;
    setLoadingPortal(true);
    setError(null);
    setData(null);
    try {
      const qs = session?.user.role === 'ADMIN' || session?.user.role === 'MANAGER' ? `?clientId=${selectedClientId}` : '';
      const res = await apiFetch<PortalSummary>(`/api/portal/summary${qs}`);
      if (seq !== reqSeqRef.current) return;
      setData(res);
    } catch (e) {
      if (seq !== reqSeqRef.current) return;
      setError(e instanceof Error ? e.message : 'Erro ao carregar portal.');
    } finally {
      if (seq === reqSeqRef.current) setLoadingPortal(false);
    }
  }, [selectedClientId, session]);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  if (!session) return null;

  const unitLabel = (id: string) => {
    const u = data?.units.find((x) => x.id === id);
    return u ? `${u.name} (${u.state})` : '-';
  };
  const tagLabel = (id: string) => data?.tags.find((x) => x.id === id)?.code ?? '-';
  const eqLabel = (id: string) => {
    const eq = data?.equipments.find((x) => x.id === id);
    return eq ? `${eq.manufacturer} ${eq.model} (${tagLabel(eq.tagId)})` : '-';
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="bg-[#04132B] text-white px-6 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-[#2B7FFF]/40">
        <div className="flex items-center gap-3">
          {(session.user.role === 'ADMIN' || session.user.role === 'MANAGER') && (
            <Link
              href="/app"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Voltar ao Painel
            </Link>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo-ima.png"
            alt="IMA Equipamentos Industriais"
            className="h-8 w-auto object-contain select-none shrink-0"
          />
          <div className="border-l border-slate-700 pl-3">
            <div className="text-sm font-bold tracking-wide">PORTAL DO CLIENTE</div>
            <div className="text-xs text-slate-400">
              {data ? `${data.client.tradeName} (CNPJ ${data.client.cnpj})` : 'Ambiente Exclusivo Isolado'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {(session.user.role === 'ADMIN' || session.user.role === 'MANAGER') && clients.length > 0 && (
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
              {!clientsLoaded || loadingPortal || selectedClientId
                ? 'Carregando dados do portal...'
                : 'Nenhum cliente vinculado/cadastrado ainda.'}
            </div>
            {(session.user.role === 'ADMIN' || session.user.role === 'MANAGER') && clientsLoaded && !selectedClientId && (
              <Link href="/app/cadastros" className="inline-block text-xs font-bold text-[#2B7FFF] hover:underline">
                Cadastrar primeiro cliente →
              </Link>
            )}
          </div>
        ) : (
          <>
            {/* KPIs */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-white rounded-xl p-4 border border-slate-200">
                <div className="text-xs font-semibold text-slate-500 uppercase">Parque Instalado</div>
                <div className="text-2xl font-bold mt-1">{data.kpis.installedEquipments}</div>
                <div className="text-xs text-slate-500">{data.kpis.unitsCount} unidade(s)</div>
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

            {/* Section Tabs */}
            <div className="bg-white rounded-xl border border-slate-200 p-2 flex flex-wrap gap-2 text-xs font-bold">
              {[
                { id: 'parque' as const, label: `Parque Instalado (${data.equipments.length})` },
                { id: 'relatorios' as const, label: `Relatórios PDF (${data.reports.length})` },
                {
                  id: 'historicos' as const,
                  label: `Históricos (${data.histories.inspections.length + data.histories.installations.length + data.histories.replacements.length})`,
                },
                { id: 'ordens' as const, label: `Ordens de Serviço (${data.workOrders.length})` },
                { id: 'recomendacoes' as const, label: `Recomendações Técnicas (${data.recommendations.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`px-3.5 py-2 rounded-lg transition cursor-pointer ${
                    tab === t.id
                      ? 'bg-[#04132B] text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === 'parque' && (
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                  Condição do Parque Instalado ({data.equipments.length})
                </div>
                <div className="divide-y divide-slate-100">
                  {data.equipments.length === 0 ? (
                    <div className="p-6 text-center text-sm text-slate-400">Nenhum equipamento instalado.</div>
                  ) : (
                    data.equipments.map((eq) => (
                      <div key={eq.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                        <div>
                          <div className="font-bold">
                            {eq.manufacturer} {eq.model} · TAG {tagLabel(eq.tagId)}
                          </div>
                          <div className="text-xs text-slate-500">
                            {unitLabel(eq.unitId)} | {eq.scraperPosition ?? '-'} | Lâmina: {eq.bladeModel ?? '-'} | {eq.supplyMode}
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
            )}

            {tab === 'relatorios' && (
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                  Relatórios Técnicos Publicados (PDF)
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
                            {r.publishedAt
                              ? ` · Publicado em ${new Date(r.publishedAt).toLocaleDateString('pt-BR')}`
                              : ''}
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
            )}

            {tab === 'historicos' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                    Histórico de Inspeções ({data.histories.inspections.length})
                  </div>
                  <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                    {data.histories.inspections.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400">Sem inspeções registradas.</div>
                    ) : (
                      data.histories.inspections.map((i) => (
                        <div key={i.id} className="p-3.5 text-xs">
                          <div className="font-bold text-slate-900">{eqLabel(i.equipmentId)}</div>
                          <div className="text-slate-500">
                            {new Date(i.startedAt).toLocaleDateString('pt-BR')} · Remanescente: <strong>{i.remainingConditionPercent ?? '-'}%</strong>
                          </div>
                          {i.technicalNotes && <div className="text-slate-600 mt-1">{i.technicalNotes}</div>}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                    Histórico de Substituições ({data.histories.replacements.length})
                  </div>
                  <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                    {data.histories.replacements.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400">Sem substituições registradas.</div>
                    ) : (
                      data.histories.replacements.map((r) => (
                        <div key={r.id} className="p-3.5 text-xs">
                          <div className="font-bold text-slate-900">{eqLabel(r.equipmentId)}</div>
                          <div className="text-slate-500">{new Date(r.startedAt).toLocaleDateString('pt-BR')}</div>
                          {r.technicalNotes && <div className="text-slate-600 mt-1">{r.technicalNotes}</div>}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                    Histórico de Instalações ({data.histories.installations.length})
                  </div>
                  <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                    {data.histories.installations.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400">Sem instalações registradas.</div>
                    ) : (
                      data.histories.installations.map((inst) => (
                        <div key={inst.id} className="p-3.5 text-xs">
                          <div className="font-bold text-slate-900">{eqLabel(inst.equipmentId)}</div>
                          <div className="text-slate-500">{new Date(inst.startedAt).toLocaleDateString('pt-BR')}</div>
                          {inst.technicalNotes && <div className="text-slate-600 mt-1">{inst.technicalNotes}</div>}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {tab === 'ordens' && (
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                  Ordens de Serviço & Atividades Programadas ({data.workOrders.length})
                </div>
                <div className="divide-y divide-slate-100">
                  {data.workOrders.length === 0 ? (
                    <div className="p-6 text-center text-sm text-slate-400">Nenhuma ordem de serviço registrada.</div>
                  ) : (
                    data.workOrders.map((wo) => (
                      <div key={wo.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold">{wo.orderNumber}</span>
                            {wo.clientWorkOrderRef && (
                              <span className="text-xs text-slate-500">(OS Cliente: {wo.clientWorkOrderRef})</span>
                            )}
                            <span className="text-xs px-2 py-0.5 rounded bg-slate-100 font-semibold">{wo.priority}</span>
                          </div>
                          <div className="text-slate-700 mt-1">{wo.description}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {wo.activityType} · Programação:{' '}
                            {wo.scheduledDate ? new Date(wo.scheduledDate).toLocaleDateString('pt-BR') : 'A agendar'}
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-800 text-xs font-bold">
                          {wo.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {tab === 'recomendacoes' && (
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                  Recomendações Técnicas ({data.recommendations.length})
                </div>
                <div className="divide-y divide-slate-100">
                  {data.recommendations.length === 0 ? (
                    <div className="p-6 text-center text-sm text-slate-400">
                      Nenhuma recomendação técnica pendente.
                    </div>
                  ) : (
                    data.recommendations.map((rec) => (
                      <div key={rec.activityId} className="p-4 text-sm">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="font-bold text-slate-800">{eqLabel(rec.equipmentId)}</span>
                          <span>
                            {new Date(rec.date).toLocaleDateString('pt-BR')}
                            {rec.remainingConditionPercent !== null ? ` · Remanescente: ${rec.remainingConditionPercent}%` : ''}
                          </span>
                        </div>
                        <div className="text-slate-800 mt-1">{rec.recommendations}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

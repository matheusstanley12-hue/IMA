'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileDown, CheckCircle2, Globe, X, XCircle } from 'lucide-react';
import { hasPermission } from '@proflux/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch, downloadProtectedFile, getSession } from '@/lib/api';

interface ReportItem {
  id: string;
  reportCode: string;
  year: number;
  month: number;
  approvalStatus: string;
  validationNotes: string | null;
  createdAt: string;
  clientName?: string;
  unitName?: string;
  areaName?: string;
  tagCode?: string;
  equipmentModel?: string;
}

export default function RelatoriosPage() {
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [clients, setClients] = useState<Array<{ id: string; tradeName: string }>>([]);
  const [units, setUnits] = useState<Array<{ id: string; clientId: string; name: string }>>([]);
  const [areas, setAreas] = useState<Array<{ id: string; unitId: string; name: string }>>([]);

  const [clientId, setClientId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [year, setYear] = useState('');
  const [month, setMonth] = useState('');
  const [approvalStatus, setApprovalStatus] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [canPublish, setCanPublish] = useState(false);
  const [rejectModal, setRejectModal] = useState<{ report: ReportItem; notes: string } | null>(null);
  const [rejectSaving, setRejectSaving] = useState(false);

  useEffect(() => {
    const s = getSession();
    setCanPublish(Boolean(s && hasPermission(s.user.role, 'reports:publish')));
  }, []);

  const load = useCallback(async () => {
    const qs = new URLSearchParams();
    if (clientId) qs.set('clientId', clientId);
    if (unitId) qs.set('unitId', unitId);
    if (areaId) qs.set('areaId', areaId);
    if (year) qs.set('year', year);
    if (month) qs.set('month', month);
    if (approvalStatus) qs.set('approvalStatus', approvalStatus);
    const res = await apiFetch<{ items: ReportItem[] }>(`/api/reports?${qs.toString()}`);
    setReports(res.items);
  }, [clientId, unitId, areaId, year, month, approvalStatus]);

  useEffect(() => {
    Promise.all([
      apiFetch<{ items: Array<{ id: string; tradeName: string }> }>('/api/clients'),
      apiFetch<{ items: Array<{ id: string; clientId: string; name: string }> }>('/api/units'),
      apiFetch<{ items: Array<{ id: string; unitId: string; name: string }> }>('/api/areas'),
    ])
      .then(([c, u, a]) => {
        setClients(c.items);
        setUnits(u.items);
        setAreas(a.items);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, [load]);

  const validateReport = async (id: string, nextStatus: string) => {
    if (nextStatus === 'REJEITADO') {
      const target = reports.find((x) => x.id === id);
      if (target) {
        setRejectModal({ report: target, notes: target.validationNotes ?? '' });
        return;
      }
    }
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/reports/${id}/validate`, {
        method: 'PATCH',
        body: JSON.stringify({ approvalStatus: nextStatus }),
      });
      setMsg(`Relatório atualizado para ${nextStatus}.`);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao atualizar status do relatório.');
    }
  };

  const confirmRejectReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModal) return;
    setErr(null);
    setMsg(null);
    setRejectSaving(true);
    try {
      await apiFetch(`/api/reports/${rejectModal.report.id}/validate`, {
        method: 'PATCH',
        body: JSON.stringify({
          approvalStatus: 'REJEITADO',
          validationNotes: rejectModal.notes.trim() || 'Revisão solicitada pelo supervisor.',
        }),
      });
      setMsg(`Relatório ${rejectModal.report.reportCode} devolvido para correção.`);
      setRejectModal(null);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao rejeitar relatório.');
    } finally {
      setRejectSaving(false);
    }
  };

  const handleDownloadPdf = async (r: ReportItem) => {
    setErr(null);
    try {
      await downloadProtectedFile(`/api/reports/${r.id}/pdf`, `${r.reportCode}.pdf`);
      setMsg(`PDF ${r.reportCode}.pdf baixado com sucesso.`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao gerar PDF.');
    }
  };

  const filteredUnits = clientId ? units.filter((u) => u.clientId === clientId) : units;
  const filteredAreas = unitId ? areas.filter((a) => a.unitId === unitId) : areas;
  const currentYear = new Date().getFullYear();

  return (
    <AppShell
      title="Relatórios Técnicos & Fluxo de Aprovação"
      subtitle="Organizados por cliente, unidade operacional, área, ano e mês — geração automática em PDF com evidências e assinatura"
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
            setAreaId('');
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
        >
          <option value="">Todos os clientes</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.tradeName}</option>)}
        </select>
        <select
          value={unitId}
          onChange={(e) => {
            setUnitId(e.target.value);
            setAreaId('');
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
        >
          <option value="">Todas as unidades</option>
          {filteredUnits.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <select
          value={areaId}
          onChange={(e) => setAreaId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
        >
          <option value="">Todas as áreas</option>
          {filteredAreas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select
          value={year}
          onChange={(e) => setYear(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
        >
          <option value="">Todos os anos</option>
          {[currentYear, currentYear - 1, currentYear - 2].map((y) => (
            <option key={y} value={String(y)}>{y}</option>
          ))}
        </select>
        <select
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
        >
          <option value="">Todos os meses</option>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <option key={m} value={String(m)}>Mês {String(m).padStart(2, '0')}</option>
          ))}
        </select>
        <select
          value={approvalStatus}
          onChange={(e) => setApprovalStatus(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
        >
          <option value="">Todos os status</option>
          <option value="PENDENTE_VALIDACAO">Pendente Validação</option>
          <option value="APROVADO">Aprovado</option>
          <option value="PUBLICADO">Publicado</option>
          <option value="REJEITADO">Rejeitado</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 font-bold text-sm">
          Relatórios Gerados ({reports.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Código</th>
                <th className="px-4 py-3">Cliente / Unidade / Área</th>
                <th className="px-4 py-3">TAG / Equipamento</th>
                <th className="px-4 py-3">Competência</th>
                <th className="px-4 py-3">Status de Aprovação</th>
                <th className="px-4 py-3">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reports.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Nenhum relatório técnico encontrado com os filtros aplicados.
                  </td>
                </tr>
              ) : (
                reports.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-bold font-mono">{r.reportCode}</td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-semibold text-slate-900">{r.clientName ?? '-'}</div>
                      <div className="text-slate-500">{r.unitName ?? '-'} · {r.areaName ?? '-'}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-bold">{r.tagCode ?? '-'}</div>
                      <div className="text-slate-500">{r.equipmentModel ?? '-'}</div>
                    </td>
                    <td className="px-4 py-3">
                      {String(r.month).padStart(2, '0')}/{r.year}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                          r.approvalStatus === 'PUBLICADO'
                            ? 'bg-emerald-100 text-emerald-800'
                            : r.approvalStatus === 'APROVADO'
                              ? 'bg-sky-100 text-sky-800'
                              : r.approvalStatus === 'REJEITADO'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {r.approvalStatus}
                      </span>
                      {r.validationNotes && (
                        <div className="text-[11px] text-slate-500 mt-1">{r.validationNotes}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleDownloadPdf(r)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#04132B] text-white text-xs font-semibold cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        PDF
                      </button>
                      {r.approvalStatus !== 'APROVADO' && r.approvalStatus !== 'PUBLICADO' && (
                        <button
                          type="button"
                          onClick={() => validateReport(r.id, 'APROVADO')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#2B7FFF] text-white text-xs font-semibold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Aprovar
                        </button>
                      )}
                      {canPublish && r.approvalStatus !== 'PUBLICADO' && (
                        <button
                          type="button"
                          onClick={() => validateReport(r.id, 'PUBLICADO')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          Publicar p/ Cliente
                        </button>
                      )}
                      {r.approvalStatus !== 'REJEITADO' && (
                        <button
                          type="button"
                          onClick={() => validateReport(r.id, 'REJEITADO')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Rejeitar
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

      {rejectModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={confirmRejectReport}
            className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl border border-slate-200"
          >
            <div className="px-5 py-3.5 bg-red-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <XCircle className="w-4 h-4" />
                <div>
                  <h3 className="font-bold text-sm">Rejeitar {rejectModal.report.reportCode}</h3>
                  <p className="text-[11px] text-red-100">
                    {rejectModal.report.clientName} · {rejectModal.report.tagCode}
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setRejectModal(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Foto escura / fora de foco',
                  'Falta medição de desgaste',
                  'TAG ou equipamento incorreto',
                  'Falta assinatura ou documento SMS',
                ].map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() =>
                      setRejectModal((prev) =>
                        prev
                          ? {
                              ...prev,
                              notes: prev.notes.trim() ? `${prev.notes.trim()}; ${reason}` : reason,
                            }
                          : null
                      )
                    }
                    className="px-2 py-1 rounded-full bg-red-50 border border-red-200 text-red-800 hover:bg-red-100 text-[10.5px] font-semibold cursor-pointer"
                  >
                    + {reason}
                  </button>
                ))}
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Motivo da rejeição / orientação ao inspetor</label>
                <textarea
                  rows={3}
                  required
                  value={rejectModal.notes}
                  onChange={(e) => setRejectModal({ ...rejectModal, notes: e.target.value })}
                  placeholder="Explique o que precisa ser corrigido antes de aprovar..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRejectModal(null)}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={rejectSaving}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {rejectSaving ? 'Enviando...' : 'Confirmar Rejeição'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}

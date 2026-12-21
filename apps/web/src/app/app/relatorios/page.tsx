'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileDown, CheckCircle2, Globe, XCircle } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch, downloadProtectedFile } from '@/lib/api';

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
  const [clientId, setClientId] = useState('');
  const [approvalStatus, setApprovalStatus] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const qs = new URLSearchParams();
    if (clientId) qs.set('clientId', clientId);
    if (approvalStatus) qs.set('approvalStatus', approvalStatus);
    const res = await apiFetch<{ items: ReportItem[] }>(`/api/reports?${qs.toString()}`);
    setReports(res.items);
  }, [clientId, approvalStatus]);

  useEffect(() => {
    apiFetch<{ items: Array<{ id: string; tradeName: string }> }>('/api/clients')
      .then((r) => setClients(r.items))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, [load]);

  const validateReport = async (id: string, nextStatus: string) => {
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

  const handleDownloadPdf = async (r: ReportItem) => {
    setErr(null);
    try {
      await downloadProtectedFile(`/api/reports/${r.id}/pdf`, `${r.reportCode}.pdf`);
      setMsg(`PDF ${r.reportCode}.pdf baixado com sucesso.`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao gerar PDF.');
    }
  };

  return (
    <AppShell
      title="Relatórios Técnicos & Fluxo de Aprovação"
      subtitle="Organizados por cliente, unidade, área, ano e mês — geração automática em PDF"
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

      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 flex flex-wrap gap-3">
        <select
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm min-w-[200px]"
        >
          <option value="">Todos os clientes</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.tradeName}</option>)}
        </select>
        <select
          value={approvalStatus}
          onChange={(e) => setApprovalStatus(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm min-w-[200px]"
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
                    Nenhum relatório técnico gerado ainda. Registre uma atividade no App de Campo.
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
                      {r.approvalStatus !== 'PUBLICADO' && (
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
    </AppShell>
  );
}

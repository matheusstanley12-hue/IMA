'use client';

import { useCallback, useEffect, useState } from 'react';
import { hasPermission } from '@proflux/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch, getSession } from '@/lib/api';

interface AlertItem {
  id: string;
  alertType: string;
  severity: 'VERDE' | 'AMARELO' | 'VERMELHO';
  title: string;
  message: string;
  status: string;
  createdAt: string;
  clientName?: string;
  unitName?: string | null;
  equipmentModel?: string | null;
}

interface AlertParams {
  greenMinPercent: number;
  yellowMinPercent: number;
  noReportAlertDays: number;
  escalationAlertDays: number;
  emailEnabled: boolean;
  whatsappEnabled: boolean;
  emailConfigJson?: Record<string, unknown>;
  whatsappConfigJson?: Record<string, unknown>;
}

export default function AlertasPage() {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [params, setParams] = useState<AlertParams>({
    greenMinPercent: 60,
    yellowMinPercent: 40,
    noReportAlertDays: 60,
    escalationAlertDays: 90,
    emailEnabled: false,
    whatsappEnabled: false,
    emailConfigJson: {},
    whatsappConfigJson: {},
  });
  const [emailCfg, setEmailCfg] = useState({ host: '', port: '587', fromEmail: '', recipients: '' });
  const [waCfg, setWaCfg] = useState({ providerUrl: '', phoneNumber: '', instanceId: '' });

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [canConfigure, setCanConfigure] = useState(false);

  useEffect(() => {
    const s = getSession();
    setCanConfigure(Boolean(s && hasPermission(s.user.role, 'alerts:configure')));
  }, []);

  const loadAlerts = useCallback(async () => {
    const qs = new URLSearchParams();
    if (statusFilter) qs.set('status', statusFilter);
    if (severityFilter) qs.set('severity', severityFilter);
    const aRes = await apiFetch<{ items: AlertItem[] }>(`/api/alerts?${qs.toString()}`);
    setAlerts(aRes.items);
  }, [statusFilter, severityFilter]);

  const loadParams = useCallback(async () => {
    const pRes = await apiFetch<{ parameters: AlertParams }>('/api/alerts/parameters');
    setParams(pRes.parameters);
    const ec = (pRes.parameters.emailConfigJson ?? {}) as Record<string, string>;
    const wc = (pRes.parameters.whatsappConfigJson ?? {}) as Record<string, string>;
    setEmailCfg({
      host: ec.host ?? '',
      port: ec.port ?? '587',
      fromEmail: ec.fromEmail ?? '',
      recipients: ec.recipients ?? '',
    });
    setWaCfg({
      providerUrl: wc.providerUrl ?? '',
      phoneNumber: wc.phoneNumber ?? '',
      instanceId: wc.instanceId ?? '',
    });
  }, []);

  const load = useCallback(async () => {
    await Promise.all([loadAlerts(), loadParams()]);
  }, [loadAlerts, loadParams]);

  useEffect(() => {
    loadParams().catch((e) => setErr(e.message));
  }, [loadParams]);

  useEffect(() => {
    loadAlerts().catch((e) => setErr(e.message));
  }, [loadAlerts]);

  const handleSaveParams = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      await apiFetch('/api/alerts/parameters', {
        method: 'PATCH',
        body: JSON.stringify({
          greenMinPercent: params.greenMinPercent,
          yellowMinPercent: params.yellowMinPercent,
          noReportAlertDays: params.noReportAlertDays,
          escalationAlertDays: params.escalationAlertDays,
          emailEnabled: params.emailEnabled,
          whatsappEnabled: params.whatsappEnabled,
          emailConfigJson: emailCfg,
          whatsappConfigJson: waCfg,
        }),
      });
      setMsg('Parâmetros e configurações de notificação salvos no banco de dados.');
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao salvar parâmetros.');
    } finally {
      setBusy(false);
    }
  };

  const handleEvaluate = async () => {
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ evaluatedEquipments: number; alertsCreated: number }>(
        '/api/alerts/evaluate',
        { method: 'POST', body: JSON.stringify({}) }
      );
      setMsg(
        `Motor de alertas executado: ${res.evaluatedEquipments} equipamentos avaliados, ${res.alertsCreated} novos alertas gerados.`
      );
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao executar verificação de alertas.');
    } finally {
      setBusy(false);
    }
  };

  const updateAlertStatus = async (id: string, status: string) => {
    setErr(null);
    try {
      await apiFetch(`/api/alerts/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setMsg(`Alerta atualizado para ${status}.`);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao atualizar alerta.');
    }
  };

  return (
    <AppShell
      title="Alertas Inteligentes & Parâmetros"
      subtitle="Limites configuráveis (Verde >= 60%, Amarelo < 60%, Vermelho < 40%) e escalonamento 60/90 dias"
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

      <form onSubmit={handleSaveParams} className="bg-white rounded-xl border border-slate-200 p-5 mb-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Parâmetros Editáveis pelo Gestor</h2>
            <p className="text-xs text-slate-500">
              Percentuais interpretados como <strong>condição remanescente útil da lâmina</strong> (sujeitos à homologação).
            </p>
          </div>
          {canConfigure && (
            <button
              type="button"
              disabled={busy}
              onClick={handleEvaluate}
              className="px-3 py-2 rounded-lg bg-[#04132B] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Executar Verificação de Vencimentos (60d / 90d)
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-emerald-700 mb-1">
              Verde — Mínimo (%)
            </label>
            <input
              type="number"
              value={params.greenMinPercent}
              onChange={(e) => setParams({ ...params, greenMinPercent: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-amber-700 mb-1">
              Amarelo — Mínimo (%)
            </label>
            <input
              type="number"
              value={params.yellowMinPercent}
              onChange={(e) => setParams({ ...params, yellowMinPercent: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Sem Relatório (dias)
            </label>
            <input
              type="number"
              value={params.noReportAlertDays}
              onChange={(e) => setParams({ ...params, noReportAlertDays: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-red-700 mb-1">
              Escalonamento Crítico (dias)
            </label>
            <input
              type="number"
              value={params.escalationAlertDays}
              onChange={(e) => setParams({ ...params, escalationAlertDays: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
        </div>

        <div className="space-y-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-6 text-xs text-slate-700">
            <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={params.emailEnabled}
                onChange={(e) => setParams({ ...params, emailEnabled: e.target.checked })}
              />
              Habilitar Notificações por E-mail (SMTP)
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={params.whatsappEnabled}
                onChange={(e) => setParams({ ...params, whatsappEnabled: e.target.checked })}
              />
              Habilitar Integração WhatsApp Business API
            </label>
          </div>

          {params.emailEnabled && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <input
                placeholder="Servidor SMTP (ex: smtp.office365.com)"
                value={emailCfg.host}
                onChange={(e) => setEmailCfg({ ...emailCfg, host: e.target.value })}
                className="px-2.5 py-2 rounded border border-slate-300 bg-white"
              />
              <input
                placeholder="Porta (587)"
                value={emailCfg.port}
                onChange={(e) => setEmailCfg({ ...emailCfg, port: e.target.value })}
                className="px-2.5 py-2 rounded border border-slate-300 bg-white"
              />
              <input
                placeholder="Remetente (alertas@empresa.com.br)"
                value={emailCfg.fromEmail}
                onChange={(e) => setEmailCfg({ ...emailCfg, fromEmail: e.target.value })}
                className="px-2.5 py-2 rounded border border-slate-300 bg-white"
              />
              <input
                placeholder="Destinatários (separados por vírgula)"
                value={emailCfg.recipients}
                onChange={(e) => setEmailCfg({ ...emailCfg, recipients: e.target.value })}
                className="px-2.5 py-2 rounded border border-slate-300 bg-white"
              />
            </div>
          )}

          {params.whatsappEnabled && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <input
                placeholder="Endpoint / Webhook API WhatsApp"
                value={waCfg.providerUrl}
                onChange={(e) => setWaCfg({ ...waCfg, providerUrl: e.target.value })}
                className="px-2.5 py-2 rounded border border-slate-300 bg-white"
              />
              <input
                placeholder="Telefone / Grupo destino (+55...)"
                value={waCfg.phoneNumber}
                onChange={(e) => setWaCfg({ ...waCfg, phoneNumber: e.target.value })}
                className="px-2.5 py-2 rounded border border-slate-300 bg-white"
              />
              <input
                placeholder="ID da Instância"
                value={waCfg.instanceId}
                onChange={(e) => setWaCfg({ ...waCfg, instanceId: e.target.value })}
                className="px-2.5 py-2 rounded border border-slate-300 bg-white"
              />
            </div>
          )}
        </div>

        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px]">
          Nota: as configurações de SMTP (E-mail) e WhatsApp são salvas no banco para futura integração com provedor externo — o disparo automático externo ainda não está ativo neste ambiente.
        </div>

        {canConfigure && (
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
          >
            {busy ? 'Salvando...' : 'Salvar Parâmetros'}
          </button>
        )}
      </form>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <span className="font-bold text-sm">Alertas Registrados ({alerts.length})</span>
          <div className="flex items-center gap-2 text-xs">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300"
            >
              <option value="">Todos os status</option>
              <option value="ABERTO">Aberto</option>
              <option value="RECONHECIDO">Reconhecido</option>
              <option value="RESOLVIDO">Resolvido</option>
            </select>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300"
            >
              <option value="">Todas severidades</option>
              <option value="VERMELHO">Vermelho (Crítico)</option>
              <option value="AMARELO">Amarelo (Atenção)</option>
              <option value="VERDE">Verde</option>
            </select>
          </div>
        </div>
        <div className="divide-y divide-slate-100">
          {alerts.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-sm">Nenhum alerta encontrado com estes filtros.</div>
          ) : (
            alerts.map((a) => (
              <div key={a.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        a.severity === 'VERMELHO'
                          ? 'bg-red-100 text-red-800'
                          : a.severity === 'AMARELO'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {a.severity}
                    </span>
                    <span className="text-xs font-mono text-slate-500">{a.alertType}</span>
                    <span className="text-xs font-semibold text-slate-700">[{a.status}]</span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(a.createdAt).toLocaleString('pt-BR')}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 mt-1">{a.title}</div>
                  <div className="text-xs text-slate-600">{a.message}</div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Cliente: <strong>{a.clientName ?? '-'}</strong>
                    {a.unitName ? ` · Unidade: ${a.unitName}` : ''}
                    {a.equipmentModel ? ` · Equipamento: ${a.equipmentModel}` : ''}
                  </div>
                </div>
                {a.status !== 'RESOLVIDO' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => updateAlertStatus(a.id, 'RECONHECIDO')}
                      className="px-2.5 py-1.5 rounded bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
                    >
                      Reconhecer
                    </button>
                    <button
                      type="button"
                      onClick={() => updateAlertStatus(a.id, 'RESOLVIDO')}
                      className="px-2.5 py-1.5 rounded bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      Resolver
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}

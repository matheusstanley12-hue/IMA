'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface InstalledBaseData {
  kpis: {
    totalSoldEquipments: number;
    totalSuppliedEquipments: number;
    totalInstalled: number;
    activeEquipments: number;
    comodatoCount: number;
    totalBladesInstalled: number;
    coverageRatePercent: number | null;
    bladeReplacementRate: number | null;
  };
  byState: Array<{ state: string; count: number }>;
  byClient: Array<{ clientId: string; name: string; count: number; blades: number }>;
  byUnit?: Array<{ unitId: string; name: string; state: string; clientName: string; count: number; blades: number }>;
  byModel: Array<{ model: string; count: number }>;
}
interface ShipmentRow {
  id: string;
  clientName: string;
  shipmentDate: string;
  documentNumber: string | null;
  itemType: string;
  productModel: string;
  supplyMode: string;
  quantity: number;
}

export default function ParquePage() {
  const [data, setData] = useState<InstalledBaseData | null>(null);
  const [shipments, setShipments] = useState<ShipmentRow[]>([]);
  const [clients, setClients] = useState<Array<{ id: string; tradeName: string }>>([]);
  const [shipForm, setShipForm] = useState({
    clientId: '',
    documentNumber: '',
    itemType: 'EQUIPAMENTO',
    productModel: '',
    supplyMode: 'VENDA',
    quantity: '1',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [ib, cl, sh] = await Promise.all([
      apiFetch<InstalledBaseData>('/api/installed-base/overview'),
      apiFetch<{ items: Array<{ id: string; tradeName: string }> }>('/api/clients'),
      apiFetch<{ items: ShipmentRow[] }>('/api/installed-base/shipments'),
    ]);
    setData(ib);
    setClients(cl.items);
    setShipments(sh.items);
  }, []);

  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, [load]);

  const handleShipment = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    setSaving(true);
    try {
      await apiFetch('/api/installed-base/shipments', {
        method: 'POST',
        body: JSON.stringify({
          clientId: shipForm.clientId,
          shipmentDate: new Date().toISOString(),
          documentNumber: shipForm.documentNumber || null,
          itemType: shipForm.itemType,
          productModel: shipForm.productModel,
          supplyMode: shipForm.supplyMode,
          quantity: Number(shipForm.quantity) || 1,
        }),
      });
      setShipForm({ ...shipForm, productModel: '', documentNumber: '' });
      setMsg('Remessa de fornecimento registrada separadamente das vendas e instalações.');
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao registrar remessa.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell
      title="Gestão do Parque Instalado"
      subtitle="Acompanhamento nacional com separação estrita entre vendidos, fornecidos e instalados"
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

      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            <div className="bg-white rounded-xl p-4 border border-slate-200">
              <div className="text-xs font-semibold text-slate-500 uppercase">Vendidos (Comercial)</div>
              <div className="text-2xl font-bold mt-1">{data.kpis.totalSoldEquipments}</div>
            </div>
            <div className="bg-white rounded-xl p-4 border border-slate-200">
              <div className="text-xs font-semibold text-slate-500 uppercase">Fornecidos (Remessas)</div>
              <div className="text-2xl font-bold mt-1">{data.kpis.totalSuppliedEquipments}</div>
            </div>
            <div className="bg-white rounded-xl p-4 border border-slate-200">
              <div className="text-xs font-semibold text-slate-500 uppercase">Instalados / Ativos</div>
              <div className="text-2xl font-bold text-[#F96302] mt-1">
                {data.kpis.totalInstalled} / {data.kpis.activeEquipments}
              </div>
              <div className="text-xs text-slate-500">Comodato: {data.kpis.comodatoCount}</div>
            </div>
            <div className="bg-white rounded-xl p-4 border border-slate-200">
              <div className="text-xs font-semibold text-slate-500 uppercase">
                Lâminas Instaladas
              </div>
              <div className="text-2xl font-bold mt-1">{data.kpis.totalBladesInstalled}</div>
              <div className="text-xs text-slate-500">
                Cobertura:{' '}
                {data.kpis.coverageRatePercent !== null ? `${data.kpis.coverageRatePercent}%` : '-'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col max-h-[300px]">
              <h3 className="text-sm font-bold mb-3 shrink-0">Equipamentos por Estado (UF)</h3>
              <div className="space-y-2 overflow-y-auto pr-1 flex-1">
                {data.byState.length === 0 ? (
                  <p className="text-xs text-slate-400">Sem equipamentos cadastrados.</p>
                ) : (
                  data.byState.map((s) => (
                    <div key={s.state} className="flex justify-between text-sm border-b border-slate-100 pb-1.5">
                      <span className="font-semibold">{s.state}</span>
                      <span>{s.count} un.</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col max-h-[300px]">
              <h3 className="text-sm font-bold mb-3 shrink-0">Equipamentos por Cliente</h3>
              <div className="space-y-2 overflow-y-auto pr-1 flex-1">
                {data.byClient.length === 0 ? (
                  <p className="text-xs text-slate-400">Nenhum cliente com equipamento instalado.</p>
                ) : (
                  data.byClient.map((c) => (
                    <div key={c.clientId} className="flex justify-between text-sm border-b border-slate-100 pb-1.5">
                      <span className="font-medium truncate">{c.name}</span>
                      <span className="shrink-0 text-slate-600">
                        {c.count} eq. ({c.blades} lâm.)
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col max-h-[300px]">
              <h3 className="text-sm font-bold mb-3 shrink-0">Modelos Instalados ({data.byModel.length})</h3>
              <div className="space-y-2 overflow-y-auto pr-1 flex-1">
                {data.byModel.length === 0 ? (
                  <p className="text-xs text-slate-400">Nenhum modelo cadastrado.</p>
                ) : (
                  data.byModel.map((m) => (
                    <div key={m.model} className="flex justify-between text-sm border-b border-slate-100 pb-1.5">
                      <span className="font-medium truncate">{m.model}</span>
                      <span className="shrink-0">{m.count}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}

      <form onSubmit={handleShipment} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">Registrar Remessa / Fornecimento</h3>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Cliente *</label>
            <select
              required
              value={shipForm.clientId}
              onChange={(e) => setShipForm({ ...shipForm, clientId: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            >
              <option value="">Selecione...</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.tradeName}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tipo</label>
            <select
              value={shipForm.itemType}
              onChange={(e) => setShipForm({ ...shipForm, itemType: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            >
              <option value="EQUIPAMENTO">Equipamento</option>
              <option value="LAMINA">Lâmina</option>
              <option value="COMPONENTE">Componente</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Modelo *</label>
            <input
              required
              placeholder="Ex: PU12 / PC10"
              value={shipForm.productModel}
              onChange={(e) => setShipForm({ ...shipForm, productModel: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Quantidade *</label>
            <input
              type="number"
              min={1}
              value={shipForm.quantity}
              onChange={(e) => setShipForm({ ...shipForm, quantity: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">NF / Remessa</label>
            <input
              placeholder="Ex: NF-1234"
              value={shipForm.documentNumber}
              onChange={(e) => setShipForm({ ...shipForm, documentNumber: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 rounded-lg bg-[#04132B] text-white font-semibold text-xs cursor-pointer disabled:opacity-50"
        >
          {saving ? 'Registrando...' : 'Registrar Fornecimento'}
        </button>
      </form>

      {/* Equipamentos por Unidade & Remessas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
            Equipamentos por Unidade Operacional ({data?.byUnit?.length ?? 0})
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.byUnit?.length ?? 0) === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">Nenhuma unidade com equipamento instalado.</div>
            ) : (
              data?.byUnit?.map((u) => (
                <div key={u.unitId} className="px-5 py-3 flex justify-between text-xs">
                  <div>
                    <div className="font-bold text-slate-900">{u.name} ({u.state})</div>
                    <div className="text-slate-500">{u.clientName}</div>
                  </div>
                  <div className="text-right font-semibold">{u.count} eq. · {u.blades} lâm.</div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
            Histórico de Remessas / Fornecimentos ({shipments.length})
          </div>
          <div className="divide-y divide-slate-100">
            {shipments.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">Nenhuma remessa registrada ainda.</div>
            ) : (
              shipments.map((s) => (
                <div key={s.id} className="px-5 py-3 flex justify-between text-xs">
                  <div>
                    <div className="font-bold text-slate-900">{s.productModel} ({s.itemType} x{s.quantity})</div>
                    <div className="text-slate-500">{s.clientName} · {s.supplyMode} {s.documentNumber ? `· Doc ${s.documentNumber}` : ''}</div>
                  </div>
                  <div className="text-slate-400">{new Date(s.shipmentDate).toLocaleDateString('pt-BR')}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface CommercialIntel {
  kpis: {
    totalRevenueBrl: number;
    totalSalesCount: number;
    openOpportunities: number;
    equipmentsNeedingIntervention: number;
  };
  demandForecast: {
    sufficientData: boolean;
    message: string;
    estimatedMonthlyBlades: number | null;
  };
  topBladeBuyers: Array<{ clientId: string; clientName: string; bladeQuantity: number; revenueBrl: number }>;
  topSellingModels: Array<{ model: string; quantity: number; revenueBrl: number }>;
  monthlyConsumption: Array<{ month: string; quantity: number; revenueBrl: number }>;
  nearReplacement: Array<{
    equipmentId: string;
    clientName: string;
    model: string;
    bladeModel: string | null;
    bladeQuantity: number;
    remainingConditionPercent: number;
    operationalCondition: string;
  }>;
  opportunities: Array<{
    id: string;
    clientName?: string;
    equipmentModel?: string;
    triggerReason: string;
    recommendedProduct: string;
    recommendedQuantity: number;
    remainingConditionPercent: number | null;
    status: string;
    createdAt: string;
  }>;
}

interface SaleItem {
  id: string;
  clientId: string;
  saleDate: string;
  invoiceNumber: string | null;
  itemType: string;
  productModel: string;
  quantity: number;
  totalPriceBrl: number;
}

export default function ComercialPage() {
  const [data, setData] = useState<CommercialIntel | null>(null);
  const [sales, setSales] = useState<SaleItem[]>([]);
  const [clients, setClients] = useState<Array<{ id: string; tradeName: string }>>([]);
  const [saleForm, setSaleForm] = useState({
    clientId: '',
    invoiceNumber: '',
    itemType: 'LAMINA',
    productModel: '',
    bladeMaterial: 'Poliuretano 90A',
    quantity: '6',
    unitPriceBrl: '450',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [intel, cl, sRes] = await Promise.all([
      apiFetch<CommercialIntel>('/api/commercial/intelligence'),
      apiFetch<{ items: Array<{ id: string; tradeName: string }> }>('/api/clients'),
      apiFetch<{ items: SaleItem[] }>('/api/commercial/sales'),
    ]);
    setData(intel);
    setClients(cl.items);
    setSales(sRes.items);
  }, []);

  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, [load]);

  const handleCreateSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    setSaving(true);
    try {
      await apiFetch('/api/commercial/sales', {
        method: 'POST',
        body: JSON.stringify({
          clientId: saleForm.clientId,
          saleDate: new Date().toISOString(),
          invoiceNumber: saleForm.invoiceNumber || null,
          itemType: saleForm.itemType,
          productModel: saleForm.productModel,
          bladeMaterial: saleForm.bladeMaterial || null,
          quantity: Number(saleForm.quantity) || 1,
          unitPriceBrl: Number(saleForm.unitPriceBrl) || 0,
        }),
      });
      setSaleForm({ ...saleForm, invoiceNumber: '', productModel: '' });
      setMsg('Venda efetiva registrada (mantida separada de substituições em campo).');
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao registrar venda.');
    } finally {
      setSaving(false);
    }
  };

  const updateOppStatus = async (id: string, status: string) => {
    setErr(null);
    try {
      await apiFetch(`/api/commercial/opportunities/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setMsg(`Oportunidade atualizada para ${status}.`);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao atualizar oportunidade.');
    }
  };

  const clientName = (id: string) => clients.find((c) => c.id === id)?.tradeName ?? '-';

  return (
    <AppShell
      title="Inteligência Comercial"
      subtitle="Oportunidades vinculadas a evidências técnicas de campo e vendas efetivas separadas de substituições"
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
              <div className="text-xs font-semibold text-slate-500 uppercase">Faturamento Efetivo</div>
              <div className="text-2xl font-bold text-emerald-700 mt-1">
                R$ {data.kpis.totalRevenueBrl.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
              </div>
              <div className="text-xs text-slate-500">{data.kpis.totalSalesCount} vendas</div>
            </div>
            <div className="bg-white rounded-xl p-4 border border-slate-200">
              <div className="text-xs font-semibold text-slate-500 uppercase">Oportunidades Abertas</div>
              <div className="text-2xl font-bold text-[#F96302] mt-1">
                {data.kpis.openOpportunities}
              </div>
            </div>
            <div className="bg-white rounded-xl p-4 border border-slate-200">
              <div className="text-xs font-semibold text-slate-500 uppercase">
                Equipamentos p/ Intervenção
              </div>
              <div className="text-2xl font-bold text-red-600 mt-1">
                {data.kpis.equipmentsNeedingIntervention}
              </div>
            </div>
            <div className="bg-white rounded-xl p-4 border border-slate-200">
              <div className="text-xs font-semibold text-slate-500 uppercase">Previsão Mensal Lâminas</div>
              <div className="text-2xl font-bold mt-1">
                {data.demandForecast.sufficientData
                  ? `${data.demandForecast.estimatedMonthlyBlades} / mês`
                  : 'Em coleta'}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">{data.demandForecast.message}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                Oportunidades Geradas por Inspeções ({data.opportunities.length})
              </div>
              <div className="divide-y divide-slate-100">
                {data.opportunities.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-400">
                    Nenhuma oportunidade gerada ainda (criadas automaticamente quando condição remanescente &lt; 40%).
                  </div>
                ) : (
                  data.opportunities.map((o) => (
                    <div key={o.id} className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-[#2B7FFF]">
                          {o.clientName ?? '-'} · {o.equipmentModel ?? '-'}
                        </div>
                        <div className="text-sm font-bold text-slate-900">
                          {o.recommendedProduct} (x{o.recommendedQuantity})
                        </div>
                        <div className="text-xs text-slate-600">{o.triggerReason}</div>
                        <div className="text-[11px] text-[#F96302] font-semibold mt-1">
                          Status: {o.status}
                          {o.remainingConditionPercent !== null ? ` · Remanescente: ${o.remainingConditionPercent}%` : ''}
                        </div>
                      </div>
                      <select
                        value={o.status}
                        onChange={(e) => updateOppStatus(o.id, e.target.value)}
                        className="px-2 py-1 rounded border border-slate-300 text-xs"
                      >
                        <option value="IDENTIFICADA">Identificada</option>
                        <option value="QUALIFICADA">Qualificada</option>
                        <option value="PROPOSTA_ENVIADA">Proposta Enviada</option>
                        <option value="GANHA">Ganha</option>
                        <option value="PERDIDA">Perdida</option>
                        <option value="DESCARTADA">Descartada</option>
                      </select>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Equipments Near Replacement (<60%) */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
                Equipamentos Próximos da Substituição (&lt; 60%) ({data.nearReplacement.length})
              </div>
              <div className="divide-y divide-slate-100">
                {data.nearReplacement.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-400">
                    Nenhum equipamento abaixo de 60% de condição remanescente no momento.
                  </div>
                ) : (
                  data.nearReplacement.map((n) => (
                    <div key={n.equipmentId} className="p-4 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-bold text-slate-900">{n.clientName} — {n.model}</div>
                        <div className="text-slate-500">
                          Lâmina: {n.bladeModel ?? 'Padrão'} (x{n.bladeQuantity})
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full font-bold ${
                          n.remainingConditionPercent < 40
                            ? 'bg-red-100 text-red-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {n.remainingConditionPercent}% ({n.operationalCondition})
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Top Buyers, Top Selling Models & Monthly Consumption */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h3 className="text-sm font-bold mb-3">Clientes que Mais Compram Lâminas</h3>
              {data.topBladeBuyers.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhuma venda de lâmina registrada.</p>
              ) : (
                <div className="space-y-2">
                  {data.topBladeBuyers.map((b) => (
                    <div
                      key={b.clientId}
                      className="flex justify-between items-center p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                    >
                      <span className="font-semibold">{b.clientName}</span>
                      <span>
                        {b.bladeQuantity} un. — R$ {b.revenueBrl.toLocaleString('pt-BR')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h3 className="text-sm font-bold mb-3">Modelos com Maior Volume de Vendas</h3>
              {data.topSellingModels.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhuma venda registrada.</p>
              ) : (
                <div className="space-y-2">
                  {data.topSellingModels.map((m) => (
                    <div
                      key={m.model}
                      className="flex justify-between items-center p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                    >
                      <span className="font-semibold">{m.model}</span>
                      <span>
                        {m.quantity} un. — R$ {m.revenueBrl.toLocaleString('pt-BR')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h3 className="text-sm font-bold mb-3">Consumo / Vendas Mensais</h3>
              {data.monthlyConsumption.length === 0 ? (
                <p className="text-xs text-slate-400">Sem histórico mensal de vendas ainda.</p>
              ) : (
                <div className="space-y-2">
                  {data.monthlyConsumption.map((mc) => (
                    <div
                      key={mc.month}
                      className="flex justify-between items-center p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                    >
                      <span className="font-mono font-bold">{mc.month}</span>
                      <span>
                        {mc.quantity} itens — R$ {mc.revenueBrl.toLocaleString('pt-BR')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Register Effective Sale */}
      <form onSubmit={handleCreateSale} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 mb-6">
        <h3 className="text-sm font-bold text-slate-900">Registrar Venda Efetiva (NF Comercial)</h3>
        <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Cliente *</label>
            <select
              required
              value={saleForm.clientId}
              onChange={(e) => setSaleForm({ ...saleForm, clientId: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            >
              <option value="">Selecione...</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.tradeName}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tipo</label>
            <select
              value={saleForm.itemType}
              onChange={(e) => setSaleForm({ ...saleForm, itemType: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            >
              <option value="LAMINA">Lâmina</option>
              <option value="EQUIPAMENTO">Equipamento</option>
              <option value="COMPONENTE">Componente</option>
              <option value="SERVICO">Serviço</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Modelo *</label>
            <input
              required
              placeholder="Ex: PU12"
              value={saleForm.productModel}
              onChange={(e) => setSaleForm({ ...saleForm, productModel: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Quantidade *</label>
            <input
              type="number"
              min={1}
              value={saleForm.quantity}
              onChange={(e) => setSaleForm({ ...saleForm, quantity: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Valor Unit. (R$)</label>
            <input
              type="number"
              step="0.01"
              value={saleForm.unitPriceBrl}
              onChange={(e) => setSaleForm({ ...saleForm, unitPriceBrl: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nº NF</label>
            <input
              placeholder="Ex: NF-9901"
              value={saleForm.invoiceNumber}
              onChange={(e) => setSaleForm({ ...saleForm, invoiceNumber: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
        >
          {saving ? 'Registrando...' : 'Registrar Venda'}
        </button>
      </form>

      {/* Recent Sales Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">
          Histórico de Vendas Registradas ({sales.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Data</th>
                <th className="px-4 py-2.5">Cliente</th>
                <th className="px-4 py-2.5">NF</th>
                <th className="px-4 py-2.5">Tipo</th>
                <th className="px-4 py-2.5">Produto</th>
                <th className="px-4 py-2.5">Qtd</th>
                <th className="px-4 py-2.5">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sales.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                    Nenhuma venda comercial lançada ainda.
                  </td>
                </tr>
              ) : (
                sales.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2.5">{new Date(s.saleDate).toLocaleDateString('pt-BR')}</td>
                    <td className="px-4 py-2.5 font-medium">{clientName(s.clientId)}</td>
                    <td className="px-4 py-2.5 font-mono">{s.invoiceNumber ?? '-'}</td>
                    <td className="px-4 py-2.5">{s.itemType}</td>
                    <td className="px-4 py-2.5 font-medium">{s.productModel}</td>
                    <td className="px-4 py-2.5">{s.quantity}</td>
                    <td className="px-4 py-2.5 font-bold text-emerald-700">
                      R$ {s.totalPriceBrl.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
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

'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Coins,
  Factory,
  Filter,
  Layers,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Mountain,
  RefreshCw,
  Search,
  Settings,
  Target,
  TrendingDown,
  TrendingUp,
  Wrench,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ClientBrandIcon } from '@/components/AssetTree';
import { OperationsMapPanel } from '@/components/OperationsMapPanel';
import { apiFetch } from '@/lib/api';

interface CostConfig {
  defaultBladePriceBrl?: number | null;
  bladePriceByModel?: Record<string, number>;
  referenceLifeHoursByType?: Record<string, number>;
}

interface ExecutiveDashboardData {
  generatedAt: string;
  period: { start: string; end: string };
  thresholds: { greenMin: number; yellowMin: number };
  filters: {
    clients: Array<{ id: string; name: string }>;
    units: Array<{ id: string; clientId: string; name: string }>;
    areas: Array<{ id: string; unitId: string; clientId: string; name: string }>;
    equipmentTypes: string[];
    componentTypes: string[];
  };
  kpis: {
    empresas: number;
    unidades: number;
    transportadores: number;
    componentesIma: number;
    inspecoesPeriodo: number;
    intervencoesPeriodo: number;
    economiaEstimadaBrl: number | null;
  };
  statusComponentes: {
    operacional: number;
    atencao: number;
    critico: number;
    semInspecao: number;
    total: number;
  };
  proximasSubstituicoes: {
    ate30: number;
    de31a60: number;
    de61a90: number;
    acima90: number;
    semProjecao: number;
    total: number;
  };
  desempenhoProdutos: Array<{ type: string; avgLifeHours: number; cycles: number }>;
  evolucaoDesgaste: {
    months: string[];
    series: Array<{ type: string; points: Array<number | null> }>;
  };
  custoOperacional: {
    configured: boolean;
    cyclesInPeriod: number;
    pricedCycles: number;
    custoPorHoraBrl: number | null;
    custoPorHoraVarPct: number | null;
    custoPorToneladaBrl: number | null;
    custoPorToneladaVarPct: number | null;
    economiaAcumuladaBrl: number | null;
    custoTotalBrl: number | null;
  } | null;
  topAtencao: Array<{
    equipmentId: string;
    tagId: string;
    clientId: string;
    clientName: string;
    unitName: string;
    tagCode: string;
    component: string;
    equipmentType: string;
    model: string;
    remainingPercent: number | null;
    wearPercent: number | null;
    projectedDate: string | null;
    daysToSwap: number | null;
  }>;
  parquePorCliente: Array<{
    clientId: string;
    clientName: string;
    unidades: number;
    transportadores: number;
    componentes: number;
    vidaUtilMediaHoras: number | null;
  }>;
  oportunidades: Array<{
    id: string;
    titulo: string;
    produto: string;
    clientName: string;
    unitName: string;
    valorBrl: number | null;
    status: string;
  }>;
  costConfig: CostConfig;
}

const SERIES_COLORS = ['#0B6EF3', '#F97316', '#16A34A', '#7C3AED', '#0EA5E9'];

const MONTH_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  const idx = Number(m) - 1;
  if (!Number.isFinite(idx) || idx < 0 || idx > 11) return ym;
  return `${MONTH_PT[idx]}/${y.slice(-2)}`;
}

function formatCurrencyCompact(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    return `R$ ${(value / 1_000_000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
  }
  if (abs >= 1_000) {
    return `R$ ${(value / 1_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`;
  }
  return `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatCurrencyFull(value: number | null | undefined, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

function shortComponentName(name: string): string {
  return name
    .replace(/Raspador Primário/i, 'Rasp. Prim.')
    .replace(/Raspador Secundário/i, 'Rasp. Sec.')
    .replace(/Raspador Terciário/i, 'Rasp. Terc.')
    .replace(/Limpador \(em V\)/i, 'Limpador V');
}

function oppStatusBadge(status: string) {
  switch (status) {
    case 'PROPOSTA_ENVIADA':
    case 'GANHA':
      return {
        label: status === 'GANHA' ? 'Implantada' : 'Em implantação',
        className: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
        icon: Settings,
      };
    case 'QUALIFICADA':
      return {
        label: 'Em análise',
        className: 'bg-sky-50 text-sky-700 border border-sky-200',
        icon: Search,
      };
    default:
      return {
        label: 'Planejada',
        className: 'bg-slate-100 text-slate-700 border border-slate-200',
        icon: Calendar,
      };
  }
}

function ConveyorMiniIcon() {
  return (
    <svg width="26" height="22" viewBox="0 0 28 22" fill="none" className="shrink-0 opacity-95">
      <line x1="5" y1="15" x2="20" y2="5" stroke="white" strokeWidth="2.2" strokeLinecap="round" />
      <line x1="8" y1="19" x2="23" y2="9" stroke="white" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="6.5" cy="17" r="2.6" stroke="white" strokeWidth="2" />
      <circle cx="21.5" cy="7" r="2.6" stroke="white" strokeWidth="2" />
    </svg>
  );
}

function KpiCard({
  icon,
  label,
  value,
  sub,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={`rounded-xl bg-gradient-to-br from-[#165AA6] via-[#114A8B] to-[#0B396E] text-white px-3 py-2.5 flex items-center gap-2.5 shadow-sm border border-[#1E6BC0]/40 min-w-0 ${
        onClick ? 'cursor-pointer hover:brightness-110 transition' : ''
      }`}
    >
      <div className="shrink-0 opacity-95">{icon}</div>
      <div className="min-w-0 leading-tight">
        <div className="text-[10.5px] font-medium text-sky-100/90 truncate">{label}</div>
        <div className="text-[20px] xl:text-[22px] font-black tracking-tight text-white truncate">
          {value}
        </div>
        {sub && <div className="text-[9.5px] text-sky-200/80 truncate">{sub}</div>}
      </div>
    </div>
  );
}

function PanelHeader({
  icon,
  title,
  right,
}: {
  icon: React.ReactNode;
  title: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="bg-[#0B325B] text-white px-3.5 py-2 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0">
        <span className="shrink-0 opacity-95">{icon}</span>
        <h2 className="text-[13px] font-bold tracking-tight truncate">{title}</h2>
      </div>
      {right}
    </div>
  );
}

const DEFAULT_FILTERS = {
  period: '6m',
  clientId: '',
  unitId: '',
  areaId: '',
  equipmentType: '',
  componentType: '',
};

export default function ExecutiveDashboardPage() {
  const router = useRouter();
  const [draftFilters, setDraftFilters] = useState(DEFAULT_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState(DEFAULT_FILTERS);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [filterOptions, setFilterOptions] = useState<ExecutiveDashboardData['filters']>({
    clients: [],
    units: [],
    areas: [],
    equipmentTypes: [],
    componentTypes: [],
  });
  const [data, setData] = useState<ExecutiveDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const mapSectionRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);

  // Cost configuration modal
  const [costModalOpen, setCostModalOpen] = useState(false);
  const [costSaving, setCostSaving] = useState(false);
  const [costMsg, setCostMsg] = useState<string | null>(null);
  const [defaultBladePrice, setDefaultBladePrice] = useState('');
  const [pricePrimary, setPricePrimary] = useState('');
  const [priceSecondary, setPriceSecondary] = useState('');
  const [priceCleaner, setPriceCleaner] = useState('');
  const [refPrimary, setRefPrimary] = useState('');
  const [refSecondary, setRefSecondary] = useState('');
  const [refCleaner, setRefCleaner] = useState('');

  const loadDashboard = useCallback(async (f: typeof DEFAULT_FILTERS) => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (f.period) qs.set('period', f.period);
      if (f.clientId) qs.set('clientId', f.clientId);
      if (f.unitId) qs.set('unitId', f.unitId);
      if (f.areaId) qs.set('areaId', f.areaId);
      if (f.equipmentType) qs.set('equipmentType', f.equipmentType);
      if (f.componentType) qs.set('componentType', f.componentType);
      const res = await apiFetch<ExecutiveDashboardData>(`/api/dashboard/executive?${qs.toString()}`);
      if (reqId !== requestIdRef.current) return;
      setData(res);
      setFilterOptions(res.filters);
    } catch (ex) {
      if (reqId !== requestIdRef.current) return;
      setError(ex instanceof Error ? ex.message : 'Erro ao carregar Dashboard Gerencial.');
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadDashboard(appliedFilters);
  }, [appliedFilters, refreshNonce, loadDashboard]);

  // Strict cascading dropdown options backed by persistent filterOptions cache
  const unitOptions = useMemo(
    () => filterOptions.units.filter((u) => !draftFilters.clientId || u.clientId === draftFilters.clientId),
    [filterOptions.units, draftFilters.clientId]
  );

  const areaOptions = useMemo(
    () =>
      filterOptions.areas.filter((a) => {
        if (draftFilters.unitId) return a.unitId === draftFilters.unitId;
        if (draftFilters.clientId) return a.clientId === draftFilters.clientId;
        return true;
      }),
    [filterOptions.areas, draftFilters.unitId, draftFilters.clientId]
  );

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (appliedFilters.period !== DEFAULT_FILTERS.period) count += 1;
    if (appliedFilters.clientId) count += 1;
    if (appliedFilters.unitId) count += 1;
    if (appliedFilters.areaId) count += 1;
    if (appliedFilters.equipmentType) count += 1;
    if (appliedFilters.componentType) count += 1;
    return count;
  }, [appliedFilters]);

  const updateAndApplyFilter = (patch: Partial<typeof DEFAULT_FILTERS>) => {
    setDraftFilters((prev) => {
      const next = { ...prev, ...patch };
      setAppliedFilters(next);
      return next;
    });
  };

  const handleApply = (e?: React.FormEvent) => {
    e?.preventDefault();
    setAppliedFilters({ ...draftFilters });
    setRefreshNonce((n) => n + 1);
  };

  const handleClear = () => {
    setDraftFilters(DEFAULT_FILTERS);
    setAppliedFilters(DEFAULT_FILTERS);
    setRefreshNonce((n) => n + 1);
  };

  const openCostModal = () => {
    const cfg = data?.costConfig ?? {};
    setDefaultBladePrice(cfg.defaultBladePriceBrl != null ? String(cfg.defaultBladePriceBrl) : '');
    setPricePrimary(cfg.bladePriceByModel?.PC10 != null ? String(cfg.bladePriceByModel.PC10) : '');
    setPriceSecondary(cfg.bladePriceByModel?.PU12 != null ? String(cfg.bladePriceByModel.PU12) : '');
    setPriceCleaner(cfg.bladePriceByModel?.V != null ? String(cfg.bladePriceByModel.V) : '');
    setRefPrimary(
      cfg.referenceLifeHoursByType?.['Raspador Primário'] != null
        ? String(cfg.referenceLifeHoursByType['Raspador Primário'])
        : ''
    );
    setRefSecondary(
      cfg.referenceLifeHoursByType?.['Raspador Secundário'] != null
        ? String(cfg.referenceLifeHoursByType['Raspador Secundário'])
        : ''
    );
    setRefCleaner(
      cfg.referenceLifeHoursByType?.['Limpador (em V)'] != null
        ? String(cfg.referenceLifeHoursByType['Limpador (em V)'])
        : ''
    );
    setCostMsg(null);
    setCostModalOpen(true);
  };

  const handleSaveCostConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setCostSaving(true);
    setCostMsg(null);
    try {
      const toNum = (s: string) => {
        const v = Number(String(s).replace(',', '.'));
        return s.trim() !== '' && Number.isFinite(v) && v >= 0 ? v : null;
      };
      const bladePriceByModel: Record<string, number> = {};
      const p1 = toNum(pricePrimary);
      const p2 = toNum(priceSecondary);
      const p3 = toNum(priceCleaner);
      if (p1 != null) bladePriceByModel.PC10 = p1;
      if (p2 != null) bladePriceByModel.PU12 = p2;
      if (p3 != null) bladePriceByModel.V = p3;

      const referenceLifeHoursByType: Record<string, number> = {};
      const r1 = toNum(refPrimary);
      const r2 = toNum(refSecondary);
      const r3 = toNum(refCleaner);
      if (r1 != null && r1 > 0) referenceLifeHoursByType['Raspador Primário'] = r1;
      if (r2 != null && r2 > 0) referenceLifeHoursByType['Raspador Secundário'] = r2;
      if (r3 != null && r3 > 0) referenceLifeHoursByType['Limpador (em V)'] = r3;

      await apiFetch('/api/dashboard/cost-config', {
        method: 'PUT',
        body: JSON.stringify({
          defaultBladePriceBrl: toNum(defaultBladePrice),
          bladePriceByModel,
          referenceLifeHoursByType,
        }),
      });
      setCostModalOpen(false);
      await loadDashboard(appliedFilters);
    } catch (ex) {
      setCostMsg(ex instanceof Error ? ex.message : 'Erro ao salvar parâmetros de custo.');
    } finally {
      setCostSaving(false);
    }
  };

  // Derived chart datasets
  const statusDonutData = useMemo(() => {
    if (!data) return [];
    const s = data.statusComponentes;
    return [
      { key: 'operacional', label: 'Operacional', value: s.operacional, color: '#16A34A' },
      { key: 'atencao', label: 'Em Atenção', value: s.atencao, color: '#F59E0B' },
      { key: 'critico', label: 'Crítico', value: s.critico, color: '#DC2626' },
      { key: 'semInspecao', label: 'Sem Inspeção', value: s.semInspecao, color: '#94A3B8' },
    ];
  }, [data]);

  const statusTotal = data?.statusComponentes.total ?? 0;
  const donutPieItems = statusDonutData.filter((d) => d.value > 0);

  const wearChartRows = useMemo(() => {
    if (!data) return [];
    return data.evolucaoDesgaste.months.map((m, i) => {
      const row: Record<string, string | number | null> = { month: formatMonthLabel(m) };
      for (const s of data.evolucaoDesgaste.series) {
        row[s.type] = s.points[i] ?? null;
      }
      return row;
    });
  }, [data]);

  const parqueTotals = useMemo(() => {
    if (!data || data.parquePorCliente.length === 0) {
      return { unidades: 0, transportadores: 0, componentes: 0, avgLife: null as number | null };
    }
    const unidades = data.parquePorCliente.reduce((s, r) => s + r.unidades, 0);
    const transportadores = data.parquePorCliente.reduce((s, r) => s + r.transportadores, 0);
    const componentes = data.parquePorCliente.reduce((s, r) => s + r.componentes, 0);
    const withLife = data.parquePorCliente.filter((r) => r.vidaUtilMediaHoras != null);
    const avgLife =
      withLife.length > 0
        ? Math.round(
            withLife.reduce((s, r) => s + (r.vidaUtilMediaHoras ?? 0), 0) / withLife.length
          )
        : null;
    return { unidades, transportadores, componentes, avgLife };
  }, [data]);

  const proxRows = useMemo(() => {
    const p = data?.proximasSubstituicoes;
    const tot = p?.total ?? 0;
    const pct = (v: number) => (tot > 0 ? Math.round((v / tot) * 100) : 0);
    return [
      { label: 'Até 30 dias', qty: p?.ate30 ?? 0, pct: pct(p?.ate30 ?? 0), dot: 'bg-red-600' },
      { label: '31 a 60 dias', qty: p?.de31a60 ?? 0, pct: pct(p?.de31a60 ?? 0), dot: 'bg-amber-400' },
      { label: '61 a 90 dias', qty: p?.de61a90 ?? 0, pct: pct(p?.de61a90 ?? 0), dot: 'bg-slate-400' },
      {
        label: '> 90 dias',
        qty: p?.acima90 ?? 0,
        pct: pct(p?.acima90 ?? 0),
        dot: 'bg-white border-2 border-[#0B3E78]',
      },
    ];
  }, [data]);

  return (
    <AppShell
      layout="topnav"
      navPreset="dashboard"
      title="Dashboard Gerencial"
      subtitle="Parque de Transportadores – Performance, Confiabilidade e Custos"
      topNavServiceActions={
        <button
          type="button"
          onClick={openCostModal}
          className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold text-left cursor-pointer"
        >
          <Coins className="w-3.5 h-3.5 text-emerald-600" />
          Configurar Custos e Referências
        </button>
      }
    >
      {error && (
        <div className="mb-3 rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-700 font-medium flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-3 items-start">
        {/* ==================== LEFT SIDEBAR: Filtros de Análise ==================== */}
        <aside className="w-full lg:w-[215px] xl:w-[230px] shrink-0 bg-white rounded-xl border border-slate-200/90 shadow-sm overflow-hidden">
          <div className="bg-[#0B325B] text-white px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Filter className="w-4 h-4 text-white shrink-0" />
              <span className="font-bold text-[13.5px] tracking-tight truncate">Filtros de Análise</span>
            </div>
            {activeFiltersCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-sky-400/25 border border-sky-300/40 text-[10px] font-bold text-sky-100 shrink-0">
                {activeFiltersCount} {activeFiltersCount === 1 ? 'ativo' : 'ativos'}
              </span>
            )}
          </div>

          <form onSubmit={handleApply} className="p-3 space-y-2.5 text-xs">
            <div>
              <label htmlFor="filter-period" className="flex items-center gap-1.5 font-bold text-[#0B325B] mb-1">
                <Calendar className="w-3.5 h-3.5 text-[#0E4A8A]" />
                Período
              </label>
              <select
                id="filter-period"
                value={draftFilters.period}
                onChange={(e) => updateAndApplyFilter({ period: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#0B6EF3] cursor-pointer"
              >
                <option value="1m">Último mês</option>
                <option value="3m">Últimos 3 meses</option>
                <option value="6m">Últimos 6 meses</option>
                <option value="12m">Últimos 12 meses</option>
                <option value="ytd">Ano atual</option>
              </select>
            </div>

            <div>
              <label htmlFor="filter-client" className="flex items-center gap-1.5 font-bold text-[#0B325B] mb-1">
                <Building2 className="w-3.5 h-3.5 text-[#0E4A8A]" />
                Cliente
              </label>
              <select
                id="filter-client"
                value={draftFilters.clientId}
                onChange={(e) =>
                  updateAndApplyFilter({
                    clientId: e.target.value,
                    unitId: '',
                    areaId: '',
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#0B6EF3] cursor-pointer"
              >
                <option value="">Todos ({filterOptions.clients.length})</option>
                {filterOptions.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filter-unit" className="flex items-center gap-1.5 font-bold text-[#0B325B] mb-1">
                <Factory className="w-3.5 h-3.5 text-[#0E4A8A]" />
                Unidade
              </label>
              <select
                id="filter-unit"
                value={draftFilters.unitId}
                onChange={(e) =>
                  updateAndApplyFilter({
                    unitId: e.target.value,
                    areaId: '',
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#0B6EF3] cursor-pointer"
              >
                <option value="">Todas ({unitOptions.length})</option>
                {unitOptions.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filter-area" className="flex items-center gap-1.5 font-bold text-[#0B325B] mb-1">
                <Mountain className="w-3.5 h-3.5 text-[#0E4A8A]" />
                Área
              </label>
              <select
                id="filter-area"
                value={draftFilters.areaId}
                onChange={(e) => updateAndApplyFilter({ areaId: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#0B6EF3] cursor-pointer"
              >
                <option value="">Todas ({areaOptions.length})</option>
                {areaOptions.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filter-eq-type" className="flex items-center gap-1.5 font-bold text-[#0B325B] mb-1">
                <Wrench className="w-3.5 h-3.5 text-[#0E4A8A]" />
                Tipo de Equipamento
              </label>
              <select
                id="filter-eq-type"
                value={draftFilters.equipmentType}
                onChange={(e) => updateAndApplyFilter({ equipmentType: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#0B6EF3] cursor-pointer"
              >
                <option value="">Todos ({filterOptions.equipmentTypes.length})</option>
                {filterOptions.equipmentTypes.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filter-comp-type" className="flex items-center gap-1.5 font-bold text-[#0B325B] mb-1">
                <Layers className="w-3.5 h-3.5 text-[#0E4A8A]" />
                Componente IMA
              </label>
              <select
                id="filter-comp-type"
                value={draftFilters.componentType}
                onChange={(e) => updateAndApplyFilter({ componentType: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#0B6EF3] cursor-pointer"
              >
                <option value="">Todos ({filterOptions.componentTypes.length})</option>
                {filterOptions.componentTypes.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="pt-1.5 space-y-1.5">
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2 px-3 rounded-lg bg-gradient-to-r from-[#0F5AB0] to-[#0B3E78] hover:brightness-110 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-60"
              >
                {loading ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                {loading ? 'Filtrando...' : 'Aplicar Filtros'}
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="w-full py-1.5 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                Limpar Filtros
              </button>
            </div>

            {data && (
              <div className="pt-2 border-t border-slate-100 text-[10.5px] text-slate-500 text-center">
                Exibindo <strong className="text-slate-800">{data.kpis.transportadores}</strong>{' '}
                TAGs · <strong className="text-slate-800">{data.kpis.componentesIma}</strong>{' '}
                componentes
              </div>
            )}
          </form>
        </aside>

        {/* ==================== RIGHT CONTENT AREA ==================== */}
        <div className="flex-1 min-w-0 w-full space-y-3">
          {/* TOP KPI STRIP: 7 Royal Blue Cards + Mapa de Operação Action Card */}
          <div className="grid grid-cols-2 sm:grid-cols-4 2xl:grid-cols-8 gap-2.5">
            <KpiCard
              icon={<Factory className="w-6 h-6" />}
              label="Empresas"
              value={loading && !data ? '—' : String(data?.kpis.empresas ?? 0)}
              onClick={() => router.push('/app/cadastros')}
            />
            <KpiCard
              icon={<MapPin className="w-6 h-6 fill-white/20" />}
              label="Unidades"
              value={loading && !data ? '—' : String(data?.kpis.unidades ?? 0)}
              onClick={() => router.push('/app/cadastros')}
            />
            <KpiCard
              icon={<ConveyorMiniIcon />}
              label="Transportadores"
              value={loading && !data ? '—' : String(data?.kpis.transportadores ?? 0)}
              onClick={() => router.push('/app/cadastros')}
            />
            <KpiCard
              icon={<Layers className="w-6 h-6" />}
              label="Componentes IMA"
              value={loading && !data ? '—' : String(data?.kpis.componentesIma ?? 0)}
              onClick={() => router.push('/app/parque')}
            />
            <KpiCard
              icon={<ClipboardCheck className="w-6 h-6" />}
              label="Inspeções (período)"
              value={loading && !data ? '—' : String(data?.kpis.inspecoesPeriodo ?? 0)}
              onClick={() => router.push('/app/relatorios')}
            />
            <KpiCard
              icon={<Wrench className="w-6 h-6" />}
              label="Intervenções"
              value={loading && !data ? '—' : String(data?.kpis.intervencoesPeriodo ?? 0)}
              onClick={() => router.push('/app/ordens')}
            />
            <KpiCard
              icon={<Coins className="w-6 h-6" />}
              label="Economia Estimada"
              value={
                data?.kpis.economiaEstimadaBrl != null
                  ? formatCurrencyCompact(data.kpis.economiaEstimadaBrl)
                  : '—'
              }
              sub={data?.kpis.economiaEstimadaBrl == null ? 'Configurar custos' : undefined}
              onClick={openCostModal}
            />
            <button
              type="button"
              onClick={() => {
                setShowMap((prev) => {
                  const next = !prev;
                  if (next) {
                    setTimeout(() => {
                      mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }, 80);
                  }
                  return next;
                });
              }}
              aria-expanded={showMap}
              className={`rounded-xl text-left text-white px-3 py-2.5 flex items-center gap-2.5 shadow-sm border transition cursor-pointer min-w-0 ${
                showMap
                  ? 'bg-gradient-to-br from-[#F97316] via-[#EA580C] to-[#C2410C] border-orange-300/60 shadow-orange-500/20'
                  : 'bg-gradient-to-br from-[#0A2748] via-[#08203B] to-[#041428] border-sky-400/40 hover:border-[#F97316]/70 hover:brightness-110'
              }`}
            >
              <div className="relative shrink-0">
                <MapIcon className="w-6 h-6 text-white" />
                {!showMap && (
                  <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5">
                    <span className="cco-ping-calm absolute inline-flex h-full w-full rounded-full bg-orange-400" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#F97316] border border-white/80" />
                  </span>
                )}
              </div>
              <div className="min-w-0 leading-tight">
                <div className="text-[10.5px] font-medium text-sky-100/90 truncate">
                  Mapa de Operação
                </div>
                <div className="text-[15px] xl:text-[16px] font-black tracking-tight text-white truncate mt-0.5">
                  {showMap ? 'Fechar Mapa' : 'Ver Mapa'}
                </div>
                <div className="text-[9.5px] text-sky-100/80 truncate">
                  {showMap ? 'Ocultar painel' : 'Brasil ao vivo'}
                </div>
              </div>
            </button>
          </div>

          {/* MAPA DE OPERAÇÃO — BRASIL (EXIBIDO SOB DEMANDA AO CLICAR NO BOTÃO) */}
          {showMap && (
            <div ref={mapSectionRef} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[11px] font-bold text-slate-600 flex items-center gap-1.5">
                  <MapIcon className="w-3.5 h-3.5 text-[#0B325B]" />
                  Mapa de Operação — Brasil (integrado aos filtros do Dashboard)
                </span>
                <div className="flex items-center gap-2">
                  <Link
                    href="/app/mapa"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0B325B] hover:text-[#F97316] transition"
                  >
                    <Maximize2 className="w-3 h-3" />
                    Abrir em página cheia
                  </Link>
                  <button
                    type="button"
                    onClick={() => setShowMap(false)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200/80 hover:bg-slate-300/80 text-slate-700 text-[11px] font-bold transition cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    Fechar
                  </button>
                </div>
              </div>
              <OperationsMapPanel
                embedded
                externalClientId={appliedFilters.clientId}
                externalUnitId={appliedFilters.unitId}
                externalAreaId={appliedFilters.areaId}
              />
            </div>
          )}

          {/* ROW 1: Status dos Componentes IMA | Próximas Substituições | Desempenho dos Produtos */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
            {/* Card 1: Status dos Componentes IMA */}
            <div className="xl:col-span-4 bg-white rounded-xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col">
              <PanelHeader
                icon={<Layers className="w-4 h-4" />}
                title="Status dos Componentes IMA"
              />
              <div className="p-3 flex items-center gap-3 flex-1">
                <div className="w-[140px] h-[140px] relative shrink-0">
                  {statusTotal > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={donutPieItems}
                          dataKey="value"
                          nameKey="label"
                          innerRadius={43}
                          outerRadius={63}
                          paddingAngle={1.5}
                          stroke="none"
                        >
                          {donutPieItems.map((item) => (
                            <Cell key={item.key} fill={item.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(val: number, name: string) => [
                            `${val} (${statusTotal > 0 ? Math.round((val / statusTotal) * 100) : 0}%)`,
                            name,
                          ]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="w-full h-full rounded-full border-[16px] border-slate-200" />
                  )}
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-[20px] font-black text-slate-900 leading-none">
                      {statusTotal}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-600 mt-0.5">
                      Componentes
                    </span>
                  </div>
                </div>

                <div className="flex-1 space-y-2 text-xs min-w-0">
                  {statusDonutData.map((row) => {
                    const pct = statusTotal > 0 ? Math.round((row.value / statusTotal) * 100) : 0;
                    return (
                      <div key={row.key} className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-[3px] shrink-0"
                            style={{ backgroundColor: row.color }}
                          />
                          <span className="font-semibold text-slate-800 truncate">
                            {row.label} ({pct}%)
                          </span>
                        </div>
                        <strong className="text-slate-900 font-extrabold shrink-0">
                          {row.value}
                        </strong>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Card 2: Próximas Substituições */}
            <div className="xl:col-span-3 bg-white rounded-xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col">
              <PanelHeader
                icon={<Calendar className="w-4 h-4" />}
                title="Próximas Substituições"
              />
              <div className="p-2.5 flex-1 flex flex-col justify-between">
                <table className="w-full text-[11.5px] text-left">
                  <thead>
                    <tr className="bg-[#EAF2FA] text-[#0B325B] font-bold">
                      <th className="px-2 py-1.5 rounded-l-md">Prazo</th>
                      <th className="px-2 py-1.5 text-center">Quantidade</th>
                      <th className="px-2 py-1.5 text-center rounded-r-md">%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {proxRows.map((row) => (
                      <tr key={row.label} className="hover:bg-slate-50">
                        <td className="px-2 py-2 flex items-center gap-2 font-medium text-slate-800 whitespace-nowrap">
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${row.dot}`} />
                          {row.label}
                        </td>
                        <td className="px-2 py-2 text-center font-bold text-slate-900">
                          {row.qty}
                        </td>
                        <td className="px-2 py-2 text-center font-semibold text-slate-700">
                          {row.pct}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {(data?.proximasSubstituicoes.semProjecao ?? 0) > 0 && (
                  <div className="mt-1 px-2 text-[10px] text-slate-500 flex items-center justify-between">
                    <span>Sem inspeção suficiente p/ projeção:</span>
                    <strong>{data?.proximasSubstituicoes.semProjecao}</strong>
                  </div>
                )}
              </div>
            </div>

            {/* Card 3: Desempenho dos Produtos (Vida Útil Média) */}
            <div className="xl:col-span-5 bg-white rounded-xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col">
              <PanelHeader
                icon={<Clock className="w-4 h-4" />}
                title="Desempenho dos Produtos (Vida Útil Média)"
              />
              <div className="p-3 flex-1 min-h-[168px]">
                {data && data.desempenhoProdutos.length > 0 ? (
                  <ResponsiveContainer width="100%" height={158}>
                    <BarChart
                      layout="vertical"
                      data={data.desempenhoProdutos.slice(0, 5)}
                      margin={{ top: 4, right: 56, left: 4, bottom: 16 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" />
                      <XAxis
                        type="number"
                        tick={{ fontSize: 10, fill: '#475569' }}
                        tickFormatter={(v) => Number(v).toLocaleString('pt-BR')}
                        label={{
                          value: 'Vida útil média (horas)',
                          position: 'insideBottom',
                          offset: -10,
                          style: { fontSize: 10.5, fill: '#334155', fontWeight: 600 },
                        }}
                      />
                      <YAxis
                        type="category"
                        dataKey="type"
                        width={122}
                        tick={{ fontSize: 11, fill: '#1E293B', fontWeight: 600 }}
                      />
                      <Tooltip
                        formatter={(val: number, _n, p) => [
                          `${val.toLocaleString('pt-BR')} h (${(p?.payload as { cycles?: number })?.cycles ?? 0} ciclos)`,
                          'Vida útil média',
                        ]}
                      />
                      <Bar dataKey="avgLifeHours" radius={[0, 4, 4, 0]} barSize={20}>
                        {data.desempenhoProdutos.slice(0, 5).map((entry, idx) => (
                          <Cell
                            key={entry.type}
                            fill={SERIES_COLORS[idx % SERIES_COLORS.length]}
                          />
                        ))}
                        <LabelList
                          dataKey="avgLifeHours"
                          position="right"
                          formatter={(v: number) => `${v.toLocaleString('pt-BR')} h`}
                          style={{ fontSize: 11, fontWeight: 800, fill: '#0F172A' }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-[158px] flex flex-col items-center justify-center text-center text-xs text-slate-500 px-4">
                    <Clock className="w-6 h-6 text-slate-300 mb-1.5" />
                    <p className="font-semibold text-slate-600">
                      Nenhum ciclo de substituição encerrado com horas registradas.
                    </p>
                    <Link
                      href="/app/cadastros"
                      className="mt-1.5 text-[#0D6EFD] font-bold hover:underline"
                    >
                      Registrar trocas em Ativos →
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ROW 2: Evolução do Desgaste Médio | Custo Operacional | Top 5 – Equipamentos em Atenção */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
            {/* Card 4: Evolução do Desgaste Médio */}
            <div className="xl:col-span-5 bg-white rounded-xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col">
              <PanelHeader
                icon={<TrendingDown className="w-4 h-4" />}
                title="Evolução do Desgaste Médio"
              />
              <div className="p-3 flex-1 min-h-[195px]">
                {data && data.evolucaoDesgaste.series.length > 0 ? (
                  <>
                    <ResponsiveContainer width="100%" height={162}>
                      <LineChart
                        data={wearChartRows}
                        margin={{ top: 8, right: 20, left: -12, bottom: 2 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="month" tick={{ fontSize: 10.5, fill: '#334155', fontWeight: 600 }} />
                        <YAxis
                          domain={[0, 100]}
                          tickFormatter={(v) => `${v}%`}
                          tick={{ fontSize: 10, fill: '#475569' }}
                        />
                        <Tooltip formatter={(val: number) => `${val}%`} />
                        {data.evolucaoDesgaste.series.slice(0, 4).map((s, idx) => (
                          <Line
                            key={s.type}
                            type="monotone"
                            dataKey={s.type}
                            stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                            strokeWidth={2.5}
                            dot={{ r: 3.5, fill: '#FFFFFF', strokeWidth: 2 }}
                            connectNulls
                          />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                    <div className="flex flex-wrap items-center justify-center gap-3 mt-1 text-[10.5px]">
                      {data.evolucaoDesgaste.series.slice(0, 4).map((s, idx) => {
                        const lastVal = [...s.points].reverse().find((v) => v != null);
                        return (
                          <span key={s.type} className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                            <span
                              className="w-3 h-0.5 rounded"
                              style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                            />
                            {s.type}
                            {lastVal != null && (
                              <span
                                className="px-1.5 py-0.2 rounded text-white text-[9.5px] font-bold"
                                style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                              >
                                {lastVal}%
                              </span>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="h-[180px] flex flex-col items-center justify-center text-center text-xs text-slate-500 px-4">
                    <TrendingUp className="w-6 h-6 text-slate-300 mb-1.5" />
                    <p className="font-semibold text-slate-600">
                      Sem inspeções registradas no período selecionado.
                    </p>
                    <p className="text-[11px] mt-0.5">
                      Lance inspeções em campo ou no cadastro de ativos para gerar a curva mensal.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Card 5: Custo Operacional */}
            <div className="xl:col-span-3 bg-white rounded-xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col">
              <PanelHeader
                icon={<Coins className="w-4 h-4" />}
                title="Custo Operacional"
                right={
                  <button
                    type="button"
                    onClick={openCostModal}
                    title="Configurar preço de lâminas e vida útil de referência"
                    className="p-1 rounded hover:bg-white/15 text-sky-100 cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5" />
                  </button>
                }
              />
              <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                {/* Custo por hora operada */}
                <div className="rounded-lg bg-[#F5F9FD] border border-[#D8E6F4] px-3 py-2 flex items-center gap-2.5">
                  <Clock className="w-6 h-6 text-[#0E5AA7] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[10.5px] font-medium text-slate-600">
                      Custo por hora operada
                    </div>
                    <div className="flex items-baseline justify-between gap-1">
                      <strong className="text-[15px] font-black text-slate-900">
                        {data?.custoOperacional?.custoPorHoraBrl != null
                          ? `${formatCurrencyFull(data.custoOperacional.custoPorHoraBrl, 2)} /h`
                          : '—'}
                      </strong>
                      {data?.custoOperacional?.custoPorHoraVarPct != null && (
                        <span
                          className={`text-[10.5px] font-extrabold ${
                            data.custoOperacional.custoPorHoraVarPct <= 0
                              ? 'text-emerald-600'
                              : 'text-red-600'
                          }`}
                        >
                          {data.custoOperacional.custoPorHoraVarPct > 0 ? '▲' : '▼'}{' '}
                          {Math.abs(data.custoOperacional.custoPorHoraVarPct)}%
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Custo por tonelada transportada */}
                <div className="rounded-lg bg-[#F5F9FD] border border-[#D8E6F4] px-3 py-2 flex items-center gap-2.5">
                  <Mountain className="w-6 h-6 text-[#0E5AA7] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[10.5px] font-medium text-slate-600">
                      Custo por tonelada transportada
                    </div>
                    <div className="flex items-baseline justify-between gap-1">
                      <strong className="text-[15px] font-black text-slate-900">
                        {data?.custoOperacional?.custoPorToneladaBrl != null
                          ? `${formatCurrencyFull(data.custoOperacional.custoPorToneladaBrl, 3)} /t`
                          : '—'}
                      </strong>
                      {data?.custoOperacional?.custoPorToneladaVarPct != null && (
                        <span
                          className={`text-[10.5px] font-extrabold ${
                            data.custoOperacional.custoPorToneladaVarPct <= 0
                              ? 'text-emerald-600'
                              : 'text-red-600'
                          }`}
                        >
                          {data.custoOperacional.custoPorToneladaVarPct > 0 ? '▲' : '▼'}{' '}
                          {Math.abs(data.custoOperacional.custoPorToneladaVarPct)}%
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Economia acumulada */}
                <div className="rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] px-3 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Coins className="w-6 h-6 text-[#16A34A] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[10.5px] font-medium text-emerald-800">
                        Economia acumulada (período)
                      </div>
                      <strong className="text-[16px] font-black text-[#065F46]">
                        {data?.custoOperacional?.economiaAcumuladaBrl != null
                          ? formatCurrencyCompact(data.custoOperacional.economiaAcumuladaBrl)
                          : '—'}
                      </strong>
                    </div>
                  </div>
                  {!data?.custoOperacional?.configured && (
                    <button
                      type="button"
                      onClick={openCostModal}
                      className="text-[10px] font-bold text-[#059669] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      Configurar
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Card 6: Top 5 – Equipamentos em Atenção */}
            <div className="xl:col-span-4 bg-white rounded-xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col">
              <PanelHeader
                icon={<AlertTriangle className="w-4 h-4 text-amber-300" />}
                title="Top 5 – Equipamentos em Atenção"
              />
              <div className="p-2 flex-1 overflow-x-auto">
                <table className="w-full text-[11px] text-left">
                  <thead>
                    <tr className="bg-[#EAF2FA] text-[#0B325B] font-bold whitespace-nowrap">
                      <th className="px-1.5 py-1.5 rounded-l-md">Cliente / Unid.</th>
                      <th className="px-1 py-1.5">TAG</th>
                      <th className="px-1 py-1.5">Comp.</th>
                      <th className="px-1 py-1.5 text-center">Desg.</th>
                      <th className="px-1.5 py-1.5 text-right rounded-r-md">Prev.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {!data || data.topAtencao.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                          Nenhum equipamento com leitura de desgaste no filtro atual.
                        </td>
                      </tr>
                    ) : (
                      data.topAtencao.map((eq) => {
                        const pct = eq.wearPercent ?? 0;
                        const pillCls =
                          pct >= 60
                            ? 'bg-red-100 text-red-700'
                            : pct >= 35
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-orange-100 text-orange-800';
                        return (
                          <tr
                            key={eq.equipmentId}
                            onClick={() =>
                              router.push(
                                `/app/cadastros?tagId=${eq.tagId}&equipmentId=${eq.equipmentId}`
                              )
                            }
                            className="hover:bg-sky-50/70 transition cursor-pointer whitespace-nowrap"
                          >
                            <td className="px-1.5 py-2 font-semibold text-slate-800 max-w-[100px] truncate">
                              {eq.clientName} – {eq.unitName}
                            </td>
                            <td className="px-1 py-2 font-bold text-slate-900">{eq.tagCode}</td>
                            <td className="px-1 py-2 text-slate-700 max-w-[82px] truncate">
                              {shortComponentName(eq.component)}
                            </td>
                            <td className="px-1 py-2 text-center">
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded font-extrabold text-[10px] ${pillCls}`}
                              >
                                {pct}%
                              </span>
                            </td>
                            <td className="px-1.5 py-2 text-right font-semibold text-slate-700 text-[10.5px]">
                              {eq.projectedDate
                                ? new Date(eq.projectedDate).toLocaleDateString('pt-BR')
                                : '—'}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* ROW 3: Parque de Ativos por Cliente | Oportunidades de Redução de Custos */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
            {/* Card 7: Parque de Ativos por Cliente */}
            <div className="xl:col-span-5 bg-white rounded-xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col">
              <PanelHeader
                icon={<Building2 className="w-4 h-4" />}
                title="Parque de Ativos por Cliente"
              />
              <div className="p-2 flex-1 overflow-x-auto">
                <table className="w-full text-[11.5px] text-left">
                  <thead>
                    <tr className="bg-[#EAF2FA] text-[#0B325B] font-bold whitespace-nowrap">
                      <th className="px-2 py-1.5 rounded-l-md">Cliente</th>
                      <th className="px-1.5 py-1.5 text-center">Unid.</th>
                      <th className="px-1.5 py-1.5 text-center">Transp.</th>
                      <th className="px-1.5 py-1.5 text-center">Comp.</th>
                      <th className="px-2 py-1.5 text-center rounded-r-md">Vida (h)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {!data || data.parquePorCliente.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                          Nenhum cliente encontrado no filtro atual.
                        </td>
                      </tr>
                    ) : (
                      data.parquePorCliente.map((c) => (
                        <tr
                          key={c.clientId}
                          onClick={() => router.push(`/app/cadastros?clientId=${c.clientId}`)}
                          className="hover:bg-sky-50/70 transition cursor-pointer"
                        >
                          <td className="px-2.5 py-2 font-extrabold text-slate-900">
                            <div className="flex items-center gap-2">
                              <ClientBrandIcon name={c.clientName} />
                              <span className="truncate">{c.clientName}</span>
                            </div>
                          </td>
                          <td className="px-2 py-2 text-center font-semibold text-slate-800">
                            {c.unidades}
                          </td>
                          <td className="px-2 py-2 text-center font-semibold text-slate-800">
                            {c.transportadores}
                          </td>
                          <td className="px-2 py-2 text-center font-semibold text-slate-800">
                            {c.componentes}
                          </td>
                          <td className="px-2.5 py-2 text-center font-bold text-slate-900">
                            {c.vidaUtilMediaHoras != null
                              ? c.vidaUtilMediaHoras.toLocaleString('pt-BR')
                              : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {data && data.parquePorCliente.length > 0 && (
                    <tfoot>
                      <tr className="bg-[#0B325B] text-white font-extrabold text-[11.5px]">
                        <td className="px-2.5 py-2 rounded-bl-md">Total</td>
                        <td className="px-2 py-2 text-center">{parqueTotals.unidades}</td>
                        <td className="px-2 py-2 text-center">{parqueTotals.transportadores}</td>
                        <td className="px-2 py-2 text-center">{parqueTotals.componentes}</td>
                        <td className="px-2.5 py-2 text-center rounded-br-md">
                          {parqueTotals.avgLife != null
                            ? parqueTotals.avgLife.toLocaleString('pt-BR')
                            : '—'}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            {/* Card 8: Oportunidades de Redução de Custos */}
            <div className="xl:col-span-7 bg-white rounded-xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col">
              <PanelHeader
                icon={<Target className="w-4 h-4" />}
                title="Oportunidades de Redução de Custos"
                right={
                  <Link
                    href="/app/comercial"
                    className="text-[11px] font-semibold text-sky-200 hover:text-white hover:underline whitespace-nowrap"
                  >
                    Ver todas →
                  </Link>
                }
              />
              <div className="p-2 flex-1 overflow-x-auto">
                <table className="w-full text-[11.5px] text-left">
                  <thead>
                    <tr className="bg-[#EAF2FA] text-[#0B325B] font-bold whitespace-nowrap">
                      <th className="px-2.5 py-1.5 rounded-l-md">Projeto / Oportunidade</th>
                      <th className="px-2 py-1.5">Cliente / Unidade</th>
                      <th className="px-2 py-1.5 text-right">Economia Potencial</th>
                      <th className="px-2.5 py-1.5 text-center rounded-r-md">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {!data || data.oportunidades.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-8 text-center text-slate-500">
                          <div className="flex flex-col items-center gap-1">
                            <CheckCircle2 className="w-5 h-5 text-slate-300" />
                            <span>
                              Nenhuma oportunidade aberta ainda. Registre inspeções ou oportunidades em{' '}
                              <Link
                                href="/app/comercial"
                                className="text-[#0D6EFD] font-bold hover:underline"
                              >
                                Inteligência Comercial
                              </Link>
                              .
                            </span>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      data.oportunidades.map((op) => {
                        const badge = oppStatusBadge(op.status);
                        const BadgeIcon = badge.icon;
                        return (
                          <tr
                            key={op.id}
                            onClick={() => router.push('/app/comercial')}
                            className="hover:bg-sky-50/70 transition cursor-pointer"
                          >
                            <td className="px-2.5 py-2 font-semibold text-slate-800">
                              {op.titulo}
                              {op.produto ? (
                                <span className="text-slate-500 font-normal"> – {op.produto}</span>
                              ) : null}
                            </td>
                            <td className="px-2 py-2 text-slate-700 whitespace-nowrap">
                              {op.clientName} – {op.unitName}
                            </td>
                            <td className="px-2 py-2 text-right font-extrabold text-slate-900 whitespace-nowrap">
                              {op.valorBrl != null ? formatCurrencyFull(op.valorBrl, 0) : '—'}
                            </td>
                            <td className="px-2.5 py-2 text-center whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10.5px] font-bold ${badge.className}`}
                              >
                                <BadgeIcon className="w-3 h-3" />
                                {badge.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ==================== MODAL: Configurar Custos e Vida Útil de Referência ==================== */}
      {costModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden">
            <div className="bg-[#0B325B] text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Coins className="w-5 h-5 text-emerald-300" />
                <h3 className="font-bold text-sm">Configurar Custos & Referências</h3>
              </div>
              <button
                type="button"
                onClick={() => setCostModalOpen(false)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCostConfig} className="p-5 space-y-4 text-xs">
              <p className="text-slate-600 leading-relaxed">
                Estes parâmetros são salvos no banco de dados e utilizados para calcular{' '}
                <strong>Custo por hora operada</strong>, <strong>Custo por tonelada</strong> e{' '}
                <strong>Economia estimada</strong> no Dashboard Gerencial (quando não houver preço em
                notas de venda cadastradas).
              </p>

              {costMsg && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 font-medium">
                  {costMsg}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Preço unitário padrão da lâmina (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={defaultBladePrice}
                  onChange={(e) => setDefaultBladePrice(e.target.value)}
                  placeholder="Ex.: 450.00"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-[#0B6EF3]"
                />
              </div>

              <div>
                <div className="font-bold text-slate-800 mb-1.5">Preço por modelo (R$ / lâmina)</div>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">PC10</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={pricePrimary}
                      onChange={(e) => setPricePrimary(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 outline-none focus:border-[#0B6EF3]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">PU12</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={priceSecondary}
                      onChange={(e) => setPriceSecondary(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 outline-none focus:border-[#0B6EF3]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">Limpador V</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={priceCleaner}
                      onChange={(e) => setPriceCleaner(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 outline-none focus:border-[#0B6EF3]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <div className="font-bold text-slate-800 mb-1.5">
                  Vida útil de referência (horas) para cálculo de economia
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">Rasp. Primário</label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      value={refPrimary}
                      onChange={(e) => setRefPrimary(e.target.value)}
                      placeholder="Ex.: 1000"
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 outline-none focus:border-[#0B6EF3]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">Rasp. Secundário</label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      value={refSecondary}
                      onChange={(e) => setRefSecondary(e.target.value)}
                      placeholder="Ex.: 1000"
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 outline-none focus:border-[#0B6EF3]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">Limpador (em V)</label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      value={refCleaner}
                      onChange={(e) => setRefCleaner(e.target.value)}
                      placeholder="Ex.: 1000"
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 outline-none focus:border-[#0B6EF3]"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCostModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={costSaving}
                  className="px-4 py-2 rounded-lg bg-[#0B3E78] hover:brightness-110 text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {costSaving ? 'Salvando...' : 'Salvar Parâmetros'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}

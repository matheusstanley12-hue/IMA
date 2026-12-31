'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  Crosshair,
  ExternalLink,
  FileDown,
  FileText,
  Layers,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  Navigation,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { ClientBrandIcon } from '@/components/AssetTree';
import { apiFetch, downloadProtectedFile } from '@/lib/api';
import brazilStatesData from '@/data/brazil-states-ibge.json';
import brazilMajorCitiesData from '@/data/brazil-major-cities.json';

export type MapStatus = 'PARALISADO' | 'COM_RESTRICAO' | 'OPERANDO_OK' | 'SEM_CHECKLIST';

export interface MapItem {
  equipmentId: string;
  tagId: string;
  tagCode: string;
  conveyorName: string;
  equipmentType: string;
  model: string;
  manufacturer: string;
  bladeModel: string | null;
  bladeQuantity: number;
  clientId: string;
  clientName: string;
  unitId: string;
  unitName: string;
  city: string;
  state: string;
  areaId: string;
  areaName: string;
  mapStatus: MapStatus;
  operationalCondition: string;
  statusReason: string | null;
  remainingConditionPercent: number | null;
  wearPercent?: number | null;
  consultantName?: string | null;
  executorsTeam?: string[] | null;
  clientWorkOrderRef?: string | null;
  workOrderType?: string | null;
  wearMaterialDescription?: string | null;
  partQuantity?: number | null;
  nextSwapDays?: number | null;
  areaResponsibleName?: string | null;
  photoCounts?: { before: number; after: number; safetyDoc: number; total: number };
  beltConditionObserved: string | null;
  beltDamageNotes: string | null;
  technicalNotes: string | null;
  recommendations: string | null;
  checklistId: string | null;
  checklistActivityType: string | null;
  checklistDate: string | null;
  durationMinutes: number | null;
  executorName: string | null;
  executorRole: string | null;
  executorEmail: string | null;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  reportId: string | null;
  reportCode: string | null;
  activeWorkOrder?: {
    id: string;
    orderNumber: string;
    clientWorkOrderRef: string | null;
    status: string;
    priority: string;
    scheduledDate: string | null;
    description: string;
  } | null;
}

export interface OperationsMapResponse {
  generatedAt: string;
  summary: {
    total: number;
    paralisado: number;
    comRestricao: number;
    ok: number;
    semChecklist: number;
    statesCount: number;
  };
  filters: {
    clients: Array<{ id: string; name: string }>;
    units: Array<{ id: string; clientId: string; name: string; state: string }>;
    areas: Array<{ id: string; unitId: string; name: string }>;
    states: string[];
  };
  items: MapItem[];
}

interface StateShape {
  code: string;
  uf: string;
  name: string;
  cx: number;
  cy: number;
  bb: [number, number, number, number];
  d: string;
}

interface MuniShape {
  id: string;
  n: string;
  r: string;
  cx: number;
  cy: number;
  bb: [number, number, number, number];
  d: string;
}

interface StateMunisPayload {
  uf: string;
  name: string;
  count: number;
  munis: MuniShape[];
}

interface MajorCity {
  id: string;
  name: string;
  uf: string;
  cx: number;
  cy: number;
  cap: boolean;
  r: string;
}

// Tuple from /geo/all-munis-index.json: [name, uf, cx, cy, regiao]
type MuniIndexTuple = [string, string, number, number, string];

const STATES = brazilStatesData.states as StateShape[];
const STATE_BY_UF = new Map(STATES.map((s) => [s.uf, s]));
const MAJOR_CITIES = brazilMajorCitiesData as MajorCity[];

const BASE_W = brazilStatesData.width; // 800
const BASE_H = brazilStatesData.height; // 832
const ASPECT = BASE_W / BASE_H;
const BOUNDS = brazilStatesData.bounds;
const MAX_ZOOM = 28;

const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const Y_TOP = mercY(BOUNDS.maxLat);
const Y_SPAN = Y_TOP - mercY(BOUNDS.minLat);

function projectLatLng(lat: number, lng: number): [number, number] {
  const x = ((lng - BOUNDS.minLng) / (BOUNDS.maxLng - BOUNDS.minLng)) * BASE_W;
  const y = ((Y_TOP - mercY(lat)) / Y_SPAN) * BASE_H;
  return [Math.max(12, Math.min(BASE_W - 12, x)), Math.max(12, Math.min(BASE_H - 12, y))];
}

function normText(s: string) {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function computeViewBox(cx: number, cy: number, zoom: number): [number, number, number, number] {
  const z = Math.max(1, Math.min(MAX_ZOOM, zoom));
  const w = BASE_W / z;
  const h = w / ASPECT;
  const x = Math.max(-28, Math.min(BASE_W - w + 28, cx - w / 2));
  const y = Math.max(-28, Math.min(BASE_H - h + 28, cy - h / 2));
  return [x, y, w, h];
}

function computeZoomForBox(bb: [number, number, number, number], paddingFactor = 1.38): { cx: number; cy: number; zoom: number } {
  const [minX, minY, maxX, maxY] = bb;
  const bw = Math.max(6, (maxX - minX) * paddingFactor);
  const bh = Math.max(6, (maxY - minY) * paddingFactor);
  const zoom = Math.max(1.2, Math.min(MAX_ZOOM, Math.min(BASE_W / bw, BASE_H / bh)));
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, zoom };
}

// Module-level cache so revisiting any state loads instantly in 0ms
const stateMunisCache = new Map<string, StateMunisPayload>();
let allMunisIndexCache: MuniIndexTuple[] | null = null;
let allMunisCoordLookup: Map<string, [number, number]> | null = null;

function buildCoordLookup(idx: MuniIndexTuple[]) {
  const map = new Map<string, [number, number]>();
  for (const [name, uf, cx, cy] of idx) {
    map.set(`${normText(name)}|${uf.toUpperCase()}`, [cx, cy]);
  }
  return map;
}

function statusMeta(status: MapStatus) {
  switch (status) {
    case 'PARALISADO':
      return {
        label: 'Paralisado',
        badge: 'PARALISADO',
        dotColor: '#FF4757',
        ringColor: '#EF4444',
        textClass: 'text-red-700',
        bgClass: 'bg-red-50/90 border-red-200',
        pillClass: 'bg-gradient-to-r from-red-600 to-rose-500 text-white shadow-sm shadow-red-500/30',
        accentBorder: 'border-l-red-500',
      };
    case 'COM_RESTRICAO':
      return {
        label: 'Operando c/ Restrição',
        badge: 'RESTRIÇÃO',
        dotColor: '#FACC15',
        ringColor: '#F59E0B',
        textClass: 'text-amber-800',
        bgClass: 'bg-amber-50/90 border-amber-200',
        pillClass: 'bg-gradient-to-r from-amber-400 to-yellow-300 text-slate-950 shadow-sm shadow-amber-400/30',
        accentBorder: 'border-l-amber-400',
      };
    case 'OPERANDO_OK':
      return {
        label: 'Operando OK',
        badge: 'OK',
        dotColor: '#2ED573',
        ringColor: '#10B981',
        textClass: 'text-emerald-700',
        bgClass: 'bg-emerald-50/90 border-emerald-200',
        pillClass: 'bg-gradient-to-r from-emerald-600 to-teal-500 text-white shadow-sm shadow-emerald-500/30',
        accentBorder: 'border-l-emerald-500',
      };
    default:
      return {
        label: 'Sem Checklist',
        badge: 'PENDENTE',
        dotColor: '#94A3B8',
        ringColor: '#64748B',
        textClass: 'text-slate-600',
        bgClass: 'bg-slate-50 border-slate-200',
        pillClass: 'bg-slate-500 text-white',
        accentBorder: 'border-l-slate-300',
      };
  }
}

function formatActivityType(t?: string | null) {
  const map: Record<string, string> = {
    INSPECAO: 'Inspeção Operacional',
    SUBSTITUICAO_LAMINA: 'Substituição de Lâmina',
    TROCA_COMPONENTE: 'Troca de Componente',
    INSTALACAO_RASPADOR: 'Instalação de Raspador',
    INSTALACAO_EQUIPAMENTO: 'Instalação de Equipamento',
    REGISTRO_OCORRENCIA: 'Registro de Ocorrência',
    OUTRA: 'Outra Atividade',
  };
  return t ? map[t] ?? t : 'Não informado';
}

function formatRelativeTime(iso?: string | null) {
  if (!iso) return null;
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'agora';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `há ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `há ${hours}h`;
  const days = Math.floor(hours / 24);
  return `há ${days}d`;
}

function formatDowntime(iso?: string | null) {
  if (!iso) return null;
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

function ConditionGauge({
  remainingPercent,
  wearPercent,
}: {
  remainingPercent: number | null;
  wearPercent: number | null;
}) {
  const rem =
    remainingPercent !== null
      ? Math.max(0, Math.min(100, Math.round(remainingPercent)))
      : wearPercent !== null
        ? Math.max(0, Math.min(100, Math.round(100 - wearPercent)))
        : null;
  const wear =
    wearPercent !== null
      ? Math.max(0, Math.min(100, Math.round(wearPercent)))
      : rem !== null
        ? 100 - rem
        : null;

  const r = 27;
  const circ = 2 * Math.PI * r;
  const dash = rem !== null ? (rem / 100) * circ : 0;
  const stroke =
    rem === null ? '#CBD5E1' : rem >= 60 ? '#10B981' : rem >= 40 ? '#F59E0B' : '#EF4444';

  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-2.5">
      <div className="relative w-16 h-16 shrink-0">
        <svg viewBox="0 0 68 68" className="w-16 h-16 -rotate-90">
          <circle cx="34" cy="34" r={r} fill="none" stroke="#E2E8F0" strokeWidth="6.5" />
          {rem !== null && (
            <circle
              cx="34"
              cy="34"
              r={r}
              fill="none"
              stroke={stroke}
              strokeWidth="6.5"
              strokeLinecap="round"
              strokeDasharray={`${dash} ${circ}`}
              className="transition-all duration-500"
            />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="text-[13px] font-black text-slate-900">{rem !== null ? `${rem}%` : '—'}</span>
          <span className="text-[8px] font-bold uppercase text-slate-500 mt-0.5">reman.</span>
        </div>
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
          Vida / Desgaste da Lâmina
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-600">Desgaste</span>
          <span className="font-black text-slate-900">{wear !== null ? `${wear}%` : 'Não aferido'}</span>
        </div>
        <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${wear ?? 0}%`,
              backgroundColor:
                wear === null ? '#CBD5E1' : wear >= 60 ? '#EF4444' : wear >= 40 ? '#F59E0B' : '#10B981',
            }}
          />
        </div>
      </div>
    </div>
  );
}

export function OperationsMapPanel({
  embedded = false,
  externalClientId = '',
  externalUnitId = '',
  externalAreaId = '',
  onSummaryChange,
}: {
  embedded?: boolean;
  externalClientId?: string;
  externalUnitId?: string;
  externalAreaId?: string;
  onSummaryChange?: (summary: OperationsMapResponse['summary']) => void;
}) {
  const [data, setData] = useState<OperationsMapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<number>(Date.now());
  const [tickSec, setTickSec] = useState(0);

  const [clientId, setClientId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [stateUf, setStateUf] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [selectedItem, setSelectedItem] = useState<MapItem | null>(null);
  const [hoveredItem, setHoveredItem] = useState<MapItem | null>(null);
  const [hoveredState, setHoveredState] = useState<{ uf: string; name: string } | null>(null);
  const [showPendingClusters, setShowPendingClusters] = useState(true);
  const [showMunicipalities, setShowMunicipalities] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [executors, setExecutors] = useState<Array<{ id: string; name: string }>>([]);
  const [osToast, setOsToast] = useState<string | null>(null);
  const [osModal, setOsModal] = useState<{
    item: MapItem;
    activityType: string;
    priority: string;
    assignedToUserId: string;
    scheduledDate: string;
    estimatedMinutes: string;
    clientWorkOrderRef: string;
    description: string;
    saving: boolean;
  } | null>(null);

  // Official IBGE municipalities (5,570 cities across all 27 states!)
  const [muniIndexVersion, setMuniIndexVersion] = useState(0);
  const [loadedStatesMunis, setLoadedStatesMunis] = useState<Record<string, StateMunisPayload>>({});
  const [loadingUf, setLoadingUf] = useState<string | null>(null);
  const [hoveredMuni, setHoveredMuni] = useState<{ uf: string; name: string; regiao: string; count: number } | null>(null);
  const [selectedMuni, setSelectedMuni] = useState<{ uf: string; id: string; name: string; regiao: string } | null>(null);
  const [muniSearch, setMuniSearch] = useState('');
  const [muniMenuOpen, setMuniMenuOpen] = useState(false);

  // Camera state for interactive zoom & drag-pan on Brazil SVG
  const [camera, setCamera] = useState<{ cx: number; cy: number; zoom: number }>({
    cx: BASE_W / 2,
    cy: BASE_H / 2,
    zoom: 1,
  });
  const dragRef = useRef<{ startX: number; startY: number; cx: number; cy: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const reqSeqRef = useRef(0);

  const effectiveClientId = embedded ? externalClientId : clientId;
  const effectiveUnitId = embedded ? externalUnitId : unitId;
  const effectiveAreaId = embedded ? externalAreaId : '';

  const loadMap = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setErr(null);
    try {
      const qs = new URLSearchParams();
      if (effectiveClientId) qs.set('clientId', effectiveClientId);
      if (effectiveUnitId) qs.set('unitId', effectiveUnitId);
      if (effectiveAreaId) qs.set('areaId', effectiveAreaId);
      if (stateUf) qs.set('state', stateUf);
      const res = await apiFetch<OperationsMapResponse>(`/api/operations-map?${qs.toString()}`);
      if (seq !== reqSeqRef.current) return;
      setData(res);
      setLastSyncAt(Date.now());
      setTickSec(0);
      onSummaryChange?.(res.summary);
      setSelectedItem((prev) =>
        prev ? res.items.find((it) => it.equipmentId === prev.equipmentId) ?? null : null
      );
    } catch (ex) {
      if (seq !== reqSeqRef.current) return;
      setErr(ex instanceof Error ? ex.message : 'Erro ao carregar Mapa de Operação.');
    } finally {
      if (seq === reqSeqRef.current) setLoading(false);
    }
  }, [effectiveClientId, effectiveUnitId, effectiveAreaId, stateUf, onSummaryChange]);

  const ensureStateMunis = useCallback(async (uf: string) => {
    const key = uf.toUpperCase();
    if (!STATE_BY_UF.has(key)) return null;
    const cached = stateMunisCache.get(key);
    if (cached) {
      setLoadedStatesMunis((prev) => (prev[key] ? prev : { ...prev, [key]: cached }));
      return cached;
    }
    setLoadingUf(key);
    try {
      const res = await fetch(`/geo/mun-${key}.json`);
      if (!res.ok) return null;
      const json = (await res.json()) as StateMunisPayload;
      stateMunisCache.set(key, json);
      setLoadedStatesMunis((prev) => ({ ...prev, [key]: json }));
      return json;
    } catch {
      return null;
    } finally {
      setLoadingUf((cur) => (cur === key ? null : cur));
    }
  }, []);

  // Load compact 5,570-municipality index once in background for search & accurate unit placement
  useEffect(() => {
    if (allMunisIndexCache) return;
    fetch('/geo/all-munis-index.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((json: MuniIndexTuple[] | null) => {
        if (!json) return;
        allMunisIndexCache = json;
        allMunisCoordLookup = buildCoordLookup(json);
        setMuniIndexVersion((v) => v + 1);
      })
      .catch(() => {
        // Fallback gracefully to state centroids / major hubs
      });
  }, []);

  useEffect(() => {
    loadMap();
  }, [loadMap]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(loadMap, 30000);
    return () => clearInterval(timer);
  }, [autoRefresh, loadMap]);

  useEffect(() => {
    const t = setInterval(() => {
      setTickSec(Math.max(0, Math.round((Date.now() - lastSyncAt) / 1000)));
    }, 15000);
    return () => clearInterval(t);
  }, [lastSyncAt]);

  useEffect(() => {
    const handler = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  const [vx, vy, vw, vh] = computeViewBox(camera.cx, camera.cy, camera.zoom);

  // Automatically load IBGE municipal boundaries for any state visible when zoomed in!
  useEffect(() => {
    if (!showMunicipalities) return;
    if (stateUf) {
      ensureStateMunis(stateUf);
    }
    if (camera.zoom >= 1.85) {
      for (const st of STATES) {
        const [minX, minY, maxX, maxY] = st.bb;
        const intersects = maxX >= vx && minX <= vx + vw && maxY >= vy && minY <= vy + vh;
        if (intersects && !stateMunisCache.has(st.uf)) {
          ensureStateMunis(st.uf);
        }
      }
    }
  }, [camera.zoom, stateUf, showMunicipalities, vx, vy, vw, vh, ensureStateMunis]);

  // Project item using exact GPS -> real IBGE municipality centroid -> major city -> state centroid
  const projectItem = useCallback(
    (item: MapItem): [number, number] => {
      if (
        item.gpsLatitude !== null &&
        item.gpsLongitude !== null &&
        item.gpsLatitude >= -34 &&
        item.gpsLatitude <= 6 &&
        item.gpsLongitude >= -75 &&
        item.gpsLongitude <= -34
      ) {
        return projectLatLng(item.gpsLatitude, item.gpsLongitude);
      }
      const key = `${normText(item.city)}|${item.state.toUpperCase()}`;
      const fromIdx = allMunisCoordLookup?.get(key);
      if (fromIdx) return fromIdx;
      const fromHub = MAJOR_CITIES.find(
        (c) => c.uf === item.state.toUpperCase() && normText(c.name) === normText(item.city)
      );
      if (fromHub) return [fromHub.cx, fromHub.cy];
      const st = STATE_BY_UF.get(item.state.toUpperCase());
      return st ? [st.cx, st.cy] : [606, 515];
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [muniIndexVersion]
  );

  const focusState = useCallback(
    (uf: string) => {
      const st = STATE_BY_UF.get(uf.toUpperCase());
      if (!st) return;
      ensureStateMunis(uf);
      setCamera(computeZoomForBox(st.bb, 1.24));
    },
    [ensureStateMunis]
  );

  const focusMunicipality = useCallback(
    async (uf: string, name: string, fallbackCx?: number, fallbackCy?: number) => {
      setStateUf(uf);
      setMuniMenuOpen(false);
      setMuniSearch(`${name} — ${uf}`);
      const payload = await ensureStateMunis(uf);
      const found = payload?.munis.find((m) => normText(m.n) === normText(name));
      if (found) {
        setSelectedMuni({ uf, id: found.id, name: found.n, regiao: found.r });
        const box = computeZoomForBox(found.bb, 4.5);
        setCamera({ cx: box.cx, cy: box.cy, zoom: Math.max(9.5, Math.min(20, box.zoom)) });
      } else if (fallbackCx !== undefined && fallbackCy !== undefined) {
        setSelectedMuni({ uf, id: '', name, regiao: '' });
        setCamera({ cx: fallbackCx, cy: fallbackCy, zoom: 11 });
      }
    },
    [ensureStateMunis]
  );

  const focusUnit = useCallback(
    async (unit: { uf: string; unitId: string; unitName: string; clientName: string; city: string }) => {
      setStateUf(unit.uf);
      setUnitId(unit.unitId);
      setSelectedItem(null);
      const payload = await ensureStateMunis(unit.uf);
      const found = payload?.munis.find((m) => normText(m.n) === normText(unit.city));
      if (found) {
        setSelectedMuni({ uf: unit.uf, id: found.id, name: found.n, regiao: found.r });
        setMuniSearch(`${found.n} — ${unit.uf}`);
        const box = computeZoomForBox(found.bb, 5.2);
        setCamera({ cx: box.cx, cy: box.cy, zoom: Math.max(10.5, Math.min(18, box.zoom)) });
      } else {
        const st = STATE_BY_UF.get(unit.uf.toUpperCase());
        if (st) setCamera(computeZoomForBox(st.bb, 1.24));
      }
    },
    [ensureStateMunis]
  );

  const resetCamera = useCallback(() => {
    setSelectedMuni(null);
    setCamera({ cx: BASE_W / 2, cy: BASE_H / 2, zoom: 1 });
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && rootRef.current) {
        await rootRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore unsupported fullscreen contexts
    }
  }, []);

  useEffect(() => {
    apiFetch<{ items: Array<{ id: string; name: string }> }>('/api/users/executors')
      .then((r) => setExecutors(r.items))
      .catch(() => {});
  }, []);

  const openOsModalForItem = (item: MapItem) => {
    setOsToast(null);
    setOsModal({
      item,
      activityType: item.mapStatus === 'PARALISADO' ? 'SUBSTITUICAO_LAMINA' : 'INSPECAO',
      priority:
        item.mapStatus === 'PARALISADO' ? 'CRITICA' : item.mapStatus === 'COM_RESTRICAO' ? 'ALTA' : 'MEDIA',
      assignedToUserId: '',
      scheduledDate: '',
      estimatedMinutes: item.mapStatus === 'PARALISADO' ? '120' : '60',
      clientWorkOrderRef: item.clientWorkOrderRef ?? '',
      description: item.statusReason || `Atendimento operacional na TAG ${item.tagCode} (${item.model}).`,
      saving: false,
    });
  };

  const submitMapWorkOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!osModal) return;
    setErr(null);
    setOsModal((prev) => (prev ? { ...prev, saving: true } : null));
    try {
      const created = await apiFetch<{ orderNumber: string }>('/api/work-orders', {
        method: 'POST',
        body: JSON.stringify({
          clientId: osModal.item.clientId,
          unitId: osModal.item.unitId,
          areaId: osModal.item.areaId,
          tagId: osModal.item.tagId,
          equipmentId: osModal.item.equipmentId,
          assignedToUserId: osModal.assignedToUserId || null,
          priority: osModal.priority,
          activityType: osModal.activityType,
          clientWorkOrderRef: osModal.clientWorkOrderRef.trim() || null,
          description: osModal.description.trim(),
          scheduledDate: osModal.scheduledDate ? new Date(osModal.scheduledDate).toISOString() : null,
          estimatedMinutes: Number(osModal.estimatedMinutes) || null,
        }),
      });
      setOsToast(`OS ${created.orderNumber} aberta para ${osModal.item.tagCode}!`);
      setOsModal(null);
      await loadMap();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao abrir ordem de serviço.');
      setOsModal((prev) => (prev ? { ...prev, saving: false } : null));
    }
  };

  const unitOptions = useMemo(
    () => (data?.filters.units ?? []).filter((u) => !clientId || u.clientId === clientId),
    [data?.filters.units, clientId]
  );

  // Instant municipality autocomplete across ALL 5,570 Brazilian cities
  const muniSuggestions = useMemo(() => {
    const q = normText(muniSearch.replace(/\s*—\s*[A-Za-z]{2}$/, ''));
    if (!q || q.length < 2) return [];
    const source: MuniIndexTuple[] =
      allMunisIndexCache ?? MAJOR_CITIES.map((c) => [c.name, c.uf, c.cx, c.cy, c.r]);
    const starts: MuniIndexTuple[] = [];
    const contains: MuniIndexTuple[] = [];
    for (const row of source) {
      const n = normText(row[0]);
      if (n.startsWith(q)) starts.push(row);
      else if (n.includes(q)) contains.push(row);
      if (starts.length >= 12) break;
    }
    return [...starts, ...contains].slice(0, 10);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [muniSearch, muniIndexVersion]);

  const unitsInFocusedState = useMemo(() => {
    if (!stateUf) return [];
    const map = new Map<
      string,
      { unitId: string; unitName: string; clientName: string; city: string; uf: string; total: number; paralisado: number; comRestricao: number; ok: number }
    >();
    for (const it of data?.items ?? []) {
      if (it.state.toUpperCase() !== stateUf.toUpperCase()) continue;
      const cur = map.get(it.unitId) ?? {
        unitId: it.unitId,
        unitName: it.unitName,
        clientName: it.clientName,
        city: it.city,
        uf: it.state.toUpperCase(),
        total: 0,
        paralisado: 0,
        comRestricao: 0,
        ok: 0,
      };
      cur.total += 1;
      if (it.mapStatus === 'PARALISADO') cur.paralisado += 1;
      else if (it.mapStatus === 'COM_RESTRICAO') cur.comRestricao += 1;
      else if (it.mapStatus === 'OPERANDO_OK') cur.ok += 1;
      map.set(it.unitId, cur);
    }
    return [...map.values()].sort(
      (a, b) => b.paralisado - a.paralisado || b.comRestricao - a.comRestricao || b.total - a.total
    );
  }, [data?.items, stateUf]);

  const visibleItems = useMemo(() => {
    const all = data?.items ?? [];
    const byStatus = statusFilter ? all.filter((i) => i.mapStatus === statusFilter) : all;
    const byMuni = selectedMuni
      ? byStatus.filter(
          (i) =>
            i.state.toUpperCase() === selectedMuni.uf &&
            normText(i.city) === normText(selectedMuni.name)
        )
      : byStatus;
    const byUnit = !embedded && unitId ? byMuni.filter((i) => i.unitId === unitId) : byMuni;
    const q = searchTerm.trim().toLowerCase();
    if (!q) return byUnit;
    return byUnit.filter(
      (i) =>
        i.tagCode.toLowerCase().includes(q) ||
        i.model.toLowerCase().includes(q) ||
        i.clientName.toLowerCase().includes(q) ||
        i.unitName.toLowerCase().includes(q) ||
        i.city.toLowerCase().includes(q) ||
        i.state.toLowerCase().includes(q) ||
        (i.statusReason ?? '').toLowerCase().includes(q) ||
        (i.executorName ?? '').toLowerCase().includes(q) ||
        (i.clientWorkOrderRef ?? '').toLowerCase().includes(q)
    );
  }, [data?.items, statusFilter, selectedMuni, embedded, unitId, searchTerm]);

  const muniEquipmentCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of data?.items ?? []) {
      const key = `${normText(it.city)}|${it.state.toUpperCase()}`;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [data?.items]);

  const stateStats = useMemo(() => {
    const map = new Map<
      string,
      { uf: string; total: number; paralisado: number; comRestricao: number; ok: number; semChecklist: number }
    >();
    for (const item of data?.items ?? []) {
      const cur = map.get(item.state) ?? {
        uf: item.state,
        total: 0,
        paralisado: 0,
        comRestricao: 0,
        ok: 0,
        semChecklist: 0,
      };
      cur.total += 1;
      if (item.mapStatus === 'PARALISADO') cur.paralisado += 1;
      else if (item.mapStatus === 'COM_RESTRICAO') cur.comRestricao += 1;
      else if (item.mapStatus === 'OPERANDO_OK') cur.ok += 1;
      else cur.semChecklist += 1;
      map.set(item.state, cur);
    }
    return [...map.values()].sort(
      (a, b) => b.paralisado - a.paralisado || b.comRestricao - a.comRestricao || b.total - a.total
    );
  }, [data?.items]);

  const { activeMarkers, pendingClusters, stateSeverity, stateSetWithAssets, duplicateTags } = useMemo(() => {
    const active: Array<{ item: MapItem; x: number; y: number }> = [];
    const pendingByCity = new Map<string, { uf: string; city: string; items: MapItem[]; x: number; y: number }>();
    const sevByState = new Map<string, MapStatus>();
    const assetsSet = new Set<string>();
    const tagCounts = new Map<string, number>();

    const activeGrouped = new Map<string, MapItem[]>();
    for (const item of visibleItems) {
      assetsSet.add(item.state);
      tagCounts.set(item.tagCode, (tagCounts.get(item.tagCode) ?? 0) + 1);

      const curSev = sevByState.get(item.state);
      const rank: Record<MapStatus, number> = {
        PARALISADO: 4,
        COM_RESTRICAO: 3,
        OPERANDO_OK: 2,
        SEM_CHECKLIST: 1,
      };
      if (!curSev || rank[item.mapStatus] > rank[curSev]) {
        sevByState.set(item.state, item.mapStatus);
      }

      const [bx, by] = projectItem(item);
      if (item.mapStatus === 'SEM_CHECKLIST') {
        const key = `${item.state}|${normText(item.city)}`;
        const cur = pendingByCity.get(key) ?? { uf: item.state, city: item.city, items: [], x: bx, y: by };
        cur.items.push(item);
        pendingByCity.set(key, cur);
      } else {
        const key = `${Math.round(bx * 2)}_${Math.round(by * 2)}`;
        const arr = activeGrouped.get(key) ?? [];
        arr.push(item);
        activeGrouped.set(key, arr);
      }
    }

    const invZoomSpread = 1 / Math.pow(Math.max(1, camera.zoom), 0.72);
    for (const group of activeGrouped.values()) {
      group.forEach((item, idx) => {
        const [bx, by] = projectItem(item);
        if (group.length === 1) {
          active.push({ item, x: bx, y: by });
        } else {
          const angle = (idx / group.length) * Math.PI * 2 - Math.PI / 2;
          const baseRadius = group.length <= 4 ? 32 : 38 + (idx % 2) * 18;
          const radius = baseRadius * invZoomSpread;
          active.push({
            item,
            x: Math.max(18, Math.min(BASE_W - 18, bx + Math.cos(angle) * radius)),
            y: Math.max(18, Math.min(BASE_H - 18, by + Math.sin(angle) * radius)),
          });
        }
      });
    }

    const drawOrder: Record<MapStatus, number> = {
      SEM_CHECKLIST: 0,
      OPERANDO_OK: 1,
      COM_RESTRICAO: 2,
      PARALISADO: 3,
    };
    active.sort((a, b) => drawOrder[a.item.mapStatus] - drawOrder[b.item.mapStatus]);

    const clusters = [...pendingByCity.values()].map((c) => {
      const nearActive = active.some((a) => Math.hypot(a.x - c.x, a.y - c.y) < 34 * invZoomSpread);
      return {
        uf: c.uf,
        city: c.city,
        items: c.items,
        count: c.items.length,
        x: nearActive ? c.x - 76 * invZoomSpread : c.x,
        y: nearActive ? c.y + 52 * invZoomSpread : c.y,
      };
    });

    return {
      activeMarkers: active,
      pendingClusters: clusters,
      stateSeverity: sevByState,
      stateSetWithAssets: assetsSet,
      duplicateTags: new Set([...tagCounts.entries()].filter(([, n]) => n > 1).map(([k]) => k)),
    };
  }, [visibleItems, camera.zoom, projectItem]);

  // Visible municipal polygons & collision-free city labels for ANY zoom level!
  const visibleMunisPolys = useMemo(() => {
    if (!showMunicipalities || camera.zoom < 1.85) return [];
    const list: Array<{ uf: string; m: MuniShape }> = [];
    for (const [uf, payload] of Object.entries(loadedStatesMunis)) {
      const st = STATE_BY_UF.get(uf);
      if (!st) continue;
      if (st.bb[2] < vx || st.bb[0] > vx + vw || st.bb[3] < vy || st.bb[1] > vy + vh) continue;
      for (const m of payload.munis) {
        if (m.bb[2] < vx || m.bb[0] > vx + vw || m.bb[3] < vy || m.bb[1] > vy + vh) continue;
        list.push({ uf, m });
      }
    }
    return list;
  }, [showMunicipalities, camera.zoom, loadedStatesMunis, vx, vy, vw, vh]);

  const invScale = 1 / Math.pow(camera.zoom, 0.72);
  const labelScale = 1 / camera.zoom;

  // Smart decluttered city labels: capitals -> industrial hubs (BH, Betim, Contagem...) -> ALL 5,570 municipalities at high zoom!
  const visibleCityLabels = useMemo(() => {
    const padX = vw * 0.04;
    const padY = vh * 0.04;
    const candidates: Array<{ key: string; name: string; uf: string; x: number; y: number; prio: number; isCap: boolean; hasAssets: boolean }> = [];

    for (const c of MAJOR_CITIES) {
      if (c.cx < vx - padX || c.cx > vx + vw + padX || c.cy < vy - padY || c.cy > vy + vh + padY) continue;
      const count = muniEquipmentCounts.get(`${normText(c.name)}|${c.uf}`) ?? 0;
      const isSelectedCity = selectedMuni?.uf === c.uf && normText(selectedMuni.name) === normText(c.name);
      candidates.push({
        key: `hub-${c.uf}-${c.id}`,
        name: c.name,
        uf: c.uf,
        x: c.cx,
        y: c.cy,
        prio: (isSelectedCity ? 200 : 0) + (count > 0 ? 120 : 0) + (c.cap ? 100 : 40),
        isCap: c.cap,
        hasAssets: count > 0,
      });
    }

    // When deeply zoomed in (>= 6.5×), include ALL real IBGE municipalities inside the viewport!
    if (camera.zoom >= 6.5) {
      const seenKeys = new Set(candidates.map((c) => `${normText(c.name)}|${c.uf}`));
      for (const { uf, m } of visibleMunisPolys) {
        const k = `${normText(m.n)}|${uf}`;
        if (seenKeys.has(k)) continue;
        const count = muniEquipmentCounts.get(k) ?? 0;
        const isSel = selectedMuni?.uf === uf && selectedMuni.id === m.id;
        candidates.push({
          key: `mun-${m.id}`,
          name: m.n,
          uf,
          x: m.cx,
          y: m.cy,
          prio: (isSel ? 200 : 0) + (count > 0 ? 110 : 10),
          isCap: false,
          hasAssets: count > 0,
        });
      }
    }

    candidates.sort((a, b) => b.prio - a.prio || a.name.localeCompare(b.name, 'pt-BR'));

    // Greedy collision-free placement in SVG coordinate space scaled to current zoom
    const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    // Reserve space for active equipment markers so city labels don't collide with red/yellow/green dots
    for (const mk of activeMarkers) {
      const r = 14 * invScale;
      placed.push({ x1: mk.x - r, y1: mk.y - r, x2: mk.x + r, y2: mk.y + r });
    }

    const result: typeof candidates = [];
    const maxLabels = camera.zoom >= 9 ? 55 : camera.zoom >= 4.5 ? 36 : camera.zoom >= 2.2 ? 24 : 14;
    for (const cand of candidates) {
      if (result.length >= maxLabels && cand.prio < 100) continue;
      if (camera.zoom < 1.8 && !cand.isCap && !cand.hasAssets) continue;
      const fontPx = (cand.isCap ? 10.6 : cand.hasAssets ? 10.2 : 9.1) * labelScale;
      const boxW = Math.max(26 * labelScale, cand.name.length * fontPx * 0.56);
      const boxH = fontPx * 1.45;
      const bx1 = cand.x - boxW / 2;
      const by1 = cand.y + 4 * labelScale;
      const bx2 = cand.x + boxW / 2;
      const by2 = by1 + boxH;

      const collides =
        cand.prio < 180 &&
        placed.some((p) => bx1 < p.x2 && bx2 > p.x1 && by1 < p.y2 && by2 > p.y1);
      if (collides) continue;
      placed.push({ x1: bx1, y1: by1, x2: bx2, y2: by2 });
      result.push(cand);
    }
    return result;
  }, [camera.zoom, vx, vy, vw, vh, visibleMunisPolys, muniEquipmentCounts, selectedMuni, activeMarkers, invScale, labelScale]);

  const monitoredTotal =
    (data?.summary.paralisado ?? 0) + (data?.summary.comRestricao ?? 0) + (data?.summary.ok ?? 0);
  const availabilityPct =
    monitoredTotal > 0
      ? Math.round((((data?.summary.ok ?? 0) + (data?.summary.comRestricao ?? 0) * 0.5) / monitoredTotal) * 100)
      : 0;
  const coveragePct =
    (data?.summary.total ?? 0) > 0 ? Math.round((monitoredTotal / (data?.summary.total ?? 1)) * 100) : 0;

  const toggleStatusCard = (status: MapStatus) => {
    setStatusFilter((prev) => (prev === status ? '' : status));
    setSelectedItem(null);
  };

  const handleSelectItem = (item: MapItem) => {
    setSelectedItem(item);
    ensureStateMunis(item.state);
    const [px, py] = projectItem(item);
    if (camera.zoom < 2.2) {
      const st = STATE_BY_UF.get(item.state.toUpperCase());
      if (st) {
        const box = computeZoomForBox(st.bb, 1.3);
        setCamera({ cx: px, cy: py, zoom: Math.max(box.zoom, 3.0) });
      }
    }
  };

  const onSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (camera.zoom <= 1.02) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, cx: camera.cx, cy: camera.cy };
  };

  const onSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = ((e.clientX - dragRef.current.startX) / rect.width) * vw;
    const dy = ((e.clientY - dragRef.current.startY) / rect.height) * vh;
    setCamera((prev) => ({
      ...prev,
      cx: Math.max(20, Math.min(BASE_W - 20, dragRef.current!.cx - dx)),
      cy: Math.max(20, Math.min(BASE_H - 20, dragRef.current!.cy - dy)),
    }));
  };

  const onSvgPointerUp = () => {
    dragRef.current = null;
  };

  const onSvgWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    if (embedded && camera.zoom === 1 && e.deltaY > 0) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.32 : 0.76;
    setCamera((prev) => ({ ...prev, zoom: Math.max(1, Math.min(MAX_ZOOM, prev.zoom * factor)) }));
  };

  const liveStatusText =
    tickSec < 15 ? 'Agora' : tickSec < 60 ? `há ${tickSec}s` : `há ${Math.floor(tickSec / 60)}m`;

  return (
    <div
      ref={rootRef}
      className={
        isFullscreen
          ? 'bg-[#030D1E] min-h-screen p-4 flex flex-col gap-3 overflow-auto'
          : embedded
            ? 'bg-white rounded-2xl border border-slate-200/90 shadow-md shadow-slate-900/5 overflow-hidden'
            : ''
      }
    >
      {/* Embedded Royal Navy Command Header */}
      {embedded && !isFullscreen && (
        <div className="bg-gradient-to-r from-[#041F3E] via-[#0B325B] to-[#082B52] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/20">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-[#F96302]/20 border border-[#F96302]/40 flex items-center justify-center shrink-0">
              <Radio className="w-4 h-4 text-[#F96302] animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-[13px] font-extrabold tracking-tight truncate">
                  Mapa de Operação — Brasil (5.570 Municípios IBGE)
                </h2>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[9px] font-black uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Ao Vivo
                </span>
              </div>
              <p className="text-[10px] text-sky-200/80 truncate">
                Dê zoom em qualquer estado para visualizar cidades e municípios • Atualizado {liveStatusText}
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => toggleStatusCard('PARALISADO')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-extrabold cursor-pointer transition border ${
                statusFilter === 'PARALISADO'
                  ? 'bg-red-500 text-white border-red-300 shadow-lg shadow-red-500/30'
                  : 'bg-red-500/15 text-red-200 border-red-400/30 hover:bg-red-500/30'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
              {data?.summary.paralisado ?? 0} Paralisados
            </button>
            <button
              type="button"
              onClick={() => toggleStatusCard('COM_RESTRICAO')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-extrabold cursor-pointer transition border ${
                statusFilter === 'COM_RESTRICAO'
                  ? 'bg-amber-400 text-slate-950 border-amber-200 shadow-lg shadow-amber-400/30'
                  : 'bg-amber-500/15 text-amber-200 border-amber-400/30 hover:bg-amber-500/30'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-amber-300 animate-pulse" />
              {data?.summary.comRestricao ?? 0} Restrição
            </button>
            <button
              type="button"
              onClick={() => toggleStatusCard('OPERANDO_OK')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-extrabold cursor-pointer transition border ${
                statusFilter === 'OPERANDO_OK'
                  ? 'bg-emerald-500 text-white border-emerald-300 shadow-lg shadow-emerald-500/30'
                  : 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30 hover:bg-emerald-500/30'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              {data?.summary.ok ?? 0} OK
            </button>
            <button
              type="button"
              onClick={loadMap}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-sky-100 cursor-pointer transition"
              title="Atualizar mapa agora"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <Link
              href="/app/mapa"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F96302] hover:bg-orange-500 text-white font-bold transition shadow-sm"
              title="Abrir Centro de Controle em tela cheia"
            >
              <Maximize2 className="w-3 h-3" />
              Tela Cheia
            </Link>
          </div>
        </div>
      )}

      <div className={embedded && !isFullscreen ? 'p-3 space-y-3' : ''}>
        {err && (
          <div className="mb-3 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
            <AlertOctagon className="w-4 h-4 shrink-0" />
            <span>{err}</span>
          </div>
        )}

        {/* Executive KPI Cards (Standalone & Presentation Mode) */}
        {(!embedded || isFullscreen) && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
            <button
              type="button"
              onClick={() => toggleStatusCard('PARALISADO')}
              className={`relative overflow-hidden text-left rounded-2xl p-4 border transition cursor-pointer group ${
                statusFilter === 'PARALISADO'
                  ? 'bg-gradient-to-br from-red-600 to-rose-700 text-white border-red-400 shadow-lg shadow-red-600/25'
                  : isFullscreen
                    ? 'bg-[#0B1C34] text-white border-red-500/40 hover:border-red-400'
                    : 'bg-gradient-to-br from-white to-red-50/70 text-slate-900 border-red-200/90 hover:shadow-md hover:shadow-red-500/10'
              }`}
            >
              <div className="absolute -right-4 -top-4 w-20 h-20 rounded-full bg-red-500/15 blur-xl group-hover:bg-red-500/25 transition" />
              <div className="flex items-center justify-between relative">
                <span className={`text-[11px] font-extrabold uppercase tracking-wider ${statusFilter === 'PARALISADO' ? 'text-red-100' : isFullscreen ? 'text-red-300' : 'text-red-700'}`}>
                  Paralisados
                </span>
                <span className="relative flex h-3 w-3">
                  <span className="cco-ping-calm absolute inline-flex h-full w-full rounded-full bg-red-400" />
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500 border border-white" />
                </span>
              </div>
              <div className="flex items-baseline gap-2 mt-1.5 relative">
                <span className="text-3xl font-black tracking-tight">{data?.summary.paralisado ?? 0}</span>
                {monitoredTotal > 0 && (
                  <span className={`text-[11px] font-bold ${statusFilter === 'PARALISADO' ? 'text-red-100' : 'text-red-500'}`}>
                    {Math.round(((data?.summary.paralisado ?? 0) / monitoredTotal) * 100)}% monitorados
                  </span>
                )}
              </div>
              <div className={`text-[11px] mt-1 relative ${statusFilter === 'PARALISADO' ? 'text-red-100' : isFullscreen ? 'text-slate-400' : 'text-slate-500'}`}>
                Ação imediata requerida
              </div>
            </button>

            <button
              type="button"
              onClick={() => toggleStatusCard('COM_RESTRICAO')}
              className={`relative overflow-hidden text-left rounded-2xl p-4 border transition cursor-pointer group ${
                statusFilter === 'COM_RESTRICAO'
                  ? 'bg-gradient-to-br from-amber-400 to-orange-400 text-slate-950 border-amber-300 shadow-lg shadow-amber-500/25'
                  : isFullscreen
                    ? 'bg-[#0B1C34] text-white border-amber-400/40 hover:border-amber-300'
                    : 'bg-gradient-to-br from-white to-amber-50/70 text-slate-900 border-amber-200/90 hover:shadow-md hover:shadow-amber-500/10'
              }`}
            >
              <div className="absolute -right-4 -top-4 w-20 h-20 rounded-full bg-amber-400/20 blur-xl group-hover:bg-amber-400/30 transition" />
              <div className="flex items-center justify-between relative">
                <span className={`text-[11px] font-extrabold uppercase tracking-wider ${statusFilter === 'COM_RESTRICAO' ? 'text-amber-950' : isFullscreen ? 'text-amber-300' : 'text-amber-700'}`}>
                  Com Restrição
                </span>
                <span className="relative flex h-3 w-3">
                  <span className="cco-ping-calm absolute inline-flex h-full w-full rounded-full bg-amber-400" />
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-400 border border-white" />
                </span>
              </div>
              <div className="flex items-baseline gap-2 mt-1.5 relative">
                <span className="text-3xl font-black tracking-tight">{data?.summary.comRestricao ?? 0}</span>
                {monitoredTotal > 0 && (
                  <span className={`text-[11px] font-bold ${statusFilter === 'COM_RESTRICAO' ? 'text-amber-900' : 'text-amber-600'}`}>
                    {Math.round(((data?.summary.comRestricao ?? 0) / monitoredTotal) * 100)}% monitorados
                  </span>
                )}
              </div>
              <div className={`text-[11px] mt-1 relative ${statusFilter === 'COM_RESTRICAO' ? 'text-amber-950' : isFullscreen ? 'text-slate-400' : 'text-slate-500'}`}>
                Acompanhamento prioritário
              </div>
            </button>

            <button
              type="button"
              onClick={() => toggleStatusCard('OPERANDO_OK')}
              className={`relative overflow-hidden text-left rounded-2xl p-4 border transition cursor-pointer group ${
                statusFilter === 'OPERANDO_OK'
                  ? 'bg-gradient-to-br from-emerald-600 to-teal-600 text-white border-emerald-400 shadow-lg shadow-emerald-600/25'
                  : isFullscreen
                    ? 'bg-[#0B1C34] text-white border-emerald-500/40 hover:border-emerald-400'
                    : 'bg-gradient-to-br from-white to-emerald-50/70 text-slate-900 border-emerald-200/90 hover:shadow-md hover:shadow-emerald-500/10'
              }`}
            >
              <div className="absolute -right-4 -top-4 w-20 h-20 rounded-full bg-emerald-500/15 blur-xl group-hover:bg-emerald-500/25 transition" />
              <div className="flex items-center justify-between relative">
                <span className={`text-[11px] font-extrabold uppercase tracking-wider ${statusFilter === 'OPERANDO_OK' ? 'text-emerald-100' : isFullscreen ? 'text-emerald-300' : 'text-emerald-700'}`}>
                  Operando OK
                </span>
                <span className="relative flex h-3 w-3">
                  <span className="cco-ping-calm absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500 border border-white" />
                </span>
              </div>
              <div className="flex items-baseline gap-2 mt-1.5 relative">
                <span className="text-3xl font-black tracking-tight">{data?.summary.ok ?? 0}</span>
                {monitoredTotal > 0 && (
                  <span className={`text-[11px] font-bold ${statusFilter === 'OPERANDO_OK' ? 'text-emerald-100' : 'text-emerald-600'}`}>
                    Índice saúde: {availabilityPct}%
                  </span>
                )}
              </div>
              <div className={`text-[11px] mt-1 relative ${statusFilter === 'OPERANDO_OK' ? 'text-emerald-100' : isFullscreen ? 'text-slate-400' : 'text-slate-500'}`}>
                Dentro dos parâmetros IMA
              </div>
            </button>

            <button
              type="button"
              onClick={() => toggleStatusCard('SEM_CHECKLIST')}
              className={`relative overflow-hidden text-left rounded-2xl p-4 border transition cursor-pointer group ${
                statusFilter === 'SEM_CHECKLIST'
                  ? 'bg-gradient-to-br from-[#0B325B] to-[#12457B] text-white border-sky-400 shadow-lg'
                  : isFullscreen
                    ? 'bg-[#0B1C34] text-white border-sky-500/30 hover:border-sky-400'
                    : 'bg-gradient-to-br from-white to-slate-50 text-slate-900 border-slate-200 hover:shadow-md'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className={`text-[11px] font-extrabold uppercase tracking-wider ${statusFilter === 'SEM_CHECKLIST' ? 'text-sky-200' : isFullscreen ? 'text-sky-300' : 'text-slate-600'}`}>
                  Cobertura do Parque
                </span>
                <Activity className={`w-4 h-4 ${statusFilter === 'SEM_CHECKLIST' ? 'text-sky-300' : 'text-[#0B325B]'}`} />
              </div>
              <div className="flex items-baseline gap-2 mt-1.5">
                <span className="text-3xl font-black tracking-tight">{coveragePct}%</span>
                <span className={`text-[11px] font-bold ${statusFilter === 'SEM_CHECKLIST' ? 'text-sky-100' : isFullscreen ? 'text-slate-300' : 'text-slate-500'}`}>
                  {monitoredTotal}/{data?.summary.total ?? 0} ativos
                </span>
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-slate-200/70 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#0B325B] via-sky-500 to-[#F96302] transition-all duration-700"
                  style={{ width: `${coveragePct}%` }}
                />
              </div>
            </button>
          </div>
        )}

        {/* Standalone Filters + 5,570 Municipality Search Toolbar */}
        {!embedded && !isFullscreen && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3 mb-3 flex flex-wrap items-center gap-2">
            {/* Municipality autocomplete across ALL 5,570 Brazilian cities */}
            <div className="relative flex-1 min-w-[230px]">
              <MapPin className="w-3.5 h-3.5 text-[#F96302] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={muniSearch}
                onFocus={() => setMuniMenuOpen(true)}
                onBlur={() => setTimeout(() => setMuniMenuOpen(false), 180)}
                onChange={(e) => {
                  setMuniSearch(e.target.value);
                  setMuniMenuOpen(true);
                  if (!e.target.value.trim()) setSelectedMuni(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && muniSuggestions[0]) {
                    const [name, uf, cx, cy] = muniSuggestions[0];
                    focusMunicipality(uf, name, cx, cy);
                  }
                }}
                placeholder="Ir para município (ex: Betim, BH, Congonhas, Itabira)..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50/70 focus:bg-white focus:border-[#F96302] focus:outline-none text-xs"
              />
              {muniMenuOpen && muniSuggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-9 z-50 bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden max-h-64 overflow-y-auto">
                  {muniSuggestions.map(([name, uf, cx, cy, regiao]) => {
                    const eqCount = muniEquipmentCounts.get(`${normText(name)}|${uf}`) ?? 0;
                    return (
                      <button
                        key={`${name}-${uf}`}
                        type="button"
                        onMouseDown={() => focusMunicipality(uf, name, cx, cy)}
                        className="w-full text-left px-3 py-2 flex items-center justify-between gap-2 hover:bg-orange-50 text-xs border-b border-slate-100 last:border-b-0 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <span className="font-bold text-slate-900">{name}</span>
                          <span className="text-slate-500"> — {uf}</span>
                          {regiao && <div className="text-[10px] text-slate-400 truncate">Região: {regiao}</div>}
                        </div>
                        {eqCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#0B325B] text-white text-[9.5px] font-bold shrink-0">
                            {eqCount} eq.
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <select
              value={clientId}
              onChange={(e) => {
                setClientId(e.target.value);
                setUnitId('');
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
            >
              <option value="">Todos os clientes</option>
              {(data?.filters.clients ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>

            <select
              value={stateUf}
              onChange={(e) => {
                const uf = e.target.value;
                setStateUf(uf);
                setSelectedMuni(null);
                if (uf) focusState(uf);
                else resetCamera();
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
            >
              <option value="">Todos os 27 estados</option>
              {STATES.map((st) => (
                <option key={st.uf} value={st.uf}>
                  {st.uf} — {st.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowMunicipalities((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                showMunicipalities
                  ? 'bg-sky-50 border-sky-300 text-[#0B325B]'
                  : 'bg-white border-slate-300 text-slate-500'
              }`}
              title="Mostrar/ocultar divisões municipais do IBGE ao dar zoom"
            >
              <Layers className="w-3.5 h-3.5" />
              Municípios
            </button>

            <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 cursor-pointer select-none px-1">
              <input
                type="checkbox"
                checked={showPendingClusters}
                onChange={(e) => setShowPendingClusters(e.target.checked)}
                className="accent-[#0B325B]"
              />
              Pendentes
            </label>
            <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 cursor-pointer select-none px-1">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="accent-[#0B325B]"
              />
              Auto
            </label>
            <button
              type="button"
              onClick={loadMap}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B325B] hover:bg-[#082445] text-white text-xs font-bold cursor-pointer transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer transition shadow-sm"
              title="Abrir em modo apresentação TV / cliente"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Apresentação
            </button>
            {(clientId || unitId || stateUf || statusFilter || searchTerm || selectedMuni || muniSearch) && (
              <button
                type="button"
                onClick={() => {
                  setClientId('');
                  setUnitId('');
                  setStateUf('');
                  setStatusFilter('');
                  setSearchTerm('');
                  setSelectedMuni(null);
                  setMuniSearch('');
                  resetCamera();
                }}
                className="text-xs font-bold text-slate-500 hover:text-slate-900 cursor-pointer px-1"
              >
                Limpar
              </button>
            )}
          </div>
        )}

        {/* Main Split Grid: Geospatial Radar Map + Executive Panel */}
        <div
          className={`grid grid-cols-1 gap-3.5 items-stretch ${
            embedded && !isFullscreen
              ? 'lg:grid-cols-[1.24fr_0.96fr] lg:h-[505px]'
              : isFullscreen
                ? 'xl:grid-cols-[1.45fr_0.85fr] xl:h-[calc(100vh-195px)] xl:min-h-[500px]'
                : 'xl:grid-cols-[1.45fr_0.85fr] xl:h-[calc(100vh-295px)] xl:min-h-[475px] xl:max-h-[650px]'
          }`}
        >
          {/* ================= BRAZIL GEOSPATIAL RADAR + 5,570 IBGE MUNICIPALITIES ================= */}
          <div className="rounded-2xl overflow-hidden border border-sky-400/25 shadow-xl shadow-slate-950/25 bg-[#030F23] flex flex-col relative min-h-[400px] lg:min-h-0 h-full">
            <div className="px-3.5 py-2 bg-[#04142C]/90 backdrop-blur border-b border-sky-300/15 flex flex-wrap items-center justify-between gap-2 text-[11px] text-white z-20">
              <div className="flex items-center gap-2 min-w-0">
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="cco-ping-calm absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
                </span>
                <span className="font-bold tracking-tight truncate">
                  {loadingUf
                    ? `Carregando municípios de ${loadingUf} (IBGE)...`
                    : selectedMuni
                      ? `${selectedMuni.name} — ${selectedMuni.uf}${selectedMuni.regiao ? ` · Região: ${selectedMuni.regiao}` : ''}`
                      : camera.zoom >= 6.5
                        ? `Zoom ${camera.zoom.toFixed(1)}× · Nomes municipais ativos (arraste para explorar)`
                        : camera.zoom >= 1.85
                          ? `Zoom ${camera.zoom.toFixed(1)}× · Divisões municipais IBGE ativas (clique no município ou dê mais zoom)`
                          : 'Clique em qualquer estado para abrir todos os municípios'}
                </span>
              </div>

              <div className="flex items-center gap-2.5 text-[10px] font-semibold text-sky-100/90 shrink-0">
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#FF4757] shadow-[0_0_8px_#EF4444]" /> Paralisado</span>
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#FACC15] shadow-[0_0_8px_#F59E0B]" /> Restrição</span>
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#2ED573] shadow-[0_0_8px_#10B981]" /> OK</span>
              </div>
            </div>

            {/* Map Interactive Canvas */}
            <div
              className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden"
              style={{
                background:
                  'radial-gradient(circle at 52% 48%, #0B2A54 0%, #051630 52%, #020A17 100%)',
              }}
            >
              {/* Subtle Radar Graticule Rings */}
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center opacity-20">
                <div className="w-[240px] h-[240px] rounded-full border border-sky-400/35" />
                <div className="absolute w-[390px] h-[390px] rounded-full border border-sky-400/25 border-dashed" />
                <div className="absolute w-[540px] h-[540px] rounded-full border border-sky-400/15" />
              </div>

              {/* Rotating Radar Sweep (only at overview zoom so close-up city reading stays crisp) */}
              {camera.zoom < 4 && (
                <div
                  className="absolute w-[640px] h-[640px] rounded-full pointer-events-none cco-radar-sweep opacity-25"
                  style={{
                    background:
                      'conic-gradient(from 0deg, rgba(56,189,248,0) 0deg, rgba(56,189,248,0) 308deg, rgba(56,189,248,0.18) 358deg, rgba(125,211,252,0.45) 360deg)',
                  }}
                />
              )}

              {/* Subtle Coordinate Grid */}
              <div
                className="absolute inset-0 opacity-[0.07] pointer-events-none"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, #7DD3FC 1px, transparent 1px), linear-gradient(to bottom, #7DD3FC 1px, transparent 1px)',
                  backgroundSize: '48px 48px',
                }}
              />

              {/* Top-Right Floating Zoom Controls */}
              <div className="absolute top-3 right-3 z-30 flex flex-col gap-1.5">
                {isFullscreen && (
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    className="w-8 h-8 rounded-lg bg-[#04142C]/85 hover:bg-[#0B325B] border border-sky-400/35 text-white flex items-center justify-center cursor-pointer shadow-lg"
                    title="Sair da tela cheia"
                  >
                    <Minimize2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCamera((p) => ({ ...p, zoom: Math.min(MAX_ZOOM, p.zoom * 1.55) }))}
                  className="w-8 h-8 rounded-lg bg-[#04142C]/85 hover:bg-[#0B325B] border border-sky-400/35 text-white flex items-center justify-center cursor-pointer shadow-lg"
                  title="Aumentar zoom (ver municípios)"
                >
                  <Plus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCamera((p) => ({ ...p, zoom: Math.max(1, p.zoom / 1.55) }))}
                  className="w-8 h-8 rounded-lg bg-[#04142C]/85 hover:bg-[#0B325B] border border-sky-400/35 text-white flex items-center justify-center cursor-pointer shadow-lg"
                  title="Diminuir zoom"
                >
                  <Minus className="w-4 h-4" />
                </button>
              <button
                type="button"
                onClick={() => {
                  setStateUf('');
                  setUnitId('');
                  setSelectedMuni(null);
                  setMuniSearch('');
                  resetCamera();
                }}
                className="w-8 h-8 rounded-lg bg-[#04142C]/85 hover:bg-[#0B325B] border border-sky-400/35 text-sky-200 flex items-center justify-center cursor-pointer shadow-lg"
                title="Ver Brasil inteiro"
              >
                  <LocateFixed className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Top-Left Dynamic State & Project Units Shortcuts */}
              <div className="absolute top-3 left-3 z-30 flex flex-wrap items-center gap-1.5 max-w-[82%]">
                <button
                  type="button"
                  onClick={() => {
                    setStateUf('');
                    setUnitId('');
                    setSelectedMuni(null);
                    setMuniSearch('');
                    resetCamera();
                  }}
                  className={`px-2 py-1 rounded-md text-[10px] font-extrabold border backdrop-blur cursor-pointer transition ${
                    camera.zoom <= 1.1 && !stateUf
                      ? 'bg-sky-500/30 border-sky-300/60 text-white'
                      : 'bg-[#04142C]/85 border-white/15 text-sky-200 hover:border-sky-300/50'
                  }`}
                >
                  Brasil
                </button>

                {/* Show active states when viewing all Brazil */}
                {!stateUf &&
                  stateStats.slice(0, 5).map((st) => (
                    <button
                      key={st.uf}
                      type="button"
                      onClick={() => {
                        setSelectedMuni(null);
                        setUnitId('');
                        setStateUf(st.uf);
                        focusState(st.uf);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-extrabold border backdrop-blur cursor-pointer transition bg-[#04142C]/85 border-sky-400/30 text-white hover:border-[#F96302]/80"
                    >
                      <Crosshair className="w-2.5 h-2.5 text-[#F96302]" />
                      <span>{st.uf}</span>
                      <span className="text-sky-300/80 font-bold">({st.total})</span>
                    </button>
                  ))}

                {/* When a state is clicked/focused, dynamically show its real project units! */}
                {stateUf && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMuni(null);
                        setUnitId('');
                        focusState(stateUf);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-extrabold border backdrop-blur cursor-pointer transition bg-[#0B325B]/90 border-sky-300/60 text-white"
                    >
                      <Crosshair className="w-2.5 h-2.5 text-sky-300" />
                      <span>{stateUf} — {STATE_BY_UF.get(stateUf)?.name ?? stateUf}</span>
                    </button>

                    {unitsInFocusedState.length > 0 ? (
                      unitsInFocusedState.slice(0, 6).map((u) => {
                        const isActiveUnit =
                          (!embedded && unitId === u.unitId) ||
                          (selectedMuni?.uf === u.uf && normText(selectedMuni.name) === normText(u.city));
                        return (
                          <button
                            key={u.unitId}
                            type="button"
                            onClick={() => focusUnit(u)}
                            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-extrabold border backdrop-blur cursor-pointer transition ${
                              isActiveUnit
                                ? 'bg-[#F96302] border-orange-200 text-white shadow-lg shadow-orange-500/30'
                                : 'bg-[#04142C]/85 border-sky-400/30 text-sky-100 hover:border-[#F96302]'
                            }`}
                            title={`Focar na unidade ${u.unitName} (${u.city}/${u.uf})`}
                          >
                            <MapPin className="w-2.5 h-2.5 shrink-0" />
                            <span>
                              {u.unitName} · {u.city}
                            </span>
                            {u.paralisado > 0 && <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />}
                            <span className="opacity-80">({u.total})</span>
                          </button>
                        );
                      })
                    ) : (
                      <span className="px-2 py-1 rounded-md text-[10px] font-semibold border border-white/15 bg-[#04142C]/80 text-slate-300 backdrop-blur">
                        Nenhuma unidade cadastrada em {stateUf}
                      </span>
                    )}
                  </>
                )}
              </div>

              {/* Exact Web Mercator Brazil SVG + All 5,570 IBGE Municipalities */}
              <svg
                viewBox={`${vx} ${vy} ${vw} ${vh}`}
                className={`relative z-10 select-none w-full h-full ${
                  camera.zoom > 1.05 ? 'cursor-grab active:cursor-grabbing' : ''
                }`}
                role="img"
                aria-label="Mapa do Brasil com estados e municípios oficiais do IBGE"
                onPointerDown={onSvgPointerDown}
                onPointerMove={onSvgPointerMove}
                onPointerUp={onSvgPointerUp}
                onPointerLeave={onSvgPointerUp}
                onWheel={onSvgWheel}
                onDoubleClick={() => setCamera((p) => ({ ...p, zoom: Math.min(MAX_ZOOM, p.zoom * 2) }))}
              >
                <defs>
                  <filter id="br-shadow" x="-15%" y="-15%" width="130%" height="130%">
                    <feDropShadow dx="0" dy="8" stdDeviation="12" floodColor="#0EA5E9" floodOpacity="0.28" />
                  </filter>
                  <filter id="glow-red" x="-80%" y="-80%" width="260%" height="260%">
                    <feGaussianBlur stdDeviation="4" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                  <filter id="glow-amber" x="-80%" y="-80%" width="260%" height="260%">
                    <feGaussianBlur stdDeviation="3.2" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                  <filter id="glow-green" x="-80%" y="-80%" width="260%" height="260%">
                    <feGaussianBlur stdDeviation="3" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>

                  <linearGradient id="grad-default" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#123158" />
                    <stop offset="100%" stopColor="#091D37" />
                  </linearGradient>
                  <linearGradient id="grad-active-empty" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#1D4B82" />
                    <stop offset="100%" stopColor="#0E294D" />
                  </linearGradient>
                  <linearGradient id="grad-paralisado" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#7C1D30" />
                    <stop offset="100%" stopColor="#350E1B" />
                  </linearGradient>
                  <linearGradient id="grad-restricao" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#6B4D12" />
                    <stop offset="100%" stopColor="#2F210A" />
                  </linearGradient>
                  <linearGradient id="grad-ok" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#105944" />
                    <stop offset="100%" stopColor="#072D25" />
                  </linearGradient>
                </defs>

                {/* Base 27 State Polygons */}
                <g filter={camera.zoom < 3.5 ? 'url(#br-shadow)' : undefined}>
                  {STATES.map((st) => {
                    const sev = stateSeverity.get(st.uf);
                    const hasAssets = stateSetWithAssets.has(st.uf);
                    const isFocusedUf = stateUf === st.uf;
                    const fillUrl =
                      sev === 'PARALISADO'
                        ? 'url(#grad-paralisado)'
                        : sev === 'COM_RESTRICAO'
                          ? 'url(#grad-restricao)'
                          : sev === 'OPERANDO_OK'
                            ? 'url(#grad-ok)'
                            : hasAssets
                              ? 'url(#grad-active-empty)'
                              : 'url(#grad-default)';
                    const stroke = isFocusedUf
                      ? '#38BDF8'
                      : sev === 'PARALISADO'
                        ? '#FB7185'
                        : sev === 'COM_RESTRICAO'
                          ? '#FBBF24'
                          : sev === 'OPERANDO_OK'
                            ? '#34D399'
                            : hasAssets
                              ? '#60A5FA'
                              : '#244D7D';

                    return (
                      <path
                        key={st.uf}
                        d={st.d}
                        fill={fillUrl}
                        stroke={stroke}
                        strokeWidth={(isFocusedUf ? 2.2 : sev ? 1.4 : 0.9) * labelScale}
                        strokeLinejoin="round"
                        className="transition-colors duration-200 hover:brightness-125 cursor-pointer"
                        onMouseEnter={() => setHoveredState({ uf: st.uf, name: st.name })}
                        onMouseLeave={() => setHoveredState(null)}
                        onClick={() => {
                          setSelectedMuni(null);
                          setUnitId('');
                          setStateUf(st.uf);
                          focusState(st.uf);
                        }}
                      />
                    );
                  })}
                </g>

                {/* Official IBGE Municipal Boundaries (all 5,570 municipalities, loaded per visible state!) */}
                {visibleMunisPolys.length > 0 && (
                  <g>
                    {visibleMunisPolys.map(({ uf, m }) => {
                      const isSel = selectedMuni?.uf === uf && selectedMuni.id === m.id;
                      const isHov = hoveredMuni?.uf === uf && hoveredMuni.name === m.n;
                      const eqCount = muniEquipmentCounts.get(`${normText(m.n)}|${uf}`) ?? 0;
                      const fill = isSel
                        ? 'rgba(249, 99, 2, 0.36)'
                        : isHov
                          ? 'rgba(56, 189, 248, 0.30)'
                          : eqCount > 0
                            ? 'rgba(255, 255, 255, 0.08)'
                            : 'transparent';
                      const stroke = isSel
                        ? '#F96302'
                        : isHov
                          ? '#7DD3FC'
                          : eqCount > 0
                            ? 'rgba(255, 255, 255, 0.55)'
                            : 'rgba(148, 197, 255, 0.28)';
                      return (
                        <path
                          key={m.id}
                          d={m.d}
                          fill={fill}
                          stroke={stroke}
                          strokeWidth={(isSel ? 2 : isHov ? 1.4 : eqCount > 0 ? 0.95 : 0.45) * labelScale}
                          strokeLinejoin="round"
                          className="cursor-pointer"
                          onMouseEnter={() => {
                            setHoveredMuni({ uf, name: m.n, regiao: m.r, count: eqCount });
                          }}
                          onMouseLeave={() => setHoveredMuni(null)}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedMuni({ uf, id: m.id, name: m.n, regiao: m.r });
                            setStateUf(uf);
                            setMuniSearch(`${m.n} — ${uf}`);
                            if (camera.zoom < 6) {
                              const box = computeZoomForBox(m.bb, 4.5);
                              setCamera({ cx: box.cx, cy: box.cy, zoom: Math.max(8, Math.min(20, box.zoom)) });
                            }
                          }}
                        />
                      );
                    })}
                  </g>
                )}

                {/* State UF Watermarks (fade out when municipal labels take over!) */}
                {camera.zoom < 5.5 &&
                  STATES.map((st) => {
                    const hasSev = stateSeverity.has(st.uf);
                    return (
                      <text
                        key={`lbl-${st.uf}`}
                        x={st.cx}
                        y={st.cy}
                        textAnchor="middle"
                        fontSize={(camera.zoom >= 2.2 ? 15 : hasSev ? 12 : 10) * labelScale}
                        fontWeight="900"
                        letterSpacing="0.06em"
                        fill={
                          camera.zoom >= 2.2
                            ? 'rgba(241,245,249,0.22)'
                            : hasSev
                              ? 'rgba(241,245,249,0.72)'
                              : 'rgba(148,163,184,0.48)'
                        }
                        className="pointer-events-none"
                      >
                        {st.uf}
                      </text>
                    );
                  })}

                {/* City / Municipality Micro-Dots & Decluttered Readable Labels */}
                <g className="pointer-events-none">
                  {visibleCityLabels.map((c) => {
                    const fontSize = (c.isCap ? 10.6 : c.hasAssets ? 10.2 : 9.1) * labelScale;
                    const hasOverlappingCluster = pendingClusters.some(
                      (cl) => Math.hypot(cl.x - c.x, cl.y - c.y) < 16 * labelScale
                    );
                    const labelY = hasOverlappingCluster ? -14 * labelScale : fontSize * 1.15;
                    return (
                      <g key={c.key} transform={`translate(${c.x}, ${c.y})`}>
                        <circle
                          r={(c.hasAssets ? 2.8 : c.isCap ? 2.4 : 1.7) * labelScale}
                          fill={c.hasAssets ? '#F96302' : c.isCap ? '#7DD3FC' : '#CBD5E1'}
                          stroke="#030F23"
                          strokeWidth={0.8 * labelScale}
                        />
                        <text
                          y={labelY}
                          textAnchor="middle"
                          fontSize={fontSize}
                          fontWeight={c.isCap || c.hasAssets ? '800' : '600'}
                          fill={c.hasAssets ? '#FED7AA' : c.isCap ? '#E0F2FE' : 'rgba(226,232,240,0.88)'}
                          stroke="#020B18"
                          strokeWidth={2.8 * labelScale}
                          paintOrder="stroke"
                          strokeLinejoin="round"
                        >
                          {c.name}
                        </text>
                      </g>
                    );
                  })}
                </g>

                {/* Pending Checklist Clusters */}
                {showPendingClusters &&
                  pendingClusters.map((cluster) => (
                    <g
                      key={`cl-${cluster.uf}-${cluster.city}`}
                      transform={`translate(${cluster.x}, ${cluster.y}) scale(${labelScale})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setStateUf(cluster.uf);
                        setStatusFilter('SEM_CHECKLIST');
                        setSelectedItem(cluster.items[0] ?? null);
                        if (camera.zoom < 3) focusState(cluster.uf);
                      }}
                    >
                      <circle r="13.5" fill="none" stroke="#94A3B8" strokeWidth="1" strokeDasharray="3 2.5" opacity="0.72" />
                      <circle r="11" fill="#0F172A" fillOpacity="0.93" stroke="#CBD5E1" strokeWidth="1.4" />
                      <text y="3.5" textAnchor="middle" fontSize="9.2" fontWeight="800" fill="#F8FAFC">
                        {cluster.count}
                      </text>
                      <title>{`${cluster.city}/${cluster.uf}: ${cluster.count} equipamento(s) aguardando primeiro checklist`}</title>
                    </g>
                  ))}

                {/* Glowing Animated Beacon Markers */}
                {activeMarkers.map(({ item, x, y }) => {
                  const meta = statusMeta(item.mapStatus);
                  const isSelected = selectedItem?.equipmentId === item.equipmentId;
                  const isHovered = hoveredItem?.equipmentId === item.equipmentId;
                  const dur =
                    item.mapStatus === 'PARALISADO' ? '3.0s' : item.mapStatus === 'COM_RESTRICAO' ? '4.0s' : '5.4s';
                  const maxR = item.mapStatus === 'PARALISADO' ? 22 : item.mapStatus === 'COM_RESTRICAO' ? 19 : 17;
                  const ringOpacity = item.mapStatus === 'PARALISADO' ? '0.52;0' : item.mapStatus === 'COM_RESTRICAO' ? '0.45;0' : '0.32;0';
                  const haloOpacity = item.mapStatus === 'PARALISADO' ? '0.24;0' : item.mapStatus === 'COM_RESTRICAO' ? '0.18;0' : '0.13;0';
                  const glowFilter =
                    item.mapStatus === 'PARALISADO'
                      ? 'url(#glow-red)'
                      : item.mapStatus === 'COM_RESTRICAO'
                        ? 'url(#glow-amber)'
                        : 'url(#glow-green)';
                  const showCallout = isSelected || isHovered || camera.zoom >= 2.15;

                  const shortModel = (item.bladeModel || item.model || '').replace(/^(Raspador|Guia)\s+/i, '').trim();
                  const rawLabel =
                    duplicateTags.has(item.tagCode) && shortModel
                      ? `${item.tagCode}·${shortModel}`
                      : item.tagCode;
                  const pillText = rawLabel.length > 14 ? `${rawLabel.slice(0, 13)}…` : rawLabel;
                  const pillW = Math.max(54, Math.round(pillText.length * 4.9 + 14));

                  return (
                    <g
                      key={item.equipmentId}
                      transform={`translate(${x}, ${y}) scale(${labelScale})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectItem(item);
                      }}
                      onMouseEnter={() => setHoveredItem(item)}
                      onMouseLeave={() => setHoveredItem(null)}
                    >
                      <circle r="7" fill="none" stroke={meta.dotColor} strokeWidth="1.5" opacity="0.52">
                        <animate
                          attributeName="r"
                          values={`6;${maxR}`}
                          dur={dur}
                          calcMode="spline"
                          keyTimes="0;1"
                          keySplines="0.2 0.8 0.2 1"
                          repeatCount="indefinite"
                        />
                        <animate
                          attributeName="opacity"
                          values={ringOpacity}
                          dur={dur}
                          calcMode="spline"
                          keyTimes="0;1"
                          keySplines="0.2 0.8 0.2 1"
                          repeatCount="indefinite"
                        />
                      </circle>
                      <circle r="7" fill={meta.ringColor} opacity="0.22">
                        <animate
                          attributeName="r"
                          values={`6;${maxR - 4}`}
                          dur={dur}
                          calcMode="spline"
                          keyTimes="0;1"
                          keySplines="0.2 0.8 0.2 1"
                          repeatCount="indefinite"
                        />
                        <animate
                          attributeName="opacity"
                          values={haloOpacity}
                          dur={dur}
                          calcMode="spline"
                          keyTimes="0;1"
                          keySplines="0.2 0.8 0.2 1"
                          repeatCount="indefinite"
                        />
                      </circle>
                      {item.mapStatus === 'PARALISADO' && (
                        <circle r="6" fill="none" stroke="#FF4757" strokeWidth="1.2" opacity="0.34">
                          <animate
                            attributeName="r"
                            values="6;25"
                            begin="1.5s"
                            dur={dur}
                            calcMode="spline"
                            keyTimes="0;1"
                            keySplines="0.2 0.8 0.2 1"
                            repeatCount="indefinite"
                          />
                          <animate
                            attributeName="opacity"
                            values="0.34;0"
                            begin="1.5s"
                            dur={dur}
                            calcMode="spline"
                            keyTimes="0;1"
                            keySplines="0.2 0.8 0.2 1"
                            repeatCount="indefinite"
                          />
                        </circle>
                      )}

                      {isSelected && (
                        <circle r="14.5" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeDasharray="4 2.5">
                          <animateTransform
                            attributeName="transform"
                            type="rotate"
                            from="0"
                            to="360"
                            dur="12s"
                            repeatCount="indefinite"
                          />
                        </circle>
                      )}

                      <circle
                        r={isSelected ? 9.5 : isHovered ? 8.8 : 7.4}
                        fill={meta.dotColor}
                        stroke="#FFFFFF"
                        strokeWidth={isSelected ? 2.4 : 1.9}
                        filter={glowFilter}
                      >
                        {item.mapStatus === 'PARALISADO' && (
                          <animate
                            attributeName="opacity"
                            values="1;0.82;1"
                            dur="3.0s"
                            calcMode="spline"
                            keyTimes="0;0.5;1"
                            keySplines="0.4 0 0.2 1;0.4 0 0.2 1"
                            repeatCount="indefinite"
                          />
                        )}
                      </circle>
                      <circle cx="-2.1" cy="-2.1" r="2.1" fill="#FFFFFF" opacity="0.78" className="pointer-events-none" />

                      {showCallout && (
                        <g transform="translate(0, -18)" className="pointer-events-none">
                          <rect
                            x={-pillW / 2}
                            y={-11}
                            width={pillW}
                            height={15}
                            rx={7.5}
                            fill="#04142C"
                            fillOpacity="0.93"
                            stroke={meta.dotColor}
                            strokeWidth="1.15"
                          />
                          <text y="-0.6" textAnchor="middle" fontSize="7.3" fontWeight="800" fill="#FFFFFF">
                            {pillText}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* Floating Hover Card (Equipment -> Municipality -> State) */}
              {hoveredItem ? (
                <div className="absolute bottom-3 left-3 z-30 bg-[#04142C]/95 backdrop-blur-md border border-sky-400/35 text-white rounded-xl px-3.5 py-2.5 shadow-2xl max-w-[300px] text-[11px] pointer-events-none">
                  <div className="flex items-center gap-2">
                    <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black ${statusMeta(hoveredItem.mapStatus).pillClass}`}>
                      {statusMeta(hoveredItem.mapStatus).badge}
                    </span>
                    <span className="font-extrabold tracking-tight truncate">
                      {hoveredItem.tagCode} — {hoveredItem.model}
                    </span>
                  </div>
                  <div className="text-sky-200/85 mt-1 text-[10.5px]">
                    {hoveredItem.clientName} · {hoveredItem.unitName} ({hoveredItem.city}/{hoveredItem.state})
                  </div>
                  <div className="text-white/95 mt-1 line-clamp-2 leading-snug">{hoveredItem.statusReason}</div>
                  {hoveredItem.executorName && (
                    <div className="text-[10px] text-sky-300 mt-1 flex items-center gap-1">
                      <Users className="w-3 h-3" />
                      <span>Por: {hoveredItem.executorName}</span>
                    </div>
                  )}
                </div>
              ) : hoveredMuni ? (
                <div className="absolute bottom-3 left-3 z-30 bg-[#04142C]/95 backdrop-blur border border-sky-400/40 text-white rounded-xl px-3 py-2 shadow-xl text-[11px] pointer-events-none">
                  <div className="font-black text-white">
                    {hoveredMuni.name} <span className="text-sky-300">— {hoveredMuni.uf}</span>
                  </div>
                  {hoveredMuni.regiao && (
                    <div className="text-[10px] text-sky-200/80">Região: {hoveredMuni.regiao}</div>
                  )}
                  <div className="text-[10px] mt-0.5 text-orange-300 font-semibold">
                    {hoveredMuni.count > 0
                      ? `${hoveredMuni.count} equipamento(s) instalado(s)`
                      : 'Sem equipamentos cadastrados neste município'}
                  </div>
                </div>
              ) : hoveredState ? (
                <div className="absolute bottom-3 left-3 z-30 bg-[#04142C]/90 backdrop-blur border border-white/20 text-white rounded-lg px-3 py-1.5 shadow-xl text-[11px] pointer-events-none">
                  <span className="font-black">{hoveredState.name}</span>{' '}
                  <span className="text-sky-300">({hoveredState.uf})</span>
                  <span className="ml-2 text-slate-300 text-[10px]">
                    · Clique para abrir municípios
                  </span>
                </div>
              ) : null}
            </div>

            {/* Bottom Glass Status Strip */}
            <div className="px-3.5 py-2.5 bg-[#04142C]/95 border-t border-sky-400/20 flex flex-wrap items-center justify-between gap-3 z-20">
              <div className="flex items-center gap-2.5 min-w-[180px] flex-1 max-w-[260px]">
                <div className="text-[10px] font-bold uppercase tracking-wider text-sky-200/80 whitespace-nowrap">
                  Saúde da Frota
                </div>
                <div className="flex-1 h-2 rounded-full bg-slate-800 border border-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-700"
                    style={{
                      width: `${availabilityPct}%`,
                      background:
                        availabilityPct >= 75
                          ? 'linear-gradient(90deg,#10B981,#34D399)'
                          : availabilityPct >= 45
                            ? 'linear-gradient(90deg,#F59E0B,#FACC15)'
                            : 'linear-gradient(90deg,#EF4444,#F97316)',
                    }}
                  />
                </div>
                <div className="text-[11px] font-black text-white tabular-nums">{availabilityPct}%</div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {selectedMuni && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMuni(null);
                      setMuniSearch('');
                      focusState(selectedMuni.uf);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-[#F96302] text-white cursor-pointer"
                  >
                    {selectedMuni.name} ({selectedMuni.uf}) <X className="w-3 h-3" />
                  </button>
                )}
                {stateStats.slice(0, 6).map((st) => (
                  <button
                    key={st.uf}
                    type="button"
                    onClick={() => {
                      setSelectedMuni(null);
                      const next = stateUf === st.uf ? '' : st.uf;
                      setStateUf(next);
                      if (next) focusState(next);
                      else resetCamera();
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-extrabold border cursor-pointer transition ${
                      stateUf === st.uf
                        ? 'bg-sky-500/30 border-sky-300 text-white'
                        : 'bg-white/5 border-white/15 text-sky-100 hover:bg-white/15'
                    }`}
                  >
                    <span>{st.uf}</span>
                    {st.paralisado > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-red-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                        {st.paralisado}
                      </span>
                    )}
                    {st.comRestricao > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-amber-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                        {st.comRestricao}
                      </span>
                    )}
                    {st.ok > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-emerald-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        {st.ok}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* ================= RIGHT EXECUTIVE PANEL: DETAILS OR PRIORITY QUEUE ================= */}
          <div className="flex flex-col min-w-0 min-h-0 h-full max-h-[520px] lg:max-h-none">
            {selectedItem ? (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden flex flex-col h-full min-h-0">
                <div className={`px-4 py-3 border-b ${statusMeta(selectedItem.mapStatus).bgClass}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setSelectedItem(null)}
                          className="inline-flex items-center gap-1 text-[10.5px] font-bold text-slate-600 hover:text-slate-950 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          Fila
                        </button>
                        <span className="text-slate-300">•</span>
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-black ${statusMeta(selectedItem.mapStatus).pillClass}`}>
                          {selectedItem.mapStatus === 'PARALISADO' ? (
                            <AlertOctagon className="w-3 h-3 animate-pulse" />
                          ) : selectedItem.mapStatus === 'COM_RESTRICAO' ? (
                            <AlertTriangle className="w-3 h-3" />
                          ) : selectedItem.mapStatus === 'OPERANDO_OK' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          {statusMeta(selectedItem.mapStatus).label.toUpperCase()}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 mt-2">
                        <ClientBrandIcon name={selectedItem.clientName} />
                        <div className="min-w-0">
                          <h3 className="text-sm font-black text-slate-900 leading-tight truncate">
                            TAG {selectedItem.tagCode} — {selectedItem.model}
                          </h3>
                          <div className="text-[11px] text-slate-600 truncate">
                            {selectedItem.clientName} · {selectedItem.unitName} ({selectedItem.city}/{selectedItem.state})
                          </div>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedItem(null)}
                      className="p-1.5 rounded-lg hover:bg-black/5 text-slate-500 cursor-pointer shrink-0"
                      aria-label="Fechar detalhes"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="p-3.5 space-y-3 text-xs flex-1 min-h-0 cco-scroll overflow-y-auto">
                  {osToast && (
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold flex items-center justify-between gap-2">
                      <span>{osToast}</span>
                      <Link href="/app/ordens" className="underline whitespace-nowrap">Ver OS</Link>
                    </div>
                  )}

                  {selectedItem.activeWorkOrder && (
                    <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0">
                        <div className="font-black text-[#0B325B] truncate">
                          {selectedItem.activeWorkOrder.orderNumber} · {selectedItem.activeWorkOrder.status}
                        </div>
                        <div className="text-[10px] text-slate-600 truncate">
                          Prioridade {selectedItem.activeWorkOrder.priority}
                          {selectedItem.activeWorkOrder.clientWorkOrderRef ? ` · OM ${selectedItem.activeWorkOrder.clientWorkOrderRef}` : ''}
                        </div>
                      </div>
                      <Link
                        href={`/campo?workOrderId=${selectedItem.activeWorkOrder.id}`}
                        className="px-2 py-1 rounded-lg bg-[#0B325B] hover:bg-[#082445] text-white text-[10px] font-bold whitespace-nowrap"
                      >
                        Executar
                      </Link>
                    </div>
                  )}

                  <div className={`rounded-xl border border-l-4 p-3 ${statusMeta(selectedItem.mapStatus).bgClass} ${statusMeta(selectedItem.mapStatus).accentBorder}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className={`text-[9.5px] font-black uppercase tracking-wider ${statusMeta(selectedItem.mapStatus).textClass}`}>
                        Motivo / Situação Reportada
                      </div>
                      {selectedItem.mapStatus === 'PARALISADO' && selectedItem.checklistDate && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-600 text-white text-[9.5px] font-black animate-pulse"
                          data-tick={tickSec}
                        >
                          <Clock className="w-2.5 h-2.5" />
                          Parado há {formatDowntime(selectedItem.checklistDate)}
                        </span>
                      )}
                    </div>
                    <div className="text-[12.5px] font-bold text-slate-900 mt-1 leading-snug">
                      {selectedItem.statusReason || 'Sem motivo registrado.'}
                    </div>
                  </div>

                  <ConditionGauge
                    remainingPercent={selectedItem.remainingConditionPercent}
                    wearPercent={selectedItem.wearPercent ?? null}
                  />

                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-[#0B325B]">
                        <Users className="w-3.5 h-3.5" />
                        <span>Rastreabilidade do Checklist</span>
                      </div>
                      {selectedItem.checklistDate && (
                        <span className="text-[10px] font-semibold text-slate-500">
                          {formatRelativeTime(selectedItem.checklistDate)}
                        </span>
                      )}
                    </div>

                    {selectedItem.checklistId ? (
                      <div className="space-y-1.5 text-[11.5px]">
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Executante(s)</span>
                          <strong className="text-slate-900 text-right">
                            {selectedItem.executorsTeam?.length
                              ? selectedItem.executorsTeam.join(', ')
                              : `${selectedItem.executorName ?? '-'}${selectedItem.executorRole ? ` (${selectedItem.executorRole})` : ''}`}
                          </strong>
                        </div>
                        {selectedItem.consultantName && (
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Consultor</span>
                            <strong className="text-slate-900">{selectedItem.consultantName}</strong>
                          </div>
                        )}
                        {(selectedItem.clientWorkOrderRef || selectedItem.workOrderType) && (
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">OM / Tipo</span>
                            <strong className="text-slate-900 text-right">
                              {selectedItem.clientWorkOrderRef || '—'}
                              {selectedItem.workOrderType ? ` (${selectedItem.workOrderType})` : ''}
                            </strong>
                          </div>
                        )}
                        {selectedItem.areaResponsibleName && (
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Resp. Área</span>
                            <strong className="text-slate-900">{selectedItem.areaResponsibleName}</strong>
                          </div>
                        )}
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Data / Hora</span>
                          <strong className="text-slate-900">
                            {selectedItem.checklistDate
                              ? new Date(selectedItem.checklistDate).toLocaleString('pt-BR')
                              : '—'}
                          </strong>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Atividade</span>
                          <strong className="text-slate-900">{formatActivityType(selectedItem.checklistActivityType)}</strong>
                        </div>
                        {(selectedItem.wearMaterialDescription || selectedItem.partQuantity) && (
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Material / Qtd</span>
                            <strong className="text-slate-900 text-right">
                              {selectedItem.wearMaterialDescription || '—'}
                              {selectedItem.partQuantity ? ` (${selectedItem.partQuantity}x)` : ''}
                            </strong>
                          </div>
                        )}
                        {selectedItem.beltConditionObserved && (
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Condição Correia</span>
                            <strong className="text-slate-900">{selectedItem.beltConditionObserved}</strong>
                          </div>
                        )}
                        {selectedItem.nextSwapDays && (
                          <div className="flex justify-between gap-2 items-center pt-1">
                            <span className="text-slate-500">Próxima troca</span>
                            <span className="px-2 py-0.5 rounded-full bg-orange-100 text-[#F96302] font-black text-[10.5px]">
                              Em {selectedItem.nextSwapDays} dias
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-slate-500 text-[11px]">
                        Aguardando primeiro checklist operacional enviado pelo app de campo.
                      </div>
                    )}

                    {selectedItem.photoCounts && selectedItem.photoCounts.total > 0 && (
                      <div className="pt-2 border-t border-slate-200/80 flex flex-wrap gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-bold">
                          <Camera className="w-3 h-3" />
                          {selectedItem.photoCounts.before} Antes
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                          <Camera className="w-3 h-3" />
                          {selectedItem.photoCounts.after} Depois
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                          <ShieldCheck className="w-3 h-3" />
                          {selectedItem.photoCounts.safetyDoc} SMS
                        </span>
                      </div>
                    )}
                  </div>

                  {selectedItem.recommendations && (
                    <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                      <div className="flex items-center gap-1 text-[10px] font-extrabold uppercase text-slate-500">
                        <FileText className="w-3 h-3" />
                        Recomendações Técnicas
                      </div>
                      <div className="text-slate-800 mt-1 text-[11.5px] leading-snug">
                        {selectedItem.recommendations}
                      </div>
                    </div>
                  )}

                  {selectedItem.gpsLatitude !== null && selectedItem.gpsLongitude !== null && (
                    <a
                      href={`https://www.google.com/maps?q=${selectedItem.gpsLatitude},${selectedItem.gpsLongitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0D6EFD] hover:underline"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      GPS {selectedItem.gpsLatitude.toFixed(5)}, {selectedItem.gpsLongitude.toFixed(5)} — Abrir no Google Maps
                    </a>
                  )}
                </div>

                <div className="p-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openOsModalForItem(selectedItem)}
                    className={`flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl text-white font-bold text-[11.5px] cursor-pointer shadow-sm transition ${
                      selectedItem.mapStatus === 'PARALISADO'
                        ? 'bg-red-600 hover:bg-red-700 shadow-red-500/25'
                        : 'bg-[#F96302] hover:bg-orange-600 shadow-orange-500/25'
                    }`}
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    Abrir OS
                  </button>
                  <Link
                    href={`/app/cadastros?tagId=${selectedItem.tagId}&equipmentId=${selectedItem.equipmentId}`}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl bg-[#0B325B] hover:bg-[#082445] text-white font-bold text-[11.5px] shadow-sm transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Ver Ativo
                  </Link>
                  {selectedItem.reportId && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadProtectedFile(
                          `/api/reports/${selectedItem.reportId}/pdf`,
                          `${selectedItem.reportCode ?? 'relatorio'}.pdf`
                        ).catch((e) => setErr(e instanceof Error ? e.message : 'Erro ao baixar PDF.'))
                      }
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 font-bold text-[11.5px] cursor-pointer transition"
                      title="Baixar PDF Técnico"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      PDF
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden flex flex-col h-full min-h-0">
                <div className="px-3.5 py-2.5 border-b border-slate-200 bg-gradient-to-r from-slate-50 to-white space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-black text-[#0B325B]">
                      <Wrench className="w-3.5 h-3.5 text-[#F96302]" />
                      <span>Fila de Monitoramento ({visibleItems.length})</span>
                    </div>
                    <span className="text-[10px] font-semibold text-slate-400">
                      {liveStatusText}
                    </span>
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Filtrar TAG, cliente, município ou inspetor..."
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 bg-white focus:border-[#0B325B] focus:outline-none text-[11px]"
                    />
                  </div>
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    {(
                      [
                        ['', 'Todos'],
                        ['PARALISADO', 'Paralis.'],
                        ['COM_RESTRICAO', 'Restrição'],
                        ['OPERANDO_OK', 'OK'],
                        ['SEM_CHECKLIST', 'Pendentes'],
                      ] as const
                    ).map(([val, lbl]) => (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => setStatusFilter(val)}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold whitespace-nowrap cursor-pointer transition border ${
                          statusFilter === val
                            ? val === 'PARALISADO'
                              ? 'bg-red-600 text-white border-red-600'
                              : val === 'COM_RESTRICAO'
                                ? 'bg-amber-400 text-slate-950 border-amber-400'
                                : val === 'OPERANDO_OK'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-[#0B325B] text-white border-[#0B325B]'
                            : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200/70'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="divide-y divide-slate-100 overflow-y-auto cco-scroll flex-1 min-h-0">
                  {visibleItems.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500 space-y-2">
                      <MapPin className="w-6 h-6 text-slate-300 mx-auto" />
                      <div className="font-semibold text-slate-700">
                        {selectedMuni
                          ? `Nenhum equipamento cadastrado em ${selectedMuni.name} (${selectedMuni.uf}).`
                          : 'Nenhum equipamento encontrado para os filtros aplicados.'}
                      </div>
                      {selectedMuni && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMuni(null);
                            setMuniSearch('');
                          }}
                          className="text-[#0D6EFD] font-bold hover:underline cursor-pointer"
                        >
                          Limpar filtro do município
                        </button>
                      )}
                    </div>
                  ) : (
                    visibleItems.slice(0, 60).map((it) => {
                      const meta = statusMeta(it.mapStatus);
                      const remPct = it.remainingConditionPercent;
                      return (
                        <button
                          key={it.equipmentId}
                          type="button"
                          onClick={() => handleSelectItem(it)}
                          onMouseEnter={() => setHoveredItem(it)}
                          onMouseLeave={() => setHoveredItem(null)}
                          className={`w-full text-left px-3.5 py-2.5 border-l-4 ${meta.accentBorder} hover:bg-sky-50/75 transition cursor-pointer group`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    it.mapStatus === 'PARALISADO'
                                      ? 'bg-red-500 animate-pulse'
                                      : it.mapStatus === 'COM_RESTRICAO'
                                        ? 'bg-amber-400 animate-pulse'
                                        : it.mapStatus === 'OPERANDO_OK'
                                          ? 'bg-emerald-500'
                                          : 'bg-slate-400'
                                  }`}
                                />
                                <span className="text-[12px] font-extrabold text-slate-900 truncate group-hover:text-[#0B325B]">
                                  {it.tagCode} — {it.model}
                                </span>
                              </div>

                              <div className="text-[10.5px] text-slate-500 mt-0.5 truncate">
                                {it.clientName} · {it.city}/{it.state}
                                {it.checklistDate ? ` · ${formatRelativeTime(it.checklistDate)}` : ''}
                              </div>

                              <div className="text-[10.5px] text-slate-700 mt-0.5 line-clamp-1 font-medium">
                                {it.statusReason}
                              </div>

                              <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                                {it.mapStatus === 'PARALISADO' && it.checklistDate && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[9px] font-black">
                                    <Clock className="w-2.5 h-2.5" />
                                    Parado {formatDowntime(it.checklistDate)}
                                  </span>
                                )}
                                {it.activeWorkOrder && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-100 text-[#0B325B] text-[9px] font-black">
                                    {it.activeWorkOrder.orderNumber}
                                  </span>
                                )}
                                {it.executorName && (
                                  <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-slate-500 truncate max-w-[140px]">
                                    <Users className="w-2.5 h-2.5 shrink-0" />
                                    {it.executorName}
                                  </span>
                                )}
                                {remPct !== null && (it.mapStatus !== 'SEM_CHECKLIST' || it.checklistId) && (
                                  <div className="flex items-center gap-1.5 ml-auto shrink-0">
                                    <div className="w-12 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${
                                          remPct >= 60 ? 'bg-emerald-500' : remPct >= 40 ? 'bg-amber-400' : 'bg-red-500'
                                        }`}
                                        style={{ width: `${Math.max(4, Math.min(100, remPct))}%` }}
                                      />
                                    </div>
                                    <span className="text-[9.5px] font-extrabold text-slate-600 tabular-nums">
                                      {remPct}%
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>

                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black shrink-0 ${meta.pillClass}`}>
                              {meta.badge}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Quick Work Order Dispatch Modal (directly from Operations Map!) */}
      {osModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={submitMapWorkOrder}
            className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-200 text-slate-900"
          >
            <div className={`px-5 py-3.5 text-white flex items-center justify-between ${
              osModal.item.mapStatus === 'PARALISADO' ? 'bg-gradient-to-r from-red-700 to-rose-600' : 'bg-gradient-to-r from-[#041F3E] to-[#0B325B]'
            }`}>
              <div className="min-w-0">
                <h3 className="font-black text-sm flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-orange-300" />
                  Abrir OS — TAG {osModal.item.tagCode}
                </h3>
                <p className="text-[11px] text-white/80 truncate">
                  {osModal.item.clientName} · {osModal.item.unitName} ({osModal.item.city}/{osModal.item.state}) · {osModal.item.model}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOsModal(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
                aria-label="Fechar modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tipo de Atividade</label>
                  <select
                    value={osModal.activityType}
                    onChange={(e) => setOsModal({ ...osModal, activityType: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
                  >
                    <option value="INSPECAO">Inspeção Operacional</option>
                    <option value="SUBSTITUICAO_LAMINA">Substituição de Lâmina</option>
                    <option value="TROCA_COMPONENTE">Troca de Componente</option>
                    <option value="INSTALACAO_RASPADOR">Instalação de Raspador</option>
                    <option value="REGISTRO_OCORRENCIA">Ocorrência / Corretiva</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Prioridade</label>
                  <select
                    value={osModal.priority}
                    onChange={(e) => setOsModal({ ...osModal, priority: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
                  >
                    <option value="BAIXA">Baixa</option>
                    <option value="MEDIA">Média</option>
                    <option value="ALTA">Alta</option>
                    <option value="CRITICA">Crítica</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Responsável / Executante</label>
                  <select
                    value={osModal.assignedToUserId}
                    onChange={(e) => setOsModal({ ...osModal, assignedToUserId: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
                  >
                    <option value="">Atribuir depois</option>
                    {executors.map((ex) => (
                      <option key={ex.id} value={ex.id}>{ex.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">OM Cliente (opcional)</label>
                  <input
                    value={osModal.clientWorkOrderRef}
                    onChange={(e) => setOsModal({ ...osModal, clientWorkOrderRef: e.target.value })}
                    placeholder="Ex: OM-444010"
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Data / Hora Programada</label>
                  <input
                    type="datetime-local"
                    value={osModal.scheduledDate}
                    onChange={(e) => setOsModal({ ...osModal, scheduledDate: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tempo Estimado (min)</label>
                  <input
                    type="number"
                    min={5}
                    value={osModal.estimatedMinutes}
                    onChange={(e) => setOsModal({ ...osModal, estimatedMinutes: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Descrição do Serviço *</label>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  value={osModal.description}
                  onChange={(e) => setOsModal({ ...osModal, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setOsModal(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold cursor-pointer hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={osModal.saving}
                  className="px-4 py-2 rounded-xl bg-[#F96302] hover:bg-orange-600 text-white font-bold cursor-pointer shadow-sm disabled:opacity-60"
                >
                  {osModal.saving ? 'Abrindo OS...' : 'Confirmar Abertura de OS'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Layers,
  Minus,
  Plus,
  Search,
} from 'lucide-react';
import { Scraper3DIcon } from './ConveyorVisuals';

export interface TagTechnicalSpecs {
  tipoEquipamento?: string;
  larguraPolegadas?: string;
  comprimentoMetros?: string;
  carcaca?: string;
  capacidade?: string;
  photoDataUrl?: string;
  situacaoAtual?: {
    capProj?: string;
    largComp?: string;
  };
  fase21Mtpa?: {
    capProj?: string;
    potencia?: string;
    largComp?: string;
    observacao?: string;
  };
  fase40Mtpa?: {
    capProj?: string;
    potencia?: string;
    largComp?: string;
    observacao?: string;
  };
}

export interface TreeClient {
  id: string;
  legalName: string;
  tradeName: string;
  cnpj: string;
  segment: string | null;
}

export interface TreeUnit {
  id: string;
  clientId: string;
  name: string;
  code: string;
  city: string;
  state: string;
}

export interface TreeArea {
  id: string;
  unitId: string;
  name: string;
  code: string;
}

export interface TreeSubarea {
  id: string;
  areaId: string;
  parentSubareaId: string | null;
  name: string;
  code: string;
  level: number;
}

export interface TreeTag {
  id: string;
  clientId: string;
  unitId: string;
  areaId: string;
  subareaId: string | null;
  code: string;
  name: string;
  conveyorName: string;
  conveyorLengthMeters?: number | null;
  beltWidthMm?: number | null;
  beltSpeedMs?: number | null;
  transportedMaterial?: string | null;
  dailyOperatingHours?: number | null;
  beltCondition?: string;
  beltPreexistingDamage?: string | null;
  technicalSpecsJson?: TagTechnicalSpecs;
}

export interface TreeEquipment {
  id: string;
  clientId: string;
  unitId: string;
  areaId: string;
  tagId: string;
  manufacturer: string;
  model: string;
  serialNumber: string | null;
  equipmentType: string;
  scraperPosition: string | null;
  bladeModel: string | null;
  bladeMaterial: string | null;
  bladeQuantity: number;
  supplyMode: string;
  operationalCondition: string;
  currentRemainingPercent: number | null;
  inspectionIntervalDays?: number;
  notes?: string | null;
}

export interface TreeComponent {
  id: string;
  equipmentId: string;
  componentType: string;
  model: string;
  material: string | null;
  quantity: number;
  cycleNumber: number;
  status: string;
  remainingConditionPercent: number;
}

export interface AssetTreeData {
  clients: TreeClient[];
  units: TreeUnit[];
  areas: TreeArea[];
  subareas: TreeSubarea[];
  tags: TreeTag[];
  equipments: TreeEquipment[];
  components: TreeComponent[];
  openAlertCountsByEquipment: Record<string, number>;
}

export interface TreeSelection {
  type: 'client' | 'unit' | 'area' | 'subarea' | 'tag' | 'equipment';
  clientId: string;
  unitId?: string;
  areaId?: string;
  subareaId?: string;
  tagId?: string;
  equipmentId?: string;
}

interface AssetTreeProps {
  data: AssetTreeData;
  selection: TreeSelection | null;
  onSelect: (sel: TreeSelection) => void;
  onQuickAdd: (
    target: 'client' | 'unit' | 'area' | 'subarea' | 'tag' | 'equipment',
    context: Partial<TreeSelection>
  ) => void;
}

/* ---------- Custom Industrial Tree Icons Matching Reference 1:1 ---------- */

function SquareToggle({
  open,
  onClick,
  subtle = false,
}: {
  open: boolean;
  onClick: (e: React.MouseEvent) => void;
  subtle?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-4 h-4 rounded-[3px] border inline-flex items-center justify-center shrink-0 transition cursor-pointer ${
        subtle
          ? 'border-[#8BB8E8] bg-[#E3F0FD] text-[#2B6CB0]'
          : 'border-slate-400 bg-white text-slate-700 hover:border-[#0E355E]'
      }`}
    >
      {open ? <Minus className="w-2.5 h-2.5 stroke-[2.6]" /> : <Plus className="w-2.5 h-2.5 stroke-[2.6]" />}
    </button>
  );
}

function ClientsRootIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" className="shrink-0">
      <circle cx="12" cy="12" r="9.5" stroke="#1E293B" strokeWidth="1.8" />
      <circle cx="12" cy="9" r="2.5" stroke="#1E293B" strokeWidth="1.6" />
      <path d="M7.5 17C8.4 14.8 10.1 13.8 12 13.8C13.9 13.8 15.6 14.8 16.5 17" stroke="#1E293B" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function ClientBrandIcon({ name }: { name: string }) {
  const upper = name.toUpperCase();
  if (upper === 'CSN' || upper.startsWith('CSN ')) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="shrink-0">
        <ellipse cx="12" cy="12" rx="10" ry="7.5" fill="#0B3E78" />
        <path d="M4.5 10.5C7 7.5 17 7.5 19.5 10.5" stroke="#38BDF8" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M4.5 13.5C7 16.5 17 16.5 19.5 13.5" stroke="#E2E8F0" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (upper.includes('VALE')) {
    return (
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" className="shrink-0">
        <path d="M3 6C6.5 6 9.5 13 11.5 19C13.8 13 16.5 6 21 6C18.5 6 16.5 8 15 11.5C13.8 8.5 12.2 6.5 9.5 6.5C7 6.5 5 6 3 6Z" fill="#007E7A" />
        <path d="M13 8C15.5 8 18 10.5 21 6C17.8 6.5 15.2 7.2 13 8Z" fill="#ECB11F" />
      </svg>
    );
  }
  if (upper.includes('ANGLO')) {
    return (
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" className="shrink-0">
        <path
          d="M12 3C9.5 6.5 6 9.5 6 14C6 17.3 8.7 20 12 20C15.3 20 18 17.3 18 14C18 11 16 8.5 14 6.5C14 9 12.5 10.5 11.5 11.5C11.5 8.5 12.5 5.5 12 3Z"
          fill="#E59A1A"
        />
      </svg>
    );
  }
  if (upper.includes('GERDAU')) {
    return (
      <span className="w-[19px] h-[19px] rounded-[3px] bg-[#0C2D57] text-white text-[8px] font-black inline-flex items-center justify-center shrink-0 tracking-tighter">
        GD
      </span>
    );
  }
  return <Building2 className="w-[17px] h-[17px] text-[#1E3A5F] shrink-0" />;
}

function UnitBuildingIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
      <path d="M4 21V7L11 4V21H4Z" stroke="#1E3A5F" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M11 10H19V21H11" stroke="#1E3A5F" strokeWidth="1.8" strokeLinejoin="round" />
      <rect x="6.5" y="9" width="2" height="2" fill="#1E3A5F" />
      <rect x="6.5" y="13" width="2" height="2" fill="#1E3A5F" />
      <rect x="13.5" y="13" width="2" height="2" fill="#1E3A5F" />
      <rect x="13.5" y="17" width="2" height="2" fill="#1E3A5F" />
    </svg>
  );
}

function AreaOrePileIcon({ name = '' }: { name?: string }) {
  const lower = name.toLowerCase();
  if (lower.includes('pátio') || lower.includes('patio') || lower.includes('silo')) {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
        <path d="M8 21L10 6H14L16 21" stroke="#1E293B" strokeWidth="1.8" strokeLinejoin="round" />
        <rect x="9" y="3" width="6" height="3.5" rx="0.8" stroke="#1E293B" strokeWidth="1.6" />
        <line x1="9" y1="11" x2="15" y2="15" stroke="#1E293B" strokeWidth="1.5" />
        <line x1="15" y1="11" x2="9" y2="15" stroke="#1E293B" strokeWidth="1.5" />
        <line x1="4" y1="21" x2="20" y2="21" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width="17" height="15" viewBox="0 0 24 20" fill="none" className="shrink-0">
      <path d="M2 17L8.5 7L14 17H2Z" fill="#334155" />
      <path d="M10 17L16 8.5L22 17H10Z" fill="#1E293B" />
      <path d="M1 17.5H23" stroke="#1E293B" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function TagConveyorIcon({ active = false }: { active?: boolean }) {
  const color = active ? '#0B3B75' : '#1E293B';
  return (
    <svg width="17" height="15" viewBox="0 0 24 20" fill="none" className="shrink-0">
      <line x1="4" y1="13" x2="17" y2="5" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <line x1="6.5" y1="16.5" x2="19.5" y2="8.5" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <circle cx="5.3" cy="14.7" r="2.2" stroke={color} strokeWidth="1.8" fill="white" />
      <circle cx="18.2" cy="6.8" r="2.2" stroke={color} strokeWidth="1.8" fill="white" />
    </svg>
  );
}

function formatShortAreaName(name: string): string {
  if (name.toUpperCase().includes('BRITAGEM PRIMÁRIA')) return 'Britagem';
  return name.replace(/^ÁREA\s+(\d+)\s*-\s*/i, 'Área $1 – ');
}

export function AssetTree({
  data,
  selection,
  onSelect,
  onQuickAdd,
}: AssetTreeProps) {
  const [search, setSearch] = useState('');
  const [rootOpen, setRootOpen] = useState(true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [showAllTags, setShowAllTags] = useState<Record<string, boolean>>({});
  const [showAllAreas, setShowAllAreas] = useState<Record<string, boolean>>({});
  const [showExtraClients, setShowExtraClients] = useState(false);
  const [initialized, setInitialized] = useState(false);

  // Auto-expand CSN > Casa de Pedra > Britagem on initial load (keeping TAG [+] collapsed on Tela 1 like reference)
  useEffect(() => {
    if (initialized || data.clients.length === 0) return;
    const next: Record<string, boolean> = {};
    if (selection) {
      next[`c:${selection.clientId}`] = true;
      if (selection.unitId) next[`u:${selection.unitId}`] = true;
      if (selection.areaId) next[`a:${selection.areaId}`] = true;
      if (selection.type === 'equipment' && selection.tagId) next[`t:${selection.tagId}`] = true;
    } else {
      const csn = data.clients.find((c) => c.tradeName.toUpperCase() === 'CSN') ?? data.clients[0];
      if (csn) {
        next[`c:${csn.id}`] = true;
        const unit =
          data.units.find((u) => u.clientId === csn.id && u.name.toLowerCase().includes('casa de pedra')) ??
          data.units.find((u) => u.clientId === csn.id);
        if (unit) {
          next[`u:${unit.id}`] = true;
          const area =
            data.areas.find((a) => a.unitId === unit.id && a.code === 'AREA-24') ??
            data.areas.find((a) => a.unitId === unit.id);
          if (area) {
            next[`a:${area.id}`] = true;
          }
        }
      }
    }
    setExpanded(next);
    setInitialized(true);
  }, [data, selection, initialized]);

  // Also ensure active selection's ancestors expand when selection changes from breadcrumb/table
  useEffect(() => {
    if (!selection) return;
    setExpanded((prev) => ({
      ...prev,
      [`c:${selection.clientId}`]: true,
      ...(selection.unitId ? { [`u:${selection.unitId}`]: true } : {}),
      ...(selection.areaId ? { [`a:${selection.areaId}`]: true } : {}),
      ...(selection.type === 'equipment' && selection.tagId ? { [`t:${selection.tagId}`]: true } : {}),
    }));
  }, [selection]);

  const normalizedQuery = search.trim().toLowerCase();

  const toggleNode = (key: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const grouped = useMemo(() => {
    const unitPriority = ['casa de pedra', 'pires', 'arcos', 'volta redonda'];
    const unitsByClient = new Map<string, TreeUnit[]>();
    for (const u of data.units) {
      const list = unitsByClient.get(u.clientId) ?? [];
      list.push(u);
      unitsByClient.set(u.clientId, list);
    }
    for (const [cid, list] of unitsByClient.entries()) {
      list.sort((a, b) => {
        const ia = unitPriority.findIndex((p) => a.name.toLowerCase().includes(p));
        const ib = unitPriority.findIndex((p) => b.name.toLowerCase().includes(p));
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.name.localeCompare(b.name);
      });
      unitsByClient.set(cid, list);
    }

    const areaPriority = [
      'britagem primária',
      'pátio de minério',
      'carregamento',
      'área 25',
      'área 26',
      'área 28',
      'área 30',
      'área 41',
    ];
    const areasByUnit = new Map<string, TreeArea[]>();
    for (const a of data.areas) {
      const list = areasByUnit.get(a.unitId) ?? [];
      list.push(a);
      areasByUnit.set(a.unitId, list);
    }
    for (const [uid, list] of areasByUnit.entries()) {
      list.sort((a, b) => {
        const ia = areaPriority.findIndex((p) => a.name.toLowerCase().includes(p));
        const ib = areaPriority.findIndex((p) => b.name.toLowerCase().includes(p));
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.name.localeCompare(b.name);
      });
      areasByUnit.set(uid, list);
    }

    const tagsByArea = new Map<string, TreeTag[]>();
    for (const t of data.tags) {
      const list = tagsByArea.get(t.areaId) ?? [];
      list.push(t);
      tagsByArea.set(t.areaId, list);
    }
    for (const [aid, list] of tagsByArea.entries()) {
      list.sort((a, b) => {
        if (a.code === '24-4111') return -1;
        if (b.code === '24-4111') return 1;
        return a.code.localeCompare(b.code, 'pt-BR', { numeric: true });
      });
      tagsByArea.set(aid, list);
    }

    const eqsByTag = new Map<string, TreeEquipment[]>();
    for (const e of data.equipments) {
      const list = eqsByTag.get(e.tagId) ?? [];
      list.push(e);
      eqsByTag.set(e.tagId, list);
    }

    return { unitsByClient, areasByUnit, tagsByArea, eqsByTag };
  }, [data]);

  const searchMatches = useMemo(() => {
    if (!normalizedQuery) return null;
    const matchClients = new Set<string>();
    const matchUnits = new Set<string>();
    const matchAreas = new Set<string>();
    const matchTags = new Set<string>();

    const unitMap = new Map(data.units.map((u) => [u.id, u]));

    for (const c of data.clients) {
      if (
        c.tradeName.toLowerCase().includes(normalizedQuery) ||
        c.legalName.toLowerCase().includes(normalizedQuery)
      ) {
        matchClients.add(c.id);
      }
    }
    for (const u of data.units) {
      if (
        u.name.toLowerCase().includes(normalizedQuery) ||
        u.code.toLowerCase().includes(normalizedQuery)
      ) {
        matchUnits.add(u.id);
        matchClients.add(u.clientId);
      }
    }
    for (const a of data.areas) {
      if (
        a.name.toLowerCase().includes(normalizedQuery) ||
        a.code.toLowerCase().includes(normalizedQuery)
      ) {
        matchAreas.add(a.id);
        const u = unitMap.get(a.unitId);
        if (u) {
          matchUnits.add(u.id);
          matchClients.add(u.clientId);
        }
      }
    }
    for (const t of data.tags) {
      if (
        t.code.toLowerCase().includes(normalizedQuery) ||
        t.conveyorName.toLowerCase().includes(normalizedQuery) ||
        t.name.toLowerCase().includes(normalizedQuery)
      ) {
        matchTags.add(t.id);
        matchAreas.add(t.areaId);
        matchUnits.add(t.unitId);
        matchClients.add(t.clientId);
      }
    }
    return { matchClients, matchUnits, matchAreas, matchTags };
  }, [data, normalizedQuery]);

  const isExpanded = (key: string) => Boolean(normalizedQuery || expanded[key]);

  // Sort clients so CSN, VALE, AngloGold, GERDAU appear in exact reference order
  const visibleClients = useMemo(() => {
    const order = ['CSN', 'VALE', 'ANGLOGOLD', 'GERDAU'];
    const base = searchMatches
      ? data.clients.filter((c) => searchMatches.matchClients.has(c.id))
      : data.clients.filter((c) => {
          if (showExtraClients) return true;
          const up = c.tradeName.toUpperCase();
          return (
            up === 'CSN' ||
            up.includes('VALE') ||
            up.includes('ANGLO') ||
            up.includes('GERDAU')
          );
        });
    return [...base].sort((a, b) => {
      const ia = order.findIndex((o) =>
        o === 'CSN' ? a.tradeName.toUpperCase() === 'CSN' : a.tradeName.toUpperCase().includes(o)
      );
      const ib = order.findIndex((o) =>
        o === 'CSN' ? b.tradeName.toUpperCase() === 'CSN' : b.tradeName.toUpperCase().includes(o)
      );
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.tradeName.localeCompare(b.tradeName);
    });
  }, [data.clients, searchMatches, showExtraClients]);

  const hiddenClientsCount = useMemo(() => {
    if (normalizedQuery || showExtraClients) return 0;
    return data.clients.filter((c) => {
      const up = c.tradeName.toUpperCase();
      return !(up === 'CSN' || up.includes('VALE') || up.includes('ANGLO') || up.includes('GERDAU'));
    }).length;
  }, [data.clients, normalizedQuery, showExtraClients]);

  return (
    <div className="bg-white rounded-xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col">
      {/* Dark Navy Header Bar — Exact Match to Mockup */}
      <div className="bg-[#0B325B] text-white px-4 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <Layers className="w-5 h-5 text-white/95 shrink-0" />
          <span className="font-bold text-[15px] tracking-tight">Árvore de Ativos</span>
        </div>
        <button
          type="button"
          onClick={() => onQuickAdd('client', {})}
          title="Novo Cadastro"
          className="w-6 h-6 rounded-md bg-white/10 hover:bg-white/20 text-white inline-flex items-center justify-center transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Search Box with Right Magnifying Glass */}
      <div className="p-2.5 border-b border-slate-100">
        <div className="relative">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente, unidade, área, TAG..."
            className="w-full pl-3 pr-8 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#1D7AFC] outline-none"
          />
          <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {/* Hierarchical Tree Body */}
      <div className="px-2.5 py-2.5 overflow-y-auto max-h-[740px] select-none text-[13px]">
        {/* Root Node: Clientes */}
        <div className="flex items-center justify-between py-1 px-1 rounded hover:bg-slate-50">
          <div
            onClick={() => setRootOpen((v) => !v)}
            className="flex items-center gap-2 font-bold text-slate-900 cursor-pointer"
          >
            <SquareToggle
              open={rootOpen}
              onClick={(e) => {
                e.stopPropagation();
                setRootOpen((v) => !v);
              }}
            />
            <ClientsRootIcon />
            <span>Clientes</span>
          </div>
        </div>

        {rootOpen && (
          <div className="ml-[7px] pl-3 border-l border-slate-300 space-y-0.5 mt-1">
            {visibleClients.map((client) => {
              const cKey = `c:${client.id}`;
              const cOpen = isExpanded(cKey);
              const cSelected = selection?.type === 'client' && selection.clientId === client.id;
              const clientUnits = (grouped.unitsByClient.get(client.id) ?? []).filter(
                (u) =>
                  !searchMatches ||
                  searchMatches.matchUnits.has(u.id) ||
                  client.tradeName.toLowerCase().includes(normalizedQuery)
              );

              return (
                <div key={client.id} className="relative">
                  {/* Horizontal connector tick */}
                  <span className="absolute -left-3 top-3.5 w-3 border-t border-slate-300" />
                  <div
                    className={`group flex items-center justify-between py-1 px-1 rounded-md transition ${
                      cSelected ? 'bg-[#CBE4FB] text-[#0B2E59]' : 'hover:bg-slate-50 text-slate-900'
                    }`}
                  >
                    <div
                      onClick={() => {
                        setExpanded((prev) => ({ ...prev, [cKey]: !prev[cKey] }));
                        onSelect({ type: 'client', clientId: client.id });
                      }}
                      className="flex items-center gap-1.5 font-extrabold cursor-pointer min-w-0 flex-1"
                    >
                      <SquareToggle open={cOpen} onClick={(e) => toggleNode(cKey, e)} />
                      <ClientBrandIcon name={client.tradeName} />
                      <span className="truncate">{client.tradeName}</span>
                    </div>
                  </div>

                  {/* Level 2: Units */}
                  {cOpen && clientUnits.length > 0 && (
                    <div className="ml-[7px] pl-3 border-l border-slate-300 space-y-0.5 mt-0.5">
                      {clientUnits.map((unit) => {
                        const uKey = `u:${unit.id}`;
                        const uOpen = isExpanded(uKey);
                        const uSelected = selection?.type === 'unit' && selection.unitId === unit.id;
                        const allUnitAreas = (grouped.areasByUnit.get(unit.id) ?? []).filter(
                          (a) =>
                            !searchMatches ||
                            searchMatches.matchAreas.has(a.id) ||
                            unit.name.toLowerCase().includes(normalizedQuery)
                        );
                        const areasLimit = 3;
                        const isAreasExpanded = Boolean(normalizedQuery || showAllAreas[unit.id]);
                        const unitAreas = isAreasExpanded
                          ? allUnitAreas
                          : allUnitAreas.slice(0, areasLimit);
                        const hiddenAreasCount = allUnitAreas.length - unitAreas.length;

                        return (
                          <div key={unit.id} className="relative">
                            <span className="absolute -left-3 top-3.5 w-3 border-t border-slate-300" />
                            <div
                              className={`group flex items-center justify-between py-1 px-1 rounded-md transition ${
                                uSelected
                                  ? 'bg-[#CBE4FB] text-[#0B2E59]'
                                  : 'hover:bg-slate-50 text-slate-900'
                              }`}
                            >
                              <div
                                onClick={() => {
                                  setExpanded((prev) => ({ ...prev, [uKey]: !prev[uKey] }));
                                  onSelect({
                                    type: 'unit',
                                    clientId: client.id,
                                    unitId: unit.id,
                                  });
                                }}
                                className="flex items-center gap-1.5 font-bold cursor-pointer min-w-0 flex-1"
                              >
                                <SquareToggle open={uOpen} onClick={(e) => toggleNode(uKey, e)} />
                                <UnitBuildingIcon />
                                <span className="truncate">{unit.name}</span>
                              </div>
                            </div>

                            {/* Level 3: Areas */}
                            {uOpen && unitAreas.length > 0 && (
                              <div className="ml-[7px] pl-3 border-l border-slate-300 space-y-0.5 mt-0.5">
                                {unitAreas.map((area) => {
                                  const aKey = `a:${area.id}`;
                                  const aOpen = isExpanded(aKey);
                                  const aSelected =
                                    selection?.type === 'area' && selection.areaId === area.id;
                                  const allAreaTags = (grouped.tagsByArea.get(area.id) ?? []).filter(
                                    (t) =>
                                      !searchMatches ||
                                      searchMatches.matchTags.has(t.id) ||
                                      area.name.toLowerCase().includes(normalizedQuery)
                                  );
                                  const tagsLimit = 3;
                                  const isTagsExpanded = Boolean(normalizedQuery || showAllTags[area.id]);
                                  const areaTags = isTagsExpanded
                                    ? allAreaTags
                                    : allAreaTags.slice(0, tagsLimit);
                                  const hiddenTagsCount = allAreaTags.length - areaTags.length;

                                  return (
                                    <div key={area.id} className="relative">
                                      <span className="absolute -left-3 top-3.5 w-3 border-t border-slate-300" />
                                      <div
                                        className={`group flex items-center justify-between py-1 px-1 rounded-md transition ${
                                          aSelected
                                            ? 'bg-[#CBE4FB] text-[#0B2E59]'
                                            : 'hover:bg-slate-50 text-slate-900'
                                        }`}
                                      >
                                        <div
                                          onClick={() => {
                                            setExpanded((prev) => ({
                                              ...prev,
                                              [aKey]: !prev[aKey],
                                            }));
                                            onSelect({
                                              type: 'area',
                                              clientId: client.id,
                                              unitId: unit.id,
                                              areaId: area.id,
                                            });
                                          }}
                                          className="flex items-center gap-1.5 font-bold cursor-pointer min-w-0 flex-1"
                                        >
                                          <SquareToggle
                                            open={aOpen}
                                            onClick={(e) => toggleNode(aKey, e)}
                                          />
                                          <AreaOrePileIcon name={area.name} />
                                          <span className="truncate" title={area.name}>
                                            {formatShortAreaName(area.name)}
                                          </span>
                                        </div>
                                      </div>

                                      {/* Level 4: TAGs */}
                                      {aOpen && areaTags.length > 0 && (
                                        <div className="ml-[7px] pl-3 border-l border-slate-300 space-y-0.5 mt-0.5">
                                          {areaTags.map((tag) => {
                                            const tKey = `t:${tag.id}`;
                                            const tOpen = Boolean(expanded[tKey]);
                                            const tSelected =
                                              selection?.type === 'tag' &&
                                              selection.tagId === tag.id;
                                            const tagEqs = grouped.eqsByTag.get(tag.id) ?? [];

                                            return (
                                              <div key={tag.id} className="relative">
                                                <span className="absolute -left-3 top-3.5 w-3 border-t border-slate-300" />
                                                <div
                                                  onClick={() => {
                                                    setExpanded((prev) => ({
                                                      ...prev,
                                                      [tKey]: !prev[tKey],
                                                    }));
                                                    onSelect({
                                                      type: 'tag',
                                                      clientId: client.id,
                                                      unitId: unit.id,
                                                      areaId: area.id,
                                                      tagId: tag.id,
                                                    });
                                                  }}
                                                  className={`flex items-center gap-1.5 py-1 px-1.5 rounded-md text-[12px] transition cursor-pointer ${
                                                    tSelected
                                                      ? 'bg-[#CBE4FB] text-[#0B2E59] font-extrabold shadow-2xs'
                                                      : 'hover:bg-slate-50 text-slate-800 font-semibold'
                                                  }`}
                                                >
                                                  <SquareToggle
                                                    open={tOpen}
                                                    subtle={tSelected}
                                                    onClick={(e) => toggleNode(tKey, e)}
                                                  />
                                                  <TagConveyorIcon active={tSelected} />
                                                  <span className="truncate" title={`${tag.code} – ${tag.conveyorName}`}>
                                                    {tag.code} – {tag.conveyorName}
                                                  </span>
                                                </div>

                                                {/* Level 5: Expandable IMA Scrapers/Components inside Tree (Image 2) */}
                                                {tOpen && tagEqs.length > 0 && (
                                                  <div className="ml-[7px] pl-2.5 border-l border-slate-200 space-y-0.5 mt-0.5">
                                                    {tagEqs.map((eq) => {
                                                      const eqSelected =
                                                        selection?.type === 'equipment' &&
                                                        selection.equipmentId === eq.id;
                                                      return (
                                                        <div
                                                          key={eq.id}
                                                          onClick={() =>
                                                            onSelect({
                                                              type: 'equipment',
                                                              clientId: client.id,
                                                              unitId: unit.id,
                                                              areaId: area.id,
                                                              tagId: tag.id,
                                                              equipmentId: eq.id,
                                                            })
                                                          }
                                                          title={`${eq.equipmentType} – ${eq.model} (${eq.bladeQuantity})`}
                                                          className={`py-1 px-1.5 rounded-md text-[11.5px] flex items-center gap-1.5 transition cursor-pointer ${
                                                            eqSelected
                                                              ? 'bg-[#CBE4FB] text-[#0B2E59] font-extrabold shadow-2xs'
                                                              : 'text-slate-800 font-semibold hover:bg-slate-50'
                                                          }`}
                                                        >
                                                          <Scraper3DIcon type={eq.equipmentType} size="xs" />
                                                          <span className="truncate">
                                                            {eq.equipmentType.replace(/\s*\(em V\)/i, '')} – {eq.model} ({eq.bladeQuantity})
                                                          </span>
                                                        </div>
                                                      );
                                                    })}
                                                  </div>
                                                )}
                                              </div>
                                            );
                                          })}
                                          {hiddenTagsCount > 0 && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setShowAllTags((prev) => ({ ...prev, [area.id]: true }))
                                              }
                                              className="ml-1 text-[11px] font-semibold text-[#0D6EFD] hover:underline py-0.5 cursor-pointer"
                                            >
                                              + {hiddenTagsCount} TAGs desta área
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                                {hiddenAreasCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setShowAllAreas((prev) => ({ ...prev, [unit.id]: true }))
                                    }
                                    className="ml-1 text-[11px] font-semibold text-[#0D6EFD] hover:underline py-0.5 cursor-pointer"
                                  >
                                    + {hiddenAreasCount} áreas (Planta 40 MTPA)
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            {hiddenClientsCount > 0 && (
              <button
                type="button"
                onClick={() => setShowExtraClients(true)}
                className="ml-1 text-[11px] font-semibold text-[#0D6EFD] hover:underline py-0.5 cursor-pointer"
              >
                + {hiddenClientsCount} outros clientes
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

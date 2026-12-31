'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  Factory,
  FileDown,
  FileText,
  Home,
  Info,
  Layers,
  MoreHorizontal,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  TrendingDown,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import {
  BRAZILIAN_STATES,
  OPERATIONAL_CONDITIONS,
  SCRAPER_POSITIONS,
  SUPPLY_MODES,
} from '@proflux/shared';
import { AppShell } from '@/components/AppShell';
import {
  AssetTree,
  type AssetTreeData,
  type TagTechnicalSpecs,
  type TreeClient,
  type TreeEquipment,
  type TreeSelection,
  type TreeTag,
} from '@/components/AssetTree';
import {
  ConveyorSchematic,
  getScraperPositionLabel,
  Scraper3DIcon,
  WearCurveChart,
} from '@/components/ConveyorVisuals';
import { apiFetch, downloadProtectedFile } from '@/lib/api';

interface ComponentCycleRow {
  id: string;
  equipmentId: string;
  equipmentLabel: string;
  componentType: string;
  model: string;
  material: string | null;
  quantity: number;
  cycleNumber: number;
  status: string;
  installedAt: string;
  removedAt: string | null;
  calendarDays: number | null;
  recordedOperatingHours: number | null;
  expectedLifeHours: number | null;
  initialThicknessMm: number | null;
  currentThicknessMm: number | null;
  remainingConditionPercent: number;
  failureMode: string | null;
}

interface ActivityRow {
  id: string;
  equipmentId: string;
  equipmentLabel: string;
  activityType: string;
  startedAt: string;
  finishedAt: string | null;
  remainingConditionPercent: number | null;
  operatingHoursAtEvent: number | null;
  measurementsJson?: Record<string, unknown>;
  technicalNotes: string | null;
  recommendations: string | null;
}

interface TagDetailsResponse {
  tag: TreeTag & {
    lastInspectionAt?: string | null;
  };
  equipments: Array<
    TreeEquipment & {
      expectedBladeLifeHours?: number | null;
      lastInspectionAt?: string | null;
      installedAt?: string | null;
    }
  >;
  components: ComponentCycleRow[];
  reports?: Array<{
    id: string;
    reportCode: string;
    equipmentId: string;
    equipmentLabel: string;
    year: number;
    month: number;
    approvalStatus: string;
    createdAt: string;
  }>;
  alerts?: Array<{
    id: string;
    equipmentId: string | null;
    equipmentLabel: string;
    alertType: string;
    severity: string;
    title: string;
    message: string;
    status: string;
    createdAt: string;
  }>;
  histories: {
    replacements: ActivityRow[];
    inspections: ActivityRow[];
    installations: ActivityRow[];
    occurrences: ActivityRow[];
  };
}

const EMPTY_TREE: AssetTreeData = {
  clients: [],
  units: [],
  areas: [],
  subareas: [],
  tags: [],
  equipments: [],
  components: [],
  openAlertCountsByEquipment: {},
};

type TagTabId =
  | 'visao_geral'
  | 'parametros'
  | 'componentes'
  | 'documentacao'
  | 'historico'
  | 'inspecoes'
  | 'falhas';

function specVal(v?: string | null) {
  return v && v.trim() && v.trim() !== '-' ? v.trim() : '—';
}

function cleanAreaLabel(name?: string | null): string {
  if (!name) return '—';
  if (name.toUpperCase().includes('BRITAGEM PRIMÁRIA')) return 'Britagem';
  return name;
}

function ConveyorHeaderBadgeIcon() {
  return (
    <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-[#2080FF] to-[#0B5ED7] text-white shadow-xs flex items-center justify-center shrink-0">
      <svg width="24" height="20" viewBox="0 0 28 22" fill="none">
        <line x1="4" y1="14" x2="21" y2="5" stroke="white" strokeWidth="2.3" strokeLinecap="round" />
        <line x1="7" y1="18.5" x2="24" y2="9.5" stroke="white" strokeWidth="2.3" strokeLinecap="round" />
        <circle cx="5.6" cy="16.2" r="2.6" stroke="white" strokeWidth="2" />
        <circle cx="22.4" cy="7.3" r="2.6" stroke="white" strokeWidth="2" />
      </svg>
    </div>
  );
}

function StatusOperationalPill({ condition }: { condition?: string | null }) {
  const c = condition ?? 'NORMAL';
  if (c === 'CRITICO') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-100 border border-red-300 text-red-800 text-xs font-bold">
        <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
        Crítico
      </span>
    );
  }
  if (c === 'ATENCAO') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-xs font-bold">
        <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
        Atenção
      </span>
    );
  }
  if (c === 'PARADO' || c === 'DESATIVADO') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-200 border border-slate-300 text-slate-700 text-xs font-bold">
        {c === 'DESATIVADO' ? 'Desativado' : 'Parado'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#DCFCE7] border border-[#86EFAC] text-[#166534] text-xs font-bold">
      <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A]" />
      Operacional
    </span>
  );
}

export default function CadastrosPage() {
  const [treeData, setTreeData] = useState<AssetTreeData>(EMPTY_TREE);
  const [selection, setSelection] = useState<TreeSelection | null>(null);
  const [tagDetails, setTagDetails] = useState<TagDetailsResponse | null>(null);
  const [loadingTagDetails, setLoadingTagDetails] = useState(false);
  const [activeTab, setActiveTab] = useState<TagTabId>('visao_geral');
  const [menuOpen, setMenuOpen] = useState(false);

  // Filters inside Client/Unit/Area table view
  const [panelAreaFilter, setPanelAreaFilter] = useState('');
  const [panelSearch, setPanelSearch] = useState('');

  // Cascading Creation Drawer / Modal
  const [createDrawerOpen, setCreateDrawerOpen] = useState(false);
  const [selectedClient, setSelectedClient] = useState('');
  const [selectedUnit, setSelectedUnit] = useState('');
  const [selectedArea, setSelectedArea] = useState('');
  const [selectedSubarea, setSelectedSubarea] = useState('');
  const [selectedTag, setSelectedTag] = useState('');

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Modal: Adicionar Nova Troca
  const [swapModalOpen, setSwapModalOpen] = useState(false);
  const [swapForm, setSwapForm] = useState({
    equipmentId: '',
    activityType: 'SUBSTITUICAO_LAMINA' as 'SUBSTITUICAO_LAMINA' | 'TROCA_COMPONENTE',
    swapDate: new Date().toISOString().slice(0, 10),
    newModel: '',
    newMaterial: 'Poliuretano',
    newQuantity: '6',
    remainingConditionPercent: '0',
    operatingHoursAchieved: '',
    failureMode: 'Programada',
    technicalNotes: '',
  });

  // Modal: Registrar Inspeção Rápida
  const [inspModalOpen, setInspModalOpen] = useState(false);
  const [inspForm, setInspForm] = useState({
    equipmentId: '',
    thicknessMm: '',
    operatingHours: '',
    remainingPercent: '',
    technicalNotes: '',
    recommendations: '',
  });

  // Inline / Modal: Adicionar Componente IMA na TAG
  const [addImaModalOpen, setAddImaModalOpen] = useState(false);
  const [imaCompForm, setImaCompForm] = useState({
    equipmentType: 'Raspador Primário',
    model: '',
    quantity: '6',
    bladeMaterial: 'Poliuretano',
    supplyMode: 'VENDA',
    notes: '',
  });

  // Edit TAG Modal
  const [editTag, setEditTag] = useState<TreeTag | null>(null);
  const [editTagForm, setEditTagForm] = useState({
    code: '',
    name: '',
    conveyorName: '',
    larguraPolegadas: '',
    beltWidthMm: '',
    conveyorLengthMeters: '',
    beltSpeedMs: '',
    dailyOperatingHours: '',
    transportedMaterial: '',
    carcaca: '',
    capacidade: '',
    beltCondition: 'NORMAL',
    atualCapProj: '',
    atualLargComp: '',
    f21CapProj: '',
    f21Potencia: '',
    f21LargComp: '',
    f21Obs: '',
    f40CapProj: '',
    f40Potencia: '',
    f40LargComp: '',
    f40Obs: '',
  });

  // Edit Equipment Modal
  const [editEq, setEditEq] = useState<TreeEquipment | null>(null);
  const [editEqForm, setEditEqForm] = useState({
    manufacturer: '',
    equipmentType: '',
    model: '',
    serialNumber: '',
    scraperPosition: 'PRIMARIO',
    bladeModel: '',
    bladeMaterial: '',
    bladeQuantity: '1',
    supplyMode: 'VENDA',
    operationalCondition: 'NORMAL',
    inspectionIntervalDays: '14',
    notes: '',
  });

  // Edit Client Modal
  const [editClient, setEditClient] = useState<TreeClient | null>(null);
  const [editClientForm, setEditClientForm] = useState({ legalName: '', tradeName: '', segment: '' });

  // Close any open modal/drawer with Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (createDrawerOpen) setCreateDrawerOpen(false);
      else if (swapModalOpen) setSwapModalOpen(false);
      else if (inspModalOpen) setInspModalOpen(false);
      else if (addImaModalOpen) setAddImaModalOpen(false);
      else if (editTag) setEditTag(null);
      else if (editEq) setEditEq(null);
      else if (editClient) setEditClient(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createDrawerOpen, swapModalOpen, inspModalOpen, addImaModalOpen, editTag, editEq, editClient]);

  // Creation Forms
  const [clientForm, setClientForm] = useState({ legalName: '', tradeName: '', cnpj: '', segment: '' });
  const [unitForm, setUnitForm] = useState({ name: '', code: '', city: '', state: 'MG' });
  const [areaForm, setAreaForm] = useState({ name: '', code: '' });
  const [tagForm, setTagForm] = useState({
    code: '',
    conveyorName: 'Transportador de Correia',
    larguraPolegadas: '54"',
    conveyorLengthMeters: '200',
    beltSpeedMs: '3.5',
    transportedMaterial: 'Minério de Ferro',
    carcaca: 'Lona',
    capacidade: '4.000 t/h',
  });

  const notify = (message: string, isError = false) => {
    if (isError) {
      setErr(message);
      setMsg(null);
    } else {
      setMsg(message);
      setErr(null);
    }
  };

  const refreshTree = useCallback(async () => {
    const res = await apiFetch<AssetTreeData>('/api/hierarchy/tree');
    setTreeData(res);
    return res;
  }, []);

  const loadTagDetails = useCallback(async (tagId: string) => {
    setLoadingTagDetails(true);
    try {
      const det = await apiFetch<TagDetailsResponse>(`/api/tags/${tagId}/details`);
      setTagDetails(det);
      if (det.equipments.length > 0) {
        const first = det.equipments[0];
        setSwapForm((prev) => ({
          ...prev,
          equipmentId: prev.equipmentId && det.equipments.some((e) => e.id === prev.equipmentId)
            ? prev.equipmentId
            : first.id,
          newModel: first.bladeModel || first.model || '',
          newMaterial: first.bladeMaterial || 'Poliuretano',
          newQuantity: String(first.bladeQuantity || 1),
        }));
        setInspForm((prev) => ({
          ...prev,
          equipmentId: first.id,
          remainingPercent: String(first.currentRemainingPercent ?? 76),
          thicknessMm: String(first.currentRemainingPercent ?? 76),
        }));
      }
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao carregar dados da TAG.', true);
    } finally {
      setLoadingTagDetails(false);
    }
  }, []);

  // Auto-select from URL query (?tagId=...&equipmentId=...&clientId=...) or default to CSN > Casa de Pedra > Britagem > 24-4111
  useEffect(() => {
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const qClientId = params?.get('clientId');
    const qTagId = params?.get('tagId');
    const qEquipmentId = params?.get('equipmentId');

    refreshTree()
      .then((res) => {
        if (qEquipmentId) {
          const eq = res.equipments.find((e) => e.id === qEquipmentId);
          if (eq) {
            setSelection({
              type: 'equipment',
              clientId: eq.clientId,
              unitId: eq.unitId,
              areaId: eq.areaId,
              tagId: eq.tagId,
              equipmentId: eq.id,
            });
            setSelectedClient(eq.clientId);
            setSelectedUnit(eq.unitId);
            setSelectedArea(eq.areaId);
            setSelectedTag(eq.tagId);
            return;
          }
        }
        if (qTagId) {
          const t = res.tags.find((x) => x.id === qTagId);
          if (t) {
            setSelection({
              type: 'tag',
              clientId: t.clientId,
              unitId: t.unitId,
              areaId: t.areaId,
              tagId: t.id,
            });
            setSelectedClient(t.clientId);
            setSelectedUnit(t.unitId);
            setSelectedArea(t.areaId);
            setSelectedTag(t.id);
            return;
          }
        }
        if (qClientId) {
          const c = res.clients.find((x) => x.id === qClientId);
          if (c) {
            setSelection({ type: 'client', clientId: c.id });
            setSelectedClient(c.id);
            return;
          }
        }

        const tag24 =
          res.tags.find((t) => t.code === '24-4111') ??
          res.tags[0];
        if (tag24) {
          setSelection({
            type: 'tag',
            clientId: tag24.clientId,
            unitId: tag24.unitId,
            areaId: tag24.areaId,
            tagId: tag24.id,
          });
          setSelectedClient(tag24.clientId);
          setSelectedUnit(tag24.unitId);
          setSelectedArea(tag24.areaId);
          setSelectedTag(tag24.id);
        } else if (res.clients[0]) {
          setSelection({ type: 'client', clientId: res.clients[0].id });
          setSelectedClient(res.clients[0].id);
        }
      })
      .catch((e) => notify(e instanceof Error ? e.message : 'Erro ao carregar árvore de ativos.', true));
  }, [refreshTree]);

  useEffect(() => {
    if ((selection?.type === 'tag' || selection?.type === 'equipment') && selection.tagId) {
      loadTagDetails(selection.tagId);
    } else {
      setTagDetails(null);
    }
  }, [selection?.tagId, selection?.type, loadTagDetails]);

  const handleTreeSelect = (sel: TreeSelection) => {
    setSelection(sel);
    setActiveTab('visao_geral');
    setMenuOpen(false);
    setPanelAreaFilter('');
    setPanelSearch('');
    setSelectedClient(sel.clientId);
    setSelectedUnit(sel.unitId ?? '');
    setSelectedArea(sel.areaId ?? '');
    setSelectedSubarea(sel.subareaId ?? '');
    setSelectedTag(sel.tagId ?? '');
  };

  const selectEquipmentInWorkspace = (eq: TreeEquipment) => {
    setSelection({
      type: 'equipment',
      clientId: eq.clientId,
      unitId: eq.unitId,
      areaId: eq.areaId,
      tagId: eq.tagId,
      equipmentId: eq.id,
    });
    setActiveTab('visao_geral');
  };

  const handleQuickAdd = (
    target: 'client' | 'unit' | 'area' | 'subarea' | 'tag' | 'equipment',
    ctx: Partial<TreeSelection>
  ) => {
    if (ctx.clientId !== undefined) setSelectedClient(ctx.clientId);
    if (ctx.unitId !== undefined) setSelectedUnit(ctx.unitId);
    if (ctx.areaId !== undefined) setSelectedArea(ctx.areaId);
    if (ctx.subareaId !== undefined) setSelectedSubarea(ctx.subareaId);
    if (ctx.tagId !== undefined) setSelectedTag(ctx.tagId);
    if (target === 'equipment' && tagDetails) {
      setAddImaModalOpen(true);
      return;
    }
    setCreateDrawerOpen(true);
  };

  // Lookup Maps
  const clientMap = useMemo(() => new Map(treeData.clients.map((c) => [c.id, c])), [treeData.clients]);
  const unitMap = useMemo(() => new Map(treeData.units.map((u) => [u.id, u])), [treeData.units]);
  const areaMap = useMemo(() => new Map(treeData.areas.map((a) => [a.id, a])), [treeData.areas]);

  const activeClient = selection ? clientMap.get(selection.clientId) ?? null : null;
  const activeUnit = selection?.unitId ? unitMap.get(selection.unitId) ?? null : null;
  const activeArea = selection?.areaId ? areaMap.get(selection.areaId) ?? null : null;

  // Selected Equipment inside Tela 2 ("Visão do Equipamento")
  const selectedEquipment = useMemo(() => {
    if (!tagDetails) return null;
    if (selection?.type === 'equipment' && selection.equipmentId) {
      return tagDetails.equipments.find((e) => e.id === selection.equipmentId) ?? tagDetails.equipments[0] ?? null;
    }
    return null;
  }, [tagDetails, selection]);

  // Derived Equipment Lifespan, Inspection, Replacement & Wear Projection Analytics (for Tela 2!)
  const equipmentAnalytics = useMemo(() => {
    if (!selectedEquipment || !tagDetails) return null;

    const eqComps = tagDetails.components.filter((c) => c.equipmentId === selectedEquipment.id);
    const activeCycle = eqComps.find((c) => c.status === 'ATIVO') ?? eqComps[0] ?? null;
    const closedCycles = eqComps
      .filter((c) => c.status !== 'ATIVO')
      .sort((a, b) => {
        const da = a.removedAt ? new Date(a.removedAt).getTime() : 0;
        const dbTime = b.removedAt ? new Date(b.removedAt).getTime() : 0;
        return dbTime - da || b.cycleNumber - a.cycleNumber;
      });

    const eqInspections = tagDetails.histories.inspections.filter(
      (i) => i.equipmentId === selectedEquipment.id
    );
    const lastInsp = eqInspections[0] ?? null;
    const lastSwapCycle = closedCycles[0] ?? null;

    const initialMm = activeCycle?.initialThicknessMm ?? 100;
    const limitMm = 40;
    const hasMeasurement =
      typeof lastInsp?.measurementsJson?.espessura_mm === 'number' ||
      (lastInsp != null && lastInsp.remainingConditionPercent != null) ||
      (selectedEquipment.lastInspectionAt != null && selectedEquipment.currentRemainingPercent != null);
    const currentMm = hasMeasurement
      ? ((lastInsp?.measurementsJson?.espessura_mm as number | undefined) ??
        lastInsp?.remainingConditionPercent ??
        selectedEquipment.currentRemainingPercent ??
        activeCycle?.currentThicknessMm ??
        null)
      : null;

    const wearPercent =
      currentMm !== null
        ? Math.max(0, Math.min(100, Math.round(((initialMm - currentMm) / Math.max(1, initialMm)) * 100)))
        : null;

    const currentHours =
      lastInsp?.operatingHoursAtEvent ??
      activeCycle?.recordedOperatingHours ??
      null;

    const wearMm = currentMm !== null ? initialMm - currentMm : 0;
    const hasProjection =
      currentMm !== null && currentHours !== null && currentHours > 0 && wearMm > 0;
    const wearRateMmPerHour = hasProjection ? wearMm / currentHours : null;
    const usableRemainingMm = currentMm !== null ? Math.max(0, currentMm - limitMm) : null;
    const remainingHours =
      hasProjection && wearRateMmPerHour !== null && usableRemainingMm !== null
        ? Math.round(usableRemainingMm / wearRateMmPerHour)
        : null;
    const projectedTotalHours =
      currentHours !== null && remainingHours !== null ? currentHours + remainingHours : null;
    const remainingLifePercent =
      projectedTotalHours !== null && projectedTotalHours > 0 && remainingHours !== null
        ? Math.round((remainingHours / projectedTotalHours) * 100)
        : selectedEquipment.lastInspectionAt != null
          ? (selectedEquipment.currentRemainingPercent ?? null)
          : null;

    const dailyHours = tagDetails.tag.dailyOperatingHours || 20;
    const daysToSwap =
      remainingHours !== null ? Math.max(0, Math.round(remainingHours / dailyHours)) : null;

    const refDate = lastInsp
      ? new Date(lastInsp.startedAt)
      : selectedEquipment.lastInspectionAt
        ? new Date(selectedEquipment.lastInspectionAt)
        : null;

    const nextInspectionDate = refDate
      ? new Date(refDate.getTime() + (selectedEquipment.inspectionIntervalDays ?? 14) * 86400_000)
      : null;
    const projectedSwapDate =
      refDate && daysToSwap !== null
        ? new Date(refDate.getTime() + daysToSwap * 86400_000)
        : null;

    // Combine closed cycles + replacement activities for "Histórico de Substituições (últimas 10)"
    const swapRows = closedCycles.slice(0, 10).map((c, idx) => ({
      index: idx + 1,
      id: c.id,
      date: c.removedAt ?? c.installedAt,
      hours: c.recordedOperatingHours ?? (c.calendarDays ? Math.round(c.calendarDays * dailyHours) : null),
      finalWear: '100%',
      reason: c.failureMode || 'Programada',
    }));

    return {
      activeCycle,
      closedCycles,
      lastInsp,
      lastSwapCycle,
      initialMm,
      limitMm,
      currentMm,
      wearPercent,
      currentHours,
      wearRateMmPerHour,
      remainingHours,
      remainingLifePercent,
      projectedTotalHours,
      dailyHours,
      nextInspectionDate,
      projectedSwapDate,
      swapRows,
    };
  }, [selectedEquipment, tagDetails]);

  // Upload custom photo for TAG (stored in technicalSpecsJson.photoDataUrl in PostgreSQL)
  const handleTagPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !tagDetails) return;
    setBusy('photo');
    try {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.readAsDataURL(file);
      });
      const nextSpecs: TagTechnicalSpecs = {
        ...(tagDetails.tag.technicalSpecsJson ?? {}),
        photoDataUrl: dataUrl,
      };
      await apiFetch(`/api/tags/${tagDetails.tag.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ technicalSpecsJson: nextSpecs }),
      });
      await Promise.all([refreshTree(), loadTagDetails(tagDetails.tag.id)]);
      notify('Foto do transportador atualizada com sucesso.');
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao atualizar foto.', true);
    } finally {
      setBusy(null);
      e.target.value = '';
    }
  };

  // Open Swap Modal pre-filled for an equipment
  const openSwapModal = (eq?: TreeEquipment | null) => {
    const target = eq ?? selectedEquipment ?? tagDetails?.equipments[0];
    if (target) {
      setSwapForm({
        equipmentId: target.id,
        activityType: 'SUBSTITUICAO_LAMINA',
        swapDate: new Date().toISOString().slice(0, 10),
        newModel: target.bladeModel || target.model || '',
        newMaterial: target.bladeMaterial || 'Poliuretano',
        newQuantity: String(target.bladeQuantity || 1),
        remainingConditionPercent: '0',
        operatingHoursAchieved: '',
        failureMode: 'Programada',
        technicalNotes: '',
      });
    }
    setSwapModalOpen(true);
  };

  const handleRegisterSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    const eq =
      tagDetails?.equipments.find((x) => x.id === swapForm.equipmentId) ??
      treeData.equipments.find((x) => x.id === swapForm.equipmentId);
    if (!eq) return notify('Selecione um componente IMA para registrar a troca.', true);
    const resolvedModel = swapForm.newModel.trim() || eq.bladeModel || eq.model || 'PC10';
    const remParsed = Number(swapForm.remainingConditionPercent);
    const oldRemaining =
      swapForm.remainingConditionPercent.trim() !== '' && Number.isFinite(remParsed)
        ? Math.min(100, Math.max(0, remParsed))
        : 0;

    setBusy('swap');
    try {
      const eventDate = swapForm.swapDate
        ? new Date(`${swapForm.swapDate}T12:00:00.000Z`)
        : new Date();
      const startedAt = new Date(eventDate.getTime() - 30 * 60_000).toISOString();

      await apiFetch('/api/activities', {
        method: 'POST',
        body: JSON.stringify({
          clientId: eq.clientId,
          unitId: eq.unitId,
          areaId: eq.areaId,
          tagId: eq.tagId,
          equipmentId: eq.id,
          activityType: swapForm.activityType,
          startedAt,
          finishedAt: eventDate.toISOString(),
          remainingConditionPercent: oldRemaining,
          operatingHoursAtEvent: swapForm.operatingHoursAchieved
            ? Number(swapForm.operatingHoursAchieved)
            : null,
          technicalNotes:
            swapForm.technicalNotes.trim() ||
            `Substituição realizada (${swapForm.failureMode}) — instalado ${resolvedModel} (${swapForm.newQuantity}x).`,
          recommendations: 'Verificar ajuste de pressão após 48h de operação.',
          bladeReplacement: {
            failureMode: swapForm.failureMode || 'Programada',
            operatingHoursAchieved: swapForm.operatingHoursAchieved
              ? Number(swapForm.operatingHoursAchieved)
              : null,
            newModel: resolvedModel,
            newMaterial: swapForm.newMaterial.trim() || null,
            newQuantity: Math.max(1, Number(swapForm.newQuantity) || 1),
            expectedLifeHours: 3000,
          },
        }),
      });

      setSwapModalOpen(false);
      await refreshTree();
      await loadTagDetails(eq.tagId);
      notify('Nova troca registrada com sucesso! Ciclo anterior encerrado e novo ciclo iniciado.');
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao registrar troca.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleRegisterQuickInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    const eq =
      tagDetails?.equipments.find((x) => x.id === inspForm.equipmentId) ?? selectedEquipment;
    if (!eq) return;
    setBusy('insp');
    try {
      const now = new Date();
      const mmRaw = Number(inspForm.thicknessMm);
      const mm =
        inspForm.thicknessMm.trim() !== '' && Number.isFinite(mmRaw) && mmRaw >= 0 ? mmRaw : 76;
      const remRaw = Number(inspForm.remainingPercent);
      const rem =
        inspForm.remainingPercent.trim() !== '' && Number.isFinite(remRaw) ? remRaw : mm;
      await apiFetch('/api/activities', {
        method: 'POST',
        body: JSON.stringify({
          clientId: eq.clientId,
          unitId: eq.unitId,
          areaId: eq.areaId,
          tagId: eq.tagId,
          equipmentId: eq.id,
          activityType: 'INSPECAO',
          startedAt: new Date(now.getTime() - 20 * 60_000).toISOString(),
          finishedAt: now.toISOString(),
          remainingConditionPercent: Math.min(100, Math.max(0, rem)),
          operatingHoursAtEvent: inspForm.operatingHours ? Number(inspForm.operatingHours) : null,
          measurements: { espessura_mm: mm },
          technicalNotes: inspForm.technicalNotes || `Espessura medida: ${mm} mm.`,
          recommendations: inspForm.recommendations || 'Manter acompanhamento periódico.',
        }),
      });
      setInspModalOpen(false);
      await Promise.all([refreshTree(), loadTagDetails(eq.tagId)]);
      notify('Inspeção registrada e curva de desgaste atualizada!');
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao registrar inspeção.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleQuickAddImaComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tagDetails) return;
    setBusy('imaComp');
    try {
      const posMap: Record<string, string> = {
        'Raspador Primário': 'PRIMARIO',
        'Raspador Secundário': 'SECUNDARIO',
        'Raspador Terciário': 'TERCIARIO',
        'Limpador (em V)': 'RETORNO_V',
        Limpador: 'RETORNO_V',
        'Limpador Diagonal': 'RETORNO_DIAGONAL',
      };
      const defaultPosNotes: Record<string, string> = {
        'Raspador Primário': 'Tambor de descarga',
        'Raspador Secundário': 'Após o primário',
        'Raspador Terciário': 'Após o secundário',
        'Limpador (em V)': 'Retorno da correia',
        Limpador: 'Retorno da correia',
      };
      await apiFetch('/api/equipments', {
        method: 'POST',
        body: JSON.stringify({
          tagId: tagDetails.tag.id,
          manufacturer: 'IMA',
          model: imaCompForm.model.trim(),
          equipmentType: imaCompForm.equipmentType,
          scraperType: imaCompForm.equipmentType,
          scraperPosition: posMap[imaCompForm.equipmentType] ?? 'OUTRO',
          bladeModel: imaCompForm.model.trim(),
          bladeMaterial: imaCompForm.bladeMaterial.trim() || null,
          bladeQuantity: Number(imaCompForm.quantity) || 1,
          supplyMode: imaCompForm.supplyMode,
          expectedBladeLifeHours: 3000,
          installedAt: new Date().toISOString(),
          notes: imaCompForm.notes.trim() || defaultPosNotes[imaCompForm.equipmentType] || null,
        }),
      });
      setAddImaModalOpen(false);
      setImaCompForm({
        equipmentType: 'Raspador Primário',
        model: '',
        quantity: '6',
        bladeMaterial: 'Poliuretano',
        supplyMode: 'VENDA',
        notes: '',
      });
      await Promise.all([refreshTree(), loadTagDetails(tagDetails.tag.id)]);
      notify('Componente IMA adicionado à TAG com sucesso.');
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao adicionar componente IMA.', true);
    } finally {
      setBusy(null);
    }
  };

  const openEditTagModal = (tag: TreeTag) => {
    const specs = tag.technicalSpecsJson ?? {};
    setEditTag(tag);
    setEditTagForm({
      code: tag.code,
      name: tag.name,
      conveyorName: tag.conveyorName,
      larguraPolegadas: specs.larguraPolegadas ?? '54"',
      beltWidthMm: tag.beltWidthMm ? String(tag.beltWidthMm) : '',
      conveyorLengthMeters: tag.conveyorLengthMeters
        ? String(tag.conveyorLengthMeters)
        : specs.comprimentoMetros ?? '',
      beltSpeedMs: tag.beltSpeedMs ? String(tag.beltSpeedMs) : '3.5',
      dailyOperatingHours: tag.dailyOperatingHours ? String(tag.dailyOperatingHours) : '20',
      transportedMaterial: tag.transportedMaterial ?? 'Minério de Ferro',
      carcaca: specs.carcaca ?? 'Lona',
      capacidade:
        specs.capacidade ??
        (specVal(specs.fase40Mtpa?.capProj) !== '—'
          ? specs.fase40Mtpa?.capProj ?? ''
          : specs.situacaoAtual?.capProj ?? ''),
      beltCondition: tag.beltCondition ?? 'NORMAL',
      atualCapProj: specs.situacaoAtual?.capProj ?? '',
      atualLargComp: specs.situacaoAtual?.largComp ?? '',
      f21CapProj: specs.fase21Mtpa?.capProj ?? '',
      f21Potencia: specs.fase21Mtpa?.potencia ?? '',
      f21LargComp: specs.fase21Mtpa?.largComp ?? '',
      f21Obs: specs.fase21Mtpa?.observacao ?? '',
      f40CapProj: specs.fase40Mtpa?.capProj ?? '',
      f40Potencia: specs.fase40Mtpa?.potencia ?? '',
      f40LargComp: specs.fase40Mtpa?.largComp ?? '',
      f40Obs: specs.fase40Mtpa?.observacao ?? '',
    });
  };

  const handleSaveTagEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTag) return;
    setBusy('editTag');
    try {
      const lengthNum = editTagForm.conveyorLengthMeters
        ? Number(String(editTagForm.conveyorLengthMeters).replace(',', '.'))
        : null;
      const speedNum = editTagForm.beltSpeedMs
        ? Number(String(editTagForm.beltSpeedMs).replace(',', '.'))
        : null;
      const dailyNum = editTagForm.dailyOperatingHours
        ? Number(String(editTagForm.dailyOperatingHours).replace(',', '.'))
        : null;

      await apiFetch(`/api/tags/${editTag.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: editTagForm.code,
          name: `${editTagForm.code} — ${editTagForm.conveyorName}`,
          conveyorName: editTagForm.conveyorName,
          beltWidthMm: editTagForm.beltWidthMm ? Number(editTagForm.beltWidthMm) : null,
          conveyorLengthMeters: Number.isFinite(lengthNum) ? lengthNum : null,
          beltSpeedMs: Number.isFinite(speedNum) ? speedNum : null,
          dailyOperatingHours: Number.isFinite(dailyNum) ? dailyNum : null,
          transportedMaterial: editTagForm.transportedMaterial || null,
          beltCondition: editTagForm.beltCondition,
          technicalSpecsJson: {
            ...(editTag.technicalSpecsJson ?? {}),
            tipoEquipamento: editTagForm.conveyorName,
            larguraPolegadas: editTagForm.larguraPolegadas || '-',
            comprimentoMetros: editTagForm.conveyorLengthMeters || '-',
            carcaca: editTagForm.carcaca || '-',
            capacidade: editTagForm.capacidade || '-',
            situacaoAtual: {
              capProj: editTagForm.atualCapProj || '-',
              largComp: editTagForm.atualLargComp || '-',
            },
            fase21Mtpa: {
              capProj: editTagForm.f21CapProj || '-',
              potencia: editTagForm.f21Potencia || '-',
              largComp: editTagForm.f21LargComp || '-',
              observacao: editTagForm.f21Obs || '-',
            },
            fase40Mtpa: {
              capProj: editTagForm.f40CapProj || '-',
              potencia: editTagForm.f40Potencia || '-',
              largComp: editTagForm.f40LargComp || '-',
              observacao: editTagForm.f40Obs || '-',
            },
          },
        }),
      });
      const id = editTag.id;
      setEditTag(null);
      await Promise.all([refreshTree(), loadTagDetails(id)]);
      notify('Parâmetros da TAG atualizados com sucesso.');
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao atualizar TAG.', true);
    } finally {
      setBusy(null);
    }
  };

  const openEditEquipment = (eq: TreeEquipment) => {
    setEditEq(eq);
    setEditEqForm({
      manufacturer: eq.manufacturer,
      equipmentType: eq.equipmentType,
      model: eq.model,
      serialNumber: eq.serialNumber ?? '',
      scraperPosition: eq.scraperPosition ?? 'PRIMARIO',
      bladeModel: eq.bladeModel ?? eq.model,
      bladeMaterial: eq.bladeMaterial ?? '',
      bladeQuantity: String(eq.bladeQuantity ?? 1),
      supplyMode: eq.supplyMode,
      operationalCondition: eq.operationalCondition,
      inspectionIntervalDays: String(eq.inspectionIntervalDays ?? 14),
      notes: eq.notes ?? '',
    });
  };

  const handleSaveEquipmentEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editEq) return;
    setBusy('editEq');
    try {
      await apiFetch(`/api/equipments/${editEq.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          manufacturer: editEqForm.manufacturer,
          model: editEqForm.model,
          serialNumber: editEqForm.serialNumber || null,
          scraperPosition: editEqForm.scraperPosition,
          bladeModel: editEqForm.bladeModel || null,
          bladeMaterial: editEqForm.bladeMaterial || null,
          bladeQuantity: Number(editEqForm.bladeQuantity) || 1,
          supplyMode: editEqForm.supplyMode,
          operationalCondition: editEqForm.operationalCondition,
          inspectionIntervalDays: Number(editEqForm.inspectionIntervalDays) || 14,
          notes: editEqForm.notes || null,
        }),
      });
      const tId = editEq.tagId;
      setEditEq(null);
      await Promise.all([refreshTree(), loadTagDetails(tId)]);
      notify('Componente IMA atualizado.');
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao salvar componente.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteEquipment = async (eq: TreeEquipment) => {
    if (!window.confirm(`Remover "${eq.equipmentType} – ${eq.model}" desta TAG?`)) return;
    try {
      await apiFetch(`/api/equipments/${eq.id}`, { method: 'DELETE' });
      if (selection?.type === 'equipment' && selection.equipmentId === eq.id) {
        setSelection({
          type: 'tag',
          clientId: eq.clientId,
          unitId: eq.unitId,
          areaId: eq.areaId,
          tagId: eq.tagId,
        });
      }
      await Promise.all([refreshTree(), loadTagDetails(eq.tagId)]);
      notify('Componente removido.');
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao remover componente.', true);
    }
  };

  const handleDeleteTag = async (tag: TreeTag) => {
    if (!window.confirm(`Remover TAG "${tag.code}" e seus componentes?`)) return;
    try {
      await apiFetch(`/api/tags/${tag.id}`, { method: 'DELETE' });
      setSelection({
        type: 'area',
        clientId: tag.clientId,
        unitId: tag.unitId,
        areaId: tag.areaId,
      });
      await refreshTree();
      notify(`TAG "${tag.code}" removida.`);
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao remover TAG.', true);
    }
  };

  // Hierarchy Creation Handlers (Drawer)
  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('client');
    try {
      const created = await apiFetch<TreeClient>('/api/clients', {
        method: 'POST',
        body: JSON.stringify(clientForm),
      });
      setClientForm({ legalName: '', tradeName: '', cnpj: '', segment: '' });
      await refreshTree();
      handleTreeSelect({ type: 'client', clientId: created.id });
      notify(`Cliente "${created.tradeName}" cadastrado.`);
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao cadastrar cliente.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleCreateUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient) return notify('Selecione um cliente.', true);
    setBusy('unit');
    try {
      const created = await apiFetch<{ id: string; name: string }>('/api/units', {
        method: 'POST',
        body: JSON.stringify({ ...unitForm, clientId: selectedClient }),
      });
      setUnitForm({ name: '', code: '', city: '', state: 'MG' });
      await refreshTree();
      handleTreeSelect({ type: 'unit', clientId: selectedClient, unitId: created.id });
      notify(`Unidade "${created.name}" cadastrada.`);
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao cadastrar unidade.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleCreateArea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUnit) return notify('Selecione uma unidade.', true);
    setBusy('area');
    try {
      const created = await apiFetch<{ id: string; name: string }>('/api/areas', {
        method: 'POST',
        body: JSON.stringify({ ...areaForm, unitId: selectedUnit }),
      });
      setAreaForm({ name: '', code: '' });
      await refreshTree();
      handleTreeSelect({ type: 'area', clientId: selectedClient, unitId: selectedUnit, areaId: created.id });
      notify(`Área "${created.name}" cadastrada.`);
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao cadastrar área.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUnit || !selectedArea) return notify('Selecione Unidade e Área.', true);
    setBusy('tag');
    try {
      const created = await apiFetch<TreeTag>('/api/tags', {
        method: 'POST',
        body: JSON.stringify({
          unitId: selectedUnit,
          areaId: selectedArea,
          code: tagForm.code,
          name: `${tagForm.code} — ${tagForm.conveyorName}`,
          conveyorName: tagForm.conveyorName,
          conveyorLengthMeters: Number(tagForm.conveyorLengthMeters) || null,
          beltSpeedMs: Number(tagForm.beltSpeedMs) || null,
          transportedMaterial: tagForm.transportedMaterial || null,
          technicalSpecsJson: {
            tipoEquipamento: tagForm.conveyorName,
            larguraPolegadas: tagForm.larguraPolegadas || '54"',
            comprimentoMetros: tagForm.conveyorLengthMeters || '200',
            carcaca: tagForm.carcaca || 'Lona',
            capacidade: tagForm.capacidade || '-',
          },
        }),
      });
      setTagForm({ ...tagForm, code: '' });
      setCreateDrawerOpen(false);
      await refreshTree();
      handleTreeSelect({
        type: 'tag',
        clientId: selectedClient,
        unitId: selectedUnit,
        areaId: selectedArea,
        tagId: created.id,
      });
      notify(`TAG "${created.code}" criada.`);
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro ao criar TAG.', true);
    } finally {
      setBusy(null);
    }
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    setBusy('excel');
    try {
      const summary = await apiFetch<{
        totalRows: number;
        clientsCreated: number;
        equipmentsCreated: number;
      }>('/api/hierarchy/import-excel', { method: 'POST', body: fd });
      await refreshTree();
      notify(
        `Importação concluída: ${summary.totalRows} linhas (${summary.clientsCreated} clientes, ${summary.equipmentsCreated} equipamentos).`
      );
    } catch (ex) {
      notify(ex instanceof Error ? ex.message : 'Erro na importação Excel.', true);
    } finally {
      setBusy(null);
      e.target.value = '';
    }
  };

  const panelTags = useMemo(() => {
    if (!selection) return [];
    let list = treeData.tags;
    if (selection.type === 'client') list = list.filter((t) => t.clientId === selection.clientId);
    else if (selection.type === 'unit') list = list.filter((t) => t.unitId === selection.unitId);
    else if (selection.type === 'area') list = list.filter((t) => t.areaId === selection.areaId);
    if (panelAreaFilter) list = list.filter((t) => t.areaId === panelAreaFilter);
    const q = panelSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (t) =>
          t.code.toLowerCase().includes(q) ||
          t.conveyorName.toLowerCase().includes(q) ||
          (areaMap.get(t.areaId)?.name ?? '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [selection, treeData.tags, panelAreaFilter, panelSearch, areaMap]);

  const unitsForClient = treeData.units.filter((u) => u.clientId === selectedClient);
  const areasForUnit = treeData.areas.filter((a) => a.unitId === selectedUnit);
  const unitAreasList = activeUnit ? treeData.areas.filter((a) => a.unitId === activeUnit.id) : [];

  const isEquipmentMode = selection?.type === 'equipment' && Boolean(selectedEquipment);

  const tagTabs: Array<{ id: TagTabId; label: string; icon: React.ComponentType<{ className?: string }> }> =
    isEquipmentMode
      ? [
          { id: 'visao_geral', label: 'Visão do Equipamento', icon: Info },
          { id: 'parametros', label: 'Parâmetros Técnicos', icon: Layers },
          { id: 'documentacao', label: 'Documentação', icon: FileText },
          { id: 'historico', label: 'Histórico Geral', icon: Clock },
          { id: 'inspecoes', label: 'Inspeções', icon: ClipboardList },
          { id: 'falhas', label: 'Análises de Falha', icon: AlertTriangle },
        ]
      : [
          { id: 'visao_geral', label: 'Visão Geral', icon: Info },
          { id: 'parametros', label: 'Parâmetros Técnicos', icon: Settings },
          { id: 'componentes', label: 'Componentes IMA', icon: Layers },
          { id: 'documentacao', label: 'Documentação', icon: FileText },
          { id: 'historico', label: 'Histórico', icon: Clock },
          { id: 'inspecoes', label: 'Inspeções', icon: ClipboardList },
          { id: 'falhas', label: 'Análise de Falha', icon: AlertTriangle },
        ];

  return (
    <AppShell
      layout="topnav"
      navPreset="assets"
      alertCount={Object.values(treeData.openAlertCountsByEquipment ?? {}).reduce((s, n) => s + (Number(n) || 0), 0)}
      title="Gestão de Ativos e Performance"
      subtitle="Transportadores de Correia"
      topNavServiceActions={
        <>
          <button
            type="button"
            onClick={() => setCreateDrawerOpen(true)}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold text-left cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-600" />
            Novo Cadastro (Cliente / Unidade / Área / TAG)
          </button>
          <label className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-[#0D6EFD]" />
            {busy === 'excel' ? 'Importando...' : 'Importar Planilha Excel'}
            <input type="file" accept=".xlsx,.xls" onChange={handleExcelUpload} className="hidden" />
          </label>
          <button
            type="button"
            onClick={() => openSwapModal()}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold text-left cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#F96302]" />
            Registrar Nova Troca
          </button>
          <button
            type="button"
            onClick={() => setInspModalOpen(true)}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold text-left cursor-pointer"
          >
            <ClipboardList className="w-3.5 h-3.5 text-[#0D6EFD]" />
            Registrar Inspeção
          </button>
        </>
      }
    >
      {msg && (
        <div className="mb-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center justify-between">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg(null)} className="text-emerald-600 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {err && (
        <div className="mb-3 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center justify-between">
          <span>{err}</span>
          <button type="button" onClick={() => setErr(null)} className="text-red-500 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* MAIN TWO-PANE WORKSPACE MATCHING REFERENCE SCREENS 1 & 2 */}
      <div className="flex flex-col lg:flex-row gap-3 items-start">
        {/* LEFT PANE: Árvore de Ativos */}
        <div className="w-full lg:w-[265px] xl:w-[280px] shrink-0">
          <AssetTree
            data={treeData}
            selection={selection}
            onSelect={handleTreeSelect}
            onQuickAdd={handleQuickAdd}
          />
        </div>

        {/* RIGHT PANE: Main Asset / Equipment Workspace */}
        <div className="flex-1 min-w-0 w-full space-y-3">
          {/* Breadcrumb Bar + Top Quick Actions */}
          <div className="bg-white rounded-xl border border-slate-200/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
            <nav className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
              <Home className="w-3.5 h-3.5 text-[#1E4E8C]" />
              <button
                type="button"
                onClick={() => activeClient && handleTreeSelect({ type: 'client', clientId: activeClient.id })}
                className="hover:text-[#0D6EFD] cursor-pointer"
              >
                Clientes
              </button>
              {activeClient && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  <button
                    type="button"
                    onClick={() => handleTreeSelect({ type: 'client', clientId: activeClient.id })}
                    className="hover:text-[#0D6EFD] font-medium cursor-pointer"
                  >
                    {activeClient.tradeName}
                  </button>
                </>
              )}
              {activeUnit && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  <button
                    type="button"
                    onClick={() =>
                      handleTreeSelect({
                        type: 'unit',
                        clientId: activeUnit.clientId,
                        unitId: activeUnit.id,
                      })
                    }
                    className="hover:text-[#0D6EFD] font-medium cursor-pointer"
                  >
                    {activeUnit.name}
                  </button>
                </>
              )}
              {activeArea && activeUnit && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  <button
                    type="button"
                    onClick={() =>
                      handleTreeSelect({
                        type: 'area',
                        clientId: activeUnit.clientId,
                        unitId: activeUnit.id,
                        areaId: activeArea.id,
                      })
                    }
                    className="hover:text-[#0D6EFD] font-medium cursor-pointer"
                  >
                    {cleanAreaLabel(activeArea.name)}
                  </button>
                </>
              )}
              {tagDetails && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  <button
                    type="button"
                    onClick={() =>
                      handleTreeSelect({
                        type: 'tag',
                        clientId: tagDetails.tag.clientId,
                        unitId: tagDetails.tag.unitId,
                        areaId: tagDetails.tag.areaId,
                        tagId: tagDetails.tag.id,
                      })
                    }
                    className="font-extrabold text-slate-900 hover:text-[#0D6EFD] cursor-pointer"
                  >
                    {tagDetails.tag.code}
                  </button>
                </>
              )}
            </nav>
          </div>

          {/* CASE A: TAG OR INDIVIDUAL SCRAPER/EQUIPMENT SELECTED */}
          {(selection?.type === 'tag' || selection?.type === 'equipment') && selection.tagId ? (
            loadingTagDetails || !tagDetails ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-sm text-slate-500">
                Carregando dados do ativo...
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200/90 p-3 space-y-3 shadow-2xs">
                {/* Asset Header Row */}
                <div className="px-1 pt-0.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <ConveyorHeaderBadgeIcon />
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                    <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
                      {tagDetails.tag.code} – {tagDetails.tag.conveyorName}
                    </h2>
                  </div>

                  <div className="flex items-center gap-2 relative">
                    <StatusOperationalPill condition={tagDetails.tag.beltCondition} />
                    <button
                      type="button"
                      onClick={() => openEditTagModal(tagDetails.tag)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 shadow-2xs cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-slate-600" />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => setMenuOpen((v) => !v)}
                      className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                      title="Mais ações"
                    >
                      {isEquipmentMode ? (
                        <MoreVertical className="w-4 h-4" />
                      ) : (
                        <MoreHorizontal className="w-4 h-4" />
                      )}
                    </button>

                    {menuOpen && (
                      <div className="absolute right-0 top-10 z-30 w-56 rounded-xl bg-white border border-slate-200 shadow-xl py-1.5 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            openSwapModal();
                          }}
                          className="w-full px-3.5 py-2 text-left hover:bg-slate-50 font-semibold text-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5 text-[#F96302]" />
                          Adicionar Nova Troca
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setInspModalOpen(true);
                          }}
                          className="w-full px-3.5 py-2 text-left hover:bg-slate-50 font-semibold text-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <ClipboardList className="w-3.5 h-3.5 text-[#0D6EFD]" />
                          Registrar Nova Inspeção
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setAddImaModalOpen(true);
                          }}
                          className="w-full px-3.5 py-2 text-left hover:bg-slate-50 font-semibold text-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 text-emerald-600" />
                          Adicionar Componente IMA
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            downloadProtectedFile(
                              '/api/hierarchy/import-template',
                              'ima_modelo_importacao.xlsx'
                            );
                          }}
                          className="w-full px-3.5 py-2 text-left hover:bg-slate-50 text-slate-600 flex items-center gap-2 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Baixar Planilha Modelo
                        </button>
                        <div className="my-1 border-t border-slate-100" />
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            handleDeleteTag(tagDetails.tag);
                          }}
                          className="w-full px-3.5 py-2 text-left hover:bg-red-50 text-red-600 font-semibold flex items-center gap-2 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Excluir TAG
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Horizontal Sub-Navigation Pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {tagTabs.map((t) => {
                    const Icon = t.icon;
                    const active = activeTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTab(t.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-bold whitespace-nowrap transition cursor-pointer ${
                          active
                            ? 'bg-[#0D6EFD] text-white shadow-xs'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        {t.label}
                      </button>
                    );
                  })}
                </div>

                {/* ==================== TAB 1A: TELA 1 — VISÃO GERAL DA TAG ==================== */}
                {activeTab === 'visao_geral' && !isEquipmentMode && (
                  <div className="space-y-4">
                    {/* Top Row: Identificação | Principais Parâmetros | Foto */}
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                      {/* Card 1: Identificação */}
                      <div className="xl:col-span-4 bg-[#F5F9FD] rounded-xl border border-[#D3E2F1] p-4 shadow-2xs">
                        <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-slate-100">
                          <ClipboardList className="w-4 h-4 text-[#0D6EFD]" />
                          <h3 className="text-sm font-extrabold text-slate-900">Identificação</h3>
                        </div>
                        <dl className="space-y-2 text-xs">
                          <div className="grid grid-cols-12 gap-2">
                            <dt className="col-span-5 font-bold text-slate-800">Empresa:</dt>
                            <dd className="col-span-7 text-slate-700 font-medium">{activeClient?.tradeName ?? '—'}</dd>
                          </div>
                          <div className="grid grid-cols-12 gap-2">
                            <dt className="col-span-5 font-bold text-slate-800">Unidade:</dt>
                            <dd className="col-span-7 text-slate-700 font-medium">{activeUnit?.name ?? '—'}</dd>
                          </div>
                          <div className="grid grid-cols-12 gap-2">
                            <dt className="col-span-5 font-bold text-slate-800">Área:</dt>
                            <dd className="col-span-7 text-slate-700 font-medium">{cleanAreaLabel(activeArea?.name)}</dd>
                          </div>
                          <div className="grid grid-cols-12 gap-2">
                            <dt className="col-span-5 font-bold text-slate-800">TAG:</dt>
                            <dd className="col-span-7 text-slate-900 font-bold">{tagDetails.tag.code}</dd>
                          </div>
                          <div className="grid grid-cols-12 gap-2">
                            <dt className="col-span-5 font-bold text-slate-800">Tipo:</dt>
                            <dd className="col-span-7 text-slate-700">{tagDetails.tag.conveyorName}</dd>
                          </div>
                          <div className="grid grid-cols-12 gap-2">
                            <dt className="col-span-5 font-bold text-slate-800">Material transportado:</dt>
                            <dd className="col-span-7 text-slate-700">
                              {tagDetails.tag.transportedMaterial || 'Minério de Ferro'}
                            </dd>
                          </div>
                        </dl>
                      </div>

                      {/* Card 2: Principais Parâmetros */}
                      <div className="xl:col-span-4 bg-[#F5F9FD] rounded-xl border border-[#D3E2F1] p-4 shadow-2xs">
                        <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-slate-100">
                          <Settings className="w-4 h-4 text-[#0D6EFD]" />
                          <h3 className="text-sm font-extrabold text-slate-900">Principais Parâmetros</h3>
                        </div>
                        <dl className="space-y-2.5 text-xs">
                          <div className="grid grid-cols-12 gap-2">
                            <dt className="col-span-6 font-bold text-slate-800">Largura da correia:</dt>
                            <dd className="col-span-6 text-slate-700 font-medium">
                              {specVal(tagDetails.tag.technicalSpecsJson?.larguraPolegadas) !== '—'
                                ? `${tagDetails.tag.technicalSpecsJson?.larguraPolegadas} (polegadas)`
                                : tagDetails.tag.beltWidthMm
                                  ? `${Math.round(tagDetails.tag.beltWidthMm / 25.4)}" (polegadas)`
                                  : '—'}
                            </dd>
                          </div>
                          <div className="grid grid-cols-12 gap-2">
                            <dt className="col-span-6 font-bold text-slate-800">Comprimento da correia:</dt>
                            <dd className="col-span-6 text-slate-700 font-medium">
                              {tagDetails.tag.conveyorLengthMeters
                                ? `${tagDetails.tag.conveyorLengthMeters} m`
                                : specVal(tagDetails.tag.technicalSpecsJson?.comprimentoMetros) !== '—'
                                  ? `${tagDetails.tag.technicalSpecsJson?.comprimentoMetros} m`
                                  : '—'}
                            </dd>
                          </div>
                          <div className="grid grid-cols-12 gap-2">
                            <dt className="col-span-6 font-bold text-slate-800">Carcaça:</dt>
                            <dd className="col-span-6 text-slate-700 font-medium">
                              {specVal(tagDetails.tag.technicalSpecsJson?.carcaca)}
                            </dd>
                          </div>
                          <div className="grid grid-cols-12 gap-2">
                            <dt className="col-span-6 font-bold text-slate-800">Capacidade nominal:</dt>
                            <dd className="col-span-6 text-slate-700 font-medium">
                              {specVal(tagDetails.tag.technicalSpecsJson?.capacidade) !== '—'
                                ? tagDetails.tag.technicalSpecsJson?.capacidade
                                : specVal(tagDetails.tag.technicalSpecsJson?.fase40Mtpa?.capProj)}
                            </dd>
                          </div>
                          <div className="grid grid-cols-12 gap-2">
                            <dt className="col-span-6 font-bold text-slate-800">Tipo do material:</dt>
                            <dd className="col-span-6 text-slate-700 font-medium">
                              {tagDetails.tag.transportedMaterial || 'Minério de Ferro'}
                            </dd>
                          </div>
                        </dl>
                      </div>

                      {/* Card 3: Industrial Belt Conveyor Photo */}
                      <div className="xl:col-span-4 bg-[#F5F9FD] rounded-xl border border-[#D3E2F1] p-2.5 shadow-2xs relative group">
                        <div className="w-full h-48 xl:h-full min-h-[175px] rounded-lg overflow-hidden bg-slate-100 relative">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={
                              tagDetails.tag.technicalSpecsJson?.photoDataUrl ||
                              '/conveyor-iron-ore.jpg'
                            }
                            alt={tagDetails.tag.conveyorName}
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => photoInputRef.current?.click()}
                            className="opacity-0 group-hover:opacity-100 transition absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900/80 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            {busy === 'photo' ? 'Enviando...' : 'Alterar Foto'}
                          </button>
                          <input
                            ref={photoInputRef}
                            type="file"
                            accept="image/*"
                            onChange={handleTagPhotoUpload}
                            className="hidden"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Bottom Row: Componentes IMA Instalados | Esquema do Transportador */}
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                      {/* Left Card: Componentes IMA Instalados */}
                      <div className="xl:col-span-6 bg-[#F5F9FD] rounded-xl border border-[#D3E2F1] p-4 shadow-2xs flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-slate-100">
                            <div className="flex items-center gap-2">
                              <Layers className="w-4 h-4 text-[#0D6EFD]" />
                              <h3 className="text-sm font-extrabold text-slate-900">
                                Componentes IMA Instalados
                              </h3>
                            </div>
                            <button
                              type="button"
                              onClick={() => setAddImaModalOpen(true)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 hover:bg-[#0D6EFD] hover:text-white text-slate-700 text-[11px] font-bold transition cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              Adicionar
                            </button>
                          </div>

                          <div className="overflow-x-auto rounded-lg border border-slate-200/80">
                            <table className="w-full text-[11.5px] text-left">
                              <thead className="bg-slate-100/90 text-slate-700 font-bold whitespace-nowrap">
                                <tr>
                                  <th className="px-2.5 py-2">Tipo</th>
                                  <th className="px-2 py-2 text-center">Modelo</th>
                                  <th className="px-2 py-2 text-center">Quantidade</th>
                                  <th className="px-2.5 py-2">Posição / Observação</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {tagDetails.equipments.length === 0 ? (
                                  <tr>
                                    <td colSpan={4} className="px-3 py-6 text-center text-slate-400">
                                      Nenhum componente IMA instalado nesta TAG.
                                    </td>
                                  </tr>
                                ) : (
                                  tagDetails.equipments.map((eq) => (
                                    <tr
                                      key={eq.id}
                                      onClick={() => selectEquipmentInWorkspace(eq)}
                                      className="hover:bg-sky-50/70 transition cursor-pointer"
                                      title="Clique para abrir a Visão do Equipamento, curva de desgaste e trocas"
                                    >
                                      <td className="px-2.5 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                                        <div className="flex items-center gap-2">
                                          <Scraper3DIcon type={eq.equipmentType} size="sm" />
                                          <span>{eq.equipmentType}</span>
                                        </div>
                                      </td>
                                      <td className="px-2 py-2.5 text-center font-semibold text-slate-800 whitespace-nowrap">
                                        {eq.model}
                                      </td>
                                      <td className="px-2 py-2.5 text-center font-extrabold text-slate-900">
                                        {eq.bladeQuantity}
                                      </td>
                                      <td className="px-2.5 py-2.5 text-slate-600 whitespace-nowrap">
                                        {getScraperPositionLabel(eq)}
                                      </td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        <div className="pt-3 mt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                          <span>Clique em qualquer componente para ver curva de desgaste e trocas.</span>
                          <button
                            type="button"
                            onClick={() => openSwapModal()}
                            className="text-[#0D6EFD] font-bold hover:underline cursor-pointer"
                          >
                            + Registrar Nova Troca
                          </button>
                        </div>
                      </div>

                      {/* Right Card: Gêmeo Digital 3D do Transportador */}
                      <div className="xl:col-span-6 bg-[#F5F9FD] rounded-xl border border-[#D3E2F1] p-4 shadow-2xs flex flex-col">
                        <div className="flex items-center justify-between gap-2 pb-2.5 mb-2 border-b border-slate-100">
                          <div className="flex items-center gap-2 min-w-0">
                            <ClipboardList className="w-4 h-4 text-[#0D6EFD] shrink-0" />
                            <h3 className="text-sm font-extrabold text-slate-900 whitespace-nowrap truncate">
                              Esquema do Transportador
                            </h3>
                            <span className="px-1.5 py-0.5 rounded bg-orange-100 text-[#C2410C] text-[10px] font-black whitespace-nowrap shrink-0">
                              3D
                            </span>
                          </div>
                          <span className="text-[10.5px] font-semibold text-slate-500 whitespace-nowrap hidden sm:inline">
                            Clique nos raspadores
                          </span>
                        </div>
                        <ConveyorSchematic
                          equipments={tagDetails.equipments}
                          tag={tagDetails.tag}
                          activities={[
                            ...(tagDetails.histories.inspections ?? []),
                            ...(tagDetails.histories.occurrences ?? []),
                            ...(tagDetails.histories.replacements ?? []),
                          ]}
                          onSelectEquipment={(eq) => selectEquipmentInWorkspace(eq)}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* ==================== TAB 1B: TELA 2 — VISÃO DO EQUIPAMENTO ==================== */}
                {activeTab === 'visao_geral' && isEquipmentMode && selectedEquipment && equipmentAnalytics && (
                  <div className="grid grid-cols-1 xl:grid-cols-[268px_minmax(0,1fr)] gap-3 items-start">
                    {/* LEFT COLUMN (3 stacked context cards) */}
                    <div className="space-y-3">
                      {/* 1. Dados do Transportador */}
                      <div className="bg-[#F5F9FD] rounded-xl border border-[#D3E2F1] p-3 shadow-2xs">
                        <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                          <div className="flex items-center gap-1.5">
                            <Settings className="w-3.5 h-3.5 text-[#0D6EFD] shrink-0" />
                            <h3 className="text-xs font-extrabold text-slate-900">
                              Dados do Transportador
                            </h3>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleTreeSelect({
                                type: 'tag',
                                clientId: tagDetails.tag.clientId,
                                unitId: tagDetails.tag.unitId,
                                areaId: tagDetails.tag.areaId,
                                tagId: tagDetails.tag.id,
                              })
                            }
                            className="text-[10px] font-bold text-[#0D6EFD] hover:underline whitespace-nowrap cursor-pointer"
                          >
                            Ver TAG →
                          </button>
                        </div>
                        <dl className="space-y-1.5 text-[11.5px]">
                          <div className="grid grid-cols-12">
                            <dt className="col-span-4 font-bold text-slate-800">Empresa:</dt>
                            <dd className="col-span-8 text-slate-700 truncate">{activeClient?.tradeName ?? '—'}</dd>
                          </div>
                          <div className="grid grid-cols-12">
                            <dt className="col-span-4 font-bold text-slate-800">Unidade:</dt>
                            <dd className="col-span-8 text-slate-700 truncate">{activeUnit?.name ?? '—'}</dd>
                          </div>
                          <div className="grid grid-cols-12">
                            <dt className="col-span-4 font-bold text-slate-800">Área:</dt>
                            <dd className="col-span-8 text-slate-700 truncate">{cleanAreaLabel(activeArea?.name)}</dd>
                          </div>
                          <div className="grid grid-cols-12">
                            <dt className="col-span-4 font-bold text-slate-800">TAG:</dt>
                            <dd className="col-span-8 font-bold text-slate-900">{tagDetails.tag.code}</dd>
                          </div>
                          <div className="grid grid-cols-12">
                            <dt className="col-span-4 font-bold text-slate-800">Tipo:</dt>
                            <dd className="col-span-8 text-slate-700 truncate">{tagDetails.tag.conveyorName}</dd>
                          </div>
                        </dl>
                      </div>

                      {/* 2. Parâmetros Operacionais */}
                      <div className="bg-[#F5F9FD] rounded-xl border border-[#D3E2F1] p-3 shadow-2xs">
                        <div className="flex items-center gap-1.5 pb-2 mb-2 border-b border-slate-100">
                          <Settings className="w-3.5 h-3.5 text-[#0D6EFD] shrink-0" />
                          <h3 className="text-xs font-extrabold text-slate-900">
                            Parâmetros Operacionais
                          </h3>
                        </div>
                        <dl className="space-y-1.5 text-[11.5px]">
                          <div className="grid grid-cols-12">
                            <dt className="col-span-6 font-bold text-slate-800">Largura da correia:</dt>
                            <dd className="col-span-6 text-slate-700">
                              {specVal(tagDetails.tag.technicalSpecsJson?.larguraPolegadas)} (pol)
                            </dd>
                          </div>
                          <div className="grid grid-cols-12">
                            <dt className="col-span-6 font-bold text-slate-800">Comprimento:</dt>
                            <dd className="col-span-6 text-slate-700">
                              {tagDetails.tag.conveyorLengthMeters ??
                                specVal(tagDetails.tag.technicalSpecsJson?.comprimentoMetros)}{' '}
                              m
                            </dd>
                          </div>
                          <div className="grid grid-cols-12">
                            <dt className="col-span-6 font-bold text-slate-800">Carcaça:</dt>
                            <dd className="col-span-6 text-slate-700">
                              {specVal(tagDetails.tag.technicalSpecsJson?.carcaca)}
                            </dd>
                          </div>
                          <div className="grid grid-cols-12">
                            <dt className="col-span-6 font-bold text-slate-800">Material:</dt>
                            <dd className="col-span-6 text-slate-700 truncate">
                              {tagDetails.tag.transportedMaterial || 'Minério de Ferro'}
                            </dd>
                          </div>
                          <div className="grid grid-cols-12">
                            <dt className="col-span-6 font-bold text-slate-800">Capacidade:</dt>
                            <dd className="col-span-6 text-slate-700">
                              {specVal(tagDetails.tag.technicalSpecsJson?.capacidade)}
                            </dd>
                          </div>
                          <div className="grid grid-cols-12">
                            <dt className="col-span-6 font-bold text-slate-800">Velocidade:</dt>
                            <dd className="col-span-6 text-slate-700">
                              {tagDetails.tag.beltSpeedMs
                                ? `${String(tagDetails.tag.beltSpeedMs).replace('.', ',')} m/s`
                                : '3,5 m/s'}
                            </dd>
                          </div>
                        </dl>
                      </div>

                      {/* 3. Componentes IMA Instalados Switcher */}
                      <div className="bg-[#F5F9FD] rounded-xl border border-[#D3E2F1] p-2.5 shadow-2xs">
                        <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                          <div className="flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5 text-[#0D6EFD] shrink-0" />
                            <h3 className="text-xs font-extrabold text-slate-900">
                              Componentes IMA Instalados
                            </h3>
                          </div>
                          <button
                            type="button"
                            onClick={() => setAddImaModalOpen(true)}
                            className="text-[10px] font-bold text-[#0D6EFD] hover:underline whitespace-nowrap cursor-pointer"
                          >
                            + Novo
                          </button>
                        </div>
                        <table className="w-full text-[10px] text-left">
                          <thead className="bg-slate-50 text-slate-600 font-bold">
                            <tr>
                              <th className="px-1.5 py-1.5">Componente</th>
                              <th className="px-1 py-1.5 text-center">Modelo</th>
                              <th className="px-1 py-1.5 text-center">Qtd.</th>
                              <th className="px-1.5 py-1.5">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {tagDetails.equipments.map((eq) => {
                              const active = eq.id === selectedEquipment.id;
                              return (
                                <tr
                                  key={eq.id}
                                  onClick={() => selectEquipmentInWorkspace(eq)}
                                  className={`transition cursor-pointer ${
                                    active ? 'bg-[#D6E9FF] font-bold' : 'hover:bg-slate-50'
                                  }`}
                                >
                                  <td className="px-1.5 py-1.5 text-slate-900">
                                    <div className="flex items-center gap-1">
                                      <Scraper3DIcon type={eq.equipmentType} size="xs" />
                                      <span className="truncate max-w-[94px]" title={eq.equipmentType}>
                                        {eq.equipmentType}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="px-1 py-1.5 text-center font-semibold">{eq.model}</td>
                                  <td className="px-1 py-1.5 text-center font-bold">{eq.bladeQuantity}</td>
                                  <td className="px-1.5 py-1.5 whitespace-nowrap">
                                    <span className="inline-flex items-center gap-0.5 text-emerald-700 font-semibold">
                                      <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                      Inspecionado
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* RIGHT COLUMN (Selected Component Performance, Swaps & Wear Curve) */}
                    <div className="bg-[#F5F9FD] rounded-xl border border-[#D3E2F1] p-3.5 space-y-3 shadow-2xs min-w-0">
                      {/* Hero Header */}
                      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 pb-2.5 border-b border-slate-100">
                        <div className="flex items-center gap-3 min-w-0">
                          <Scraper3DIcon type={selectedEquipment.equipmentType} size="lg" />
                          <div className="min-w-0">
                            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                              {selectedEquipment.equipmentType} – {selectedEquipment.model}
                            </h3>
                            <p className="text-xs text-slate-600 mt-0.5">
                              Quantidade instalada:{' '}
                              <strong className="text-slate-900">{selectedEquipment.bladeQuantity}</strong>
                              <span className="mx-2 text-slate-300">|</span>
                              Posição:{' '}
                              <strong className="text-slate-900">
                                {getScraperPositionLabel(selectedEquipment)}
                              </strong>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openSwapModal(selectedEquipment)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white text-[11.5px] font-bold shadow-2xs whitespace-nowrap cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Nova Troca
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditEquipment(selectedEquipment)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11.5px] font-bold text-slate-700 whitespace-nowrap cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5 text-slate-500" />
                            Ficha Técnica
                          </button>
                        </div>
                      </div>

                      {/* 3 KPI Summary Cards: Última Inspeção | Última Substituição | Projeção de Troca */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        {/* Card 1: Última Inspeção */}
                        <div className="rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-extrabold text-[#065F46] flex items-center gap-1 text-xs whitespace-nowrap">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                              Última Inspeção
                            </span>
                            <button
                              type="button"
                              onClick={() => setInspModalOpen(true)}
                              className="text-[10px] font-bold text-[#059669] hover:underline whitespace-nowrap cursor-pointer"
                            >
                              + Lançar
                            </button>
                          </div>
                          <div className="space-y-1 text-[10.5px]">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-slate-600 whitespace-nowrap">Data:</span>
                              <strong className="text-slate-900 whitespace-nowrap">
                                {equipmentAnalytics.lastInsp
                                  ? new Date(equipmentAnalytics.lastInsp.startedAt).toLocaleDateString('pt-BR')
                                  : selectedEquipment.lastInspectionAt
                                    ? new Date(selectedEquipment.lastInspectionAt).toLocaleDateString('pt-BR')
                                    : 'Sem inspeção'}
                              </strong>
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-slate-600 whitespace-nowrap">Desgaste:</span>
                              <strong className="text-slate-900 whitespace-nowrap">
                                {equipmentAnalytics.currentMm !== null && equipmentAnalytics.wearPercent !== null
                                  ? `${equipmentAnalytics.currentMm} mm (${equipmentAnalytics.wearPercent}% desgaste)`
                                  : 'Sem medição'}
                              </strong>
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-slate-600 whitespace-nowrap">Condição:</span>
                              <strong className="text-slate-900 whitespace-nowrap">
                                {selectedEquipment.operationalCondition === 'NORMAL'
                                  ? 'Adequada'
                                  : selectedEquipment.operationalCondition}
                              </strong>
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-slate-600 whitespace-nowrap">Próxima inspeção:</span>
                              <strong className="text-slate-900 whitespace-nowrap">
                                {equipmentAnalytics.nextInspectionDate
                                  ? equipmentAnalytics.nextInspectionDate.toLocaleDateString('pt-BR')
                                  : '—'}
                              </strong>
                            </div>
                          </div>
                        </div>

                        {/* Card 2: Última Substituição */}
                        <div className="rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] p-2.5 space-y-1.5">
                          <div className="font-extrabold text-[#1E3A8A] flex items-center gap-1 text-xs whitespace-nowrap">
                            <RefreshCw className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                            Última Substituição
                          </div>
                          <div className="space-y-1 text-[10.5px]">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-slate-600 whitespace-nowrap">Data:</span>
                              <strong className="text-slate-900 whitespace-nowrap">
                                {equipmentAnalytics.lastSwapCycle?.removedAt
                                  ? new Date(equipmentAnalytics.lastSwapCycle.removedAt).toLocaleDateString('pt-BR')
                                  : equipmentAnalytics.activeCycle
                                    ? new Date(equipmentAnalytics.activeCycle.installedAt).toLocaleDateString('pt-BR')
                                    : '—'}
                              </strong>
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-slate-600 whitespace-nowrap">Espessura inicial:</span>
                              <strong className="text-slate-900 whitespace-nowrap">{equipmentAnalytics.initialMm} mm</strong>
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-slate-600 whitespace-nowrap">Vida útil obtida:</span>
                              <strong className="text-slate-900 whitespace-nowrap">
                                {equipmentAnalytics.lastSwapCycle?.recordedOperatingHours
                                  ? `${equipmentAnalytics.lastSwapCycle.recordedOperatingHours.toLocaleString('pt-BR')} h`
                                  : equipmentAnalytics.currentHours !== null
                                    ? `${equipmentAnalytics.currentHours.toLocaleString('pt-BR')} h`
                                    : 'Sem horímetro'}
                              </strong>
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-slate-600 whitespace-nowrap">Motivo:</span>
                              <strong className="text-slate-900 whitespace-nowrap truncate">
                                {equipmentAnalytics.lastSwapCycle?.failureMode === 'Programada'
                                  ? 'Desgaste programado'
                                  : equipmentAnalytics.lastSwapCycle?.failureMode || 'Instalação inicial'}
                              </strong>
                            </div>
                          </div>
                        </div>

                        {/* Card 3: Projeção de Troca */}
                        <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-2.5 space-y-1.5">
                          <div className="font-extrabold text-[#1E3A8A] flex items-center gap-1 text-xs whitespace-nowrap">
                            <Calendar className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                            Projeção de Troca
                          </div>
                          <div className="space-y-1 text-[10.5px]">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-slate-600 whitespace-nowrap">Taxa de desgaste:</span>
                              <strong className="text-slate-900 whitespace-nowrap">
                                {equipmentAnalytics.wearRateMmPerHour !== null
                                  ? `${equipmentAnalytics.wearRateMmPerHour.toFixed(3).replace('.', ',')} mm/h`
                                  : '—'}
                              </strong>
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-slate-600 whitespace-nowrap">Vida remanescente:</span>
                              <strong className="text-slate-900 whitespace-nowrap">
                                {equipmentAnalytics.remainingHours !== null && equipmentAnalytics.remainingLifePercent !== null
                                  ? `${equipmentAnalytics.remainingHours.toLocaleString('pt-BR')} h (${equipmentAnalytics.remainingLifePercent}%)`
                                  : 'Sem projeção'}
                              </strong>
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-slate-600 whitespace-nowrap">Média de operação:</span>
                              <strong className="text-slate-900 whitespace-nowrap">{equipmentAnalytics.dailyHours} h/dia</strong>
                            </div>
                            <div className="mt-1 px-2 py-0.5 rounded-md bg-amber-100/80 border border-amber-200 flex justify-between items-center gap-1">
                              <span className="font-bold text-slate-800 whitespace-nowrap">Previsão de troca:</span>
                              <strong className="text-[#C2410C] font-black whitespace-nowrap">
                                {equipmentAnalytics.projectedSwapDate
                                  ? equipmentAnalytics.projectedSwapDate.toLocaleDateString('pt-BR')
                                  : '—'}
                              </strong>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Bottom 2-Column Split: Histórico de Substituições (últimas 10) | Curva de Desgaste */}
                      <div className="grid grid-cols-1 lg:grid-cols-[1.08fr_0.92fr] gap-2.5 items-stretch">
                        {/* Table: Histórico de Substituições (últimas 10) */}
                        <div className="rounded-xl border border-slate-200 p-2.5">
                          <div className="flex items-center justify-between gap-1 mb-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Clock className="w-3.5 h-3.5 text-[#0D6EFD] shrink-0" />
                              <h4 className="text-[11.5px] font-extrabold text-slate-900 whitespace-nowrap truncate">
                                Histórico de Substituições (últimas 10)
                              </h4>
                            </div>
                            <button
                              type="button"
                              onClick={() => openSwapModal(selectedEquipment)}
                              className="text-[10.5px] font-bold text-[#F96302] hover:underline whitespace-nowrap cursor-pointer"
                            >
                              + Nova Troca
                            </button>
                          </div>

                          <div className="overflow-x-auto rounded-lg border border-slate-200/80">
                            <table className="w-full text-[10px] text-left">
                              <thead className="bg-slate-100 text-slate-700 font-bold whitespace-nowrap">
                                <tr>
                                  <th className="px-1.5 py-1.5">#</th>
                                  <th className="px-1.5 py-1.5">Data da Substituição</th>
                                  <th className="px-1.5 py-1.5 text-center">Vida Útil (h)</th>
                                  <th className="px-1.5 py-1.5 text-center">Desgaste Final</th>
                                  <th className="px-1.5 py-1.5">Motivo</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 whitespace-nowrap">
                                {equipmentAnalytics.swapRows.length === 0 ? (
                                  <tr>
                                    <td colSpan={5} className="px-2 py-5 text-center text-slate-400">
                                      Nenhuma substituição anterior encerrada neste componente.
                                    </td>
                                  </tr>
                                ) : (
                                  equipmentAnalytics.swapRows.map((row) => (
                                    <tr key={row.id} className="hover:bg-slate-50">
                                      <td className="px-1.5 py-1 font-bold text-slate-700">{row.index}</td>
                                      <td className="px-1.5 py-1 font-medium text-slate-800">
                                        {new Date(row.date).toLocaleDateString('pt-BR')}
                                      </td>
                                      <td className="px-1.5 py-1 text-center font-semibold">
                                        {row.hours ? row.hours.toLocaleString('pt-BR') : '—'}
                                      </td>
                                      <td className="px-1.5 py-1 text-center">{row.finalWear}</td>
                                      <td className="px-1.5 py-1 text-slate-700">{row.reason}</td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {/* Chart: Curva de Desgaste (ciclo atual) */}
                        <div className="rounded-xl border border-slate-200 p-2.5 flex flex-col justify-between">
                          <div className="flex items-center gap-1.5 mb-1">
                            <TrendingDown className="w-3.5 h-3.5 text-[#0D6EFD] shrink-0" />
                            <h4 className="text-[11.5px] font-extrabold text-slate-900 whitespace-nowrap">
                              Curva de Desgaste (ciclo atual)
                            </h4>
                          </div>
                          {equipmentAnalytics.currentMm !== null &&
                          equipmentAnalytics.currentHours !== null &&
                          equipmentAnalytics.projectedTotalHours !== null ? (
                            <WearCurveChart
                              initialMm={equipmentAnalytics.initialMm}
                              currentMm={equipmentAnalytics.currentMm}
                              limitMm={equipmentAnalytics.limitMm}
                              currentHours={equipmentAnalytics.currentHours}
                              projectedTotalHours={equipmentAnalytics.projectedTotalHours}
                            />
                          ) : (
                            <div className="flex-1 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg p-6 text-center">
                              Registre ao menos uma inspeção com espessura (mm) e horas de operação para gerar a curva de desgaste real.
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ==================== TAB 2: PARÂMETROS TÉCNICOS (3 FASES) ==================== */}
                {activeTab === 'parametros' && (
                  <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold text-slate-900">
                        Especificações de Engenharia — {tagDetails.tag.code}
                      </h3>
                      <button
                        type="button"
                        onClick={() => openEditTagModal(tagDetails.tag)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D6EFD] text-white text-xs font-bold cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Editar Parâmetros
                      </button>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-slate-500">Largura da Correia</div>
                        <div className="font-extrabold text-slate-900 text-sm mt-0.5">
                          {specVal(tagDetails.tag.technicalSpecsJson?.larguraPolegadas)}{' '}
                          {tagDetails.tag.beltWidthMm ? `(${tagDetails.tag.beltWidthMm} mm)` : ''}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-slate-500">Comprimento</div>
                        <div className="font-extrabold text-slate-900 text-sm mt-0.5">
                          {tagDetails.tag.conveyorLengthMeters ??
                            specVal(tagDetails.tag.technicalSpecsJson?.comprimentoMetros)}{' '}
                          m
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-slate-500">Velocidade / Regime</div>
                        <div className="font-extrabold text-slate-900 text-sm mt-0.5">
                          {tagDetails.tag.beltSpeedMs ?? 3.5} m/s · {tagDetails.tag.dailyOperatingHours ?? 20} h/dia
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-slate-500">Carcaça / Capacidade</div>
                        <div className="font-extrabold text-slate-900 text-sm mt-0.5">
                          {specVal(tagDetails.tag.technicalSpecsJson?.carcaca)} ·{' '}
                          {specVal(tagDetails.tag.technicalSpecsJson?.capacidade)}
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-100 text-[11px] uppercase text-slate-700">
                          <tr>
                            <th className="px-4 py-2.5">Fase / Projeto</th>
                            <th className="px-4 py-2.5">Cap. Proj.</th>
                            <th className="px-4 py-2.5">Potência</th>
                            <th className="px-4 py-2.5">Larg. x Comp.</th>
                            <th className="px-4 py-2.5">Observação</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          <tr>
                            <td className="px-4 py-2.5 font-bold">Situação Atual</td>
                            <td className="px-4 py-2.5">{specVal(tagDetails.tag.technicalSpecsJson?.situacaoAtual?.capProj)}</td>
                            <td className="px-4 py-2.5 text-slate-400">—</td>
                            <td className="px-4 py-2.5 font-mono">{specVal(tagDetails.tag.technicalSpecsJson?.situacaoAtual?.largComp)}</td>
                            <td className="px-4 py-2.5 text-slate-400">—</td>
                          </tr>
                          <tr className="bg-sky-50/40">
                            <td className="px-4 py-2.5 font-bold text-[#002D6B]">Fase 21 MTPA</td>
                            <td className="px-4 py-2.5 font-semibold">{specVal(tagDetails.tag.technicalSpecsJson?.fase21Mtpa?.capProj)}</td>
                            <td className="px-4 py-2.5">{specVal(tagDetails.tag.technicalSpecsJson?.fase21Mtpa?.potencia)}</td>
                            <td className="px-4 py-2.5 font-mono">{specVal(tagDetails.tag.technicalSpecsJson?.fase21Mtpa?.largComp)}</td>
                            <td className="px-4 py-2.5">{specVal(tagDetails.tag.technicalSpecsJson?.fase21Mtpa?.observacao)}</td>
                          </tr>
                          <tr className="bg-cyan-50/50">
                            <td className="px-4 py-2.5 font-bold text-[#0891B2]">Fase 40 MTPA</td>
                            <td className="px-4 py-2.5 font-bold">{specVal(tagDetails.tag.technicalSpecsJson?.fase40Mtpa?.capProj)}</td>
                            <td className="px-4 py-2.5 font-semibold">{specVal(tagDetails.tag.technicalSpecsJson?.fase40Mtpa?.potencia)}</td>
                            <td className="px-4 py-2.5 font-mono font-semibold">{specVal(tagDetails.tag.technicalSpecsJson?.fase40Mtpa?.largComp)}</td>
                            <td className="px-4 py-2.5 font-semibold">{specVal(tagDetails.tag.technicalSpecsJson?.fase40Mtpa?.observacao)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* ==================== TAB 3: COMPONENTES IMA ==================== */}
                {activeTab === 'componentes' && (
                  <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold text-slate-900">
                        Componentes IMA Instalados em {tagDetails.tag.code} ({tagDetails.equipments.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() => setAddImaModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D6EFD] text-white text-xs font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Adicionar Componente IMA
                      </button>
                    </div>
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-100 text-slate-700 font-bold">
                          <tr>
                            <th className="px-4 py-2.5">Tipo</th>
                            <th className="px-4 py-2.5">Modelo</th>
                            <th className="px-4 py-2.5">Material</th>
                            <th className="px-4 py-2.5 text-center">Quantidade</th>
                            <th className="px-4 py-2.5">Posição</th>
                            <th className="px-4 py-2.5 text-right">Ações</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {tagDetails.equipments.map((eq) => (
                            <tr key={eq.id} className="hover:bg-slate-50">
                              <td className="px-4 py-3 font-bold flex items-center gap-2">
                                <Scraper3DIcon type={eq.equipmentType} size="sm" />
                                <button
                                  type="button"
                                  onClick={() => selectEquipmentInWorkspace(eq)}
                                  className="hover:text-[#0D6EFD] cursor-pointer"
                                >
                                  {eq.equipmentType}
                                </button>
                              </td>
                              <td className="px-4 py-3 font-mono font-bold text-[#002D6B]">{eq.model}</td>
                              <td className="px-4 py-3">{eq.bladeMaterial ?? '—'}</td>
                              <td className="px-4 py-3 text-center font-black">{eq.bladeQuantity}</td>
                              <td className="px-4 py-3 text-slate-600">{getScraperPositionLabel(eq)}</td>
                              <td className="px-4 py-3">
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => selectEquipmentInWorkspace(eq)}
                                    className="px-2.5 py-1 rounded bg-sky-50 text-[#0D6EFD] font-bold cursor-pointer"
                                  >
                                    Desempenho
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openSwapModal(eq)}
                                    className="px-2.5 py-1 rounded bg-orange-50 text-[#F96302] font-bold cursor-pointer"
                                  >
                                    Trocar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditEquipment(eq)}
                                    className="p-1.5 rounded border border-slate-300 text-slate-600 cursor-pointer"
                                  >
                                    <Wrench className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteEquipment(eq)}
                                    className="p-1.5 rounded border border-red-200 text-red-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* ==================== TAB 4: DOCUMENTAÇÃO ==================== */}
                {activeTab === 'documentacao' && (
                  <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Relatórios Técnicos & Documentos PDF — {tagDetails.tag.code} (
                      {tagDetails.reports?.length ?? 0})
                    </h3>
                    {!tagDetails.reports || tagDetails.reports.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                        Nenhum relatório PDF gerado ainda para esta TAG. Registre uma inspeção ou troca para gerar automaticamente o relatório técnico.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {tagDetails.reports.map((r) => (
                          <div key={r.id} className="py-3 flex items-center justify-between text-xs">
                            <div>
                              <div className="font-mono font-bold text-slate-900">{r.reportCode}</div>
                              <div className="text-slate-500">
                                {r.equipmentLabel} · {String(r.month).padStart(2, '0')}/{r.year} · Status:{' '}
                                <strong>{r.approvalStatus}</strong>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                downloadProtectedFile(`/api/reports/${r.id}/pdf`, `${r.reportCode}.pdf`)
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E355E] text-white font-bold cursor-pointer"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                              Baixar PDF
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* ==================== TAB 5: HISTÓRICO DE TROCAS & CICLOS ==================== */}
                {activeTab === 'historico' && (
                  <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-extrabold text-slate-900">
                          Histórico de Trocas & Ciclos de Vida — {tagDetails.tag.code}
                        </h3>
                        <p className="text-xs text-slate-500">
                          Acompanhamento completo de substituições preservando dias corridos e horas reais de operação.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openSwapModal()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Adicionar Nova Troca
                      </button>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-100 text-slate-700 font-bold">
                          <tr>
                            <th className="px-3.5 py-2.5">Ciclo</th>
                            <th className="px-3.5 py-2.5">Componente / Modelo</th>
                            <th className="px-3.5 py-2.5">Instalação</th>
                            <th className="px-3.5 py-2.5">Substituição</th>
                            <th className="px-3.5 py-2.5">Vida Útil (Horas)</th>
                            <th className="px-3.5 py-2.5">Motivo</th>
                            <th className="px-3.5 py-2.5">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {tagDetails.components
                            .filter((c) => !selectedEquipment || c.equipmentId === selectedEquipment.id)
                            .map((c) => (
                              <tr key={c.id} className="hover:bg-slate-50">
                                <td className="px-3.5 py-2.5 font-mono font-bold">#{c.cycleNumber}</td>
                                <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                                  {c.equipmentLabel} ({c.quantity}x)
                                </td>
                                <td className="px-3.5 py-2.5">
                                  {new Date(c.installedAt).toLocaleDateString('pt-BR')}
                                </td>
                                <td className="px-3.5 py-2.5">
                                  {c.removedAt
                                    ? new Date(c.removedAt).toLocaleDateString('pt-BR')
                                    : 'Em operação'}
                                </td>
                                <td className="px-3.5 py-2.5 font-bold text-[#0E355E]">
                                  {c.recordedOperatingHours
                                    ? `${c.recordedOperatingHours.toLocaleString('pt-BR')} h`
                                    : c.calendarDays
                                      ? `${c.calendarDays} dias`
                                      : '—'}
                                </td>
                                <td className="px-3.5 py-2.5">{c.failureMode ?? '—'}</td>
                                <td className="px-3.5 py-2.5">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                      c.status === 'ATIVO'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-slate-200 text-slate-700'
                                    }`}
                                  >
                                    {c.status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* ==================== TAB 6: INSPEÇÕES ==================== */}
                {activeTab === 'inspecoes' && (
                  <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold text-slate-900">
                        Histórico de Inspeções ({tagDetails.histories.inspections.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() => setInspModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D6EFD] text-white text-xs font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Registrar Inspeção
                      </button>
                    </div>
                    {tagDetails.histories.inspections.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                        Nenhuma inspeção lançada ainda.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {tagDetails.histories.inspections
                          .filter((i) => !selectedEquipment || i.equipmentId === selectedEquipment.id)
                          .map((insp) => (
                            <div
                              key={insp.id}
                              className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2"
                            >
                              <div>
                                <div className="font-bold text-slate-900">{insp.equipmentLabel}</div>
                                <div className="text-slate-600 mt-0.5">{insp.technicalNotes || 'Inspeção realizada.'}</div>
                                {insp.recommendations && (
                                  <div className="text-[#F96302] font-medium mt-0.5">
                                    Recomendação: {insp.recommendations}
                                  </div>
                                )}
                              </div>
                              <div className="text-right">
                                <div className="font-bold text-slate-900">
                                  {new Date(insp.startedAt).toLocaleDateString('pt-BR')}
                                </div>
                                <div className="text-emerald-700 font-bold">
                                  Condição: {insp.remainingConditionPercent ?? '-'}%
                                </div>
                              </div>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )}

                {/* ==================== TAB 7: ANÁLISE DE FALHA ==================== */}
                {activeTab === 'falhas' && (
                  <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Análise de Falhas, Alertas & Ocorrências — {tagDetails.tag.code}
                    </h3>
                    {(!tagDetails.alerts || tagDetails.alerts.length === 0) &&
                    tagDetails.histories.occurrences.length === 0 ? (
                      <div className="p-6 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-800 font-semibold flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        Nenhuma falha crítica ou alerta ativo identificado nos componentes desta TAG.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {(tagDetails.alerts ?? []).map((al) => (
                          <div key={al.id} className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs">
                            <div className="font-bold text-amber-900">
                              [{al.severity}] {al.title} — {al.equipmentLabel}
                            </div>
                            <div className="text-amber-800 mt-0.5">{al.message}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          ) : (
            /* CASE B: CLIENT / UNIT / AREA SELECTED -> TABLE OF TAGS & EQUIPMENTS */
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-5 py-4 bg-[#0E355E] text-white flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] uppercase text-sky-200 font-semibold">
                    {selection?.type === 'client'
                      ? 'Cliente Selecionado'
                      : selection?.type === 'unit'
                        ? 'Unidade Operacional Selecionada'
                        : 'Área Selecionada'}
                  </div>
                  <h2 className="text-base font-extrabold mt-0.5">
                    {selection?.type === 'client' && activeClient
                      ? activeClient.tradeName
                      : selection?.type === 'unit' && activeUnit
                        ? `${activeUnit.name} (${activeUnit.city}/${activeUnit.state})`
                        : activeArea
                          ? activeArea.name
                          : 'Selecione um ativo'}
                  </h2>
                </div>

                {selection?.type === 'client' && activeClient && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditClient(activeClient);
                      setEditClientForm({
                        legalName: activeClient.legalName,
                        tradeName: activeClient.tradeName,
                        segment: activeClient.segment ?? '',
                      });
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Editar Cliente
                  </button>
                )}
              </div>

              {selection?.type === 'client' && activeClient && (
                <div className="p-4 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                  {treeData.units
                    .filter((u) => u.clientId === activeClient.id)
                    .map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() =>
                          handleTreeSelect({ type: 'unit', clientId: activeClient.id, unitId: u.id })
                        }
                        className="p-3 rounded-xl bg-white border border-slate-200 hover:border-[#0D6EFD] text-left flex items-center justify-between transition cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Factory className="w-4 h-4 text-[#0E355E] shrink-0" />
                          <div className="truncate">
                            <div className="font-bold text-xs text-slate-900 truncate">{u.name}</div>
                            <div className="text-[10px] text-slate-500">
                              {u.city}/{u.state}
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] font-bold text-[#0D6EFD]">
                          {treeData.tags.filter((t) => t.unitId === u.id).length} TAGs
                        </span>
                      </button>
                    ))}
                </div>
              )}

              <div className="p-4 border-b border-slate-100 flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={panelSearch}
                    onChange={(e) => setPanelSearch(e.target.value)}
                    placeholder="Filtrar TAG ou transportador..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                {selection?.type === 'unit' && unitAreasList.length > 0 && (
                  <select
                    value={panelAreaFilter}
                    onChange={(e) => setPanelAreaFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                  >
                    <option value="">Todas as áreas ({unitAreasList.length})</option>
                    {unitAreasList.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-[11px] uppercase text-slate-600 sticky top-0">
                    <tr>
                      <th className="px-4 py-2.5">TAG</th>
                      <th className="px-4 py-2.5">Transportador / Equipamento</th>
                      <th className="px-4 py-2.5">Área</th>
                      <th className="px-4 py-2.5">Capacidade / Dimensão</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Abrir</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {panelTags.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                          Nenhuma TAG cadastrada neste nível.
                        </td>
                      </tr>
                    ) : (
                      panelTags.map((tag) => {
                        const specs = tag.technicalSpecsJson ?? {};
                        const cap =
                          specVal(specs.capacidade) !== '—'
                            ? specs.capacidade
                            : specVal(specs.fase40Mtpa?.capProj);
                        const dim =
                          specVal(specs.fase40Mtpa?.largComp) !== '—'
                            ? specs.fase40Mtpa?.largComp
                            : specs.situacaoAtual?.largComp;
                        return (
                          <tr
                            key={tag.id}
                            onClick={() =>
                              handleTreeSelect({
                                type: 'tag',
                                clientId: tag.clientId,
                                unitId: tag.unitId,
                                areaId: tag.areaId,
                                tagId: tag.id,
                              })
                            }
                            className="hover:bg-sky-50/60 cursor-pointer"
                          >
                            <td className="px-4 py-2.5 font-mono font-black text-[#0E355E]">{tag.code}</td>
                            <td className="px-4 py-2.5 font-semibold text-slate-900">{tag.conveyorName}</td>
                            <td className="px-4 py-2.5 text-slate-600">
                              {cleanAreaLabel(areaMap.get(tag.areaId)?.name)}
                            </td>
                            <td className="px-4 py-2.5">
                              <div>{specVal(cap)}</div>
                              <div className="text-[10px] font-mono text-slate-500">{specVal(dim)}</div>
                            </td>
                            <td className="px-4 py-2.5">
                              <StatusOperationalPill condition={tag.beltCondition} />
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <span className="text-[#0D6EFD] font-bold">Abrir →</span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ==================== MODAL: ADICIONAR NOVA TROCA ==================== */}
      {swapModalOpen && tagDetails && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleRegisterSwap}
            className="bg-white rounded-2xl max-w-xl w-full shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="px-6 py-4 bg-[#0E355E] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-[#F96302]" />
                <h3 className="font-bold text-sm">
                  Registrar Nova Troca — TAG {tagDetails.tag.code}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSwapModalOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Componente IMA *</label>
                  <select
                    required
                    value={swapForm.equipmentId}
                    onChange={(e) => setSwapForm({ ...swapForm, equipmentId: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  >
                    {tagDetails.equipments.map((eq) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.equipmentType} – {eq.model} ({eq.bladeQuantity}x)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Data da Substituição *</label>
                  <input
                    required
                    type="date"
                    value={swapForm.swapDate}
                    onChange={(e) => setSwapForm({ ...swapForm, swapDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Motivo *</label>
                  <select
                    value={swapForm.failureMode}
                    onChange={(e) => setSwapForm({ ...swapForm, failureMode: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  >
                    <option value="Programada">Programada</option>
                    <option value="Desgaste Normal">Desgaste Normal</option>
                    <option value="Abrasão Severa">Abrasão Severa</option>
                    <option value="Impacto / Rasgo">Impacto / Rasgo</option>
                    <option value="Desalinhamento">Desalinhamento</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Modelo Instalado *</label>
                  <input
                    required
                    value={swapForm.newModel}
                    onChange={(e) => setSwapForm({ ...swapForm, newModel: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Material</label>
                  <input
                    value={swapForm.newMaterial}
                    onChange={(e) => setSwapForm({ ...swapForm, newMaterial: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Quantidade</label>
                  <input
                    type="number"
                    min={1}
                    value={swapForm.newQuantity}
                    onChange={(e) => setSwapForm({ ...swapForm, newQuantity: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Vida Útil Obtida no Ciclo Anterior (h)
                  </label>
                  <input
                    type="number"
                    min={0}
                    placeholder="Ex: 1200"
                    value={swapForm.operatingHoursAchieved}
                    onChange={(e) =>
                      setSwapForm({ ...swapForm, operatingHoursAchieved: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <textarea
                rows={2}
                placeholder="Observações técnicas da substituição..."
                value={swapForm.technicalNotes}
                onChange={(e) => setSwapForm({ ...swapForm, technicalNotes: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSwapModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy === 'swap'}
                  className="px-4 py-2 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white font-bold cursor-pointer"
                >
                  {busy === 'swap' ? 'Salvando...' : 'Confirmar Substituição'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: REGISTRAR INSPEÇÃO RÁPIDA ==================== */}
      {inspModalOpen && tagDetails && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleRegisterQuickInspection}
            className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="px-6 py-4 bg-[#0E355E] text-white flex items-center justify-between">
              <h3 className="font-bold text-sm">Registrar Inspeção & Medição de Desgaste</h3>
              <button
                type="button"
                onClick={() => setInspModalOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Componente IMA</label>
                <select
                  value={inspForm.equipmentId}
                  onChange={(e) => setInspForm({ ...inspForm, equipmentId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                >
                  {tagDetails.equipments.map((eq) => (
                    <option key={eq.id} value={eq.id}>
                      {eq.equipmentType} – {eq.model}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Espessura Atual (mm)</label>
                  <input
                    type="number"
                    value={inspForm.thicknessMm}
                    onChange={(e) =>
                      setInspForm({
                        ...inspForm,
                        thicknessMm: e.target.value,
                        remainingPercent: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Horas Operadas (h)</label>
                  <input
                    type="number"
                    value={inspForm.operatingHours}
                    onChange={(e) => setInspForm({ ...inspForm, operatingHours: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Condição (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={inspForm.remainingPercent}
                    onChange={(e) => setInspForm({ ...inspForm, remainingPercent: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <textarea
                rows={2}
                placeholder="Observações da inspeção..."
                value={inspForm.technicalNotes}
                onChange={(e) => setInspForm({ ...inspForm, technicalNotes: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInspModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy === 'insp'}
                  className="px-4 py-2 rounded-lg bg-[#0D6EFD] text-white font-bold cursor-pointer"
                >
                  {busy === 'insp' ? 'Salvando...' : 'Salvar Inspeção'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: ADICIONAR COMPONENTE IMA ==================== */}
      {addImaModalOpen && tagDetails && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleQuickAddImaComponent}
            className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="px-6 py-4 bg-[#0E355E] text-white flex items-center justify-between">
              <h3 className="font-bold text-sm">
                Adicionar Componente IMA — TAG {tagDetails.tag.code}
              </h3>
              <button
                type="button"
                onClick={() => setAddImaModalOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tipo *</label>
                  <select
                    value={imaCompForm.equipmentType}
                    onChange={(e) => setImaCompForm({ ...imaCompForm, equipmentType: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  >
                    <option value="Raspador Primário">Raspador Primário</option>
                    <option value="Raspador Secundário">Raspador Secundário</option>
                    <option value="Raspador Terciário">Raspador Terciário</option>
                    <option value="Limpador (em V)">Limpador (em V)</option>
                    <option value="Limpador Diagonal">Limpador Diagonal</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Modelo (ex: PC10, PU12, V) *</label>
                  <input
                    required
                    value={imaCompForm.model}
                    onChange={(e) => setImaCompForm({ ...imaCompForm, model: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Quantidade *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={imaCompForm.quantity}
                    onChange={(e) => setImaCompForm({ ...imaCompForm, quantity: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Material</label>
                  <input
                    value={imaCompForm.bladeMaterial}
                    onChange={(e) => setImaCompForm({ ...imaCompForm, bladeMaterial: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <input
                placeholder="Posição / Observação (ex: Tambor de descarga)"
                value={imaCompForm.notes}
                onChange={(e) => setImaCompForm({ ...imaCompForm, notes: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddImaModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy === 'imaComp'}
                  className="px-4 py-2 rounded-lg bg-[#0D6EFD] text-white font-bold cursor-pointer"
                >
                  {busy === 'imaComp' ? 'Salvando...' : 'Adicionar Componente'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: EDITAR TAG ==================== */}
      {editTag && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveTagEdit}
            className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200"
          >
            <div className="px-6 py-4 bg-[#0E355E] text-white flex items-center justify-between sticky top-0">
              <h3 className="font-bold text-sm">Editar Transportador / TAG — {editTag.code}</h3>
              <button
                type="button"
                onClick={() => setEditTag(null)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">TAG</label>
                  <input
                    required
                    value={editTagForm.code}
                    onChange={(e) => setEditTagForm({ ...editTagForm, code: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Tipo</label>
                  <input
                    required
                    value={editTagForm.conveyorName}
                    onChange={(e) => setEditTagForm({ ...editTagForm, conveyorName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Status</label>
                  <select
                    value={editTagForm.beltCondition}
                    onChange={(e) => setEditTagForm({ ...editTagForm, beltCondition: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  >
                    {OPERATIONAL_CONDITIONS.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Largura (Polegadas)</label>
                  <input
                    value={editTagForm.larguraPolegadas}
                    onChange={(e) => setEditTagForm({ ...editTagForm, larguraPolegadas: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Comprimento (m)</label>
                  <input
                    value={editTagForm.conveyorLengthMeters}
                    onChange={(e) =>
                      setEditTagForm({ ...editTagForm, conveyorLengthMeters: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Carcaça</label>
                  <input
                    value={editTagForm.carcaca}
                    onChange={(e) => setEditTagForm({ ...editTagForm, carcaca: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Capacidade Nominal</label>
                  <input
                    value={editTagForm.capacidade}
                    onChange={(e) => setEditTagForm({ ...editTagForm, capacidade: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Velocidade (m/s)</label>
                  <input
                    value={editTagForm.beltSpeedMs}
                    onChange={(e) => setEditTagForm({ ...editTagForm, beltSpeedMs: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Operação Média (h/dia)</label>
                  <input
                    value={editTagForm.dailyOperatingHours}
                    onChange={(e) =>
                      setEditTagForm({ ...editTagForm, dailyOperatingHours: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditTag(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy === 'editTag'}
                  className="px-4 py-2 rounded-lg bg-[#0D6EFD] text-white font-bold cursor-pointer"
                >
                  {busy === 'editTag' ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: EDITAR COMPONENTE / EQUIPAMENTO ==================== */}
      {editEq && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEquipmentEdit}
            className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="px-6 py-4 bg-[#0E355E] text-white flex items-center justify-between">
              <h3 className="font-bold text-sm">
                Ficha Técnica — {editEq.equipmentType} ({editEq.model})
              </h3>
              <button
                type="button"
                onClick={() => setEditEq(null)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Modelo</label>
                <input
                  required
                  value={editEqForm.model}
                  onChange={(e) => setEditEqForm({ ...editEqForm, model: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Quantidade</label>
                <input
                  type="number"
                  min={1}
                  value={editEqForm.bladeQuantity}
                  onChange={(e) => setEditEqForm({ ...editEqForm, bladeQuantity: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Posição</label>
                <select
                  value={editEqForm.scraperPosition}
                  onChange={(e) => setEditEqForm({ ...editEqForm, scraperPosition: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                >
                  {SCRAPER_POSITIONS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Periodicidade Inspeção (dias)</label>
                <input
                  type="number"
                  min={1}
                  value={editEqForm.inspectionIntervalDays}
                  onChange={(e) =>
                    setEditEqForm({ ...editEqForm, inspectionIntervalDays: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-bold text-slate-600 mb-1">Posição / Observação</label>
                <input
                  value={editEqForm.notes}
                  onChange={(e) => setEditEqForm({ ...editEqForm, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="col-span-2 flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditEq(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 font-semibold cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  disabled={busy === 'editEq'}
                  className="px-4 py-2 rounded-lg bg-[#0D6EFD] text-white font-bold cursor-pointer"
                >
                  Salvar
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: EDITAR CLIENTE ==================== */}
      {editClient && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy('editClient');
              try {
                await apiFetch(`/api/clients/${editClient.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify(editClientForm),
                });
                setEditClient(null);
                await refreshTree();
                notify('Cliente atualizado.');
              } catch (ex) {
                notify(ex instanceof Error ? ex.message : 'Erro ao atualizar cliente.', true);
              } finally {
                setBusy(null);
              }
            }}
            className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="px-6 py-4 bg-[#0E355E] text-white flex items-center justify-between">
              <h3 className="font-bold text-sm">Editar Cliente</h3>
              <button
                type="button"
                onClick={() => setEditClient(null)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <input
                required
                placeholder="Nome Fantasia"
                value={editClientForm.tradeName}
                onChange={(e) => setEditClientForm({ ...editClientForm, tradeName: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
              <input
                required
                placeholder="Razão Social"
                value={editClientForm.legalName}
                onChange={(e) => setEditClientForm({ ...editClientForm, legalName: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditClient(null)}
                  className="px-3 py-2 rounded-lg border border-slate-300 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#0D6EFD] text-white font-bold cursor-pointer"
                >
                  Salvar
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: NOVO CADASTRO HIERÁRQUICO ==================== */}
      {createDrawerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200">
            <div className="px-6 py-4 bg-[#0E355E] text-white flex items-center justify-between sticky top-0">
              <h3 className="font-bold text-sm">
                Novo Cadastro na Árvore de Ativos (Cliente → Unidade → Área → TAG)
              </h3>
              <button
                type="button"
                onClick={() => setCreateDrawerOpen(false)}
                aria-label="Fechar modal"
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-5 text-xs">
              {/* Parent Cascade Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3.5 rounded-xl bg-slate-100 border border-slate-200">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">1. Cliente</label>
                  <select
                    value={selectedClient}
                    onChange={(e) => {
                      setSelectedClient(e.target.value);
                      setSelectedUnit('');
                      setSelectedArea('');
                    }}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="">Selecione...</option>
                    {treeData.clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.tradeName}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">2. Unidade</label>
                  <select
                    disabled={!selectedClient}
                    value={selectedUnit}
                    onChange={(e) => {
                      setSelectedUnit(e.target.value);
                      setSelectedArea('');
                    }}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white disabled:opacity-40"
                  >
                    <option value="">Selecione...</option>
                    {unitsForClient.map((u) => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">3. Área</label>
                  <select
                    disabled={!selectedUnit}
                    value={selectedArea}
                    onChange={(e) => setSelectedArea(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white disabled:opacity-40"
                  >
                    <option value="">Selecione...</option>
                    {areasForUnit.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <form onSubmit={handleCreateClient} className="p-4 rounded-xl border border-slate-200 space-y-2.5">
                  <div className="font-bold text-slate-900">1. Cadastrar Cliente</div>
                  <input required placeholder="Nome Fantasia (ex: CSN) *" value={clientForm.tradeName} onChange={(e) => setClientForm({ ...clientForm, tradeName: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300" />
                  <input required placeholder="Razão Social *" value={clientForm.legalName} onChange={(e) => setClientForm({ ...clientForm, legalName: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300" />
                  <input required placeholder="CNPJ (14 dígitos) *" value={clientForm.cnpj} onChange={(e) => setClientForm({ ...clientForm, cnpj: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300" />
                  <button type="submit" disabled={busy === 'client'} className="px-3.5 py-1.5 rounded-lg bg-[#0E355E] text-white font-bold cursor-pointer">
                    Salvar Cliente
                  </button>
                </form>

                <form onSubmit={handleCreateUnit} className="p-4 rounded-xl border border-slate-200 space-y-2.5">
                  <div className="font-bold text-slate-900">2. Cadastrar Unidade no Cliente</div>
                  <input required disabled={!selectedClient} placeholder="Nome (ex: Casa de Pedra) *" value={unitForm.name} onChange={(e) => setUnitForm({ ...unitForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 disabled:bg-slate-100" />
                  <div className="grid grid-cols-3 gap-2">
                    <input required disabled={!selectedClient} placeholder="Código *" value={unitForm.code} onChange={(e) => setUnitForm({ ...unitForm, code: e.target.value })} className="px-2.5 py-2 rounded-lg border border-slate-300 disabled:bg-slate-100" />
                    <input required disabled={!selectedClient} placeholder="Cidade *" value={unitForm.city} onChange={(e) => setUnitForm({ ...unitForm, city: e.target.value })} className="px-2.5 py-2 rounded-lg border border-slate-300 disabled:bg-slate-100" />
                    <select disabled={!selectedClient} value={unitForm.state} onChange={(e) => setUnitForm({ ...unitForm, state: e.target.value })} className="px-2 py-2 rounded-lg border border-slate-300 disabled:bg-slate-100">
                      {BRAZILIAN_STATES.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
                    </select>
                  </div>
                  <button type="submit" disabled={!selectedClient || busy === 'unit'} className="px-3.5 py-1.5 rounded-lg bg-[#0E355E] text-white font-bold disabled:opacity-40 cursor-pointer">
                    Salvar Unidade
                  </button>
                </form>

                <form onSubmit={handleCreateArea} className="p-4 rounded-xl border border-slate-200 space-y-2.5">
                  <div className="font-bold text-slate-900">3. Cadastrar Área na Unidade</div>
                  <input required disabled={!selectedUnit} placeholder="Nome da Área (ex: Britagem) *" value={areaForm.name} onChange={(e) => setAreaForm({ ...areaForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 disabled:bg-slate-100" />
                  <input required disabled={!selectedUnit} placeholder="Código (ex: AREA-24) *" value={areaForm.code} onChange={(e) => setAreaForm({ ...areaForm, code: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 disabled:bg-slate-100" />
                  <button type="submit" disabled={!selectedUnit || busy === 'area'} className="px-3.5 py-1.5 rounded-lg bg-[#0E355E] text-white font-bold disabled:opacity-40 cursor-pointer">
                    Salvar Área
                  </button>
                </form>

                <form onSubmit={handleCreateTag} className="p-4 rounded-xl border border-slate-200 space-y-2.5">
                  <div className="font-bold text-slate-900">4. Cadastrar TAG / Transportador na Área</div>
                  <div className="grid grid-cols-2 gap-2">
                    <input required disabled={!selectedArea} placeholder="TAG (ex: 24-4111) *" value={tagForm.code} onChange={(e) => setTagForm({ ...tagForm, code: e.target.value })} className="px-2.5 py-2 rounded-lg border border-slate-300 disabled:bg-slate-100" />
                    <input required disabled={!selectedArea} placeholder="Tipo *" value={tagForm.conveyorName} onChange={(e) => setTagForm({ ...tagForm, conveyorName: e.target.value })} className="px-2.5 py-2 rounded-lg border border-slate-300 disabled:bg-slate-100" />
                    <input disabled={!selectedArea} placeholder='Largura (54")' value={tagForm.larguraPolegadas} onChange={(e) => setTagForm({ ...tagForm, larguraPolegadas: e.target.value })} className="px-2.5 py-2 rounded-lg border border-slate-300 disabled:bg-slate-100" />
                    <input disabled={!selectedArea} placeholder="Comp. (m)" value={tagForm.conveyorLengthMeters} onChange={(e) => setTagForm({ ...tagForm, conveyorLengthMeters: e.target.value })} className="px-2.5 py-2 rounded-lg border border-slate-300 disabled:bg-slate-100" />
                    <input disabled={!selectedArea} placeholder="Carcaça (Lona)" value={tagForm.carcaca} onChange={(e) => setTagForm({ ...tagForm, carcaca: e.target.value })} className="px-2.5 py-2 rounded-lg border border-slate-300 disabled:bg-slate-100" />
                    <input disabled={!selectedArea} placeholder="Cap. (4.000 t/h)" value={tagForm.capacidade} onChange={(e) => setTagForm({ ...tagForm, capacidade: e.target.value })} className="px-2.5 py-2 rounded-lg border border-slate-300 disabled:bg-slate-100" />
                  </div>
                  <button type="submit" disabled={!selectedArea || busy === 'tag'} className="px-3.5 py-1.5 rounded-lg bg-[#0D6EFD] text-white font-bold disabled:opacity-40 cursor-pointer">
                    Salvar TAG
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

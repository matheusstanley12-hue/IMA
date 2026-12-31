'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  CloudOff,
  CloudUpload,
  Eraser,
  MapPin,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { apiFetch, getSession } from '@/lib/api';

interface FormFieldDef {
  key: string;
  label: string;
  type: string;
  required: boolean;
  options?: string[];
  unit?: string;
  conditionalOn?: {
    fieldKey: string;
    operator: 'eq' | 'neq' | 'gt' | 'lt' | 'in';
    value: string | number | boolean | string[];
  };
}

interface OfflineFormTemplate {
  id: string;
  code: string;
  name: string;
  activityType: string;
  activeVersion: number;
  fields: FormFieldDef[];
}

interface OfflineBundle {
  generatedAt: string;
  clients: Array<{ id: string; tradeName: string }>;
  units: Array<{ id: string; clientId: string; name: string }>;
  areas: Array<{ id: string; unitId: string; name: string }>;
  tags: Array<{ id: string; areaId: string; code: string; conveyorName: string }>;
  equipments: Array<{ id: string; tagId: string; manufacturer: string; model: string; bladeModel: string | null }>;
  forms?: OfflineFormTemplate[];
  workOrders?: Array<{
    id: string;
    orderNumber: string;
    clientWorkOrderRef?: string | null;
    clientId?: string;
    unitId?: string;
    areaId?: string;
    tagId?: string;
    activityType?: string;
    priority?: string;
    description: string;
    status: string;
    equipmentId: string | null;
  }>;
}

interface MediaAttachment {
  fileName: string;
  mimeType: string;
  category: 'PHOTO' | 'VIDEO' | 'ATTACHMENT';
  photoStage?: 'BEFORE' | 'AFTER' | 'SAFETY_DOC' | 'GENERAL';
  dataBase64: string;
}

interface QueuedActivity {
  clientUuid: string;
  workOrderId?: string | null;
  clientId: string;
  unitId: string;
  areaId: string;
  tagId: string;
  equipmentId: string;
  activityType: string;
  formTemplateId?: string | null;
  formVersion?: number | null;
  formResponses?: Record<string, unknown>;
  measurements?: Record<string, unknown>;
  startedAt: string;
  finishedAt: string;
  latitude: number | null;
  longitude: number | null;
  remainingConditionPercent: number | null;
  operatingHoursAtEvent: number | null;
  beltConditionObserved?: string | null;
  beltDamageNotes?: string | null;
  equipmentStatusObserved?: 'OPERANDO_OK' | 'COM_RESTRICAO' | 'PARALISADO' | null;
  statusReason?: string | null;
  consultantName?: string | null;
  executorsTeam?: string[];
  clientWorkOrderRef?: string | null;
  workOrderType?: string | null;
  wearMaterialDescription?: string | null;
  partQuantity?: number | null;
  wearPercent?: number | null;
  nextSwapDays?: number | null;
  areaResponsibleName?: string | null;
  technicalNotes: string;
  recommendations: string;
  signatureDataUrl: string;
  clientSignatureDataUrl?: string | null;
  media?: MediaAttachment[];
  bladeReplacement?: {
    failureMode: string;
    operatingHoursAchieved: number | null;
    newModel: string;
    newMaterial: string;
    newQuantity: number;
  };
  syncStatus: 'PENDING' | 'SYNCED' | 'ERROR';
  syncError?: string;
}

const BUNDLE_KEY = 'proflux_offline_bundle_v1';
const QUEUE_KEY = 'proflux_offline_queue_v1';

function isFieldVisible(field: FormFieldDef, responses: Record<string, unknown>): boolean {
  if (!field.conditionalOn) return true;
  const { fieldKey, operator, value } = field.conditionalOn;
  const current = responses[fieldKey];
  if (current === undefined || current === null || current === '') return false;
  switch (operator) {
    case 'eq':
      return String(current).toLowerCase() === String(value).toLowerCase();
    case 'neq':
      return String(current).toLowerCase() !== String(value).toLowerCase();
    case 'gt':
      return Number(current) > Number(value);
    case 'lt':
      return Number(current) < Number(value);
    case 'in':
      return Array.isArray(value)
        ? value.map((v) => String(v).toLowerCase()).includes(String(current).toLowerCase())
        : String(current).toLowerCase().includes(String(value).toLowerCase());
    default:
      return true;
  }
}

export default function CampoOfflinePage() {
  const router = useRouter();
  const [online, setOnline] = useState(true);
  const [bundle, setBundle] = useState<OfflineBundle | null>(null);
  const [queue, setQueue] = useState<QueuedActivity[]>([]);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<MediaAttachment[]>([]);
  const [formResponses, setFormResponses] = useState<Record<string, unknown>>({});
  const [startedAtIso, setStartedAtIso] = useState('');
  const [fieldWoModal, setFieldWoModal] = useState<{
    open: boolean;
    description: string;
    priority: string;
    clientWorkOrderRef: string;
    busy: boolean;
  }>({ open: false, description: '', priority: 'ALTA', clientWorkOrderRef: '', busy: false });
  const [provisionalOs, setProvisionalOs] = useState<{
    description: string;
    priority: string;
    clientWorkOrderRef: string;
  } | null>(null);

  useEffect(() => {
    setStartedAtIso(new Date().toISOString());
  }, []);

  // Interactive Signature Canvas
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [hasSignatureInk, setHasSignatureInk] = useState(false);
  const clientCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const clientDrawingRef = useRef(false);
  const [hasClientSigInk, setHasClientSigInk] = useState(false);

  const [form, setForm] = useState({
    workOrderId: '',
    clientId: '',
    unitId: '',
    areaId: '',
    tagId: '',
    equipmentId: '',
    activityType: 'INSPECAO',
    remainingConditionPercent: '75',
    operatingHoursAtEvent: '',
    beltConditionObserved: 'NORMAL',
    beltDamageNotes: '',
    equipmentStatusObserved: 'OPERANDO_OK' as 'OPERANDO_OK' | 'COM_RESTRICAO' | 'PARALISADO',
    statusReason: '',
    consultantName: '',
    executorsTeamText: '',
    clientWorkOrderRef: '',
    workOrderType: 'Programada',
    wearMaterialDescription: '',
    partQuantity: '1',
    nextSwapDays: '',
    areaResponsibleName: '',
    technicalNotes: '',
    recommendations: '',
    newBladeModel: '',
    newBladeMaterial: 'Poliuretano 90A',
    failureMode: 'Desgaste Normal',
    signedBy: '',
  });
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);

  const persistQueue = useCallback((next: QueuedActivity[]) => {
    setQueue(next);
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(next));
    } catch {
      setStatusMsg('Aviso: espaço local limitado — sincronize para liberar espaço de mídia.');
    }
  }, []);

  const downloadOfflineBundle = useCallback(async (silent = false) => {
    try {
      const b = await apiFetch<OfflineBundle>('/api/field/offline-bundle');
      setBundle(b);
      localStorage.setItem(BUNDLE_KEY, JSON.stringify(b));
      if (!silent) {
        setStatusMsg(
          `Base offline atualizada (${b.clients.length} clientes, ${b.equipments.length} equipamentos, ${b.forms?.length ?? 0} formulários).`
        );
      }
    } catch (e) {
      if (!silent) {
        setStatusMsg(e instanceof Error ? e.message : 'Sem conexão para atualizar base offline.');
      }
    }
  }, []);

  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace('/login');
      return;
    }
    setForm((prev) => ({ ...prev, signedBy: s.user.name }));
    setOnline(navigator.onLine);
    const savedBundle = localStorage.getItem(BUNDLE_KEY);
    if (savedBundle) {
      try {
        setBundle(JSON.parse(savedBundle));
      } catch {
        /* ignore */
      }
    }
    const savedQueue = localStorage.getItem(QUEUE_KEY);
    if (savedQueue) {
      try {
        setQueue(JSON.parse(savedQueue));
      } catch {
        /* ignore */
      }
    }

    if (navigator.onLine) {
      downloadOfflineBundle(true);
    }

    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [router, downloadOfflineBundle]);

  const activeTemplate = useMemo(() => {
    return (bundle?.forms ?? []).find((f) => f.activityType === form.activityType) ?? null;
  }, [bundle, form.activityType]);

  // Reset dynamic checklist responses when activity type changes
  useEffect(() => {
    setFormResponses({});
  }, [form.activityType]);

  const syncQueue = useCallback(async () => {
    const pending = queue.filter((q) => q.syncStatus !== 'SYNCED');
    if (pending.length === 0 || !navigator.onLine || syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const res = await apiFetch<{
        succeeded: number;
        failed: number;
        results: Array<{ clientUuid: string; ok: boolean; error?: string }>;
      }>('/api/activities/sync-batch', {
        method: 'POST',
        body: JSON.stringify({ activities: pending }),
      });

      const resultMap = new Map(res.results.map((r) => [r.clientUuid, r]));
      const nextQueue = queue.map((item) => {
        const r = resultMap.get(item.clientUuid);
        if (!r) return item;
        return r.ok
          ? { ...item, syncStatus: 'SYNCED' as const, syncError: undefined }
          : { ...item, syncStatus: 'ERROR' as const, syncError: r.error ?? 'Erro de sincronização' };
      });
      persistQueue(nextQueue);
      setStatusMsg(`Sincronização concluída: ${res.succeeded} enviados, ${res.failed} falhas.`);
      if (res.succeeded > 0) {
        downloadOfflineBundle(true);
      }
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Falha ao sincronizar fila offline.');
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [queue, persistQueue]);

  useEffect(() => {
    if (online && queue.some((q) => q.syncStatus === 'PENDING')) {
      syncQueue();
    }
  }, [online, queue, syncQueue]);

  // Periodic retry every 20s while online so temporary API hiccups recover automatically without losing any checklist
  useEffect(() => {
    const timer = setInterval(() => {
      if (navigator.onLine && queue.some((q) => q.syncStatus === 'PENDING') && !syncingRef.current) {
        syncQueue();
      }
    }, 20000);
    return () => clearInterval(timer);
  }, [queue, syncQueue]);

  // Signature Pad helpers
  const getCanvasPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleSigDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCanvasPos(e);
    ctx.strokeStyle = '#04132B';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    drawingRef.current = true;
    setHasSignatureInk(true);
  };

  const handleSigMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { x, y } = getCanvasPos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleSigUp = () => {
    drawingRef.current = false;
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasSignatureInk(false);
  };

  const getClientCanvasPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = clientCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleClientSigDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = clientCanvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getClientCanvasPos(e);
    ctx.strokeStyle = '#04132B';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    clientDrawingRef.current = true;
    setHasClientSigInk(true);
  };

  const handleClientSigMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!clientDrawingRef.current) return;
    const ctx = clientCanvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getClientCanvasPos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleClientSigUp = () => {
    clientDrawingRef.current = false;
  };

  const clearClientSignature = () => {
    const canvas = clientCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasClientSigInk(false);
  };

  const captureGeo = () => {
    if (!navigator.geolocation) {
      setStatusMsg('Geolocalização não suportada neste navegador.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setStatusMsg('Coordenadas GPS capturadas com sucesso.');
      },
      () => setStatusMsg('Permissão de geolocalização negada pelo dispositivo.')
    );
  };

  const handleMediaUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    stage: 'BEFORE' | 'AFTER' | 'SAFETY_DOC' | 'GENERAL' = 'GENERAL'
  ) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    const loaded: MediaAttachment[] = [];
    for (const file of files) {
      const base64 = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.readAsDataURL(file);
      });
      const isVideo = file.type.startsWith('video/');
      const isImage = file.type.startsWith('image/');
      loaded.push({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        category: isVideo ? 'VIDEO' : isImage ? 'PHOTO' : 'ATTACHMENT',
        photoStage: stage,
        dataBase64: base64,
      });
    }
    setAttachments((prev) => [...prev, ...loaded]);
    setStatusMsg(`${loaded.length} evidência(s) [${stage === 'BEFORE' ? 'Antes' : stage === 'AFTER' ? 'Depois' : stage === 'SAFETY_DOC' ? 'SMS' : 'Geral'}] anexada(s).`);
    e.target.value = '';
  };

  const handleOpenFieldWorkOrder = () => {
    if (!form.clientId || !form.unitId || !form.areaId || !form.tagId) {
      setStatusMsg('Selecione Cliente, Unidade, Área e TAG antes de abrir uma OS em campo.');
      return;
    }
    setFieldWoModal({
      open: true,
      description: form.statusReason || form.technicalNotes || '',
      priority: form.equipmentStatusObserved === 'PARALISADO' ? 'CRITICA' : 'ALTA',
      clientWorkOrderRef: form.clientWorkOrderRef || '',
      busy: false,
    });
  };

  const submitFieldWorkOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fieldWoModal.description.trim().length < 5) {
      setStatusMsg('Descreva a demanda com pelo menos 5 caracteres.');
      return;
    }
    setFieldWoModal((prev) => ({ ...prev, busy: true }));
    if (!online) {
      setProvisionalOs({
        description: fieldWoModal.description.trim(),
        priority: fieldWoModal.priority,
        clientWorkOrderRef: fieldWoModal.clientWorkOrderRef.trim(),
      });
      setForm((prev) => ({
        ...prev,
        workOrderId: '',
        clientWorkOrderRef: fieldWoModal.clientWorkOrderRef.trim() || prev.clientWorkOrderRef,
        statusReason: prev.statusReason || fieldWoModal.description.trim(),
      }));
      setFieldWoModal({ open: false, description: '', priority: 'ALTA', clientWorkOrderRef: '', busy: false });
      setStatusMsg('Modo offline: Nova OS reservada localmente — será aberta e vinculada automaticamente ao sincronizar!');
      return;
    }
    try {
      const wo = await apiFetch<{ id: string; orderNumber: string }>('/api/work-orders', {
        method: 'POST',
        body: JSON.stringify({
          clientId: form.clientId,
          unitId: form.unitId,
          areaId: form.areaId,
          tagId: form.tagId,
          equipmentId: form.equipmentId || null,
          priority: fieldWoModal.priority,
          activityType: form.activityType,
          clientWorkOrderRef: fieldWoModal.clientWorkOrderRef.trim() || null,
          description: fieldWoModal.description.trim(),
          openedFromField: true,
        }),
      });
      setProvisionalOs(null);
      setForm((prev) => ({
        ...prev,
        workOrderId: wo.id,
        clientWorkOrderRef: fieldWoModal.clientWorkOrderRef.trim() || prev.clientWorkOrderRef,
      }));
      setFieldWoModal({ open: false, description: '', priority: 'ALTA', clientWorkOrderRef: '', busy: false });
      setStatusMsg(`Ordem de serviço ${wo.orderNumber} aberta em campo e vinculada automaticamente a este checklist!`);
      downloadOfflineBundle(true);
    } catch (e) {
      setFieldWoModal((prev) => ({ ...prev, busy: false }));
      setStatusMsg(e instanceof Error ? e.message : 'Erro ao abrir OS em campo.');
    }
  };

  const applyLinkedWorkOrder = useCallback(
    (woId: string, sourceBundle?: OfflineBundle | null) => {
      if (!woId) {
        setForm((prev) => ({ ...prev, workOrderId: '' }));
        return;
      }
      const list = sourceBundle?.workOrders ?? bundle?.workOrders ?? [];
      const w = list.find((item) => item.id === woId);
      if (!w) {
        setForm((prev) => ({ ...prev, workOrderId: woId }));
        return;
      }
      setForm((prev) => ({
        ...prev,
        workOrderId: w.id,
        clientId: w.clientId || prev.clientId,
        unitId: w.unitId || prev.unitId,
        areaId: w.areaId || prev.areaId,
        tagId: w.tagId || prev.tagId,
        equipmentId: w.equipmentId || prev.equipmentId,
        activityType: w.activityType || prev.activityType,
        clientWorkOrderRef: w.clientWorkOrderRef || prev.clientWorkOrderRef,
      }));
      setStatusMsg(`OS ${w.orderNumber} vinculada — cliente, TAG e equipamento preenchidos automaticamente.`);
    },
    [bundle?.workOrders]
  );

  useEffect(() => {
    if (!bundle?.workOrders || form.workOrderId) return;
    if (typeof window === 'undefined') return;
    const qp = new URLSearchParams(window.location.search).get('workOrderId');
    if (qp) applyLinkedWorkOrder(qp, bundle);
  }, [bundle, form.workOrderId, applyLinkedWorkOrder]);

  const handleSaveActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.clientId || !form.unitId || !form.areaId || !form.tagId || !form.equipmentId) {
      setStatusMsg('Selecione Cliente, Unidade, Área, TAG e Equipamento antes de salvar.');
      return;
    }

    if (!form.workOrderId && !provisionalOs) {
      setStatusMsg('Obrigatório: selecione uma OS aberta ou clique em "Abrir OS em Campo" antes de registrar o serviço no histórico.');
      return;
    }

    // Validate required visible checklist fields
    const dynamicFields = (activeTemplate?.fields ?? []).filter(
      (f) => f.type !== 'PHOTO' && f.type !== 'SIGNATURE' && f.type !== 'ATTACHMENT'
    );
    const measurements: Record<string, unknown> = {};
    for (const field of dynamicFields) {
      if (!isFieldVisible(field, formResponses)) continue;
      const val = formResponses[field.key];
      if (field.required && (val === undefined || val === null || val === '' || (Array.isArray(val) && val.length === 0))) {
        setStatusMsg(`Preencha o campo obrigatório do checklist: "${field.label}".`);
        return;
      }
      if ((field.type === 'NUMBER' || field.type === 'PERCENTAGE') && val !== undefined && val !== '') {
        measurements[field.label] = field.unit ? `${val} ${field.unit}` : val;
        if (field.key === 'espessura_medida_mm' && Number.isFinite(Number(val))) {
          measurements.espessura_mm = Number(val);
        }
      }
    }

    // Export real PNG signature if drawn on canvas, otherwise text fallback
    let signatureDataUrl = form.signedBy ? `signed:${form.signedBy}` : '';
    if (hasSignatureInk && canvasRef.current) {
      signatureDataUrl = canvasRef.current.toDataURL('image/png');
    }
    const clientSignatureDataUrl =
      hasClientSigInk && clientCanvasRef.current ? clientCanvasRef.current.toDataURL('image/png') : null;

    const remTrim = form.remainingConditionPercent.trim();
    const remParsed = remTrim !== '' && Number.isFinite(Number(remTrim)) ? Number(remTrim) : null;
    const hrsTrim = form.operatingHoursAtEvent.trim();
    const hrsParsed = hrsTrim !== '' && Number.isFinite(Number(hrsTrim)) ? Number(hrsTrim) : null;

    const now = new Date();
    const newItem: QueuedActivity = {
      clientUuid: crypto.randomUUID(),
      workOrderId: form.workOrderId || null,
      clientId: form.clientId,
      unitId: form.unitId,
      areaId: form.areaId,
      tagId: form.tagId,
      equipmentId: form.equipmentId,
      activityType: form.activityType,
      formTemplateId: activeTemplate?.id ?? null,
      formVersion: activeTemplate?.activeVersion ?? null,
      formResponses,
      measurements,
      startedAt: startedAtIso || now.toISOString(),
      finishedAt: now.toISOString(),
      latitude: coords?.lat ?? null,
      longitude: coords?.lng ?? null,
      remainingConditionPercent: remParsed,
      operatingHoursAtEvent: hrsParsed,
      beltConditionObserved: form.beltConditionObserved || null,
      beltDamageNotes: form.beltDamageNotes || null,
      equipmentStatusObserved: form.equipmentStatusObserved || null,
      statusReason: form.statusReason.trim() || provisionalOs?.description || null,
      consultantName: form.consultantName.trim() || null,
      executorsTeam: form.executorsTeamText
        ? form.executorsTeamText.split(',').map((s) => s.trim()).filter(Boolean)
        : form.signedBy.trim() ? [form.signedBy.trim()] : [],
      clientWorkOrderRef: form.clientWorkOrderRef.trim() || null,
      workOrderType: form.workOrderType || null,
      wearMaterialDescription: form.wearMaterialDescription.trim() || null,
      partQuantity: Number(form.partQuantity) >= 1 ? Math.round(Number(form.partQuantity)) : null,
      wearPercent: remParsed !== null ? Math.max(0, Math.min(100, Math.round(100 - remParsed))) : null,
      nextSwapDays: Number(form.nextSwapDays) >= 1 ? Math.round(Number(form.nextSwapDays)) : null,
      areaResponsibleName: form.areaResponsibleName.trim() || null,
      technicalNotes: form.technicalNotes,
      recommendations: form.recommendations,
      signatureDataUrl,
      clientSignatureDataUrl,
      media: attachments.length > 0 ? attachments : undefined,
      bladeReplacement:
        form.activityType === 'SUBSTITUICAO_LAMINA' || form.activityType === 'TROCA_COMPONENTE'
          ? {
              failureMode: form.failureMode,
              operatingHoursAchieved: hrsParsed,
              newModel: form.newBladeModel || 'LAM-IMA-PADRAO',
              newMaterial: form.newBladeMaterial,
              newQuantity: 1,
            }
          : undefined,
      syncStatus: 'PENDING',
    };

    const updated = [newItem, ...queue];
    persistQueue(updated);
    setForm({
      ...form,
      workOrderId: '',
      statusReason: '',
      equipmentStatusObserved: 'OPERANDO_OK',
      clientWorkOrderRef: '',
      wearMaterialDescription: '',
      partQuantity: '1',
      nextSwapDays: '',
      technicalNotes: '',
      recommendations: '',
    });
    setFormResponses({});
    setProvisionalOs(null);
    setAttachments([]);
    clearSignature();
    clearClientSignature();
    setStartedAtIso(new Date().toISOString());
    setStatusMsg(
      online
        ? 'Atividade salva localmente e enviada para sincronização automática.'
        : 'Modo OFFLINE: atividade gravada com segurança na fila local.'
    );
  };

  const clearSyncedQueue = () => {
    const remaining = queue.filter((q) => q.syncStatus !== 'SYNCED');
    persistQueue(remaining);
    setStatusMsg('Registros já sincronizados foram limpos do histórico local.');
  };

  const retryFailedItems = () => {
    const updated = queue.map((q) =>
      q.syncStatus === 'ERROR' ? { ...q, syncStatus: 'PENDING' as const, syncError: undefined } : q
    );
    persistQueue(updated);
  };

  const units = (bundle?.units ?? []).filter((u) => u.clientId === form.clientId);
  const areas = (bundle?.areas ?? []).filter((a) => a.unitId === form.unitId);
  const tags = (bundle?.tags ?? []).filter((t) => t.areaId === form.areaId);
  const eqs = (bundle?.equipments ?? []).filter((e) => e.tagId === form.tagId);
  const pendingCount = queue.filter((q) => q.syncStatus !== 'SYNCED').length;
  const syncedCount = queue.filter((q) => q.syncStatus === 'SYNCED').length;
  const errorCount = queue.filter((q) => q.syncStatus === 'ERROR').length;

  const dynamicFields = (activeTemplate?.fields ?? []).filter(
    (f) => f.type !== 'PHOTO' && f.type !== 'SIGNATURE' && f.type !== 'ATTACHMENT'
  );

  return (
    <div className="min-h-screen bg-[#04132B] text-slate-100 pb-12">
      <header className="bg-[#04132B] border-b border-slate-800 px-4 py-3.5 flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <Link href="/app" className="text-slate-400 hover:text-white flex items-center gap-1 text-xs font-semibold">
            <ArrowLeft className="w-4 h-4" />
            Voltar
          </Link>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo-ima.png"
            alt="IMA Equipamentos Industriais"
            className="h-7 w-auto object-contain select-none hidden sm:block shrink-0"
          />
          <div>
            <div className="text-sm font-bold">APP CAMPO OFFLINE</div>
            <div className="text-[11px] text-slate-400">
              Execução Industrial com Checklist Versionado, Assinatura e Auto-Sync
            </div>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold ${
            online ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'
          }`}
        >
          {online ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
          {online ? 'ONLINE' : 'OFFLINE'}
        </span>
      </header>

      <main className="max-w-2xl mx-auto p-4 space-y-5">
        {/* Sync Controls */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-300">
            <div>
              Base local:{' '}
              <strong>
                {bundle
                  ? `${bundle.clients.length} cliente(s), ${bundle.equipments.length} equipamento(s), ${bundle.forms?.length ?? 0} formulários`
                  : 'Carregando...'}
              </strong>
            </div>
            <div>
              Fila pendente: <strong className="text-[#F96302]">{pendingCount} registro(s)</strong>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href="/downloads/ima-campo.apk"
              download="IMA-Campo-v1.0.apk"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white text-xs font-bold transition"
            >
              Baixar APK Android
            </a>
            <button
              type="button"
              onClick={() => downloadOfflineBundle(false)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Atualizar Base
            </button>
            <button
              type="button"
              disabled={syncing || pendingCount === 0}
              onClick={syncQueue}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F96302] text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              {syncing ? 'Sincronizando...' : `Sincronizar (${pendingCount})`}
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="p-3 rounded-lg bg-sky-950 border border-sky-700 text-sky-200 text-xs">
            {statusMsg}
          </div>
        )}

        {/* Activity Form */}
        <form onSubmit={handleSaveActivity} className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#F96302] uppercase tracking-wider">
                Iniciar Atividade de Campo
              </h2>
              <div className="text-[11px] text-slate-400">
                Início registrado: {startedAtIso ? new Date(startedAtIso).toLocaleTimeString('pt-BR') : '--:--:--'}
              </div>
            </div>
            <button
              type="button"
              onClick={handleOpenFieldWorkOrder}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#2B7FFF]/20 text-[#60A5FA] hover:bg-[#2B7FFF]/30 text-xs font-semibold cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5" />
              Abrir OS em Campo
            </button>
          </div>

          {bundle && bundle.equipments.length === 0 && (
            <div className="p-3 rounded-lg bg-amber-950/60 border border-amber-700/60 text-amber-200 text-xs">
              Nenhum equipamento cadastrado ainda. Cadastre um cliente, unidade, área, TAG e equipamento em{' '}
              <Link href="/app/cadastros" className="underline font-bold">Cadastros & Ativos</Link> e volte aqui.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              required
              value={form.activityType}
              onChange={(e) => setForm({ ...form, activityType: e.target.value })}
              className="px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-sm"
            >
              <option value="INSPECAO">Inspeção de Raspador</option>
              <option value="INSTALACAO_RASPADOR">Instalação de Raspador</option>
              <option value="INSTALACAO_EQUIPAMENTO">Instalação de Outro Equipamento</option>
              <option value="SUBSTITUICAO_LAMINA">Substituição de Lâminas</option>
              <option value="TROCA_COMPONENTE">Troca de Componentes</option>
              <option value="REGISTRO_OCORRENCIA">Registro de Ocorrência</option>
              <option value="OUTRA">Outra Atividade</option>
            </select>

            <select
              required
              value={form.clientId}
              onChange={(e) =>
                setForm({ ...form, clientId: e.target.value, unitId: '', areaId: '', tagId: '', equipmentId: '' })
              }
              className="px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-sm"
            >
              <option value="">1. Cliente</option>
              {(bundle?.clients ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.tradeName}</option>
              ))}
            </select>

            <select
              required
              disabled={!form.clientId}
              value={form.unitId}
              onChange={(e) =>
                setForm({ ...form, unitId: e.target.value, areaId: '', tagId: '', equipmentId: '' })
              }
              className="px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-sm disabled:opacity-40"
            >
              <option value="">2. Unidade</option>
              {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>

            <select
              required
              disabled={!form.unitId}
              value={form.areaId}
              onChange={(e) =>
                setForm({ ...form, areaId: e.target.value, tagId: '', equipmentId: '' })
              }
              className="px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-sm disabled:opacity-40"
            >
              <option value="">3. Área</option>
              {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>

            <select
              required
              disabled={!form.areaId}
              value={form.tagId}
              onChange={(e) => setForm({ ...form, tagId: e.target.value, equipmentId: '' })}
              className="px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-sm disabled:opacity-40"
            >
              <option value="">4. TAG</option>
              {tags.map((t) => <option key={t.id} value={t.id}>{t.code} — {t.conveyorName}</option>)}
            </select>

            <select
              required
              disabled={!form.tagId}
              value={form.equipmentId}
              onChange={(e) => setForm({ ...form, equipmentId: e.target.value })}
              className="px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-sm disabled:opacity-40"
            >
              <option value="">5. Equipamento</option>
              {eqs.map((eq) => (
                <option key={eq.id} value={eq.id}>{eq.manufacturer} {eq.model}</option>
              ))}
            </select>
          </div>

          {/* Status Operacional p/ Mapa de Operação */}
          <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
            <label className="block text-xs font-bold text-slate-200 uppercase">
              Situação Operacional (alimenta o Mapa de Operação) *
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { val: 'OPERANDO_OK' as const, label: '🟢 Operando OK', cls: 'bg-emerald-600 border-emerald-400 text-white' },
                { val: 'COM_RESTRICAO' as const, label: '🟡 Com Restrição', cls: 'bg-amber-500 border-amber-300 text-slate-950' },
                { val: 'PARALISADO' as const, label: '🔴 Paralisado', cls: 'bg-red-600 border-red-400 text-white' },
              ].map((st) => (
                <button
                  key={st.val}
                  type="button"
                  onClick={() => setForm({ ...form, equipmentStatusObserved: st.val })}
                  className={`px-2 py-2.5 rounded-lg border text-xs font-bold transition cursor-pointer ${
                    form.equipmentStatusObserved === st.val
                      ? st.cls
                      : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
            {(form.equipmentStatusObserved === 'COM_RESTRICAO' ||
              form.equipmentStatusObserved === 'PARALISADO') && (
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Motivo da {form.equipmentStatusObserved === 'PARALISADO' ? 'Paralisação' : 'Restrição'} *
                </label>
                <input
                  required
                  value={form.statusReason}
                  onChange={(e) => setForm({ ...form, statusReason: e.target.value })}
                  placeholder="Ex: Lâmina quebrada, desgaste severo, falta de peça, emenda danificada..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Condição Remanescente (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={form.remainingConditionPercent}
                onChange={(e) => setForm({ ...form, remainingConditionPercent: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Horas Reais de Operação (horímetro)
              </label>
              <input
                type="number"
                min={0}
                value={form.operatingHoursAtEvent}
                onChange={(e) => setForm({ ...form, operatingHoursAtEvent: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm"
              />
            </div>
          </div>

          {/* Dynamic Versioned Checklist from Admin Templates */}
          {activeTemplate && dynamicFields.length > 0 && (
            <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#38BDF8] uppercase">
                  Checklist Padronizado: {activeTemplate.name}
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                  {activeTemplate.code} v{activeTemplate.activeVersion}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {dynamicFields.map((field) => {
                  if (!isFieldVisible(field, formResponses)) return null;
                  const val = formResponses[field.key];
                  return (
                    <div key={field.key} className={field.type === 'TEXTAREA' || field.type === 'MULTI_SELECT' ? 'sm:col-span-2' : ''}>
                      <label className="block text-xs text-slate-300 mb-1">
                        {field.label} {field.unit ? `(${field.unit})` : ''}
                        {field.required && <span className="text-[#F96302] ml-0.5">*</span>}
                      </label>
                      {field.type === 'TEXTAREA' ? (
                        <textarea
                          rows={2}
                          required={field.required}
                          value={String(val ?? '')}
                          onChange={(e) => setFormResponses((prev) => ({ ...prev, [field.key]: e.target.value }))}
                          className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                        />
                      ) : field.type === 'NUMBER' || field.type === 'PERCENTAGE' ? (
                        <input
                          type="number"
                          step="any"
                          required={field.required}
                          min={field.type === 'PERCENTAGE' ? 0 : undefined}
                          max={field.type === 'PERCENTAGE' ? 100 : undefined}
                          value={String(val ?? '')}
                          onChange={(e) =>
                            setFormResponses((prev) => ({
                              ...prev,
                              [field.key]: e.target.value === '' ? '' : Number(e.target.value),
                            }))
                          }
                          className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                        />
                      ) : field.type === 'BOOLEAN' ? (
                        <select
                          required={field.required}
                          value={val === undefined ? '' : String(val)}
                          onChange={(e) =>
                            setFormResponses((prev) => ({
                              ...prev,
                              [field.key]: e.target.value === '' ? '' : e.target.value === 'true',
                            }))
                          }
                          className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                        >
                          <option value="">Selecione...</option>
                          <option value="true">Sim</option>
                          <option value="false">Não</option>
                        </select>
                      ) : field.type === 'DATE' ? (
                        <input
                          type="date"
                          required={field.required}
                          value={String(val ?? '')}
                          onChange={(e) => setFormResponses((prev) => ({ ...prev, [field.key]: e.target.value }))}
                          className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                        />
                      ) : field.type === 'SINGLE_SELECT' || field.type === 'SELECT_LIST' ? (
                        <select
                          required={field.required}
                          value={String(val ?? '')}
                          onChange={(e) => setFormResponses((prev) => ({ ...prev, [field.key]: e.target.value }))}
                          className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                        >
                          <option value="">Selecione uma opção...</option>
                          {(field.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      ) : field.type === 'MULTI_SELECT' ? (
                        <div className="flex flex-wrap gap-2">
                          {(field.options ?? []).map((opt) => {
                            const selected = Array.isArray(val) ? val.includes(opt) : false;
                            return (
                              <label
                                key={opt}
                                className={`px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer ${
                                  selected
                                    ? 'bg-[#2B7FFF]/20 border-[#2B7FFF] text-white'
                                    : 'bg-slate-800 border-slate-700 text-slate-300'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  className="mr-1.5"
                                  checked={selected}
                                  onChange={(e) => {
                                    const cur = Array.isArray(val) ? [...val] : [];
                                    const next = e.target.checked
                                      ? [...cur, opt]
                                      : cur.filter((x) => x !== opt);
                                    setFormResponses((prev) => ({ ...prev, [field.key]: next }));
                                  }}
                                />
                                {opt}
                              </label>
                            );
                          })}
                        </div>
                      ) : (
                        <input
                          type="text"
                          required={field.required}
                          value={String(val ?? '')}
                          onChange={(e) => setFormResponses((prev) => ({ ...prev, [field.key]: e.target.value }))}
                          className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {form.activityType === 'SUBSTITUICAO_LAMINA' && (
            <div className="p-3 rounded-lg bg-slate-800/70 border border-orange-500/40 space-y-2">
              <div className="text-xs font-bold text-[#F96302]">
                Encerramento de Ciclo & Nova Lâmina
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  required
                  placeholder="Modelo Nova Lâmina *"
                  value={form.newBladeModel}
                  onChange={(e) => setForm({ ...form, newBladeModel: e.target.value })}
                  className="px-3 py-2 rounded bg-slate-900 border border-slate-700 text-xs"
                />
                <input
                  placeholder="Material Nova Lâmina"
                  value={form.newBladeMaterial}
                  onChange={(e) => setForm({ ...form, newBladeMaterial: e.target.value })}
                  className="px-3 py-2 rounded bg-slate-900 border border-slate-700 text-xs"
                />
                <input
                  placeholder="Motivo / Modo de Falha"
                  value={form.failureMode}
                  onChange={(e) => setForm({ ...form, failureMode: e.target.value })}
                  className="px-3 py-2 rounded bg-slate-900 border border-slate-700 text-xs"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Condição da Correia Transportadora
              </label>
              <select
                value={form.beltConditionObserved}
                onChange={(e) => setForm({ ...form, beltConditionObserved: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm"
              >
                <option value="NORMAL">Normal / Íntegra</option>
                <option value="ATENCAO">Atenção / Desgaste Superficial</option>
                <option value="CRITICO">Crítica / Cortes ou Emenda Danificada</option>
                <option value="PARADO">Equipamento Parado</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-amber-300 mb-1">
                Ordem de Serviço * (obrigatória para histórico)
              </label>
              <select
                value={form.workOrderId}
                onChange={(e) => {
                  setProvisionalOs(null);
                  applyLinkedWorkOrder(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-amber-500/60 text-sm"
              >
                <option value="">— Selecione uma OS aberta ou clique em &quot;Abrir OS em Campo&quot; —</option>
                {(bundle?.workOrders ?? [])
                  .filter((w) => w.status !== 'CONCLUIDA' && w.status !== 'CANCELADA')
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.orderNumber} — {w.description.slice(0, 32)}
                    </option>
                  ))}
              </select>
              {form.workOrderId ? (
                <div className="text-[11px] text-emerald-400 font-semibold mt-1">
                  ✓ OS vinculada — será concluída automaticamente ao finalizar este serviço.
                </div>
              ) : provisionalOs ? (
                <div className="text-[11px] text-amber-300 font-semibold mt-1">
                  ⏳ Nova OS offline reservada (&quot;{provisionalOs.description.slice(0, 40)}&quot;) — será aberta ao sincronizar.
                </div>
              ) : (
                <div className="text-[11px] text-slate-400 mt-1">
                  Todo serviço exige uma OS vinculada ou aberta pelo executante para manter o histórico completo.
                </div>
              )}
            </div>
          </div>

          {form.beltConditionObserved !== 'NORMAL' && (
            <input
              placeholder="Descreva danos preexistentes na correia..."
              value={form.beltDamageNotes}
              onChange={(e) => setForm({ ...form, beltDamageNotes: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-amber-600/50 text-sm"
            />
          )}

          <textarea
            rows={2}
            placeholder="Observações técnicas de campo..."
            value={form.technicalNotes}
            onChange={(e) => setForm({ ...form, technicalNotes: e.target.value })}
            className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm"
          />

          <textarea
            rows={2}
            placeholder="Recomendações técnicas..."
            value={form.recommendations}
            onChange={(e) => setForm({ ...form, recommendations: e.target.value })}
            className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm"
          />

          {/* Dados da OM e Equipe (Padrão Relatório Diário IMA) */}
          <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2.5">
            <div className="text-[11px] font-bold text-[#38BDF8] uppercase">
              Identificação do Serviço &amp; Equipe
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                placeholder="Consultor responsável"
                value={form.consultantName}
                onChange={(e) => setForm({ ...form, consultantName: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
              />
              <input
                placeholder="Equipe executante (separar por vírgula)"
                value={form.executorsTeamText}
                onChange={(e) => setForm({ ...form, executorsTeamText: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
              />
              <input
                placeholder="Nº da OM (cliente)"
                value={form.clientWorkOrderRef}
                onChange={(e) => setForm({ ...form, clientWorkOrderRef: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
              />
              <select
                value={form.workOrderType}
                onChange={(e) => setForm({ ...form, workOrderType: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
              >
                <option value="Programada">OM: Programada</option>
                <option value="Corretiva">OM: Corretiva</option>
                <option value="Emergencial">OM: Emergencial</option>
                <option value="Preditiva">OM: Preditiva</option>
              </select>
              <input
                placeholder="Material de desgaste (ex: Guias de Vedação)"
                value={form.wearMaterialDescription}
                onChange={(e) => setForm({ ...form, wearMaterialDescription: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={1}
                  placeholder="Qtd. peças"
                  value={form.partQuantity}
                  onChange={(e) => setForm({ ...form, partQuantity: e.target.value })}
                  className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                />
                <input
                  type="number"
                  min={1}
                  placeholder="Próx. troca (dias)"
                  value={form.nextSwapDays}
                  onChange={(e) => setForm({ ...form, nextSwapDays: e.target.value })}
                  className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                />
              </div>
            </div>
            <input
              placeholder="Responsável da área (cliente)"
              value={form.areaResponsibleName}
              onChange={(e) => setForm({ ...form, areaResponsibleName: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
            />
          </div>

          {/* GPS + Photo/Video Attachments by Stage (ANTES / DEPOIS / SMS) */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={captureGeo}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5 text-[#F96302]" />
                {coords ? `GPS: ${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}` : 'Capturar GPS'}
              </button>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 border border-sky-700/60 text-xs cursor-pointer">
                <Camera className="w-3.5 h-3.5 text-[#38BDF8]" />
                Antes ({attachments.filter((a) => a.photoStage === 'BEFORE').length})
                <input type="file" accept="image/*" multiple onChange={(e) => handleMediaUpload(e, 'BEFORE')} className="hidden" />
              </label>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 border border-emerald-700/60 text-xs cursor-pointer">
                <Camera className="w-3.5 h-3.5 text-emerald-400" />
                Depois ({attachments.filter((a) => a.photoStage === 'AFTER').length})
                <input type="file" accept="image/*" multiple onChange={(e) => handleMediaUpload(e, 'AFTER')} className="hidden" />
              </label>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 border border-amber-700/60 text-xs cursor-pointer">
                <Camera className="w-3.5 h-3.5 text-amber-400" />
                SMS/Docs ({attachments.filter((a) => a.photoStage === 'SAFETY_DOC').length})
                <input type="file" accept="image/*,application/pdf" multiple onChange={(e) => handleMediaUpload(e, 'SAFETY_DOC')} className="hidden" />
              </label>
              <input
                required
                placeholder="Nome do Executante *"
                value={form.signedBy}
                onChange={(e) => setForm({ ...form, signedBy: e.target.value })}
                className="flex-1 min-w-[160px] px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
              />
            </div>

            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {attachments.map((att, idx) => (
                  <div
                    key={`${att.fileName}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-[11px]"
                  >
                    <span className="truncate max-w-[180px]">
                      [{att.photoStage === 'BEFORE' ? 'ANTES' : att.photoStage === 'AFTER' ? 'DEPOIS' : att.photoStage === 'SAFETY_DOC' ? 'SMS' : att.category}] {att.fileName}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-red-400 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Real Interactive Drawn Signature Canvas */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-semibold">
                Assinatura Digital do Executante (desenhe no quadro — incluída no PDF)
              </span>
              <button
                type="button"
                onClick={clearSignature}
                className="inline-flex items-center gap-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" />
                Limpar
              </button>
            </div>
            <canvas
              ref={canvasRef}
              width={560}
              height={120}
              onPointerDown={handleSigDown}
              onPointerMove={handleSigMove}
              onPointerUp={handleSigUp}
              onPointerLeave={handleSigUp}
              className="w-full h-28 rounded-lg bg-white border border-slate-600 touch-none cursor-crosshair"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-semibold">
                Assinatura do Responsável da Área / Cliente (opcional — incluída no PDF)
              </span>
              <button
                type="button"
                onClick={clearClientSignature}
                className="inline-flex items-center gap-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" />
                Limpar
              </button>
            </div>
            <canvas
              ref={clientCanvasRef}
              width={560}
              height={120}
              onPointerDown={handleClientSigDown}
              onPointerMove={handleClientSigMove}
              onPointerUp={handleClientSigUp}
              onPointerLeave={handleClientSigUp}
              className="w-full h-28 rounded-lg bg-white border border-slate-600 touch-none cursor-crosshair"
            />
          </div>

          <button
            type="submit"
            className="w-full py-3 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white font-bold text-sm cursor-pointer"
          >
            Finalizar e Salvar Atividade {online ? '(Auto-Sync)' : '(Fila Offline)'}
          </button>
        </form>

        {/* Sync Queue List */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase text-slate-400">
              Histórico Local & Fila de Sincronização ({queue.length})
            </h3>
            <div className="flex items-center gap-2">
              {errorCount > 0 && (
                <button
                  type="button"
                  onClick={retryFailedItems}
                  className="text-[11px] px-2.5 py-1 rounded bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 font-semibold cursor-pointer"
                >
                  Reenviar Falhas ({errorCount})
                </button>
              )}
              {syncedCount > 0 && (
                <button
                  type="button"
                  onClick={clearSyncedQueue}
                  className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Limpar Sincronizados ({syncedCount})
                </button>
              )}
            </div>
          </div>
          {queue.length === 0 ? (
            <p className="text-xs text-slate-500">Nenhuma atividade registrada neste dispositivo.</p>
          ) : (
            queue.map((q) => (
              <div
                key={q.clientUuid}
                className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-bold text-slate-200">{q.activityType}</div>
                  <div className="text-slate-400">
                    {new Date(q.finishedAt).toLocaleString('pt-BR')} — Reman.: {q.remainingConditionPercent ?? '-'}%
                    {q.media && q.media.length > 0 ? ` · ${q.media.length} anexo(s)` : ''}
                  </div>
                  {q.syncError && <div className="text-red-400 mt-1">{q.syncError}</div>}
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold ${
                    q.syncStatus === 'SYNCED'
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : q.syncStatus === 'ERROR'
                        ? 'bg-red-500/20 text-red-400'
                        : 'bg-amber-500/20 text-amber-400'
                  }`}
                >
                  {q.syncStatus === 'SYNCED' ? (
                    <CheckCircle2 className="w-3 h-3" />
                  ) : (
                    <CloudOff className="w-3 h-3" />
                  )}
                  {q.syncStatus}
                </span>
              </div>
            ))
          )}
        </div>
      </main>

      {fieldWoModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <form
            onSubmit={submitFieldWorkOrder}
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl text-slate-100"
          >
            <div className="px-4 py-3 bg-[#0B325B] flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm">
                <Wrench className="w-4 h-4 text-[#F96302]" />
                <span>Abrir Ordem de Serviço em Campo</span>
              </div>
              <button
                type="button"
                onClick={() => setFieldWoModal((prev) => ({ ...prev, open: false }))}
                className="text-slate-300 hover:text-white cursor-pointer text-sm font-bold"
              >
                ✕
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Descrição da demanda *</label>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  value={fieldWoModal.description}
                  onChange={(e) => setFieldWoModal({ ...fieldWoModal, description: e.target.value })}
                  placeholder="Descreva a falha, necessidade de troca ou intervenção identificada..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Prioridade</label>
                  <select
                    value={fieldWoModal.priority}
                    onChange={(e) => setFieldWoModal({ ...fieldWoModal, priority: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                  >
                    <option value="BAIXA">Baixa</option>
                    <option value="MEDIA">Média</option>
                    <option value="ALTA">Alta</option>
                    <option value="CRITICA">Crítica</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">OM Cliente (opcional)</label>
                  <input
                    value={fieldWoModal.clientWorkOrderRef}
                    onChange={(e) => setFieldWoModal({ ...fieldWoModal, clientWorkOrderRef: e.target.value })}
                    placeholder="Ex: OM-444010"
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFieldWoModal((prev) => ({ ...prev, open: false }))}
                  className="px-3 py-2 rounded-lg border border-slate-700 text-slate-300 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={fieldWoModal.busy}
                  className="px-4 py-2 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {fieldWoModal.busy ? 'Abrindo OS...' : 'Abrir e Vincular OS'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  CloudOff,
  CloudUpload,
  MapPin,
  RefreshCw,
  Wifi,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { apiFetch, getSession } from '@/lib/api';

interface OfflineBundle {
  generatedAt: string;
  clients: Array<{ id: string; tradeName: string }>;
  units: Array<{ id: string; clientId: string; name: string }>;
  areas: Array<{ id: string; unitId: string; name: string }>;
  tags: Array<{ id: string; areaId: string; code: string; conveyorName: string }>;
  equipments: Array<{ id: string; tagId: string; manufacturer: string; model: string; bladeModel: string | null }>;
  workOrders?: Array<{ id: string; orderNumber: string; description: string; status: string; equipmentId: string | null }>;
}

interface MediaAttachment {
  fileName: string;
  mimeType: string;
  category: 'PHOTO' | 'VIDEO' | 'ATTACHMENT';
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
  startedAt: string;
  finishedAt: string;
  latitude: number | null;
  longitude: number | null;
  remainingConditionPercent: number | null;
  operatingHoursAtEvent: number | null;
  beltConditionObserved?: string | null;
  beltDamageNotes?: string | null;
  technicalNotes: string;
  recommendations: string;
  signatureDataUrl: string;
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

export default function CampoOfflinePage() {
  const router = useRouter();
  const [online, setOnline] = useState(true);
  const [bundle, setBundle] = useState<OfflineBundle | null>(null);
  const [queue, setQueue] = useState<QueuedActivity[]>([]);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [photos, setPhotos] = useState<MediaAttachment[]>([]);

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
    localStorage.setItem(QUEUE_KEY, JSON.stringify(next));
  }, []);

  const downloadOfflineBundle = useCallback(async (silent = false) => {
    try {
      const b = await apiFetch<OfflineBundle>('/api/field/offline-bundle');
      setBundle(b);
      localStorage.setItem(BUNDLE_KEY, JSON.stringify(b));
      if (!silent) {
        setStatusMsg(
          `Base offline atualizada (${b.clients.length} clientes, ${b.equipments.length} equipamentos).`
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
      try { setBundle(JSON.parse(savedBundle)); } catch { /* ignore */ }
    }
    const savedQueue = localStorage.getItem(QUEUE_KEY);
    if (savedQueue) {
      try { setQueue(JSON.parse(savedQueue)); } catch { /* ignore */ }
    }

    // Automatically pull fresh bundle when online so dropdowns are ready immediately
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

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    const loaded: MediaAttachment[] = [];
    for (const file of files) {
      const base64 = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.readAsDataURL(file);
      });
      loaded.push({
        fileName: file.name,
        mimeType: file.type || 'image/jpeg',
        category: 'PHOTO',
        dataBase64: base64,
      });
    }
    setPhotos((prev) => [...prev, ...loaded]);
    setStatusMsg(`${loaded.length} foto(s) anexada(s) para envio.`);
  };

  const handleOpenFieldWorkOrder = async () => {
    if (!form.clientId || !form.unitId || !form.areaId || !form.tagId) {
      setStatusMsg('Selecione Cliente, Unidade, Área e TAG antes de abrir uma OS em campo.');
      return;
    }
    const desc = window.prompt('Descreva a demanda identificada em campo para abertura da OS:');
    if (!desc || desc.trim().length < 5) return;
    try {
      const wo = await apiFetch<{ orderNumber: string }>('/api/work-orders', {
        method: 'POST',
        body: JSON.stringify({
          clientId: form.clientId,
          unitId: form.unitId,
          areaId: form.areaId,
          tagId: form.tagId,
          equipmentId: form.equipmentId || null,
          priority: 'ALTA',
          activityType: form.activityType,
          description: desc.trim(),
          openedFromField: true,
        }),
      });
      setStatusMsg(`Ordem de serviço ${wo.orderNumber} aberta em campo com sucesso!`);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Erro ao abrir OS em campo.');
    }
  };

  const handleSaveActivity = async (e: React.FormEvent) => {
    e.preventDefault();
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
      startedAt: new Date(now.getTime() - 15 * 60_000).toISOString(),
      finishedAt: now.toISOString(),
      latitude: coords?.lat ?? null,
      longitude: coords?.lng ?? null,
      remainingConditionPercent: form.remainingConditionPercent
        ? Number(form.remainingConditionPercent)
        : null,
      operatingHoursAtEvent: form.operatingHoursAtEvent
        ? Number(form.operatingHoursAtEvent)
        : null,
      beltConditionObserved: form.beltConditionObserved || null,
      beltDamageNotes: form.beltDamageNotes || null,
      technicalNotes: form.technicalNotes,
      recommendations: form.recommendations,
      signatureDataUrl: form.signedBy ? `signed:${form.signedBy}` : '',
      media: photos.length > 0 ? photos : undefined,
      bladeReplacement:
        form.activityType === 'SUBSTITUICAO_LAMINA'
          ? {
              failureMode: form.failureMode,
              operatingHoursAchieved: form.operatingHoursAtEvent
                ? Number(form.operatingHoursAtEvent)
                : null,
              newModel: form.newBladeModel || 'LAM-PROFLUX-PADRAO',
              newMaterial: form.newBladeMaterial,
              newQuantity: 1,
            }
          : undefined,
      syncStatus: 'PENDING',
    };

    const updated = [newItem, ...queue];
    persistQueue(updated);
    setForm({ ...form, technicalNotes: '', recommendations: '' });
    setPhotos([]);
    setStatusMsg(
      online
        ? 'Atividade salva localmente e enviada para sincronização automática.'
        : 'Modo OFFLINE: atividade gravada com segurança na fila local.'
    );
  };

  const units = (bundle?.units ?? []).filter((u) => u.clientId === form.clientId);
  const areas = (bundle?.areas ?? []).filter((a) => a.unitId === form.unitId);
  const tags = (bundle?.tags ?? []).filter((t) => t.areaId === form.areaId);
  const eqs = (bundle?.equipments ?? []).filter((e) => e.tagId === form.tagId);
  const pendingCount = queue.filter((q) => q.syncStatus !== 'SYNCED').length;

  return (
    <div className="min-h-screen bg-[#04132B] text-slate-100 pb-12">
      <header className="bg-[#04132B] border-b border-slate-800 px-4 py-3.5 flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <Link href="/app" className="text-slate-400 hover:text-white flex items-center gap-1 text-xs font-semibold">
            <ArrowLeft className="w-4 h-4" />
            Voltar
          </Link>
          <div>
            <div className="text-sm font-bold">IMA — APP CAMPO OFFLINE</div>
            <div className="text-[11px] text-slate-400">
              Execução Industrial com Fila Persistente e Auto-Sync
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
                  ? `${bundle.clients.length} cliente(s), ${bundle.equipments.length} equipamento(s)`
                  : 'Carregando...'}
              </strong>
            </div>
            <div>
              Fila pendente: <strong className="text-[#F96302]">{pendingCount} registro(s)</strong>
            </div>
          </div>
          <div className="flex gap-2">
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
            <h2 className="text-sm font-bold text-[#F96302] uppercase tracking-wider">
              Iniciar Atividade de Campo
            </h2>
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
              <option value="SUBSTITUICAO_LAMINA">Substituição de Lâminas</option>
              <option value="TROCA_COMPONENTE">Troca de Componentes</option>
              <option value="REGISTRO_OCORRENCIA">Registro de Ocorrência</option>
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
                Horas Reais de Operação (opcional)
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

          {form.activityType === 'SUBSTITUICAO_LAMINA' && (
            <div className="p-3 rounded-lg bg-slate-800/70 border border-orange-500/40 space-y-2">
              <div className="text-xs font-bold text-[#F96302]">
                Encerramento de Ciclo & Nova Lâmina
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder="Modelo Nova Lâmina"
                  value={form.newBladeModel}
                  onChange={(e) => setForm({ ...form, newBladeModel: e.target.value })}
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

          <div className="grid grid-cols-2 gap-3">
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
              <label className="block text-xs text-slate-400 mb-1">
                Vincular a OS Aberta (opcional)
              </label>
              <select
                value={form.workOrderId}
                onChange={(e) => setForm({ ...form, workOrderId: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm"
              >
                <option value="">Sem OS vinculada (avulsa)</option>
                {(bundle?.workOrders ?? [])
                  .filter((w) => w.status !== 'CONCLUIDA' && w.status !== 'CANCELADA')
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.orderNumber} — {w.description.slice(0, 32)}
                    </option>
                  ))}
              </select>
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

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={captureGeo}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-[#F96302]" />
              {coords ? `GPS: ${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}` : 'Capturar GPS'}
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs cursor-pointer">
              <Camera className="w-3.5 h-3.5 text-[#38BDF8]" />
              Fotos ({photos.length})
              <input type="file" accept="image/*" multiple onChange={handlePhotoUpload} className="hidden" />
            </label>
            <input
              required
              placeholder="Assinatura (Nome do Executante)"
              value={form.signedBy}
              onChange={(e) => setForm({ ...form, signedBy: e.target.value })}
              className="flex-1 min-w-[160px] px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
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
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <h3 className="text-xs font-bold uppercase text-slate-400">
            Histórico Local & Fila de Sincronização ({queue.length})
          </h3>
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
    </div>
  );
}

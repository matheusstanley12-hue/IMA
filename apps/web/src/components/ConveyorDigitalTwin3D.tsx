'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Box,
  CheckCircle2,
  Expand,
  Eye,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Power,
  RotateCcw,
  Shrink,
  Tag,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import type { TreeEquipment, TreeTag } from './AssetTree';

export interface ConveyorActivityHint {
  equipmentId: string;
  startedAt: string;
  finishedAt?: string | null;
  equipmentStatusObserved?: string | null;
  statusReason?: string | null;
  technicalNotes?: string | null;
  remainingConditionPercent?: number | null;
  executorName?: string | null;
}

export interface ConveyorDigitalTwin3DProps {
  equipments: TreeEquipment[];
  tag?: Pick<
    TreeTag,
    | 'id'
    | 'clientId'
    | 'unitId'
    | 'code'
    | 'conveyorName'
    | 'beltWidthMm'
    | 'conveyorLengthMeters'
    | 'beltSpeedMs'
    | 'transportedMaterial'
    | 'technicalSpecsJson'
  > | null;
  activities?: ConveyorActivityHint[];
  onSelectEquipment?: (eq: TreeEquipment) => void;
  fallback?: React.ReactNode;
}

type CameraPreset = 'iso' | 'primary' | 'secondary' | 'cleaner' | 'side' | 'drum';
type LiveState = 'PARALISADO' | 'COM_RESTRICAO' | 'OPERANDO_OK';

interface EquipmentLiveStatus {
  state: LiveState;
  reason: string;
  executorName: string | null;
  checkedAt: string | null;
  remainingPct: number | null;
  label: string;
  hex: number;
  css: string;
}

interface OperationsMapSliceItem {
  equipmentId: string;
  mapStatus: 'PARALISADO' | 'COM_RESTRICAO' | 'OPERANDO_OK' | 'SEM_CHECKLIST';
  statusReason: string | null;
  executorName: string | null;
  checklistDate: string | null;
  remainingPercent: number | null;
}

function classifyEquipmentLive(
  eq: TreeEquipment,
  latestAct: ConveyorActivityHint | undefined,
  liveOverride?: OperationsMapSliceItem
): EquipmentLiveStatus {
  if (liveOverride) {
    const rem = liveOverride.remainingPercent ?? eq.currentRemainingPercent ?? null;
    if (liveOverride.mapStatus === 'PARALISADO') {
      return {
        state: 'PARALISADO',
        reason: liveOverride.statusReason || 'Equipamento paralisado pelo executante.',
        executorName: liveOverride.executorName,
        checkedAt: liveOverride.checklistDate,
        remainingPct: rem,
        label: 'PARALISADO',
        hex: 0xef4444,
        css: '#EF4444',
      };
    }
    if (liveOverride.mapStatus === 'COM_RESTRICAO') {
      return {
        state: 'COM_RESTRICAO',
        reason: liveOverride.statusReason || 'Operando com restrição reportada em campo.',
        executorName: liveOverride.executorName,
        checkedAt: liveOverride.checklistDate,
        remainingPct: rem,
        label: 'RESTRIÇÃO',
        hex: 0xf59e0b,
        css: '#F59E0B',
      };
    }
    return {
      state: 'OPERANDO_OK',
      reason: liveOverride.statusReason || 'Operando dentro dos parâmetros normais.',
      executorName: liveOverride.executorName,
      checkedAt: liveOverride.checklistDate,
      remainingPct: rem,
      label: 'OK',
      hex: 0x22c55e,
      css: '#22C55E',
    };
  }

  const obs = (latestAct?.equipmentStatusObserved ?? '').toUpperCase();
  const cond = (eq.operationalCondition ?? '').toUpperCase();
  const rem = latestAct?.remainingConditionPercent ?? eq.currentRemainingPercent ?? null;
  const checkedAt = latestAct?.finishedAt ?? latestAct?.startedAt ?? null;
  const reason =
    latestAct?.statusReason?.trim() ||
    latestAct?.technicalNotes?.trim() ||
    null;

  if (obs === 'PARALISADO' || cond === 'PARADO') {
    return {
      state: 'PARALISADO',
      reason: reason || 'Paralisação registrada no último checklist.',
      executorName: latestAct?.executorName ?? null,
      checkedAt,
      remainingPct: rem,
      label: 'PARALISADO',
      hex: 0xef4444,
      css: '#EF4444',
    };
  }
  if (obs === 'COM_RESTRICAO' || cond === 'CRITICO' || cond === 'ATENCAO' || (rem != null && rem < 60)) {
    return {
      state: 'COM_RESTRICAO',
      reason:
        reason ||
        (cond === 'CRITICO'
          ? 'Condição crítica de desgaste — intervenção prioritária.'
          : rem != null && rem < 60
            ? `Lâmina com ${rem}% remanescente — atenção recomendada.`
            : 'Restrição operacional identificada.'),
      executorName: latestAct?.executorName ?? null,
      checkedAt,
      remainingPct: rem,
      label: cond === 'CRITICO' ? 'CRÍTICO' : 'RESTRIÇÃO',
      hex: cond === 'CRITICO' ? 0xef4444 : 0xf59e0b,
      css: cond === 'CRITICO' ? '#EF4444' : '#F59E0B',
    };
  }
  return {
    state: 'OPERANDO_OK',
    reason: reason || 'Equipamento operando normalmente.',
    executorName: latestAct?.executorName ?? null,
    checkedAt,
    remainingPct: rem,
    label: 'OK',
    hex: 0x22c55e,
    css: '#22C55E',
  };
}

function createProceduralEnvMap(
  THREE: typeof import('three'),
  renderer: import('three').WebGLRenderer
) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, '#4479B5');
  grad.addColorStop(0.35, '#1D3C66');
  grad.addColorStop(0.55, '#0E213A');
  grad.addColorStop(1.0, '#070E1A');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);
  ctx.save();
  ctx.filter = 'blur(6px)';
  ctx.fillStyle = 'rgba(255,244,224,0.85)';
  ctx.fillRect(42, 18, 60, 22);
  ctx.fillStyle = 'rgba(125,211,252,0.72)';
  ctx.fillRect(156, 16, 65, 18);
  ctx.fillStyle = 'rgba(249,115,22,0.5)';
  ctx.fillRect(12, 62, 46, 14);
  ctx.restore();
  const equirect = new THREE.CanvasTexture(canvas);
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envTex = pmrem.fromEquirectangular(equirect).texture;
  equirect.dispose();
  pmrem.dispose();
  return envTex;
}

function createBeltTexture(THREE: typeof import('three')) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1B2431';
  ctx.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 2200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 256;
    const v = 24 + Math.floor(Math.random() * 20);
    ctx.fillStyle = `rgb(${v},${v + 5},${v + 12})`;
    ctx.fillRect(x, y, 2, 2);
  }
  for (let y = 16; y < 256; y += 32) {
    ctx.fillStyle = 'rgba(255,255,255,0.038)';
    ctx.fillRect(0, y, 512, 4);
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.fillRect(0, y + 4, 512, 3);
  }
  ctx.strokeStyle = 'rgba(100,116,139,0.38)';
  ctx.lineWidth = 6;
  for (let x = -64; x < 580; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 20);
    ctx.lineTo(x + 28, 128);
    ctx.lineTo(x, 236);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(249,115,22,0.45)';
  ctx.fillRect(244, 0, 8, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.2, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLaggingTexture(THREE: typeof import('three')) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1E2530';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#0D1219';
  ctx.lineWidth = 5;
  for (let i = -256; i < 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 256, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i, 256);
    ctx.lineTo(i + 256, 0);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFloorGlowTexture(THREE: typeof import('three'), isStopped: boolean) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 124);
  if (isStopped) {
    g.addColorStop(0, 'rgba(239,68,68,0.28)');
    g.addColorStop(0.5, 'rgba(127,29,29,0.14)');
    g.addColorStop(1, 'rgba(3,10,22,0)');
  } else {
    g.addColorStop(0, 'rgba(14,165,233,0.22)');
    g.addColorStop(0.5, 'rgba(15,52,102,0.1)');
    g.addColorStop(1, 'rgba(3,10,22,0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number]; label: string }
> = {
  iso: { pos: [-8.3, 5.7, 12.6], target: [-0.2, 1.5, 0], label: 'Vista 3D' },
  primary: { pos: [-9.8, 2.5, 4.7], target: [-6.4, 1.35, 0.25], label: 'Primário' },
  secondary: { pos: [-5.3, 1.0, 4.8], target: [-3.4, 0.85, 0.3], label: 'Secundário' },
  cleaner: { pos: [0.3, 1.4, 5.1], target: [2.2, 0.95, 0.3], label: 'Limpador V' },
  drum: { pos: [-9.4, 3.1, 3.4], target: [-6.0, 1.65, 0], label: 'Tambor' },
  side: { pos: [0, 2.4, 15.6], target: [0, 1.65, 0], label: 'Lateral' },
};

const EXPLODED_ISO: { pos: [number, number, number]; target: [number, number, number] } = {
  pos: [-9.8, 6.7, 15.6],
  target: [-0.15, 1.55, 0],
};

interface ExplodablePart {
  obj: import('three').Object3D;
  base: [number, number, number];
  offset: [number, number, number];
  line?: import('three').Line;
  lineAnchorOffset?: [number, number, number];
}

export function ConveyorDigitalTwin3D({
  equipments,
  tag,
  activities = [],
  onSelectEquipment,
  fallback,
}: ConveyorDigitalTwin3DProps) {
  // ONLY initializes Three.js/WebGL when the manager clicks to open the asset's 3D animation!
  const [activated, setActivated] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);
  const [explodePct, setExplodePct] = useState(0);
  const [xray, setXray] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [activePreset, setActivePreset] = useState<CameraPreset>('iso');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [manualPause, setManualPause] = useState(false);
  const [liveMapByEq, setLiveMapByEq] = useState<Record<string, OperationsMapSliceItem>>({});

  // Reset activation whenever the manager clicks a DIFFERENT TAG in the asset tree (frees WebGL immediately!)
  useEffect(() => {
    setActivated(false);
    setExplodePct(0);
    setXray(false);
    setFullscreen(false);
    setManualPause(false);
    setActivePreset('iso');
    setLiveMapByEq({});
  }, [tag?.id]);

  // Fetch exact live status from /api/operations-map ONLY after user opens 3D (keeps browsing lightweight!)
  useEffect(() => {
    if (!activated || !tag?.clientId) return;
    let cancelled = false;
    const qs = new URLSearchParams({ clientId: tag.clientId });
    if (tag.unitId) qs.set('unitId', tag.unitId);
    apiFetch<{ items: OperationsMapSliceItem[] }>(`/api/operations-map?${qs.toString()}`)
      .then((res) => {
        if (cancelled || !Array.isArray(res.items)) return;
        const next: Record<string, OperationsMapSliceItem> = {};
        for (const it of res.items) {
          next[it.equipmentId] = it;
        }
        setLiveMapByEq(next);
      })
      .catch(() => {
        // Fallback smoothly to tagDetails.equipments + histories already in memory
      });
    return () => {
      cancelled = true;
    };
  }, [activated, tag?.clientId, tag?.unitId]);

  const slots = useMemo(() => {
    const primary =
      equipments.find(
        (e) =>
          e.scraperPosition === 'PRIMARIO' ||
          e.equipmentType.toLowerCase().includes('prim')
      ) ?? equipments[0];
    const secondary = equipments.find(
      (e) =>
        e.id !== primary?.id &&
        (e.scraperPosition === 'SECUNDARIO' ||
          e.equipmentType.toLowerCase().includes('sec'))
    );
    const cleaner = equipments.find(
      (e) =>
        e.id !== primary?.id &&
        e.id !== secondary?.id &&
        (e.scraperPosition === 'RETORNO_V' ||
          e.scraperPosition === 'RETORNO_DIAGONAL' ||
          e.equipmentType.toLowerCase().includes('limpador'))
    );
    return { primary, secondary, cleaner };
  }, [equipments]);

  const latestActByEq = useMemo(() => {
    const map = new Map<string, ConveyorActivityHint>();
    const ts = (a: ConveyorActivityHint) => new Date(a.finishedAt ?? a.startedAt).getTime();
    for (const a of activities) {
      const prev = map.get(a.equipmentId);
      if (!prev || ts(a) > ts(prev)) {
        map.set(a.equipmentId, a);
      }
    }
    return map;
  }, [activities]);

  const statusByEq = useMemo(() => {
    const map: Record<string, EquipmentLiveStatus> = {};
    for (const eq of equipments) {
      map[eq.id] = classifyEquipmentLive(eq, latestActByEq.get(eq.id), liveMapByEq[eq.id]);
    }
    return map;
  }, [equipments, latestActByEq, liveMapByEq]);

  // Conveyor-level operational status driven by the executor's checklist!
  const conveyorLive = useMemo(() => {
    const entries = [
      slots.primary && { slot: 'primary' as const, eq: slots.primary, title: 'Raspador Primário', st: statusByEq[slots.primary.id] },
      slots.secondary && { slot: 'secondary' as const, eq: slots.secondary, title: 'Raspador Secundário', st: statusByEq[slots.secondary.id] },
      slots.cleaner && { slot: 'cleaner' as const, eq: slots.cleaner, title: 'Limpador em V', st: statusByEq[slots.cleaner.id] },
    ].filter(Boolean) as Array<{ slot: 'primary' | 'secondary' | 'cleaner'; eq: TreeEquipment; title: string; st: EquipmentLiveStatus }>;

    const stopped = entries.find((e) => e.st?.state === 'PARALISADO');
    if (stopped) {
      return {
        state: 'PARALISADO' as LiveState,
        faultSlot: stopped.slot,
        faultEq: stopped.eq,
        faultTitle: stopped.title,
        reason: stopped.st.reason,
        executorName: stopped.st.executorName,
        checkedAt: stopped.st.checkedAt,
        speedMult: 0,
      };
    }
    const restricted = entries.find((e) => e.st?.state === 'COM_RESTRICAO');
    if (restricted) {
      return {
        state: 'COM_RESTRICAO' as LiveState,
        faultSlot: restricted.slot,
        faultEq: restricted.eq,
        faultTitle: restricted.title,
        reason: restricted.st.reason,
        executorName: restricted.st.executorName,
        checkedAt: restricted.st.checkedAt,
        speedMult: 0.48,
      };
    }
    return {
      state: 'OPERANDO_OK' as LiveState,
      faultSlot: null as null,
      faultEq: null as TreeEquipment | null,
      faultTitle: null as string | null,
      reason: 'Todos os componentes operando normalmente.',
      executorName: entries[0]?.st?.executorName ?? null,
      checkedAt: entries[0]?.st?.checkedAt ?? null,
      speedMult: 1,
    };
  }, [slots, statusByEq]);

  const isRunning = conveyorLive.state !== 'PARALISADO' && !manualPause;

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const calloutRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const runningRef = useRef(isRunning);
  const speedMultRef = useRef(conveyorLive.speedMult);
  const explodeTargetRef = useRef(0);
  const xrayTargetRef = useRef(0);
  const showLabelsRef = useRef(true);
  const hoveredIdRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelectEquipment);
  const targetCamRef = useRef<{ pos: [number, number, number]; target: [number, number, number] } | null>(null);
  const kickRenderRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    runningRef.current = isRunning;
    kickRenderRef.current?.();
  }, [isRunning]);
  useEffect(() => {
    speedMultRef.current = conveyorLive.speedMult;
  }, [conveyorLive.speedMult]);
  useEffect(() => {
    onSelectRef.current = onSelectEquipment;
  }, [onSelectEquipment]);
  useEffect(() => {
    explodeTargetRef.current = explodePct / 100;
    kickRenderRef.current?.();
  }, [explodePct]);
  useEffect(() => {
    xrayTargetRef.current = xray ? 1 : 0;
    kickRenderRef.current?.();
  }, [xray]);
  useEffect(() => {
    showLabelsRef.current = showLabels;
    kickRenderRef.current?.();
  }, [showLabels]);
  useEffect(() => {
    hoveredIdRef.current = hoveredId;
    kickRenderRef.current?.();
  }, [hoveredId]);

  const toggleExplode = useCallback(() => {
    setExplodePct((prev) => {
      const next = prev < 50 ? 100 : 0;
      targetCamRef.current = next === 100 ? EXPLODED_ISO : CAMERA_PRESETS.iso;
      if (next === 0) setActivePreset('iso');
      return next;
    });
  }, []);

  const goPreset = useCallback((preset: CameraPreset) => {
    setActivePreset(preset);
    targetCamRef.current = { pos: CAMERA_PRESETS[preset].pos, target: CAMERA_PRESETS[preset].target };
    kickRenderRef.current?.();
  }, []);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  // Main Three.js Scene — mounts ONLY when activated === true!
  useEffect(() => {
    if (!activated) return;
    const host = canvasHostRef.current;
    if (!host) return;

    let disposed = false;
    let rafId = 0;
    let cleanupFns: Array<() => void> = [];

    (async () => {
      try {
        const THREE = await import('three');
        const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
        if (disposed || !canvasHostRef.current) return;

        const width = Math.max(260, host.clientWidth || 500);
        const height = Math.max(220, host.clientHeight || 320);

        const renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: 'default',
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.setSize(width, height);
        renderer.shadowMap.enabled = false;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.18;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        host.innerHTML = '';
        host.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        scene.fog = new THREE.FogExp2(0x061428, 0.02);

        const envMap = createProceduralEnvMap(THREE, renderer);
        if (envMap) scene.environment = envMap;

        const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
        const initialPreset: CameraPreset =
          conveyorLive.state === 'PARALISADO' && conveyorLive.faultSlot
            ? conveyorLive.faultSlot
            : 'iso';
        camera.position.set(...CAMERA_PRESETS[initialPreset].pos);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.target.set(...CAMERA_PRESETS[initialPreset].target);
        controls.enableDamping = true;
        controls.dampingFactor = 0.09;
        controls.minDistance = 2.6;
        controls.maxDistance = 26;
        controls.maxPolarAngle = Math.PI * 0.56;
        controls.update();

        // Focus preset indicator automatically on the fault location when PARALISADO!
        if (initialPreset !== 'iso') setActivePreset(initialPreset);

        scene.add(new THREE.HemisphereLight(0xdbeafe, 0x0b1a2e, 0.96));

        const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.35);
        keyLight.position.set(-7.5, 12.0, 9.5);
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(1024, 1024);
        keyLight.shadow.camera.near = 2;
        keyLight.shadow.camera.far = 32;
        keyLight.shadow.camera.left = -9.5;
        keyLight.shadow.camera.right = 9.5;
        keyLight.shadow.camera.top = 7.5;
        keyLight.shadow.camera.bottom = -7.5;
        keyLight.shadow.bias = -0.0006;
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.45);
        rimLight.position.set(8, 6.5, -9);
        scene.add(rimLight);

        const chuteGlow = new THREE.PointLight(
          conveyorLive.state === 'PARALISADO' ? 0xef4444 : 0xf97316,
          conveyorLive.state === 'PARALISADO' ? 2.8 : 1.9,
          10,
          1.8
        );
        chuteGlow.position.set(-6.4, 2.3, 2.1);
        scene.add(chuteGlow);

        // Floor & Blueprint Grid
        const floor = new THREE.Mesh(
          new THREE.PlaneGeometry(52, 52),
          new THREE.MeshStandardMaterial({ color: 0x061326, metalness: 0.42, roughness: 0.68 })
        );
        floor.rotation.x = -Math.PI / 2;
        floor.receiveShadow = true;
        scene.add(floor);

        const grid = new THREE.GridHelper(34, 34, 0x1e4f86, 0x0f2b4d);
        grid.position.y = 0.008;
        if (Array.isArray(grid.material)) {
          grid.material.forEach((m) => {
            m.transparent = true;
            m.opacity = 0.5;
          });
        } else {
          grid.material.transparent = true;
          grid.material.opacity = 0.5;
        }
        scene.add(grid);

        const glowTex = createFloorGlowTexture(THREE, conveyorLive.state === 'PARALISADO');
        const glowPad = new THREE.Mesh(
          new THREE.PlaneGeometry(18, 9),
          new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false })
        );
        glowPad.rotation.x = -Math.PI / 2;
        glowPad.position.set(-0.2, 0.015, 0);
        scene.add(glowPad);

        // Materials
        const steelMat = new THREE.MeshStandardMaterial({ color: 0x4b5f78, metalness: 0.78, roughness: 0.34 });
        const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x223044, metalness: 0.72, roughness: 0.42 });
        const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2ebf6, metalness: 0.94, roughness: 0.14 });
        const imaAmberMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.38, roughness: 0.28 });
        const imaOrangeMat = new THREE.MeshStandardMaterial({ color: 0xf97316, metalness: 0.32, roughness: 0.34 });
        const motorBlueMat = new THREE.MeshStandardMaterial({ color: 0x0b4b8a, metalness: 0.62, roughness: 0.32 });
        const bladeRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.14, roughness: 0.3 });
        const beltTex = createBeltTexture(THREE);
        const retBeltTex = beltTex.clone();
        retBeltTex.needsUpdate = true;
        const beltMat = new THREE.MeshStandardMaterial({ map: beltTex, color: 0xffffff, metalness: 0.14, roughness: 0.74, side: THREE.DoubleSide, transparent: true, opacity: 1 });
        const retBeltMat = new THREE.MeshStandardMaterial({ map: retBeltTex, color: 0xffffff, metalness: 0.14, roughness: 0.76, side: THREE.DoubleSide, transparent: true, opacity: 1 });
        const hoodMat = new THREE.MeshStandardMaterial({ color: 0x2e4259, metalness: 0.75, roughness: 0.38, transparent: true, opacity: 0.92, side: THREE.DoubleSide });
        const chuteGlassMat = new THREE.MeshStandardMaterial({ color: 0x7dd3fc, metalness: 0.05, roughness: 0.2, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
        const laggingTex = createLaggingTexture(THREE);
        const laggingMat = new THREE.MeshStandardMaterial({ map: laggingTex, metalness: 0.25, roughness: 0.68 });
        const guideLineMat = new THREE.LineDashedMaterial({ color: 0x38bdf8, dashSize: 0.18, gapSize: 0.12, transparent: true, opacity: 0 });

        const headX = -5.75;
        const tailX = 5.75;
        const centerY = 1.62;
        const headR = 0.66;
        const tailR = 0.52;
        const beltW = 1.9;
        const span = tailX - headX;
        const topFlatY = centerY + headR - 0.02;
        const retY = centerY - headR + 0.08;

        const root = new THREE.Group();
        scene.add(root);

        const explodables: ExplodablePart[] = [];
        const guideLines: import('three').Line[] = [];
        const rotatingDrums: Array<{ obj: import('three').Object3D; mult: number }> = [];
        const idlerRollers: Array<import('three').Object3D> = [];
        const faultRings: Array<{ ring: import('three').Mesh; mat: import('three').MeshBasicMaterial; isCritical: boolean }> = [];
        const faultBladeMats: Array<{ mat: import('three').MeshStandardMaterial; isCritical: boolean }> = [];

        const registerExplodable = (
          obj: import('three').Object3D,
          offset: [number, number, number],
          withGuideLine = true,
          lineAnchorOffset: [number, number, number] = [0, 0, 0]
        ) => {
          const base: [number, number, number] = [obj.position.x, obj.position.y, obj.position.z];
          let line: import('three').Line | undefined;
          if (withGuideLine) {
            const p0 = new THREE.Vector3(base[0] + lineAnchorOffset[0], base[1] + lineAnchorOffset[1], base[2] + lineAnchorOffset[2]);
            const gGeo = new THREE.BufferGeometry().setFromPoints([p0, p0.clone()]);
            line = new THREE.Line(gGeo, guideLineMat);
            line.computeLineDistances();
            line.visible = false;
            root.add(line);
            guideLines.push(line);
          }
          explodables.push({ obj, base, offset, line, lineAnchorOffset });
        };

        // 1. Frame Truss Datum
        const frameGroup = new THREE.Group();
        const railGeo = new THREE.BoxGeometry(span + 0.5, 0.2, 0.11);
        for (const zSign of [-1, 1]) {
          const z = zSign * (beltW / 2 + 0.27);
          const rail = new THREE.Mesh(railGeo, steelMat);
          rail.position.set(0, centerY - 0.12, z);
          rail.castShadow = true;
          rail.receiveShadow = true;
          frameGroup.add(rail);
          const flange = new THREE.Mesh(new THREE.BoxGeometry(span + 0.5, 0.045, 0.19), darkSteelMat);
          flange.position.set(0, centerY - 0.01, z);
          frameGroup.add(flange);
          const bFlange = new THREE.Mesh(new THREE.BoxGeometry(span + 0.5, 0.045, 0.19), darkSteelMat);
          bFlange.position.set(0, centerY - 0.23, z);
          frameGroup.add(bFlange);
          const lowerChord = new THREE.Mesh(new THREE.BoxGeometry(span - 0.6, 0.08, 0.08), darkSteelMat);
          lowerChord.position.set(0, centerY - 0.66, z);
          frameGroup.add(lowerChord);
          for (let i = -4; i <= 4; i++) {
            const diag = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.62, 0.055), steelMat);
            diag.position.set(i * 1.15 + 0.45, centerY - 0.43, z);
            diag.rotation.z = i % 2 === 0 ? 0.85 : -0.85;
            frameGroup.add(diag);
          }
        }
        for (const lx of [-4.6, -1.6, 1.5, 4.6]) {
          const cross = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, beltW + 0.68), darkSteelMat);
          cross.position.set(lx, centerY - 0.68, 0);
          frameGroup.add(cross);
          for (const zSign of [-1, 1]) {
            const lz = zSign * (beltW / 2 + 0.27);
            const legH = centerY - 0.22;
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, legH, 0.14), steelMat);
            leg.position.set(lx, legH / 2 + 0.04, lz);
            leg.castShadow = true;
            frameGroup.add(leg);
            const safety = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.16, 0.155), imaAmberMat);
            safety.position.set(lx, 0.12, lz);
            frameGroup.add(safety);
            const plate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.36), darkSteelMat);
            plate.position.set(lx, 0.025, lz);
            plate.receiveShadow = true;
            frameGroup.add(plate);
          }
          const brace = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, beltW + 0.54), steelMat);
          brace.position.set(lx, 0.52, 0);
          frameGroup.add(brace);
        }
        root.add(frameGroup);

        // 2. Head Discharge Drum
        const headDrumGroup = new THREE.Group();
        headDrumGroup.position.set(headX, centerY, 0);
        const headDrumBody = new THREE.Mesh(new THREE.CylinderGeometry(headR, headR, beltW + 0.12, 36), laggingMat);
        headDrumBody.rotation.x = Math.PI / 2;
        headDrumBody.castShadow = true;
        headDrumGroup.add(headDrumBody);
        for (const zSign of [-1, 1]) {
          const rim = new THREE.Mesh(new THREE.CylinderGeometry(headR - 0.03, headR - 0.03, 0.05, 28), darkSteelMat);
          rim.rotation.x = Math.PI / 2;
          rim.position.z = zSign * (beltW / 2 + 0.06);
          headDrumGroup.add(rim);
          for (let s = 0; s < 4; s++) {
            const spoke = new THREE.Mesh(new THREE.BoxGeometry(headR * 1.65, 0.07, 0.04), steelMat);
            spoke.rotation.z = (s * Math.PI) / 4;
            spoke.position.z = zSign * (beltW / 2 + 0.08);
            headDrumGroup.add(spoke);
          }
        }
        const headShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, beltW + 1.55, 20), chromeMat);
        headShaft.rotation.x = Math.PI / 2;
        headShaft.position.z = -0.18;
        headDrumGroup.add(headShaft);
        root.add(headDrumGroup);
        rotatingDrums.push({ obj: headDrumGroup, mult: 1.0 });
        registerExplodable(headDrumGroup, [-2.2, 0, 0], true, [0, 0, 0]);

        // 3. Pillow-Block Mancais
        for (const zSign of [-1, 1]) {
          const pz = zSign * (beltW / 2 + 0.28);
          const pedestal = new THREE.Group();
          pedestal.position.set(headX, 0, pz);
          const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.86, 1.08, 0.34), darkSteelMat);
          plinth.position.y = 0.54;
          pedestal.add(plinth);
          const base = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.12, 0.44), imaAmberMat);
          base.position.y = 1.12;
          pedestal.add(base);
          const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.44, 0.32, 6), imaAmberMat);
          housing.rotation.y = Math.PI / 6;
          housing.position.y = 1.38;
          pedestal.add(housing);
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.35, 20), imaAmberMat);
          cap.rotation.x = Math.PI / 2;
          cap.position.y = centerY;
          pedestal.add(cap);
          const endCap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.38, 16), darkSteelMat);
          endCap.rotation.x = Math.PI / 2;
          endCap.position.y = centerY;
          pedestal.add(endCap);
          for (const bx of [-0.42, 0.42]) {
            const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.06, 6), chromeMat);
            bolt.position.set(bx, 1.2, 0);
            pedestal.add(bolt);
          }
          root.add(pedestal);
          registerExplodable(pedestal, [0, 0, zSign * 1.35], true, [0, centerY, 0]);
        }

        // 4. Drive Motor & Gearbox
        const driveGroup = new THREE.Group();
        const gearbox = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.62, 0.56), motorBlueMat);
        gearbox.position.set(headX + 0.18, centerY, -(beltW / 2 + 0.72));
        driveGroup.add(gearbox);
        const motorBody = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.85, 18), motorBlueMat);
        motorBody.rotation.z = Math.PI / 2;
        motorBody.position.set(headX + 0.72, centerY + 0.05, -(beltW / 2 + 0.72));
        driveGroup.add(motorBody);
        for (let f = -3; f <= 3; f++) {
          const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.295, 0.295, 0.025, 18), steelMat);
          fin.rotation.z = Math.PI / 2;
          fin.position.set(headX + 0.72 + f * 0.1, centerY + 0.05, -(beltW / 2 + 0.72));
          driveGroup.add(fin);
        }
        root.add(driveGroup);
        registerExplodable(driveGroup, [0, 0.15, -2.55], true, [headX + 0.18, centerY, -(beltW / 2 + 0.72)]);

        // 5. Tail Drum
        const tailDrumGroup = new THREE.Group();
        tailDrumGroup.position.set(tailX, centerY - 0.04, 0);
        const tailBody = new THREE.Mesh(new THREE.CylinderGeometry(tailR, tailR, beltW + 0.08, 28), laggingMat);
        tailBody.rotation.x = Math.PI / 2;
        tailDrumGroup.add(tailBody);
        const tailShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, beltW + 0.75, 16), chromeMat);
        tailShaft.rotation.x = Math.PI / 2;
        tailDrumGroup.add(tailShaft);
        for (let s = 0; s < 3; s++) {
          const spoke = new THREE.Mesh(new THREE.BoxGeometry(tailR * 1.6, 0.06, 0.04), steelMat);
          spoke.rotation.z = (s * Math.PI) / 3;
          spoke.position.z = beltW / 2 + 0.06;
          tailDrumGroup.add(spoke);
        }
        root.add(tailDrumGroup);
        rotatingDrums.push({ obj: tailDrumGroup, mult: 1.25 });
        registerExplodable(tailDrumGroup, [2.1, 0, 0], true, [0, 0, 0]);

        // 6. Hood & Chute
        const tailHoodGroup = new THREE.Group();
        const hoodBack = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.96, beltW + 0.34), hoodMat);
        hoodBack.position.set(tailX + 0.32, centerY + 0.25, 0);
        tailHoodGroup.add(hoodBack);
        const chuteHopper = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.55, beltW + 0.25), hoodMat);
        chuteHopper.position.set(tailX - 0.75, centerY + 0.9, 0);
        chuteHopper.rotation.z = -0.18;
        tailHoodGroup.add(chuteHopper);
        root.add(tailHoodGroup);
        registerExplodable(tailHoodGroup, [1.5, 2.35, 0], true, [tailX + 0.1, centerY + 0.4, 0]);

        const chuteGroup = new THREE.Group();
        const chuteBackWall = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.35, beltW + 0.55), hoodMat);
        chuteBackWall.position.set(headX - 1.55, 1.32, 0);
        chuteGroup.add(chuteBackWall);
        const chuteRoof = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.1, beltW + 0.55), hoodMat);
        chuteRoof.position.set(headX - 0.78, 2.52, 0);
        chuteRoof.rotation.z = 0.2;
        chuteGroup.add(chuteRoof);
        const chuteSideBack = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.35, 0.08), hoodMat);
        chuteSideBack.position.set(headX - 0.78, 1.32, -(beltW / 2 + 0.26));
        chuteGroup.add(chuteSideBack);
        const chuteSideFront = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.35, 0.04), chuteGlassMat);
        chuteSideFront.position.set(headX - 0.78, 1.32, beltW / 2 + 0.26);
        chuteGroup.add(chuteSideFront);
        root.add(chuteGroup);
        registerExplodable(chuteGroup, [-1.55, 2.45, 0], true, [headX - 0.8, 1.8, 0]);

        // 7. Endless Rubber Conveyor Belt
        const beltGroup = new THREE.Group();
        const topCenter = new THREE.Mesh(new THREE.PlaneGeometry(span, beltW * 0.44), beltMat);
        topCenter.rotation.x = -Math.PI / 2;
        topCenter.position.set(0, topFlatY - 0.1, 0);
        topCenter.receiveShadow = true;
        beltGroup.add(topCenter);
        const wingW = beltW * 0.34;
        for (const zSign of [-1, 1]) {
          const wing = new THREE.Mesh(new THREE.PlaneGeometry(span, wingW), beltMat);
          wing.rotation.x = -Math.PI / 2 + zSign * -0.34;
          wing.position.set(0, topFlatY + 0.01, zSign * (beltW * 0.22 + wingW * 0.46));
          beltGroup.add(wing);
        }
        const bottomBelt = new THREE.Mesh(new THREE.PlaneGeometry(span, beltW), retBeltMat);
        bottomBelt.rotation.x = Math.PI / 2;
        bottomBelt.position.set(0, retY, 0);
        beltGroup.add(bottomBelt);
        const headWrap = new THREE.Mesh(new THREE.CylinderGeometry(headR + 0.04, headR + 0.04, beltW, 28, 1, true, Math.PI, Math.PI), beltMat);
        headWrap.rotation.x = Math.PI / 2;
        headWrap.position.set(headX, centerY, 0);
        beltGroup.add(headWrap);
        const tailWrap = new THREE.Mesh(new THREE.CylinderGeometry(tailR + 0.04, tailR + 0.04, beltW, 24, 1, true, 0, Math.PI), beltMat);
        tailWrap.rotation.x = Math.PI / 2;
        tailWrap.position.set(tailX, centerY - 0.04, 0);
        beltGroup.add(tailWrap);
        root.add(beltGroup);
        registerExplodable(beltGroup, [0, 2.3, 0], true, [0, topFlatY, 0]);

        // 8. Lightweight Flowing Iron Ore (42 chunks — only moves when conveyor is running!)
        const ORE_COUNT = 42;
        const oreGeo = new THREE.DodecahedronGeometry(0.088, 0);
        const oreMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.26, roughness: 0.88 });
        const oreMesh = new THREE.InstancedMesh(oreGeo, oreMat, ORE_COUNT);
        const orePalette = [0x4b2a1e, 0x623626, 0x733f2b, 0x3b231b, 0x854c36];
        const oreData = Array.from({ length: ORE_COUNT }, (_, i) => {
          oreMesh.setColorAt(i, new THREE.Color(orePalette[i % orePalette.length]));
          return {
            t: i / ORE_COUNT,
            zOff: (Math.random() - 0.5) * 1.1,
            scale: 0.65 + Math.random() * 0.95,
            rotSpeed: (Math.random() - 0.5) * 1.4,
            yJitter: Math.random() * 0.06,
          };
        });
        if (oreMesh.instanceColor) oreMesh.instanceColor.needsUpdate = true;
        beltGroup.add(oreMesh);

        // 9. Carrying & Return Idlers
        const carryIdlersGroup = new THREE.Group();
        for (const ix of [-4.4, -3.15, -1.9, -0.65, 0.6, 1.85, 3.1, 4.35]) {
          const rMid = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, beltW * 0.42, 10), imaOrangeMat);
          rMid.rotation.x = Math.PI / 2;
          rMid.position.set(ix, topFlatY - 0.17, 0);
          carryIdlersGroup.add(rMid);
          idlerRollers.push(rMid);
          for (const zSign of [-1, 1]) {
            const rw = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, beltW * 0.31, 10), imaOrangeMat);
            rw.rotation.x = Math.PI / 2 + zSign * 0.34;
            rw.position.set(ix, topFlatY - 0.07, zSign * (beltW * 0.36));
            carryIdlersGroup.add(rw);
            idlerRollers.push(rw);
          }
          const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, beltW + 0.48), darkSteelMat);
          bar.position.set(ix, centerY + 0.02, 0);
          carryIdlersGroup.add(bar);
        }
        root.add(carryIdlersGroup);
        registerExplodable(carryIdlersGroup, [0, 0.95, 0], true, [0, centerY + 0.02, 0]);

        const returnIdlersGroup = new THREE.Group();
        for (const rx of [-2.0, -0.2, 1.1, 3.4, 4.7]) {
          const rRet = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, beltW + 0.04, 10), steelMat);
          rRet.rotation.x = Math.PI / 2;
          rRet.position.set(rx, retY - 0.085, 0);
          returnIdlersGroup.add(rRet);
          idlerRollers.push(rRet);
          for (const zSign of [-1, 1]) {
            const br = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.06), darkSteelMat);
            br.position.set(rx, retY + 0.14, zSign * (beltW / 2 + 0.18));
            returnIdlersGroup.add(br);
          }
        }
        root.add(returnIdlersGroup);
        registerExplodable(returnIdlersGroup, [0, -0.78, 0], true, [1.1, retY, 0]);

        // 10. 3D IMA Scrapers + Fault Halo Rings on Failing/Restricted Equipment!
        const interactiveMeshes: Array<{ mesh: import('three').Object3D; eq: TreeEquipment }> = [];
        const calloutAnchors: Array<{
          eq: TreeEquipment;
          parentObj: import('three').Object3D;
          localOffset: import('three').Vector3;
          scaleTarget: import('three').Group;
        }> = [];

        const makeBladeMatForEq = (st: EquipmentLiveStatus) => {
          if (st.state === 'OPERANDO_OK') return bladeRedMat;
          const m = bladeRedMat.clone();
          m.emissive = new THREE.Color(st.hex);
          m.emissiveIntensity = st.state === 'PARALISADO' ? 0.5 : 0.25;
          faultBladeMats.push({ mat: m, isCritical: st.state === 'PARALISADO' });
          return m;
        };

        const addFaultRingIfNeeded = (group: import('three').Group, st: EquipmentLiveStatus) => {
          if (st.state === 'OPERANDO_OK') return;
          const mat = new THREE.MeshBasicMaterial({
            color: st.hex,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.72,
            depthWrite: false,
          });
          const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.02, 32), mat);
          ring.position.set(0, 0.06, beltW / 2 + 0.34);
          group.add(ring);
          faultRings.push({ ring, mat, isCritical: st.state === 'PARALISADO' });
        };

        const makeStatusMat = (st: EquipmentLiveStatus) =>
          new THREE.MeshStandardMaterial({
            color: st.hex,
            emissive: st.hex,
            emissiveIntensity: st.state === 'PARALISADO' ? 1.55 : 0.8,
            roughness: 0.2,
          });

        // 10A. Raspador Primário
        if (slots.primary) {
          const eq = slots.primary;
          const st = statusByEq[eq.id];
          const group = new THREE.Group();
          group.position.set(headX - headR - 0.08, centerY - 0.34, 0);
          const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, beltW + 0.72, 14), chromeMat);
          shaft.rotation.x = Math.PI / 2;
          group.add(shaft);
          const sMat = makeStatusMat(st);
          for (const zSign of [-1, 1]) {
            const mount = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.16), imaAmberMat);
            mount.position.set(-0.08, -0.06, zSign * (beltW / 2 + 0.29));
            group.add(mount);
            const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 12), sMat);
            beacon.position.set(-0.18, 0.15, zSign * (beltW / 2 + 0.32));
            group.add(beacon);
          }
          const bMat = makeBladeMatForEq(st);
          const segCount = Math.min(10, Math.max(3, eq.bladeQuantity || 6));
          const totalW = beltW - 0.1;
          const segW = totalW / segCount;
          const bladesHolder = new THREE.Group();
          bladesHolder.rotation.z = -0.62;
          bladesHolder.position.set(0.11, 0.14, 0);
          for (let i = 0; i < segCount; i++) {
            const seg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, segW - 0.025), bMat);
            seg.position.z = -totalW / 2 + segW * (i + 0.5);
            bladesHolder.add(seg);
            interactiveMeshes.push({ mesh: seg, eq });
          }
          group.add(bladesHolder);
          addFaultRingIfNeeded(group, st);
          root.add(group);
          registerExplodable(group, [-1.55, -0.25, 1.55], true, [0, 0, 0]);
          registerExplodable(bladesHolder, [-0.18, 0.42, 0], false);
          calloutAnchors.push({ eq, parentObj: group, localOffset: new THREE.Vector3(-0.15, 1.58, 0.75), scaleTarget: group });
        }

        // 10B. Raspador Secundário
        if (slots.secondary) {
          const eq = slots.secondary;
          const st = statusByEq[eq.id];
          const group = new THREE.Group();
          group.position.set(-3.4, retY - 0.15, 0);
          group.add(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, beltW + 0.72), steelMat));
          const sMat = makeStatusMat(st);
          for (const zSign of [-1, 1]) {
            const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.22, 12), imaAmberMat);
            sp.position.set(0, -0.04, zSign * (beltW / 2 + 0.29));
            group.add(sp);
            const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 12), sMat);
            beacon.position.set(0, -0.2, zSign * (beltW / 2 + 0.32));
            group.add(beacon);
          }
          const bMat = makeBladeMatForEq(st);
          const bladesBar = new THREE.Group();
          const segCount = Math.min(12, Math.max(4, eq.bladeQuantity || 10));
          const totalW = beltW - 0.1;
          const segW = totalW / segCount;
          for (let i = 0; i < segCount; i++) {
            const seg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.18, segW - 0.02), bMat);
            seg.position.set(0, 0.12, -totalW / 2 + segW * (i + 0.5));
            bladesBar.add(seg);
            interactiveMeshes.push({ mesh: seg, eq });
          }
          group.add(bladesBar);
          addFaultRingIfNeeded(group, st);
          root.add(group);
          registerExplodable(group, [0, -0.82, 2.05], true, [0, 0, 0]);
          registerExplodable(bladesBar, [0, 0.38, 0], false);
          calloutAnchors.push({ eq, parentObj: group, localOffset: new THREE.Vector3(0.85, 0.18, 0.95), scaleTarget: group });
        }

        // 10C. Limpador em V
        if (slots.cleaner) {
          const eq = slots.cleaner;
          const st = statusByEq[eq.id];
          const group = new THREE.Group();
          group.position.set(2.2, retY + 0.12, 0);
          const bMat = makeBladeMatForEq(st);
          const wingLen = beltW * 0.62;
          for (const zSign of [-1, 1]) {
            const wingGroup = new THREE.Group();
            const blade = new THREE.Mesh(new THREE.BoxGeometry(wingLen, 0.16, 0.08), bMat);
            blade.rotation.y = zSign * 0.68;
            blade.position.set(-0.28, -0.04, zSign * 0.46);
            wingGroup.add(blade);
            interactiveMeshes.push({ mesh: blade, eq });
            const arm = new THREE.Mesh(new THREE.BoxGeometry(wingLen, 0.08, 0.06), steelMat);
            arm.rotation.y = zSign * 0.68;
            arm.position.set(-0.28, 0.08, zSign * 0.46);
            wingGroup.add(arm);
            group.add(wingGroup);
            registerExplodable(wingGroup, [-0.15, -0.18, zSign * 0.36], false);
          }
          const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.34, 14), imaAmberMat);
          hinge.position.set(0.24, 0.02, 0);
          group.add(hinge);
          const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 12), makeStatusMat(st));
          beacon.position.set(0.24, 0.16, 0.99);
          group.add(beacon);
          const sideArm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, beltW + 0.64), darkSteelMat);
          sideArm.position.set(0.24, 0.16, 0);
          group.add(sideArm);
          addFaultRingIfNeeded(group, st);
          root.add(group);
          registerExplodable(group, [0.4, -0.68, 2.25], true, [0, 0, 0]);
          calloutAnchors.push({ eq, parentObj: group, localOffset: new THREE.Vector3(0, -0.25, 1.0), scaleTarget: group });
        }

        // ---- Animation Loop (auto-pauses when tab hidden!) ----
        const dummy = new THREE.Object3D();
        const projVec = new THREE.Vector3();
        const worldAnchor = new THREE.Vector3();
        let curExplode = 0;
        let curXray = 0;
        let prev = performance.now();
        let elapsed = 0;

        const hasFaultPulse = faultRings.length > 0;

        const updateCallouts = () => {
          const cw = host.clientWidth;
          const ch = host.clientHeight;
          for (const ap of calloutAnchors) {
            const el = calloutRefs.current[ap.eq.id];
            if (!el) continue;
            if (!showLabelsRef.current) {
              el.style.opacity = '0';
              el.style.pointerEvents = 'none';
              continue;
            }
            ap.parentObj.updateMatrixWorld(true);
            worldAnchor.copy(ap.localOffset).applyMatrix4(ap.parentObj.matrixWorld);
            projVec.copy(worldAnchor).project(camera);
            if (projVec.z > 1) {
              el.style.opacity = '0';
              el.style.pointerEvents = 'none';
              continue;
            }
            const sx = (projVec.x * 0.5 + 0.5) * cw;
            const sy = (-projVec.y * 0.5 + 0.5) * ch;
            const clampedX = Math.max(72, Math.min(cw - 72, sx));
            const clampedY = Math.max(72, Math.min(ch - 96, sy));
            el.style.opacity = '1';
            el.style.pointerEvents = 'auto';
            el.style.transform = `translate3d(${clampedX}px, ${clampedY}px, 0) translate(-50%, -50%)`;
          }
        };

        const renderFrame = (now: number) => {
          if (disposed) return;
          rafId = 0;

          if (document.visibilityState === 'hidden') {
            return;
          }

          const dt = Math.min(0.05, (now - prev) / 1000);
          prev = now;
          elapsed += dt;

          let keepGoing = runningRef.current || hasFaultPulse;

          // Smooth camera transition
          if (targetCamRef.current) {
            const tp = targetCamRef.current.pos;
            const tt = targetCamRef.current.target;
            camera.position.x += (tp[0] - camera.position.x) * 0.12;
            camera.position.y += (tp[1] - camera.position.y) * 0.12;
            camera.position.z += (tp[2] - camera.position.z) * 0.12;
            controls.target.x += (tt[0] - controls.target.x) * 0.12;
            controls.target.y += (tt[1] - controls.target.y) * 0.12;
            controls.target.z += (tt[2] - controls.target.z) * 0.12;
            const dist =
              Math.abs(tp[0] - camera.position.x) +
              Math.abs(tp[1] - camera.position.y) +
              Math.abs(tp[2] - camera.position.z);
            if (dist > 0.03) keepGoing = true;
            else targetCamRef.current = null;
          }

          const prevCam = camera.position.clone();
          controls.update();
          if (prevCam.distanceToSquared(camera.position) > 0.00001) keepGoing = true;

          // Explode & X-ray smooth interpolation
          const eDiff = explodeTargetRef.current - curExplode;
          if (Math.abs(eDiff) > 0.002) {
            curExplode += eDiff * 0.16;
            keepGoing = true;
          } else curExplode = explodeTargetRef.current;

          const xDiff = xrayTargetRef.current - curXray;
          if (Math.abs(xDiff) > 0.005) {
            curXray += xDiff * 0.18;
            keepGoing = true;
          } else curXray = xrayTargetRef.current;

          beltMat.opacity = 1 - curXray * 0.78;
          beltMat.depthWrite = beltMat.opacity > 0.6;
          retBeltMat.opacity = beltMat.opacity;
          retBeltMat.depthWrite = beltMat.depthWrite;
          hoodMat.opacity = 0.92 - curXray * 0.76;
          hoodMat.depthWrite = hoodMat.opacity > 0.6;

          const showLines = curExplode > 0.02;
          guideLineMat.opacity = Math.min(0.62, curExplode * 0.75);
          for (const p of explodables) {
            p.obj.position.set(
              p.base[0] + p.offset[0] * curExplode,
              p.base[1] + p.offset[1] * curExplode,
              p.base[2] + p.offset[2] * curExplode
            );
            if (p.line && p.lineAnchorOffset) {
              p.line.visible = showLines;
              if (showLines) {
                const pa = p.line.geometry.getAttribute('position') as import('three').BufferAttribute;
                pa.setXYZ(
                  1,
                  p.obj.position.x + p.lineAnchorOffset[0],
                  p.obj.position.y + p.lineAnchorOffset[1],
                  p.obj.position.z + p.lineAnchorOffset[2]
                );
                pa.needsUpdate = true;
                p.line.computeLineDistances();
              }
            }
          }

          // Coupled Live Conveyor Motion! (STOPS DEAD when PARALISADO!)
          const speed = Math.min(2.0, Math.max(0.55, (tag?.beltSpeedMs ?? 3.2) / 3.0)) * speedMultRef.current;
          if (runningRef.current && speed > 0) {
            beltTex.offset.x += dt * 0.56 * speed;
            retBeltTex.offset.x -= dt * 0.56 * speed;
            for (const d of rotatingDrums) d.obj.rotation.z += dt * 1.4 * speed * d.mult;
            for (const r of idlerRollers) r.rotation.y += dt * 4.2 * speed;
          }

          // Iron ore flow (freezes cleanly on the belt when conveyor is PARALISADO!)
          for (let i = 0; i < ORE_COUNT; i++) {
            const o = oreData[i];
            if (runningRef.current && speed > 0) {
              o.t = (o.t + dt * 0.14 * speed) % 1;
            }
            let ox = 0;
            let oy = 0;
            const oz = o.zOff;
            if (o.t < 0.84) {
              const u = o.t / 0.84;
              ox = tailX - 0.55 - u * (span - 0.55);
              oy = topFlatY - 0.02 + Math.abs(oz) * 0.12 + o.yJitter;
            } else {
              const u = (o.t - 0.84) / 0.16;
              ox = headX - 0.1 - u * 1.05;
              oy = topFlatY - 0.1 - u * u * 2.1;
            }
            dummy.position.set(ox, Math.max(0.14, oy), oz);
            dummy.rotation.set(elapsed * (runningRef.current ? o.rotSpeed : 0), elapsed * (runningRef.current ? o.rotSpeed * 0.7 : 0), 0);
            dummy.scale.setScalar(o.scale * (o.t > 0.96 ? 1 - (o.t - 0.96) * 20 : 1));
            dummy.updateMatrix();
            oreMesh.setMatrixAt(i, dummy.matrix);
          }
          oreMesh.instanceMatrix.needsUpdate = true;

          // Calm breathing pulse on fault ring & faulty blade when PARALISADO or COM_RESTRICAO!
          for (const fr of faultRings) {
            const freq = fr.isCritical ? 2.2 : 1.4;
            const phase = (elapsed * freq * 0.5) % 1;
            const s = 0.75 + phase * 1.15;
            fr.ring.scale.setScalar(s);
            fr.mat.opacity = (1 - phase) * (fr.isCritical ? 0.78 : 0.55);
          }
          for (const fb of faultBladeMats) {
            const wave = Math.sin(elapsed * (fb.isCritical ? 2.5 : 1.5)) * 0.5 + 0.5;
            fb.mat.emissiveIntensity = fb.isCritical ? 0.28 + wave * 0.65 : 0.15 + wave * 0.28;
          }

          for (const ap of calloutAnchors) {
            const isH = hoveredIdRef.current === ap.eq.id;
            const targetS = isH ? 1.06 : 1.0;
            const ds = targetS - ap.scaleTarget.scale.x;
            if (Math.abs(ds) > 0.003) {
              ap.scaleTarget.scale.setScalar(ap.scaleTarget.scale.x + ds * 0.25);
              keepGoing = true;
            }
          }

          renderer.render(scene, camera);
          updateCallouts();

          if (keepGoing) {
            rafId = requestAnimationFrame(renderFrame);
          }
        };

        const kickRender = () => {
          if (!disposed && rafId === 0) {
            prev = performance.now();
            rafId = requestAnimationFrame(renderFrame);
          }
        };
        kickRenderRef.current = kickRender;

        const onVis = () => {
          if (document.visibilityState === 'visible') kickRender();
        };
        document.addEventListener('visibilitychange', onVis);
        controls.addEventListener('change', kickRender);
        controls.addEventListener('start', () => {
          targetCamRef.current = null;
          kickRender();
        });

        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        const onPointerMove = (e: PointerEvent) => {
          const rect = renderer.domElement.getBoundingClientRect();
          pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointer, camera);
          const hits = raycaster.intersectObjects(interactiveMeshes.map((i) => i.mesh), false);
          if (hits.length > 0) {
            const match = interactiveMeshes.find((i) => i.mesh === hits[0].object);
            renderer.domElement.style.cursor = 'pointer';
            if (hoveredIdRef.current !== (match?.eq.id ?? null)) setHoveredId(match?.eq.id ?? null);
          } else {
            renderer.domElement.style.cursor = 'grab';
            if (hoveredIdRef.current !== null) setHoveredId(null);
          }
        };
        const onClick = (e: MouseEvent) => {
          const rect = renderer.domElement.getBoundingClientRect();
          pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointer, camera);
          const hits = raycaster.intersectObjects(interactiveMeshes.map((i) => i.mesh), false);
          if (hits.length > 0) {
            const match = interactiveMeshes.find((i) => i.mesh === hits[0].object);
            if (match) onSelectRef.current?.(match.eq);
          }
        };
        renderer.domElement.addEventListener('pointermove', onPointerMove);
        renderer.domElement.addEventListener('click', onClick);

        const resize = () => {
          if (disposed || !canvasHostRef.current) return;
          const nw = Math.max(240, canvasHostRef.current.clientWidth || 500);
          const nh = Math.max(220, canvasHostRef.current.clientHeight || 320);
          camera.aspect = nw / nh;
          camera.updateProjectionMatrix();
          renderer.setSize(nw, nh);
          kickRender();
        };
        const ro = new ResizeObserver(resize);
        ro.observe(host);

        kickRender();

        cleanupFns = [
          () => {
            kickRenderRef.current = null;
          },
          () => document.removeEventListener('visibilitychange', onVis),
          () => ro.disconnect(),
          () => renderer.domElement.removeEventListener('pointermove', onPointerMove),
          () => renderer.domElement.removeEventListener('click', onClick),
          () => controls.dispose(),
          () => {
            beltTex.dispose();
            retBeltTex.dispose();
            laggingTex.dispose();
            glowTex.dispose();
            envMap?.dispose();
            oreGeo.dispose();
            oreMat.dispose();
            guideLineMat.dispose();
            guideLines.forEach((l) => l.geometry.dispose());
            faultRings.forEach((f) => f.mat.dispose());
            faultBladeMats.forEach((f) => f.mat.dispose());
            renderer.dispose();
          },
        ];
      } catch (err) {
        console.warn('[ConveyorDigitalTwin3D] WebGL unavailable, falling back to 2D schematic.', err);
        if (!disposed) setWebglFailed(true);
      }
    })();

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      cleanupFns.forEach((fn) => fn());
    };
  }, [activated, tag?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (webglFailed && fallback) {
    return <>{fallback}</>;
  }

  // ==================== LIGHTWEIGHT ON-DEMAND LAUNCHER (ZERO WEBGL UNTIL CLICK!) ====================
  if (!activated) {
    const isStopped = conveyorLive.state === 'PARALISADO';
    const isRestricted = conveyorLive.state === 'COM_RESTRICAO';
    const accentBorder = isStopped
      ? 'border-red-500/60'
      : isRestricted
        ? 'border-amber-400/55'
        : 'border-sky-400/35';

    return (
      <div
        className={`relative w-full h-[250px] sm:h-[265px] rounded-xl overflow-hidden border ${accentBorder} shadow-md flex flex-col justify-between p-4`}
        style={{
          background: isStopped
            ? 'radial-gradient(circle at 22% 30%, #3F1018 0%, #160A18 55%, #06101F 100%)'
            : isRestricted
              ? 'radial-gradient(circle at 22% 30%, #38250A 0%, #141928 58%, #06101F 100%)'
              : 'radial-gradient(circle at 50% 35%, #0F2E57 0%, #071933 60%, #030B18 100%)',
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/10 text-sky-100 border border-white/15">
              <Box className="w-3 h-3 text-[#F97316]" />
              Gêmeo Digital 3D sob demanda
            </div>
            <div className="mt-2 flex items-center gap-2">
              {isStopped ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-black text-red-300">
                  <AlertOctagon className="w-4 h-4 text-red-400" />
                  PARALISADO — Falha em {conveyorLive.faultTitle}
                </span>
              ) : isRestricted ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-black text-amber-300">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  OPERANDO COM RESTRIÇÃO — {conveyorLive.faultTitle}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-black text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  EM OPERAÇÃO — Sem falhas reportadas
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-slate-300 leading-snug line-clamp-2 max-w-[380px]">
              {conveyorLive.reason}
              {conveyorLive.executorName ? ` • Inspetor: ${conveyorLive.executorName}` : ''}
            </p>
          </div>
        </div>

        {/* Mini component summary pills */}
        <div className="flex flex-wrap gap-1.5">
          {[slots.primary, slots.secondary, slots.cleaner].filter(Boolean).map((eq) => {
            const st = statusByEq[eq!.id];
            return (
              <span
                key={eq!.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#04142C]/75 border border-white/15 text-[10.5px] font-bold text-white"
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: st.css }} />
                {eq!.model} ({eq!.bladeQuantity}x)
                {st.remainingPct != null && (
                  <span style={{ color: st.css }}>{st.remainingPct}%</span>
                )}
              </span>
            );
          })}
        </div>

        {/* Primary Launch CTA */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
          <span className="text-[10px] text-sky-200/70">
            Modo leve: 3D carrega somente ao clicar
          </span>
          <button
            type="button"
            onClick={() => setActivated(true)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-white font-extrabold text-xs shadow-lg transition cursor-pointer hover:brightness-110 ${
              isStopped
                ? 'bg-gradient-to-r from-red-600 to-rose-600 shadow-red-600/30'
                : 'bg-gradient-to-r from-[#F97316] to-[#EA580C] shadow-orange-500/25'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-white" />
            {isStopped ? 'Ver Local da Falha em 3D' : 'Abrir Animação 3D'}
          </button>
        </div>
      </div>
    );
  }

  const calloutItems = [
    slots.primary && { eq: slots.primary, shortTitle: 'Rasp. Primário' },
    slots.secondary && { eq: slots.secondary, shortTitle: 'Rasp. Secundário' },
    slots.cleaner && { eq: slots.cleaner, shortTitle: 'Limpador em V' },
  ].filter(Boolean) as Array<{ eq: TreeEquipment; shortTitle: string }>;

  const isExploded = explodePct > 5;
  const isStopped = conveyorLive.state === 'PARALISADO';

  const viewerContent = (
    <div
      className={`relative w-full overflow-hidden select-none border shadow-xl ${
        isStopped ? 'border-red-500/60' : 'border-sky-400/25'
      } ${fullscreen ? 'h-full rounded-2xl' : 'h-[335px] sm:h-[355px] rounded-xl'}`}
      style={{
        background: isStopped
          ? 'radial-gradient(ellipse at 45% 42%, #2B0D16 0%, #0C152B 58%, #030B18 100%)'
          : 'radial-gradient(ellipse at 50% 42%, #0E2B52 0%, #071933 54%, #030B18 100%)',
      }}
    >
      <div ref={canvasHostRef} className="absolute inset-0 w-full h-full" />

      {/* Projected 3D Callouts (highlights faulty equipment!) */}
      {calloutItems.map(({ eq, shortTitle }) => {
        const st = statusByEq[eq.id];
        const isHovered = hoveredId === eq.id;
        const isFaulty = st.state === 'PARALISADO';
        return (
          <button
            key={eq.id}
            ref={(el) => {
              calloutRefs.current[eq.id] = el;
            }}
            type="button"
            onClick={() => onSelectEquipment?.(eq)}
            onMouseEnter={() => setHoveredId(eq.id)}
            onMouseLeave={() => setHoveredId(null)}
            style={{ opacity: 0, willChange: 'transform, opacity' }}
            className={`absolute top-0 left-0 z-10 text-left px-2 py-1 rounded-lg backdrop-blur-md border transition-colors cursor-pointer shadow-lg ${
              isFaulty
                ? 'bg-red-950/92 border-red-400 shadow-red-600/40'
                : isHovered
                  ? 'bg-[#082447]/95 border-[#F97316] shadow-orange-500/25'
                  : 'bg-[#04142C]/84 border-sky-300/35 hover:border-[#F97316]'
            }`}
          >
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${isFaulty ? 'cco-ping-calm' : ''}`}
                style={{ backgroundColor: st.css, boxShadow: `0 0 6px ${st.css}` }}
              />
              <span className="text-[9.5px] font-bold text-sky-100/95 leading-none">
                {isFaulty ? `⚠ FALHA · ${shortTitle}` : shortTitle}
              </span>
            </div>
            <div className="text-[10.5px] font-black text-white leading-tight mt-0.5 whitespace-nowrap">
              {eq.model} <span className="font-bold text-orange-300">({eq.bladeQuantity}x)</span>
              {st.remainingPct != null && (
                <span className="ml-1.5 text-[9.5px] font-bold" style={{ color: st.css }}>
                  {st.remainingPct}%
                </span>
              )}
            </div>
            {isFaulty && (
              <div className="text-[8.5px] font-semibold text-red-200 max-w-[140px] truncate mt-0.5">
                {st.reason}
              </div>
            )}
          </button>
        );
      })}

      {/* Top-Left Live Status Banner (coupled to executor checklist!) */}
      <div className="absolute top-2.5 left-2.5 z-20 pointer-events-none flex flex-col gap-0.5 max-w-[56%]">
        <div
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full backdrop-blur-md border text-[9.5px] font-black uppercase tracking-wider w-fit ${
            isStopped
              ? 'bg-red-950/90 border-red-400/70 text-red-200'
              : conveyorLive.state === 'COM_RESTRICAO'
                ? 'bg-amber-950/88 border-amber-400/60 text-amber-200'
                : 'bg-[#04142C]/84 border-emerald-400/45 text-emerald-200'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isStopped ? 'bg-red-400' : conveyorLive.state === 'COM_RESTRICAO' ? 'bg-amber-400' : 'bg-emerald-400'
            }`}
          />
          {isStopped
            ? 'PARADO — FALHA DETECTADA'
            : conveyorLive.state === 'COM_RESTRICAO'
              ? 'RESTRIÇÃO · VEL. REDUZIDA'
              : 'EM OPERAÇÃO'}
          {tag?.code && <span className="text-white/80">· {tag.code}</span>}
        </div>
        {isStopped && (
          <div className="px-2 text-[9px] font-semibold text-red-200/95 truncate drop-shadow">
            {conveyorLive.faultTitle}: {conveyorLive.reason}
            {conveyorLive.executorName ? ` (${conveyorLive.executorName})` : ''}
          </div>
        )}
      </div>

      {/* Top-Right Controls */}
      <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1 flex-wrap justify-end">
        {!isStopped && (
          <button
            type="button"
            onClick={() => setManualPause((p) => !p)}
            title={manualPause ? 'Retomar animação' : 'Pausar animação'}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#04142C]/84 hover:bg-[#0D305C] border border-sky-300/25 text-white text-[10px] font-bold backdrop-blur-md transition cursor-pointer"
          >
            {manualPause ? <Play className="w-3 h-3 text-orange-400" /> : <Pause className="w-3 h-3 text-emerald-400" />}
          </button>
        )}
        <button
          type="button"
          onClick={toggleExplode}
          title={isExploded ? 'Montar transportador' : 'Abrir vista explodida'}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-extrabold backdrop-blur-md transition cursor-pointer shadow ${
            isExploded
              ? 'bg-[#F97316] border-orange-300 text-white'
              : 'bg-[#04142C]/85 hover:bg-[#F97316] border-sky-300/35 text-white'
          }`}
        >
          {isExploded ? <Shrink className="w-3 h-3" /> : <Expand className="w-3 h-3" />}
          <span>{isExploded ? 'Montar' : 'Explodir'}</span>
        </button>
        <button
          type="button"
          onClick={() => setXray((x) => !x)}
          title="Modo Raio-X"
          className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-lg border text-[10px] font-bold backdrop-blur-md transition cursor-pointer ${
            xray ? 'bg-sky-500/85 border-sky-200 text-white' : 'bg-[#04142C]/84 hover:bg-[#0D305C] border-sky-300/25 text-sky-100'
          }`}
        >
          <Eye className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => setShowLabels((l) => !l)}
          title={showLabels ? 'Ocultar rótulos' : 'Mostrar rótulos'}
          className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-lg border text-[10px] font-bold backdrop-blur-md transition cursor-pointer ${
            showLabels ? 'bg-[#04142C]/84 hover:bg-[#0D305C] border-sky-300/25 text-sky-100' : 'bg-slate-800/70 border-slate-500/40 text-slate-300'
          }`}
        >
          <Tag className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => setFullscreen((f) => !f)}
          title={fullscreen ? 'Sair da tela cheia' : 'Expandir em tela cheia'}
          className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#04142C]/84 hover:bg-[#F97316] border border-sky-300/25 text-white text-[10px] font-bold backdrop-blur-md transition cursor-pointer"
        >
          {fullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
        </button>
        {!fullscreen && (
          <button
            type="button"
            onClick={() => setActivated(false)}
            title="Fechar 3D para economizar memória"
            className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#04142C]/84 hover:bg-red-600 border border-sky-300/25 text-sky-100 hover:text-white text-[10px] font-bold backdrop-blur-md transition cursor-pointer"
          >
            <Power className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Bottom Dock: Explode Slider + Camera Presets */}
      <div className="absolute bottom-2.5 left-2.5 right-2.5 z-20 flex flex-col gap-1.5 pointer-events-none">
        <div className="flex items-center gap-2 bg-[#04142C]/86 backdrop-blur-md border border-sky-300/25 rounded-full px-3 py-1 pointer-events-auto w-fit max-w-full">
          <Layers className="w-3 h-3 text-[#F97316] shrink-0" />
          <span className="text-[9.5px] font-bold text-sky-100 whitespace-nowrap">Explosão</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={explodePct}
            aria-label="Abrir vista explodida"
            onChange={(e) => setExplodePct(Number(e.target.value))}
            className="w-24 sm:w-32 accent-[#F97316] cursor-pointer h-1.5"
          />
          <span className="text-[9.5px] font-black text-orange-300 w-8 text-right tabular-nums">
            {explodePct}%
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-0.5 bg-[#04142C]/84 backdrop-blur-md border border-sky-300/25 rounded-full p-1 pointer-events-auto flex-wrap sm:flex-nowrap">
            {(
              [
                'iso',
                ...(slots.primary ? ['primary'] : []),
                ...(slots.secondary ? ['secondary'] : []),
                ...(slots.cleaner ? ['cleaner'] : []),
                'drum',
                'side',
              ] as CameraPreset[]
            ).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => goPreset(key)}
                className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold whitespace-nowrap transition cursor-pointer ${
                  conveyorLive.faultSlot === key && isStopped
                    ? activePreset === key
                      ? 'bg-red-600 text-white shadow'
                      : 'text-red-300 hover:bg-red-500/20'
                    : activePreset === key
                      ? 'bg-[#F97316] text-white shadow'
                      : 'text-sky-100/85 hover:bg-white/10'
                }`}
              >
                {conveyorLive.faultSlot === key && isStopped ? `⚠ ${CAMERA_PRESETS[key].label}` : CAMERA_PRESETS[key].label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setExplodePct(0);
                goPreset('iso');
              }}
              title="Montar e resetar câmera"
              className="p-1 rounded-full text-sky-200/80 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>

          {fullscreen && (
            <span className="hidden md:inline-block text-[10px] font-semibold text-sky-200/75 bg-[#04142C]/65 px-2.5 py-1 rounded-full whitespace-nowrap">
              {isStopped ? 'Parado no local da falha · ' : ''}Arraste 360° · Scroll zoom
            </span>
          )}
        </div>
      </div>
    </div>
  );

  const stageClasses = fullscreen
    ? 'fixed inset-0 z-[100] bg-slate-950/90 backdrop-blur-sm p-3 sm:p-6 flex flex-col gap-2'
    : 'relative w-full';

  return (
    <div className={stageClasses}>
      {fullscreen && (
        <div className="flex items-center justify-between text-white px-1 shrink-0">
          <div className="flex items-center gap-2">
            <Box className="w-4 h-4 text-[#F97316]" />
            <span className="text-sm font-extrabold">
              Gêmeo Digital 3D {tag?.code ? `— ${tag.code}` : ''}
              {isStopped && conveyorLive.faultTitle ? ` · ⚠ PARADO EM ${conveyorLive.faultTitle.toUpperCase()}` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setFullscreen(false)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            Fechar (ESC)
          </button>
        </div>
      )}
      <div className={fullscreen ? 'flex-1 min-h-0' : 'w-full'}>{viewerContent}</div>
    </div>
  );
}

'use client';

import React from 'react';
import type { TreeEquipment, TreeTag } from './AssetTree';
import { ConveyorDigitalTwin3D, type ConveyorActivityHint } from './ConveyorDigitalTwin3D';

/* ---------- 1. Isometric 3D Red Scraper & V-Plow SVG Icons ---------- */
export function Scraper3DIcon({
  type,
  size = 'sm',
}: {
  type?: string | null;
  size?: 'xs' | 'sm' | 'lg';
}) {
  const t = (type ?? '').toLowerCase();
  const isV = t.includes('limpador') || t.includes('retorno') || t === 'v';
  const dims =
    size === 'lg'
      ? { w: 92, h: 56 }
      : size === 'xs'
        ? { w: 20, h: 13 }
        : { w: 34, h: 20 };

  if (isV) {
    return (
      <svg
        width={dims.w}
        height={dims.h}
        viewBox="0 0 92 56"
        fill="none"
        className="shrink-0"
      >
        {/* Metallic frame */}
        <path d="M16 14L44 38L80 18" stroke="#64748B" strokeWidth="4" strokeLinecap="round" />
        {/* Red polyurethane V-plow blades */}
        <path d="M12 18L44 45L44 35L14 10Z" fill="#DC2626" />
        <path d="M44 45L82 23L82 14L44 35Z" fill="#EF4444" />
        {/* Mounting brackets */}
        <circle cx="44" cy="41" r="3.5" fill="#334155" />
        <rect x="39" y="6" width="10" height="6" rx="1.5" fill="#475569" />
      </svg>
    );
  }

  return (
    <svg
      width={dims.w}
      height={dims.h}
      viewBox="0 0 92 56"
      fill="none"
      className="shrink-0"
    >
      {/* Metallic main shaft & tensioner mounts */}
      <path d="M8 42L84 18" stroke="#64748B" strokeWidth="5.5" strokeLinecap="round" />
      <rect x="16" y="38" width="7" height="11" rx="1.5" fill="#334155" />
      <rect x="65" y="22" width="7" height="11" rx="1.5" fill="#334155" />
      {/* Isometric 3D Red Polyurethane Segmented Blade Bar */}
      <path d="M11 25L79 4L83 16L15 38Z" fill="#DC2626" />
      <path d="M8 22L76 1L79 4L11 25Z" fill="#F87171" />
      {/* Segment divider lines */}
      <line x1="28" y1="19" x2="31" y2="32" stroke="#991B1B" strokeWidth="1.3" />
      <line x1="46" y1="14" x2="49" y2="26" stroke="#991B1B" strokeWidth="1.3" />
      <line x1="63" y1="9" x2="66" y2="21" stroke="#991B1B" strokeWidth="1.3" />
    </svg>
  );
}

export function getScraperPositionLabel(eq: Pick<TreeEquipment, 'scraperPosition' | 'equipmentType' | 'notes'>): string {
  const pos = (eq.scraperPosition ?? '').toUpperCase();
  const t = (eq.equipmentType ?? '').toLowerCase();
  if (pos === 'PRIMARIO' || t.includes('primário') || t.includes('primario')) return 'Tambor de descarga';
  if (pos === 'SECUNDARIO' || t.includes('secundário') || t.includes('secundario')) return 'Após o primário';
  if (pos === 'TERCIARIO' || t.includes('terciário')) return 'Limpeza fina pós-secundário';
  if (pos === 'RETORNO_V' || pos === 'RETORNO_DIAGONAL' || t.includes('limpador')) return 'Retorno da correia';
  return eq.notes?.slice(0, 32) || 'Transportador';
}

/* ---------- 2. Interactive 3D Conveyor Digital Twin (with 2D SVG Fallback) ---------- */
export function ConveyorSchematic({
  equipments,
  tag,
  activities,
  onSelectEquipment,
}: {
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
}) {
  const svgFallback = (
    <ConveyorSchematic2D equipments={equipments} onSelectEquipment={onSelectEquipment} />
  );
  return (
    <ConveyorDigitalTwin3D
      equipments={equipments}
      tag={tag}
      activities={activities}
      onSelectEquipment={onSelectEquipment}
      fallback={svgFallback}
    />
  );
}

function ConveyorSchematic2D({
  equipments,
  onSelectEquipment,
}: {
  equipments: TreeEquipment[];
  onSelectEquipment?: (eq: TreeEquipment) => void;
}) {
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

  return (
    <div className="w-full">
      <svg
        viewBox="0 0 560 225"
        className="w-full h-auto select-none"
        fill="none"
      >
        <defs>
          <linearGradient id="beltTopGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#374151" />
            <stop offset="100%" stopColor="#1F2937" />
          </linearGradient>
          <linearGradient id="beltSideGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#111827" />
            <stop offset="100%" stopColor="#27303F" />
          </linearGradient>
          <linearGradient id="calloutGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#F1F5F9" />
          </linearGradient>
        </defs>

        {/* Top Callout 1: Raspador Primário */}
        {primary && (
          <g
            onClick={() => onSelectEquipment?.(primary)}
            className="cursor-pointer group"
          >
            <rect
              x="128"
              y="10"
              width="116"
              height="64"
              rx="7"
              fill="url(#calloutGrad)"
              stroke="#94A3B8"
              strokeWidth="1.4"
              className="group-hover:stroke-[#0D6EFD]"
            />
            <text x="186" y="30" textAnchor="middle" fill="#0F172A" fontSize="12.5" fontWeight="700">
              Raspador
            </text>
            <text x="186" y="46" textAnchor="middle" fill="#0F172A" fontSize="12.5" fontWeight="700">
              Primário
            </text>
            <text x="186" y="63" textAnchor="middle" fill="#0F172A" fontSize="12.5" fontWeight="800">
              {primary.model} ({primary.bladeQuantity}x)
            </text>
            <line x1="120" y1="120" x2="146" y2="74" stroke="#1E88E5" strokeWidth="2" />
          </g>
        )}

        {/* Top Callout 2: Raspador Secundário */}
        {secondary && (
          <g
            onClick={() => onSelectEquipment?.(secondary)}
            className="cursor-pointer group"
          >
            <rect
              x="362"
              y="10"
              width="120"
              height="64"
              rx="7"
              fill="url(#calloutGrad)"
              stroke="#94A3B8"
              strokeWidth="1.4"
              className="group-hover:stroke-[#0D6EFD]"
            />
            <text x="422" y="30" textAnchor="middle" fill="#0F172A" fontSize="12.5" fontWeight="700">
              Raspador
            </text>
            <text x="422" y="46" textAnchor="middle" fill="#0F172A" fontSize="12.5" fontWeight="700">
              Secundário
            </text>
            <text x="422" y="63" textAnchor="middle" fill="#0F172A" fontSize="12.5" fontWeight="800">
              {secondary.model} ({secondary.bladeQuantity}x)
            </text>
            <line x1="364" y1="120" x2="386" y2="74" stroke="#1E88E5" strokeWidth="2" />
          </g>
        )}

        {/* 3D Perspective Top Surface of Conveyor Belt */}
        <polygon
          points="72,115 96,104 510,104 494,115"
          fill="url(#beltTopGrad)"
          stroke="#1F2937"
          strokeWidth="1"
        />

        {/* Tail Cover / Hood on Right */}
        <path
          d="M484 102L518 102L530 112L524 134L488 134Z"
          fill="#374151"
          stroke="#111827"
          strokeWidth="1.8"
        />
        <ellipse cx="516" cy="123" rx="11" ry="11" fill="#4B5563" stroke="#111827" strokeWidth="2" />
        <circle cx="516" cy="123" r="4" fill="#9CA3AF" />

        {/* Main Front Side Loop of Endless Belt */}
        <rect
          x="56"
          y="114"
          width="464"
          height="24"
          rx="12"
          fill="url(#beltSideGrad)"
          stroke="#0F172A"
          strokeWidth="2"
        />
        {/* Inner structural stringer rail */}
        <line x1="88" y1="126" x2="496" y2="126" stroke="#475569" strokeWidth="2.5" />

        {/* Return Idlers & Vertical Stand Posts */}
        {[168, 232, 342, 412, 476].map((x) => (
          <g key={x}>
            <line x1={x} y1="138" x2={x} y2="155" stroke="#475569" strokeWidth="3" />
            <line x1={x - 5} y1="155" x2={x + 5} y2="155" stroke="#334155" strokeWidth="2" />
            <circle cx={x} cy="139" r="3" fill="#94A3B8" stroke="#1E293B" strokeWidth="1" />
          </g>
        ))}

        {/* Head / Discharge Drum (Left) */}
        <circle cx="66" cy="132" r="21" fill="#4B5563" stroke="#1E293B" strokeWidth="3" />
        <circle cx="66" cy="132" r="13" fill="#64748B" />

        {/* Golden-Amber Bearing Support Pedestal (Left) */}
        <rect x="34" y="160" width="60" height="12" rx="2" fill="#F59E0B" stroke="#D97706" strokeWidth="1.2" />
        <path
          d="M54 132C54 125.4 59.4 120 66 120C72.6 120 78 125.4 78 132L83 160H49L54 132Z"
          fill="#FBBF24"
          stroke="#D97706"
          strokeWidth="1.4"
        />
        <circle cx="66" cy="132" r="4.5" fill="#1E293B" />

        {/* Red Scraper Block 1: Primary Scraper + Blue Pointer Dot */}
        {primary && (
          <g onClick={() => onSelectEquipment?.(primary)} className="cursor-pointer">
            <rect x="94" y="121" width="52" height="11" rx="1.5" fill="#DC2626" />
            <circle cx="120" cy="120" r="5" fill="#1E88E5" stroke="#FFFFFF" strokeWidth="1.5" />
          </g>
        )}

        {/* Red Scraper Block 2: Secondary Scraper + Blue Pointer Dot */}
        {secondary && (
          <g onClick={() => onSelectEquipment?.(secondary)} className="cursor-pointer">
            <rect x="338" y="121" width="52" height="11" rx="1.5" fill="#DC2626" />
            <circle cx="364" cy="120" r="5" fill="#1E88E5" stroke="#FFFFFF" strokeWidth="1.5" />
          </g>
        )}

        {/* Red Scraper Block 3: Return V-Cleaner + Bottom Callout */}
        {cleaner && (
          <g onClick={() => onSelectEquipment?.(cleaner)} className="cursor-pointer group">
            <rect x="256" y="136" width="54" height="9" rx="1.5" fill="#DC2626" />
            <line x1="290" y1="147" x2="334" y2="188" stroke="#1E88E5" strokeWidth="2" />
            <circle cx="290" cy="147" r="5" fill="#1E88E5" stroke="#FFFFFF" strokeWidth="1.5" />
            <rect
              x="334"
              y="165"
              width="112"
              height="50"
              rx="7"
              fill="url(#calloutGrad)"
              stroke="#94A3B8"
              strokeWidth="1.4"
              className="group-hover:stroke-[#0D6EFD]"
            />
            <text x="390" y="187" textAnchor="middle" fill="#0F172A" fontSize="12.5" fontWeight="700">
              {cleaner.equipmentType.replace(/\s*\(em V\)/i, '')}
            </text>
            <text x="390" y="205" textAnchor="middle" fill="#0F172A" fontSize="12.5" fontWeight="800">
              {cleaner.model} ({cleaner.bladeQuantity}x)
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

/* ---------- 3. Linear Wear Curve & Projection Chart (Image 2) ---------- */
export function WearCurveChart({
  initialMm = 100,
  currentMm = 76,
  limitMm = 40,
  currentHours = 1200,
  projectedTotalHours = 3000,
  measuredPoints,
}: {
  initialMm?: number;
  currentMm?: number;
  limitMm?: number;
  currentHours?: number;
  projectedTotalHours?: number;
  measuredPoints?: Array<{ hours: number; mm: number }>;
}) {
  const maxH = Math.max(projectedTotalHours, currentHours * 1.4, 600);
  const yMin = 30;
  const yMax = Math.max(100, initialMm);

  const plotLeft = 46;
  const plotRight = 342;
  const plotTop = 26;
  const plotBottom = 166;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;

  const toX = (h: number) => plotLeft + Math.min(1, Math.max(0, h / maxH)) * plotW;
  const toY = (mm: number) =>
    plotBottom - Math.min(1, Math.max(0, (mm - yMin) / (yMax - yMin))) * plotH;

  const pts =
    measuredPoints && measuredPoints.length >= 2
      ? measuredPoints
      : [
          { hours: 0, mm: initialMm },
          ...(currentHours > 0
            ? [
                { hours: Math.round(currentHours * 0.33), mm: Math.round(initialMm - (initialMm - currentMm) * 0.33) },
                { hours: Math.round(currentHours * 0.66), mm: Math.round(initialMm - (initialMm - currentMm) * 0.66) },
                { hours: currentHours, mm: currentMm },
              ]
            : []),
        ];

  const lastPt = pts[pts.length - 1] ?? { hours: currentHours, mm: currentMm };
  const measuredPolyline = pts.map((p) => `${toX(p.hours)},${toY(p.mm)}`).join(' ');
  const wearPercent = Math.max(
    0,
    Math.min(100, Math.round(((initialMm - lastPt.mm) / Math.max(1, initialMm)) * 100))
  );

  const yTicks = [100, 90, 80, 70, 60, 50, 40, 30];
  const xStep = Math.round(maxH / 5 / 100) * 100 || 500;
  const xTicks = [0, xStep, xStep * 2, xStep * 3, xStep * 4, maxH];

  const cx = toX(lastPt.hours);
  const cy = toY(lastPt.mm);
  const bubbleX = Math.min(plotRight - 118, Math.max(plotLeft + 10, cx - 10));
  const bubbleY = Math.max(8, cy - 64);

  return (
    <div className="w-full">
      <svg viewBox="0 0 365 220" className="w-full h-auto select-none" fill="none">
        {/* Horizontal grid lines */}
        {yTicks.map((yv) => (
          <g key={yv}>
            <line
              x1={plotLeft}
              y1={toY(yv)}
              x2={plotRight}
              y2={toY(yv)}
              stroke="#E2E8F0"
              strokeWidth="1"
            />
            <text
              x={plotLeft - 6}
              y={toY(yv) + 3.5}
              textAnchor="end"
              fill="#475569"
              fontSize="9.5"
            >
              {yv}
            </text>
          </g>
        ))}

        {/* Axes */}
        <line x1={plotLeft} y1={plotTop} x2={plotLeft} y2={plotBottom} stroke="#64748B" strokeWidth="1.3" />
        <line x1={plotLeft} y1={plotBottom} x2={plotRight} y2={plotBottom} stroke="#64748B" strokeWidth="1.3" />

        {/* Y-Axis title */}
        <text
          x="13"
          y={(plotTop + plotBottom) / 2}
          textAnchor="middle"
          fill="#334155"
          fontSize="10"
          fontWeight="600"
          transform={`rotate(-90 13 ${(plotTop + plotBottom) / 2})`}
        >
          Espessura (mm)
        </text>

        {/* X-Axis ticks & title */}
        {xTicks.map((xv, i) => (
          <g key={i}>
            <text
              x={toX(xv)}
              y={plotBottom + 13}
              textAnchor="middle"
              fill="#475569"
              fontSize="9.5"
            >
              {xv.toLocaleString('pt-BR')}
            </text>
          </g>
        ))}
        <text
          x={(plotLeft + plotRight) / 2}
          y={plotBottom + 28}
          textAnchor="middle"
          fill="#334155"
          fontSize="10"
          fontWeight="600"
        >
          Horas de operação
        </text>

        {/* Red Dashed Technical Limit Line */}
        <line
          x1={plotLeft}
          y1={toY(limitMm)}
          x2={plotRight}
          y2={toY(limitMm)}
          stroke="#DC2626"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />
        <text
          x={plotLeft + 8}
          y={toY(limitMm) - 5}
          fill="#DC2626"
          fontSize="9.5"
          fontWeight="700"
        >
          Limite de utilização: {limitMm} mm
        </text>

        {/* Orange Dashed Projection Line */}
        <line
          x1={cx}
          y1={cy}
          x2={toX(projectedTotalHours)}
          y2={toY(limitMm)}
          stroke="#F59E0B"
          strokeWidth="2"
          strokeDasharray="5 4"
        />
        <circle cx={toX(projectedTotalHours)} cy={toY(limitMm)} r="3.8" fill="#F59E0B" />

        {/* Solid Blue Measured Wear Line + Points */}
        <polyline
          points={measuredPolyline}
          fill="none"
          stroke="#0D6EFD"
          strokeWidth="2.3"
        />
        {pts.map((p, idx) => (
          <circle
            key={idx}
            cx={toX(p.hours)}
            cy={toY(p.mm)}
            r={idx === pts.length - 1 ? 4.3 : 3.2}
            fill="#0D6EFD"
          />
        ))}

        {/* Current Measurement Callout Box */}
        <g>
          <line x1={cx + 3} y1={cy - 3} x2={bubbleX + 26} y2={bubbleY + 46} stroke="#0F172A" strokeWidth="1.3" />
          <rect
            x={bubbleX}
            y={bubbleY}
            width="114"
            height="46"
            rx="7"
            fill="#FFFFFF"
            stroke="#93C5FD"
            strokeWidth="1.3"
          />
          <text x={bubbleX + 8} y={bubbleY + 14} fill="#0F172A" fontSize="9.5" fontWeight="700">
            Atual: {lastPt.mm} mm
          </text>
          <text x={bubbleX + 8} y={bubbleY + 26} fill="#334155" fontSize="8.8">
            ({wearPercent}% de desgaste)
          </text>
          <text x={bubbleX + 8} y={bubbleY + 39} fill="#0F172A" fontSize="10" fontWeight="800">
            {lastPt.hours.toLocaleString('pt-BR')} h
          </text>
        </g>

        {/* Legend at bottom */}
        <g transform="translate(36, 208)">
          <line x1="0" y1="0" x2="18" y2="0" stroke="#0D6EFD" strokeWidth="2.2" />
          <circle cx="9" cy="0" r="2.8" fill="#0D6EFD" />
          <text x="23" y="3.5" fill="#334155" fontSize="9.2">Desgaste medido</text>

          <line x1="112" y1="0" x2="130" y2="0" stroke="#F59E0B" strokeWidth="2" strokeDasharray="4 3" />
          <circle cx="121" cy="0" r="2.8" fill="#F59E0B" />
          <text x="135" y="3.5" fill="#334155" fontSize="9.2">Projeção</text>

          <line x1="194" y1="0" x2="212" y2="0" stroke="#DC2626" strokeWidth="1.8" strokeDasharray="4 3" />
          <text x="217" y="3.5" fill="#334155" fontSize="9.2">Limite técnico</text>
        </g>
      </svg>
    </div>
  );
}

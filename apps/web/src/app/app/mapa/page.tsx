'use client';

import { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { OperationsMapPanel } from '@/components/OperationsMapPanel';

export default function MapaOperacaoPage() {
  const [paralisados, setParalisados] = useState(0);

  return (
    <AppShell
      title="Mapa de Operação — Brasil"
      subtitle="Monitoramento em tempo real recebido diretamente do checklist operacional de campo"
      alertCount={paralisados}
    >
      <OperationsMapPanel
        onSummaryChange={(summary) => setParalisados(summary.paralisado)}
      />
    </AppShell>
  );
}

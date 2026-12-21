import {
  listQueuedActivities,
  markActivityError,
  markActivitySynced,
  saveOfflineBundle,
} from '../db/sqlite';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:4000';

export async function pullOfflineBundle(token: string) {
  const res = await fetch(`${API_URL}/api/field/offline-bundle`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Falha ao baixar base offline (${res.status})`);
  }
  const bundle = await res.json();
  await saveOfflineBundle(bundle);
  return bundle;
}

export async function syncPendingActivities(token: string) {
  const all = await listQueuedActivities();
  const pending = all.filter((r) => r.sync_status !== 'SYNCED');
  if (pending.length === 0) {
    return { total: 0, succeeded: 0, failed: 0 };
  }

  const activities = pending.map((r) => JSON.parse(r.payload_json));
  const res = await fetch(`${API_URL}/api/activities/sync-batch`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ activities }),
  });

  if (!res.ok) {
    throw new Error(`Erro ao sincronizar lote (${res.status})`);
  }

  const data = (await res.json()) as {
    total: number;
    succeeded: number;
    failed: number;
    results: Array<{ clientUuid: string; ok: boolean; error?: string }>;
  };

  for (const r of data.results) {
    if (r.ok) {
      await markActivitySynced(r.clientUuid);
    } else {
      await markActivityError(r.clientUuid, r.error ?? 'Erro ao processar no servidor');
    }
  }

  return data;
}

import React, { useEffect, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import NetInfo from '@react-native-community/netinfo';
import * as Crypto from 'expo-crypto';
import * as Location from 'expo-location';
import {
  enqueueOfflineActivity,
  listQueuedActivities,
  loadOfflineBundle,
  type OfflineActivityRecord,
} from './src/db/sqlite';
import { API_URL, pullOfflineBundle, syncPendingActivities } from './src/services/sync';

interface Bundle {
  clients: Array<{ id: string; tradeName: string }>;
  units: Array<{ id: string; clientId: string; name: string }>;
  areas: Array<{ id: string; unitId: string; name: string }>;
  tags: Array<{ id: string; areaId: string; code: string }>;
  equipments: Array<{ id: string; tagId: string; model: string; clientId: string; unitId: string; areaId: string }>;
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState('admin@proflux.com.br');
  const [password, setPassword] = useState('');
  const [isConnected, setIsConnected] = useState(true);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [queue, setQueue] = useState<OfflineActivityRecord[]>([]);
  const [remainingPercent, setRemainingPercent] = useState('70');
  const [notes, setNotes] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected);
      setIsConnected(online);
      if (online && token) {
        syncPendingActivities(token)
          .then(() => listQueuedActivities().then(setQueue))
          .catch(() => {});
      }
    });
    loadOfflineBundle<Bundle>().then(setBundle).catch(() => {});
    listQueuedActivities().then(setQueue).catch(() => {});
    return () => unsub();
  }, [token]);

  const handleLogin = async () => {
    try {
      const res = await fetch(`${API_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Falha no login');
      setToken(data.token);
      const b = await pullOfflineBundle(data.token);
      setBundle(b);
      setStatusMsg(`Conectado! ${b.equipments.length} equipamentos salvos em SQLite offline.`);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Erro de conexão');
    }
  };

  const handleQuickInspection = async () => {
    const eq = bundle?.equipments?.[0];
    if (!eq) {
      setStatusMsg('Baixe a base offline com pelo menos 1 equipamento cadastrado.');
      return;
    }

    let latitude: number | null = null;
    let longitude: number | null = null;
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status === 'granted') {
        const loc = await Location.getCurrentPositionAsync({});
        latitude = loc.coords.latitude;
        longitude = loc.coords.longitude;
      }
    } catch {
      // Optional geolocation
    }

    const clientUuid = Crypto.randomUUID();
    const now = new Date();
    const payload = {
      clientUuid,
      clientId: eq.clientId,
      unitId: eq.unitId,
      areaId: eq.areaId,
      tagId: eq.tagId,
      equipmentId: eq.id,
      activityType: 'INSPECAO',
      startedAt: new Date(now.getTime() - 10 * 60_000).toISOString(),
      finishedAt: now.toISOString(),
      latitude,
      longitude,
      remainingConditionPercent:
        remainingPercent.trim() !== '' && Number.isFinite(Number(remainingPercent))
          ? Math.min(100, Math.max(0, Number(remainingPercent)))
          : 70,
      technicalNotes: notes || 'Inspeção registrada via aplicativo móvel Proflux Campo.',
      signatureDataUrl: 'mobile-signed',
    };

    await enqueueOfflineActivity(clientUuid, payload);
    const updated = await listQueuedActivities();
    setQueue(updated);
    setNotes('');

    if (isConnected && token) {
      const syncRes = await syncPendingActivities(token);
      setQueue(await listQueuedActivities());
      setStatusMsg(`Sincronizado: ${syncRes.succeeded} enviados, ${syncRes.failed} falhas.`);
    } else {
      setStatusMsg('Salvo em SQLite local (fila offline). Sincronizará ao recuperar sinal.');
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.brand}>PROFLUX CAMPO</Text>
        <Text style={styles.subtitle}>
          Status: {isConnected ? 'ONLINE' : 'OFFLINE (SQLite Persistente)'}
        </Text>

        {!token ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Login do Colaborador</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="E-mail"
              placeholderTextColor="#94a3b8"
              autoCapitalize="none"
            />
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="Senha"
              placeholderTextColor="#94a3b8"
              secureTextEntry
            />
            <TouchableOpacity style={styles.button} onPress={handleLogin}>
              <Text style={styles.buttonText}>Entrar & Baixar Base Offline</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Registro de Inspeção Offline-First</Text>
            <Text style={styles.info}>
              Equipamentos em cache SQLite: {bundle?.equipments?.length ?? 0}
            </Text>
            <TextInput
              style={styles.input}
              value={remainingPercent}
              onChangeText={setRemainingPercent}
              keyboardType="numeric"
              placeholder="Condição Remanescente (%)"
              placeholderTextColor="#94a3b8"
            />
            <TextInput
              style={[styles.input, { height: 72 }]}
              value={notes}
              onChangeText={setNotes}
              multiline
              placeholder="Observações técnicas..."
              placeholderTextColor="#94a3b8"
            />
            <TouchableOpacity style={styles.button} onPress={handleQuickInspection}>
              <Text style={styles.buttonText}>Salvar Inspeção (SQLite + Sync)</Text>
            </TouchableOpacity>
          </View>
        )}

        {statusMsg ? <Text style={styles.status}>{statusMsg}</Text> : null}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Fila de Sincronização ({queue.length})</Text>
          {queue.map((item) => (
            <View key={item.client_uuid} style={styles.queueRow}>
              <Text style={styles.queueId}>{item.client_uuid.slice(0, 8)}...</Text>
              <Text
                style={[
                  styles.queueBadge,
                  item.sync_status === 'SYNCED' ? styles.synced : styles.pending,
                ]}
              >
                {item.sync_status}
              </Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0B1220' },
  content: { padding: 20, gap: 16 },
  brand: { color: '#F97316', fontSize: 22, fontWeight: '800', letterSpacing: 1 },
  subtitle: { color: '#94A3B8', fontSize: 12 },
  card: {
    backgroundColor: '#111C33',
    borderRadius: 12,
    padding: 16,
    gap: 10,
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  cardTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  info: { color: '#CBD5E1', fontSize: 12 },
  input: {
    backgroundColor: '#0F172A',
    color: '#FFFFFF',
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: '#334155',
  },
  button: {
    backgroundColor: '#F97316',
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
  },
  buttonText: { color: '#0B1220', fontWeight: '800', fontSize: 14 },
  status: { color: '#38BDF8', fontSize: 12 },
  queueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  queueId: { color: '#CBD5E1', fontSize: 12 },
  queueBadge: { fontSize: 11, fontWeight: '700' },
  synced: { color: '#34D399' },
  pending: { color: '#FBBF24' },
});

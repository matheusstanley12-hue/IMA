import * as SQLite from 'expo-sqlite';

export interface OfflineActivityRecord {
  client_uuid: string;
  payload_json: string;
  sync_status: 'PENDING' | 'SYNCED' | 'ERROR';
  error_message: string | null;
  created_at: string;
  synced_at: string | null;
}

let dbInstance: SQLite.SQLiteDatabase | null = null;

export async function getMobileDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbInstance) {
    dbInstance = await SQLite.openDatabaseAsync('proflux_campo_v1.db');
    await dbInstance.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS offline_bundle (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        bundle_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS activity_sync_queue (
        client_uuid TEXT PRIMARY KEY NOT NULL,
        payload_json TEXT NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'PENDING',
        error_message TEXT,
        created_at TEXT NOT NULL,
        synced_at TEXT
      );
    `);
  }
  return dbInstance;
}

export async function saveOfflineBundle(bundle: unknown): Promise<void> {
  const db = await getMobileDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO offline_bundle (id, bundle_json, updated_at) VALUES (1, ?, ?)`,
    [JSON.stringify(bundle), new Date().toISOString()]
  );
}

export async function loadOfflineBundle<T>(): Promise<T | null> {
  const db = await getMobileDb();
  const row = await db.getFirstAsync<{ bundle_json: string }>(
    'SELECT bundle_json FROM offline_bundle WHERE id = 1'
  );
  return row ? (JSON.parse(row.bundle_json) as T) : null;
}

export async function enqueueOfflineActivity(clientUuid: string, payload: unknown): Promise<void> {
  const db = await getMobileDb();
  await db.runAsync(
    `INSERT OR IGNORE INTO activity_sync_queue (client_uuid, payload_json, sync_status, created_at)
     VALUES (?, ?, 'PENDING', ?)`,
    [clientUuid, JSON.stringify(payload), new Date().toISOString()]
  );
}

export async function listQueuedActivities(): Promise<OfflineActivityRecord[]> {
  const db = await getMobileDb();
  return db.getAllAsync<OfflineActivityRecord>(
    'SELECT * FROM activity_sync_queue ORDER BY created_at DESC'
  );
}

export async function markActivitySynced(clientUuid: string): Promise<void> {
  const db = await getMobileDb();
  await db.runAsync(
    `UPDATE activity_sync_queue SET sync_status = 'SYNCED', error_message = NULL, synced_at = ? WHERE client_uuid = ?`,
    [new Date().toISOString(), clientUuid]
  );
}

export async function markActivityError(clientUuid: string, message: string): Promise<void> {
  const db = await getMobileDb();
  await db.runAsync(
    `UPDATE activity_sync_queue SET sync_status = 'ERROR', error_message = ? WHERE client_uuid = ?`,
    [message, clientUuid]
  );
}

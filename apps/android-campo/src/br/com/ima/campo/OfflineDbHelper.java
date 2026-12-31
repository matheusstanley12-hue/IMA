package br.com.ima.campo;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

public class OfflineDbHelper extends SQLiteOpenHelper {
    private static final String DB_NAME = "ima_campo.db";
    private static final int DB_VERSION = 1;

    public OfflineDbHelper(Context context) {
        super(context, DB_NAME, null, DB_VERSION);
    }

    private static String nowIso() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date());
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS app_config ("
                + "key TEXT PRIMARY KEY, "
                + "value TEXT)");

        db.execSQL("CREATE TABLE IF NOT EXISTS offline_bundle ("
                + "id INTEGER PRIMARY KEY CHECK (id = 1), "
                + "json_data TEXT NOT NULL, "
                + "updated_at TEXT NOT NULL)");

        db.execSQL("CREATE TABLE IF NOT EXISTS sync_queue ("
                + "client_uuid TEXT PRIMARY KEY, "
                + "payload_json TEXT NOT NULL, "
                + "summary_title TEXT, "
                + "summary_subtitle TEXT, "
                + "photo_count INTEGER NOT NULL DEFAULT 0, "
                + "sync_status TEXT NOT NULL DEFAULT 'PENDING', "
                + "error_message TEXT, "
                + "report_code TEXT, "
                + "created_at TEXT NOT NULL, "
                + "synced_at TEXT)");

        db.execSQL("CREATE TABLE IF NOT EXISTS work_order_queue ("
                + "local_id TEXT PRIMARY KEY, "
                + "payload_json TEXT NOT NULL, "
                + "summary_title TEXT, "
                + "sync_status TEXT NOT NULL DEFAULT 'PENDING', "
                + "error_message TEXT, "
                + "order_number TEXT, "
                + "created_at TEXT NOT NULL, "
                + "synced_at TEXT)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        onCreate(db);
    }

    public void setConfig(String key, String value) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("key", key);
        cv.put("value", value);
        db.insertWithOnConflict("app_config", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }

    public String getConfig(String key, String fallback) {
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery("SELECT value FROM app_config WHERE key = ?", new String[]{key})) {
            if (c.moveToFirst()) {
                String v = c.getString(0);
                return v != null ? v : fallback;
            }
        }
        return fallback;
    }

    public void deleteConfig(String key) {
        getWritableDatabase().delete("app_config", "key = ?", new String[]{key});
    }

    public void saveBundle(String jsonData, String generatedAt) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("id", 1);
        cv.put("json_data", jsonData);
        cv.put("updated_at", generatedAt != null && !generatedAt.isEmpty() ? generatedAt : nowIso());
        db.insertWithOnConflict("offline_bundle", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
        setConfig("bundle_generated_at", cv.getAsString("updated_at"));
    }

    public String loadBundle() {
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery("SELECT json_data FROM offline_bundle WHERE id = 1", null)) {
            if (c.moveToFirst()) {
                return c.getString(0);
            }
        }
        return "";
    }

    public void enqueueActivity(String clientUuid, String payloadJson, String title, String subtitle, int photoCount) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("client_uuid", clientUuid);
        cv.put("payload_json", payloadJson);
        cv.put("summary_title", title);
        cv.put("summary_subtitle", subtitle);
        cv.put("photo_count", photoCount);
        cv.put("sync_status", "PENDING");
        cv.put("error_message", (String) null);
        cv.put("report_code", (String) null);
        cv.put("created_at", nowIso());
        cv.put("synced_at", (String) null);
        db.insertWithOnConflict("sync_queue", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }

    public void enqueueWorkOrder(String localId, String payloadJson, String title) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("local_id", localId);
        cv.put("payload_json", payloadJson);
        cv.put("summary_title", title);
        cv.put("sync_status", "PENDING");
        cv.put("error_message", (String) null);
        cv.put("order_number", (String) null);
        cv.put("created_at", nowIso());
        cv.put("synced_at", (String) null);
        db.insertWithOnConflict("work_order_queue", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }

    public void markActivitySynced(String clientUuid, String reportCode) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("sync_status", "SYNCED");
        cv.put("error_message", (String) null);
        cv.put("report_code", reportCode);
        cv.put("synced_at", nowIso());
        db.update("sync_queue", cv, "client_uuid = ?", new String[]{clientUuid});
    }

    public void markActivityError(String clientUuid, String errorMessage) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("sync_status", "ERROR");
        cv.put("error_message", errorMessage);
        db.update("sync_queue", cv, "client_uuid = ?", new String[]{clientUuid});
    }

    public void markWorkOrderSynced(String localId, String orderNumber) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("sync_status", "SYNCED");
        cv.put("error_message", (String) null);
        cv.put("order_number", orderNumber);
        cv.put("synced_at", nowIso());
        db.update("work_order_queue", cv, "local_id = ?", new String[]{localId});
    }

    public void markWorkOrderError(String localId, String errorMessage) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("sync_status", "ERROR");
        cv.put("error_message", errorMessage);
        db.update("work_order_queue", cv, "local_id = ?", new String[]{localId});
    }

    public int countRows(String table, String status) {
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM " + table + " WHERE sync_status = ?", new String[]{status})) {
            return c.moveToFirst() ? c.getInt(0) : 0;
        }
    }

    public JSONArray listActivities(boolean onlyPending, boolean includePayload) throws JSONException {
        JSONArray arr = new JSONArray();
        SQLiteDatabase db = getReadableDatabase();
        String cols = includePayload
                ? "client_uuid, payload_json, summary_title, summary_subtitle, photo_count, sync_status, error_message, report_code, created_at, synced_at"
                : "client_uuid, summary_title, summary_subtitle, photo_count, sync_status, error_message, report_code, created_at, synced_at";
        String sql = onlyPending
                ? "SELECT " + cols + " FROM sync_queue WHERE sync_status = 'PENDING' ORDER BY created_at ASC"
                : "SELECT " + cols + " FROM sync_queue ORDER BY created_at DESC LIMIT 200";
        try (Cursor c = db.rawQuery(sql, null)) {
            while (c.moveToNext()) {
                JSONObject o = new JSONObject();
                o.put("clientUuid", c.getString(0));
                int offset = includePayload ? 1 : 0;
                if (includePayload) {
                    o.put("payloadJson", c.getString(1));
                }
                o.put("summaryTitle", c.isNull(1 + offset) ? "" : c.getString(1 + offset));
                o.put("summarySubtitle", c.isNull(2 + offset) ? "" : c.getString(2 + offset));
                o.put("photoCount", c.getInt(3 + offset));
                o.put("syncStatus", c.getString(4 + offset));
                o.put("errorMessage", c.isNull(5 + offset) ? "" : c.getString(5 + offset));
                o.put("reportCode", c.isNull(6 + offset) ? "" : c.getString(6 + offset));
                o.put("createdAt", c.getString(7 + offset));
                o.put("syncedAt", c.isNull(8 + offset) ? "" : c.getString(8 + offset));
                arr.put(o);
            }
        }
        return arr;
    }

    public JSONArray listWorkOrders(boolean onlyPending, boolean includePayload) throws JSONException {
        JSONArray arr = new JSONArray();
        SQLiteDatabase db = getReadableDatabase();
        String cols = includePayload
                ? "local_id, payload_json, summary_title, sync_status, error_message, order_number, created_at, synced_at"
                : "local_id, summary_title, sync_status, error_message, order_number, created_at, synced_at";
        String sql = onlyPending
                ? "SELECT " + cols + " FROM work_order_queue WHERE sync_status = 'PENDING' ORDER BY created_at ASC"
                : "SELECT " + cols + " FROM work_order_queue ORDER BY created_at DESC LIMIT 200";
        try (Cursor c = db.rawQuery(sql, null)) {
            while (c.moveToNext()) {
                JSONObject o = new JSONObject();
                o.put("localId", c.getString(0));
                int offset = includePayload ? 1 : 0;
                if (includePayload) {
                    o.put("payloadJson", c.getString(1));
                }
                o.put("summaryTitle", c.isNull(1 + offset) ? "" : c.getString(1 + offset));
                o.put("syncStatus", c.getString(2 + offset));
                o.put("errorMessage", c.isNull(3 + offset) ? "" : c.getString(3 + offset));
                o.put("orderNumber", c.isNull(4 + offset) ? "" : c.getString(4 + offset));
                o.put("createdAt", c.getString(5 + offset));
                o.put("syncedAt", c.isNull(6 + offset) ? "" : c.getString(6 + offset));
                arr.put(o);
            }
        }
        return arr;
    }

    public void retryErrors() {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("sync_status", "PENDING");
        cv.put("error_message", (String) null);
        db.update("sync_queue", cv, "sync_status = 'ERROR'", null);
        db.update("work_order_queue", cv, "sync_status = 'ERROR'", null);
    }

    public void clearSynced() {
        SQLiteDatabase db = getWritableDatabase();
        db.delete("sync_queue", "sync_status = 'SYNCED'", null);
        db.delete("work_order_queue", "sync_status = 'SYNCED'", null);
    }

    public String getActivityPayload(String clientUuid) {
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery("SELECT payload_json FROM sync_queue WHERE client_uuid = ?", new String[]{clientUuid})) {
            if (c.moveToFirst()) {
                return c.getString(0);
            }
        }
        return null;
    }

    public void deleteQueueItem(String clientUuid) {
        getWritableDatabase().delete("sync_queue", "client_uuid = ?", new String[]{clientUuid});
    }

    public void deleteWorkOrderQueueItem(String localId) {
        getWritableDatabase().delete("work_order_queue", "local_id = ?", new String[]{localId});
    }
}

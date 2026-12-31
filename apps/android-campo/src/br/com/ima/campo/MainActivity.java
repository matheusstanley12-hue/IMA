package br.com.ima.campo;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.ExifInterface;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends Activity {
    private static final String APP_VERSION = "1.0.2";
    private static final String DEFAULT_SERVER_URL = "https://ima-eight.vercel.app";

    private static final int REQ_PERM_CAMERA = 1001;
    private static final int REQ_PERM_LOCATION = 1002;
    private static final int REQ_CAPTURE_PHOTO = 2001;
    private static final int REQ_PICK_PHOTO = 2002;

    private WebView webView;
    private FrameLayout rootLayout;
    private OfflineDbHelper db;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final AtomicBoolean isSyncing = new AtomicBoolean(false);

    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;

    private String pendingPhotoCallbackId = null;
    private String pendingLocationCallbackId = null;
    private String pendingCameraTempName = null;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (savedInstanceState != null) {
            pendingPhotoCallbackId = savedInstanceState.getString("pendingPhotoCallbackId", null);
            pendingLocationCallbackId = savedInstanceState.getString("pendingLocationCallbackId", null);
            pendingCameraTempName = savedInstanceState.getString("pendingCameraTempName", null);
        }

        db = new OfflineDbHelper(this);

        Window window = getWindow();
        if (window != null) {
            window.setStatusBarColor(Color.parseColor("#041F3E"));
            window.setNavigationBarColor(Color.parseColor("#041F3E"));
        }

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.parseColor("#041F3E"));
        rootLayout.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            rootLayout.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @Override
                public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                    android.graphics.Insets bars = insets.getInsets(
                            WindowInsets.Type.systemBars() | WindowInsets.Type.ime()
                    );
                    v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                    return WindowInsets.CONSUMED;
                }
            });
        } else {
            rootLayout.setFitsSystemWindows(true);
        }

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#041F3E"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setTextZoom(100);

        webView.addJavascriptInterface(new IMABridge(), "IMABridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && "file".equals(uri.getScheme())) {
                    return false;
                }
                if (uri != null && ("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))) {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                        startActivity(intent);
                    } catch (Exception ignored) {
                    }
                    return true;
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage cm) {
                return super.onConsoleMessage(cm);
            }
        });

        rootLayout.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        setContentView(rootLayout);

        registerNetworkListener();

        webView.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (pendingPhotoCallbackId != null) {
            outState.putString("pendingPhotoCallbackId", pendingPhotoCallbackId);
        }
        if (pendingLocationCallbackId != null) {
            outState.putString("pendingLocationCallbackId", pendingLocationCallbackId);
        }
        if (pendingCameraTempName != null) {
            outState.putString("pendingCameraTempName", pendingCameraTempName);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            boolean online = checkIsOnline();
            evalJs("window.__onNetworkChange && window.__onNetworkChange(" + online + ");");
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {
            }
        }
        executor.shutdownNow();
        if (db != null) {
            db.close();
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "(function(){ return window.__handleBack ? window.__handleBack() : false; })()",
                    value -> {
                        if (!"true".equals(value)) {
                            MainActivity.super.onBackPressed();
                        }
                    }
            );
        } else {
            super.onBackPressed();
        }
    }

    private void registerNetworkListener() {
        connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (connectivityManager == null) return;

        networkCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network network) {
                evalJs("window.__onNetworkChange && window.__onNetworkChange(true);");
            }

            @Override
            public void onLost(Network network) {
                boolean stillOnline = checkIsOnline();
                evalJs("window.__onNetworkChange && window.__onNetworkChange(" + stillOnline + ");");
            }

            @Override
            public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) {
                boolean online = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
                evalJs("window.__onNetworkChange && window.__onNetworkChange(" + online + ");");
            }
        };

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                connectivityManager.registerDefaultNetworkCallback(networkCallback);
            } else {
                NetworkRequest req = new NetworkRequest.Builder()
                        .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                        .build();
                connectivityManager.registerNetworkCallback(req, networkCallback);
            }
        } catch (Exception ignored) {
        }
    }

    private boolean checkIsOnline() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network net = cm.getActiveNetwork();
            if (net == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(net);
            if (caps == null) return false;
            return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception e) {
            return false;
        }
    }

    private void evalJs(final String script) {
        runOnUiThread(() -> {
            if (webView != null) {
                webView.evaluateJavascript(script, null);
            }
        });
    }

    private File getMediaDir() {
        File dir = new File(getFilesDir(), "media");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private File getPhotoCacheDir() {
        File dir = new File(getCacheDir(), "photos");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private File resolveSafeMediaFile(String fileName) {
        if (fileName == null || fileName.isEmpty()
                || fileName.contains("..") || fileName.contains("/") || fileName.contains("\\")) {
            return null;
        }
        try {
            File base = getMediaDir().getCanonicalFile();
            File target = new File(base, fileName).getCanonicalFile();
            if (!target.getPath().startsWith(base.getPath() + File.separator)) {
                return null;
            }
            return target;
        } catch (IOException e) {
            return null;
        }
    }

    private void launchCameraIntent() {
        try {
            String tempName = "cam_" + UUID.randomUUID().toString() + ".jpg";
            pendingCameraTempName = tempName;
            File tempFile = new File(getPhotoCacheDir(), tempName);
            if (tempFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tempFile.delete();
            }
            Uri uri = PhotoProvider.getUriForFile(tempName);

            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, uri);
            intent.setClipData(ClipData.newRawUri("photo", uri));
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(intent, REQ_CAPTURE_PHOTO);
        } catch (Exception e) {
            sendPhotoCallback(pendingPhotoCallbackId, false, "Não foi possível abrir a câmera: " + e.getMessage(), null);
        }
    }

    private void launchGalleryIntent() {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("image/*");
            startActivityForResult(intent, REQ_PICK_PHOTO);
        } catch (Exception e) {
            sendPhotoCallback(pendingPhotoCallbackId, false, "Não foi possível abrir a galeria: " + e.getMessage(), null);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_PERM_CAMERA) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                launchCameraIntent();
            } else {
                sendPhotoCallback(pendingPhotoCallbackId, false, "Permissão de câmera negada. Use a opção Galeria ou autorize nas configurações.", null);
            }
        } else if (requestCode == REQ_PERM_LOCATION) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                fetchGpsLocation();
            } else {
                sendLocationCallback(pendingLocationCallbackId, false, "Permissão de localização negada.", 0, 0);
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_CAPTURE_PHOTO) {
            final String cbId = pendingPhotoCallbackId;
            final String tempName = pendingCameraTempName;
            pendingCameraTempName = null;
            if (resultCode != RESULT_OK || tempName == null) {
                if (tempName != null) {
                    //noinspection ResultOfMethodCallIgnored
                    new File(getPhotoCacheDir(), tempName).delete();
                }
                sendPhotoCallback(cbId, false, "Captura cancelada.", null);
                return;
            }
            executor.execute(() -> processSavedCameraPhoto(cbId, tempName));
        } else if (requestCode == REQ_PICK_PHOTO) {
            final String cbId = pendingPhotoCallbackId;
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                sendPhotoCallback(cbId, false, "Seleção cancelada.", null);
                return;
            }
            final Uri pickedUri = data.getData();
            executor.execute(() -> processPickedGalleryPhoto(cbId, pickedUri));
        }
    }

    private void processSavedCameraPhoto(String cbId, String tempName) {
        File tempFile = new File(getPhotoCacheDir(), tempName);
        try {
            if (!tempFile.exists() || tempFile.length() == 0) {
                sendPhotoCallback(cbId, false, "Arquivo de foto vazio.", null);
                return;
            }
            int rotation = readExifRotation(tempFile.getAbsolutePath());
            JSONObject photoObj = compressAndStoreBitmap(tempFile, null, rotation);
            sendPhotoCallback(cbId, true, "", photoObj);
        } catch (Exception e) {
            sendPhotoCallback(cbId, false, "Erro ao processar foto: " + e.getMessage(), null);
        } finally {
            //noinspection ResultOfMethodCallIgnored
            tempFile.delete();
        }
    }

    private void processPickedGalleryPhoto(String cbId, Uri uri) {
        File tempFile = new File(getPhotoCacheDir(), "gal_" + UUID.randomUUID().toString() + ".tmp");
        try {
            try (InputStream in = getContentResolver().openInputStream(uri);
                 FileOutputStream out = new FileOutputStream(tempFile)) {
                if (in == null) {
                    sendPhotoCallback(cbId, false, "Não foi possível ler a imagem.", null);
                    return;
                }
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                }
            }
            int rotation = readExifRotation(tempFile.getAbsolutePath());
            JSONObject photoObj = compressAndStoreBitmap(tempFile, null, rotation);
            sendPhotoCallback(cbId, true, "", photoObj);
        } catch (Exception e) {
            sendPhotoCallback(cbId, false, "Erro ao importar foto: " + e.getMessage(), null);
        } finally {
            //noinspection ResultOfMethodCallIgnored
            tempFile.delete();
        }
    }

    private int readExifRotation(String path) {
        try {
            ExifInterface exif = new ExifInterface(path);
            int orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            switch (orientation) {
                case ExifInterface.ORIENTATION_ROTATE_90:
                    return 90;
                case ExifInterface.ORIENTATION_ROTATE_180:
                    return 180;
                case ExifInterface.ORIENTATION_ROTATE_270:
                    return 270;
                default:
                    return 0;
            }
        } catch (Exception e) {
            return 0;
        }
    }

    private JSONObject compressAndStoreBitmap(File sourceFile, String unused, int rotationDeg) throws IOException, JSONException {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(sourceFile.getAbsolutePath(), bounds);

        int maxDim = 1024;
        int sample = 1;
        int w = bounds.outWidth;
        int h = bounds.outHeight;
        while ((w / sample) > maxDim * 2 || (h / sample) > maxDim * 2) {
            sample *= 2;
        }

        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        Bitmap decoded = BitmapFactory.decodeFile(sourceFile.getAbsolutePath(), opts);
        if (decoded == null) {
            throw new IOException("Imagem inválida ou corrompida.");
        }

        Bitmap oriented = decoded;
        if (rotationDeg != 0) {
            Matrix m = new Matrix();
            m.postRotate(rotationDeg);
            oriented = Bitmap.createBitmap(decoded, 0, 0, decoded.getWidth(), decoded.getHeight(), m, true);
            if (oriented != decoded) {
                decoded.recycle();
            }
        }

        Bitmap resized = scaleDown(oriented, maxDim);
        if (resized != oriented) {
            oriented.recycle();
        }

        String savedName = "img_" + System.currentTimeMillis() + "_" + UUID.randomUUID().toString().substring(0, 8) + ".jpg";
        File outFile = new File(getMediaDir(), savedName);
        int sizeBytes;
        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            resized.compress(Bitmap.CompressFormat.JPEG, 72, fos);
            fos.flush();
        }
        sizeBytes = (int) outFile.length();

        Bitmap thumb = scaleDown(resized, 240);
        ByteArrayOutputStream thumbOut = new ByteArrayOutputStream();
        thumb.compress(Bitmap.CompressFormat.JPEG, 60, thumbOut);
        String thumbB64 = "data:image/jpeg;base64," + Base64.encodeToString(thumbOut.toByteArray(), Base64.NO_WRAP);
        if (thumb != resized) thumb.recycle();
        resized.recycle();

        JSONObject result = new JSONObject();
        result.put("localFile", savedName);
        result.put("fileName", savedName);
        result.put("mimeType", "image/jpeg");
        result.put("category", "PHOTO");
        result.put("sizeBytes", sizeBytes);
        result.put("thumbDataUrl", thumbB64);
        return result;
    }

    private Bitmap scaleDown(Bitmap src, int maxDim) {
        int w = src.getWidth();
        int h = src.getHeight();
        if (w <= maxDim && h <= maxDim) return src;
        float ratio = Math.min((float) maxDim / (float) w, (float) maxDim / (float) h);
        int nw = Math.max(1, Math.round(w * ratio));
        int nh = Math.max(1, Math.round(h * ratio));
        return Bitmap.createScaledBitmap(src, nw, nh, true);
    }

    private void sendPhotoCallback(String cbId, boolean ok, String error, JSONObject photo) {
        pendingPhotoCallbackId = null;
        if (cbId == null) return;
        try {
            JSONObject payload = new JSONObject();
            payload.put("ok", ok);
            payload.put("error", error != null ? error : "");
            if (photo != null) payload.put("photo", photo);
            evalJs("window.__onPhotoResult && window.__onPhotoResult(" + JSONObject.quote(cbId) + "," + payload.toString() + ");");
        } catch (JSONException ignored) {
        }
    }

    private void fetchGpsLocation() {
        final String cbId = pendingLocationCallbackId;
        try {
            final LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) {
                sendLocationCallback(cbId, false, "GPS indisponível neste dispositivo.", 0, 0);
                return;
            }
            Location best = null;
            boolean hasGps = lm.isProviderEnabled(LocationManager.GPS_PROVIDER);
            boolean hasNet = lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
            if (hasGps) {
                best = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
            }
            if (hasNet) {
                Location netLoc = lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
                if (best == null || (netLoc != null && netLoc.getTime() > best.getTime())) {
                    best = netLoc;
                }
            }
            if (best != null && (System.currentTimeMillis() - best.getTime()) < 5 * 60 * 1000L) {
                sendLocationCallback(cbId, true, "", best.getLatitude(), best.getLongitude());
                return;
            }

            String provider = hasGps ? LocationManager.GPS_PROVIDER : (hasNet ? LocationManager.NETWORK_PROVIDER : null);
            if (provider == null) {
                sendLocationCallback(cbId, false, "Ative o GPS do celular para capturar coordenadas.", 0, 0);
                return;
            }
            final AtomicBoolean replied = new AtomicBoolean(false);
            final LocationListener listener = new LocationListener() {
                @Override
                public void onLocationChanged(Location loc) {
                    if (replied.compareAndSet(false, true)) {
                        try {
                            lm.removeUpdates(this);
                        } catch (Exception ignored) {
                        }
                        sendLocationCallback(cbId, true, "", loc.getLatitude(), loc.getLongitude());
                    }
                }

                @Override
                public void onStatusChanged(String p, int s, Bundle b) {
                }

                @Override
                public void onProviderEnabled(String p) {
                }

                @Override
                public void onProviderDisabled(String p) {
                }
            };
            lm.requestSingleUpdate(provider, listener, Looper.getMainLooper());
            rootLayout.postDelayed(() -> {
                if (replied.compareAndSet(false, true)) {
                    try {
                        lm.removeUpdates(listener);
                    } catch (Exception ignored) {
                    }
                    sendLocationCallback(cbId, false, "Tempo limite ao obter sinal GPS. O campo é opcional.", 0, 0);
                }
            }, 12000L);
        } catch (SecurityException se) {
            sendLocationCallback(cbId, false, "Permissão de localização necessária.", 0, 0);
        } catch (Exception e) {
            sendLocationCallback(cbId, false, "Falha ao ler GPS: " + e.getMessage(), 0, 0);
        }
    }

    private void sendLocationCallback(String cbId, boolean ok, String error, double lat, double lng) {
        pendingLocationCallbackId = null;
        if (cbId == null) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", ok);
            obj.put("error", error != null ? error : "");
            if (ok) {
                obj.put("latitude", lat);
                obj.put("longitude", lng);
            }
            evalJs("window.__onLocationResult && window.__onLocationResult(" + JSONObject.quote(cbId) + "," + obj.toString() + ");");
        } catch (JSONException ignored) {
        }
    }

    private HttpResponse doHttpRequest(String method, String urlStr, String token, String jsonBody, int readTimeoutMs) throws IOException {
        return doHttpRequestInternal(method, urlStr, token, jsonBody, readTimeoutMs, 0);
    }

    private HttpResponse doHttpRequestInternal(String method, String urlStr, String token, String jsonBody, int readTimeoutMs, int redirectDepth) throws IOException {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            String scheme = url.getProtocol() != null ? url.getProtocol().toLowerCase() : "";
            if (!"http".equals(scheme) && !"https".equals(scheme)) {
                throw new IOException("Protocolo não permitido: " + scheme);
            }
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod(method);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(readTimeoutMs);
            conn.setRequestProperty("Accept", "application/json");
            if (token != null && !token.isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + token);
            }
            if (jsonBody != null && !jsonBody.isEmpty() && !"GET".equalsIgnoreCase(method) && !"DELETE".equalsIgnoreCase(method)) {
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                byte[] bytes = jsonBody.getBytes(StandardCharsets.UTF_8);
                conn.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                    os.flush();
                }
            }
            int code = conn.getResponseCode();
            // Follow only same-host HTTP->HTTPS upgrade redirects (never leak Authorization cross-origin!)
            if ((code == 301 || code == 302 || code == 307 || code == 308) && redirectDepth < 2) {
                String location = conn.getHeaderField("Location");
                if (location != null && !location.isEmpty()) {
                    URL nextUrl = new URL(url, location);
                    String nextScheme = nextUrl.getProtocol() != null ? nextUrl.getProtocol().toLowerCase() : "";
                    boolean sameHost = url.getHost().equalsIgnoreCase(nextUrl.getHost());
                    boolean safeUpgrade = "https".equals(nextScheme) && ("http".equals(scheme) || "https".equals(scheme));
                    if (sameHost && safeUpgrade) {
                        conn.disconnect();
                        conn = null;
                        return doHttpRequestInternal(method, nextUrl.toString(), token, jsonBody, readTimeoutMs, redirectDepth + 1);
                    }
                }
            }
            InputStream stream = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String text = "";
            if (stream != null) {
                final int maxResponseBytes = 10 * 1024 * 1024;
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[4096];
                int n;
                int total = 0;
                while ((n = stream.read(buf)) > 0) {
                    total += n;
                    if (total > maxResponseBytes) {
                        stream.close();
                        throw new IOException("Resposta do servidor excedeu o limite de segurança (10 MB).");
                    }
                    bos.write(buf, 0, n);
                }
                stream.close();
                text = new String(bos.toByteArray(), StandardCharsets.UTF_8);
            }
            return new HttpResponse(code, text);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private String readFileAsBase64DataUrl(File file) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) > 0) {
                bos.write(buf, 0, n);
            }
        }
        return "data:image/jpeg;base64," + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
    }

    private void deleteLocalMediaForPayload(String payloadJson) {
        if (payloadJson == null || payloadJson.isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(payloadJson);
            JSONArray media = obj.optJSONArray("media");
            if (media == null) return;
            for (int i = 0; i < media.length(); i++) {
                JSONObject m = media.optJSONObject(i);
                if (m != null) {
                    String localFile = m.optString("localFile", "");
                    File f = resolveSafeMediaFile(localFile);
                    if (f != null && f.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static String normalizeBaseUrl(String raw) {
        String s = raw == null ? "" : raw.trim();
        while (s.endsWith("/")) {
            s = s.substring(0, s.length() - 1);
        }
        return s;
    }

    private static String extractApiError(String responseText, int statusCode) {
        if (responseText != null && !responseText.isEmpty()) {
            try {
                JSONObject o = new JSONObject(responseText);
                String err = o.optString("error", "");
                if (!err.isEmpty()) return err;
            } catch (Exception ignored) {
            }
        }
        return "Erro HTTP " + statusCode;
    }

    private static final class HttpResponse {
        final int code;
        final String body;

        HttpResponse(int code, String body) {
            this.code = code;
            this.body = body;
        }
    }

    private class IMABridge {
        @JavascriptInterface
        public String getDeviceState() {
            try {
                JSONObject obj = new JSONObject();
                obj.put("online", checkIsOnline());
                obj.put("serverUrl", db.getConfig("server_url", DEFAULT_SERVER_URL));
                obj.put("token", db.getConfig("token", ""));
                obj.put("userJson", db.getConfig("user_json", ""));
                obj.put("lastSyncAt", db.getConfig("last_sync_at", ""));
                obj.put("bundleGeneratedAt", db.getConfig("bundle_generated_at", ""));
                obj.put("pendingCount", db.countRows("sync_queue", "PENDING"));
                obj.put("pendingWoCount", db.countRows("work_order_queue", "PENDING"));
                obj.put("syncedCount", db.countRows("sync_queue", "SYNCED") + db.countRows("work_order_queue", "SYNCED"));
                obj.put("errorCount", db.countRows("sync_queue", "ERROR") + db.countRows("work_order_queue", "ERROR"));
                obj.put("appVersion", APP_VERSION);
                obj.put("isSyncing", isSyncing.get());
                return obj.toString();
            } catch (JSONException e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void saveServerUrl(String serverUrl) {
            db.setConfig("server_url", normalizeBaseUrl(serverUrl));
        }

        @JavascriptInterface
        public void saveSession(String serverUrl, String token, String userJson) {
            db.setConfig("server_url", normalizeBaseUrl(serverUrl));
            db.setConfig("token", token != null ? token : "");
            db.setConfig("user_json", userJson != null ? userJson : "");
        }

        @JavascriptInterface
        public void clearSession() {
            db.deleteConfig("token");
            db.deleteConfig("user_json");
        }

        @JavascriptInterface
        public void saveBundle(String bundleJson, String generatedAt) {
            db.saveBundle(bundleJson, generatedAt);
        }

        @JavascriptInterface
        public String loadBundle() {
            return db.loadBundle();
        }

        @JavascriptInterface
        public boolean enqueueActivity(String clientUuid, String payloadJson, String title, String subtitle, int photoCount) {
            try {
                db.enqueueActivity(clientUuid, payloadJson, title, subtitle, photoCount);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean enqueueWorkOrder(String localId, String payloadJson, String title) {
            try {
                db.enqueueWorkOrder(localId, payloadJson, title);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String listQueues() {
            try {
                JSONObject obj = new JSONObject();
                obj.put("activities", db.listActivities(false, false));
                obj.put("workOrders", db.listWorkOrders(false, false));
                return obj.toString();
            } catch (JSONException e) {
                return "{\"activities\":[],\"workOrders\":[]}";
            }
        }

        @JavascriptInterface
        public void retryErrors() {
            db.retryErrors();
        }

        @JavascriptInterface
        public void clearSynced() {
            db.clearSynced();
        }

        @JavascriptInterface
        public void deleteQueueItem(String clientUuid) {
            String payload = db.getActivityPayload(clientUuid);
            deleteLocalMediaForPayload(payload);
            db.deleteQueueItem(clientUuid);
        }

        @JavascriptInterface
        public void deleteWorkOrderQueueItem(String localId) {
            db.deleteWorkOrderQueueItem(localId);
        }

        @JavascriptInterface
        public void deleteMediaFile(String localFile) {
            File f = resolveSafeMediaFile(localFile);
            if (f != null && f.exists()) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }

        @JavascriptInterface
        public void capturePhoto(String callbackId) {
            runOnUiThread(() -> {
                pendingPhotoCallbackId = callbackId;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_PERM_CAMERA);
                } else {
                    launchCameraIntent();
                }
            });
        }

        @JavascriptInterface
        public void pickPhoto(String callbackId) {
            runOnUiThread(() -> {
                pendingPhotoCallbackId = callbackId;
                launchGalleryIntent();
            });
        }

        @JavascriptInterface
        public void requestLocation(String callbackId) {
            runOnUiThread(() -> {
                pendingLocationCallbackId = callbackId;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        && checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                        && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(
                            new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION},
                            REQ_PERM_LOCATION
                    );
                } else {
                    fetchGpsLocation();
                }
            });
        }

        @JavascriptInterface
        public void nativeHttp(final String requestId, final String method, final String url, final String token, final String bodyJson) {
            executor.execute(() -> {
                try {
                    HttpResponse resp = doHttpRequest(method, url, token, bodyJson, 25000);
                    JSONObject result = new JSONObject();
                    result.put("ok", resp.code >= 200 && resp.code < 300);
                    result.put("status", resp.code);
                    result.put("body", resp.body);
                    result.put("error", "");
                    evalJs("window.__onNativeHttp && window.__onNativeHttp(" + JSONObject.quote(requestId) + "," + result.toString() + ");");
                } catch (Exception e) {
                    try {
                        JSONObject result = new JSONObject();
                        result.put("ok", false);
                        result.put("status", 0);
                        result.put("body", "");
                        result.put("error", e.getMessage() != null ? e.getMessage() : "Falha de conexão");
                        evalJs("window.__onNativeHttp && window.__onNativeHttp(" + JSONObject.quote(requestId) + "," + result.toString() + ");");
                    } catch (JSONException ignored) {
                    }
                }
            });
        }

        @JavascriptInterface
        public void syncPendingNow(final String requestId) {
            if (!isSyncing.compareAndSet(false, true)) {
                return;
            }
            executor.execute(() -> {
                int syncedActivities = 0;
                int syncedWorkOrders = 0;
                int failed = 0;
                boolean authExpired = false;
                boolean networkError = false;
                String lastReportCode = "";
                String lastOrderNumber = "";

                try {
                    String serverUrl = normalizeBaseUrl(db.getConfig("server_url", DEFAULT_SERVER_URL));
                    String token = db.getConfig("token", "");
                    if (serverUrl.isEmpty() || token.isEmpty() || !checkIsOnline()) {
                        networkError = !checkIsOnline();
                        return;
                    }

                    // 1. Sync pending Field Work Orders first
                    JSONArray pendingWos = db.listWorkOrders(true, true);
                    for (int i = 0; i < pendingWos.length(); i++) {
                        JSONObject item = pendingWos.getJSONObject(i);
                        String localId = item.getString("localId");
                        String payloadJson = item.getString("payloadJson");
                        try {
                            HttpResponse resp = doHttpRequest("POST", serverUrl + "/api/work-orders", token, payloadJson, 25000);
                            if (resp.code == 401) {
                                authExpired = true;
                                break;
                            }
                            if (resp.code == 408 || resp.code == 429 || resp.code >= 500) {
                                networkError = true;
                                break;
                            }
                            if (resp.code >= 200 && resp.code < 300) {
                                String orderNumber = "";
                                try {
                                    JSONObject r = new JSONObject(resp.body);
                                    orderNumber = r.optString("orderNumber", "");
                                } catch (Exception ignored) {
                                }
                                db.markWorkOrderSynced(localId, orderNumber);
                                syncedWorkOrders++;
                            } else {
                                db.markWorkOrderError(localId, extractApiError(resp.body, resp.code));
                                failed++;
                            }
                        } catch (IOException ioe) {
                            networkError = true;
                            break;
                        }
                    }

                    // 2. Sync pending Field Checklists / Activities one by one
                    if (!authExpired && !networkError) {
                        JSONArray pendingActs = db.listActivities(true, true);
                        for (int i = 0; i < pendingActs.length(); i++) {
                            JSONObject item = pendingActs.getJSONObject(i);
                            String clientUuid = item.getString("clientUuid");
                            String payloadJson = item.getString("payloadJson");
                            try {
                                JSONObject payload = new JSONObject(payloadJson);
                                JSONArray media = payload.optJSONArray("media");
                                if (media != null) {
                                    JSONArray enriched = new JSONArray();
                                    for (int m = 0; m < media.length(); m++) {
                                        JSONObject mo = media.optJSONObject(m);
                                        if (mo == null) continue;
                                        JSONObject cleanMedia = new JSONObject();
                                        cleanMedia.put("fileName", mo.optString("fileName", "foto.jpg"));
                                        cleanMedia.put("mimeType", mo.optString("mimeType", "image/jpeg"));
                                        cleanMedia.put("category", mo.optString("category", "PHOTO"));
                                        cleanMedia.put("photoStage", mo.optString("photoStage", "GENERAL"));
                                        if (mo.has("caption") && !mo.isNull("caption")) {
                                            cleanMedia.put("caption", mo.optString("caption"));
                                        }
                                        String localFile = mo.optString("localFile", "");
                                        if (!localFile.isEmpty()) {
                                            File f = resolveSafeMediaFile(localFile);
                                            if (f != null && f.exists()) {
                                                cleanMedia.put("dataBase64", readFileAsBase64DataUrl(f));
                                                enriched.put(cleanMedia);
                                            }
                                        } else if (mo.has("dataBase64") && !mo.isNull("dataBase64")) {
                                            cleanMedia.put("dataBase64", mo.optString("dataBase64"));
                                            enriched.put(cleanMedia);
                                        }
                                    }
                                    payload.put("media", enriched);
                                }

                                HttpResponse resp = doHttpRequest("POST", serverUrl + "/api/activities", token, payload.toString(), 60000);
                                if (resp.code == 401) {
                                    authExpired = true;
                                    break;
                                }
                                if (resp.code == 408 || resp.code == 429 || resp.code >= 500) {
                                    networkError = true;
                                    break;
                                }
                                if (resp.code >= 200 && resp.code < 300) {
                                    String reportCode = "";
                                    try {
                                        JSONObject r = new JSONObject(resp.body);
                                        JSONObject rep = r.optJSONObject("report");
                                        if (rep != null) {
                                            reportCode = rep.optString("reportCode", "");
                                        }
                                        JSONObject wo = r.optJSONObject("workOrder");
                                        if (wo != null) {
                                            String onum = wo.optString("orderNumber", "");
                                            if (!onum.isEmpty()) lastOrderNumber = onum;
                                        }
                                    } catch (Exception ignored) {
                                    }
                                    db.markActivitySynced(clientUuid, reportCode);
                                    deleteLocalMediaForPayload(payloadJson);
                                    if (!reportCode.isEmpty()) lastReportCode = reportCode;
                                    syncedActivities++;
                                } else {
                                    db.markActivityError(clientUuid, extractApiError(resp.body, resp.code));
                                    failed++;
                                }
                            } catch (IOException ioe) {
                                networkError = true;
                                break;
                            } catch (Exception e) {
                                db.markActivityError(clientUuid, "Erro ao montar envio: " + e.getMessage());
                                failed++;
                            }
                        }
                    }

                    if (syncedActivities > 0 || syncedWorkOrders > 0) {
                        db.setConfig("last_sync_at", String.valueOf(System.currentTimeMillis()));
                    }
                } catch (Exception ignored) {
                    failed++;
                } finally {
                    isSyncing.set(false);
                    try {
                        JSONObject summary = new JSONObject();
                        summary.put("syncedActivities", syncedActivities);
                        summary.put("syncedWorkOrders", syncedWorkOrders);
                        summary.put("failed", failed);
                        summary.put("authExpired", authExpired);
                        summary.put("networkError", networkError);
                        summary.put("lastReportCode", lastReportCode);
                        summary.put("lastOrderNumber", lastOrderNumber);
                        summary.put("pendingCount", db.countRows("sync_queue", "PENDING"));
                        summary.put("pendingWoCount", db.countRows("work_order_queue", "PENDING"));
                        evalJs("window.__onSyncComplete && window.__onSyncComplete(" + JSONObject.quote(requestId) + "," + summary.toString() + ");");
                    } catch (JSONException ignored) {
                    }
                }
            });
        }

        @JavascriptInterface
        public void toast(final String message) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show());
        }

        @JavascriptInterface
        public void vibrate(long ms) {
            try {
                Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (v == null) return;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v.vibrate(VibrationEffect.createOneShot(Math.min(ms, 250L), VibrationEffect.DEFAULT_AMPLITUDE));
                } else {
                    v.vibrate(Math.min(ms, 250L));
                }
            } catch (Exception ignored) {
            }
        }
    }
}

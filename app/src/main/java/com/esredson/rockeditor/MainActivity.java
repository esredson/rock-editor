package com.esredson.rockeditor;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.AtomicFile;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The Android side of Rock Editor. The editor itself is the page in assets/www (built from /web);
 * this class shows it and gives it what a page can't have: the phone's files, the back button and
 * a place to remember the open tabs. The page calls it through window.RockHost, and slow calls
 * answer through window.Rock.answer(id, result).
 */
public class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net/www/";
    private static final String FALLBACK = "file:///android_asset/www/";
    private static final String EXTRA_INITIAL_URI = "android.provider.extra.INITIAL_URI";
    private static final int PICK_OPEN = 1;
    private static final int PICK_SAVE = 2;
    private static final int GOOGLE_CONSENT = 3;
    private static final int MAX_BYTES = 5 * 1024 * 1024;

    private final ExecutorService files = Executors.newSingleThreadExecutor();
    private final ExecutorService network = Executors.newFixedThreadPool(3);
    private WebView web;
    private AtomicFile session;
    private File copies;
    private Drive drive;
    private ConnectivityManager.NetworkCallback online;
    private volatile boolean dark;
    private boolean ready;
    private int pendingPick;
    private Uri toOpen;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        session = new AtomicFile(new File(getFilesDir(), "session.json"));
        copies = new File(getFilesDir(), "drive");
        drive = new Drive(this, GOOGLE_CONSENT);
        dark = isNight(getResources().getConfiguration());

        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new Host(), "RockHost");
        web.setWebViewClient(new Pages());
        setContentView(web);
        paintBars();

        if (state == null) takeFileFrom(getIntent());
        web.loadUrl(ORIGIN + "index.html");
        watchNetwork();
    }

    /** Tells the page when the internet is back, so that waiting changes are synced. */
    private void watchNetwork() {
        online = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network net) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        MainActivity.this.run("Rock.online()");
                    }
                });
            }
        };
        NetworkRequest internet = new NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build();
        getSystemService(ConnectivityManager.class).registerNetworkCallback(internet, online);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        takeFileFrom(intent);
        openWaitingFile();
    }

    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        dark = isNight(config);
        paintBars();
        run("Rock.setTheme(" + dark + ")");
    }

    @Override
    protected void onPause() {
        run("Rock.flush()");
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        getSystemService(ConnectivityManager.class).unregisterNetworkCallback(online);
        files.shutdown();
        network.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (!ready) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript("Rock.back()", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String used) {
                if (!"true".equals(used)) moveTaskToBack(true);
            }
        });
    }

    /* ---------- the look of the system bars ---------- */

    private static boolean isNight(Configuration config) {
        return (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    @SuppressWarnings("deprecation")
    private void paintBars() {
        Window window = getWindow();
        int page = getColor(R.color.page);
        window.setStatusBarColor(getColor(R.color.granite));
        window.setNavigationBarColor(page);
        window.getDecorView().setBackgroundColor(page);
        web.setBackgroundColor(page);
        int lightNavigationBar = 0x10; // View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        window.getDecorView().setSystemUiVisibility(
                dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | lightNavigationBar);
    }

    /* ---------- files handed over by other apps ---------- */

    private void takeFileFrom(Intent intent) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String action = intent.getAction();
        Uri uri = intent.getData();
        if (uri == null || !"content".equals(uri.getScheme())) return;
        if (!Intent.ACTION_VIEW.equals(action) && !Intent.ACTION_EDIT.equals(action)) return;
        keepAccess(uri, intent.getFlags());
        toOpen = uri;
    }

    private void openWaitingFile() {
        if (!ready || toOpen == null) return;
        run("Rock.open(" + JSONObject.quote(toOpen.toString()) + ")");
        toOpen = null;
    }

    /** Remembers the permission, so the file still opens from the recent files and from links. */
    private void keepAccess(Uri uri, int flags) {
        int read = Intent.FLAG_GRANT_READ_URI_PERMISSION;
        int write = Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
        try {
            getContentResolver().takePersistableUriPermission(uri, flags & (read | write));
        } catch (RuntimeException notOffered) {
            // Some apps share a file only for now. It can be edited, and saved as a new file later.
        }
    }

    /* ---------- the system's file picker ---------- */

    private void pick(int id, int request, Intent intent) {
        if (pendingPick != 0) answer(pendingPick, new JSONObject());
        pendingPick = id;
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(intent, request);
        } catch (ActivityNotFoundException e) {
            pendingPick = 0;
            answer(id, new JSONObject());
            tell(R.string.no_picker);
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == GOOGLE_CONSENT) drive.onConsent(data);
        if (request != PICK_OPEN && request != PICK_SAVE) return;
        int id = pendingPick;
        pendingPick = 0;
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (uri != null) keepAccess(uri, data.getFlags());
        if (id == 0) {
            // Android closed the app while the picker was open.
            if (uri != null && request == PICK_OPEN) {
                toOpen = uri;
                openWaitingFile();
            }
            return;
        }
        JSONObject reply = new JSONObject();
        if (uri != null) {
            put(reply, "uri", uri.toString());
            put(reply, "name", nameOf(uri));
        }
        answer(id, reply);
    }

    /* ---------- talking to the page ---------- */

    private void run(String script) {
        if (ready && !isDestroyed()) web.evaluateJavascript(script, null);
    }

    private void answer(final int id, final JSONObject reply) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (!isDestroyed()) web.evaluateJavascript("Rock.answer(" + id + "," + reply + ")", null);
            }
        });
    }

    private void tell(int text) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show();
    }

    private static void put(JSONObject json, String key, Object value) {
        try {
            json.put(key, value);
        } catch (JSONException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static JSONObject error(String code) {
        JSONObject json = new JSONObject();
        put(json, "error", code);
        return json;
    }

    /** What the page can call. These methods run on a background thread. */
    private final class Host {
        @JavascriptInterface
        public boolean isDark() {
            return dark;
        }

        @JavascriptInterface
        public void ready() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    ready = true;
                    openWaitingFile();
                }
            });
        }

        @JavascriptInterface
        public String loadSession() {
            return load(session);
        }

        @JavascriptInterface
        public void saveSession(String json) {
            store(session, json);
        }

        /* The copies of Google Drive files: one JSON file each, named after the file's id. */

        @JavascriptInterface
        public String copies() {
            JSONArray all = new JSONArray();
            File[] found = copies.listFiles();
            if (found != null) for (File file : found) {
                String name = file.getName();
                // An interrupted write leaves only the backup, which AtomicFile reads by the base name.
                if (name.endsWith(".json.bak")) name = name.substring(0, name.length() - 4);
                else if (!name.endsWith(".json") || new File(copies, name + ".bak").exists()) continue;
                String json = load(new AtomicFile(new File(copies, name)));
                if (!json.isEmpty()) all.put(json);
            }
            return all.toString();
        }

        @JavascriptInterface
        public boolean saveCopy(String id, String json) {
            return (copies.isDirectory() || copies.mkdirs()) && store(copyOf(id), json);
        }

        @JavascriptInterface
        public void deleteCopy(String id) {
            synchronized (copies) {
                copyOf(id).delete();
            }
        }

        @JavascriptInterface
        public void drive(final int id, final String request) {
            inNetwork(new Runnable() {
                @Override
                public void run() {
                    try {
                        answer(id, drive.call(new JSONObject(request)));
                    } catch (JSONException | RuntimeException e) {
                        answer(id, error("failed"));
                    }
                }
            });
        }

        @JavascriptInterface
        public void disconnect(final int id) {
            inNetwork(new Runnable() {
                @Override
                public void run() {
                    try {
                        answer(id, drive.disconnect());
                    } catch (JSONException | RuntimeException e) {
                        answer(id, error("failed"));
                    }
                }
            });
        }

        /** What Google Cloud asks for to recognize this app. */
        @JavascriptInterface
        public String identity() {
            JSONObject json = new JSONObject();
            put(json, "name", getPackageName());
            put(json, "sha1", fingerprint());
            return json.toString();
        }

        /** The short vibration when something is picked up to drag it. */
        @JavascriptInterface
        public void tick() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    web.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
                }
            });
        }

        @JavascriptInterface
        public void copyText(final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Rock Editor", text));
                }
            });
        }

        @JavascriptInterface
        public void pickOpen(final int id, final String near) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*");
                    if (!near.isEmpty()) intent.putExtra(EXTRA_INITIAL_URI, Uri.parse(near));
                    pick(id, PICK_OPEN, intent);
                }
            });
        }

        @JavascriptInterface
        public void pickSave(final int id, final String name) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pick(id, PICK_SAVE, new Intent(Intent.ACTION_CREATE_DOCUMENT)
                            .setType(typeFor(name)).putExtra(Intent.EXTRA_TITLE, name));
                }
            });
        }

        @JavascriptInterface
        public void info(final int id, final String uri) {
            inBackground(new Runnable() {
                @Override
                public void run() {
                    answer(id, describe(Uri.parse(uri)));
                }
            });
        }

        @JavascriptInterface
        public void read(final int id, final String uri) {
            inBackground(new Runnable() {
                @Override
                public void run() {
                    answer(id, readText(Uri.parse(uri)));
                }
            });
        }

        @JavascriptInterface
        public void write(final int id, final String uri, final String text, final String charset) {
            inBackground(new Runnable() {
                @Override
                public void run() {
                    answer(id, writeText(Uri.parse(uri), text, charset));
                }
            });
        }

        @JavascriptInterface
        public void openExternal(final String address, final String mime) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    openOutside(Uri.parse(address), mime);
                }
            });
        }
    }

    private void inBackground(Runnable work) {
        if (!files.isShutdown()) files.execute(work);
    }

    private void inNetwork(Runnable work) {
        if (!network.isShutdown()) network.execute(work);
    }

    /* ---------- Rock's own files ---------- */

    private AtomicFile copyOf(String id) {
        if (!id.matches("[A-Za-z0-9_-]+")) throw new IllegalArgumentException("Not a file id");
        return new AtomicFile(new File(copies, id + ".json"));
    }

    private String load(AtomicFile file) {
        synchronized (copies) {
            try {
                return new String(file.readFully(), StandardCharsets.UTF_8);
            } catch (IOException none) {
                return "";
            }
        }
    }

    private boolean store(AtomicFile file, String text) {
        synchronized (copies) {
            FileOutputStream out = null;
            try {
                out = file.startWrite();
                out.write(text.getBytes(StandardCharsets.UTF_8));
                file.finishWrite(out);
                return true;
            } catch (IOException full) {
                if (out != null) file.failWrite(out);
                return false;
            }
        }
    }

    @SuppressWarnings({"deprecation", "PackageManagerGetSignatures"})
    private String fingerprint() {
        try {
            byte[] key = getPackageManager().getPackageInfo(getPackageName(), PackageManager.GET_SIGNATURES).signatures[0].toByteArray();
            StringBuilder text = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-1").digest(key)) {
                if (text.length() > 0) text.append(':');
                text.append(String.format("%02X", b));
            }
            return text.toString();
        } catch (PackageManager.NameNotFoundException | GeneralSecurityException impossible) {
            return "";
        }
    }

    private void openOutside(Uri uri, String mime) {
        String scheme = String.valueOf(uri.getScheme()).toLowerCase();
        Intent intent = new Intent(Intent.ACTION_VIEW);
        if (scheme.equals("content")) {
            intent.setDataAndType(uri, mime.isEmpty() ? "*/*" : mime);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } else if (scheme.equals("http") || scheme.equals("https") || scheme.equals("mailto") || scheme.equals("tel")) {
            intent.setData(uri.normalizeScheme());
        } else {
            return;
        }
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            tell(R.string.no_app);
        } catch (SecurityException e) {
            tell(R.string.no_access);
        }
    }

    /* ---------- reading and writing files ---------- */

    private static String typeFor(String name) {
        String extension = name.substring(name.lastIndexOf('.') + 1).toLowerCase();
        if (extension.equals("md") || extension.equals("markdown")) return "text/markdown";
        String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
        return type != null ? type : "application/octet-stream";
    }

    private String nameOf(Uri uri) {
        try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) return c.getString(0);
        } catch (RuntimeException gone) {
            // No permission any more, or the file is no longer there.
        }
        return null;
    }

    private JSONObject describe(Uri uri) {
        String name = nameOf(uri);
        if (name == null) return error("gone");
        JSONObject reply = new JSONObject();
        put(reply, "name", name);
        try {
            put(reply, "mime", getContentResolver().getType(uri));
        } catch (RuntimeException unknown) {
            // The name is enough.
        }
        return reply;
    }

    private JSONObject readText(Uri uri) {
        byte[] bytes;
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) return error("gone");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[16384];
            for (int n; (n = in.read(part)) > 0; ) {
                out.write(part, 0, n);
                if (out.size() > MAX_BYTES) return error("size");
            }
            bytes = out.toByteArray();
        } catch (IOException | RuntimeException e) {
            return error("gone");
        }

        JSONObject reply = new JSONObject();
        try {
            return TextCodec.decode(bytes, reply) ? reply : error("binary");
        } catch (JSONException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private JSONObject writeText(Uri uri, String text, String charset) {
        charset = TextCodec.charsetFor(text, charset);
        byte[] bytes = TextCodec.encode(text, charset);
        try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) { // "t" cuts off the old text
            if (out == null) return error("denied");
            out.write(bytes);
        } catch (IOException | RuntimeException e) {
            return error("denied");
        }
        JSONObject reply = new JSONObject();
        put(reply, "charset", charset);
        return reply;
    }

    /* ---------- showing the page ---------- */

    private final class Pages extends WebViewClient {
        /** The page's own files come from the app. Anything else is refused. */
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            if (url.startsWith(FALLBACK)) return null;
            if (url.startsWith(ORIGIN)) {
                String path = request.getUrl().getPath().substring(1);
                try {
                    return new WebResourceResponse(typeOf(path), "utf-8", getAssets().open(path));
                } catch (IOException missing) {
                    // Refused below.
                }
            }
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not found",
                    Collections.<String, String>emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        private String typeOf(String path) {
            if (path.endsWith(".html")) return "text/html";
            if (path.endsWith(".js")) return "text/javascript";
            if (path.endsWith(".css")) return "text/css";
            return "font/woff2";
        }

        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return true; // The page never leaves itself.
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && request.getUrl().toString().startsWith(ORIGIN)) {
                view.loadUrl(FALLBACK + "index.html");
            }
        }

        // Android may end the page's process to free memory: start again with the remembered tabs.
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            ready = false;
            recreate();
            return true;
        }
    }
}

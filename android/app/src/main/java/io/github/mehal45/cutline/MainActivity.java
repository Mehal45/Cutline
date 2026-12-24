package io.github.mehal45.cutline;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/** The whole app: one full-screen page with the editor, plus the few things only Android can do for it. */
public final class MainActivity extends Activity {
    private static final int PICK_MEDIA = 1, PICK_PROJECT = 2;

    private FrameLayout root;
    private WebView web;
    private Store store;
    private LocalServer server;
    private Updater updater;
    private final String token = UUID.randomUUID().toString();
    private ValueCallback<Uri[]> chooser;
    private String projectCall;
    private final List<JSONObject> picked = new ArrayList<>(); // files picked this session: { path, name, size }
    private final Map<String, Output> outputs = new ConcurrentHashMap<>();
    private View fullscreen;
    private WebChromeClient.CustomViewCallback leaveFullscreen;

    /** A file being written: an export in the gallery, or a preview copy in the app's cache. */
    private static final class Output {
        Uri uri; String name; ParcelFileDescriptor fd; FileChannel channel;
    }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        store = new Store(this);
        try {
            server = new LocalServer(getAssets(), store, token, (id, at, data) -> {
                Output o = outputs.get(id);
                if (o == null) throw new IOException("that file is closed");
                while (data.hasRemaining()) at += o.channel.write(data, at);
            });
        } catch (IOException e) {
            Toast.makeText(this, "Cutline couldn't start: " + e.getMessage(), Toast.LENGTH_LONG).show();
            finish();
            return;
        }
        updater = new Updater(this, (why) -> script("window.__cutlineUpdateFailed && window.__cutlineUpdateFailed(" + JSONObject.quote(why) + ")"));
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.bg));
        root.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets i = fullscreen != null ? Insets.NONE : in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            }
            return v.onApplyWindowInsets(in);
        });
        if (Build.VERSION.SDK_INT < 30) root.setFitsSystemWindows(true);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);
        startPage();
    }

    private void startPage() {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100); // the layout is made for this size
        s.setSupportZoom(false);
        web.setLongClickable(true);
        web.addJavascriptInterface(new Bridge(), "CutlineNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (r.getUrl().toString().startsWith(server.origin() + "/")) return false;
                if (r.isForMainFrame() && "https".equals(r.getUrl().getScheme())) open(new Intent(Intent.ACTION_VIEW, r.getUrl()));
                return true; // nothing else ever loads in the app's own page
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                // Out of memory: start the page again; the editor then offers the autosaved project.
                root.removeView(web);
                web.destroy();
                for (String id : outputs.keySet()) close(id, true);
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                Toast.makeText(MainActivity.this, "The phone ran out of memory. Your project was autosaved.", Toast.LENGTH_LONG).show();
                startPage();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsConfirm(WebView v, String url, String message, android.webkit.JsResult r) {
                new android.app.AlertDialog.Builder(MainActivity.this).setMessage(message)
                    .setPositiveButton("Yes", (d, w) -> r.confirm()).setNegativeButton("Cancel", (d, w) -> r.cancel())
                    .setOnCancelListener(d -> r.cancel()).show();
                return true;
            }
            @Override public Bitmap getDefaultVideoPoster() { return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888); } // no grey play picture
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = cb;
                List<String> types = new ArrayList<>();
                for (String a : p.getAcceptTypes()) for (String t : a.split(",")) if (t.trim().matches("(video|image|audio)/.+")) types.add(t.trim());
                Intent i = picker(types);
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                if (!open(i, PICK_MEDIA)) { chooser = null; return false; }
                return true;
            }
            @Override public void onShowCustomView(View view, CustomViewCallback cb) {
                if (fullscreen != null) { cb.onCustomViewHidden(); return; }
                fullscreen = view;
                leaveFullscreen = cb;
                root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.INVISIBLE);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_USER); // turn the phone to see it bigger
                bars(false);
            }
            @Override public void onHideCustomView() {
                if (fullscreen == null) return;
                root.removeView(fullscreen);
                fullscreen = null;
                web.setVisibility(View.VISIBLE);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT);
                bars(true);
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(server.origin() + "/");
    }

    private void bars(boolean show) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                if (show) c.show(WindowInsets.Type.systemBars()); else c.hide(WindowInsets.Type.systemBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(show ? 0 : View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
        root.requestApplyInsets();
    }

    private static Intent picker(List<String> types) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        i.setType(types.size() == 1 ? types.get(0) : "*/*");
        if (types.size() > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
        return i;
    }

    private boolean open(Intent i) { return open(i, 0); }
    private boolean open(Intent i, int code) {
        try { if (code == 0) startActivity(i); else startActivityForResult(i, code); return true; }
        catch (ActivityNotFoundException e) { Toast.makeText(this, "No app on this phone can do that", Toast.LENGTH_LONG).show(); return false; }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        List<Uri> uris = new ArrayList<>();
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) for (int i = 0; i < data.getClipData().getItemCount(); i++) uris.add(data.getClipData().getItemAt(i).getUri());
            else if (data.getData() != null) uris.add(data.getData());
        }
        if (code == PICK_MEDIA && chooser != null) {
            ValueCallback<Uri[]> cb = chooser;
            chooser = null;
            new Thread(() -> { // copying a cloud file can take a while
                List<Uri> ok = new ArrayList<>();
                for (Uri u : uris) {
                    try { JSONObject f = store.add(u); synchronized (picked) { picked.add(0, f); } ok.add(u); }
                    catch (Exception e) { runOnUiThread(() -> Toast.makeText(this, "Couldn't open a file: " + e.getMessage(), Toast.LENGTH_LONG).show()); }
                }
                runOnUiThread(() -> cb.onReceiveValue(ok.isEmpty() ? null : ok.toArray(new Uri[0])));
            }).start();
        } else if (code == PICK_PROJECT && projectCall != null) {
            String call = projectCall;
            projectCall = null;
            new Thread(() -> {
                String path = null;
                try { if (!uris.isEmpty()) path = store.add(uris.get(0)).getString("path"); } catch (Exception e) { /* answered with null */ }
                String js = "__cutlineAnswer(" + JSONObject.quote(call) + "," + (path == null ? "null" : JSONObject.quote(path)) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            }).start();
        }
    }

    private void script(String js) { runOnUiThread(() -> { if (web != null && !isDestroyed()) web.evaluateJavascript(js, null); }); }

    private void back() {
        if (fullscreen != null) { leaveFullscreen.onCustomViewHidden(); return; }
        web.evaluateJavascript("!!(window.__cutlineBack && window.__cutlineBack())", (r) -> { if (!"true".equals(r)) moveTaskToBack(true); });
    }
    @Override public void onBackPressed() { back(); }

    @Override protected void onStop() {
        super.onStop();
        if (web != null) web.evaluateJavascript("window.__cutlineLeave && window.__cutlineLeave()", null); // saves the project
    }

    @Override protected void onDestroy() {
        super.onDestroy();
        for (String id : outputs.keySet()) close(id, true);
        if (web != null) { root.removeView(web); web.destroy(); }
        if (server != null) server.close();
        if (updater != null) updater.close();
    }

    private String close(String id, boolean abort) {
        Output o = outputs.remove(id);
        if (o == null) return null;
        try {
            o.channel.force(false);
            o.channel.close();
            if (o.fd != null) o.fd.close();
            if (o.uri == null) return null;
            if (abort) { store.discard(o.uri); return null; }
            return store.finish(o.uri, o.name);
        } catch (Exception e) {
            if (o.uri != null) store.discard(o.uri);
            throw new IllegalStateException("Couldn't save the file: " + e.getMessage());
        }
    }

    /** What the page can ask for. Only the app's own page is ever loaded, so only it can call these. */
    private final class Bridge {
        @JavascriptInterface public String token() { return token; }
        @JavascriptInterface public boolean exists(String path) { return store.exists(path); }

        /** The path of a file that was just picked with the page's own file button. */
        @JavascriptInterface public String pathFor(String name, double size) {
            synchronized (picked) {
                for (JSONObject f : picked) if (f.optString("name").equals(name) && f.optLong("size") == (long) size) return f.optString("path");
                for (JSONObject f : picked) if (f.optLong("size") == (long) size) return f.optString("path");
                for (JSONObject f : picked) if (f.optString("name").equals(name)) return f.optString("path");
            }
            return "";
        }

        @JavascriptInterface public void pickProject(String call) {
            runOnUiThread(() -> { projectCall = call; if (!open(picker(new ArrayList<>()), PICK_PROJECT)) web.evaluateJavascript("__cutlineAnswer(" + JSONObject.quote(call) + ",null)", null); });
        }

        /** Starts a file in the gallery; returns its id, or "!reason". */
        @JavascriptInterface public String begin(String name, String mime) {
            try {
                Output o = new Output();
                o.name = name;
                o.uri = store.newGalleryFile(name, mime);
                o.fd = store.openWrite(o.uri);
                o.channel = new FileOutputStream(o.fd.getFileDescriptor()).getChannel();
                String id = UUID.randomUUID().toString();
                outputs.put(id, o);
                return id;
            } catch (Exception e) { return "!" + e.getMessage(); }
        }

        /** Starts one of the app's own files; returns its id, or "!reason". */
        @JavascriptInterface public String beginOwn(String path) {
            try {
                Output o = new Output();
                o.channel = new FileOutputStream(store.own(path)).getChannel();
                String id = UUID.randomUUID().toString();
                outputs.put(id, o);
                return id;
            } catch (Exception e) { return "!" + e.getMessage(); }
        }

        /** Finishes a file; returns its path (gallery files), "" or "!reason". */
        @JavascriptInterface public String end(String id, boolean abort) {
            try { String p = close(id, abort); return p == null ? "" : p; } catch (RuntimeException e) { return "!" + e.getMessage(); }
        }

        @JavascriptInterface public void keepScreenOn(boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        /** what: check, download or install. Answers with { ok } or { error }. */
        @JavascriptInterface public void update(String call, String what) {
            new Thread(() -> {
                JSONObject a = new JSONObject();
                try {
                    if (what.equals("check")) a.put("ok", updater.check());
                    else {
                        if (what.equals("download")) updater.download((p) -> script("window.__cutlineUpdate && window.__cutlineUpdate(" + p + ")"));
                        else updater.install();
                        a.put("ok", true);
                    }
                } catch (Exception e) {
                    String why = e instanceof java.net.UnknownHostException || e instanceof java.net.ConnectException ? "No internet connection." : String.valueOf(e.getMessage());
                    try { a.put("error", why); } catch (org.json.JSONException never) { /* a text always fits */ }
                }
                script("__cutlineAnswer(" + JSONObject.quote(call) + "," + a + ")");
            }).start();
        }
        @JavascriptInterface public void openReleases() {
            runOnUiThread(() -> open(new Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/Mehal45/Cutline/releases/latest"))));
        }

        /** Android's Share menu for a finished video. */
        @JavascriptInterface public void share(String path) {
            Uri u = store.uriOf(path);
            if (u == null) return;
            Intent i = new Intent(Intent.ACTION_SEND).setType(getContentResolver().getType(u)).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            i.setClipData(android.content.ClipData.newUri(getContentResolver(), "video", u)); // lets the menu show its name and picture
            runOnUiThread(() -> open(Intent.createChooser(i, null)));
        }
    }
}

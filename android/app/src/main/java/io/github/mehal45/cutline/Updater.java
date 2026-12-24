package io.github.mehal45.cutline;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.os.Build;

import org.json.JSONArray;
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
import java.util.function.Consumer;
import java.util.function.DoubleConsumer;

/**
 * Updates from the app's GitHub releases: finds the newest one, downloads its APK into the cache and hands it to Android.
 * Android itself only accepts a file signed with the same key as the installed app.
 */
final class Updater {
    private static final String ASSET = "Cutline-Android.apk", ACTION = BuildConfig.APPLICATION_ID + ".UPDATE";

    private final Context app;
    private final Consumer<String> failed;
    private JSONObject latest;
    private final BroadcastReceiver result = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) { // Android asks "Update this app?"
                Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
                if (ask != null) app.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) failed.accept("");
            else if (status != PackageInstaller.STATUS_SUCCESS) failed.accept(status == PackageInstaller.STATUS_FAILURE_STORAGE
                ? "There isn't enough free space on the phone." : "Android didn't install it: " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
        }
    };

    Updater(Context context, Consumer<String> failed) {
        app = context.getApplicationContext();
        this.failed = failed;
        IntentFilter f = new IntentFilter(ACTION);
        if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(result, f, Context.RECEIVER_NOT_EXPORTED); else app.registerReceiver(result, f);
    }

    void close() { app.unregisterReceiver(result); }

    static boolean newer(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int m = i < x.length ? number(x[i]) : 0, n = i < y.length ? number(y[i]) : 0;
            if (m != n) return m > n;
        }
        return false;
    }
    private static int number(String s) { try { return Integer.parseInt(s.replaceAll("\\D.*", "")); } catch (NumberFormatException e) { return 0; } }

    private static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent", "Cutline/" + BuildConfig.VERSION_NAME);
        int code = c.getResponseCode();
        if (code != 200) { c.disconnect(); throw new IOException(code == 403 || code == 429 ? "GitHub is busy right now. Try again in a few minutes." : "GitHub answered " + code + "."); }
        return c;
    }

    /** { current, version, notes, page, available, canInstall } */
    synchronized JSONObject check() throws Exception {
        HttpURLConnection c = open(BuildConfig.UPDATE_FEED);
        ByteArrayOutputStream text = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) { copy(in, text, null); } finally { c.disconnect(); }
        JSONObject rel = new JSONObject(new String(text.toByteArray(), StandardCharsets.UTF_8)), file = null;
        JSONArray assets = rel.optJSONArray("assets");
        for (int i = 0; assets != null && i < assets.length(); i++) if (ASSET.equals(assets.getJSONObject(i).optString("name"))) file = assets.getJSONObject(i);
        String version = rel.optString("tag_name").replaceFirst("^[vV]", "");
        latest = new JSONObject().put("current", BuildConfig.VERSION_NAME).put("version", version).put("notes", rel.optString("body")).put("page", rel.optString("html_url"))
            .put("available", file != null && newer(version, BuildConfig.VERSION_NAME)).put("canInstall", true);
        if (file != null) latest.put("url", file.getString("browser_download_url")).put("size", file.getLong("size"));
        return latest;
    }

    private File file() { return new File(new File(app.getCacheDir(), "update"), "Cutline-" + latest.optString("version").replaceAll("[^0-9.]", "") + ".apk"); }

    synchronized void download(DoubleConsumer progress) throws Exception {
        if (latest == null) check();
        long size = latest.optLong("size");
        File to = file(), dir = to.getParentFile();
        if (to.exists() && to.length() == size) return; // downloaded before
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) f.delete();
        dir.mkdirs();
        File part = new File(dir, "part");
        HttpURLConnection c = open(latest.getString("url"));
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part)) { copy(in, out, (n) -> progress.accept(size > 0 ? n / size : 0)); } finally { c.disconnect(); }
        if (part.length() != size) throw new IOException("The download was interrupted. Try again.");
        PackageInfo p = app.getPackageManager().getPackageArchiveInfo(part.getPath(), 0);
        if (p == null || !BuildConfig.APPLICATION_ID.equals(p.packageName)) { part.delete(); throw new IOException("The downloaded file isn't Cutline."); }
        if (!part.renameTo(to)) throw new IOException("The phone couldn't save the update.");
    }

    synchronized void install() throws Exception {
        if (latest == null || !file().exists()) throw new IOException("Download the update first.");
        PackageInstaller pi = app.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams how = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        how.setAppPackageName(BuildConfig.APPLICATION_ID);
        how.setSize(file().length());
        // Once Cutline has updated itself one time, Android may do the next ones without asking.
        if (Build.VERSION.SDK_INT >= 31) how.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(how);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (InputStream in = new FileInputStream(file()); OutputStream out = s.openWrite("cutline", 0, file().length())) { copy(in, out, null); s.fsync(out); }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            s.commit(PendingIntent.getBroadcast(app, id, new Intent(ACTION).setPackage(app.getPackageName()), flags).getIntentSender());
        } catch (Exception e) { try { pi.abandonSession(id); } catch (RuntimeException gone) { /* already closed */ } throw e; }
    }

    private static void copy(InputStream in, OutputStream out, DoubleConsumer progress) throws IOException {
        byte[] b = new byte[65536];
        long all = 0, told = 0;
        for (int n; (n = in.read(b)) > 0; ) {
            out.write(b, 0, n);
            all += n;
            if (progress != null && System.currentTimeMillis() - told > 150) { told = System.currentTimeMillis(); progress.accept(all); }
        }
    }
}

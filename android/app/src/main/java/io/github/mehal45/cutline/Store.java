package io.github.mehal45.cutline;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.OpenableColumns;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Iterator;
import java.util.UUID;

/**
 * The files the editor can see, under made-up paths:
 *   /media/&lt;id&gt;/&lt;name&gt;  a file the user picked (kept as a lasting permission, not copied) or an export
 *   /projects/..., /proxies/..., /data/...  the app's own folders
 */
final class Store {
    private final Context context;
    private final ContentResolver resolver;
    private final File registryFile;
    private final JSONObject registry; // id -> { uri | file, name, size }

    Store(Context c) {
        context = c.getApplicationContext();
        resolver = context.getContentResolver();
        registryFile = new File(context.getFilesDir(), "media.json");
        JSONObject r;
        try { r = new JSONObject(readText(registryFile)); } catch (Exception e) { r = new JSONObject(); }
        registry = r;
        for (String d : new String[] { "projects", "data", "media" }) new File(context.getFilesDir(), d).mkdirs();
        proxies().mkdirs();
        ready().mkdirs();
    }

    /** Pieces of exports made in advance (src/ready.js). In the cache: Android may clear them when space is short. */
    private File ready() { return new File(context.getCacheDir(), "ready"); }

    /** Keeps the pieces under `most` bytes (the oldest go first). False when the phone has less than 3 GB left. */
    boolean trimReady(long most) {
        File[] all = ready().listFiles();
        if (all == null) return false;
        java.util.Arrays.sort(all, java.util.Comparator.comparingLong(File::lastModified));
        long sum = 0, old = System.currentTimeMillis() - 14L * 86400000;
        for (File f : all) sum += f.length();
        for (File f : all) {
            if (sum <= most && f.lastModified() > old) break;
            sum -= f.length();
            f.delete();
        }
        return ready().getUsableSpace() > (3L << 30);
    }

    private File proxies() { return new File(context.getCacheDir(), "proxies"); }

    /** The real file behind one of the app's own paths, or null (also for anything trying to leave its folder). */
    File own(String path) {
        File root;
        String rest;
        if (path.startsWith("/projects/")) { root = new File(context.getFilesDir(), "projects"); rest = path.substring(10); }
        else if (path.startsWith("/data/")) { root = new File(context.getFilesDir(), "data"); rest = path.substring(6); }
        else if (path.startsWith("/proxies/")) { root = proxies(); rest = path.substring(9); }
        else if (path.startsWith("/ready/")) { root = ready(); rest = path.substring(7); }
        else return null;
        if (rest.isEmpty() || rest.contains("/") || rest.contains("\\") || rest.equals("..") || rest.equals(".")) return null;
        return new File(root, rest);
    }

    private synchronized JSONObject entry(String path) {
        String[] p = path.split("/", 4);
        return p.length >= 3 && p[1].equals("media") ? registry.optJSONObject(p[2]) : null;
    }

    FileChannel openRead(String path) throws IOException {
        File f = own(path);
        if (f == null) {
            JSONObject e = entry(path);
            if (e == null) throw new IOException("unknown file");
            if (e.has("uri")) {
                ParcelFileDescriptor fd;
                try { fd = resolver.openFileDescriptor(Uri.parse(e.optString("uri")), "r"); }
                catch (SecurityException x) { throw new IOException(x); }
                if (fd == null) throw new IOException("can't open");
                return new ParcelFileDescriptor.AutoCloseInputStream(fd).getChannel();
            }
            f = new File(context.getFilesDir(), "media/" + e.optString("file"));
        }
        return new FileInputStream(f).getChannel();
    }

    boolean exists(String path) {
        try (FileChannel c = openRead(path)) { return true; } catch (Exception e) { return false; }
    }

    private static String clean(String name) { return name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_"); }

    private synchronized String register(JSONObject e, String name) throws JSONException, IOException {
        for (Iterator<String> it = registry.keys(); it.hasNext(); ) { // the same file picked again keeps its path
            String id = it.next();
            JSONObject o = registry.getJSONObject(id);
            if (e.has("uri") && e.getString("uri").equals(o.optString("uri"))) return "/media/" + id + "/" + o.getString("name");
        }
        String id = UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        e.put("name", clean(name));
        registry.put(id, e);
        writeText(registryFile, registry.toString());
        return "/media/" + id + "/" + clean(name);
    }

    /** Remembers a picked file. Files that can't be read from the middle (some cloud drives) and iPhone photos are copied. */
    JSONObject add(Uri uri) throws Exception {
        String name = "file";
        long size = -1;
        try (Cursor c = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
            if (c != null && c.moveToFirst()) { if (!c.isNull(0)) name = c.getString(0); if (!c.isNull(1)) size = c.getLong(1); }
        } catch (RuntimeException e) { /* keep the defaults */ }
        boolean lasting = false;
        try { resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); lasting = true; } catch (SecurityException e) { /* copied below */ }
        String type = String.valueOf(resolver.getType(uri));
        JSONObject e = new JSONObject();
        String kept = name;
        if (type.equals("image/heic") || type.equals("image/heif")) {
            kept = name + ".jpg";
            String file = UUID.randomUUID() + ".jpg";
            Bitmap b = ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri), (d, i, s) -> d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE));
            try (OutputStream o = new FileOutputStream(new File(context.getFilesDir(), "media/" + file))) { b.compress(Bitmap.CompressFormat.JPEG, 95, o); }
            e.put("file", file);
        } else if (lasting && seekable(uri)) {
            e.put("uri", uri.toString());
        } else {
            String file = UUID.randomUUID() + "-" + clean(name);
            try (InputStream in = resolver.openInputStream(uri); OutputStream o = new FileOutputStream(new File(context.getFilesDir(), "media/" + file))) {
                byte[] buf = new byte[1 << 16];
                for (int n; (n = in.read(buf)) > 0; ) o.write(buf, 0, n);
            }
            e.put("file", file);
        }
        String path = register(e, kept);
        return new JSONObject().put("path", path).put("name", name).put("size", size);
    }

    private boolean seekable(Uri uri) {
        try (ParcelFileDescriptor fd = resolver.openFileDescriptor(uri, "r")) {
            if (fd == null || fd.getStatSize() <= 0) return false;
            FileChannel c = new FileInputStream(fd.getFileDescriptor()).getChannel();
            c.position(1);
            c.position(0);
            return true;
        } catch (Exception e) { return false; }
    }

    /** A new file in the phone's gallery (Movies, Pictures or Music, in a Cutline folder), hidden until finish(). */
    Uri newGalleryFile(String name, String mime) throws IOException {
        Uri table = mime.startsWith("video/") ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI
            : mime.startsWith("image/") ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI : MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, clean(name));
        v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, (mime.startsWith("video/") ? "Movies" : mime.startsWith("image/") ? "Pictures" : "Music") + "/Cutline");
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri u = resolver.insert(table, v);
        if (u == null) throw new IOException("The gallery didn't accept the file");
        return u;
    }

    String finish(Uri u, String name) throws Exception {
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.IS_PENDING, 0);
        resolver.update(u, v, null, null);
        return register(new JSONObject().put("uri", u.toString()), name);
    }

    void discard(Uri u) { resolver.delete(u, null, null); }

    ParcelFileDescriptor openWrite(Uri u) throws IOException { return resolver.openFileDescriptor(u, "rw"); }

    /** The address other apps can open a picked or exported file with. */
    Uri uriOf(String path) {
        JSONObject e = entry(path);
        return e != null && e.has("uri") ? Uri.parse(e.optString("uri")) : null;
    }

    static String readText(File f) throws IOException { return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8); }

    /** Written next to the old file and swapped in, so a crash never leaves half a file. */
    static void writeText(File f, String s) throws IOException {
        File t = new File(f.getPath() + ".tmp");
        Files.write(t.toPath(), s.getBytes(StandardCharsets.UTF_8));
        Files.move(t.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING);
    }
}

package io.github.mehal45.cutline;

import android.content.res.AssetManager;
import android.net.Uri;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Serves the editor and the user's files to the app's own page, on this phone only (127.0.0.1). Everything except the
 * editor's own code needs the secret word made at start, so other apps on the phone can't read or write anything.
 */
final class LocalServer {
    interface Writer { void write(String id, long position, ByteBuffer data) throws IOException; }

    private static final int PORT = 47813; // a fixed port keeps the page's own small settings between starts
    private static final int PIECE = 1 << 20;
    private static final int MAX_BODY = 512 * 1024 * 1024;
    private final AssetManager assets;
    private final Store store;
    private final String token;
    private final Writer writer;
    private final ServerSocket socket;
    private final ExecutorService pool = Executors.newCachedThreadPool();

    LocalServer(AssetManager assets, Store store, String token, Writer writer) throws IOException {
        this.assets = assets; this.store = store; this.token = token; this.writer = writer;
        InetAddress local = InetAddress.getByName("127.0.0.1");
        ServerSocket s;
        try { s = new ServerSocket(PORT, 64, local); } catch (IOException busy) { s = new ServerSocket(0, 64, local); }
        socket = s;
        Thread t = new Thread(() -> {
            while (!socket.isClosed()) {
                try { Socket c = socket.accept(); pool.execute(() -> serve(c)); } catch (IOException e) { /* closed, or a bad connection */ }
            }
        }, "files");
        t.setDaemon(true);
        t.start();
    }

    String origin() { return "http://127.0.0.1:" + socket.getLocalPort(); }

    void close() { try { socket.close(); } catch (IOException e) { /* already closed */ } pool.shutdown(); }

    private static final class Request {
        String method, path;
        Map<String, String> headers = new HashMap<>();
        Uri uri;
        long length;
    }

    private void serve(Socket c) {
        try (Socket s = c) {
            s.setTcpNoDelay(true);
            s.setSoTimeout(60000);
            BufferedInputStream in = new BufferedInputStream(s.getInputStream(), 1 << 16);
            BufferedOutputStream out = new BufferedOutputStream(s.getOutputStream(), 1 << 16);
            while (true) {
                Request r = read(in);
                if (r == null) return;
                handle(r, in, out);
                out.flush();
            }
        } catch (IOException e) { /* the page stopped listening: normal while scrubbing */ }
    }

    private static String line(InputStream in) throws IOException {
        StringBuilder b = new StringBuilder();
        for (int c; (c = in.read()) != '\n'; ) {
            if (c < 0) { if (b.length() == 0) return null; throw new EOFException(); }
            if (c != '\r') b.append((char) c);
            if (b.length() > 65536) throw new IOException("header too long");
        }
        return b.toString();
    }

    private static Request read(InputStream in) throws IOException {
        String first = line(in);
        if (first == null) return null;
        String[] p = first.split(" ");
        if (p.length < 2 || !p[1].startsWith("/")) throw new IOException("bad request");
        Request r = new Request();
        r.method = p[0];
        for (String h; (h = line(in)) != null && !h.isEmpty(); ) {
            int i = h.indexOf(':');
            if (i > 0) r.headers.put(h.substring(0, i).toLowerCase(Locale.ROOT), h.substring(i + 1).trim());
        }
        r.uri = Uri.parse("http://127.0.0.1" + p[1]);
        r.path = r.uri.getPath();
        try { r.length = Long.parseLong(r.headers.getOrDefault("content-length", "0")); } catch (NumberFormatException e) { throw new IOException(e); }
        if (r.length < 0 || r.length > MAX_BODY) throw new IOException("too big");
        return r;
    }

    private static void head(OutputStream out, String status, String type, long length, String extra) throws IOException {
        out.write(("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + length + "\r\nX-Content-Type-Options: nosniff\r\n" + extra + "\r\n").getBytes("ISO-8859-1"));
    }

    private static void reply(OutputStream out, String status, String type, byte[] body) throws IOException {
        head(out, status, type, body.length, "Cache-Control: no-store\r\n");
        out.write(body);
    }

    private void handle(Request r, InputStream in, OutputStream out) throws IOException {
        boolean secret = r.path.startsWith("/~/");
        if (!secret) {
            for (long n = r.length; n > 0; n--) if (in.read() < 0) throw new EOFException();
            asset(r.path, out);
            return;
        }
        byte[] body = new byte[(int) r.length];
        for (int n = 0; n < body.length; ) { int k = in.read(body, n, body.length - n); if (k < 0) throw new EOFException(); n += k; }
        if (!token.equals(r.uri.getQueryParameter("t"))) { reply(out, "403 Forbidden", "text/plain", new byte[0]); return; }
        String path = r.uri.getQueryParameter("p");
        try {
            switch (r.path) {
                case "/~/file": file(r, path, out); return;
                case "/~/list": { // names of the app's own files in a folder
                    File f = store.own(path + "/x");
                    String[] names = f == null ? null : f.getParentFile().list();
                    reply(out, "200 OK", "application/json", new org.json.JSONArray(java.util.Arrays.asList(names == null ? new String[0] : names)).toString().getBytes("UTF-8"));
                    return;
                }
                case "/~/put": { // the whole file at once
                    File f = need(path), t = new File(f.getPath() + ".tmp");
                    Files.write(t.toPath(), body);
                    Files.move(t.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING);
                    break;
                }
                case "/~/trim": if (!store.trimReady(Long.parseLong(r.uri.getQueryParameter("most")))) throw new IOException("no space"); break;
                case "/~/move": Files.move(need(path).toPath(), need(r.uri.getQueryParameter("to")).toPath(), StandardCopyOption.REPLACE_EXISTING); break;
                case "/~/delete": Files.deleteIfExists(need(path).toPath()); break;
                case "/~/write": writer.write(r.uri.getQueryParameter("id"), Long.parseLong(r.uri.getQueryParameter("at")), ByteBuffer.wrap(body)); break;
                default: reply(out, "404 Not Found", "text/plain", new byte[0]); return;
            }
            reply(out, "200 OK", "text/plain", new byte[0]);
        } catch (java.net.SocketException e) {
            throw e;
        } catch (IOException | RuntimeException e) {
            reply(out, "500 Error", "text/plain; charset=utf-8", String.valueOf(e.getMessage()).getBytes("UTF-8"));
        }
    }

    private File need(String path) throws IOException {
        File f = path == null ? null : store.own(path);
        if (f == null) throw new IOException("not one of the app's files");
        return f;
    }

    private void asset(String path, OutputStream out) throws IOException {
        if (path.equals("/")) path = "/index.html";
        if (path.contains("..")) { reply(out, "404 Not Found", "text/plain", new byte[0]); return; }
        try (InputStream a = assets.open("web" + path)) {
            java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[1 << 16];
            for (int n; (n = a.read(buf)) > 0; ) b.write(buf, 0, n);
            reply(out, "200 OK", type(path), b.toByteArray());
        } catch (java.io.FileNotFoundException e) {
            reply(out, "404 Not Found", "text/plain", new byte[0]);
        }
    }

    /** A file or the asked-for part of it. */
    private void file(Request r, String path, OutputStream out) throws IOException {
        FileChannel c;
        long size;
        try { c = store.openRead(path); } catch (IOException e) { reply(out, "404 Not Found", "text/plain", new byte[0]); return; }
        try (FileChannel f = c) {
            size = f.size();
            long from = 0, to = size - 1;
            String range = r.headers.get("range");
            boolean part = range != null && range.startsWith("bytes=") && !range.contains(",");
            if (part) {
                String[] p = range.substring(6).split("-", -1);
                try {
                    if (p[0].isEmpty()) from = Math.max(0, size - Long.parseLong(p[1]));
                    else {
                        from = Long.parseLong(p[0]);
                        // A player asks for "everything from here" and then stops reading. The page may only have 6 connections
                        // open, so it gets a piece at a time and asks again when it needs more.
                        to = Math.min(to, p.length > 1 && !p[1].isEmpty() ? Long.parseLong(p[1]) : from + PIECE - 1);
                    }
                } catch (NumberFormatException e) { part = false; from = 0; }
                if (part && (from >= size || from > to)) {
                    head(out, "416 Range Not Satisfiable", "text/plain", 0, "Content-Range: bytes */" + size + "\r\n");
                    return;
                }
            }
            head(out, part ? "206 Partial Content" : "200 OK", type(path), to - from + 1,
                "Accept-Ranges: bytes\r\nCache-Control: no-store\r\n" + (part ? "Content-Range: bytes " + from + "-" + to + "/" + size + "\r\n" : ""));
            if (r.method.equals("HEAD")) return;
            ByteBuffer buf = ByteBuffer.allocate(1 << 18);
            f.position(from);
            for (long left = to - from + 1; left > 0; ) {
                buf.clear();
                buf.limit((int) Math.min(buf.capacity(), left));
                int n = f.read(buf);
                if (n < 0) throw new java.net.SocketException("file got shorter"); // drop the connection: the length was promised
                out.write(buf.array(), 0, n);
                left -= n;
            }
        }
    }

    private static String type(String path) {
        String e = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (e) {
            case "html": return "text/html; charset=utf-8";
            case "js": case "mjs": return "text/javascript; charset=utf-8";
            case "css": return "text/css; charset=utf-8";
            case "json": case "cutline": return "application/json; charset=utf-8";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "jpg": case "jpeg": return "image/jpeg";
            case "webp": return "image/webp";
            case "gif": return "image/gif";
            case "woff2": return "font/woff2";
            case "woff": return "font/woff";
            case "ttf": return "font/ttf";
            case "wasm": return "application/wasm";
            case "mp4": case "m4v": return "video/mp4";
            case "mov": return "video/mp4"; // the player refuses "video/quicktime" even when it can play the file
            case "webm": return "video/webm";
            case "mkv": return "video/x-matroska";
            case "mp3": return "audio/mpeg";
            case "m4a": case "aac": return "audio/mp4";
            case "wav": return "audio/wav";
            case "ogg": case "opus": return "audio/ogg";
            default: return "application/octet-stream";
        }
    }
}

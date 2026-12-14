package us.thefinalhour.shorts;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The videos downloaded to this phone, one folder each (named after the GitHub run). */
final class Library {
    static final class Video {
        File dir;
        long runId;
        String title = "", description = "", tags = "", hashtags = "";
        double duration;
        long made;
        String savedUri; // the copy in the phone's gallery, once saved
        int sources;
        // review: "awaiting review", "approved" or "rejected"; an approval is for one exact version
        String review = "awaiting review", reviewReason = "", approvedVersion = "";
        long reviewedAt;

        File video() { return new File(dir, "video.mp4"); }
        File thumbnail() { return new File(dir, "thumbnail.png"); }
        /** What to paste into TikTok: the description already ends with the hashtags. */
        String caption() { return description; }
    }

    private final Context ctx;
    private final File root;

    Library(Context ctx) {
        this.ctx = ctx;
        this.root = new File(ctx.getFilesDir(), "videos");
        root.mkdirs();
    }

    boolean has(long runId) { return new File(new File(root, String.valueOf(runId)), "video.mp4").exists(); }

    List<Video> list() {
        List<Video> out = new ArrayList<>();
        File[] dirs = root.listFiles(File::isDirectory);
        if (dirs == null) return out;
        for (File d : dirs) {
            Video v = load(d);
            if (v != null) out.add(v);
        }
        out.sort((a, b) -> Long.compare(b.made, a.made));
        return out;
    }

    Video load(File d) {
        File meta = new File(d, "upload.json");
        if (!meta.exists() || !new File(d, "video.mp4").exists()) return null;
        try {
            JSONObject j = new JSONObject(readText(meta));
            Video v = new Video();
            v.dir = d;
            try { v.runId = Long.parseLong(d.getName()); } catch (NumberFormatException ignored) { }
            v.title = j.optString("title");
            v.description = j.optString("description");
            v.tags = join(j.optJSONArray("tags"), ", ");
            v.hashtags = join(j.optJSONArray("hashtags"), " ");
            v.duration = j.optDouble("duration", 0);
            JSONArray src = j.optJSONArray("sources");
            v.sources = src == null ? 0 : src.length();
            File app = new File(d, "app.json");
            JSONObject a = app.exists() ? new JSONObject(readText(app)) : new JSONObject();
            v.made = a.optLong("made", d.lastModified());
            v.savedUri = a.optString("savedUri", null);
            v.review = a.optString("review", "awaiting review");
            v.reviewReason = a.optString("reviewReason", "");
            v.approvedVersion = a.optString("approvedVersion", "");
            v.reviewedAt = a.optLong("reviewedAt", 0);
            return v;
        } catch (IOException | JSONException e) {
            return null;
        }
    }

    private static String join(JSONArray a, String sep) {
        if (a == null) return "";
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < a.length(); i++) { if (i > 0) s.append(sep); s.append(a.optString(i)); }
        return s.toString();
    }

    void saveApp(Video v) {
        try {
            JSONObject a = new JSONObject();
            a.put("made", v.made);
            if (v.savedUri != null) a.put("savedUri", v.savedUri);
            a.put("review", v.review);
            a.put("reviewReason", v.reviewReason);
            a.put("approvedVersion", v.approvedVersion);
            a.put("reviewedAt", v.reviewedAt);
            writeText(new File(v.dir, "app.json"), a.toString());
        } catch (JSONException | IOException ignored) { }
    }

    /**
     * Unpacks the run's artifact ZIP. Only the files the app uses are kept, by their plain name
     * (so nothing in the ZIP can write outside the folder).
     */
    Video unpack(long runId, InputStream zip) throws IOException {
        File tmp = new File(root, runId + ".part");
        deleteAll(tmp);
        tmp.mkdirs();
        List<String> keep = Arrays.asList("video.mp4", "thumbnail.png", "upload.json", "upload.txt", "storyboard.json");
        try (ZipInputStream z = new ZipInputStream(zip)) {
            ZipEntry e;
            byte[] buf = new byte[65536];
            while ((e = z.getNextEntry()) != null) {
                if (e.isDirectory()) continue;
                String name = new File(e.getName()).getName();
                if (!keep.contains(name)) continue;
                try (OutputStream o = new FileOutputStream(new File(tmp, name))) {
                    int n;
                    while ((n = z.read(buf)) > 0) o.write(buf, 0, n);
                }
            }
        }
        if (!new File(tmp, "video.mp4").exists() || !new File(tmp, "upload.json").exists()) {
            deleteAll(tmp);
            throw new IOException("The download has no video in it.");
        }
        File dir = new File(root, String.valueOf(runId));
        deleteAll(dir);
        if (!tmp.renameTo(dir)) throw new IOException("Couldn't save the video.");
        Video v = load(dir);
        v.made = System.currentTimeMillis();
        saveApp(v);
        return v;
    }

    void delete(Video v) { deleteAll(v.dir); }

    // ---- review ----

    /** The exact version: a SHA-256 of the video, thumbnail, script and publishing details. */
    static String version(Video v) throws IOException {
        try {
            java.security.MessageDigest all = java.security.MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[65536];
            for (String name : new String[]{"video.mp4", "thumbnail.png", "storyboard.json", "upload.json"}) {
                File f = new File(v.dir, name);
                all.update(name.getBytes(StandardCharsets.UTF_8));
                if (!f.exists()) continue;
                try (InputStream in = new FileInputStream(f)) {
                    int n;
                    while ((n = in.read(buf)) > 0) all.update(buf, 0, n);
                }
            }
            StringBuilder s = new StringBuilder();
            for (byte b : all.digest()) s.append(String.format("%02x", b));
            return s.substring(0, 16);
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }

    /** Automated checks, like the studio's: each is {status, label, detail}; status pass, warn or fail. */
    static List<String[]> checks(Video v) {
        List<String[]> out = new ArrayList<>();
        boolean video = v.video().length() > 0;
        out.add(new String[]{video ? "pass" : "fail", "Render complete", video ? String.format(java.util.Locale.US, "%.1f MB", v.video().length() / 1e6) : "video.mp4 is missing"});
        boolean dur = v.duration >= 5 && v.duration <= 180;
        out.add(new String[]{dur ? "pass" : "fail", "Duration", String.format(java.util.Locale.US, "%.1f s%s", v.duration, dur ? "" : " (Shorts: up to 3 minutes)")});
        boolean th = v.thumbnail().length() > 0;
        out.add(new String[]{th ? "pass" : "warn", "Thumbnail", th ? "1080×1920" : "missing"});
        String meta = v.title.isEmpty() ? "no title" : v.title.length() > 100 ? "title over 100 characters" : v.description.isEmpty() ? "no description" : v.hashtags.isEmpty() ? "no hashtags" : "";
        out.add(new String[]{v.title.isEmpty() ? "fail" : meta.isEmpty() ? "pass" : "warn", "Metadata complete", meta.isEmpty() ? "Title, description and hashtags" : meta});
        out.add(new String[]{v.sources > 0 ? "pass" : "warn", "Sources attached", v.sources > 0 ? v.sources + " source note(s)" : "None: check the facts yourself"});
        return out;
    }

    static int count(List<String[]> checks, String status) {
        int n = 0;
        for (String[] c : checks) if (c[0].equals(status)) n++;
        return n;
    }

    void approve(Video v) throws IOException {
        if (count(checks(v), "fail") > 0) throw new IOException("A check fails, so it can't be approved.");
        v.approvedVersion = version(v);
        v.review = "approved";
        v.reviewReason = "";
        v.reviewedAt = System.currentTimeMillis();
        saveApp(v);
    }

    void reject(Video v, String reason) {
        v.review = "rejected";
        v.reviewReason = reason;
        v.approvedVersion = "";
        v.reviewedAt = System.currentTimeMillis();
        saveApp(v);
    }

    /** Whether this exact video may be posted: approved, and unchanged since. Reads the files, so not on the main thread. */
    boolean canPost(Video v) throws IOException {
        if (!"approved".equals(v.review)) return false;
        if (version(v).equals(v.approvedVersion)) return true;
        v.review = "awaiting review"; // it changed after it was approved
        v.reviewReason = "It changed after it was approved";
        v.approvedVersion = "";
        saveApp(v);
        return false;
    }

    /** Copies the video into the gallery (Movies/Andromeda Shorts) once; returns its address. */
    Uri saveToGallery(Video v) throws IOException {
        ContentResolver cr = ctx.getContentResolver();
        if (v.savedUri != null) {
            Uri u = Uri.parse(v.savedUri);
            try (ParcelFileDescriptor fd = cr.openFileDescriptor(u, "r")) {
                if (fd != null) return u;
            } catch (Exception gone) {
                // deleted from the gallery: save it again
            }
        }
        ContentValues cv = new ContentValues();
        cv.put(MediaStore.Video.Media.DISPLAY_NAME, fileName(v.title) + ".mp4");
        cv.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
        cv.put(MediaStore.Video.Media.RELATIVE_PATH, "Movies/Andromeda Shorts");
        cv.put(MediaStore.Video.Media.IS_PENDING, 1);
        Uri u = cr.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), cv);
        if (u == null) throw new IOException("The gallery refused the video.");
        try (OutputStream o = cr.openOutputStream(u); InputStream in = new FileInputStream(v.video())) {
            if (o == null) throw new IOException("Couldn't write to the gallery.");
            copy(in, o);
        }
        cv.clear();
        cv.put(MediaStore.Video.Media.IS_PENDING, 0);
        cr.update(u, cv, null, null);
        // the thumbnail too, next to it in Pictures
        try {
            ContentValues iv = new ContentValues();
            iv.put(MediaStore.Images.Media.DISPLAY_NAME, fileName(v.title) + " thumbnail.png");
            iv.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
            iv.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Andromeda Shorts");
            Uri t = cr.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), iv);
            if (t != null) try (OutputStream o = cr.openOutputStream(t); InputStream in = new FileInputStream(v.thumbnail())) { if (o != null) copy(in, o); }
        } catch (Exception ignored) { }
        v.savedUri = u.toString();
        saveApp(v);
        return u;
    }

    static String fileName(String title) {
        String s = title.replaceAll("[\\\\/:*?\"<>|]", "").trim();
        if (s.length() > 60) s = s.substring(0, 60).trim();
        return s.isEmpty() ? "Andromeda Short" : s;
    }

    static void copy(InputStream in, OutputStream o) throws IOException {
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
    }

    static String readText(File f) throws IOException {
        try (InputStream in = new FileInputStream(f)) {
            java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
            copy(in, o);
            return o.toString("UTF-8");
        }
    }

    static void writeText(File f, String s) throws IOException {
        try (OutputStream o = new FileOutputStream(f)) { o.write(s.getBytes(StandardCharsets.UTF_8)); }
    }

    static void deleteAll(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteAll(k);
        f.delete();
    }
}

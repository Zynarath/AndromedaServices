package us.thefinalhour.shorts;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Talks to GitHub: starts the "Andromeda Shorts: make a video" workflow, follows its runs and
 * downloads the finished video (the run's "short" artifact). Videos are made on GitHub's
 * computers, so the phone only sends a topic and downloads the result.
 */
final class GitHub {
    static final String API = "https://api.github.com";
    static final String WORKFLOW = "andromeda-shorts.yml";

    final String token, repo, ref;

    GitHub(String token, String repo, String ref) {
        this.token = token.trim();
        this.repo = repo.trim();
        this.ref = ref.trim().isEmpty() ? "main" : ref.trim();
    }

    interface Progress { void bytes(long done, long total); }

    static final class Response {
        final int code; final String body; final String location;
        Response(int code, String body, String location) { this.code = code; this.body = body; this.location = location; }
    }

    private HttpURLConnection open(String url, String method, boolean auth) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestMethod(method);
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setInstanceFollowRedirects(false);
        c.setRequestProperty("User-Agent", "AndromedaShorts-Android");
        c.setRequestProperty("Accept", "application/vnd.github+json");
        c.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
        if (auth) c.setRequestProperty("Authorization", "Bearer " + token);
        return c;
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) return "";
        try (InputStream s = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = s.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        }
    }

    Response call(String method, String path, JSONObject body) throws IOException {
        HttpURLConnection c = open(path.startsWith("http") ? path : API + path, method, true);
        try {
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                try (OutputStream o = c.getOutputStream()) { o.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
            }
            int code = c.getResponseCode();
            String text = read(code >= 400 ? c.getErrorStream() : c.getInputStream());
            return new Response(code, text, c.getHeaderField("Location"));
        } finally {
            c.disconnect();
        }
    }

    private JSONObject json(String method, String path, JSONObject body, int... ok) throws IOException {
        Response r = call(method, path, body);
        boolean good = false;
        for (int k : ok) if (k == r.code) good = true;
        if (!good) throw new IOException(explain(r));
        try {
            return r.body.isEmpty() ? new JSONObject() : new JSONObject(r.body);
        } catch (JSONException e) {
            throw new IOException("GitHub sent something unexpected (" + r.code + ").");
        }
    }

    static String explain(Response r) {
        String msg = "";
        try { msg = new JSONObject(r.body).optString("message"); } catch (JSONException ignored) { }
        switch (r.code) {
            case 401: return "GitHub didn't accept the token. Check it in Settings.";
            case 403: return "The token isn't allowed to do this" + (msg.isEmpty() ? "" : " (" + msg + ")") + ". It needs Actions: Read and write, and Contents: Read.";
            case 404: return "Not found on GitHub. Check the repository name and that the token can see it" + (msg.isEmpty() ? "" : " (" + msg + ")") + ".";
            case 422: return "GitHub refused: " + msg;
            default: return "GitHub error " + r.code + (msg.isEmpty() ? "" : ": " + msg);
        }
    }

    static String enc(String s) {
        try { return URLEncoder.encode(s, "UTF-8").replace("+", "%20"); } catch (Exception e) { return s; }
    }

    private String repoPath() { return "/repos/" + repo; }

    /** Checks the token and repository; returns a short description. */
    String check() throws IOException {
        JSONObject r = json("GET", repoPath(), null, 200);
        json("GET", repoPath() + "/actions/workflows/" + WORKFLOW, null, 200);
        return r.optString("full_name", repo);
    }

    void dispatch(String topic, String storyboard, String notes, String voice, String requestId) throws IOException {
        try {
            JSONObject inputs = new JSONObject();
            inputs.put("topic", topic);
            if (storyboard != null && !storyboard.isEmpty()) inputs.put("storyboard", storyboard);
            inputs.put("notes", notes);
            inputs.put("voice", voice);
            inputs.put("request_id", requestId);
            JSONObject body = new JSONObject();
            body.put("ref", ref);
            body.put("inputs", inputs);
            json("POST", repoPath() + "/actions/workflows/" + WORKFLOW + "/dispatches", body, 204, 200);
        } catch (JSONException e) {
            throw new IOException(e.getMessage());
        }
    }

    JSONArray runs(int count) throws IOException {
        return json("GET", repoPath() + "/actions/workflows/" + WORKFLOW + "/runs?per_page=" + count, null, 200).optJSONArray("workflow_runs");
    }

    JSONArray jobs(long runId) throws IOException {
        return json("GET", repoPath() + "/actions/runs/" + runId + "/jobs", null, 200).optJSONArray("jobs");
    }

    /** The run's "short" artifact, or null. */
    JSONObject artifact(long runId) throws IOException {
        JSONArray a = json("GET", repoPath() + "/actions/runs/" + runId + "/artifacts", null, 200).optJSONArray("artifacts");
        if (a == null) return null;
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o != null && "short".equals(o.optString("name"))) return o;
        }
        return null;
    }

    void cancel(long runId) throws IOException {
        json("POST", repoPath() + "/actions/runs/" + runId + "/cancel", null, 202, 200);
    }

    /** The storyboards in "Andromeda Shorts/stories" (file names). */
    String[] stories() throws IOException {
        Response r = call("GET", repoPath() + "/contents/" + enc("Andromeda Shorts") + "/stories?ref=" + enc(ref), null);
        if (r.code != 200) throw new IOException(explain(r));
        try {
            JSONArray a = new JSONArray(r.body);
            java.util.ArrayList<String> names = new java.util.ArrayList<>();
            for (int i = 0; i < a.length(); i++) {
                String n = a.getJSONObject(i).optString("name");
                if (n.endsWith(".json")) names.add(n);
            }
            return names.toArray(new String[0]);
        } catch (JSONException e) {
            throw new IOException("Couldn't read the list of scripts.");
        }
    }

    /**
     * Opens a download that GitHub answers with a redirect to its file storage. The token is
     * sent to GitHub only, never to the storage address.
     */
    InputStream openRedirected(String url, Progress progress) throws IOException {
        Response r = call("GET", url, null);
        if (r.code != 302 && r.code != 301 && r.code != 307) {
            if (r.code == 410) throw new IOException("This video has expired on GitHub (they keep it 14 days).");
            throw new IOException(explain(r));
        }
        final HttpURLConnection c = open(r.location, "GET", false);
        c.setRequestProperty("Accept", "*/*");
        int code = c.getResponseCode();
        if (code != 200) { c.disconnect(); throw new IOException("Download failed (" + code + ")."); }
        final long total = c.getContentLengthLong();
        final InputStream in = c.getInputStream();
        return new InputStream() {
            long done = 0, lastReport = 0;
            @Override public int read() throws IOException { int b = in.read(); if (b >= 0) step(1); return b; }
            @Override public int read(byte[] b, int off, int len) throws IOException { int n = in.read(b, off, len); if (n > 0) step(n); return n; }
            private void step(int n) { done += n; if (progress != null && done - lastReport > 256 * 1024) { lastReport = done; progress.bytes(done, total); } }
            @Override public void close() throws IOException { in.close(); c.disconnect(); }
        };
    }

    /** The last lines of a job's log that look like the reason it failed. */
    String failure(long runId) throws IOException {
        JSONArray jobs = jobs(runId);
        if (jobs == null || jobs.length() == 0) return "No details.";
        long jobId = jobs.optJSONObject(0).optLong("id");
        StringBuilder why = new StringBuilder();
        try (InputStream in = openRedirected(API + repoPath() + "/actions/jobs/" + jobId + "/logs", null)) {
            String[] lines = read(in).split("\n");
            java.util.ArrayList<String> hits = new java.util.ArrayList<>();
            for (String l : lines) {
                String t = l.replaceFirst("^\\S+Z ", "");
                if (t.contains("Error") || t.contains("error:") || t.contains("warning:") || t.contains("failed")) hits.add(t.trim());
            }
            for (int i = Math.max(0, hits.size() - 6); i < hits.size(); i++) why.append(hits.get(i)).append('\n');
        }
        return why.length() == 0 ? "The log has no error lines. Open the run on GitHub for the full log." : why.toString().trim();
    }

    String runUrl(long runId) { return "https://github.com/" + repo + "/actions/runs/" + runId; }
}

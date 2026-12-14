package us.thefinalhour.shorts;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Andromeda Shorts for Android: type a topic, and GitHub makes the video (with the workflow in
 * this repository); the app follows it, downloads it, plays it, saves it to the gallery and
 * hands it to TikTok or YouTube.
 */
public class MainActivity extends Activity {
    static final String DEFAULT_REPO = "zynarath/AndromedaServices";
    // "" keeps the script's own narrator (Jake on History With Jake); characters always keep their voices
    static final String[][] VOICES = {
        {"", "The script's narrator (Jake)"},
        {"en-US-AndrewNeural", "Andrew (US, warm)"}, {"en-US-GuyNeural", "Guy (US, newsreader)"},
        {"en-US-ChristopherNeural", "Christopher (US, deep)"}, {"en-US-BrianNeural", "Brian (US, casual)"},
        {"en-US-AriaNeural", "Aria (US)"}, {"en-US-JennyNeural", "Jenny (US)"}, {"en-GB-RyanNeural", "Ryan (UK)"},
        {"en-GB-SoniaNeural", "Sonia (UK)"}, {"en-AU-WilliamNeural", "William (Australia)"},
        {"en-AU-NatashaNeural", "Natasha (Australia)"}, {"en-GB-ThomasNeural", "Thomas (UK)"},
        {"en-IE-ConnorNeural", "Connor (Ireland)"}, {"en-NZ-MitchellNeural", "Mitchell (New Zealand)"},
    };

    final ExecutorService io = Executors.newFixedThreadPool(3);
    final Handler main = new Handler(Looper.getMainLooper());
    Ui ui;
    Library library;
    SharedPreferences prefs;

    FrameLayout content;
    LinearLayout tabs;
    int tab = 0; // 0 make, 1 review, 2 settings
    Player player; // the open video, if any

    // Make screen state
    LinearLayout runsBox;
    TextView runsNote;
    String[] stories = {"munich-1938.json", "ww2-start.json"};
    final Map<Long, String> downloading = new HashMap<>();
    final Set<Long> failedDownload = new HashSet<>();
    boolean resumed;
    final Runnable poll = this::refreshRuns;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        ui = new Ui(this);
        library = new Library(this);
        prefs = getSharedPreferences("shorts", MODE_PRIVATE);
        getWindow().setStatusBarColor(Ui.BG);
        getWindow().setNavigationBarColor(Ui.CARD);

        LinearLayout shell = ui.column();
        shell.setBackgroundColor(Ui.BG);
        content = new FrameLayout(this);
        shell.addView(content, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        tabs = ui.row();
        tabs.setBackgroundColor(Ui.CARD);
        shell.addView(tabs, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ui.dp(58)));
        setContentView(shell);
        show(token().isEmpty() ? 2 : 0);
    }

    @Override protected void onResume() { super.onResume(); resumed = true; if (tab == 0) refreshRuns(); }
    @Override protected void onPause() { super.onPause(); resumed = false; main.removeCallbacks(poll); if (player != null) player.pause(); }
    @Override protected void onDestroy() { super.onDestroy(); io.shutdownNow(); }

    @Override
    public void onBackPressed() {
        if (player != null) { closePlayer(); return; }
        if (tab != 0) { show(0); return; }
        super.onBackPressed();
    }

    String token() { return prefs.getString("token", ""); }
    GitHub gh() { return new GitHub(token(), prefs.getString("repo", DEFAULT_REPO), prefs.getString("ref", "main")); }

    void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }

    // ---- shell ----

    void show(int which) {
        tab = which;
        closePlayerQuietly();
        main.removeCallbacks(poll);
        tabs.removeAllViews();
        String[] names = {"Make", "Review", "Settings"};
        for (int i = 0; i < names.length; i++) {
            final int k = i;
            TextView t = ui.text(names[i], 15, i == which ? Ui.ACCENT : Ui.DIM);
            t.setTypeface(i == which ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
            t.setGravity(Gravity.CENTER);
            t.setOnClickListener(v -> show(k));
            tabs.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
        }
        content.removeAllViews();
        if (which == 0) content.addView(makeScreen());
        else if (which == 1) content.addView(videosScreen());
        else content.addView(settingsScreen());
    }

    LinearLayout page(ScrollView[] scrollOut) {
        ScrollView sv = new ScrollView(this);
        sv.setFillViewport(true);
        LinearLayout col = ui.column();
        int p = ui.dp(14);
        col.setPadding(p, p, p, p);
        sv.addView(col);
        TextView h = ui.text("Andromeda ", 24, Ui.TEXT);
        h.setTypeface(Typeface.DEFAULT_BOLD);
        h.append(colored("Shorts", Ui.ACCENT));
        col.addView(h);
        TextView sub = ui.note("Cartoon history videos for TikTok and YouTube Shorts.");
        sub.setPadding(0, ui.dp(2), 0, ui.dp(14));
        col.addView(sub);
        scrollOut[0] = sv;
        return col;
    }

    static CharSequence colored(String s, int color) {
        android.text.SpannableString sp = new android.text.SpannableString(s);
        sp.setSpan(new android.text.style.ForegroundColorSpan(color), 0, s.length(), 0);
        return sp;
    }

    // ---- Make ----

    View makeScreen() {
        ScrollView[] sv = new ScrollView[1];
        LinearLayout col = page(sv);
        if (token().isEmpty()) {
            LinearLayout w = ui.card(col, null);
            w.setBackground(ui.round(0xFF3A2F12, 12, 0xFF6B5520));
            TextView t = ui.text("Connect GitHub first (Settings): the videos are made there, so this phone only sends the topic and downloads the result.", 14, 0xFFF3DCA0);
            w.addView(t);
            w.addView(ui.wide(ui.button("Open Settings", 1, v -> show(2))));
        }
        LinearLayout card = ui.card(col, "New video");
        card.addView(ui.label("Topic"));
        EditText topic = ui.field("e.g. Why Rome fell, The Cuban Missile Crisis", false, false);
        topic.setText(prefs.getString("draftTopic", ""));
        card.addView(topic);
        card.addView(ui.label("Notes for the writer (optional)"));
        EditText notes = ui.field("Angle, jokes, things to include", true, false);
        card.addView(notes);
        card.addView(ui.label("Voice"));
        Spinner voice = spinner(labels(VOICES), indexOfVoice(prefs.getString("narratorVoice", VOICES[0][0])));
        card.addView(voice);
        card.addView(ui.label("Or, with no topic, make a ready-made script"));
        Spinner story = spinner(stories, 0);
        card.addView(story);
        Button go = ui.button("Make video", 1, null);
        go.setOnClickListener(v -> {
            String t = topic.getText().toString().trim();
            String voiceId = VOICES[voice.getSelectedItemPosition()][0];
            prefs.edit().putString("narratorVoice", voiceId).putString("draftTopic", "").apply();
            String storyName = stories.length > 0 ? stories[Math.max(0, story.getSelectedItemPosition())] : "ww2-start.json";
            start(t, storyName, notes.getText().toString().trim(), voiceId, go);
        });
        LinearLayout.LayoutParams gp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        gp.topMargin = ui.dp(14);
        card.addView(go, gp);
        card.addView(ui.note("A new topic is written by Claude (needs the ANTHROPIC_API_KEY secret on GitHub). Making a video takes about 6–10 minutes; you can leave the app meanwhile."));

        LinearLayout rc = ui.card(col, "Production queue");
        runsBox = ui.column();
        rc.addView(runsBox);
        runsNote = ui.note(token().isEmpty() ? "Nothing yet." : "Loading…");
        rc.addView(runsNote);

        if (!token().isEmpty()) {
            io.execute(() -> {
                try {
                    String[] s = gh().stories();
                    if (s.length > 0) main.post(() -> {
                        stories = s;
                        story.setAdapter(adapter(s));
                    });
                } catch (Exception ignored) { }
            });
        }
        return sv[0];
    }

    String[] labels(String[][] pairs) { String[] out = new String[pairs.length]; for (int i = 0; i < pairs.length; i++) out[i] = pairs[i][1]; return out; }
    int indexOfVoice(String id) { for (int i = 0; i < VOICES.length; i++) if (VOICES[i][0].equals(id)) return i; return 0; }

    ArrayAdapter<String> adapter(String[] items) {
        ArrayAdapter<String> a = new ArrayAdapter<String>(this, android.R.layout.simple_spinner_item, items) {
            @Override public View getView(int pos, View cv, ViewGroup parent) { TextView t = (TextView) super.getView(pos, cv, parent); t.setTextColor(Ui.TEXT); t.setTextSize(16); return t; }
            @Override public View getDropDownView(int pos, View cv, ViewGroup parent) { TextView t = (TextView) super.getDropDownView(pos, cv, parent); t.setTextColor(Ui.TEXT); t.setBackgroundColor(Ui.CARD); t.setPadding(ui.dp(14), ui.dp(12), ui.dp(14), ui.dp(12)); return t; }
        };
        a.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        return a;
    }

    Spinner spinner(String[] items, int selected) {
        Spinner s = new Spinner(this, Spinner.MODE_DROPDOWN);
        s.setAdapter(adapter(items));
        s.setSelection(selected);
        s.setBackground(ui.round(Ui.FIELD, 10, Ui.LINE));
        s.setPopupBackgroundDrawable(ui.round(Ui.CARD, 10, Ui.LINE));
        s.setPadding(ui.dp(4), ui.dp(4), ui.dp(4), ui.dp(4));
        return s;
    }

    Set<String> pending() { return new HashSet<>(prefs.getStringSet("pending", new HashSet<>())); }

    void start(String topic, String story, String notes, String voice, Button go) {
        if (token().isEmpty()) { show(2); return; }
        go.setEnabled(false);
        go.setText("Starting…");
        String id = Long.toHexString(new SecureRandom().nextLong() & 0xFFFFFFFFFFL);
        io.execute(() -> {
            try {
                gh().dispatch(topic, story, notes, voice, id);
                Set<String> p = pending();
                p.add(id);
                prefs.edit().putStringSet("pending", p).apply();
                main.post(() -> {
                    toast("Started on GitHub. It appears below in a few seconds.");
                    go.setEnabled(true);
                    go.setText("Make video");
                    main.postDelayed(this::refreshRuns, 4000);
                });
            } catch (Exception e) {
                main.post(() -> { go.setEnabled(true); go.setText("Make video"); alert("Couldn't start the video", e.getMessage()); });
            }
        });
    }

    static final class Run {
        long id; String title, status, conclusion, step = "", requestId = "", created; Instant started, updated;
    }

    void refreshRuns() {
        main.removeCallbacks(poll);
        if (tab != 0 || !resumed || token().isEmpty() || player != null) return;
        io.execute(() -> {
            List<Run> runs = new ArrayList<>();
            String error = null;
            try {
                GitHub gh = gh();
                JSONArray a = gh.runs(10);
                for (int i = 0; a != null && i < a.length(); i++) {
                    JSONObject o = a.getJSONObject(i);
                    Run r = new Run();
                    r.id = o.getLong("id");
                    String t = o.optString("display_title", "Video");
                    int dot = t.lastIndexOf(" · ");
                    if (dot > 0) { r.requestId = t.substring(dot + 3); t = t.substring(0, dot); }
                    r.title = t.endsWith(".json") ? "Script: " + t.replace(".json", "") : t;
                    r.status = o.optString("status");
                    r.conclusion = o.optString("conclusion", "");
                    try { r.started = Instant.parse(o.optString("run_started_at", o.optString("created_at"))); } catch (Exception ignored) { }
                    try { r.updated = Instant.parse(o.optString("updated_at")); } catch (Exception ignored) { }
                    if (!"completed".equals(r.status)) {
                        try {
                            JSONArray jobs = gh.jobs(r.id);
                            JSONArray steps = jobs != null && jobs.length() > 0 ? jobs.getJSONObject(0).optJSONArray("steps") : null;
                            for (int k = 0; steps != null && k < steps.length(); k++) {
                                JSONObject s = steps.getJSONObject(k);
                                if ("in_progress".equals(s.optString("status"))) r.step = stepName(s.optString("name"));
                            }
                        } catch (Exception ignored) { }
                    }
                    runs.add(r);
                }
            } catch (Exception e) {
                error = e.getMessage();
            }
            final String err = error;
            main.post(() -> showRuns(runs, err));
        });
    }

    static String stepName(String s) {
        if (s.contains("ffmpeg") || s.contains("npm") || s.contains("Set up") || s.contains("checkout") || s.contains("setup-node")) return "Getting ready";
        if (s.contains("Make the video")) return "Writing the script and drawing the video";
        if (s.contains("upload-artifact")) return "Packing it up";
        return s;
    }

    void showRuns(List<Run> runs, String error) {
        if (runsBox == null || tab != 0) return;
        runsBox.removeAllViews();
        Set<String> pend = pending();
        Set<String> seen = new HashSet<>();
        boolean active = false;
        for (Run r : runs) {
            seen.add(r.requestId);
            boolean done = "completed".equals(r.status);
            boolean ok = done && "success".equals(r.conclusion);
            if (!done) active = true;
            boolean have = library.has(r.id);
            // started from this phone: download by itself when it's ready
            if (ok && !have && pend.contains(r.requestId) && !downloading.containsKey(r.id) && !failedDownload.contains(r.id)) download(r.id, false);
            if (ok && have && pend.contains(r.requestId)) { pend.remove(r.requestId); prefs.edit().putStringSet("pending", pend).apply(); }
            runsBox.addView(runRow(r, have));
        }
        // just started, not listed by GitHub yet
        for (String id : pend) if (!seen.contains(id)) { active = true; TextView t = ui.note("Starting a new video…"); runsBox.addView(t, 0); }
        if (error != null) runsNote.setText(error);
        else runsNote.setText(runs.isEmpty() ? "No videos made on GitHub yet." : "");
        runsNote.setVisibility(runsNote.getText().length() == 0 ? View.GONE : View.VISIBLE);
        if (resumed) main.postDelayed(poll, active || !downloading.isEmpty() ? 8000 : 45000);
    }

    View runRow(Run r, boolean have) {
        LinearLayout box = ui.column();
        box.setPadding(0, ui.dp(10), 0, ui.dp(10));
        LinearLayout top = ui.row();
        TextView title = ui.text(r.title, 15, Ui.TEXT);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        boolean done = "completed".equals(r.status);
        String chip; int color;
        if (!done) { chip = "queued".equals(r.status) ? "waiting" : "making"; color = Ui.ACCENT; }
        else if ("success".equals(r.conclusion)) { chip = have ? "on this phone" : "ready"; color = Ui.GREEN; }
        else if ("cancelled".equals(r.conclusion)) { chip = "cancelled"; color = Ui.DIM; }
        else { chip = "failed"; color = Ui.RED; }
        top.addView(ui.chip(chip, color));
        box.addView(top);

        String when = r.started == null ? "" : ago(r.started);
        String line;
        String dl = downloading.get(r.id);
        if (dl != null) line = dl;
        else if (!done) line = (r.step.isEmpty() ? "Starting" : r.step) + " · " + minutes(r.started, Instant.now()) + " so far";
        else line = "Started " + when + (r.updated != null && r.started != null ? " · took " + minutes(r.started, r.updated) : "");
        box.addView(ui.note(line));
        if (!done || dl != null) {
            ProgressBar pb = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
            pb.setIndeterminate(true);
            pb.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(Ui.ACCENT));
            box.addView(pb);
        }
        List<Button> bs = new ArrayList<>();
        if (!done) bs.add(ui.button("Cancel", 2, v -> confirm("Cancel this video?", () -> act(() -> gh().cancel(r.id), "Cancelled."))));
        if (done && "success".equals(r.conclusion)) {
            if (have) bs.add(ui.button("Open", 1, v -> openVideo(library.load(new java.io.File(new java.io.File(getFilesDir(), "videos"), String.valueOf(r.id))))));
            else if (dl == null) bs.add(ui.button("Download", 1, v -> download(r.id, true)));
        }
        if (done && "failure".equals(r.conclusion)) bs.add(ui.button("Why?", 0, v -> why(r.id)));
        bs.add(ui.button("On GitHub", 0, v -> openUrl(gh().runUrl(r.id))));
        box.addView(ui.buttons(bs.toArray(new Button[0])));
        View line2 = new View(this);
        line2.setBackgroundColor(Ui.LINE);
        LinearLayout wrap = ui.column();
        wrap.addView(box);
        wrap.addView(line2, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1));
        return wrap;
    }

    static String minutes(Instant a, Instant b) {
        if (a == null || b == null) return "";
        long s = Math.max(0, Duration.between(a, b).getSeconds());
        return s < 60 ? s + " s" : (s / 60) + " min " + (s % 60) + " s";
    }

    static String ago(Instant t) {
        long s = Math.max(0, Duration.between(t, Instant.now()).getSeconds());
        if (s < 90) return "just now";
        if (s < 3600) return (s / 60) + " min ago";
        if (s < 86400 * 2) return (s / 3600) + " h ago";
        return (s / 86400) + " days ago";
    }

    interface Job { void run() throws Exception; }

    void act(Job job, String done) {
        io.execute(() -> {
            try { job.run(); main.post(() -> { toast(done); refreshRuns(); }); }
            catch (Exception e) { main.post(() -> alert("That didn't work", e.getMessage())); }
        });
    }

    void download(long runId, boolean open) {
        downloading.put(runId, "Downloading…");
        failedDownload.remove(runId);
        refreshRunsSoon();
        io.execute(() -> {
            try {
                GitHub gh = gh();
                JSONObject art = gh.artifact(runId);
                if (art == null) throw new java.io.IOException("This run has no video to download.");
                if (art.optBoolean("expired")) throw new java.io.IOException("This video has expired on GitHub (they keep it 14 days).");
                long size = art.optLong("size_in_bytes");
                Library.Video v;
                try (java.io.InputStream in = gh.openRedirected(art.getString("archive_download_url"), (doneB, total) -> {
                    long t = total > 0 ? total : size;
                    String s = t > 0 ? "Downloading… " + (doneB * 100 / t) + "%" : "Downloading… " + (doneB / 1048576) + " MB";
                    main.post(() -> downloading.put(runId, s));
                })) {
                    v = library.unpack(runId, in);
                }
                main.post(() -> {
                    downloading.remove(runId);
                    toast("Downloaded: " + v.title);
                    if (open || tab == 0) refreshRuns();
                    if (open) openVideo(v);
                });
            } catch (Exception e) {
                main.post(() -> {
                    downloading.remove(runId);
                    failedDownload.add(runId);
                    alert("Couldn't download the video", e.getMessage());
                    refreshRuns();
                });
            }
        });
    }

    void refreshRunsSoon() { main.removeCallbacks(poll); main.postDelayed(poll, 300); }

    void why(long runId) {
        toast("Reading the log…");
        io.execute(() -> {
            try { String w = gh().failure(runId); main.post(() -> alert("Why it failed", w)); }
            catch (Exception e) { main.post(() -> alert("Couldn't read the log", e.getMessage())); }
        });
    }

    // ---- Review ----

    View videosScreen() {
        ScrollView[] sv = new ScrollView[1];
        LinearLayout col = page(sv);
        List<Library.Video> vids = library.list();
        LinearLayout card = ui.card(col, "Review & Approval");
        card.addView(ui.note("Every video waits here for your review. Posting unlocks only after you approve it."));
        if (vids.isEmpty()) {
            card.addView(ui.note("Nothing to review yet. Make a video, or download one from the Make tab."));
        }
        for (Library.Video v : vids) {
            LinearLayout r = ui.row();
            r.setPadding(0, ui.dp(8), 0, ui.dp(8));
            r.setGravity(Gravity.TOP);
            ImageView img = new ImageView(this);
            img.setScaleType(ImageView.ScaleType.CENTER_CROP);
            img.setBackground(ui.round(0xFF000000, 8, 0));
            img.setClipToOutline(true);
            r.addView(img, new LinearLayout.LayoutParams(ui.dp(72), ui.dp(128)));
            loadThumb(img, v.thumbnail(), 6);
            LinearLayout info = ui.column();
            info.setPadding(ui.dp(12), 0, 0, 0);
            TextView t = ui.text(v.title, 16, Ui.TEXT);
            t.setTypeface(Typeface.DEFAULT_BOLD);
            info.addView(t);
            TextView st = ui.chip("approved".equals(v.review) ? "Approved" : "rejected".equals(v.review) ? "Rejected" : "Awaiting review",
                "approved".equals(v.review) ? Ui.GREEN : "rejected".equals(v.review) ? Ui.RED : Ui.ACCENT);
            LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            sp.topMargin = ui.dp(4);
            info.addView(st, sp);
            info.addView(ui.note(String.format(java.util.Locale.US, "%.0f s · %s%s", v.duration, ago(Instant.ofEpochMilli(v.made)), v.savedUri != null ? " · saved" : "")));
            TextView d = ui.note(v.description);
            d.setMaxLines(3);
            d.setEllipsize(android.text.TextUtils.TruncateAt.END);
            info.addView(d);
            r.addView(info, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            r.setOnClickListener(x -> openVideo(v));
            card.addView(r);
        }
        return sv[0];
    }

    void loadThumb(ImageView img, java.io.File f, int sample) {
        io.execute(() -> {
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inSampleSize = sample;
            Bitmap b = BitmapFactory.decodeFile(f.getAbsolutePath(), o);
            if (b != null) main.post(() -> img.setImageBitmap(b));
        });
    }

    void openVideo(Library.Video v) {
        if (v == null) { toast("That video isn't on this phone."); return; }
        main.removeCallbacks(poll);
        closePlayerQuietly();
        player = new Player(this, v);
        content.removeAllViews();
        content.addView(player.view());
    }

    void closePlayerQuietly() { if (player != null) { player.release(); player = null; } }

    void closePlayer() {
        boolean fromVideos = tab == 1;
        closePlayerQuietly();
        show(fromVideos ? 1 : 0);
        if (!fromVideos) refreshRuns();
    }

    // ---- Settings ----

    View settingsScreen() {
        ScrollView[] sv = new ScrollView[1];
        LinearLayout col = page(sv);
        LinearLayout card = ui.card(col, "GitHub");
        card.addView(ui.text("Videos are made by the \"Andromeda Shorts: make a video\" workflow in your repository. The app needs a GitHub token that may run it.", 14, Ui.TEXT));
        card.addView(ui.label("Token"));
        EditText token = ui.field("github_pat_…", false, true);
        token.setText(token());
        card.addView(token);
        card.addView(ui.label("Repository"));
        EditText repo = ui.field(DEFAULT_REPO, false, false);
        repo.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        repo.setText(prefs.getString("repo", DEFAULT_REPO));
        card.addView(repo);
        card.addView(ui.label("Branch"));
        EditText ref = ui.field("main", false, false);
        ref.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        ref.setText(prefs.getString("ref", "main"));
        card.addView(ref);
        TextView result = ui.note("");
        Button save = ui.button("Save and test", 1, null);
        save.setOnClickListener(v -> {
            prefs.edit().putString("token", token.getText().toString().trim())
                .putString("repo", repo.getText().toString().trim().isEmpty() ? DEFAULT_REPO : repo.getText().toString().trim().replaceFirst("^https?://github.com/", "").replaceAll("/+$", ""))
                .putString("ref", ref.getText().toString().trim().isEmpty() ? "main" : ref.getText().toString().trim()).apply();
            result.setTextColor(Ui.DIM);
            result.setText("Testing…");
            io.execute(() -> {
                try { String name = gh().check(); main.post(() -> { result.setTextColor(Ui.GREEN); result.setText("Connected to " + name + ". You can make videos now."); }); }
                catch (Exception e) { main.post(() -> { result.setTextColor(Ui.RED); result.setText(e.getMessage()); }); }
            });
        });
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sp.topMargin = ui.dp(14);
        card.addView(save, sp);
        card.addView(result);

        LinearLayout how = ui.card(col, "Getting a token");
        how.addView(ui.text("1. Tap \"Make a token\" and sign in to GitHub.\n2. Name it \"Andromeda Shorts\" and pick an expiry.\n3. Repository access: Only select repositories → AndromedaServices.\n4. Permissions → Repository: Actions: Read and write. Contents: Read-only.\n5. Generate, copy it, paste it above, and Save.", 14, Ui.TEXT));
        how.addView(ui.buttons(ui.button("Make a token", 0, v -> openUrl("https://github.com/settings/personal-access-tokens/new"))));

        LinearLayout key = ui.card(col, "Writing new topics");
        key.addView(ui.text("Claude writes the script for a new topic. Add your Anthropic API key to the repository once, as a secret named ANTHROPIC_API_KEY. The ready-made scripts work without it.", 14, Ui.TEXT));
        key.addView(ui.buttons(
            ui.button("Add the secret", 0, v -> openUrl("https://github.com/" + prefs.getString("repo", DEFAULT_REPO) + "/settings/secrets/actions/new")),
            ui.button("Get an API key", 0, v -> openUrl("https://console.anthropic.com/settings/keys"))));

        LinearLayout about = ui.card(col, "About");
        String version = "";
        try { version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception ignored) { }
        about.addView(ui.note("Andromeda Shorts " + version + ". Videos you download are kept in the app until you delete them; \"Save to phone\" puts a copy in your gallery (Movies/Andromeda Shorts)."));
        return sv[0];
    }

    // ---- helpers ----

    void openUrl(String url) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); }
        catch (Exception e) { toast("No browser to open " + url); }
    }

    void alert(String title, String msg) {
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert).setTitle(title).setMessage(msg).setPositiveButton("OK", null).show();
    }

    /** Asks for a short text (a reason); calls back only with a non-empty answer. */
    void ask(String title, String hint, java.util.function.Consumer<String> answer) {
        EditText e = ui.field(hint, true, false);
        FrameLayout box = new FrameLayout(this);
        box.setPadding(ui.dp(20), ui.dp(8), ui.dp(20), 0);
        box.addView(e);
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert).setTitle(title).setView(box)
            .setPositiveButton("OK", (d, w) -> {
                String t = e.getText().toString().trim();
                if (t.isEmpty()) toast("Write a reason");
                else answer.accept(t);
            }).setNegativeButton("Cancel", null).show();
    }

    void confirm(String msg, Runnable yes) {
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert).setMessage(msg)
            .setPositiveButton("Yes", (d, w) -> yes.run()).setNegativeButton("No", null).show();
    }
}

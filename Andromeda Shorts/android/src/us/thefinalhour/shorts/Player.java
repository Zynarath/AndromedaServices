package us.thefinalhour.shorts;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.net.Uri;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.VideoView;

/** One video: plays it, and saves, copies or posts it. */
final class Player {
    static final String[] TIKTOK = {"com.zhiliaoapp.musically", "com.ss.android.ugc.trill"};
    static final String YOUTUBE = "com.google.android.youtube";

    final MainActivity a;
    final Ui ui;
    final Library.Video v;
    VideoView video;
    ImageView playIcon;

    Player(MainActivity a, Library.Video v) { this.a = a; this.ui = a.ui; this.v = v; }

    View view() {
        ScrollView sv = new ScrollView(a);
        LinearLayout col = ui.column();
        int p = ui.dp(14);
        col.setPadding(p, p, p, p);
        sv.addView(col);

        TextView back = ui.text("‹  Back", 16, Ui.ACCENT);
        back.setPadding(0, 0, 0, ui.dp(10));
        back.setOnClickListener(x -> a.onBackPressed());
        col.addView(back);

        // the video, 9:16, as big as fits with room for the buttons below
        DisplayMetrics dm = a.getResources().getDisplayMetrics();
        int maxW = dm.widthPixels - 2 * p;
        int h = Math.min(Math.round(dm.heightPixels * 0.62f), Math.round(maxW * 16f / 9f));
        int w = Math.round(h * 9f / 16f);
        FrameLayout frame = new FrameLayout(a);
        frame.setBackground(ui.round(0xFF000000, 14, 0));
        frame.setClipToOutline(true);
        video = new VideoView(a);
        frame.addView(video, new FrameLayout.LayoutParams(w, h, Gravity.CENTER));
        playIcon = new ImageView(a);
        playIcon.setImageResource(android.R.drawable.ic_media_play);
        playIcon.setScaleType(ImageView.ScaleType.FIT_CENTER);
        playIcon.setVisibility(View.GONE);
        frame.addView(playIcon, new FrameLayout.LayoutParams(ui.dp(72), ui.dp(72), Gravity.CENTER));
        LinearLayout.LayoutParams fp = new LinearLayout.LayoutParams(w, h);
        fp.gravity = Gravity.CENTER_HORIZONTAL;
        col.addView(frame, fp);
        video.setVideoURI(Uri.fromFile(v.video()));
        video.setOnPreparedListener(mp -> { mp.setLooping(true); video.start(); });
        frame.setOnClickListener(x -> toggle());
        video.setOnTouchListener((x, e) -> { if (e.getAction() == android.view.MotionEvent.ACTION_UP) toggle(); return true; });

        TextView title = ui.text(v.title, 19, Ui.TEXT);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setPadding(0, ui.dp(14), 0, ui.dp(4));
        col.addView(title);
        col.addView(ui.note(String.format(java.util.Locale.US, "%.1f seconds · 1080×1920", v.duration)));

        // posting
        LinearLayout post = ui.card(col, null);
        ((LinearLayout.LayoutParams) post.getLayoutParams()).topMargin = ui.dp(12);
        Button tiktok = ui.button("Post to TikTok", Ui.TIKTOK, x -> postTo(TIKTOK, "TikTok", v.caption()));
        Button youtube = ui.button("Post to YouTube", Ui.YOUTUBE, x -> postTo(new String[]{YOUTUBE}, "YouTube", v.title));
        post.addView(ui.buttons(tiktok, youtube));
        post.addView(ui.note("Opens the app with this video ready to post. The caption (or, for YouTube, the title) is copied first: paste it, then tap Post."));

        LinearLayout save = ui.card(col, null);
        Button saveBtn = ui.button(v.savedUri != null ? "Saved to phone ✓" : "Save to phone", 1, null);
        saveBtn.setOnClickListener(x -> {
            saveBtn.setEnabled(false);
            a.io.execute(() -> {
                try { a.library.saveToGallery(v); a.main.post(() -> { saveBtn.setText("Saved to phone ✓"); saveBtn.setEnabled(true); a.toast("Saved to your gallery: Movies/Andromeda Shorts"); }); }
                catch (Exception e) { a.main.post(() -> { saveBtn.setEnabled(true); a.alert("Couldn't save", e.getMessage()); }); }
            });
        });
        save.addView(ui.buttons(saveBtn, ui.button("Share…", 0, x -> share(null))));

        LinearLayout text = ui.card(col, "Title, description and tags");
        text.addView(field("Title", v.title));
        text.addView(field("Description", v.description));
        text.addView(field("Tags", v.tags));
        text.addView(ui.buttons(
            ui.button("Copy title", 0, x -> copy("Title", v.title)),
            ui.button("Copy description", 0, x -> copy("Description", v.description)),
            ui.button("Copy tags", 0, x -> copy("Tags", v.tags))));

        LinearLayout danger = ui.card(col, null);
        danger.addView(ui.wide(ui.button("Delete from the app", 2, x -> a.confirm("Delete this video from the app? A copy saved to your gallery stays.", () -> {
            a.library.delete(v);
            a.toast("Deleted.");
            a.onBackPressed();
        }))));
        return sv;
    }

    View field(String label, String value) {
        LinearLayout box = ui.column();
        box.addView(ui.label(label));
        TextView t = ui.text(value.isEmpty() ? "—" : value, 14, Ui.TEXT);
        t.setTextIsSelectable(true);
        box.addView(t);
        return box;
    }

    void toggle() {
        if (video.isPlaying()) { video.pause(); playIcon.setVisibility(View.VISIBLE); }
        else { video.start(); playIcon.setVisibility(View.GONE); }
    }

    void pause() { if (video != null && video.isPlaying()) { video.pause(); playIcon.setVisibility(View.VISIBLE); } }
    void release() { if (video != null) video.stopPlayback(); }

    void copy(String what, String text) {
        ClipboardManager cm = (ClipboardManager) a.getSystemService(Context.CLIPBOARD_SERVICE);
        cm.setPrimaryClip(ClipData.newPlainText(what, text));
        a.toast(what + " copied");
    }

    static boolean installed(Context c, String pkg) {
        try { c.getPackageManager().getPackageInfo(pkg, 0); return true; }
        catch (PackageManager.NameNotFoundException e) { return false; }
    }

    /** Saves to the gallery (sharing needs an address other apps can read), then opens the app. */
    void postTo(String[] packages, String name, String caption) {
        String pkg = null;
        for (String p : packages) if (installed(a, p)) { pkg = p; break; }
        if (pkg == null) {
            a.alert(name + " isn't installed", "Install " + name + ", or use Share… to send the video somewhere else.");
            return;
        }
        copy(name.equals("TikTok") ? "Caption" : "Title", caption);
        final String target = pkg;
        share(target);
    }

    void share(String pkg) {
        a.io.execute(() -> {
            try {
                Uri u = a.library.saveToGallery(v);
                a.main.post(() -> {
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType("video/mp4");
                    i.putExtra(Intent.EXTRA_STREAM, u);
                    i.putExtra(Intent.EXTRA_TEXT, pkg != null && pkg.equals(YOUTUBE) ? v.title : v.caption());
                    i.putExtra(Intent.EXTRA_TITLE, v.title);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    try {
                        if (pkg != null) { i.setPackage(pkg); a.startActivity(i); }
                        else a.startActivity(Intent.createChooser(i, "Share the video"));
                    } catch (Exception e) {
                        a.alert("Couldn't open it", e.getMessage());
                    }
                });
            } catch (Exception e) {
                a.main.post(() -> a.alert("Couldn't prepare the video", e.getMessage()));
            }
        });
    }
}

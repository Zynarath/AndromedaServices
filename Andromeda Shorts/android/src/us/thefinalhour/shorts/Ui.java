package us.thefinalhour.shorts;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The app's look, built in code: dark, with the yellow of the captions. */
final class Ui {
    static final int BG = 0xFF16181D, CARD = 0xFF20232B, LINE = 0xFF323743, FIELD = 0xFF13151A;
    static final int TEXT = 0xFFEEF0F4, DIM = 0xFF9AA1AE, ACCENT = 0xFFFFD23F, RED = 0xFFE0574F, GREEN = 0xFF8BE09D;
    static final int TIKTOK = 0xFFFE2C55, YOUTUBE = 0xFFFF3B30;

    final Context c;
    Ui(Context c) { this.c = c; }

    int dp(float v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, c.getResources().getDisplayMetrics())); }

    GradientDrawable round(int fill, int radiusDp, int stroke) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(dp(radiusDp));
        if (stroke != 0) g.setStroke(dp(1), stroke);
        return g;
    }

    LinearLayout column() {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.VERTICAL);
        return l;
    }

    LinearLayout row() {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.HORIZONTAL);
        l.setGravity(Gravity.CENTER_VERTICAL);
        return l;
    }

    /** A rounded card with a heading. */
    LinearLayout card(LinearLayout parent, String heading) {
        LinearLayout card = column();
        card.setBackground(round(CARD, 14, LINE));
        int p = dp(14);
        card.setPadding(p, p, p, p);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(14);
        parent.addView(card, lp);
        if (heading != null) {
            TextView h = text(heading, 17, TEXT);
            h.setTypeface(Typeface.DEFAULT_BOLD);
            h.setPadding(0, 0, 0, dp(8));
            card.addView(h);
        }
        return card;
    }

    TextView text(String s, float sp, int color) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setLineSpacing(0, 1.15f);
        return t;
    }

    TextView note(String s) {
        TextView t = text(s, 13, DIM);
        t.setPadding(0, dp(6), 0, 0);
        return t;
    }

    TextView label(String s) {
        TextView t = text(s, 13, DIM);
        t.setPadding(0, dp(10), 0, dp(4));
        return t;
    }

    EditText field(String hint, boolean multiline, boolean secret) {
        EditText e = new EditText(c);
        e.setHint(hint);
        e.setHintTextColor(0xFF6B7280);
        e.setTextColor(TEXT);
        e.setTextSize(16);
        e.setBackground(round(FIELD, 10, LINE));
        int p = dp(12);
        e.setPadding(p, p, p, p);
        if (secret) e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        else if (multiline) { e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES); e.setMinLines(2); e.setGravity(Gravity.TOP); }
        else e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        return e;
    }

    /** kind: 0 normal, 1 main (yellow), 2 danger, or a colour for a brand button. */
    Button button(String s, int kind, View.OnClickListener click) {
        Button b = new Button(c);
        b.setText(s);
        b.setAllCaps(false);
        b.setTextSize(15);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setStateListAnimator(null);
        int fill = kind == 1 ? ACCENT : kind == 2 ? Color.TRANSPARENT : kind == 0 ? 0xFF2D323D : kind;
        int textColor = kind == 1 ? 0xFF1B1B1B : kind == 2 ? RED : TEXT;
        b.setTextColor(textColor);
        GradientDrawable bg = round(fill, 10, kind == 2 ? 0xFF5A2D2B : 0);
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33FFFFFF), bg, null));
        b.setPadding(dp(14), dp(10), dp(14), dp(10));
        b.setMinHeight(dp(44));
        b.setMinimumHeight(dp(44));
        b.setOnClickListener(click);
        return b;
    }

    /** Lays buttons out in rows that wrap, two per row on a phone. */
    LinearLayout buttons(Button... bs) {
        LinearLayout box = column();
        LinearLayout r = null;
        for (int i = 0; i < bs.length; i++) {
            if (i % 2 == 0) {
                r = row();
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                lp.topMargin = dp(8);
                box.addView(r, lp);
            }
            LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
            if (i % 2 == 1) bp.leftMargin = dp(8);
            r.addView(bs[i], bp);
            if (i == bs.length - 1 && i % 2 == 0) {
                View filler = new View(c);
                LinearLayout.LayoutParams fp = new LinearLayout.LayoutParams(0, 1, 1);
                fp.leftMargin = dp(8);
                r.addView(filler, fp);
            }
        }
        return box;
    }

    Button wide(Button b) {
        b.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return b;
    }

    TextView chip(String s, int color) {
        TextView t = text(s, 12, color);
        t.setBackground(round((color & 0x00FFFFFF) | 0x26000000, 20, 0));
        t.setPadding(dp(8), dp(2), dp(8), dp(2));
        return t;
    }

    View gap(int dp) {
        View v = new View(c);
        v.setLayoutParams(new LinearLayout.LayoutParams(1, dp(dp)));
        return v;
    }
}

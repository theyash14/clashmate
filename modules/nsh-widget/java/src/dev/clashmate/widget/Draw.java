package dev.clashmate.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.SizeF;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Draws the widget for one moment. Its colours are resources, so the home screen itself changes them with light and dark.
 * It also draws over the last views when the layout is the same one, so each drawing has to set all that another one may have.
 */
final class Draw {
    /** The app's own links; `schemes` in nsh.json has the scheme. */
    private static final String TIMERS = "clashmate://timers";
    private static final String PASTE = "clashmate://paste/";
    /** From this width on, in dp, a line for the builders fits. Less only has a widget placed before 1.8.0. */
    private static final float WIDE = 250;
    /** The parts of the wide layout, in dp. */
    private static final float HEADER = 48;
    private static final float BOTTOM = 4;
    /** How wide "10:39:12" is for each dp of its size, with some room. */
    private static final float TIME = 4.4f;

    /** The views of the time, of which one shows; not every layout has the last. */
    private static final int[] TIMES = {R.id.countdown, R.id.time, R.id.ready, R.id.takes};

    private final Context ctx;
    private final Plan plan;
    private final long now;
    private final String token;
    private final float text;
    private final Map<String, Bitmap> art = new HashMap<>();

    Draw(Context ctx, Plan plan, long now, String token) {
        this.ctx = ctx;
        this.plan = plan;
        this.now = now;
        this.token = token;
        text = ctx.getResources().getConfiguration().fontScale;
    }

    /** For every size the home screen may show this widget in, as when the phone is turned. */
    RemoteViews all(Bundle options) {
        if (Build.VERSION.SDK_INT >= 31) {
            @SuppressWarnings("deprecation")
            List<SizeF> sizes = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (sizes != null && !sizes.isEmpty()) {
                Map<SizeF, RemoteViews> views = new HashMap<>();
                // Android takes at most 16.
                for (SizeF size : sizes.subList(0, Math.min(16, sizes.size()))) views.put(size, one(size.getWidth(), size.getHeight()));
                return new RemoteViews(views);
            }
        }
        int minWidth = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int maxWidth = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH);
        int minHeight = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT);
        int maxHeight = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        // Some home screens say no size; then it is the one it starts with.
        if (minWidth <= 0 || maxHeight <= 0) return one(320, 180);
        RemoteViews upright = one(minWidth, maxHeight);
        return maxWidth <= 0 || minHeight <= 0 ? upright : new RemoteViews(one(maxWidth, minHeight), upright);
    }

    private RemoteViews one(float width, float height) {
        if (plan == null) return empty(width, height);
        if (width < WIDE) return narrow(width);
        float room = height - HEADER - BOTTOM;
        // The picture or the text, whichever is higher; the list is one button, so together never less than a finger needs.
        float row = Math.max(37, 14 + 20 * text);
        if (room < Math.max(48, row)) return plan.timers.length == 0 ? builders(R.layout.widget_line, width) : line(width, height);
        RemoteViews views = builders(R.layout.widget_wide, width);
        views.removeAllViews(R.id.rows);
        views.setOnClickPendingIntent(R.id.rows, opens(TIMERS));
        // The rows no timer needs show what a free builder could start.
        int count = plan.timers.length + (plan.builderFree(now) ? plan.next.length : 0);
        if (count == 0) {
            RemoteViews none = new RemoteViews(ctx.getPackageName(), R.layout.widget_none);
            if (room < 60 * text) none.setViewVisibility(R.id.none_text, View.GONE);
            views.addView(R.id.rows, none);
            return views;
        }
        // Close together only when that shows more; few rows get at most about 60dp each, with what is left over below.
        int rows = Math.min((int) (room / row), Math.max(count, (int) Math.ceil(room / 62)));
        for (int i = 0; i < rows; i++) {
            RemoteViews line = new RemoteViews(ctx.getPackageName(), i < count ? R.layout.widget_row : R.layout.widget_space);
            if (i < count) {
                if (i < plan.timers.length) timer(line, plan.timers[i]);
                else upgrade(line, plan.next[i - plan.timers.length]);
                // At most a third of the row, so that the name has room.
                float size = Math.min(16 * text, (width - 36) / 3 / TIME);
                size(line, size);
                // Two of a kind differ in the end of their names, so the levels go before a name is cut.
                boolean timer = i < plan.timers.length;
                String title = timer ? plan.timers[i].title : plan.next[i - plan.timers.length].title;
                String levels = timer ? plan.timers[i].levels : plan.next[i - plan.timers.length].levels;
                boolean fits = wide(title, 14) + 8 + wide(levels, 12) <= width - 36 - 28 - 24 - size * TIME;
                line.setViewVisibility(R.id.levels, fits ? View.VISIBLE : View.GONE);
            }
            views.addView(R.id.rows, line);
        }
        return views;
    }

    /** One row high: what finishes next, over how many builders are free. */
    private RemoteViews line(float width, float height) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_one);
        views.setOnClickPendingIntent(R.id.paste, opens(PASTE + token));
        timer(views, plan.timers[0]);
        views.setTextViewText(R.id.detail, free());
        views.setOnClickPendingIntent(R.id.row, opens(TIMERS + "/" + plan.timers[0].id));
        if (height < 8 + 37 * text) views.setViewVisibility(R.id.detail, View.GONE);
        if (width < 300) views.setViewVisibility(R.id.art, View.GONE);
        // At most a third of what is beside the paste button, so that the name has room.
        size(views, Math.min(20 * text, (width - 48) / 3 / TIME));
        return views;
    }

    private RemoteViews empty(float width, float height) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_empty);
        boolean low = height < 60 + 60 * text;
        views.setViewVisibility(R.id.empty_text, low && height < 40 + 36 * text ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.empty_icon, low ? View.GONE : View.VISIBLE);
        views.setOnClickPendingIntent(android.R.id.background, opens(PASTE + token));
        return views;
    }

    /** How many builders are free, as the app's own line says it (BuilderStrip.tsx). */
    private String free() {
        int total = plan.builders;
        int busy = plan.busy(now);
        if (total == 0) return busy == 0 ? "No builders busy" : busy + (busy == 1 ? " builder" : " builders") + " busy";
        if (busy >= total) return "All " + total + " builders busy";
        return busy == 0 ? "All " + total + " builders free" : total - busy + " of " + total + " builders free";
    }

    /** The line of the builders, with a mark for each. */
    private RemoteViews builders(int layout, float width) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), layout);
        int total = plan.builders;
        int busy = plan.busy(now);
        views.setTextViewText(R.id.builders_title, free());
        boolean free = plan.builderFree(now);
        views.setImageViewResource(R.id.hammer, free ? R.drawable.widget_hammer_free : R.drawable.widget_hammer_busy);
        views.removeAllViews(R.id.marks);
        // Beside the icons and gaps, the title takes about 9dp for each letter of its size.
        if (width >= 125 + 125 * text + 20 * total) {
            for (int i = 0; i < total; i++) {
                views.addView(R.id.marks, new RemoteViews(ctx.getPackageName(), i < busy ? R.layout.widget_mark_busy : R.layout.widget_mark_free));
            }
        }
        views.setOnClickPendingIntent(R.id.builders, opens(TIMERS));
        views.setOnClickPendingIntent(R.id.paste, opens(PASTE + token));
        return views;
    }

    /** Narrower than it can be made since 1.8.0: only what finishes next. */
    private RemoteViews narrow(float width) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_tiny);
        views.setOnClickPendingIntent(R.id.paste, opens(PASTE + token));
        if (plan.timers.length == 0) {
            String none = ctx.getString(R.string.widget_none_title);
            views.setTextViewText(R.id.title, none);
            views.setContentDescription(R.id.row, none);
            views.setOnClickPendingIntent(R.id.row, opens(TIMERS));
            for (int id : TIMES) views.setViewVisibility(id, View.GONE);
            return views;
        }
        timer(views, plan.timers[0]);
        views.setOnClickPendingIntent(R.id.row, opens(TIMERS + "/" + plan.timers[0].id));
        // "10:39:12" has to fit beside the paste button, whatever the text size.
        size(views, Math.min(16 * text, (width - 71) / TIME));
        return views;
    }

    /** How wide a text of this size is, in dp. */
    private float wide(String of, float size) {
        Paint paint = new Paint();
        paint.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        paint.setTextSize(size * text);
        return paint.measureText(of);
    }

    /** The size of the time, in dp. */
    private static void size(RemoteViews views, float size) {
        for (int id : TIMES) views.setTextViewTextSize(id, TypedValue.COMPLEX_UNIT_DIP, size);
    }

    /** Fills the parts that every layout of a timer has; a layout without one of them ignores it. */
    private void timer(RemoteViews views, Plan.Timer timer) {
        long left = timer.endMs - now;
        what(views, timer.title, timer.levels, timer.art);
        boolean counts = left > 0 && left < Plan.DAY_MS;
        show(views, left <= 0 ? R.id.ready : counts ? R.id.countdown : R.id.time);
        if (counts) {
            views.setChronometerCountDown(R.id.countdown, true);
            views.setChronometer(R.id.countdown, SystemClock.elapsedRealtime() + left, null, true);
        } else if (left > 0) {
            views.setTextViewText(R.id.time, duration(left));
        }
        // The end, not what is left: a screen reader may read it long after this was drawn.
        views.setContentDescription(R.id.row, timer.title + timer.spokenLevels + (left <= 0 ? ", ready" : ", done " + end(timer.endMs)));
    }

    /** A row for an upgrade that could start, with how long it takes. */
    private void upgrade(RemoteViews views, Plan.Upgrade upgrade) {
        String takes = duration(upgrade.takesMs);
        what(views, upgrade.title, upgrade.levels, upgrade.art);
        show(views, R.id.takes);
        views.setTextViewText(R.id.takes, takes);
        views.setContentDescription(R.id.row, upgrade.title + upgrade.spokenLevels + ", takes " + takes);
    }

    private void what(RemoteViews views, String title, String levels, String path) {
        views.setTextViewText(R.id.title, title);
        views.setTextViewText(R.id.levels, levels);
        if (!art.containsKey(path)) art.put(path, Widget.art(ctx, path));
        Bitmap picture = art.get(path);
        views.setViewVisibility(R.id.art, View.VISIBLE);
        if (picture != null) views.setImageViewBitmap(R.id.art, picture);
        else views.setImageViewResource(R.id.art, R.drawable.widget_no_art);
    }

    private static void show(RemoteViews views, int time) {
        for (int id : TIMES) views.setViewVisibility(id, id == time ? View.VISIBLE : View.GONE);
    }

    /** "3d 4h", "5h 30m", "45m", as in the app (data.ts). */
    private static String duration(long ms) {
        long minutes = Plan.wholeMinutes(ms) / 60_000;
        long hours = minutes / 60;
        if (hours >= 24) return hours % 24 == 0 ? hours / 24 + "d" : hours / 24 + "d " + hours % 24 + "h";
        if (hours == 0) return minutes + "m";
        return minutes % 60 == 0 ? hours + "h" : hours + "h " + minutes % 60 + "m";
    }

    /** "23:40" today, "Sat 06:10" on a day close to it, else "28 Dec"; the app's own form, whatever the phone's. */
    private String end(long ms) {
        ZonedDateTime at = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault());
        long days = at.toLocalDate().toEpochDay() - LocalDate.now().toEpochDay();
        String form = days == 0 ? "HH:mm" : Math.abs(days) < 7 ? "EEE HH:mm" : "d MMM";
        return DateTimeFormatter.ofPattern(form, Locale.ENGLISH).format(at);
    }

    /** Opens the app with one of its own links. The component stays, so that no other app can get it. */
    private PendingIntent opens(String link) {
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (launch == null) return null;
        launch.setAction(Intent.ACTION_VIEW).setData(Uri.parse(link));
        return PendingIntent.getActivity(ctx, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}

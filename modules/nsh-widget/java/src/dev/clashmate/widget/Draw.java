package dev.clashmate.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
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
    /** From this width on, in dp, a line for the builders fits. */
    private static final float WIDE = 250;
    /** The parts of the wide layout, in dp. */
    private static final float HEADER = 52;
    private static final float BOTTOM = 8;
    /** How wide "10:39:12" is for each dp of its size, with some room. */
    private static final float TIME = 4.4f;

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
        if (width < WIDE) return narrow(width, height);
        float room = height - HEADER - BOTTOM;
        // A row's picture or its two lines, whichever is higher, and never less than what a finger needs.
        float row = Math.max(50, 14 + 35 * text);
        if (room < row) return plan.timers.length == 0 ? builders(R.layout.widget_line, width) : line(width, height);
        RemoteViews views = builders(R.layout.widget_wide, width);
        views.removeAllViews(R.id.rows);
        if (plan.timers.length == 0) {
            RemoteViews none = new RemoteViews(ctx.getPackageName(), R.layout.widget_none);
            if (room < 60 * text) none.setViewVisibility(R.id.none_text, View.GONE);
            none.setOnClickPendingIntent(R.id.none, opens(TIMERS));
            views.addView(R.id.rows, none);
            return views;
        }
        // The next one beside its picture, its time as large as fits. Where that is hardly larger, it is a row like the others.
        float lines = 27 + 35 * text;
        float widest = (width - 36 - 108) / TIME;
        float size = Math.min(Math.min(36 * text, widest), (room - lines) / 1.2f);
        float next = 1.2f * size + lines;
        boolean large = size >= Math.min(20 * text, widest);
        // It has the height of two rows, so a row is at least half as high as it.
        float least = large ? Math.max(row, next / 2) : row;
        int taken = large ? 2 : 0;
        int fit = Math.max(0, (int) (room / least) - taken);
        // Close together only when that shows more timers; otherwise a little higher, with what is left over below.
        int roomy = Math.max(0, (int) (room / (least + 9)) - taken);
        int from = large ? 1 : 0;
        if (large) {
            RemoteViews first = new RemoteViews(ctx.getPackageName(), R.layout.widget_next);
            timer(first, plan.timers[0], joined(plan.timers[0].levels, day(plan.timers[0].endMs)));
            size(first, size);
            views.addView(R.id.rows, first);
        }
        int rows = Math.min(fit, Math.max(plan.timers.length - from, roomy));
        for (int i = from; i < from + rows; i++) {
            if (i < plan.timers.length) {
                RemoteViews line = new RemoteViews(ctx.getPackageName(), R.layout.widget_row);
                timer(line, plan.timers[i], plan.timers[i].levels);
                line.setTextViewText(R.id.end, day(plan.timers[i].endMs));
                views.addView(R.id.rows, line);
            } else {
                views.addView(R.id.rows, new RemoteViews(ctx.getPackageName(), R.layout.widget_space));
            }
        }
        return views;
    }

    /** One row high: what finishes next, over how many builders are free. */
    private RemoteViews line(float width, float height) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_one);
        views.setOnClickPendingIntent(R.id.paste, opens(PASTE + token));
        timer(views, plan.timers[0], free());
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
        boolean free = total == 0 ? busy == 0 : busy < total;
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

    /** Two cells wide: only what finishes next. */
    private RemoteViews narrow(float width, float height) {
        boolean tiny = height < 100 + 60 * text;
        RemoteViews views = new RemoteViews(ctx.getPackageName(), tiny ? R.layout.widget_tiny : R.layout.widget_small);
        views.setOnClickPendingIntent(R.id.paste, opens(PASTE + token));
        if (plan.timers.length == 0) {
            String none = ctx.getString(R.string.widget_none_title);
            views.setTextViewText(R.id.title, none);
            views.setContentDescription(R.id.row, none);
            views.setOnClickPendingIntent(R.id.row, opens(TIMERS));
            for (int id : new int[] {R.id.countdown, R.id.time, R.id.ready}) views.setViewVisibility(id, View.GONE);
            if (!tiny) {
                // Its place stays empty, so that the title is not beside the paste button.
                views.setViewVisibility(R.id.art, View.INVISIBLE);
                for (int id : new int[] {R.id.detail, R.id.bar, R.id.bar_ready}) views.setViewVisibility(id, View.GONE);
            }
            return views;
        }
        Plan.Timer timer = plan.timers[0];
        timer(views, timer, joined(timer.levels, end(timer.endMs)));
        // "10:39:12" has to fit beside the edges, whatever the text size; in the tiny one beside the paste button too.
        size(views, tiny ? Math.min(16 * text, (width - 71) / TIME) : Math.min(30 * text, (width - 36) / TIME));
        return views;
    }

    private static String joined(String levels, String end) {
        return levels.isEmpty() ? end : levels + " · " + end;
    }

    /** The size of the time, in dp. */
    private static void size(RemoteViews views, float size) {
        for (int id : new int[] {R.id.countdown, R.id.time, R.id.ready}) views.setTextViewTextSize(id, TypedValue.COMPLEX_UNIT_DIP, size);
    }

    /** Fills the parts that every layout of a timer has; a layout without one of them ignores it. */
    private void timer(RemoteViews views, Plan.Timer timer, String detail) {
        long left = timer.endMs - now;
        views.setTextViewText(R.id.title, timer.title);
        views.setTextViewText(R.id.detail, detail);
        views.setViewVisibility(R.id.detail, detail.isEmpty() ? View.GONE : View.VISIBLE);
        if (!art.containsKey(timer.art)) art.put(timer.art, Widget.art(ctx, timer.art));
        Bitmap picture = art.get(timer.art);
        views.setViewVisibility(R.id.art, View.VISIBLE);
        if (picture != null) views.setImageViewBitmap(R.id.art, picture);
        else views.setImageViewResource(R.id.art, R.drawable.widget_no_art);
        boolean counts = left > 0 && left < Plan.DAY_MS;
        views.setViewVisibility(R.id.ready, left <= 0 ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.countdown, counts ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.time, left >= Plan.DAY_MS ? View.VISIBLE : View.GONE);
        if (counts) {
            views.setChronometerCountDown(R.id.countdown, true);
            views.setChronometer(R.id.countdown, SystemClock.elapsedRealtime() + left, null, true);
        } else if (left > 0) {
            views.setTextViewText(R.id.time, days(left));
        }
        boolean bar = left > 0 && timer.totalMs > 0;
        views.setViewVisibility(R.id.bar, bar ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.bar_ready, left <= 0 ? View.VISIBLE : View.GONE);
        if (bar) views.setProgressBar(R.id.bar, 10000, (int) (10000 * Math.max(0, Math.min(1, 1 - (double) left / timer.totalMs))), false);
        // The end, not what is left: a screen reader may read it long after this was drawn.
        views.setContentDescription(R.id.row, timer.title + timer.spokenLevels + (left <= 0 ? ", ready" : ", done " + end(timer.endMs)));
        views.setOnClickPendingIntent(R.id.row, opens(TIMERS + "/" + timer.id));
    }

    /** "3d 4h", as in the app. */
    private static String days(long ms) {
        long hours = Plan.wholeMinutes(ms) / Plan.HOUR_MS;
        return hours % 24 == 0 ? hours / 24 + "d" : hours / 24 + "d " + hours % 24 + "h";
    }

    /** "23:40" today, "Sat 06:10" on a day close to it, else "28 Dec"; the app's own form, whatever the phone's. */
    private String end(long ms) {
        ZonedDateTime at = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault());
        long days = at.toLocalDate().toEpochDay() - LocalDate.now().toEpochDay();
        String form = days == 0 ? "HH:mm" : Math.abs(days) < 7 ? "EEE HH:mm" : "d MMM";
        return DateTimeFormatter.ofPattern(form, Locale.ENGLISH).format(at);
    }

    /** The same, with "Today" where there is room for it. */
    private String day(long ms) {
        String end = end(ms);
        return end.length() == 5 ? "Today " + end : end;
    }

    /** Opens the app with one of its own links. The component stays, so that no other app can get it. */
    private PendingIntent opens(String link) {
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (launch == null) return null;
        launch.setAction(Intent.ACTION_VIEW).setData(Uri.parse(link));
        return PendingIntent.getActivity(ctx, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}

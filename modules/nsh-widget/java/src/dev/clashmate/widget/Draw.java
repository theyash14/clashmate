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
        // A row's picture or its two lines with the bar, whichever is higher, and never less than what a finger needs.
        float row = Math.max(48, 14 + 35 * text);
        int fit = (int) ((height - HEADER - BOTTOM) / row);
        if (fit < 1) return builders(R.layout.widget_line, width);
        RemoteViews views = builders(R.layout.widget_wide, width);
        views.removeAllViews(R.id.rows);
        if (plan.timers.length == 0) {
            RemoteViews none = new RemoteViews(ctx.getPackageName(), R.layout.widget_none);
            if (height - HEADER - BOTTOM < 60 * text) none.setViewVisibility(R.id.none_text, View.GONE);
            none.setOnClickPendingIntent(R.id.none, opens(TIMERS));
            views.addView(R.id.rows, none);
            return views;
        }
        // Close together only when that shows more timers; otherwise a little higher, with what is left over below.
        int roomy = (int) ((height - HEADER - BOTTOM) / (row + 9));
        int rows = Math.min(fit, Math.max(plan.timers.length, roomy));
        for (int i = 0; i < rows; i++) {
            if (i < plan.timers.length) {
                RemoteViews line = new RemoteViews(ctx.getPackageName(), R.layout.widget_row);
                timer(line, plan.timers[i], plan.timers[i].levels);
                views.addView(R.id.rows, line);
            } else {
                views.addView(R.id.rows, new RemoteViews(ctx.getPackageName(), R.layout.widget_space));
            }
        }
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
    private RemoteViews builders(int layout, float width) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), layout);
        int total = plan.builders;
        int busy = plan.busy(now);
        String title;
        if (total == 0) title = busy == 0 ? "No builders busy" : busy + (busy == 1 ? " builder" : " builders") + " busy";
        else if (busy >= total) title = "All " + total + " builders busy";
        else title = busy == 0 ? "All " + total + " builders free" : total - busy + " of " + total + " builders free";
        views.setTextViewText(R.id.builders_title, title);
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
            if (!tiny) for (int id : new int[] {R.id.art, R.id.detail, R.id.bar}) views.setViewVisibility(id, View.GONE);
            return views;
        }
        Plan.Timer timer = plan.timers[0];
        String end = end(timer.endMs);
        timer(views, timer, timer.levels.isEmpty() ? end : timer.levels + " · " + end);
        if (!tiny) {
            // "10:39:12" has to fit beside the edges, whatever the text size.
            float size = Math.min(26 * text, (width - 36) / 4.4f);
            for (int id : new int[] {R.id.countdown, R.id.time, R.id.ready}) views.setTextViewTextSize(id, TypedValue.COMPLEX_UNIT_DIP, size);
        }
        return views;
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

    /** Opens the app with one of its own links. The component stays, so that no other app can get it. */
    private PendingIntent opens(String link) {
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (launch == null) return null;
        launch.setAction(Intent.ACTION_VIEW).setData(Uri.parse(link));
        return PendingIntent.getActivity(ctx, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}

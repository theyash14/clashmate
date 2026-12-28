package dev.clashmate.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Set;

/** What the app calls over JNI, and what the widget keeps in the app's own storage. */
public final class Widget {
    private static final String TAG = "nsh-widget";
    private static final String PREFS = "nsh_widget";
    private static final String PLAN = "plan";
    private static final String EXACT = "exact";
    private static final String PASTE = "paste";
    /** The broadcast of the one alarm. */
    static final String REFRESH = "dev.clashmate.widget.REFRESH";
    /** The shortest window Android 12 and later grant without the exact alarm permission. */
    private static final long WINDOW_MS = 10 * 60 * 1000;
    /** How long the bars can stand still while someone may be looking. */
    private static final long BARS_MS = 30 * 60 * 1000;
    /** Several timers can each lose an hour within minutes: one redraw is enough for them. */
    private static final long APART_MS = 5 * 60 * 1000;
    /** The largest side of a kept picture: the 96dp of the next timer on a sharp screen. */
    private static final int ART_PX = 288;

    private Widget() {}

    /** Keeps what to show, "null" for nothing, and draws it; "" on success, else the error. */
    public static synchronized String update(Context ctx, String json, boolean exact) {
        try {
            Plan plan = Plan.parse(json);
            SharedPreferences.Editor edit = prefs(ctx).edit().putBoolean(EXACT, exact);
            if (plan == null) edit.remove(PLAN);
            else edit.putString(PLAN, json);
            edit.apply();
            forgetArt(ctx, plan);
            redraw(ctx);
            return "";
        } catch (Throwable t) {
            // Not its message, which can quote the plan.
            return t.getClass().getSimpleName();
        }
    }

    /** Draws every placed widget, and sets the alarm for when it has to change by itself. Without a widget there is none. */
    public static synchronized void redraw(Context ctx) {
        AppWidgetManager manager = AppWidgetManager.getInstance(ctx);
        int[] ids = manager == null ? new int[0] : manager.getAppWidgetIds(new ComponentName(ctx, WidgetProvider.class));
        if (ids.length == 0) {
            cancel(ctx);
            return;
        }
        long now = System.currentTimeMillis();
        Plan plan = plan(ctx);
        Draw draw = new Draw(ctx, plan, now, pasteToken(ctx));
        for (int id : ids) manager.updateAppWidget(id, draw.all(manager.getAppWidgetOptions(id)));
        arm(ctx, plan, now);
    }

    /** Whether {@code token} is the paste button's. It works once: the button gets another. */
    public static synchronized boolean takePaste(Context ctx, String token) {
        String own = prefs(ctx).getString(PASTE, null);
        if (own == null || !MessageDigest.isEqual(own.getBytes(StandardCharsets.UTF_8), token.getBytes(StandardCharsets.UTF_8))) return false;
        // Kept before anything else, so that this one cannot come again.
        prefs(ctx).edit().remove(PASTE).commit();
        redraw(ctx);
        return true;
    }

    private static String pasteToken(Context ctx) {
        String token = prefs(ctx).getString(PASTE, null);
        if (token != null) return token;
        byte[] random = new byte[16];
        new SecureRandom().nextBytes(random);
        token = hex(random);
        prefs(ctx).edit().putString(PASTE, token).apply();
        return token;
    }

    private static Plan plan(Context ctx) {
        try {
            return Plan.parse(prefs(ctx).getString(PLAN, "null"));
        } catch (Throwable t) {
            return null;
        }
    }

    /**
     * One alarm, for the next change: a timer's end, exact where the player wants and allows it, or what only has to be
     * right when someone looks: the hours of the long ones, the move to a countdown, the bars. It never wakes the phone, as
     * nobody sees the widget then; an alarm that is due comes as soon as the phone is awake.
     */
    private static void arm(Context ctx, Plan plan, long now) {
        long end = plan == null ? Long.MAX_VALUE : plan.nextEnd(now);
        if (end == Long.MAX_VALUE) {
            cancel(ctx);
            return;
        }
        long look = Math.max(now + APART_MS, Math.min(now + BARS_MS, plan.nextHour(now)));
        AlarmManager alarms = ctx.getSystemService(AlarmManager.class);
        PendingIntent refresh = refresh(ctx, PendingIntent.FLAG_UPDATE_CURRENT);
        // The other one may come at the end of its window; a timer that ends before that has to be on time.
        if (end <= look + WINDOW_MS && prefs(ctx).getBoolean(EXACT, false) && (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms())) {
            try {
                alarms.setExact(AlarmManager.RTC, end, refresh);
                return;
            } catch (SecurityException e) {
                // Taken back since the check.
            }
        }
        alarms.setWindow(AlarmManager.RTC, Math.min(end, look), WINDOW_MS, refresh);
    }

    static void cancel(Context ctx) {
        PendingIntent refresh = refresh(ctx, PendingIntent.FLAG_NO_CREATE);
        if (refresh == null) return;
        ctx.getSystemService(AlarmManager.class).cancel(refresh);
        refresh.cancel();
    }

    private static PendingIntent refresh(Context ctx, int flag) {
        Intent intent = new Intent(ctx, WidgetProvider.class).setAction(REFRESH);
        return PendingIntent.getBroadcast(ctx, 0, intent, flag | PendingIntent.FLAG_IMMUTABLE);
    }

    /** The paths of the plan's pictures that are not here yet, as a JSON array. */
    public static synchronized String missingArt(Context ctx) {
        Plan plan = plan(ctx);
        Set<String> missing = new LinkedHashSet<>();
        if (plan != null) {
            for (Plan.Timer timer : plan.timers) {
                if (timer.art != null && !artFile(ctx, timer.art).isFile()) missing.add(timer.art);
            }
        }
        return new JSONArray(missing).toString();
    }

    /** Keeps a picture, made small; false when it is none. */
    public static synchronized boolean saveArt(Context ctx, String path, byte[] picture) {
        File file = artFile(ctx, path);
        File part = new File(file.getPath() + ".part");
        try {
            BitmapFactory.Options size = new BitmapFactory.Options();
            size.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(picture, 0, picture.length, size);
            int side = Math.max(size.outWidth, size.outHeight);
            if (side <= 0) return false;
            BitmapFactory.Options rough = new BitmapFactory.Options();
            rough.inSampleSize = Math.max(1, Integer.highestOneBit(side / ART_PX));
            Bitmap bitmap = BitmapFactory.decodeByteArray(picture, 0, picture.length, rough);
            if (bitmap == null) return false;
            float scale = Math.min(1f, (float) ART_PX / Math.max(bitmap.getWidth(), bitmap.getHeight()));
            Bitmap small = Bitmap.createScaledBitmap(bitmap, Math.max(1, Math.round(bitmap.getWidth() * scale)),
                    Math.max(1, Math.round(bitmap.getHeight() * scale)), true);
            artDir(ctx).mkdirs();
            try (FileOutputStream out = new FileOutputStream(part)) {
                if (!small.compress(Bitmap.CompressFormat.PNG, 100, out)) return false;
            }
            return part.renameTo(file);
        } catch (Throwable t) {
            Log.w(TAG, "a picture was not kept: " + t.getClass().getSimpleName());
            return false;
        } finally {
            part.delete();
        }
    }

    static Bitmap art(Context ctx, String path) {
        return path == null ? null : BitmapFactory.decodeFile(artFile(ctx, path).getPath());
    }

    /** Deletes the pictures no timer has any more: which ones there are would say something about the player. */
    private static void forgetArt(Context ctx, Plan plan) {
        Set<String> keep = new HashSet<>();
        if (plan != null) for (Plan.Timer timer : plan.timers) if (timer.art != null) keep.add(artFile(ctx, timer.art).getName());
        File[] files = artDir(ctx).listFiles();
        if (files != null) for (File file : files) if (!keep.contains(file.getName())) file.delete();
    }

    private static File artDir(Context ctx) {
        return new File(ctx.getFilesDir(), "widget-art");
    }

    /** Named by a hash: the path comes from the game data and must not lead out of the folder. Another size is another file. */
    private static File artFile(Context ctx, String path) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest((ART_PX + path).getBytes(StandardCharsets.UTF_8));
            return new File(artDir(ctx), hex(hash) + ".png");
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String hex(byte[] bytes) {
        StringBuilder text = new StringBuilder();
        for (byte b : bytes) text.append(String.format("%02x", b));
        return text.toString();
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}

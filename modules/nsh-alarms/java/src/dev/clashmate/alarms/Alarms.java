package dev.clashmate.alarms;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobScheduler;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/** Static entry points called from Rust over JNI, and shared by the receivers. */
public final class Alarms {
    static final String PREFS = "nsh_alarms";
    static final String CHANNEL = "timers";
    private static final String CHANNEL_NAME = "Upgrade timers";
    /** The one group of all reminders: Android 16 groups loose ones itself, and then shows the second and later ones without a sound. */
    private static final String GROUP = "timers";
    /** The app's own link to its timers; `schemes` in nsh.json has its scheme. */
    private static final String TIMERS = "clashmate://timers";
    static final String EXTRA_ID = "dev.clashmate.alarms.ID";
    /** The shortest window Android 12 and later grant without the exact alarm permission. */
    private static final long WINDOW_MS = 10 * 60 * 1000;
    private static final String[] KINDS = {"window", "idle"};

    private Alarms() {}

    /** Schedules (or replaces) alarm {@code id}; "" on success, else the error. */
    static String schedule(Context ctx, int id, long atMillis, String title, String body, boolean exact) {
        try {
            if (atMillis <= System.currentTimeMillis()) return "deadline is in the past";
            JSONObject o = new JSONObject();
            o.put("at", atMillis);
            o.put("title", title);
            o.put("body", body);
            o.put("exact", exact);
            prefs(ctx).edit().putString(key(id), o.toString()).apply();
            arm(ctx, id, atMillis, exact);
            return "";
        } catch (Throwable t) {
            return t.toString();
        }
    }

    /**
     * Makes {@code json}, an array of {id, at, title, body}, the only alarms. A past one is never scheduled, but one that is stored and still on its
     * way stays. {@code exact} asks for the exact time, where the player allows it.
     * "" on success, else the error.
     */
    public static String sync(Context ctx, String json, boolean exact) {
        try {
            OldAlarms.opened(ctx);
            long now = System.currentTimeMillis();
            JSONArray wanted = new JSONArray(json);
            Set<String> keep = new HashSet<>();
            for (int i = 0; i < wanted.length(); i++) {
                JSONObject o = wanted.getJSONObject(i);
                int id = o.getInt("id");
                long at = o.getLong("at");
                String stored = prefs(ctx).getString(key(id), null);
                if (at <= now) {
                    if (stored != null && new JSONObject(stored).optLong("at") == at) keep.add(key(id));
                    continue;
                }
                keep.add(key(id));
                String error = schedule(ctx, id, at, o.getString("title"), o.getString("body"), exact);
                if (!error.isEmpty()) return error;
            }
            for (String key : new HashSet<>(prefs(ctx).getAll().keySet())) {
                if (keep.contains(key)) continue;
                prefs(ctx).edit().remove(key).apply();
                disarm(ctx, Integer.parseInt(key.substring(2)));
            }
            return "";
        } catch (Throwable t) {
            // Not its message, which can quote the names.
            return t.getClass().getSimpleName();
        }
    }

    /** Takes the notification of alarm {@code id} away, and the head of the group with the last one. */
    public static void dismiss(Context ctx, int id) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        nm.cancel(id);
        for (StatusBarNotification shown : nm.getActiveNotifications()) {
            // The head has a tag; the one just taken away can still be listed.
            if (shown.getTag() == null && shown.getId() != id) return;
        }
        nm.cancel(GROUP, 0);
    }

    public static boolean notificationsEnabled(Context ctx) {
        return ctx.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    /** Whether the player lets the app set exact alarms, which Android 12 and later ask for. */
    public static boolean canScheduleExact(Context ctx) {
        return Build.VERSION.SDK_INT < 31 || ctx.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    /** Opens the app's page of Android's "Alarms & reminders" settings; whether there is one. */
    public static boolean openExactSettings(Context ctx) {
        if (Build.VERSION.SDK_INT < 31) return false;
        try {
            ctx.startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                    Uri.fromParts("package", ctx.getPackageName(), null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }

    /**
     * Re-arms every stored alarm (after boot, update, a clock change or being allowed exact ones). One that came due
     * meanwhile, as when the phone was off, shows its notification now.
     */
    static void rearmAll(Context ctx) {
        long now = System.currentTimeMillis();
        for (Map.Entry<String, ?> entry : prefs(ctx).getAll().entrySet()) {
            try {
                int id = Integer.parseInt(entry.getKey().substring(2));
                JSONObject o = new JSONObject(String.valueOf(entry.getValue()));
                long at = o.getLong("at");
                if (at <= now) {
                    fire(ctx, id);
                } else {
                    arm(ctx, id, at, o.optBoolean("exact"));
                }
            } catch (Throwable t) {
                prefs(ctx).edit().remove(entry.getKey()).apply();
            }
        }
    }

    /** Shows alarm {@code id}'s notification and forgets the alarm, so that it shows once. */
    static void fire(Context ctx, int id) {
        String raw = prefs(ctx).getString(key(id), null);
        if (raw == null) return;
        prefs(ctx).edit().remove(key(id)).apply();
        disarm(ctx, id);
        try {
            JSONObject o = new JSONObject(raw);
            Log.i("nsh-alarms", "alarm " + id + ", " + (System.currentTimeMillis() - o.optLong("at")) / 1000 + " s late");
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (!nm.areNotificationsEnabled()) return;
            ensureChannel(ctx);
            Notification.Builder b = new Notification.Builder(ctx, CHANNEL)
                    .setSmallIcon(stopwatch(ctx))
                    .setContentTitle(o.optString("title"))
                    .setContentText(o.optString("body"))
                    .setWhen(o.optLong("at"))
                    .setShowWhen(true)
                    .setGroup(GROUP)
                    .setGroupAlertBehavior(Notification.GROUP_ALERT_CHILDREN)
                    .setAutoCancel(true)
                    .setContentIntent(opensApp(ctx, id));
            showSummary(ctx, nm);
            nm.notify(id, b.build());
        } catch (Throwable ignored) {
        }
    }

    /**
     * The silent head of the group, which Android needs to keep the reminders in it. It is seen only above two or more of them, and goes with the
     * last. Its tag keeps it apart from the reminders' own numbers.
     */
    private static void showSummary(Context ctx, NotificationManager nm) {
        nm.notify(GROUP, 0, new Notification.Builder(ctx, CHANNEL)
                .setSmallIcon(stopwatch(ctx))
                .setContentTitle(CHANNEL_NAME)
                .setGroup(GROUP)
                .setGroupSummary(true)
                .setGroupAlertBehavior(Notification.GROUP_ALERT_CHILDREN)
                .setAutoCancel(true)
                .setContentIntent(opensApp(ctx, 0))
                .build());
    }

    /** The stopwatch of the app's own screens (Lucide's timer), drawn here because the package has no drawables. Android uses only its shape. */
    private static Icon stopwatch(Context ctx) {
        int size = Math.round(24 * ctx.getResources().getDisplayMetrics().density);
        Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        canvas.scale(size / 24f, size / 24f);
        Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
        line.setColor(Color.WHITE);
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
        line.setStrokeWidth(2);
        canvas.drawLine(10, 2, 14, 2, line);
        canvas.drawLine(12, 14, 15, 11, line);
        canvas.drawCircle(12, 14, 8, line);
        return Icon.createWithBitmap(bitmap);
    }

    /**
     * What a press on a notification does: the app opens with a link to its timers, and to timer {@code id} unless that is 0. Null when Android
     * names no screen to open.
     */
    private static PendingIntent opensApp(Context ctx, int id) {
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (launch == null) return null;
        // Its component stays: no other app that takes the scheme can get the link.
        launch.setAction(Intent.ACTION_VIEW).setData(Uri.parse(id == 0 ? TIMERS : TIMERS + "/" + id));
        return PendingIntent.getActivity(ctx, id, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void ensureChannel(Context ctx) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_DEFAULT));
        }
    }

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String key(int id) {
        return "a." + id;
    }

    /**
     * Two alarms for one notification, whichever comes first; {@link #fire} forgets both. The
     * first has a short window but waits while the phone dozes, the second goes off then too but
     * can be up to an hour late, unless it is {@code exact}. Taking the access back deletes the
     * exact alarm without telling the app, and the first one is still there then.
     */
    private static void arm(Context ctx, int id, long at, boolean exact) {
        AlarmManager am = ctx.getSystemService(AlarmManager.class);
        am.setWindow(AlarmManager.RTC_WAKEUP, at, WINDOW_MS, pending(ctx, id, KINDS[0], PendingIntent.FLAG_UPDATE_CURRENT));
        PendingIntent idle = pending(ctx, id, KINDS[1], PendingIntent.FLAG_UPDATE_CURRENT);
        if (exact && canScheduleExact(ctx)) {
            try {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, idle);
                return;
            } catch (SecurityException e) {
                // Taken back since the check.
            }
        }
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, idle);
    }

    private static void disarm(Context ctx, int id) {
        for (String kind : KINDS) {
            PendingIntent pi = pending(ctx, id, kind, PendingIntent.FLAG_NO_CREATE);
            if (pi != null) {
                ctx.getSystemService(AlarmManager.class).cancel(pi);
                pi.cancel();
            }
        }
    }

    private static PendingIntent pending(Context ctx, int id, String kind, int flag) {
        Intent intent = new Intent(ctx, AlarmReceiver.class).setAction(kind).putExtra(EXTRA_ID, id);
        return PendingIntent.getBroadcast(ctx, id, intent, flag | PendingIntent.FLAG_IMMUTABLE);
    }

    /** The jobs of the app this one is an update of (WorkManager's): their code is gone, and nothing here has any. */
    static void cancelJobs(Context ctx) {
        JobScheduler jobs = ctx.getSystemService(JobScheduler.class);
        if (Build.VERSION.SDK_INT >= 34) {
            jobs.cancelInAllNamespaces();
        } else {
            jobs.cancelAll();
        }
    }
}

package dev.clashmate.alarms;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;

import java.io.File;
import java.nio.file.Files;

/**
 * The reminders the Kotlin app had set when this app was installed over it. Android keeps those
 * alarms, but they start a class that is gone. This app sets its own when it is opened, so without
 * this everything due before that would be lost. Then {@link Alarms#sync} replaces these.
 */
final class OldAlarms {
    private static final String DATABASE = "clashmate.db";
    private static final String STATE = "nsh_alarms_state";
    /** What is still ahead of what the Kotlin app had set. The Rust tests run it on every version of its database. */
    private static final String QUERY =
            "SELECT t.timerId, t.completionTimestampEpochMillis, t.notificationEnabled, "
            + "coalesce((SELECT c.name FROM catalog_items c WHERE c.dataId = t.dataId), t.label, 'Upgrade') "
            + "FROM timers t WHERE t.schedulingState = 'scheduled' AND t.completionTimestampEpochMillis > ? "
            + "AND t.timerId BETWEEN 1 AND 2147483647";

    private OldAlarms() {}

    /** From now on the app's own data says which reminders there are. */
    static void opened(Context ctx) {
        ctx.getSharedPreferences(STATE, Context.MODE_PRIVATE).edit().putBoolean("opened", true).apply();
    }

    /** Sets them again, unless this app was opened before. Never changes the old files. */
    static void take(Context ctx) {
        if (ctx.getSharedPreferences(STATE, Context.MODE_PRIVATE).getBoolean("opened", false)) return;
        File old = ctx.getDatabasePath(DATABASE);
        if (!old.isFile()) return;
        // A copy, with the log that can hold the newest rows: opening the file itself could change it.
        File dir = new File(ctx.getCacheDir(), "old-alarms");
        try {
            delete(dir);
            Files.createDirectories(dir.toPath());
            for (String suffix : new String[] {"", "-wal", "-journal"}) {
                File from = new File(old.getPath() + suffix);
                if (from.isFile()) Files.copy(from.toPath(), new File(dir, DATABASE + suffix).toPath());
            }
            String copy = new File(dir, DATABASE).getPath();
            int flags = SQLiteDatabase.OPEN_READWRITE | SQLiteDatabase.NO_LOCALIZED_COLLATORS;
            try (SQLiteDatabase db = SQLiteDatabase.openDatabase(copy, null, flags);
                    Cursor c = db.rawQuery(QUERY, new String[] {String.valueOf(System.currentTimeMillis())})) {
                while (c.moveToNext()) {
                    boolean own = c.getInt(2) != 0;
                    String name = c.getString(3);
                    Alarms.schedule(ctx, c.getInt(0), c.getLong(1), own ? "Upgrade complete" : "A builder is free",
                            own ? name + " is ready." : name + " is finished. Start the next upgrade.", false);
                }
            }
        } catch (Throwable ignored) {
            // They are set when the app is opened, as they are without this.
        } finally {
            delete(dir);
        }
    }

    private static void delete(File dir) {
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) f.delete();
        dir.delete();
    }
}

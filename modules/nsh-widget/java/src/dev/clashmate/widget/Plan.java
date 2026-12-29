package dev.clashmate.widget;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.LinkedHashSet;
import java.util.Set;

/** What Rust worked out ({@code WidgetPlan} in clashmate-core), so that nothing here knows the game's rules. */
final class Plan {
    static final long DAY_MS = 24 * 60 * 60 * 1000L;
    static final long HOUR_MS = 60 * 60 * 1000L;

    static final class Timer {
        final int id;
        final String title;
        /** "90 → 91", "" without levels. */
        final String levels;
        final String spokenLevels;
        final long endMs;
        final String art;

        Timer(JSONObject o) throws JSONException {
            id = o.getInt("id");
            title = o.getString("title");
            levels = levels(o);
            spokenLevels = spokenLevels(o);
            endMs = o.getLong("endsAt") * 1000;
            art = art(o);
        }

        boolean ready(long now) {
            return endMs <= now;
        }
    }

    /** An upgrade a builder could start. */
    static final class Upgrade {
        final String title;
        final String levels;
        final String spokenLevels;
        final long takesMs;
        final String art;

        Upgrade(JSONObject o) throws JSONException {
            title = o.getString("title");
            levels = levels(o);
            spokenLevels = spokenLevels(o);
            takesMs = o.isNull("seconds") ? 0 : o.getLong("seconds") * 1000;
            art = art(o);
        }
    }

    private static String levels(JSONObject o) throws JSONException {
        return o.isNull("from") || o.isNull("to") ? "" : o.getInt("from") + " → " + o.getInt("to");
    }

    private static String spokenLevels(JSONObject o) throws JSONException {
        return o.isNull("from") || o.isNull("to") ? "" : ", level " + o.getInt("from") + " to " + o.getInt("to");
    }

    private static String art(JSONObject o) throws JSONException {
        return o.isNull("art") ? null : o.getString("art");
    }

    /** In the order they end. */
    final Timer[] timers;
    /** The shortest first. */
    final Upgrade[] next;
    /** 0 when it is not known. */
    final int builders;
    private final long[] busyUntil;
    private final int[] busyCount;

    private Plan(JSONObject o) throws JSONException {
        JSONArray list = o.getJSONArray("timers");
        timers = new Timer[list.length()];
        for (int i = 0; i < timers.length; i++) timers[i] = new Timer(list.getJSONObject(i));
        // A plan kept by a version before 1.8.0 has none, until the app is opened.
        JSONArray upgrades = o.optJSONArray("next");
        next = new Upgrade[upgrades == null ? 0 : upgrades.length()];
        for (int i = 0; i < next.length; i++) next[i] = new Upgrade(upgrades.getJSONObject(i));
        JSONObject of = o.getJSONObject("builders");
        builders = of.isNull("total") ? 0 : of.getInt("total");
        JSONArray busy = of.getJSONArray("busy");
        busyUntil = new long[busy.length()];
        busyCount = new int[busy.length()];
        for (int i = 0; i < busyUntil.length; i++) {
            busyUntil[i] = busy.getJSONObject(i).getLong("until") * 1000;
            busyCount[i] = busy.getJSONObject(i).getInt("count");
        }
    }

    /** Null for "null". */
    static Plan parse(String json) throws JSONException {
        return "null".equals(json) ? null : new Plan(new JSONObject(json));
    }

    /** The paths of all pictures. */
    Set<String> art() {
        Set<String> paths = new LinkedHashSet<>();
        for (Timer timer : timers) if (timer.art != null) paths.add(timer.art);
        for (Upgrade upgrade : next) if (upgrade.art != null) paths.add(upgrade.art);
        return paths;
    }

    int busy(long now) {
        for (int i = 0; i < busyUntil.length; i++) if (now < busyUntil[i]) return busyCount[i];
        return 0;
    }

    boolean builderFree(long now) {
        return builders == 0 ? busy(now) == 0 : busy(now) < builders;
    }

    /** When the next timer ends; {@code Long.MAX_VALUE} without one. */
    long nextEnd(long now) {
        for (Timer timer : timers) if (!timer.ready(now)) return timer.endMs;
        return Long.MAX_VALUE;
    }

    /** When the text of a timer that has more than a day left changes next, or becomes a countdown. */
    long nextHour(long now) {
        long next = Long.MAX_VALUE;
        for (Timer timer : timers) {
            long left = timer.endMs - now;
            if (left >= DAY_MS) next = Math.min(next, now + (left + 59_999) % HOUR_MS + 1);
        }
        return next;
    }

    /** Rounded up to a minute, as the app does before it says "3d 4h". */
    static long wholeMinutes(long ms) {
        return (ms + 59_999) / 60_000 * 60_000;
    }
}

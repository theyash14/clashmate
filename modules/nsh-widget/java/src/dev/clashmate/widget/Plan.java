package dev.clashmate.widget;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** What Rust worked out ({@code WidgetPlan} in clashmate-nsh-native), so that nothing here knows the game's rules. */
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
        /** 0 when it is not known how long the whole upgrade takes. */
        final long totalMs;
        final String art;

        Timer(JSONObject o) throws JSONException {
            id = o.getInt("id");
            title = o.getString("title");
            boolean known = !o.isNull("from") && !o.isNull("to");
            levels = known ? o.getInt("from") + " → " + o.getInt("to") : "";
            spokenLevels = known ? ", level " + o.getInt("from") + " to " + o.getInt("to") : "";
            endMs = o.getLong("endsAt") * 1000;
            totalMs = o.isNull("seconds") ? 0 : o.getLong("seconds") * 1000;
            art = o.isNull("art") ? null : o.getString("art");
        }

        boolean ready(long now) {
            return endMs <= now;
        }
    }

    /** In the order they end. */
    final Timer[] timers;
    /** 0 when it is not known. */
    final int builders;
    private final long[] busyUntil;
    private final int[] busyCount;

    private Plan(JSONObject o) throws JSONException {
        JSONArray list = o.getJSONArray("timers");
        timers = new Timer[list.length()];
        for (int i = 0; i < timers.length; i++) timers[i] = new Timer(list.getJSONObject(i));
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

    int busy(long now) {
        for (int i = 0; i < busyUntil.length; i++) if (now < busyUntil[i]) return busyCount[i];
        return 0;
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

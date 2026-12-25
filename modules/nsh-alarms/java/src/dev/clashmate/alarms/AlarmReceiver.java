package dev.clashmate.alarms;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Fires when an alarm is due: posts its notification. Runs even if the app process was dead. */
public final class AlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        Alarms.fire(ctx, intent.getIntExtra(Alarms.EXTRA_ID, -1));
    }
}

package dev.clashmate.alarms;

import android.app.AlarmManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Re-arms stored alarms: Android forgets them on reboot, a clock change moves them, and exact ones may be allowed later. */
public final class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)
                || Intent.ACTION_TIME_CHANGED.equals(a) || Intent.ACTION_TIMEZONE_CHANGED.equals(a)
                || AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(a)) {
            if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) {
                Alarms.cancelJobs(ctx);
                OldAlarms.take(ctx);
            }
            Alarms.rearmAll(ctx);
        }
    }
}

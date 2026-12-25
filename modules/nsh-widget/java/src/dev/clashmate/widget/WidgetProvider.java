package dev.clashmate.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

/** What the system tells the widget. Whatever it is (a new widget or size, the alarm, a restart, an update, another time), all are drawn again. */
public final class WidgetProvider extends AppWidgetProvider {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String action = intent.getAction();
        if (action != null && action.startsWith("android.appwidget.")) super.onReceive(ctx, intent);
        else Widget.redraw(ctx);
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager manager, int[] ids) {
        Widget.redraw(ctx);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager manager, int id, Bundle options) {
        Widget.redraw(ctx);
    }

    @Override
    public void onDisabled(Context ctx) {
        Widget.cancel(ctx);
    }
}

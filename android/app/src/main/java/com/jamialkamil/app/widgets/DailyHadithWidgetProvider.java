package com.jamialkamil.app.widgets;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

public class DailyHadithWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        WidgetRenderer.updateDaily(context, manager, appWidgetIds);
        PendingResult result = goAsync();
        WidgetRenderer.refreshDaily(context, manager, appWidgetIds, result::finish);
    }
}

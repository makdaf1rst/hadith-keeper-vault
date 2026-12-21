package com.jamialkamil.app.widgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.widget.RemoteViews;

import com.jamialkamil.app.MainActivity;
import com.jamialkamil.app.R;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class WidgetRenderer {
    public static final String PREFERENCES = "jami_native";
    public static final String STATE_KEY = "widget_state";

    private static final String DAILY_CACHE_KEY = "daily_hadith_cache";
    private static final String DAILY_FETCH_DAY_KEY = "daily_hadith_fetch_day";
    private static final String DAILY_URL = "https://jami-al-kamil.com/content/daily-hadith.json";
    private static final ExecutorService NETWORK = Executors.newSingleThreadExecutor();

    private WidgetRenderer() {}

    public static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] daily = ids(manager, context, DailyHadithWidgetProvider.class);
        updateDaily(context, manager, daily);
        updateContinue(context, manager, ids(manager, context, ContinueReadingWidgetProvider.class));
        updateToday(context, manager, ids(manager, context, TodayReadingWidgetProvider.class));
        if (daily.length > 0) refreshDaily(context, manager, daily, () -> {});
    }

    private static int[] ids(
            AppWidgetManager manager,
            Context context,
            Class<? extends AppWidgetProvider> provider
    ) {
        return manager.getAppWidgetIds(new ComponentName(context, provider));
    }

    public static void updateDaily(Context context, AppWidgetManager manager, int[] widgetIds) {
        JSONObject state = state(context);
        boolean bn = "bn".equals(state.optString("language"));
        JSONObject hadith = dailyHadith(context);
        int number = hadith == null ? 0 : hadith.optInt("n");
        String body = hadith == null
                ? (bn ? "অনলাইনে একবার আল-জামি‘ আল-কামিল খুলুন।" : "Open Jāmiʿ al-Kāmil once while online.")
                : hadith.optString(bn ? "bn" : "en");
        String reference = number > 0
                ? (bn ? "হাদিস " + digits(number, true) : "Hadith " + number)
                : "Jāmiʿ al-Kāmil";
        String path = number > 0 ? "/hadith/" + number : "/";

        for (int id : widgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_daily_hadith);
            views.setTextViewText(R.id.widget_title, bn ? "দৈনিক হাদিস" : "DAILY HADITH");
            views.setTextViewText(R.id.widget_body, body);
            views.setTextViewText(R.id.widget_reference, reference);
            views.setOnClickPendingIntent(R.id.widget_root, open(context, path, 10_000 + id));
            manager.updateAppWidget(id, views);
        }
    }

    public static void refreshDaily(
            Context context,
            AppWidgetManager manager,
            int[] widgetIds,
            Runnable completion
    ) {
        SharedPreferences preferences = preferences(context);
        String today = dayKey(new Date());
        if (today.equals(preferences.getString(DAILY_FETCH_DAY_KEY, null))
                && dailyHadith(context) != null) {
            completion.run();
            return;
        }
        NETWORK.execute(() -> {
            try {
                HttpURLConnection connection = (HttpURLConnection) new URL(DAILY_URL).openConnection();
                connection.setConnectTimeout(10_000);
                connection.setReadTimeout(15_000);
                connection.setRequestProperty("Accept", "application/json");
                try {
                    if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) return;
                    StringBuilder json = new StringBuilder();
                    try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                            connection.getInputStream(),
                            StandardCharsets.UTF_8
                    ))) {
                        String line;
                        while ((line = reader.readLine()) != null) json.append(line);
                    }
                    JSONArray entries = new JSONArray(json.toString());
                    if (entries.length() != 366) return;
                    preferences.edit()
                            .putString(DAILY_CACHE_KEY, entries.toString())
                            .putString(DAILY_FETCH_DAY_KEY, today)
                            .apply();
                    updateDaily(context, manager, widgetIds);
                } finally {
                    connection.disconnect();
                }
            } catch (Exception ignored) {
                // The last successful response remains available offline.
            } finally {
                completion.run();
            }
        });
    }

    public static void updateContinue(Context context, AppWidgetManager manager, int[] widgetIds) {
        JSONObject state = state(context);
        boolean bn = "bn".equals(state.optString("language"));
        JSONObject history = state.optJSONObject("history");
        int number = history == null ? 0 : history.optInt("number");
        String title = bn ? "পড়া চালিয়ে যান" : "CONTINUE READING";
        String body;
        String reference;
        if (number > 0) {
            String book = history.optString("bookTitle", "").trim();
            body = book.isEmpty()
                    ? (bn ? "সর্বশেষ পড়া হাদিস" : "Your last-read hadith")
                    : book;
            reference = bn ? "হাদিস " + digits(number, true) : "Hadith " + number;
        } else {
            body = bn ? "একটি হাদিস খুলে পড়া শুরু করুন" : "Open a hadith to begin reading";
            reference = "Jāmiʿ al-Kāmil";
        }
        String path = number > 0 ? "/hadith/" + number : "/";

        for (int id : widgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_continue_reading);
            views.setTextViewText(R.id.widget_title, title);
            views.setTextViewText(R.id.widget_body, body);
            views.setTextViewText(R.id.widget_reference, reference);
            views.setOnClickPendingIntent(R.id.widget_root, open(context, path, 20_000 + id));
            manager.updateAppWidget(id, views);
        }
    }

    public static void updateToday(Context context, AppWidgetManager manager, int[] widgetIds) {
        JSONObject state = state(context);
        boolean bn = "bn".equals(state.optString("language"));
        JSONObject practice = state.optJSONObject("practice");
        boolean on = practice != null && practice.optBoolean("on", true);
        String body;
        String reference;
        String path;
        if (practice == null || !on) {
            body = bn ? "দৈনিক পাঠ বন্ধ" : "Daily reading is off";
            reference = bn ? "সেটিংসে একটি অংশ বেছে নিন" : "Choose a portion in Settings";
            path = "/settings";
        } else {
            JSONObject today = practice.optJSONObject("today");
            boolean currentDay = today != null && dayKey(new Date()).equals(today.optString("day"));
            String portion = practice.optString("portion", "1");
            int progress;
            int goal;
            boolean minutes = "10m".equals(portion);
            if (minutes) {
                progress = currentDay ? Math.max(0, today.optInt("seconds") / 60) : 0;
                goal = 10;
            } else {
                JSONArray read = currentDay ? today.optJSONArray("hadiths") : null;
                progress = read == null ? 0 : read.length();
                try {
                    goal = Integer.parseInt(portion);
                } catch (NumberFormatException exception) {
                    goal = 1;
                }
            }
            progress = Math.min(progress, goal);
            int monthDays = daysThisMonth(practice.optJSONArray("days"));
            body = digits(progress, bn) + " / " + digits(goal, bn) + (minutes ? (bn ? " মিনিট" : " min") : "");
            reference = bn
                    ? "এই মাসে " + digits(monthDays, true) + " দিন পড়া হয়েছে"
                    : monthDays + (monthDays == 1 ? " day" : " days") + " read this month";
            path = "/";
        }

        for (int id : widgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_today_reading);
            views.setTextViewText(R.id.widget_title, bn ? "আজকের পাঠ" : "TODAY’S READING");
            views.setTextViewText(R.id.widget_body, body);
            views.setTextViewText(R.id.widget_reference, reference);
            views.setOnClickPendingIntent(R.id.widget_root, open(context, path, 30_000 + id));
            manager.updateAppWidget(id, views);
        }
    }

    private static JSONObject dailyHadith(Context context) {
        try {
            JSONArray entries = new JSONArray(preferences(context).getString(DAILY_CACHE_KEY, "[]"));
            if (entries.length() == 0) return null;
            int day = Calendar.getInstance().get(Calendar.DAY_OF_YEAR);
            return entries.getJSONObject((day - 1) % entries.length());
        } catch (JSONException exception) {
            return null;
        }
    }

    private static int daysThisMonth(JSONArray days) {
        if (days == null) return 0;
        String month = new SimpleDateFormat("yyyy-MM-", Locale.US).format(new Date());
        int count = 0;
        for (int index = 0; index < days.length(); index++) {
            if (days.optString(index).startsWith(month)) count += 1;
        }
        return count;
    }

    private static String dayKey(Date date) {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(date);
    }

    private static String digits(int number, boolean bn) {
        String value = Integer.toString(number);
        if (!bn) return value;
        String latin = "0123456789";
        String bengali = "০১২৩৪৫৬৭৮৯";
        StringBuilder result = new StringBuilder();
        for (int index = 0; index < value.length(); index++) {
            result.append(bengali.charAt(latin.indexOf(value.charAt(index))));
        }
        return result.toString();
    }

    private static PendingIntent open(Context context, String path, int requestCode) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://jami-al-kamil.com" + path), context, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(
                context,
                requestCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }

    private static JSONObject state(Context context) {
        try {
            return new JSONObject(preferences(context).getString(STATE_KEY, "{}"));
        } catch (JSONException exception) {
            return new JSONObject();
        }
    }
}

package com.jamialkamil.app;

import android.content.Context;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.PluginMethod;
import com.jamialkamil.app.widgets.WidgetRenderer;

import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "JamiNative")
public class JamiNativePlugin extends Plugin {
    @PluginMethod
    public void updateWidgets(PluginCall call) {
        String json = call.getString("json");
        if (json == null) {
            call.reject("Widget data is required");
            return;
        }
        try {
            new JSONObject(json);
        } catch (JSONException exception) {
            call.reject("Widget data is invalid");
            return;
        }

        Context context = getContext().getApplicationContext();
        context.getSharedPreferences(WidgetRenderer.PREFERENCES, Context.MODE_PRIVATE)
                .edit()
                .putString(WidgetRenderer.STATE_KEY, json)
                .apply();
        WidgetRenderer.updateAll(context);
        call.resolve(new JSObject());
    }
}

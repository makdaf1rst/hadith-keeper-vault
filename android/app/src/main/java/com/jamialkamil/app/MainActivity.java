package com.jamialkamil.app;

import android.os.Bundle;

import androidx.core.content.ContextCompat;
import androidx.core.splashscreen.SplashScreen;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(JamiNativePlugin.class);
        super.onCreate(savedInstanceState);

        int background = ContextCompat.getColor(this, R.color.paper);
        getBridge().getWebView().setBackgroundColor(background);
    }
}

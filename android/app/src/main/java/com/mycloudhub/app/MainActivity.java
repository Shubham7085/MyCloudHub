package com.mycloudhub.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UploadForegroundPlugin.class);
        super.onCreate(savedInstanceState);
    }
}

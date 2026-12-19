package com.mycloudhub.app;

import android.content.Intent;
import android.os.Build;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "UploadForeground")
public class UploadForegroundPlugin extends Plugin {

    private void send(String action, PluginCall call) {
        Intent intent = new Intent(getContext(), UploadForegroundService.class);
        intent.setAction(action);
        if (call != null) {
            intent.putExtra("title", call.getString("title", "Uploading files"));
            intent.putExtra("body", call.getString("body", ""));
            intent.putExtra("percent", call.getInt("percent", 0));
        }
        if (UploadForegroundService.ACTION_STOP.equals(action)) {
            getContext().startService(intent);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(intent);
        } else {
            getContext().startService(intent);
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        send(UploadForegroundService.ACTION_START, call);
        call.resolve();
    }

    @PluginMethod
    public void update(PluginCall call) {
        send(UploadForegroundService.ACTION_UPDATE, call);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        send(UploadForegroundService.ACTION_STOP, null);
        call.resolve();
    }
}

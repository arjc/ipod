package com.jibesh.ipod;

import android.content.Intent;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "BackgroundPlayback")
public class BackgroundPlaybackPlugin extends Plugin {

    @PluginMethod
    public void start(PluginCall call) {
        try {
            BackgroundPlaybackService.start(getContext());
            call.resolve();
        } catch (RuntimeException serviceError) {
            call.reject("Could not start background playback.", serviceError);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), BackgroundPlaybackService.class));
        call.resolve();
    }
}

package com.jibesh.ipod;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "BackgroundPlayback")
public class BackgroundPlaybackPlugin extends Plugin {

    @PluginMethod
    public void start(PluginCall call) {
        try {
            BackgroundPlaybackService.start(
                getContext(),
                call.getString("title"),
                call.getString("artist")
            );
            call.resolve();
        } catch (RuntimeException serviceError) {
            call.reject("Could not start background playback.", serviceError);
        }
    }

    @PluginMethod
    public void update(PluginCall call) {
        try {
            BackgroundPlaybackService.update(
                getContext(),
                call.getString("title"),
                call.getString("artist")
            );
            call.resolve();
        } catch (RuntimeException serviceError) {
            call.reject("Could not update background playback.", serviceError);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        BackgroundPlaybackService.stop(getContext());
        call.resolve();
    }
}

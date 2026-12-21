package com.jibesh.ipod;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

@CapacitorPlugin(name = "BackgroundPlayback")
public class BackgroundPlaybackPlugin extends Plugin {
    private boolean receiverRegistered;

    private final BroadcastReceiver playbackStateReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            String encodedState = intent.getStringExtra("state");
            if (encodedState == null) return;
            try {
                notifyListeners("playbackState", new JSObject(encodedState));
            } catch (JSONException stateError) {
                notifyListeners("playbackError", new JSObject().put(
                    "message",
                    "Could not read the native playback state."
                ));
            }
        }
    };

    @Override
    public void load() {
        super.load();
        ContextCompat.registerReceiver(
            getContext(),
            playbackStateReceiver,
            new IntentFilter(BackgroundPlaybackService.ACTION_STATE_CHANGED),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );
        receiverRegistered = true;
    }

    @PluginMethod
    public void prepare(PluginCall call) {
        JSArray tracks = call.getArray("tracks");
        if (tracks == null || tracks.length() == 0) {
            call.reject("A non-empty playback queue is required.");
            return;
        }
        try {
            BackgroundPlaybackService.prepare(
                getContext(),
                tracks.toString(),
                call.getInt("index", 0),
                call.getFloat("volume", 1f),
                call.getBoolean("shuffleMode", false),
                call.getString("repeatMode", "none")
            );
            call.resolve();
        } catch (RuntimeException serviceError) {
            call.reject("Could not prepare native audio playback.", serviceError);
        }
    }

    @PluginMethod
    public void getState(PluginCall call) {
        call.resolve(BackgroundPlaybackService.getState());
    }

    @PluginMethod
    public void resume(PluginCall call) {
        runCommand(call, () -> BackgroundPlaybackService.resume(getContext()), "resume playback");
    }

    @PluginMethod
    public void pause(PluginCall call) {
        runCommand(call, () -> BackgroundPlaybackService.pause(getContext()), "pause playback");
    }

    @PluginMethod
    public void skipToNextItem(PluginCall call) {
        runCommand(call, () -> BackgroundPlaybackService.skipToNextItem(getContext()), "skip to the next song");
    }

    @PluginMethod
    public void skipToPreviousItem(PluginCall call) {
        runCommand(
            call,
            () -> BackgroundPlaybackService.skipToPreviousItem(getContext()),
            "skip to the previous song"
        );
    }

    @PluginMethod
    public void seekToTime(PluginCall call) {
        double requestedSeconds = call.getDouble("timeSeconds", 0d);
        long positionMs = (long) Math.max(0, requestedSeconds * 1000d);
        runCommand(call, () -> BackgroundPlaybackService.seekToTime(getContext(), positionMs), "seek playback");
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        float volume = call.getFloat("volume", 1f);
        runCommand(
            call,
            () -> BackgroundPlaybackService.setVolume(getContext(), volume),
            "change playback volume"
        );
    }

    @PluginMethod
    public void setShuffle(PluginCall call) {
        boolean shuffleMode = call.getBoolean("shuffleMode", false);
        runCommand(
            call,
            () -> BackgroundPlaybackService.setShuffle(getContext(), shuffleMode),
            "change shuffle mode"
        );
    }

    @PluginMethod
    public void setRepeatMode(PluginCall call) {
        String repeatMode = call.getString("repeatMode", "none");
        runCommand(
            call,
            () -> BackgroundPlaybackService.setRepeatMode(getContext(), repeatMode),
            "change repeat mode"
        );
    }

    @PluginMethod
    public void clearQueue(PluginCall call) {
        runCommand(call, () -> BackgroundPlaybackService.clearQueue(getContext()), "clear playback queue");
    }

    @Override
    protected void handleOnDestroy() {
        if (receiverRegistered) {
            getContext().unregisterReceiver(playbackStateReceiver);
            receiverRegistered = false;
        }
        super.handleOnDestroy();
    }

    private void runCommand(PluginCall call, Runnable command, String action) {
        try {
            command.run();
            call.resolve();
        } catch (RuntimeException serviceError) {
            call.reject("Could not " + action + ".", serviceError);
        }
    }
}

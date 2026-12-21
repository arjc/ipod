package com.jibesh.ipod;

import android.graphics.Rect;
import android.content.BroadcastReceiver;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.util.Collections;

public class MainActivity extends BridgeActivity {
    private final BroadcastReceiver mediaCommandReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(android.content.Context context, Intent intent) {
            dispatchMediaCommand(intent.getStringExtra(BackgroundPlaybackService.EXTRA_COMMAND));
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AudioDocumentPickerPlugin.class);
        registerPlugin(BackgroundPlaybackPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
            getWindow(),
            getWindow().getDecorView()
        );
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.statusBars());
        ContextCompat.registerReceiver(
            this,
            mediaCommandReceiver,
            new IntentFilter(BackgroundPlaybackService.ACTION_MEDIA_COMMAND),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            View decorView = getWindow().getDecorView();
            int edgeWidth = (int) (24 * getResources().getDisplayMetrics().density);
            Runnable updateGestureExclusion = () ->
                decorView.setSystemGestureExclusionRects(
                    Collections.singletonList(new Rect(0, 0, edgeWidth, decorView.getHeight()))
                );
            decorView.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) ->
                updateGestureExclusion.run()
            );
            updateGestureExclusion.run();
        }
    }

    @Override
    public void onDestroy() {
        unregisterReceiver(mediaCommandReceiver);
        super.onDestroy();
    }

    private void dispatchMediaCommand(String command) {
        String selector;
        if ("next".equals(command)) {
            selector = "[data-testid='wheel-forward-button']";
        } else if ("previous".equals(command)) {
            selector = "[data-testid='wheel-back-button']";
        } else if ("play".equals(command) || "pause".equals(command)) {
            selector = "[data-testid='wheel-playpause-button']";
        } else {
            return;
        }

        String stateGuard = "play".equals(command)
            ? "if(!playing)"
            : "if(playing)";
        String script = "(function(){"
            + "const player=document.querySelector('ipod-simulator');"
            + "const root=player&&player.shadowRoot;"
            + "if(!root)return;"
            + "const button=root.querySelector(\"" + selector + "\");"
            + "if(!button)return;"
            + ("play".equals(command) || "pause".equals(command)
                ? "const playing=!!root.querySelector(\"[data-testid='now-playing-indicator'].pause\");"
                    + stateGuard + "{button.click();}"
                : "button.click();")
            + "})();";
        runOnUiThread(() -> {
            if (!isFinishing() && getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(script, null);
            }
        });
    }
}

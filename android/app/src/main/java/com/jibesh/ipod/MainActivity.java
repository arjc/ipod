package com.jibesh.ipod;

import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.util.Collections;

public class MainActivity extends BridgeActivity {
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

}

package com.jibesh.ipod;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.content.ContextCompat;

public class BackgroundPlaybackService extends Service {
    public static final String ACTION_MEDIA_COMMAND = "com.jibesh.ipod.MEDIA_COMMAND";
    public static final String EXTRA_COMMAND = "command";
    private static final String ACTION_START = "com.jibesh.ipod.action.START";
    private static final String ACTION_UPDATE = "com.jibesh.ipod.action.UPDATE";
    private static final String ACTION_PLAY = "com.jibesh.ipod.action.PLAY";
    private static final String ACTION_PAUSE = "com.jibesh.ipod.action.PAUSE";
    private static final String ACTION_NEXT = "com.jibesh.ipod.action.NEXT";
    private static final String ACTION_PREVIOUS = "com.jibesh.ipod.action.PREVIOUS";
    private static final String EXTRA_TITLE = "title";
    private static final String EXTRA_ARTIST = "artist";
    private static final String CHANNEL_ID = "jiplash_playback";
    private static final int NOTIFICATION_ID = 2401;
    private PowerManager.WakeLock wakeLock;
    private MediaSession mediaSession;
    private String title = "Jiplash";
    private String artist = "Music is playing";

    public static void start(Context context, String title, String artist) {
        Intent intent = createIntent(context, ACTION_START, title, artist);
        ContextCompat.startForegroundService(context, intent);
    }

    public static void update(Context context, String title, String artist) {
        Intent intent = createIntent(context, ACTION_UPDATE, title, artist);
        ContextCompat.startForegroundService(context, intent);
    }

    public static void stop(Context context) {
        context.stopService(new Intent(context, BackgroundPlaybackService.class));
    }

    private static Intent createIntent(Context context, String action, String title, String artist) {
        Intent intent = new Intent(context, BackgroundPlaybackService.class).setAction(action);
        intent.putExtra(EXTRA_TITLE, title);
        intent.putExtra(EXTRA_ARTIST, artist);
        return intent;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        mediaSession = new MediaSession(this, "JiplashPlayback");
        mediaSession.setFlags(
            MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                sendMediaCommand("play");
            }

            @Override
            public void onPause() {
                sendMediaCommand("pause");
            }

            @Override
            public void onSkipToNext() {
                sendMediaCommand("next");
            }

            @Override
            public void onSkipToPrevious() {
                sendMediaCommand("previous");
            }
        });
        PowerManager powerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (powerManager != null) {
            wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Jiplash:Playback");
            wakeLock.setReferenceCounted(false);
            wakeLock.acquire();
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_PLAY.equals(action)) {
            sendMediaCommand("play");
            return START_NOT_STICKY;
        }
        if (ACTION_PAUSE.equals(action)) {
            sendMediaCommand("pause");
            return START_NOT_STICKY;
        }
        if (ACTION_NEXT.equals(action)) {
            sendMediaCommand("next");
            return START_NOT_STICKY;
        }
        if (ACTION_PREVIOUS.equals(action)) {
            sendMediaCommand("previous");
            return START_NOT_STICKY;
        }
        if (ACTION_START.equals(action) || ACTION_UPDATE.equals(action)) {
            title = intent.getStringExtra(EXTRA_TITLE);
            artist = intent.getStringExtra(EXTRA_ARTIST);
            if (title == null || title.trim().isEmpty()) title = "Jiplash";
            if (artist == null || artist.trim().isEmpty()) artist = "Unknown Artist";
        }

        Notification notification = createNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
        mediaSession.setMetadata(new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
            .build());
        mediaSession.setPlaybackState(new PlaybackState.Builder()
            .setActions(
                PlaybackState.ACTION_PLAY
                    | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_SKIP_TO_NEXT
                    | PlaybackState.ACTION_SKIP_TO_PREVIOUS
            )
            .setState(PlaybackState.STATE_PLAYING, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f)
            .build());
        mediaSession.setActive(true);
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.notify(NOTIFICATION_ID, createNotification());
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        stopForeground(STOP_FOREGROUND_REMOVE);
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private Notification createNotification() {
        PendingIntent openPlayer = PendingIntent.getActivity(
            this,
            0,
            new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Notification.Action previousAction = createAction(
            android.R.drawable.ic_media_previous,
            "Previous",
            ACTION_PREVIOUS
        );
        Notification.Action pauseAction = createAction(
            android.R.drawable.ic_media_pause,
            "Pause",
            ACTION_PAUSE
        );
        Notification.Action nextAction = createAction(
            android.R.drawable.ic_media_next,
            "Next",
            ACTION_NEXT
        );
        return new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title)
            .setContentText(artist)
            .setContentIntent(openPlayer)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .addAction(previousAction)
            .addAction(pauseAction)
            .addAction(nextAction)
            .setStyle(new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2))
            .build();
    }

    private Notification.Action createAction(int icon, String label, String action) {
        Intent intent = new Intent(this, BackgroundPlaybackService.class).setAction(action);
        PendingIntent pendingIntent = PendingIntent.getService(
            this,
            action.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        return new Notification.Action.Builder(icon, label, pendingIntent).build();
    }

    private void sendMediaCommand(String command) {
        Intent intent = new Intent(ACTION_MEDIA_COMMAND)
            .setPackage(getPackageName())
            .putExtra(EXTRA_COMMAND, command);
        sendBroadcast(intent);
    }

    private void createNotificationChannel() {
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Music playback",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Shows the song playing in Jiplash.");
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }
}

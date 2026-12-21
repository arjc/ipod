package com.jibesh.ipod;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class BackgroundPlaybackService extends Service {
    public static final String ACTION_STATE_CHANGED = "com.jibesh.ipod.PLAYBACK_STATE";
    private static final String ACTION_PREPARE = "com.jibesh.ipod.action.PREPARE";
    private static final String ACTION_RESUME = "com.jibesh.ipod.action.RESUME";
    private static final String ACTION_PAUSE = "com.jibesh.ipod.action.PAUSE";
    private static final String ACTION_NEXT = "com.jibesh.ipod.action.NEXT";
    private static final String ACTION_PREVIOUS = "com.jibesh.ipod.action.PREVIOUS";
    private static final String ACTION_SEEK = "com.jibesh.ipod.action.SEEK";
    private static final String ACTION_SET_VOLUME = "com.jibesh.ipod.action.SET_VOLUME";
    private static final String ACTION_SET_SHUFFLE = "com.jibesh.ipod.action.SET_SHUFFLE";
    private static final String ACTION_SET_REPEAT = "com.jibesh.ipod.action.SET_REPEAT";
    private static final String ACTION_CLEAR = "com.jibesh.ipod.action.CLEAR";
    private static final String EXTRA_TRACKS = "tracks";
    private static final String EXTRA_INDEX = "index";
    private static final String EXTRA_VOLUME = "volume";
    private static final String EXTRA_SHUFFLE = "shuffle";
    private static final String EXTRA_REPEAT = "repeat";
    private static final String EXTRA_POSITION = "position";
    private static final String CHANNEL_ID = "jiplash_playback";
    private static final int NOTIFICATION_ID = 2401;
    private static final long STATE_UPDATE_INTERVAL_MS = 1000;
    private static volatile BackgroundPlaybackService instance;
    private static volatile JSObject latestState = createEmptyState();

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ArrayList<Track> queue = new ArrayList<>();
    private final ArrayList<Integer> playOrder = new ArrayList<>();
    private PowerManager.WakeLock wakeLock;
    private MediaSession mediaSession;
    private MediaPlayer player;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private AudioAttributes audioAttributes;
    private boolean foreground;
    private boolean prepared;
    private boolean hasLoadedItem;
    private boolean isPlaying;
    private boolean playWhenReady;
    private boolean resumeAfterFocusGain;
    private boolean isDucked;
    private boolean shuffleMode;
    private String repeatMode = "none";
    private String state = "stopped";
    private String errorMessage = "";
    private int currentIndex;
    private int queuePosition;
    private long positionMs;
    private long durationMs;
    private float volume = 1f;
    private String title = "Jiplash";
    private String artist = "Choose a song to start playback";

    private final Runnable stateUpdater = new Runnable() {
        @Override
        public void run() {
            if (instance != BackgroundPlaybackService.this) return;
            updatePosition();
            updateMediaSession();
            publishState();
            handler.postDelayed(this, STATE_UPDATE_INTERVAL_MS);
        }
    };

    public static JSObject getState() {
        return latestState;
    }

    public static void prepare(
        Context context,
        String tracks,
        int index,
        float volume,
        boolean shuffleMode,
        String repeatMode
    ) {
        Intent intent = new Intent(context, BackgroundPlaybackService.class)
            .setAction(ACTION_PREPARE)
            .putExtra(EXTRA_TRACKS, tracks)
            .putExtra(EXTRA_INDEX, index)
            .putExtra(EXTRA_VOLUME, volume)
            .putExtra(EXTRA_SHUFFLE, shuffleMode)
            .putExtra(EXTRA_REPEAT, repeatMode);
        ContextCompat.startForegroundService(context, intent);
    }

    public static void resume(Context context) {
        sendCommand(context, ACTION_RESUME);
    }

    public static void pause(Context context) {
        sendCommand(context, ACTION_PAUSE);
    }

    public static void skipToNextItem(Context context) {
        sendCommand(context, ACTION_NEXT);
    }

    public static void skipToPreviousItem(Context context) {
        sendCommand(context, ACTION_PREVIOUS);
    }

    public static void seekToTime(Context context, long positionMs) {
        sendCommand(context, ACTION_SEEK, EXTRA_POSITION, positionMs);
    }

    public static void setVolume(Context context, float volume) {
        sendCommand(context, ACTION_SET_VOLUME, EXTRA_VOLUME, volume);
    }

    public static void setShuffle(Context context, boolean shuffleMode) {
        sendCommand(context, ACTION_SET_SHUFFLE, EXTRA_SHUFFLE, shuffleMode);
    }

    public static void setRepeatMode(Context context, String repeatMode) {
        sendCommand(context, ACTION_SET_REPEAT, EXTRA_REPEAT, repeatMode);
    }

    public static void clearQueue(Context context) {
        sendCommand(context, ACTION_CLEAR);
    }

    private static void sendCommand(Context context, String action) {
        sendCommand(context, new Intent(context, BackgroundPlaybackService.class).setAction(action));
    }

    private static void sendCommand(Context context, String action, String key, long value) {
        sendCommand(context, new Intent(context, BackgroundPlaybackService.class)
            .setAction(action)
            .putExtra(key, value));
    }

    private static void sendCommand(Context context, String action, String key, float value) {
        sendCommand(context, new Intent(context, BackgroundPlaybackService.class)
            .setAction(action)
            .putExtra(key, value));
    }

    private static void sendCommand(Context context, String action, String key, boolean value) {
        sendCommand(context, new Intent(context, BackgroundPlaybackService.class)
            .setAction(action)
            .putExtra(key, value));
    }

    private static void sendCommand(Context context, String action, String key, String value) {
        sendCommand(context, new Intent(context, BackgroundPlaybackService.class)
            .setAction(action)
            .putExtra(key, value));
    }

    private static void sendCommand(Context context, Intent intent) {
        ContextCompat.startForegroundService(context, intent);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        createNotificationChannel();
        initializeMediaSession();
        initializeAudioFocus();
        PowerManager powerManager = getSystemService(PowerManager.class);
        if (powerManager != null) {
            wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Jiplash:Playback");
            wakeLock.setReferenceCounted(false);
        }
        handler.postDelayed(stateUpdater, STATE_UPDATE_INTERVAL_MS);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_CLEAR.equals(action)) {
            clearPlaybackQueue();
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        if (ACTION_PREPARE.equals(action)) {
            ensureForeground();
            prepareQueue(intent);
            return START_NOT_STICKY;
        }

        ensureForeground();
        if (ACTION_RESUME.equals(action)) startPlayback();
        else if (ACTION_PAUSE.equals(action)) pausePlayback(true);
        else if (ACTION_NEXT.equals(action)) skipToNext();
        else if (ACTION_PREVIOUS.equals(action)) skipToPrevious();
        else if (ACTION_SEEK.equals(action)) seekTo(intent.getLongExtra(EXTRA_POSITION, 0));
        else if (ACTION_SET_VOLUME.equals(action)) setPlayerVolume(intent.getFloatExtra(EXTRA_VOLUME, 1f));
        else if (ACTION_SET_SHUFFLE.equals(action)) setShuffleMode(intent.getBooleanExtra(EXTRA_SHUFFLE, false));
        else if (ACTION_SET_REPEAT.equals(action)) {
            setRepeatMode(intent.getStringExtra(EXTRA_REPEAT));
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(stateUpdater);
        clearPlayer();
        abandonAudioFocus();
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        if (instance == this) {
            instance = null;
            latestState = createEmptyState();
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void initializeMediaSession() {
        mediaSession = new MediaSession(this, "JiplashPlayback");
        mediaSession.setFlags(
            MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                startPlayback();
            }

            @Override
            public void onPause() {
                pausePlayback(true);
            }

            @Override
            public void onSkipToNext() {
                skipToNext();
            }

            @Override
            public void onSkipToPrevious() {
                skipToPrevious();
            }

            @Override
            public void onSeekTo(long position) {
                seekTo(position);
            }
        });
    }

    private void initializeAudioFocus() {
        audioManager = getSystemService(AudioManager.class);
        audioAttributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build();
        audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(audioAttributes)
            .setWillPauseWhenDucked(true)
            .setOnAudioFocusChangeListener(this::onAudioFocusChanged, handler)
            .build();
    }

    private void onAudioFocusChanged(int focusChange) {
        if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            if (isDucked) {
                isDucked = false;
                applyVolume();
            }
            if (resumeAfterFocusGain) {
                resumeAfterFocusGain = false;
                startPlayback();
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            isDucked = true;
            applyVolume();
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            resumeAfterFocusGain = isPlaying;
            pausePlayback(false);
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
            resumeAfterFocusGain = false;
            pausePlayback(false);
        }
    }

    private boolean requestAudioFocus() {
        return audioManager == null
            || audioManager.requestAudioFocus(audioFocusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void abandonAudioFocus() {
        if (audioManager != null && audioFocusRequest != null) {
            audioManager.abandonAudioFocusRequest(audioFocusRequest);
        }
    }

    private void ensureForeground() {
        if (foreground) return;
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
        foreground = true;
    }

    private void prepareQueue(Intent intent) {
        String encodedTracks = intent.getStringExtra(EXTRA_TRACKS);
        try {
            JSONArray tracks = new JSONArray(encodedTracks == null ? "[]" : encodedTracks);
            queue.clear();
            for (int index = 0; index < tracks.length(); index++) {
                JSONObject track = tracks.getJSONObject(index);
                queue.add(new Track(
                    track.getString("id"),
                    track.getString("title"),
                    track.optString("artist", "Unknown Artist"),
                    track.getString("uri")
                ));
            }
            if (queue.isEmpty()) throw new IllegalArgumentException("The playback queue is empty.");
            currentIndex = Math.max(0, Math.min(intent.getIntExtra(EXTRA_INDEX, 0), queue.size() - 1));
            volume = Math.max(0f, Math.min(intent.getFloatExtra(EXTRA_VOLUME, 1f), 1f));
            shuffleMode = intent.getBooleanExtra(EXTRA_SHUFFLE, false);
            repeatMode = normalizeRepeatMode(intent.getStringExtra(EXTRA_REPEAT));
            playWhenReady = false;
            resumeAfterFocusGain = false;
            errorMessage = "";
            buildPlayOrder();
            prepareCurrentTrack(false);
        } catch (JSONException | IllegalArgumentException | SecurityException playbackError) {
            reportPlaybackError(playbackError.getMessage());
        }
    }

    private void buildPlayOrder() {
        playOrder.clear();
        for (int index = 0; index < queue.size(); index++) {
            if (index != currentIndex) playOrder.add(index);
        }
        if (shuffleMode) Collections.shuffle(playOrder);
        playOrder.add(0, currentIndex);
        queuePosition = 0;
        if (!shuffleMode) {
            playOrder.clear();
            for (int index = 0; index < queue.size(); index++) playOrder.add(index);
            queuePosition = currentIndex;
        }
    }

    private void prepareCurrentTrack(boolean shouldPlay) {
        clearPlayer();
        if (queue.isEmpty() || currentIndex < 0 || currentIndex >= queue.size()) {
            reportPlaybackError("The selected song is unavailable.");
            return;
        }
        Track track = queue.get(currentIndex);
        title = track.title;
        artist = track.artist;
        positionMs = 0;
        durationMs = 0;
        prepared = false;
        hasLoadedItem = false;
        isPlaying = false;
        playWhenReady = shouldPlay;
        state = "buffering";
        errorMessage = "";
        updateMediaSession();
        updateNotification();
        publishState();

        MediaPlayer nextPlayer = new MediaPlayer();
        player = nextPlayer;
        nextPlayer.setAudioAttributes(audioAttributes);
        applyVolume();
        nextPlayer.setOnPreparedListener(mediaPlayer -> {
            if (player != mediaPlayer) return;
            prepared = true;
            hasLoadedItem = true;
            durationMs = mediaPlayer.getDuration();
            positionMs = 0;
            if (playWhenReady) startPlayback();
            else {
                state = "paused";
                updateAndPublish();
            }
        });
        nextPlayer.setOnCompletionListener(mediaPlayer -> handleTrackCompletion());
        nextPlayer.setOnErrorListener((mediaPlayer, what, extra) -> {
            reportPlaybackError("Android could not decode or play this audio file.");
            return true;
        });
        try {
            nextPlayer.setDataSource(this, Uri.parse(track.uri));
            nextPlayer.prepareAsync();
        } catch (IOException | IllegalArgumentException | SecurityException playbackError) {
            reportPlaybackError(playbackError.getMessage());
        }
    }

    private void startPlayback() {
        playWhenReady = true;
        if (player == null && !queue.isEmpty() && "stopped".equals(state)) {
            prepareCurrentTrack(true);
            return;
        }
        if (!prepared || player == null || isPlaying) return;
        if (!requestAudioFocus()) {
            playWhenReady = false;
            reportPlaybackError("Audio focus is unavailable.");
            return;
        }
        try {
            player.start();
            isPlaying = true;
            hasLoadedItem = true;
            state = "playing";
            errorMessage = "";
            acquireWakeLock();
            updateAndPublish();
        } catch (IllegalStateException playbackError) {
            reportPlaybackError(playbackError.getMessage());
        }
    }

    private void pausePlayback(boolean abandonFocus) {
        playWhenReady = false;
        if (player != null && prepared && isPlaying) {
            try {
                player.pause();
                positionMs = player.getCurrentPosition();
            } catch (IllegalStateException playbackError) {
                reportPlaybackError(playbackError.getMessage());
            }
        }
        isPlaying = false;
        if (state.equals("playing")) state = "paused";
        releaseWakeLock();
        if (abandonFocus) {
            resumeAfterFocusGain = false;
            abandonAudioFocus();
        }
        updateAndPublish();
    }

    private void seekTo(long targetPositionMs) {
        if (player == null || !prepared) return;
        long boundedPosition = Math.max(0, Math.min(targetPositionMs, durationMs));
        try {
            player.seekTo((int) boundedPosition);
            positionMs = boundedPosition;
            updateAndPublish();
        } catch (IllegalStateException playbackError) {
            reportPlaybackError(playbackError.getMessage());
        }
    }

    private void skipToNext() {
        if (playOrder.isEmpty()) return;
        int nextPosition = queuePosition + 1;
        if (nextPosition >= playOrder.size()) {
            if (!repeatMode.equals("all")) return;
            nextPosition = 0;
        }
        queuePosition = nextPosition;
        currentIndex = playOrder.get(queuePosition);
        prepareCurrentTrack(isPlaying || playWhenReady);
    }

    private void skipToPrevious() {
        if (player == null || !prepared) return;
        if (isPlaying && getCurrentPosition() > 3000) {
            seekTo(0);
            return;
        }
        int previousPosition = queuePosition - 1;
        if (previousPosition < 0 && repeatMode.equals("all")) previousPosition = playOrder.size() - 1;
        if (previousPosition < 0) {
            seekTo(0);
            return;
        }
        queuePosition = previousPosition;
        currentIndex = playOrder.get(queuePosition);
        prepareCurrentTrack(isPlaying || playWhenReady);
    }

    private void handleTrackCompletion() {
        if (repeatMode.equals("one")) {
            prepareCurrentTrack(true);
            return;
        }
        if (queuePosition + 1 < playOrder.size() || repeatMode.equals("all")) {
            if (queuePosition + 1 >= playOrder.size()) queuePosition = 0;
            else queuePosition++;
            currentIndex = playOrder.get(queuePosition);
            prepareCurrentTrack(true);
            return;
        }
        clearPlayer();
        hasLoadedItem = false;
        isPlaying = false;
        playWhenReady = false;
        positionMs = durationMs;
        state = "stopped";
        abandonAudioFocus();
        updateAndPublish();
    }

    private void setShuffleMode(boolean enabled) {
        if (shuffleMode == enabled || queue.isEmpty()) return;
        shuffleMode = enabled;
        buildPlayOrder();
        if (player != null) updateAndPublish();
    }

    private void setRepeatMode(String mode) {
        repeatMode = normalizeRepeatMode(mode);
        updateAndPublish();
    }

    private static String normalizeRepeatMode(String mode) {
        return "one".equals(mode) || "all".equals(mode) ? mode : "none";
    }

    private void setPlayerVolume(float requestedVolume) {
        volume = Math.max(0f, Math.min(requestedVolume, 1f));
        applyVolume();
        updateAndPublish();
    }

    private void applyVolume() {
        if (player == null) return;
        float outputVolume = isDucked ? volume * 0.2f : volume;
        player.setVolume(outputVolume, outputVolume);
    }

    private void clearPlaybackQueue() {
        clearPlayer();
        queue.clear();
        playOrder.clear();
        hasLoadedItem = false;
        isPlaying = false;
        playWhenReady = false;
        state = "stopped";
        releaseWakeLock();
        abandonAudioFocus();
    }

    private void clearPlayer() {
        prepared = false;
        if (player != null) {
            player.setOnPreparedListener(null);
            player.setOnCompletionListener(null);
            player.setOnErrorListener(null);
            player.release();
            player = null;
        }
        isPlaying = false;
        releaseWakeLock();
    }

    private void reportPlaybackError(String message) {
        errorMessage = message == null || message.trim().isEmpty()
            ? "Android could not start audio playback."
            : message;
        state = "error";
        hasLoadedItem = false;
        isPlaying = false;
        playWhenReady = false;
        clearPlayer();
        updateAndPublish();
    }

    private void updatePosition() {
        if (player == null || !prepared) return;
        try {
            positionMs = player.getCurrentPosition();
            durationMs = player.getDuration();
        } catch (IllegalStateException playbackError) {
            reportPlaybackError(playbackError.getMessage());
        }
    }

    private long getCurrentPosition() {
        if (player != null && prepared) {
            try {
                return player.getCurrentPosition();
            } catch (IllegalStateException ignored) {
                return positionMs;
            }
        }
        return positionMs;
    }

    private void updateAndPublish() {
        updatePosition();
        updateMediaSession();
        updateNotification();
        publishState();
    }

    private void updateMediaSession() {
        if (mediaSession == null) return;
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist);
        if (durationMs > 0) metadata.putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
        mediaSession.setMetadata(metadata.build());
        int playbackState = "buffering".equals(state)
            ? PlaybackState.STATE_BUFFERING
            : isPlaying ? PlaybackState.STATE_PLAYING
            : "error".equals(state) ? PlaybackState.STATE_ERROR
            : "stopped".equals(state) ? PlaybackState.STATE_STOPPED
            : PlaybackState.STATE_PAUSED;
        mediaSession.setPlaybackState(new PlaybackState.Builder()
            .setActions(
                PlaybackState.ACTION_PLAY
                    | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_SKIP_TO_NEXT
                    | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                    | PlaybackState.ACTION_SEEK_TO
            )
            .setState(playbackState, getCurrentPosition(), isPlaying ? 1f : 0f, SystemClock.elapsedRealtime())
            .build());
        mediaSession.setActive(!queue.isEmpty());
    }

    private void updateNotification() {
        if (!foreground) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.notify(NOTIFICATION_ID, createNotification());
    }

    private void publishState() {
        JSObject snapshot = new JSObject()
            .put("isPlaying", isPlaying)
            .put("currentPlaybackTime", getCurrentPosition() / 1000d)
            .put("currentPlaybackDuration", durationMs / 1000d)
            .put("currentTrackIndex", currentIndex)
            .put("queuePosition", queuePosition)
            .put("hasLoadedItem", hasLoadedItem)
            .put("shuffleMode", shuffleMode)
            .put("repeatMode", repeatMode)
            .put("volume", volume)
            .put("state", state)
            .put("errorMessage", errorMessage);
        latestState = snapshot;
        sendBroadcast(new Intent(ACTION_STATE_CHANGED)
            .setPackage(getPackageName())
            .putExtra("state", snapshot.toString()));
    }

    private void acquireWakeLock() {
        if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire();
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
    }

    private Notification createNotification() {
        PendingIntent openPlayer = PendingIntent.getActivity(
            this,
            0,
            new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        boolean showPause = isPlaying || playWhenReady;
        return new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title)
            .setContentText(artist)
            .setContentIntent(openPlayer)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setOngoing(isPlaying)
            .addAction(createAction(android.R.drawable.ic_media_previous, "Previous", ACTION_PREVIOUS))
            .addAction(createAction(
                showPause ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                showPause ? "Pause" : "Play",
                showPause ? ACTION_PAUSE : ACTION_RESUME
            ))
            .addAction(createAction(android.R.drawable.ic_media_next, "Next", ACTION_NEXT))
            .setStyle(new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2))
            .build();
    }

    private Notification.Action createAction(int icon, String label, String action) {
        Intent intent = new Intent(this, BackgroundPlaybackService.class).setAction(action);
        PendingIntent pendingIntent = PendingIntent.getForegroundService(
            this,
            action.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        return new Notification.Action.Builder(icon, label, pendingIntent).build();
    }

    private void createNotificationChannel() {
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Music playback",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Shows and controls music playing in Jiplash.");
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    private static JSObject createEmptyState() {
        return new JSObject()
            .put("isPlaying", false)
            .put("currentPlaybackTime", 0)
            .put("currentPlaybackDuration", 0)
            .put("currentTrackIndex", 0)
            .put("queuePosition", 0)
            .put("hasLoadedItem", false)
            .put("shuffleMode", false)
            .put("repeatMode", "none")
            .put("volume", 1)
            .put("state", "stopped")
            .put("errorMessage", "");
    }

    private static final class Track {
        private final String id;
        private final String title;
        private final String artist;
        private final String uri;

        private Track(String id, String title, String artist, String uri) {
            this.id = id;
            this.title = title;
            this.artist = artist;
            this.uri = uri;
        }
    }
}

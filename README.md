# Jiplash

A full-screen Capacitor Android music player. Swipe inward from the left edge to open the side panel, then choose **Manage songs** to import or remove tracks and create, rename, and edit playlists.

On Android, songs are selected through the system document picker. The app keeps the original file in place and stores its name and a permission-backed URI, not an audio copy. If the original file is moved, removed, or access is revoked, its name remains in the library but it cannot play. Playlist membership and song metadata are stored locally on the device.

In **Manage songs**, choose a music folder to automatically add audio found there. Folder access is retained; Jiplash scans on launch and resume, listens for provider change notifications, and periodically rescans while active. Use **Add songs** to import individual files instead.

When music is playing, Android keeps it active with a foreground playback service and an ongoing notification. The service stops when playback is paused or ends.

## Run in a browser

```sh
npm install
npm run dev
```

Browser imports use temporary file URLs for playback; the selected audio is never saved in the app database.

## Build and run on Android

Android Studio and the Android SDK are required.

```sh
npm run android:sync
npm run android:open
```

Use Android Studio to run the app on a device or emulator. After changing the web app, run `npm run android:sync` to rebuild and copy the app into the Android project.

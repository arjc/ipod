# Jiplash

A full-screen Capacitor Android music player. Swipe inward from the left edge to open the side panel, then choose **Manage songs** to import or remove tracks and create, rename, and edit playlists.

On Android, songs are selected through the system document picker. The app keeps the original file in place and stores its name and a permission-backed URI, not an audio copy. If the original file is moved, removed, or access is revoked, its name remains in the library but it cannot play. Playlist membership and song metadata are stored locally on the device.

In **Manage songs**, choose a music folder to automatically add audio found there. Folder access is retained; Jiplash scans on launch and resume, listens for provider change notifications, and periodically rescans while active. Use **Add songs** to import individual files instead.

**Download More Songs** can list NetEase Cloud Music song search results as metadata and links to the service. NetEaseDL listings do not establish download or reuse rights, so audio downloads are only offered from Wikimedia Commons files carrying CC0, public-domain, CC BY, or CC BY-SA licenses; review the source page for attribution and reuse terms. FLAC files are listed first. Commons downloads are added to the selected music folder on Android. In a browser they use the browser's save flow and remain playable for the current session; re-import browser downloads after restarting the app.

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

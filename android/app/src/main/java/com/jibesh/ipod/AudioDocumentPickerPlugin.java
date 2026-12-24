package com.jibesh.ipod;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.ContentObserver;
import android.database.Cursor;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Log;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "AudioDocumentPicker")
public class AudioDocumentPickerPlugin extends Plugin {
    private static final String TAG = "AudioDocumentPicker";
    private static final String PREFERENCES_NAME = "jiplash_music_folder";
    private static final String MUSIC_FOLDER_URI_KEY = "uri";
    private static final String MUSIC_FOLDER_NAME_KEY = "name";
    private ContentObserver musicFolderObserver;

    @Override
    public void load() {
        super.load();
        String value = getContext()
            .getSharedPreferences(PREFERENCES_NAME, Activity.MODE_PRIVATE)
            .getString(MUSIC_FOLDER_URI_KEY, null);
        if (value != null) {
            try {
                watchMusicFolder(Uri.parse(value));
            } catch (RuntimeException observerError) {
                Log.w(TAG, "Could not watch the saved music folder.", observerError);
            }
        }
    }

    @PluginMethod
    public void pickAudioFiles(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("audio/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "pickAudioFilesResult");
    }

    @PluginMethod
    public void pickMusicFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "pickMusicFolderResult");
    }

    @PluginMethod
    public void getMusicFolder(PluginCall call) {
        SharedPreferences preferences = getContext()
            .getSharedPreferences(PREFERENCES_NAME, Activity.MODE_PRIVATE);
        String value = preferences.getString(MUSIC_FOLDER_URI_KEY, null);
        if (value != null) {
            String name = preferences.getString(MUSIC_FOLDER_NAME_KEY, "Music folder");
            call.resolve(new JSObject().put("folder", createFolderObject(Uri.parse(value), name)));
            return;
        }
        call.resolve(new JSObject());
    }

    @PluginMethod
    public void scanMusicFolder(PluginCall call) {
        String value = getContext()
            .getSharedPreferences(PREFERENCES_NAME, Activity.MODE_PRIVATE)
            .getString(MUSIC_FOLDER_URI_KEY, null);
        if (value == null) {
            call.resolve(new JSObject().put("files", new JSArray()));
            return;
        }

        try {
            JSArray files = scanMusicFolder(Uri.parse(value));
            call.resolve(new JSObject().put("files", files));
        } catch (Exception scanError) {
            call.reject("Could not scan the selected music folder.", scanError);
        }
    }

    @PluginMethod
    public void releaseAudioPermission(PluginCall call) {
        String value = call.getString("uri");
        if (value == null || value.isEmpty()) {
            call.reject("A file URI is required.");
            return;
        }

        Uri uri = Uri.parse(value);
        ContentResolver resolver = getContext().getContentResolver();
        try {
            for (android.content.UriPermission permission : resolver.getPersistedUriPermissions()) {
                if (permission.getUri().equals(uri) && permission.isReadPermission()) {
                    resolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    break;
                }
            }
            call.resolve();
        } catch (SecurityException exception) {
            call.reject("Could not release access to the selected file.", exception);
        }
    }

    @PluginMethod
    public void getAudioMetadata(PluginCall call) {
        String value = call.getString("uri");
        if (value == null || value.isEmpty()) {
            call.reject("A file URI is required.");
            return;
        }

        String artistName = readArtistName(Uri.parse(value));
        JSObject response = new JSObject();
        if (artistName != null) response.put("artistName", artistName);
        call.resolve(response);
    }

    @PluginMethod
    public void downloadAuthorizedAudio(PluginCall call) {
        String source = call.getString("url");
        String fileName = call.getString("fileName");
        String mimeType = call.getString("mimeType");
        String licenseName = call.getString("licenseName");
        String sourceUrl = call.getString("sourceUrl");
        if (!isCommonsAudioUrl(source) || !isAuthorizedAudioLicense(licenseName) || !isCommonsFilePage(sourceUrl)) {
            call.reject("Only openly licensed audio files from Wikimedia Commons can be downloaded.");
            return;
        }
        if (!isSupportedAudioMimeType(mimeType) || fileName == null || fileName.trim().isEmpty()) {
            call.reject("A supported audio format and file name are required.");
            return;
        }

        new Thread(() -> {
            try {
                verifyCommonsAudioLicense(source, sourceUrl, licenseName);
                call.resolve(downloadAudioToMusicFolder(source, fileName, mimeType));
            } catch (Exception downloadError) {
                call.reject("Could not save the authorized audio to the selected music folder.", downloadError);
            }
        }, "authorized-audio-download").start();
    }

    @ActivityCallback
    private void pickMusicFolderResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }

        Intent data = result.getData();
        Uri treeUri = data == null ? null : data.getData();
        if (treeUri == null) {
            call.reject("Android did not return a music folder.");
            return;
        }

        int grantFlags = data.getFlags()
            & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        if ((grantFlags & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0) {
            call.reject("The selected folder did not grant read access.");
            return;
        }

        try {
            getContext().getContentResolver().takePersistableUriPermission(treeUri, grantFlags);
            String name = readFolderName(treeUri);
            getContext()
                .getSharedPreferences(PREFERENCES_NAME, Activity.MODE_PRIVATE)
                .edit()
                .putString(MUSIC_FOLDER_URI_KEY, treeUri.toString())
                .putString(MUSIC_FOLDER_NAME_KEY, name)
                .apply();
            watchMusicFolder(treeUri);
            call.resolve(new JSObject().put("folder", createFolderObject(treeUri, name)));
        } catch (Exception folderError) {
            call.reject("Could not keep access to the selected music folder.", folderError);
        }
    }

    @ActivityCallback
    private void pickAudioFilesResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            call.resolve(new JSObject().put("files", new JSArray()));
            return;
        }

        Intent data = result.getData();
        if (data == null) {
            call.resolve(new JSObject().put("files", new JSArray()));
            return;
        }

        List<Uri> uris = new ArrayList<>();
        ClipData clipData = data.getClipData();
        if (clipData != null) {
            for (int index = 0; index < clipData.getItemCount(); index++) {
                uris.add(clipData.getItemAt(index).getUri());
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }

        List<Uri> grantedUris = new ArrayList<>();
        try {
            int grantFlags = data.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION;
            if (grantFlags == 0) throw new SecurityException("The selected file did not grant read access.");

            ContentResolver resolver = getContext().getContentResolver();
            JSArray files = new JSArray();
            for (Uri uri : uris) {
                resolver.takePersistableUriPermission(uri, grantFlags);
                grantedUris.add(uri);
                files.put(readFileMetadata(resolver, uri));
            }

            JSObject response = new JSObject();
            response.put("files", files);
            call.resolve(response);
        } catch (Exception exception) {
            ContentResolver resolver = getContext().getContentResolver();
            for (Uri uri : grantedUris) {
                try {
                    resolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (SecurityException releaseError) {
                    Log.w(TAG, "Could not release a partial picker grant.", releaseError);
                }
            }
            call.reject("Could not keep access to the selected audio file.", exception);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (musicFolderObserver != null) {
            getContext().getContentResolver().unregisterContentObserver(musicFolderObserver);
            musicFolderObserver = null;
        }
        super.handleOnDestroy();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        notifyListeners("musicFolderChanged", new JSObject());
    }

    private JSObject createFolderObject(Uri uri, String name) {
        return new JSObject()
            .put("uri", uri.toString())
            .put("name", name);
    }

    private String readFolderName(Uri treeUri) {
        String documentId = DocumentsContract.getTreeDocumentId(treeUri);
        Uri documentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId);
        try (Cursor cursor = getContext()
            .getContentResolver()
            .query(documentUri, new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                if (name != null && !name.trim().isEmpty()) return name.trim();
            }
        } catch (RuntimeException metadataError) {
            Log.w(TAG, "Could not read the selected folder name.", metadataError);
        }
        String fallback = treeUri.getLastPathSegment();
        return fallback == null || fallback.isEmpty() ? "Music folder" : fallback;
    }

    private void watchMusicFolder(Uri treeUri) {
        ContentResolver resolver = getContext().getContentResolver();
        if (musicFolderObserver != null) resolver.unregisterContentObserver(musicFolderObserver);
        musicFolderObserver = new ContentObserver(new Handler(Looper.getMainLooper())) {
            @Override
            public void onChange(boolean selfChange, Uri changedUri) {
                notifyListeners("musicFolderChanged", new JSObject());
            }
        };
        try {
            resolver.registerContentObserver(treeUri, true, musicFolderObserver);
        } catch (RuntimeException observerError) {
            musicFolderObserver = null;
            Log.w(TAG, "The selected provider does not support folder change notifications.", observerError);
        }
    }

    private JSArray scanMusicFolder(Uri treeUri) throws Exception {
        ContentResolver resolver = getContext().getContentResolver();
        ArrayDeque<String> pendingDocumentIds = new ArrayDeque<>();
        Set<String> visitedDocumentIds = new HashSet<>();
        JSArray files = new JSArray();
        pendingDocumentIds.add(DocumentsContract.getTreeDocumentId(treeUri));

        while (!pendingDocumentIds.isEmpty()) {
            String parentDocumentId = pendingDocumentIds.removeFirst();
            if (!visitedDocumentIds.add(parentDocumentId)) continue;

            Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocumentId);
            String[] projection = {
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_SIZE,
            };
            try (Cursor cursor = resolver.query(childrenUri, projection, null, null, null)) {
                if (cursor == null) continue;

                int idColumn = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID);
                int nameColumn = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME);
                int mimeColumn = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE);
                int sizeColumn = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE);
                if (idColumn < 0 || nameColumn < 0 || mimeColumn < 0) {
                    throw new IOException("The selected storage provider returned incomplete folder data.");
                }

                while (cursor.moveToNext()) {
                    String documentId = cursor.getString(idColumn);
                    String name = cursor.getString(nameColumn);
                    String mimeType = cursor.getString(mimeColumn);
                    if (documentId == null) continue;
                    if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mimeType)) {
                        pendingDocumentIds.addLast(documentId);
                    } else if (isAudioFile(name, mimeType)) {
                        JSObject file = new JSObject()
                            .put(
                                "uri",
                                DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId).toString()
                            )
                            .put("name", name == null || name.isEmpty() ? "Audio file" : name)
                            .put("mimeType", mimeType == null ? "audio/*" : mimeType);
                        if (sizeColumn >= 0 && !cursor.isNull(sizeColumn)) {
                            file.put("size", cursor.getLong(sizeColumn));
                        }
                        files.put(file);
                    }
                }
            }
        }
        return files;
    }

    private boolean isAudioFile(String name, String mimeType) {
        if (mimeType != null && mimeType.startsWith("audio/")) return true;
        if (name == null) return false;
        String lowerName = name.toLowerCase(Locale.ROOT);
        return lowerName.endsWith(".mp3")
            || lowerName.endsWith(".m4a")
            || lowerName.endsWith(".wav")
            || lowerName.endsWith(".aac")
            || lowerName.endsWith(".ogg")
            || lowerName.endsWith(".oga")
            || lowerName.endsWith(".opus")
            || lowerName.endsWith(".flac")
            || lowerName.endsWith(".wma");
    }

    private JSObject downloadAudioToMusicFolder(String source, String fileName, String mimeType) throws Exception {
        SharedPreferences preferences = getContext()
            .getSharedPreferences(PREFERENCES_NAME, Activity.MODE_PRIVATE);
        String folderValue = preferences.getString(MUSIC_FOLDER_URI_KEY, null);
        if (folderValue == null) throw new IOException("Choose a music folder before downloading audio.");

        Uri treeUri = Uri.parse(folderValue);
        ContentResolver resolver = getContext().getContentResolver();
        boolean hasWriteAccess = false;
        for (android.content.UriPermission permission : resolver.getPersistedUriPermissions()) {
            if (permission.getUri().equals(treeUri) && permission.isReadPermission() && permission.isWritePermission()) {
                hasWriteAccess = true;
                break;
            }
        }
        if (!hasWriteAccess) throw new SecurityException("The selected music folder does not allow writing. Choose it again.");

        HttpURLConnection connection = openCommonsConnection(source);
        Uri savedFileUri = null;
        try {
            int responseCode = connection.getResponseCode();
            if (responseCode < 200 || responseCode >= 300) {
                throw new IOException("Wikimedia Commons returned HTTP " + responseCode + ".");
            }
            String responseType = connection.getContentType();
            if (responseType != null && !responseType.toLowerCase(Locale.ROOT).startsWith("audio/")
                && !responseType.toLowerCase(Locale.ROOT).startsWith("application/octet-stream")
                && !responseType.toLowerCase(Locale.ROOT).startsWith("application/ogg")) {
                throw new IOException("The source did not return an audio file.");
            }

            long declaredSize = connection.getContentLengthLong();
            long maximumSize = 250L * 1024 * 1024;
            if (declaredSize > maximumSize) throw new IOException("The audio file exceeds the 250 MB download limit.");

            String safeName = fileName.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
            if (safeName.length() > 180) safeName = safeName.substring(0, 180);
            String rootDocumentId = DocumentsContract.getTreeDocumentId(treeUri);
            Uri parentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, rootDocumentId);
            savedFileUri = DocumentsContract.createDocument(resolver, parentUri, mimeType, safeName);
            if (savedFileUri == null) throw new IOException("The selected folder did not create a destination file.");

            long bytesWritten = 0;
            try (InputStream input = connection.getInputStream();
                OutputStream output = resolver.openOutputStream(savedFileUri, "w")) {
                if (output == null) throw new IOException("The selected folder could not open the destination file.");
                byte[] buffer = new byte[32 * 1024];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    bytesWritten += count;
                    if (bytesWritten > maximumSize) {
                        throw new IOException("The audio file exceeds the 250 MB download limit.");
                    }
                    output.write(buffer, 0, count);
                }
                if (bytesWritten == 0) throw new IOException("The source returned an empty audio file.");
            }

            String savedName = safeName;
            try (Cursor cursor = resolver.query(savedFileUri,
                new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    String providerName = cursor.getString(0);
                    if (providerName != null && !providerName.trim().isEmpty()) savedName = providerName;
                }
            }
            return new JSObject()
                .put("uri", savedFileUri.toString())
                .put("name", savedName)
                .put("mimeType", mimeType)
                .put("size", bytesWritten);
        } catch (Exception downloadError) {
            if (savedFileUri != null) {
                try {
                    DocumentsContract.deleteDocument(resolver, savedFileUri);
                } catch (Exception cleanupError) {
                    Log.w(TAG, "Could not remove an incomplete authorized audio download.", cleanupError);
                }
            }
            throw downloadError;
        } finally {
            connection.disconnect();
        }
    }

    private HttpURLConnection openCommonsConnection(String source) throws IOException {
        URL currentUrl = new URL(source);
        for (int redirect = 0; redirect <= 5; redirect++) {
            if (!isCommonsAudioUrl(currentUrl.toString())) {
                throw new IOException("Audio redirects must remain on Wikimedia Commons.");
            }
            HttpURLConnection connection = (HttpURLConnection) currentUrl.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setRequestProperty("Accept", "audio/*, application/octet-stream");
            int responseCode = connection.getResponseCode();
            if (responseCode >= 300 && responseCode < 400) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                if (location == null || redirect == 5) throw new IOException("The audio source redirected too many times.");
                currentUrl = new URL(currentUrl, location);
                continue;
            }
            return connection;
        }
        throw new IOException("The audio source redirected too many times.");
    }

    private void verifyCommonsAudioLicense(String source, String sourceUrl, String requestedLicense) throws Exception {
        String pageTitle = Uri.parse(sourceUrl).getLastPathSegment();
        if (pageTitle == null || pageTitle.isEmpty()) throw new IOException("The Commons file page is invalid.");
        String encodedTitle = URLEncoder.encode(pageTitle, "UTF-8");
        URL apiUrl = new URL(
            "https://commons.wikimedia.org/w/api.php?action=query&titles="
                + encodedTitle
                + "&prop=imageinfo%7Cinfo&inprop=url&iiprop=url%7Cmime%7Cextmetadata&format=json"
        );
        HttpURLConnection connection = (HttpURLConnection) apiUrl.openConnection();
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(30000);
        connection.setRequestProperty("User-Agent", "Jiplash/1.0 (open-license audio library)");
        try {
            int responseCode = connection.getResponseCode();
            if (responseCode < 200 || responseCode >= 300) {
                throw new IOException("Could not verify the Commons audio license (HTTP " + responseCode + ").");
            }
            StringBuilder responseBody = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(connection.getInputStream(), "UTF-8"))) {
                String line;
                while ((line = reader.readLine()) != null) responseBody.append(line);
            }

            JSONObject response = new JSONObject(responseBody.toString());
            JSONObject pages = response.getJSONObject("query").getJSONObject("pages");
            Iterator<String> pageKeys = pages.keys();
            if (!pageKeys.hasNext()) throw new IOException("The Commons file page could not be found.");
            String pageKey = pageKeys.next();
            JSONObject page = pages.getJSONObject(pageKey);
            if (!sourceUrl.equals(page.optString("fullurl"))) {
                throw new IOException("The Commons source page could not be verified.");
            }
            JSONArray imageInfo = page.getJSONArray("imageinfo");
            if (imageInfo.length() == 0) throw new IOException("The Commons page has no downloadable audio.");
            JSONObject image = imageInfo.getJSONObject(0);
            if (!source.equals(image.optString("url")) || !image.optString("mime").startsWith("audio/")) {
                throw new IOException("The Commons page does not identify this file as audio.");
            }
            String actualLicense = image.getJSONObject("extmetadata")
                .getJSONObject("LicenseShortName")
                .optString("value")
                .trim();
            if (!isAuthorizedAudioLicense(actualLicense) || !actualLicense.equalsIgnoreCase(requestedLicense.trim())) {
                throw new IOException("The Commons file is not published under the selected open license.");
            }
        } finally {
            connection.disconnect();
        }
    }

    private boolean isCommonsAudioUrl(String value) {
        if (value == null) return false;
        try {
            URL url = new URL(value);
            return "https".equalsIgnoreCase(url.getProtocol())
                && "upload.wikimedia.org".equalsIgnoreCase(url.getHost())
                && (url.getPort() == -1 || url.getPort() == 443)
                && url.getUserInfo() == null;
        } catch (Exception invalidUrl) {
            return false;
        }
    }

    private boolean isCommonsFilePage(String value) {
        if (value == null) return false;
        Uri uri = Uri.parse(value);
        return "https".equalsIgnoreCase(uri.getScheme())
            && "commons.wikimedia.org".equalsIgnoreCase(uri.getHost())
            && uri.getPath() != null
            && uri.getPath().startsWith("/wiki/File:");
    }

    private boolean isAuthorizedAudioLicense(String value) {
        if (value == null) return false;
        String normalized = value.trim();
        return "CC0".equalsIgnoreCase(normalized)
            || "Public domain".equalsIgnoreCase(normalized)
            || normalized.matches("(?i)^CC BY(?:-SA)?(?: \\d+(?:\\.\\d+)?)?$");
    }

    private boolean isSupportedAudioMimeType(String value) {
        if (value == null) return false;
        String normalized = value.toLowerCase(Locale.ROOT);
        return normalized.equals("audio/flac")
            || normalized.equals("audio/x-flac")
            || normalized.equals("audio/wav")
            || normalized.equals("audio/x-wav")
            || normalized.equals("audio/aiff")
            || normalized.equals("audio/ogg")
            || normalized.equals("audio/opus")
            || normalized.equals("audio/mpeg");
    }

    private JSObject readFileMetadata(ContentResolver resolver, Uri uri) {
        JSObject metadata = new JSObject();
        String name = uri.getLastPathSegment();
        try (Cursor cursor = resolver.query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int nameColumn = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int sizeColumn = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (nameColumn >= 0) name = cursor.getString(nameColumn);
                if (sizeColumn >= 0 && !cursor.isNull(sizeColumn)) {
                    metadata.put("size", cursor.getLong(sizeColumn));
                }
            }
        } catch (RuntimeException metadataError) {
            Log.w(TAG, "The selected provider did not return file metadata.", metadataError);
        }

        String mimeType = resolver.getType(uri);
        metadata.put("uri", uri.toString());
        metadata.put("name", name == null || name.isEmpty() ? "Audio file" : name);
        metadata.put("mimeType", mimeType == null ? "audio/*" : mimeType);
        String artistName = readArtistName(uri);
        if (artistName != null) metadata.put("artistName", artistName);
        return metadata;
    }

    private String readArtistName(Uri uri) {
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            retriever.setDataSource(getContext(), uri);
            String artistName = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST);
            if (artistName == null || artistName.trim().isEmpty()) {
                artistName = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST);
            }
            return artistName == null || artistName.trim().isEmpty() ? null : artistName.trim();
        } catch (RuntimeException metadataError) {
            Log.w(TAG, "Could not read embedded artist metadata; continuing without it.", metadataError);
            return null;
        } finally {
            try {
                retriever.release();
            } catch (IOException | RuntimeException releaseError) {
                Log.w(TAG, "Could not release the audio metadata reader.", releaseError);
            }
        }
    }
}

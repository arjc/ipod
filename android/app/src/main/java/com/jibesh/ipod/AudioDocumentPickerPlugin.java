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
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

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

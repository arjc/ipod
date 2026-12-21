const DATABASE_NAME = "pocket-ipod-library";
const DATABASE_VERSION = 3;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = (event) => {
      const database = request.result;
      if (event.oldVersion < 1) {
        database.createObjectStore("songs", { keyPath: "id" });
        database.createObjectStore("playlists", { keyPath: "id" });
      }
      if (event.oldVersion < 2) {
        const songs = request.transaction.objectStore("songs");
        const cursorRequest = songs.openCursor();
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result;
          if (!cursor) return;
          const song = { ...cursor.value, uri: cursor.value.uri ?? null };
          delete song.file;
          cursor.update(song);
          cursor.continue();
        };
      }
      if (event.oldVersion < 3) {
        database.createObjectStore("folderExclusions", { keyPath: "uri" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function waitForTransaction(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function readAll(store) {
  return new Promise((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadLibrary() {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(["songs", "playlists", "folderExclusions"], "readonly");
    const [songs, playlists, exclusions] = await Promise.all([
      readAll(transaction.objectStore("songs")),
      readAll(transaction.objectStore("playlists")),
      readAll(transaction.objectStore("folderExclusions")),
    ]);
    return { songs, playlists, excludedFolderUris: exclusions.map(({ uri }) => uri) };
  } finally {
    database.close();
  }
}

export async function saveSongs(songs) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(["songs", "folderExclusions"], "readwrite");
    const store = transaction.objectStore("songs");
    const exclusions = transaction.objectStore("folderExclusions");
    for (const song of songs) {
      const metadata = { ...song };
      delete metadata.file;
      delete metadata.previewUrl;
      store.put({ ...metadata, uri: metadata.uri ?? null });
      if (metadata.uri) exclusions.delete(metadata.uri);
    }
    await waitForTransaction(transaction);
  } finally {
    database.close();
  }
}

export async function updateSongArtists(artistUpdates) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction("songs", "readwrite");
    const transactionComplete = waitForTransaction(transaction);
    const store = transaction.objectStore("songs");
    for (const { id, artistName } of artistUpdates) {
      const request = store.get(id);
      request.onsuccess = () => {
        if (request.result) store.put({ ...request.result, artistName });
      };
    }
    await transactionComplete;
  } finally {
    database.close();
  }
}

export async function savePlaylists(playlists) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction("playlists", "readwrite");
    const store = transaction.objectStore("playlists");
    store.clear();
    for (const playlist of playlists) store.put(playlist);
    await waitForTransaction(transaction);
  } finally {
    database.close();
  }
}

export async function removeSongAndSavePlaylists(songId, playlists, sourceUri = null) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(["songs", "playlists", "folderExclusions"], "readwrite");
    transaction.objectStore("songs").delete(songId);
    if (sourceUri) {
      transaction.objectStore("folderExclusions").put({ uri: sourceUri });
    }
    const playlistStore = transaction.objectStore("playlists");
    playlistStore.clear();
    for (const playlist of playlists) playlistStore.put(playlist);
    await waitForTransaction(transaction);
  } finally {
    database.close();
  }
}

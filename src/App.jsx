import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor, SystemBarType, SystemBars } from "@capacitor/core";
import { IPod } from "ipod-simulator/react";
import { AudioDocumentPicker } from "./audioDocumentPicker.js";
import { createNativePlaybackController } from "./nativePlaybackController.js";
import {
  isAuthorizedAudioLicense,
  MAX_AUDIO_SIZE,
  searchAuthorizedAudio,
  searchNetEaseSongs,
} from "./audioDiscovery.js";
import {
  loadLibrary,
  removeSongAndSavePlaylists,
  savePlaylists,
  saveSongs,
  updateSongArtists,
} from "./libraryStorage.js";

const AUDIO_EXTENSIONS = /\.(mp3|m4a|wav|aac|ogg|oga|opus|flac|wma)$/i;
const initializedPlayerRoots = new WeakSet();

function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function cleanSongName(name) {
  return name.replace(/\.[^.]+$/, "") || name;
}

function formatTrackDuration(durationMilliseconds) {
  const totalSeconds = Math.floor(durationMilliseconds / 1000);
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

function filterAndSortSongs(songs, query, sortOrder) {
  const searchTerm = query.trim().toLocaleLowerCase();
  const filteredSongs = songs.filter((song) =>
    `${song.name} ${song.artistName || "Unknown Artist"}`.toLocaleLowerCase().includes(searchTerm),
  );
  if (sortOrder === "library") return filteredSongs;

  const [sortBy, direction] = sortOrder.split("-");
  const multiplier = direction === "desc" ? -1 : 1;
  return filteredSongs.sort((first, second) => {
    const firstValue = sortBy === "artist" ? first.artistName || "Unknown Artist" : first.name;
    const secondValue = sortBy === "artist" ? second.artistName || "Unknown Artist" : second.name;
    return multiplier * firstValue.localeCompare(secondValue, undefined, { sensitivity: "base" });
  });
}

export default function App() {
  const [songs, setSongs] = useState([]);
  const [playlists, setPlaylists] = useState([]);
  const [musicFolder, setMusicFolder] = useState(null);
  const [libraryLoaded, setLibraryLoaded] = useState(false);
  const [isScanningFolder, setIsScanningFolder] = useState(false);
  const [screen, setScreen] = useState("player");
  const [selectedPlaylistId, setSelectedPlaylistId] = useState(null);
  const [playlistReturnScreen, setPlaylistReturnScreen] = useState("manage");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [playlistName, setPlaylistName] = useState("");
  const [playlistNameDraft, setPlaylistNameDraft] = useState("");
  const [allSongsSearch, setAllSongsSearch] = useState("");
  const [playlistSongsSearch, setPlaylistSongsSearch] = useState("");
  const [songSortOrder, setSongSortOrder] = useState("library");
  const [downloadMoreOpen, setDownloadMoreOpen] = useState(false);
  const [audioSearchProvider, setAudioSearchProvider] = useState("netease");
  const [audioSearchTerm, setAudioSearchTerm] = useState("");
  const [audioSearchResults, setAudioSearchResults] = useState([]);
  const [isSearchingAudio, setIsSearchingAudio] = useState(false);
  const [downloadingAudioId, setDownloadingAudioId] = useState(null);
  const [audioSearchError, setAudioSearchError] = useState("");
  const [currentSongId, setCurrentSongId] = useState(null);
  const [addSongDialogOpen, setAddSongDialogOpen] = useState(false);
  const [dialogSongId, setDialogSongId] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [nativePlayback] = useState(() => createNativePlaybackController(
    (playbackError) => setError(`Could not play audio: ${playbackError.message}`),
  ));
  const songsByName = useMemo(() => {
    const indexedSongs = new Map();
    songs.forEach((song) => {
      if (!indexedSongs.has(song.name)) indexedSongs.set(song.name, song);
    });
    return indexedSongs;
  }, [songs]);
  const audioFileInputRef = useRef(null);
  const playerRef = useRef(null);
  const songsRef = useRef([]);
  const excludedFolderUrisRef = useRef(new Set());
  const songUrlsRef = useRef(new Map());
  const musicFolderRef = useRef(null);
  const folderScanPromiseRef = useRef(null);
  const playlistsRef = useRef([]);
  const playlistWriteQueueRef = useRef(Promise.resolve());
  const swipeStartRef = useRef(null);

  useEffect(() => nativePlayback.setSongs(songs), [nativePlayback, songs]);

  useEffect(() => {
    if (Capacitor.getPlatform() !== "android") return undefined;
    nativePlayback.connect();
    return () => nativePlayback.disconnect();
  }, [nativePlayback]);

  const handlePlayerReady = useCallback((player) => {
    if (Capacitor.getPlatform() === "android") {
      player.playback = nativePlayback;
    }
    const shadowRoot = player.shadowRoot;
    if (!shadowRoot || initializedPlayerRoots.has(shadowRoot)) return;
    initializedPlayerRoots.add(shadowRoot);

    const style = document.createElement("style");
    style.textContent = `
      :host, *, *::before, *::after {
        -webkit-tap-highlight-color: transparent !important;
      }
    `;
    shadowRoot.prepend(style);
  }, [nativePlayback]);

  useEffect(() => {
    let active = true;
    const songUrls = songUrlsRef.current;
    loadLibrary()
      .then(({ songs: storedSongs, playlists: storedPlaylists, excludedFolderUris }) => {
        if (!active) return;
        const hydratedSongs = storedSongs.map((song) => ({
          ...song,
          previewUrl: song.uri ? Capacitor.convertFileSrc(song.uri) : "about:blank",
        }));
        songsRef.current = hydratedSongs;
        excludedFolderUrisRef.current = new Set(excludedFolderUris);
        playlistsRef.current = storedPlaylists;
        setSongs(hydratedSongs);
        setPlaylists(storedPlaylists);
        setLibraryLoaded(true);

        if (Capacitor.getPlatform() === "android") {
          const songsMissingArtist = storedSongs.filter((song) =>
            song.uri && (!song.artistName || song.artistName === "Unknown Artist"),
          );
          Promise.all(songsMissingArtist.map(async (song) => {
            try {
              const { artistName } = await AudioDocumentPicker.getAudioMetadata({ uri: song.uri });
              return typeof artistName === "string" && artistName.trim()
                ? { id: song.id, artistName: artistName.trim() }
                : null;
            } catch (metadataError) {
              console.warn(`Could not read artist metadata for "${song.name}".`, metadataError);
              return null;
            }
          })).then(async (results) => {
            const artistUpdates = results.filter(Boolean);
            if (!active || !artistUpdates.length) return;
            await updateSongArtists(artistUpdates);
            if (!active) return;
            const artistNames = new Map(artistUpdates.map(({ id, artistName }) => [id, artistName]));
            setSongs((currentSongs) => {
              const nextSongs = currentSongs.map((song) =>
                artistNames.has(song.id) ? { ...song, artistName: artistNames.get(song.id) } : song,
              );
              songsRef.current = nextSongs;
              return nextSongs;
            });
          }).catch((metadataError) => {
            if (active) setError(`Could not save song artist metadata: ${metadataError.message}`);
          });
        }
      })
      .catch((loadError) => {
        if (active) setError(`Could not load your library: ${loadError.message}`);
      });

    return () => {
      active = false;
      songUrls.forEach((url) => URL.revokeObjectURL(url));
      songUrls.clear();
    };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;

    const hideStatusBar = () => {
      SystemBars.hide({ bar: SystemBarType.StatusBar }).catch((statusBarError) => {
        setError(`Could not hide the status bar: ${statusBarError.message}`);
      });
    };
    hideStatusBar();
    document.addEventListener("visibilitychange", hideStatusBar);
    return () => document.removeEventListener("visibilitychange", hideStatusBar);
  }, []);

  useEffect(() => {
    if (screen !== "player") return undefined;

    const timer = window.setInterval(() => {
      const title = playerRef.current?.shadowRoot
        ?.querySelector('[data-testid="now-playing-song-title"]')
        ?.textContent?.trim();
      if (!title) return;
      const currentSong = songsByName.get(title);
      if (currentSong) {
        setCurrentSongId((currentId) => currentId === currentSong.id ? currentId : currentSong.id);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [screen, songsByName]);

  const persistPlaylistSnapshot = (nextPlaylists, writeOperation) => {
    playlistsRef.current = nextPlaylists;
    setPlaylists(nextPlaylists);
    const write = playlistWriteQueueRef.current
      .catch(() => {})
      .then(() => writeOperation ? writeOperation() : savePlaylists(nextPlaylists));
    playlistWriteQueueRef.current = write;
    return write;
  };

  const addSongRecords = useCallback(async (records, temporaryFiles = [], showMessage = true) => {
    const knownUris = new Set(songsRef.current.map((song) => song.uri).filter(Boolean));
    const uniqueEntries = [];
    records.forEach((record, index) => {
      if (record.uri && knownUris.has(record.uri)) return;
      if (record.uri) knownUris.add(record.uri);
      uniqueEntries.push({ record, index });
    });
    if (!uniqueEntries.length) return [];

    const newRecords = uniqueEntries.map(({ record }) => record);
    try {
      await saveSongs(newRecords);
      newRecords.forEach((record) => {
        if (record.uri) excludedFolderUrisRef.current.delete(record.uri);
      });
      const hydratedSongs = uniqueEntries.map(({ record, index }) => {
        const file = temporaryFiles[index];
        const previewUrl = record.uri
          ? Capacitor.convertFileSrc(record.uri)
          : file ? URL.createObjectURL(file) : "about:blank";
        if (!record.uri && file) songUrlsRef.current.set(record.id, previewUrl);
        return { ...record, previewUrl };
      });
      songsRef.current = [...songsRef.current, ...hydratedSongs];
      setSongs(songsRef.current);
      setError("");
      if (showMessage) {
        setMessage(hydratedSongs.length === 1 ? "Song added" : `${hydratedSongs.length} songs added`);
      }
      return hydratedSongs;
    } catch (saveError) {
      setError(`Could not add the selected songs: ${saveError.message}`);
      return null;
    }
  }, []);

  const addSongs = async () => {
    setMessage("");
    setError("");
    if (Capacitor.getPlatform() === "android") {
      try {
        const { files } = await AudioDocumentPicker.pickAudioFiles();
        const acceptedFiles = files.filter((file) =>
          file.mimeType?.startsWith("audio/") || AUDIO_EXTENSIONS.test(file.name),
        );
        if (!acceptedFiles.length) {
          if (files.length) setError("Choose an audio file such as MP3, M4A, WAV, OGG, or FLAC.");
          return;
        }
        const records = acceptedFiles.map((file) => ({
          id: makeId(),
          name: cleanSongName(file.name),
          artistName: file.artistName?.trim() || "Unknown Artist",
          uri: file.uri,
          mimeType: file.mimeType,
          size: file.size,
        }));
        await addSongRecords(records);
      } catch (pickerError) {
        setError(`Could not import audio: ${pickerError.message}`);
      }
      return;
    }
    audioFileInputRef.current?.click();
  };

  const handleBrowserFileSelection = async (event) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    const acceptedFiles = files.filter((file) =>
      file.type.startsWith("audio/") || AUDIO_EXTENSIONS.test(file.name),
    );
    if (!acceptedFiles.length) {
      setError("Choose an audio file such as MP3, M4A, WAV, OGG, or FLAC.");
      return;
    }
    const records = acceptedFiles.map((file) => ({
      id: makeId(),
      name: cleanSongName(file.name),
      artistName: "Unknown Artist",
      uri: null,
      mimeType: file.type,
      size: file.size,
    }));
    await addSongRecords(records, acceptedFiles);
  };

  const searchForAudio = async (event) => {
    event.preventDefault();
    if (!audioSearchTerm.trim()) return;
    setAudioSearchError("");
    setAudioSearchResults([]);
    setIsSearchingAudio(true);
    try {
      const results = audioSearchProvider === "netease"
        ? await searchNetEaseSongs(audioSearchTerm)
        : await searchAuthorizedAudio(audioSearchTerm);
      setAudioSearchResults(results);
    } catch (searchError) {
      const providerName = audioSearchProvider === "netease" ? "NetEaseDL" : "Wikimedia Commons";
      setAudioSearchError(`Could not search ${providerName}: ${searchError.message}`);
    } finally {
      setIsSearchingAudio(false);
    }
  };

  const downloadAudio = async (audio) => {
    if (songsRef.current.some((song) => song.sourceUrl === audio.sourceUrl)) {
      setMessage("This audio is already in your library");
      return;
    }
    if (!isAuthorizedAudioLicense(audio.licenseName)) {
      setError("This audio does not have a supported reuse license.");
      return;
    }
    if (Capacitor.getPlatform() === "android" && !musicFolder?.uri) {
      setError("Choose a music folder in Manage songs before downloading audio.");
      return;
    }

    setDownloadingAudioId(audio.id);
    setError("");
    setMessage("");
    try {
      let uri = null;
      let file = null;
      let size = audio.size;
      if (Capacitor.getPlatform() === "android") {
        const downloaded = await AudioDocumentPicker.downloadAuthorizedAudio({
          url: audio.downloadUrl,
          fileName: audio.fileName,
          mimeType: audio.mimeType,
          licenseName: audio.licenseName,
          sourceUrl: audio.sourceUrl,
        });
        uri = downloaded.uri;
        size = downloaded.size;
      } else {
        const response = await fetch(audio.downloadUrl);
        if (!response.ok) throw new Error(`Audio download failed (${response.status}).`);
        const blob = await response.blob();
        if (blob.size > MAX_AUDIO_SIZE) throw new Error("This audio file exceeds the 250 MB download limit.");
        if (!blob.size) throw new Error("The audio source returned an empty file.");
        file = new File([blob], audio.fileName, { type: audio.mimeType || blob.type });
        size = file.size;
        const objectUrl = URL.createObjectURL(file);
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = audio.fileName;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      }

      const record = {
        id: makeId(),
        name: audio.title,
        artistName: audio.artistName,
        uri,
        mimeType: audio.mimeType,
        size,
        format: audio.format,
        quality: audio.quality,
        source: "Wikimedia Commons",
        sourceUrl: audio.sourceUrl,
        licenseName: audio.licenseName,
        licenseUrl: audio.licenseUrl,
      };
      if (uri) {
        await scanMusicFolder(musicFolder);
        const scannedSong = songsRef.current.find((song) => song.uri === uri);
        if (scannedSong) {
          const integratedSong = { ...scannedSong, ...record, id: scannedSong.id };
          await saveSongs([integratedSong]);
          songsRef.current = songsRef.current.map((song) =>
            song.id === integratedSong.id ? { ...integratedSong, previewUrl: song.previewUrl } : song,
          );
          setSongs(songsRef.current);
          setMessage(`Added "${audio.title}" (${audio.format}) to your library`);
          return;
        }
      }
      const addedSongs = await addSongRecords([record], file ? [file] : [], false);
      if (addedSongs?.length) {
        setMessage(`Added "${audio.title}" (${audio.format}) to your library`);
      } else if (addedSongs) {
        setMessage("This audio is already in your library");
      }
    } catch (downloadError) {
      setError(`Could not download "${audio.title}": ${downloadError.message}`);
    } finally {
      setDownloadingAudioId(null);
    }
  };

  const scanMusicFolder = useCallback(async (folder, reportResults = false) => {
    if (!folder?.uri) return [];
    if (folderScanPromiseRef.current) return folderScanPromiseRef.current;

    setIsScanningFolder(true);
    const scanPromise = (async () => {
      const { files = [] } = await AudioDocumentPicker.scanMusicFolder();
      const records = files
        .filter((file) => file.uri
          && !excludedFolderUrisRef.current.has(file.uri)
          && (file.mimeType?.startsWith("audio/") || AUDIO_EXTENSIONS.test(file.name)))
        .map((file) => ({
          id: makeId(),
          name: cleanSongName(file.name),
          artistName: "Unknown Artist",
          uri: file.uri,
          mimeType: file.mimeType,
          size: file.size,
        }));
      const addedSongs = await addSongRecords(records, [], false);
      if (!addedSongs) return [];

      if (addedSongs.length) {
        const artistUpdates = (await Promise.all(addedSongs.map(async (song) => {
          try {
            const { artistName } = await AudioDocumentPicker.getAudioMetadata({ uri: song.uri });
            return typeof artistName === "string" && artistName.trim()
              ? { id: song.id, artistName: artistName.trim() }
              : null;
          } catch (metadataError) {
            console.warn(`Could not read artist metadata for "${song.name}".`, metadataError);
            return null;
          }
        }))).filter(Boolean);

        if (artistUpdates.length) {
          try {
            await updateSongArtists(artistUpdates);
            const artistNames = new Map(artistUpdates.map(({ id, artistName }) => [id, artistName]));
            setSongs((currentSongs) => {
              const nextSongs = currentSongs.map((song) =>
                artistNames.has(song.id) ? { ...song, artistName: artistNames.get(song.id) } : song,
              );
              songsRef.current = nextSongs;
              return nextSongs;
            });
          } catch (metadataSaveError) {
            setError(`Could not save scanned song artist metadata: ${metadataSaveError.message}`);
          }
        }
      }

      if (reportResults) {
        setMessage(addedSongs.length
          ? `${addedSongs.length} ${addedSongs.length === 1 ? "song" : "songs"} found in ${folder.name}`
          : "Music folder is up to date");
      }
      return addedSongs;
    })();

    folderScanPromiseRef.current = scanPromise;
    try {
      return await scanPromise;
    } catch (scanError) {
      setError(`Could not scan the music folder: ${scanError.message}`);
      return [];
    } finally {
      if (folderScanPromiseRef.current === scanPromise) folderScanPromiseRef.current = null;
      setIsScanningFolder(false);
    }
  }, [addSongRecords]);

  const chooseMusicFolder = async () => {
    setError("");
    setMessage("");
    try {
      const { folder, cancelled } = await AudioDocumentPicker.pickMusicFolder();
      if (cancelled || !folder) return;
      musicFolderRef.current = folder;
      setMusicFolder(folder);
      await scanMusicFolder(folder, true);
    } catch (folderError) {
      setError(`Could not select the music folder: ${folderError.message}`);
    }
  };

  useEffect(() => {
    if (!libraryLoaded || Capacitor.getPlatform() !== "android") return undefined;
    let active = true;
    AudioDocumentPicker.getMusicFolder()
      .then(({ folder }) => {
        if (!active || !folder) return;
        musicFolderRef.current = folder;
        setMusicFolder(folder);
        return scanMusicFolder(folder);
      })
      .catch((folderError) => {
        if (active) setError(`Could not load the saved music folder: ${folderError.message}`);
      });
    return () => {
      active = false;
    };
  }, [libraryLoaded, scanMusicFolder]);

  useEffect(() => {
    if (!libraryLoaded || Capacitor.getPlatform() !== "android") return undefined;
    let active = true;
    let folderListener;
    AudioDocumentPicker.addListener("musicFolderChanged", () => {
      if (musicFolderRef.current) scanMusicFolder(musicFolderRef.current);
    }).then((listener) => {
      if (active) folderListener = listener;
      else listener.remove();
    }).catch((listenerError) => {
      if (active) setError(`Could not watch the music folder: ${listenerError.message}`);
    });
    return () => {
      active = false;
      folderListener?.remove();
    };
  }, [libraryLoaded, scanMusicFolder]);

  useEffect(() => {
    if (!libraryLoaded || !musicFolder || Capacitor.getPlatform() !== "android") return undefined;
    const scanWhenVisible = () => {
      if (document.visibilityState === "visible") scanMusicFolder(musicFolder);
    };
    document.addEventListener("visibilitychange", scanWhenVisible);
    window.addEventListener("focus", scanWhenVisible);
    const interval = window.setInterval(scanWhenVisible, 120000);
    return () => {
      document.removeEventListener("visibilitychange", scanWhenVisible);
      window.removeEventListener("focus", scanWhenVisible);
      window.clearInterval(interval);
    };
  }, [libraryLoaded, musicFolder, scanMusicFolder]);

  const createPlaylist = async (event) => {
    event.preventDefault();
    const name = playlistName.trim();
    if (!name) return;
    const playlist = { id: makeId(), name, songIds: [] };
    try {
      await persistPlaylistSnapshot([...playlistsRef.current, playlist]);
      setPlaylistName("");
      setPlaylistReturnScreen(screen);
      setSelectedPlaylistId(playlist.id);
      setPlaylistNameDraft(name);
      setScreen("playlist");
      setError("");
    } catch (saveError) {
      setError(`Could not save the playlist: ${saveError.message}`);
    }
  };

  const togglePlaylistSong = async (playlistId, songId) => {
    const nextPlaylists = playlistsRef.current.map((playlist) => {
      if (playlist.id !== playlistId) return playlist;
      const containsSong = playlist.songIds.includes(songId);
      return {
        ...playlist,
        songIds: containsSong
          ? playlist.songIds.filter((id) => id !== songId)
          : [...playlist.songIds, songId],
      };
    });
    try {
      await persistPlaylistSnapshot(nextPlaylists);
      setError("");
    } catch (saveError) {
      setError(`Could not update the playlist: ${saveError.message}`);
    }
  };

  const renamePlaylist = async (event) => {
    event.preventDefault();
    const name = playlistNameDraft.trim();
    if (!name || !selectedPlaylistId) return;
    const nextPlaylists = playlistsRef.current.map((playlist) =>
      playlist.id === selectedPlaylistId ? { ...playlist, name } : playlist,
    );
    try {
      await persistPlaylistSnapshot(nextPlaylists);
      setMessage("Playlist renamed");
      setError("");
    } catch (saveError) {
      setError(`Could not rename the playlist: ${saveError.message}`);
    }
  };

  const deletePlaylist = async (playlistId) => {
    const nextPlaylists = playlistsRef.current.filter((playlist) => playlist.id !== playlistId);
    try {
      await persistPlaylistSnapshot(nextPlaylists);
      setSelectedPlaylistId(null);
      setScreen("playlists");
      setMessage("Playlist deleted");
      setError("");
    } catch (saveError) {
      setError(`Could not delete the playlist: ${saveError.message}`);
    }
  };

  const removeSong = async (songId) => {
    const song = songs.find((item) => item.id === songId);
    if (!song) return;
    const nextPlaylists = playlistsRef.current.map((playlist) => ({
      ...playlist,
      songIds: playlist.songIds.filter((id) => id !== songId),
    }));
    try {
      await persistPlaylistSnapshot(nextPlaylists, () =>
        removeSongAndSavePlaylists(songId, nextPlaylists, song.uri),
      );
      if (song.uri) excludedFolderUrisRef.current.add(song.uri);
      songsRef.current = songsRef.current.filter((item) => item.id !== songId);
      setSongs(songsRef.current);
      const temporaryUrl = songUrlsRef.current.get(songId);
      if (temporaryUrl) {
        URL.revokeObjectURL(temporaryUrl);
        songUrlsRef.current.delete(songId);
      }
      if (song.id === currentSongId) setCurrentSongId(null);

      if (
        song.uri &&
        Capacitor.getPlatform() === "android" &&
        !songs.some((item) => item.id !== songId && item.uri === song.uri)
      ) {
        try {
          await AudioDocumentPicker.releaseAudioPermission({ uri: song.uri });
        } catch (releaseError) {
          setError(`Song removed, but Android could not release its file access: ${releaseError.message}`);
          return;
        }
      }
      setMessage("Song removed");
      setError("");
    } catch (saveError) {
      setError(`Could not remove the song: ${saveError.message}`);
    }
  };

  const addSongToPlaylist = async (playlistId, songId) => {
    const playlist = playlistsRef.current.find((item) => item.id === playlistId);
    if (!playlist || playlist.songIds.includes(songId)) return;
    const nextPlaylists = playlistsRef.current.map((item) =>
      item.id === playlistId ? { ...item, songIds: [...item.songIds, songId] } : item,
    );
    try {
      await persistPlaylistSnapshot(nextPlaylists);
      setAddSongDialogOpen(false);
      setMessage("Added to playlist");
      setError("");
    } catch (saveError) {
      setError(`Could not add the song to the playlist: ${saveError.message}`);
    }
  };

  const openPlaylist = (playlist) => {
    setPlaylistReturnScreen(screen);
    setSelectedPlaylistId(playlist.id);
    setPlaylistNameDraft(playlist.name);
    setScreen("playlist");
  };

  const openDrawer = () => setDrawerOpen(true);
  const closeDrawer = () => setDrawerOpen(false);
  const openManager = (nextScreen = "manage") => {
    setScreen(nextScreen);
    setDrawerOpen(false);
    setMessage("");
  };
  const eventStartedOnPlayer = (event) => {
    const path = event.nativeEvent.composedPath?.() ?? [];
    return path.includes(playerRef.current) || Boolean(playerRef.current?.contains(event.target));
  };

  const beginSwipe = (event) => {
    const canStartSwipe = drawerOpen || event.clientX <= 26;
    const canLongPress = screen === "player" && !drawerOpen;
    if (!canStartSwipe && !canLongPress) return;
    if (eventStartedOnPlayer(event)) return;
    const start = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      longPressTriggered: false,
      longPressTimer: null,
    };
    swipeStartRef.current = start;
    if (screen === "player" && !drawerOpen) {
      start.longPressTimer = window.setTimeout(() => {
        if (swipeStartRef.current !== start) return;
        start.longPressTimer = null;
        start.longPressTriggered = true;
        openDrawer();
      }, 600);
    }
  };

  const moveSwipe = (event) => {
    const start = swipeStartRef.current;
    if (!start || start.pointerId !== event.pointerId || start.longPressTimer === null) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) {
      window.clearTimeout(start.longPressTimer);
      start.longPressTimer = null;
    }
  };

  const endSwipe = (event) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || start.pointerId !== event.pointerId) return;
    if (start.longPressTimer !== null) window.clearTimeout(start.longPressTimer);
    if (start.longPressTriggered) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
    if (dx > 0 && start.x <= 26) openDrawer();
    if (dx < 0 && drawerOpen) closeDrawer();
  };

  const cancelSwipe = () => {
    const start = swipeStartRef.current;
    if (start && start.longPressTimer !== null) window.clearTimeout(start.longPressTimer);
    swipeStartRef.current = null;
  };

  const preventBackgroundContextMenu = (event) => {
    if (
      screen === "player" &&
      !eventStartedOnPlayer(event)
    ) {
      event.preventDefault();
    }
  };

  const songsForIPod = useMemo(() => songs.map(({ id, name, artistName, previewUrl }) => ({
    id,
    name,
    artistName,
    previewUrl,
  })), [songs]);
  const selectedPlaylist = playlists.find((playlist) => playlist.id === selectedPlaylistId);
  const currentSong = songs.find((song) => song.id === currentSongId);
  const visibleAllSongs = useMemo(
    () => filterAndSortSongs(songs, allSongsSearch, songSortOrder),
    [songs, allSongsSearch, songSortOrder],
  );
  const visiblePlaylistSongs = useMemo(
    () => filterAndSortSongs(songs, playlistSongsSearch, songSortOrder),
    [songs, playlistSongsSearch, songSortOrder],
  );
  const visiblePlaylistSongIds = useMemo(
    () => visiblePlaylistSongs.map((song) => song.id),
    [visiblePlaylistSongs],
  );
  const allVisibleSongsSelected = useMemo(
    () => visiblePlaylistSongIds.length > 0
      && visiblePlaylistSongIds.every((songId) => selectedPlaylist?.songIds.includes(songId)),
    [selectedPlaylist, visiblePlaylistSongIds],
  );

  const toggleVisiblePlaylistSongs = async () => {
    if (!selectedPlaylist || !visiblePlaylistSongIds.length) return;
    const visibleSongIds = new Set(visiblePlaylistSongIds);
    const nextSongIds = allVisibleSongsSelected
      ? selectedPlaylist.songIds.filter((songId) => !visibleSongIds.has(songId))
      : [...new Set([...selectedPlaylist.songIds, ...visiblePlaylistSongIds])];
    const nextPlaylists = playlistsRef.current.map((playlist) =>
      playlist.id === selectedPlaylist.id ? { ...playlist, songIds: nextSongIds } : playlist,
    );
    try {
      await persistPlaylistSnapshot(nextPlaylists);
      setError("");
    } catch (saveError) {
      setError(`Could not update the playlist: ${saveError.message}`);
    }
  };

  const openAddSongDialog = () => {
    setDialogSongId(currentSong?.id ?? null);
    setAddSongDialogOpen(true);
    setDrawerOpen(false);
  };

  const returnFromManager = () => {
    if (screen === "manage") {
      setScreen("player");
      return;
    }
    if (screen === "playlist") {
      setScreen(playlistReturnScreen);
      return;
    }
    setSelectedPlaylistId(null);
    setScreen("manage");
  };

  const backLabel = screen === "manage" ? "Back to player" : "Back to music management";

  return (
    <main
      className="app-shell"
      onPointerDownCapture={beginSwipe}
      onPointerMoveCapture={moveSwipe}
      onPointerUpCapture={endSwipe}
      onPointerCancelCapture={cancelSwipe}
      onContextMenuCapture={preventBackgroundContextMenu}
    >
      <input
        ref={audioFileInputRef}
        className="visually-hidden"
        type="file"
        accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg,.opus,.flac,.wma"
        multiple
        onChange={handleBrowserFileSelection}
        aria-label="Select audio files"
      />

      <section
        className={`player-stage ${screen !== "player" ? "player-stage-hidden" : ""}`}
        aria-hidden={screen !== "player"}
      >
        <IPod
          ref={playerRef}
          onReady={handlePlayerReady}
          songs={songsForIPod}
          playlists={playlists}
          playback={Capacitor.getPlatform() === "android" ? nativePlayback : undefined}
          backlit
          onError={(playerError) => setError(`The iPod could not load: ${playerError.message}`)}
        />
      </section>

      {screen !== "player" && (
        <section className="manager-screen">
          <header className="manager-header">
            <button className="icon-button" aria-label={backLabel} onClick={returnFromManager}>
              <span aria-hidden="true">‹</span>
            </button>
            <h1>
              {screen === "manage" && "Manage songs"}
              {screen === "songs" && "All songs"}
              {screen === "playlists" && "Playlists"}
              {screen === "playlist" && (selectedPlaylist?.name ?? "Playlist")}
            </h1>
            {(screen === "manage" || screen === "songs") && (
              <button className="icon-button add-button" aria-label="Add songs" onClick={addSongs}>＋</button>
            )}
          </header>

          {screen === "manage" && (
            <div className="manager-content">
              {Capacitor.getPlatform() === "android" && (
                <section className="manager-section music-folder-section">
                  <SectionHeading title="Music folder" />
                  <p className="music-folder-copy">
                    Automatically add songs from a folder. Jiplash checks it when opened, watches for file changes, and periodically while active.
                  </p>
                  {musicFolder && <p className="music-folder-name">{musicFolder.name}</p>}
                  <button className="wide-action" onClick={chooseMusicFolder}>
                    {musicFolder ? "Change music folder" : "Choose music folder"}
                  </button>
                  {musicFolder && (
                    <button
                      className="folder-scan-action"
                      onClick={() => scanMusicFolder(musicFolder, true)}
                      disabled={isScanningFolder}
                    >
                      {isScanningFolder ? "Scanning folder..." : "Scan now"}
                    </button>
                  )}
                </section>
              )}

              <section className="manager-section">
                <SectionHeading title="Audio discovery" />
                <p className="music-folder-copy">
                  Search NetEase Cloud Music songs or find openly licensed audio for download.
                </p>
                <button
                  className="folder-scan-action"
                  aria-expanded={downloadMoreOpen}
                  onClick={() => setDownloadMoreOpen((open) => !open)}
                >
                  {downloadMoreOpen ? "Close audio discovery" : "Download More Songs"}
                </button>
                {downloadMoreOpen && (
                  <div className="audio-discovery">
                    <div className="audio-source-tabs" role="group" aria-label="Audio search source">
                      <button
                        type="button"
                        aria-pressed={audioSearchProvider === "netease"}
                        disabled={isSearchingAudio}
                        onClick={() => {
                          setAudioSearchProvider("netease");
                          setAudioSearchResults([]);
                          setAudioSearchError("");
                        }}
                      >
                        NetEaseDL search
                      </button>
                      <button
                        type="button"
                        aria-pressed={audioSearchProvider === "commons"}
                        disabled={isSearchingAudio}
                        onClick={() => {
                          setAudioSearchProvider("commons");
                          setAudioSearchResults([]);
                          setAudioSearchError("");
                        }}
                      >
                        Open-license downloads
                      </button>
                    </div>
                    <form className="audio-search-form" onSubmit={searchForAudio}>
                      <input
                        type="search"
                        value={audioSearchTerm}
                        onChange={(event) => setAudioSearchTerm(event.target.value)}
                        aria-label="Search audio"
                        placeholder={audioSearchProvider === "netease"
                          ? "Search songs on NetEase Cloud Music"
                          : "Search sounds, datasets, or field recordings"}
                      />
                      <button type="submit" disabled={isSearchingAudio || !audioSearchTerm.trim()}>
                        {isSearchingAudio ? "Searching…" : "Search"}
                      </button>
                    </form>
                    {audioSearchError && <p className="audio-discovery-error" role="alert">{audioSearchError}</p>}
                    {audioSearchResults.length > 0 && (
                      <>
                      <p className="audio-result-count">
                        {audioSearchResults.length} {audioSearchResults.length === 1 ? "song" : "songs"} found
                      </p>
                      <ul className="audio-discovery-results">
                        {audioSearchResults.map((audio) => (
                          <li key={audio.id}>
                            <div className="audio-discovery-copy">
                              <strong>{audio.title}</strong>
                              {audioSearchProvider === "netease" ? (
                                <>
                                  <small>{audio.artistName} · {audio.albumName}</small>
                                  <small>{formatTrackDuration(audio.duration)}</small>
                                  <a href={audio.sourceUrl} target="_blank" rel="noreferrer">Open song on NetEase Cloud Music</a>
                                </>
                              ) : (
                                <>
                                  <small>{audio.artistName} · {audio.format} · {audio.quality}</small>
                                  <small>
                                    {audio.licenseName}
                                    {audio.size ? ` · ${(audio.size / (1024 * 1024)).toFixed(1)} MB` : ""}
                                  </small>
                                  <a href={audio.sourceUrl} target="_blank" rel="noreferrer">View source and attribution</a>
                                </>
                              )}
                            </div>
                            {audioSearchProvider === "commons" && (
                              <button
                                className="audio-download-button"
                                onClick={() => downloadAudio(audio)}
                                disabled={downloadingAudioId !== null}
                                aria-label={`Download ${audio.title}`}
                              >
                                {downloadingAudioId === audio.id ? "…" : "↓"}
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                      </>
                    )}
                    {!isSearchingAudio && audioSearchTerm.trim() && !audioSearchError && audioSearchResults.length === 0 && (
                      <p className="empty-section">
                        {audioSearchProvider === "netease"
                          ? "No songs found. Try another search."
                          : "No openly licensed audio files found. Try another search."}
                      </p>
                    )}
                    <p className="audio-discovery-note">
                      {audioSearchProvider === "netease"
                        ? "Search results show song metadata only. A NetEaseDL listing does not confirm download or reuse rights."
                        : "FLAC files are listed first when available. Verify each license and attribution requirements before reuse."}
                      {audioSearchProvider === "commons" && Capacitor.getPlatform() !== "android"
                        && " Browser downloads are saved through your browser; re-import them after restarting the app."}
                    </p>
                  </div>
                )}
              </section>

              <section className="manager-section">
                <SectionHeading
                  title="All songs"
                  action="See all"
                  onAction={() => setScreen("songs")}
                />
                {songs.length ? (
                  <ul className="compact-list">
                    {songs.slice(0, 3).map((song) => (
                      <SongRow key={song.id} song={song} onRemove={removeSong} compact />
                    ))}
                  </ul>
                ) : (
                  <EmptySection text="Your imported songs will appear here." />
                )}
              </section>

              <section className="manager-section">
                <SectionHeading
                  title="Playlists"
                  action="See all"
                  onAction={() => setScreen("playlists")}
                />
                {playlists.length ? (
                  <ul className="compact-list playlist-cards">
                    {playlists.slice(0, 3).map((playlist) => (
                      <li key={playlist.id}>
                        <button className="playlist-card" onClick={() => openPlaylist(playlist)}>
                          <span className="playlist-cover" aria-hidden="true">♫</span>
                          <span className="playlist-card-copy">
                            <strong>{playlist.name}</strong>
                            <small>{playlist.songIds.length} {playlist.songIds.length === 1 ? "song" : "songs"}</small>
                          </span>
                          <span className="row-chevron" aria-hidden="true">›</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptySection text="Create playlists and choose any combination of your songs." />
                )}
                <form className="create-playlist-form" onSubmit={createPlaylist}>
                  <input
                    value={playlistName}
                    onChange={(event) => setPlaylistName(event.target.value)}
                    aria-label="New playlist name"
                    placeholder="New playlist name"
                    maxLength={60}
                  />
                  <button type="submit" disabled={!playlistName.trim()}>Create</button>
                </form>
              </section>
            </div>
          )}

          {screen === "songs" && (
            <div className="manager-content">
              <SectionHeading title={`${visibleAllSongs.length} ${visibleAllSongs.length === 1 ? "song" : "songs"}`} />
              <SongListControls
                search={allSongsSearch}
                onSearchChange={setAllSongsSearch}
                sortOrder={songSortOrder}
                onSortChange={setSongSortOrder}
                searchLabel="Search all songs"
              />
              {visibleAllSongs.length ? (
                <ul className="full-list">
                  {visibleAllSongs.map((song) => <SongRow key={song.id} song={song} onRemove={removeSong} />)}
                </ul>
              ) : songs.length ? (
                <EmptySection text="No songs match your search." />
              ) : (
                <EmptySection text="No songs yet. Add music from your device." />
              )}
              <button className="wide-action" onClick={addSongs}>＋ Add songs</button>
            </div>
          )}

          {screen === "playlists" && (
            <div className="manager-content">
              <SectionHeading title={`${playlists.length} ${playlists.length === 1 ? "playlist" : "playlists"}`} />
              {playlists.length ? (
                <ul className="full-list playlist-cards">
                  {playlists.map((playlist) => (
                    <li className="playlist-card-row" key={playlist.id}>
                      <button className="playlist-card" onClick={() => openPlaylist(playlist)}>
                        <span className="playlist-cover" aria-hidden="true">♫</span>
                        <span className="playlist-card-copy">
                          <strong>{playlist.name}</strong>
                          <small>{playlist.songIds.length} {playlist.songIds.length === 1 ? "song" : "songs"}</small>
                        </span>
                        <span className="row-chevron" aria-hidden="true">›</span>
                      </button>
                      <button
                        className="playlist-delete-button"
                        aria-label={`Delete ${playlist.name}`}
                        onClick={() => deletePlaylist(playlist.id)}
                      >
                        Delete
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptySection text="You have no playlists yet." />
              )}
              <form className="create-playlist-form" onSubmit={createPlaylist}>
                <input
                  value={playlistName}
                  onChange={(event) => setPlaylistName(event.target.value)}
                  aria-label="New playlist name"
                  placeholder="New playlist name"
                  maxLength={60}
                />
                <button type="submit" disabled={!playlistName.trim()}>Create</button>
              </form>
            </div>
          )}

          {screen === "playlist" && selectedPlaylist && (
            <div className="manager-content playlist-detail">
              <form className="rename-playlist-form" onSubmit={renamePlaylist}>
                <label htmlFor="playlist-name">Playlist name</label>
                <div>
                  <input
                    id="playlist-name"
                    value={playlistNameDraft}
                    onChange={(event) => setPlaylistNameDraft(event.target.value)}
                    maxLength={60}
                  />
                  <button type="submit" disabled={!playlistNameDraft.trim()}>Save</button>
                </div>
              </form>
              <SectionHeading title="Songs in this playlist" />
              <SongListControls
                search={playlistSongsSearch}
                onSearchChange={setPlaylistSongsSearch}
                sortOrder={songSortOrder}
                onSortChange={setSongSortOrder}
                searchLabel="Search playlist songs"
              />
              {visiblePlaylistSongs.length > 0 && (
                <div className="playlist-bulk-actions">
                  <button type="button" onClick={toggleVisiblePlaylistSongs}>
                    {allVisibleSongsSelected ? "Deselect all" : "Select all"}
                  </button>
                </div>
              )}
              {visiblePlaylistSongs.length ? (
                <ul className="playlist-members">
                  {visiblePlaylistSongs.map((song) => (
                    <li key={song.id}>
                      <label className="playlist-member">
                        <input
                          type="checkbox"
                          checked={selectedPlaylist.songIds.includes(song.id)}
                          onChange={() => togglePlaylistSong(selectedPlaylist.id, song.id)}
                        />
                        <span className="member-icon" aria-hidden="true">♫</span>
                        <span className="member-copy">
                          <strong>{song.name}</strong>
                          <small>{song.uri ? "Imported from device storage" : "Source not available"}</small>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              ) : songs.length ? (
                <EmptySection text="No songs match your search." />
              ) : (
                <EmptySection text="Add songs to your library first." />
              )}
              <button className="danger-action" onClick={() => deletePlaylist(selectedPlaylist.id)}>
                Delete playlist
              </button>
            </div>
          )}
        </section>
      )}

      <div className={`drawer-backdrop ${drawerOpen ? "is-visible" : ""}`} onClick={closeDrawer} />
      <aside className={`side-panel ${drawerOpen ? "is-open" : ""}`} aria-hidden={!drawerOpen}>
        <header className="drawer-header">
          <div className="drawer-brand"><span aria-hidden="true">♫</span><strong>Jiplash</strong></div>
          <button className="icon-button" aria-label="Close side panel" onClick={closeDrawer}>×</button>
        </header>
        <nav className="drawer-nav" aria-label="Side panel">
          <button className="drawer-link jibneer-link" onClick={() => setMessage("Jibneer is coming soon.")}>
            <span>Jibneer</span><small>SOON</small>
          </button>
          <button className="drawer-link" onClick={() => openManager("manage")}>
            <span className="drawer-icon" aria-hidden="true">▤</span>
            <span>Manage songs</span>
            <span className="row-chevron" aria-hidden="true">›</span>
          </button>
          <button className="drawer-link current-track-link" onClick={openAddSongDialog}>
            <span className="drawer-icon" aria-hidden="true">＋</span>
            <span className="current-track-copy">
              <strong>Add current song to playlist</strong>
              <small>{currentSong?.name ?? "Choose a song from your library"}</small>
            </span>
            <span className="row-chevron" aria-hidden="true">›</span>
          </button>
        </nav>
        <footer className="drawer-footer">
          <span>SKEUMORPHIC MUSIC PLAYER</span>
          <span>Arjun M Liji 2026. Opensource under MIT</span>
        </footer>
      </aside>

      {addSongDialogOpen && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setAddSongDialogOpen(false);
          }}
        >
          <section className="add-song-dialog" role="dialog" aria-modal="true" aria-labelledby="add-song-title">
            <header>
              <div>
                <p className="section-kicker">PLAYLISTS</p>
                <h2 id="add-song-title">Add a song to a playlist</h2>
              </div>
              <button className="icon-button" aria-label="Close dialog" onClick={() => setAddSongDialogOpen(false)}>×</button>
            </header>
            <label className="dialog-label" htmlFor="dialog-song">Song</label>
            <select
              id="dialog-song"
              value={dialogSongId ?? ""}
              onChange={(event) => setDialogSongId(event.target.value || null)}
            >
              <option value="">Choose a song</option>
              {songs.map((song) => <option key={song.id} value={song.id}>{song.name}</option>)}
            </select>
            <p className="dialog-label">Add to</p>
            {playlists.length ? (
              <ul className="dialog-playlists">
                {playlists.map((playlist) => {
                  const alreadyAdded = dialogSongId && playlist.songIds.includes(dialogSongId);
                  return (
                    <li key={playlist.id}>
                      <span>
                        <strong>{playlist.name}</strong>
                        <small>{playlist.songIds.length} {playlist.songIds.length === 1 ? "song" : "songs"}</small>
                      </span>
                      <button
                        disabled={!dialogSongId || alreadyAdded}
                        onClick={() => addSongToPlaylist(playlist.id, dialogSongId)}
                      >
                        {alreadyAdded ? "Added" : "Add"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="dialog-empty">
                <p>Create a playlist in Manage songs first.</p>
                <button onClick={() => { setAddSongDialogOpen(false); openManager("manage"); }}>
                  Manage songs
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {(message || error) && (
        <div className={`toast ${error ? "toast-error" : ""}`} role={error ? "alert" : "status"}>
          {error || message}
          <button aria-label="Dismiss message" onClick={() => { setError(""); setMessage(""); }}>×</button>
        </div>
      )}
    </main>
  );
}

function SectionHeading({ title, action, onAction }) {
  return (
    <div className="section-heading">
      <h2>{title}</h2>
      {action && <button className="see-all-button" onClick={onAction}>{action} <span aria-hidden="true">›</span></button>}
    </div>
  );
}

function SongListControls({ search, onSearchChange, sortOrder, onSortChange, searchLabel }) {
  return (
    <div className="song-list-controls">
      <input
        type="search"
        value={search}
        onChange={(event) => onSearchChange(event.target.value)}
        aria-label={searchLabel}
        placeholder="Search songs"
      />
      <label>
        <span>Sort by</span>
        <select
          value={sortOrder}
          onChange={(event) => onSortChange(event.target.value)}
          aria-label="Sort songs by"
        >
          <option value="library">Library order</option>
          <option value="title-asc">Title (A–Z)</option>
          <option value="title-desc">Title (Z–A)</option>
          <option value="artist-asc">Artist (A–Z)</option>
          <option value="artist-desc">Artist (Z–A)</option>
        </select>
      </label>
    </div>
  );
}

function SongRow({ song, onRemove, compact = false }) {
  return (
    <li className={`song-row ${compact ? "song-row-compact" : ""}`}>
      <span className="song-cover" aria-hidden="true">♫</span>
      <span className="song-row-copy">
        <strong>{song.name}</strong>
        <small>{song.artistName || "Unknown Artist"}</small>
      </span>
      <button
        className="remove-song-button"
        aria-label={`Remove ${song.name}`}
        onClick={() => onRemove(song.id)}
      >
        <span aria-hidden="true">×</span>
      </button>
    </li>
  );
}

function EmptySection({ text }) {
  return <p className="empty-section">{text}</p>;
}

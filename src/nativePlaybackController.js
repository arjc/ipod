import { BackgroundPlayback } from "./backgroundPlayback.js";

function createStore(initialValue) {
  let value = initialValue;
  const subscribers = new Set();
  return {
    subscribe(subscriber) {
      subscribers.add(subscriber);
      subscriber(value);
      return () => subscribers.delete(subscriber);
    },
    get() {
      return value;
    },
    set(nextValue) {
      if (Object.is(value, nextValue)) return;
      value = nextValue;
      subscribers.forEach((subscriber) => subscriber(value));
    },
  };
}

export function createNativePlaybackController(onError) {
  const state = {
    currentItemIndex: createStore(0),
    currentPlaybackTime: createStore(0),
    currentPlaybackDuration: createStore(0),
    hasLoadedItem: createStore(false),
    isPlaying: createStore(false),
    shuffleMode: createStore(false),
    repeatMode: createStore("none"),
    volume: createStore(1),
    queuePosition: createStore(0),
  };
  let songs = [];
  let queue = [];
  let listenerHandle;
  let lastNativeError = "";

  const applyNativeState = (nativeState) => {
    state.currentItemIndex.set(nativeState.currentTrackIndex ?? 0);
    state.currentPlaybackTime.set(nativeState.currentPlaybackTime ?? 0);
    state.currentPlaybackDuration.set(nativeState.currentPlaybackDuration ?? 0);
    state.hasLoadedItem.set(Boolean(nativeState.hasLoadedItem));
    state.isPlaying.set(Boolean(nativeState.isPlaying));
    state.shuffleMode.set(Boolean(nativeState.shuffleMode));
    state.repeatMode.set(nativeState.repeatMode ?? "none");
    state.volume.set(nativeState.volume ?? 1);
    state.queuePosition.set(nativeState.queuePosition ?? 0);
    if (nativeState.errorMessage && nativeState.errorMessage !== lastNativeError) {
      lastNativeError = nativeState.errorMessage;
      onError(new Error(nativeState.errorMessage));
    } else if (!nativeState.errorMessage) {
      lastNativeError = "";
    }
  };

  const callNative = async (method, options) => {
    try {
      return await BackgroundPlayback[method](options);
    } catch (playbackError) {
      onError(playbackError);
      throw playbackError;
    }
  };

  const getNativeTracks = () => queue.map((song) => {
    if (!song.uri) {
      throw new Error(`"${song.name}" has no device audio file for background playback.`);
    }
    return {
      id: song.id,
      title: song.name,
      artist: song.artistName || "Unknown Artist",
      uri: song.uri,
    };
  });

  return {
    ...state,
    async connect() {
      try {
        listenerHandle = await BackgroundPlayback.addListener("playbackState", applyNativeState);
        applyNativeState(await BackgroundPlayback.getState());
      } catch (playbackError) {
        onError(playbackError);
      }
    },
    disconnect() {
      listenerHandle?.remove();
      listenerHandle = null;
    },
    setSongs(nextSongs) {
      songs = nextSongs;
    },
    setQueue(trackIds) {
      const songsById = new Map(songs.map((song) => [song.id, song]));
      queue = trackIds.map((id) => songsById.get(id)).filter(Boolean);
      state.currentItemIndex.set(0);
      state.queuePosition.set(0);
    },
    async changeToQueueItem(trackId, index) {
      const resolvedIndex = queue.findIndex((song) => song.id === trackId);
      const currentIndex = resolvedIndex >= 0 ? resolvedIndex : index;
      if (!queue[currentIndex]) throw new Error("The selected song is not in the playback queue.");
      state.currentItemIndex.set(currentIndex);
      state.currentPlaybackTime.set(0);
      state.currentPlaybackDuration.set(0);
      await callNative("prepare", {
        tracks: getNativeTracks(),
        index: currentIndex,
        volume: state.volume.get(),
        shuffleMode: state.shuffleMode.get(),
        repeatMode: state.repeatMode.get(),
      });
    },
    async resume() {
      await callNative("resume");
    },
    async pause() {
      await callNative("pause");
    },
    async skipToNextItem() {
      await callNative("skipToNextItem");
    },
    async skipToPreviousItem() {
      await callNative("skipToPreviousItem");
    },
    async seekToTime(timeSeconds) {
      await callNative("seekToTime", { timeSeconds });
    },
    async setVolume(volume) {
      state.volume.set(volume);
      await callNative("setVolume", { volume });
    },
    async setShuffle(shuffleMode) {
      state.shuffleMode.set(shuffleMode);
      await callNative("setShuffle", { shuffleMode });
    },
    async setRepeatMode(repeatMode) {
      state.repeatMode.set(repeatMode);
      await callNative("setRepeatMode", { repeatMode });
    },
    async clearQueue() {
      queue = [];
      await callNative("clearQueue");
    },
  };
}

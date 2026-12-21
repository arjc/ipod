/* eslint react-hooks/refs: off -- Mutable media/canvas refs are read from handlers and animation callbacks. */
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { parseBlob } from 'music-metadata'
import './App.css'
import LightModeToggle from './components/LightModeToggle.jsx'
import StereoShell from './components/StereoShell.jsx'

const EQ_NAMES = ['FLAT', 'POWERFUL', 'VOCAL', 'NATURAL', 'TODOROKI']
const EQ_VALUES = [[0, 0, 0], [6, -1, 3], [-2, 4, 2], [3, 0, 2], [1, 2, 3]]
const AUDIO_FILE = /\.(mp3|wav|ogg|m4a|flac|aac)$/i
const AUX_DATABASE = 'jiboneer-audio'
const AUX_STORE = 'tracks'
const AUX_RECORD_KEY = 'aux'
const SOURCE_STORAGE_KEY = 'jiboneer.source'
const DISPLAY_MODES = ['TITLE', 'ARTIST', 'TIME', 'FILE', 'DURATION', 'NERDZ']

const WIPE_BAR_COUNT = 9
const WIPE_WIDTH = WIPE_BAR_COUNT * 2 + 1

function createWipeFrames() {
  const frameFor = (equalsCount) => {
    const padding = ' '.repeat(WIPE_BAR_COUNT - equalsCount)
    const line = `${'='.repeat(equalsCount)}:${'='.repeat(equalsCount)}`
    return `${padding}${line}${padding}`
  }
  const frames = []

  for (let bars = 0; bars <= WIPE_BAR_COUNT; bars += 1) frames.push(frameFor(bars))
  for (let bars = WIPE_BAR_COUNT - 1; bars >= 0; bars -= 1) frames.push(frameFor(bars))
  frames.push(' '.repeat(WIPE_WIDTH))

  return frames
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00'
  const minutes = Math.floor(seconds / 60)
  const remainder = Math.floor(seconds % 60)
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

function openAuxDatabase() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB is unavailable'))
      return
    }

    const request = window.indexedDB.open(AUX_DATABASE, 1)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(AUX_STORE)) database.createObjectStore(AUX_STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('Unable to open AUX storage'))
  })
}

function saveAuxRecord(file) {
  return openAuxDatabase().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(AUX_STORE, 'readwrite')
    transaction.objectStore(AUX_STORE).put({ name: file.name, blob: file }, AUX_RECORD_KEY)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error || new Error('Unable to save AUX track'))
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error || new Error('AUX track save was aborted'))
    }
  }))
}

function readAuxRecord() {
  return openAuxDatabase().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(AUX_STORE, 'readonly')
    const request = transaction.objectStore(AUX_STORE).get(AUX_RECORD_KEY)
    let record
    request.onsuccess = () => { record = request.result }
    transaction.oncomplete = () => {
      database.close()
      resolve(record)
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error || new Error('Unable to read AUX track'))
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error || new Error('AUX track read was aborted'))
    }
  }))
}

function rememberSource(source) {
  try {
    window.localStorage.setItem(SOURCE_STORAGE_KEY, source)
    return true
  } catch (error) {
    console.error('Unable to save audio source preference', error)
    return false
  }
}

function getStereoLayout() {
  const touchOriented = navigator.maxTouchPoints > 0
    || window.matchMedia('(pointer: coarse)').matches
  const rotated = touchOriented
    && window.matchMedia('(max-width: 640px) and (orientation: portrait)').matches
  const availableWidth = Math.max(1, window.innerWidth - 32)
  const availableHeight = Math.max(1, window.innerHeight - 32)
  const visibleWidth = rotated ? 240 : 780
  const visibleHeight = rotated ? 780 : 240
  const scale = Math.min(1.7, availableWidth / visibleWidth, availableHeight / visibleHeight)
  return { rotated, scale }
}

function App() {
  const [revision, repaint] = useReducer((value) => value + 1, 0)
  const [stereoLayout, setStereoLayout] = useState(getStereoLayout)
  const [knobRotation, setKnobRotation] = useState(0)
  const [marquee, setMarquee] = useState('')
  const [marqueeDuration, setMarqueeDuration] = useState(0)
  const [marqueeStartOffset, setMarqueeStartOffset] = useState(0)
  const [marqueePhase, setMarqueePhase] = useState('idle')
  const [wipeText, setWipeText] = useState('')
  const [wipeTrigger, setWipeTrigger] = useState(0)
  const unitRef = useRef(null)
  const fullscreenRequestPendingRef = useRef(false)
  const fullscreenRequestAttemptedRef = useRef(false)
  const rotationRef = useRef(0)
  const canvasRef = useRef(null)
  const timeRef = useRef(null)
  const marqueeRef = useRef(null)
  const marqueeWindowRef = useRef(null)
  const currentMarqueeRef = useRef('')
  const fileInputRef = useRef(null)
  const auxFileInputRef = useRef(null)
  const displayAnnouncementTimerRef = useRef()
  const forceWipeRef = useRef(false)
  const metadataReadRef = useRef(new WeakSet())
  const audioRef = useRef(null)
  const audioContextRef = useRef(null)
  const analyserRef = useRef(null)
  const filtersRef = useRef([])
  const audioDataRef = useRef(null)
  const stateRef = useRef({
    on: 1, vol: 40, muted: false, shuf: 0, rep: 0, mix: 1, sr: 0,
    eqi: 0, mode: 'B', doff: 0, list: 0, li: 0, src: 'USB', displayPage: 0,
  })
  const lightMode = stateRef.current.mode
  const tracksRef = useRef([])
  const auxTrackRef = useRef(null)
  const sourceChangedByUserRef = useRef(false)
  const indexRef = useRef(-1)
  const messageRef = useRef('')
  const messageTimerRef = useRef()
  const rotationAccumulatorRef = useRef(0)
  const levelRef = useRef(Array(34).fill(0))
  const peakRef = useRef(Array(34).fill(0))

  const update = useCallback(() => repaint(), [])

  const getDisplayText = useCallback(() => {
    const state = stateRef.current
    if (state.list && tracksRef.current.length) {
      return `${String(state.li + 1).padStart(3, '0')} ${tracksRef.current[state.li].name}`
    }

    const track = state.src === 'AUX'
      ? auxTrackRef.current
      : tracksRef.current[indexRef.current]
    const metadata = track?.metadata
    const format = metadata?.format

    switch (DISPLAY_MODES[state.displayPage]) {
      case 'ARTIST':
        return metadata?.common?.artist
          || metadata?.common?.artists?.filter(Boolean).join(', ')
          || (track?.metadataError ? 'ARTIST N/A' : '---')
      case 'TIME': {
        const now = new Date()
        return [now.getHours(), now.getMinutes(), now.getSeconds()]
          .map((part) => String(part).padStart(2, '0'))
          .join(':')
      }
      case 'FILE':
        return track?.fileName || 'NO FILE'
      case 'DURATION':
        return `${formatDuration(audioRef.current?.currentTime)} / ${formatDuration(audioRef.current?.duration)}`
      case 'NERDZ': {
        const quality = []
        if (format?.bitsPerSample) quality.push(`${Math.round(format.bitsPerSample)}bit`)
        else if (format?.bitrate) quality.push(`${Math.round(format.bitrate / 1000)}kbps`)
        if (format?.sampleRate) quality.push(`${Math.round(format.sampleRate)}Hz`)
        return quality.join(' ') || (track?.metadataError ? 'METADATA N/A' : '---')
      }
      default:
        return metadata?.common?.title || track?.name || 'JIBNEER AUX / USB -->'
    }
  }, [])

  const loadTrackMetadata = useCallback((track) => {
    if (!track?.file || metadataReadRef.current.has(track)) return
    metadataReadRef.current.add(track)
    parseBlob(track.file)
      .then((metadata) => {
        track.metadata = metadata
        update()
      })
      .catch((error) => {
        console.error('Unable to read audio metadata', error)
        track.metadataError = true
        update()
      })
  }, [update])

  const applyVolume = useCallback(() => {
    const audio = audioRef.current
    if (audio) {
      audio.volume = (stateRef.current.vol / 40) ** 2
      audio.muted = Boolean(stateRef.current.muted)
    }
  }, [])

  const applyEqualizer = useCallback(() => {
    const state = stateRef.current
    EQ_VALUES[state.eqi].forEach((gain, index) => {
      const filter = filtersRef.current[index]
      if (filter) filter.gain.value = gain + (index === 2 && state.sr ? 4 : 0)
    })
  }, [])

  const initializeAudio = useCallback(() => {
    if (audioContextRef.current) return
    const AudioContextClass = window.AudioContext || window.webkitAudioContext
    if (!AudioContextClass || !audioRef.current) return

    const context = new AudioContextClass()
    const source = context.createMediaElementSource(audioRef.current)
    const filters = [['lowshelf', 120], ['peaking', 1500], ['highshelf', 8000]].map(([type, frequency]) => {
      const filter = context.createBiquadFilter()
      filter.type = type
      filter.frequency.value = frequency
      return filter
    })
    const analyser = context.createAnalyser()
    analyser.fftSize = 2048
    analyser.smoothingTimeConstant = 0.32
    analyser.minDecibels = -50
    analyser.maxDecibels = -25
    ;[source, ...filters, analyser, context.destination].reduce((previous, next) => {
      previous.connect(next)
      return next
    })
    audioContextRef.current = context
    filtersRef.current = filters
    analyserRef.current = analyser
    audioDataRef.current = new Uint8Array(analyser.frequencyBinCount)
    applyEqualizer()
  }, [applyEqualizer])

  const tick = useCallback((frequency = 700) => {
    if (!audioContextRef.current) initializeAudio()
    const context = audioContextRef.current
    if (!context) return

    const now = context.currentTime
    const connectWithEcho = (source, directLevel) => {
      const direct = context.createGain()
      direct.gain.value = directLevel
      source.connect(direct)
      direct.connect(context.destination)

      ;[[0.038, 0.2], [0.074, 0.12], [0.112, 0.06]].forEach(([delayTime, level]) => {
        const delay = context.createDelay()
        const damping = context.createBiquadFilter()
        const echo = context.createGain()
        delay.delayTime.value = delayTime
        damping.type = 'lowpass'
        damping.frequency.value = 1800
        echo.gain.value = level
        source.connect(delay)
        delay.connect(damping)
        damping.connect(echo)
        echo.connect(context.destination)
      })
    }

    const bassFrequency = Math.max(75, Math.min(150, frequency * 0.16))
    const bass = context.createOscillator()
    const bassEnvelope = context.createGain()
    bass.type = 'sine'
    bass.frequency.setValueAtTime(bassFrequency * 1.5, now)
    bass.frequency.exponentialRampToValueAtTime(bassFrequency, now + 0.07)
    bassEnvelope.gain.setValueAtTime(0.16, now)
    bassEnvelope.gain.exponentialRampToValueAtTime(0.001, now + 0.13)
    bass.connect(bassEnvelope)
    connectWithEcho(bassEnvelope, 1)
    bass.start(now)
    bass.stop(now + 0.14)

  }, [initializeAudio])

  const playTrack = useCallback((index) => {
    const audio = audioRef.current
    const tracks = tracksRef.current
    if (!audio || !tracks[index]) return
    indexRef.current = index
    stateRef.current.src = 'USB'
    stateRef.current.list = 0
    loadTrackMetadata(tracks[index])
    audio.src = tracks[index].url
    initializeAudio()
    audioContextRef.current?.resume()
    audio.play().catch(() => {})
    update()
  }, [initializeAudio, loadTrackMetadata, update])

  const flash = useCallback((message, duration = 1500) => {
    messageRef.current = message
    update()
    clearTimeout(messageTimerRef.current)
    messageTimerRef.current = setTimeout(() => {
      messageRef.current = ''
      update()
    }, duration)
  }, [update])

  const loadAuxFile = useCallback(async (file) => {
    if (!file || (!/audio/i.test(file.type) && !AUDIO_FILE.test(file.name))) {
      flash('INVALID AUX AUDIO')
      return
    }

    const previousTrack = auxTrackRef.current
    sourceChangedByUserRef.current = true
    const track = {
      name: file.name.replace(/\.[^.]+$/, ''),
      fileName: file.name,
      file,
      url: URL.createObjectURL(file),
    }
    auxTrackRef.current = track
    loadTrackMetadata(track)
    stateRef.current.src = 'AUX'
    stateRef.current.list = 0

    const audio = audioRef.current
    if (audio) {
      audio.src = track.url
      initializeAudio()
      audioContextRef.current?.resume()
      applyVolume()
      audio.play().catch((error) => {
        console.error('Unable to play AUX track', error)
        flash('AUX PLAY ERROR')
      })
    }
    if (previousTrack) URL.revokeObjectURL(previousTrack.url)
    update()

    try {
      await saveAuxRecord(file)
      if (!rememberSource('AUX')) return flash('SOURCE NOT SAVED')
      flash('AUX SAVED')
    } catch (error) {
      console.error('Unable to persist AUX track', error)
      flash('AUX NOT SAVED')
    }
  }, [applyVolume, flash, initializeAudio, loadTrackMetadata, update])

  const cycleLightMode = useCallback(() => {
    const modes = ['B', 'C', 'A']
    const currentIndex = modes.indexOf(stateRef.current.mode)
    stateRef.current.mode = modes[(currentIndex + 1) % modes.length]
    const labels = { B: 'DIM', C: 'BRIGHT', A: 'OFF' }
    flash(`HEADLIGHT ${labels[stateRef.current.mode]}`)
  }, [flash])

  const power = useCallback((on) => {
    const audio = audioRef.current
    stateRef.current.on = on
    if (!on) {
      audio?.pause()
      messageRef.current = ''
    } else if (stateRef.current.src === 'AUX' && auxTrackRef.current && audio) {
      audio.src = auxTrackRef.current.url
      audioContextRef.current?.resume()
      audio.play().catch((error) => {
        console.error('Unable to play AUX track', error)
        flash('AUX PLAY ERROR')
      })
    } else if (indexRef.current >= 0 && stateRef.current.src === 'USB') {
      audio?.play().catch((error) => {
        console.error('Unable to resume USB track', error)
        flash('USB PLAY ERROR')
      })
    }
    update()
  }, [flash, update])

  const loadFiles = useCallback((files) => {
    const usable = files
      .filter((file) => /audio/i.test(file.type) || AUDIO_FILE.test(file.name))
      .sort((a, b) => {
        const pathA = a.webkitRelativePath || a.name
        const pathB = b.webkitRelativePath || b.name
        return pathA.localeCompare(pathB, undefined, { numeric: true, sensitivity: 'base' })
      })
    if (!usable.length) {
      flash('NO FILES')
      return
    }
    tracksRef.current.forEach((track) => URL.revokeObjectURL(track.url))
    tracksRef.current = usable.map((file) => ({
      name: file.name.replace(/\.[^.]+$/, ''),
      fileName: file.name,
      file,
      url: URL.createObjectURL(file),
    }))
    sourceChangedByUserRef.current = true
    playTrack(0)
    flash(rememberSource('USB') ? 'USB READ' : 'SOURCE NOT SAVED', 1300)
  }, [flash, playTrack])

  const nextIndex = useCallback((automatic) => {
    const state = stateRef.current
    const count = tracksRef.current.length
    if (state.rep === 2 && automatic) return indexRef.current
    if (state.shuf && count > 1) {
      let randomIndex
      do {
        randomIndex = Math.floor(Math.random() * count)
      } while (randomIndex === indexRef.current)
      return randomIndex
    }
    let next = indexRef.current + 1
    if (next >= count) {
      if (state.rep > 0 || !automatic) next = 0
      else return -1
    }
    return next
  }, [])

  const step = useCallback((direction) => {
    const state = stateRef.current
    const count = tracksRef.current.length
    if (state.list && count) {
      state.li = (state.li + direction + count) % count
      update()
    } else {
      state.vol = Math.max(0, Math.min(40, state.vol + direction))
      applyVolume()
      flash(`VOL ${state.vol}`, 1200)
    }
  }, [applyVolume, flash, update])

  const requirePower = useCallback((callback) => () => {
    if (stateRef.current.on) callback()
  }, [])

  const cycleDisplayPage = useCallback(() => {
    const state = stateRef.current
    state.displayPage = (state.displayPage + 1) % DISPLAY_MODES.length
    state.doff = 0
    clearTimeout(messageTimerRef.current)
    clearTimeout(displayAnnouncementTimerRef.current)

    const announcement = DISPLAY_MODES[state.displayPage]
    messageRef.current = announcement
    currentMarqueeRef.current = announcement
    setMarquee(announcement)
    setMarqueePhase('idle')
    setWipeText('')
    update()

    displayAnnouncementTimerRef.current = setTimeout(() => {
      clearTimeout(messageTimerRef.current)
      messageRef.current = ''
      const content = getDisplayText()
      currentMarqueeRef.current = content
      forceWipeRef.current = true
      setMarquee(content)
      setWipeTrigger((trigger) => trigger + 1)
      update()
    }, 1000)
  }, [getDisplayText, update])

  const actions = {
    src: () => {
      const state = stateRef.current
      if (!state.on) return power(1)
      const audio = audioRef.current
      if (state.src === 'USB') {
        if (!auxTrackRef.current) return flash('LOAD AUX SONG')
        sourceChangedByUserRef.current = true
        state.src = 'AUX'
        if (audio) {
          audio.src = auxTrackRef.current.url
          initializeAudio()
          audioContextRef.current?.resume()
          applyVolume()
          audio.play().catch((error) => {
            console.error('Unable to play AUX track', error)
            flash('AUX PLAY ERROR')
          })
        }
      } else {
        sourceChangedByUserRef.current = true
        state.src = 'USB'
        if (indexRef.current >= 0) playTrack(indexRef.current)
        else audio?.pause()
      }
      if (!rememberSource(state.src)) flash('SOURCE NOT SAVED')
      update()
    },
    ipod: requirePower(() => {
      stateRef.current.sr ^= 1
      applyEqualizer()
      flash(`S.Rtrv ${stateRef.current.sr ? '1' : 'OFF'}`)
    }),
    band: requirePower(() => {
      stateRef.current.eqi = (stateRef.current.eqi + 1) % EQ_NAMES.length
      applyEqualizer()
      flash(EQ_NAMES[stateRef.current.eqi])
    }),
    search: requirePower(() => {
      if (!tracksRef.current.length) return flash('NO FILES')
      const state = stateRef.current
      state.list = !state.list
      state.li = Math.max(indexRef.current, 0)
      update()
    }),
    disp: requirePower(cycleDisplayPage),
    displayOff: requirePower(() => {
      clearTimeout(displayAnnouncementTimerRef.current)
      clearTimeout(messageTimerRef.current)
      messageRef.current = ''
      stateRef.current.doff = 1
      update()
    }),
    back: requirePower(() => {
      const state = stateRef.current
      if (state.list) {
        state.list = 0
        update()
      } else {
        flash(indexRef.current < 0 ? 'USB/ipod/AUX' : 'BACK')
      }
    }),
    prev: requirePower(() => {
      const audio = audioRef.current
      if (stateRef.current.src !== 'USB' || indexRef.current < 0 || !audio) return
      if (audio.currentTime > 3) audio.currentTime = 0
      else playTrack((indexRef.current - 1 + tracksRef.current.length) % tracksRef.current.length)
    }),
    next: requirePower(() => {
      if (stateRef.current.src === 'USB' && indexRef.current >= 0) playTrack(nextIndex(false))
    }),
    up: requirePower(() => {
      const audio = audioRef.current
      if (!audio || (stateRef.current.src === 'USB' && indexRef.current < 0) || (stateRef.current.src === 'AUX' && !auxTrackRef.current)) return
      audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 10)
      flash('FWD 10s', 900)
    }),
    down: requirePower(() => {
      const audio = audioRef.current
      if (!audio || (stateRef.current.src === 'USB' && indexRef.current < 0) || (stateRef.current.src === 'AUX' && !auxTrackRef.current)) return
      audio.currentTime = Math.max(0, audio.currentTime - 10)
      flash('REW 10s', 900)
    }),
    mix: requirePower(() => {
      stateRef.current.mix ^= 1
      flash(`MIXTRAX ${stateRef.current.mix ? 'ON' : 'OFF'}`)
    }),
    pp: requirePower(() => {
      const audio = audioRef.current
      const hasTrack = stateRef.current.src === 'AUX' ? Boolean(auxTrackRef.current) : indexRef.current >= 0
      if (!hasTrack || !audio) return flash('NO FILES')
      if (audio.paused) audio.play().catch(() => {})
      else audio.pause()
      flash(audio.paused ? 'PAUSE' : 'PLAY', 900)
    }),
    shuf: requirePower(() => {
      stateRef.current.shuf ^= 1
      flash(`RANDOM ${stateRef.current.shuf ? 'ON' : 'OFF'}`)
    }),
    rep: requirePower(() => {
      const state = stateRef.current
      state.rep = (state.rep + 1) % 3
      flash(['REPEAT OFF', 'REPEAT ALL', 'REPEAT ONE'][state.rep])
    }),
    mute: () => {
      const state = stateRef.current
      state.muted = !state.muted
      applyVolume()
      tick(1100)
      flash(state.muted ? 'MUTE' : 'UNMUTE')
    },
  }

  const turnKnob = useCallback((delta) => {
    rotationRef.current += delta
    setKnobRotation(rotationRef.current)
    rotationAccumulatorRef.current += delta
    while (Math.abs(rotationAccumulatorRef.current) >= 9) {
      const direction = Math.sign(rotationAccumulatorRef.current)
      rotationAccumulatorRef.current -= direction * 9
      if (stateRef.current.on) {
        step(direction)
        tick(500)
      }
    }
  }, [step, tick])

  useEffect(() => {
    const audio = audioRef.current
    const handleEnded = () => {
      if (stateRef.current.src === 'AUX') {
        audio.pause()
        audio.currentTime = 0
        update()
        return
      }
      const next = nextIndex(true)
      if (next < 0) {
        audio.pause()
        audio.currentTime = 0
      } else {
        playTrack(next)
      }
    }
    const initializeOnGesture = () => {
      const mobileTouch = window.matchMedia('(max-width: 768px) and (pointer: coarse)').matches
        || (navigator.maxTouchPoints > 0 && window.matchMedia('(max-width: 768px)').matches)
      const requestFullscreen = document.documentElement.requestFullscreen
      if (
        mobileTouch
        && !fullscreenRequestAttemptedRef.current
        && !fullscreenRequestPendingRef.current
        && !document.fullscreenElement
      ) {
        fullscreenRequestAttemptedRef.current = true
        if (typeof requestFullscreen === 'function') {
          fullscreenRequestPendingRef.current = true
          let fullscreenPromise
          try {
            fullscreenPromise = requestFullscreen.call(document.documentElement)
          } catch (error) {
            fullscreenRequestPendingRef.current = false
            console.error('Unable to enter fullscreen', error)
          }
          if (fullscreenPromise) {
            Promise.resolve(fullscreenPromise)
              .then(() => {
                if (!document.fullscreenElement) return
                const orientation = window.screen.orientation
                if (typeof orientation?.lock !== 'function') return
                try {
                  return Promise.resolve(orientation.lock('landscape')).catch((error) => {
                    console.warn('Unable to lock screen orientation', error)
                  })
                } catch (error) {
                  console.warn('Unable to lock screen orientation', error)
                  return undefined
                }
              })
              .catch((error) => {
                console.error('Unable to enter fullscreen', error)
              })
              .finally(() => {
                fullscreenRequestPendingRef.current = false
              })
          } else {
            fullscreenRequestPendingRef.current = false
          }
        }
      }
      initializeAudio()
      audioContextRef.current?.resume()
    }
    const preventDragNavigation = (event) => event.preventDefault()
    const handleDrop = (event) => {
      event.preventDefault()
      if (stateRef.current.on) loadFiles([...event.dataTransfer.files])
    }

    audio.addEventListener('ended', handleEnded)
    window.addEventListener('pointerdown', initializeOnGesture)
    window.addEventListener('dragover', preventDragNavigation)
    window.addEventListener('drop', handleDrop)

    return () => {
      audio.removeEventListener('ended', handleEnded)
      window.removeEventListener('pointerdown', initializeOnGesture)
      window.removeEventListener('dragover', preventDragNavigation)
      window.removeEventListener('drop', handleDrop)
      clearTimeout(messageTimerRef.current)
      tracksRef.current.forEach((track) => URL.revokeObjectURL(track.url))
      audio.pause()
      audioContextRef.current?.close()
      audioContextRef.current = null
      clearTimeout(displayAnnouncementTimerRef.current)
    }
  }, [initializeAudio, loadFiles, nextIndex, playTrack, update])

  useEffect(() => {
    const resize = () => setStereoLayout(getStereoLayout())
    window.addEventListener('resize', resize)
    window.addEventListener('orientationchange', resize)
    document.addEventListener('fullscreenchange', resize)
    window.visualViewport?.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      window.removeEventListener('orientationchange', resize)
      document.removeEventListener('fullscreenchange', resize)
      window.visualViewport?.removeEventListener('resize', resize)
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.lightsMode = lightMode
    return () => {
      delete document.documentElement.dataset.lightsMode
    }
  }, [lightMode])

  useEffect(() => {
    let active = true
    let savedSource = 'USB'

    try {
      savedSource = window.localStorage.getItem(SOURCE_STORAGE_KEY) === 'AUX' ? 'AUX' : 'USB'
    } catch (error) {
      console.error('Unable to read audio source preference', error)
      flash('SOURCE STORAGE ERROR')
    }

    readAuxRecord()
      .then((record) => {
        if (!active) return
        if (!record) {
          if (savedSource === 'AUX' && !sourceChangedByUserRef.current) {
            if (rememberSource('USB')) flash('AUX TRACK MISSING')
            else flash('SOURCE NOT SAVED')
          }
          return
        }
        if (typeof record.name !== 'string' || !(record.blob instanceof Blob)) {
          throw new Error('Stored AUX track is invalid')
        }
        if (auxTrackRef.current) return

        const track = {
          name: record.name.replace(/\.[^.]+$/, ''),
          fileName: record.name,
          file: record.blob,
          url: URL.createObjectURL(record.blob),
        }
        auxTrackRef.current = track
        loadTrackMetadata(track)
        if (savedSource === 'AUX' && !sourceChangedByUserRef.current) {
          stateRef.current.src = 'AUX'
          if (audioRef.current) audioRef.current.src = track.url
        }
        update()
      })
      .catch((error) => {
        if (!active) return
        console.error('Unable to restore AUX track', error)
        flash('AUX RESTORE ERROR')
      })

    return () => {
      active = false
      if (auxTrackRef.current) {
        URL.revokeObjectURL(auxTrackRef.current.url)
        auxTrackRef.current = null
      }
    }
  }, [flash, loadTrackMetadata, update])

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return undefined
    let frame
    const draw = () => {
      frame = requestAnimationFrame(draw)
      const state = stateRef.current
      const analyser = analyserRef.current
      const data = audioDataRef.current
      const audio = audioRef.current
      const columnWidth = canvas.width / 34
      const rowHeight = canvas.height / 6
      const playing = Boolean(state.on && audio && !audio.paused && analyser && (state.src === 'USB' || state.src === 'AUX'))
      let bass = 0

      if (playing && analyser && data) {
        analyser.getByteFrequencyData(data)
        for (let bin = 1; bin < 7; bin += 1) bass += data[bin]
        bass = (bass / (6 * 255)) ** 2
      }
      unitRef.current?.style.setProperty('--g', state.mix && state.on ? bass.toFixed(2) : '0')
      context.clearRect(0, 0, canvas.width, canvas.height)

      if (state.on && !state.doff) {
        const sampleRate = analyser?.context.sampleRate || 44100
        const binWidth = sampleRate / (analyser?.fftSize || 2048)
        const minFrequency = 35
        const maxFrequency = Math.min(16000, sampleRate / 2)
        for (let column = 0; column < 34; column += 1) {
          let value = 0
          if (playing && data) {
            const firstFrequency = minFrequency * ((maxFrequency / minFrequency) ** (column / 34))
            const lastFrequency = minFrequency * ((maxFrequency / minFrequency) ** ((column + 1) / 34))
            const firstBin = Math.max(1, Math.floor(firstFrequency / binWidth))
            const lastBin = Math.min(data.length, Math.max(firstBin + 1, Math.ceil(lastFrequency / binWidth)))
            let maximum = 0
            let energy = 0
            let bins = 0
            for (let bin = firstBin; bin < lastBin; bin += 1) {
              const magnitude = data[bin] || 0
              maximum = Math.max(maximum, magnitude)
              energy += magnitude * magnitude
              bins += 1
            }
            const rms = bins ? Math.sqrt(energy / bins) : 0
            const bandMagnitude = Math.max(rms, maximum * 0.68)
            const bassBoost = 1 + 0.75 * Math.max(0, 1 - column / 9)
            value = (bandMagnitude / 255) ** 1.1 * bassBoost
          }
          value = Math.min(1, value)
          levelRef.current[column] += (value - levelRef.current[column]) * (value > levelRef.current[column] ? 0.8 : 0.18)
          peakRef.current[column] = Math.max(levelRef.current[column], peakRef.current[column] - 0.03)
          const litSegments = Math.round(levelRef.current[column] * 6)
          const peakSegment = Math.min(5, Math.round(peakRef.current[column] * 6))
          for (let row = 0; row < 6; row += 1) {
            const lit = row < litSegments || (row === peakSegment && peakRef.current[column] > 0.05)
            context.fillStyle = lit ? '#f4f6ff' : 'rgba(255,255,255,.08)'
            context.fillRect(
              column * columnWidth + columnWidth * 0.12,
              (5 - row) * rowHeight + rowHeight * 0.08,
              columnWidth * 0.76,
              rowHeight * 0.84,
            )
          }
        }
      }

      const hasCurrentTrack = state.src === 'AUX' ? Boolean(auxTrackRef.current) : indexRef.current >= 0
      const elapsed = state.on && hasCurrentTrack
        ? `${Math.floor((audio?.currentTime || 0) / 60)}:${String(Math.floor((audio?.currentTime || 0) % 60)).padStart(2, '0')}`
        : ''
      if (timeRef.current && timeRef.current.textContent !== elapsed) timeRef.current.textContent = elapsed
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    const text = messageRef.current || getDisplayText()
    if (currentMarqueeRef.current !== text) {
      currentMarqueeRef.current = text
      setWipeText('')
      setMarqueePhase('waiting')
      setMarquee(text)
    }
  }, [getDisplayText, revision])

  useLayoutEffect(() => {
    let frame
    let wipeTimer
    let scrollFrame

    frame = requestAnimationFrame(() => {
      const textWidth = marqueeRef.current?.offsetWidth || 0
      const windowWidth = marqueeWindowRef.current?.clientWidth || 0
      const needsMarquee = textWidth > windowWidth
      const forceWipe = forceWipeRef.current
      forceWipeRef.current = false
      setMarqueeStartOffset(windowWidth)
      setMarqueeDuration(needsMarquee ? (textWidth + windowWidth) * 0.022 : 0)

      if (!needsMarquee && !forceWipe) {
        setMarqueePhase('idle')
        setWipeText('')
        return
      }

      const frames = createWipeFrames()
      let frameIndex = 0

      setMarqueePhase('wipe')
      setWipeText(frames[frameIndex])
      wipeTimer = setInterval(() => {
        frameIndex += 1
        if (frameIndex >= frames.length) {
          clearInterval(wipeTimer)
          setWipeText('')
          if (needsMarquee) {
            setMarqueePhase('positioning')
            scrollFrame = requestAnimationFrame(() => setMarqueePhase('scrolling'))
          } else {
            setMarqueePhase('idle')
          }
          return
        }
        setWipeText(frames[frameIndex])
      }, 30)
    })

    return () => {
      cancelAnimationFrame(frame)
      clearInterval(wipeTimer)
      cancelAnimationFrame(scrollFrame)
    }
  }, [marquee, wipeTrigger])

  const state = stateRef.current
  const displayPage = state.displayPage
  const displayOff = state.doff
  useEffect(() => {
    if (displayOff || !['TIME', 'DURATION'].includes(DISPLAY_MODES[displayPage])) return undefined
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [displayOff, displayPage, update])

  const trackName = state.src === 'AUX'
    ? auxTrackRef.current?.name || ''
    : tracksRef.current[indexRef.current]?.name || ''
  return (
    <main className={`app-page flex min-h-screen flex-col items-center justify-center px-3 py-6 mode-${state.mode.toLowerCase()}`}>
      <div className="screen-corner-controls">
        <LightModeToggle
          mode={state.mode}
          onClick={() => {
            tick(1100)
            cycleLightMode()
          }}
        />
        <a className="watermark" href="https://github.com/arjc" rel="noopener noreferrer" target="_blank">
          arjun liji 2026
        </a>
      </div>
      <div className="stereo-stage">
        <StereoShell
          actions={actions}
          auxFileInputRef={auxFileInputRef}
          canvasRef={canvasRef}
          fileInputRef={fileInputRef}
          flash={flash}
          knobRotation={knobRotation}
          marquee={marquee}
          marqueeDuration={marqueeDuration}
          marqueeStartOffset={marqueeStartOffset}
          marqueePhase={marqueePhase}
          marqueeRef={marqueeRef}
          marqueeWindowRef={marqueeWindowRef}
          wipeText={wipeText}
          powerOff={() => power(0)}
          rotated={stereoLayout.rotated}
          scale={stereoLayout.scale}
          state={state}
          tick={tick}
          timeRef={timeRef}
          toggleDimmer={cycleLightMode}
          turnKnob={turnKnob}
          unitRef={unitRef}
        />
      </div>
      <div aria-hidden="true" className="stereo-stage-spacer" />
      <p className='pt-10 text-white font-mono'>
        Click USB flap to play album, AUX to play song. Press headlights to toggle dimmer levels Rotate knob to control volume.
      </p>
      <p className="mt-[18px] max-w-[560px] px-3 text-center text-[13px] leading-[1.5] text-[var(--hint)]">
        Open source under MIT.
        <br />
        by <a href="https://www.github.com/arjc"><u>Arjun</u></a>
      </p>
      <input
        accept="audio/*,.mp3"
        directory=""
        hidden
        multiple
        onChange={(event) => {
          loadFiles([...event.target.files])
          event.target.value = ''
        }}
        ref={fileInputRef}
        type="file"
        webkitdirectory=""
      />
      <input
        accept="audio/*,.mp3"
        hidden
        onChange={(event) => {
          const [file] = event.target.files || []
          if (file) loadAuxFile(file)
          event.target.value = ''
        }}
        ref={auxFileInputRef}
        type="file"
      />
      <audio ref={audioRef} />
      <span className="sr-only">{trackName}</span>
    </main>
  )
}

export default App

// Kleiner 8-Bit WebAudio Chiptune-Synthesizer fuer Retro-Minispiele (0 Abhaengigkeiten)

export type AudioSettings = {
  muted: boolean;
  sfxVolume: number;
  musicVolume: number;
  haptics: boolean;
};

const SETTINGS_KEY = "bdl.audio-settings";
const DEFAULT_SETTINGS: AudioSettings = {
  muted: false,
  sfxVolume: 0.8,
  musicVolume: 0.7,
  haptics: true,
};

function clamp01(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function loadSettings(): AudioSettings {
  if (typeof window === "undefined") return { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const p = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      muted: typeof p.muted === "boolean" ? p.muted : DEFAULT_SETTINGS.muted,
      sfxVolume: clamp01(p.sfxVolume, DEFAULT_SETTINGS.sfxVolume),
      musicVolume: clamp01(p.musicVolume, DEFAULT_SETTINGS.musicVolume),
      haptics: typeof p.haptics === "boolean" ? p.haptics : DEFAULT_SETTINGS.haptics,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

let ctx: AudioContext | null = null;
let audioSettings: AudioSettings = loadSettings();
const settingsListeners = new Set<() => void>();
let iosAudioUnlocked = false;

export function getAudioSettings(): AudioSettings {
  return audioSettings;
}

export function subscribeAudioSettings(cb: () => void): () => void {
  settingsListeners.add(cb);
  return () => settingsListeners.delete(cb);
}

export function setAudioSettings(patch: Partial<AudioSettings>): AudioSettings {
  audioSettings = {
    muted: patch.muted !== undefined ? !!patch.muted : audioSettings.muted,
    sfxVolume: patch.sfxVolume !== undefined ? clamp01(patch.sfxVolume, audioSettings.sfxVolume) : audioSettings.sfxVolume,
    musicVolume: patch.musicVolume !== undefined ? clamp01(patch.musicVolume, audioSettings.musicVolume) : audioSettings.musicVolume,
    haptics: patch.haptics !== undefined ? !!patch.haptics : audioSettings.haptics,
  };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(audioSettings));
  } catch {
    /* ignorieren */
  }
  syncMusicGain();
  settingsListeners.forEach((cb) => cb());
  return audioSettings;
}

export function isHapticsEnabled(): boolean {
  return audioSettings.haptics;
}

export function vibrate(pattern: number | number[] = 14) {
  if (!audioSettings.haptics) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* nicht unterstuetzt */
  }
}

// 1-Sample stilles WAV (46 Bytes) zum Umschalten der iOS-Audio-Session auf "playback"
const SILENT_WAV = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

function unlockIosAudio() {
  if (iosAudioUnlocked || typeof window === "undefined") return;
  iosAudioUnlocked = true;
  // iOS 17+: offizielle AudioSession-API -> Sound spielt auch bei aktivem Stumm-Schalter
  const nav = navigator as unknown as { audioSession?: { type: string } };
  if (nav.audioSession) {
    try {
      nav.audioSession.type = "playback";
    } catch {
      /* nicht unterstuetzt */
    }
  }
  // iOS < 17 Fallback: kurzes stilles <audio playsinline> schaltet ebenfalls in den Playback-Kanal
  try {
    const a = document.createElement("audio");
    a.setAttribute("playsinline", "");
    a.src = SILENT_WAV;
    a.volume = 0.001;
    const p = a.play();
    if (p) p.catch(() => { iosAudioUnlocked = false; });
  } catch {
    /* ignorieren */
  }
}

if (typeof window !== "undefined") {
  const onGesture = () => {
    unlockIosAudio();
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
  };
  window.addEventListener("pointerdown", onGesture, { passive: true });
  window.addEventListener("touchstart", onGesture, { passive: true });
  window.addEventListener("keydown", onGesture, { passive: true });
}

function getCtx(): AudioContext | null {
  if (audioSettings.muted || typeof window === "undefined") return null;
  unlockIosAudio();
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

export function isSfxMuted() {
  return audioSettings.muted;
}

export function toggleSfxMuted(): boolean {
  return setAudioSettings({ muted: !audioSettings.muted }).muted;
}

function tone(freq: number, dur: number, type: OscillatorType = "square", gain = 0.08, endFreq?: number, delay = 0) {
  if (audioSettings.muted || audioSettings.sfxVolume <= 0.001) return;
  const c = getCtx();
  if (!c) return;
  const effGain = Math.max(0.001, gain * audioSettings.sfxVolume);
  const now = c.currentTime + delay;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
  g.gain.setValueAtTime(effGain, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + dur);
  osc.connect(g);
  g.connect(c.destination);
  osc.start(now);
  osc.stop(now + dur + 0.01);
}

function noiseBurst(dur: number, gain = 0.09, filterFreq = 1200, delay = 0) {
  if (audioSettings.muted || audioSettings.sfxVolume <= 0.001) return;
  const c = getCtx();
  if (!c) return;
  const effGain = Math.max(0.001, gain * audioSettings.sfxVolume);
  const now = c.currentTime + delay;
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const filt = c.createBiquadFilter();
  filt.type = "lowpass";
  filt.frequency.setValueAtTime(filterFreq, now);
  const g = c.createGain();
  g.gain.setValueAtTime(effGain, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + dur);
  src.connect(filt);
  filt.connect(g);
  g.connect(c.destination);
  src.start(now);
}

export const sfx = {
  chop: () => tone(240, 0.06, "square", 0.07, 110),
  punch: () => tone(170, 0.08, "sawtooth", 0.08, 70),
  duck: () => tone(380, 0.08, "triangle", 0.07, 520),
  coin: () => {
    tone(988, 0.06, "square", 0.06);
    tone(1319, 0.12, "square", 0.06, undefined, 0.06);
  },
  jump: () => tone(280, 0.1, "square", 0.06, 560),
  spring: () => tone(320, 0.18, "square", 0.07, 980),
  hop: () => tone(340, 0.05, "triangle", 0.06, 480),
  tap: () => tone(420, 0.04, "square", 0.045, 520),
  rotate: () => tone(360, 0.05, "square", 0.05, 620),
  simon: (idx: number) => {
    const freqs = [329.6, 277.2, 220.0, 164.8];
    tone(freqs[idx % 4] ?? 330, 0.22, "triangle", 0.09);
  },
  shot: () => {
    noiseBurst(0.14, 0.13, 1800);
    tone(150, 0.11, "sawtooth", 0.1, 42);
  },
  empty: () => tone(620, 0.03, "square", 0.04, 480),
  reload: () => {
    tone(260, 0.06, "square", 0.05, 420);
    noiseBurst(0.06, 0.05, 2400, 0.07);
    tone(420, 0.07, "square", 0.06, 620, 0.16);
  },
  chicken: () => {
    tone(760, 0.07, "sawtooth", 0.06, 480);
    tone(580, 0.1, "sawtooth", 0.06, 240, 0.06);
  },
  miss: () => tone(160, 0.18, "sawtooth", 0.08, 75),
  catch: () => {
    tone(523, 0.07, "square", 0.06);
    tone(659, 0.07, "square", 0.06, undefined, 0.07);
    tone(784, 0.12, "square", 0.07, undefined, 0.14);
  },
  win: () => {
    tone(523, 0.08, "square", 0.06);
    tone(659, 0.08, "square", 0.06, undefined, 0.08);
    tone(784, 0.08, "square", 0.06, undefined, 0.16);
    tone(1047, 0.18, "square", 0.07, undefined, 0.24);
  },
  // Aufsteigende 8-Bit Level-Up-Fanfare
  levelUp: () => {
    tone(523.25, 0.07, "square", 0.065);
    tone(659.25, 0.07, "square", 0.065, undefined, 0.07);
    tone(783.99, 0.07, "square", 0.07, undefined, 0.14);
    tone(1046.5, 0.22, "square", 0.08, undefined, 0.21);
    tone(523.25, 0.22, "triangle", 0.06, undefined, 0.21);
  },
  // Epische Meilenstein- / Entwicklungs-Fanfare (Lv 5 / 15 / 30 / 50 / Stufenwechsel)
  levelUpEpic: () => {
    tone(523.25, 0.07, "square", 0.07);
    tone(659.25, 0.07, "square", 0.07, undefined, 0.07);
    tone(783.99, 0.07, "square", 0.075, undefined, 0.14);
    tone(1046.5, 0.11, "square", 0.08, undefined, 0.21);
    tone(987.77, 0.07, "square", 0.07, undefined, 0.33);
    tone(1046.5, 0.08, "square", 0.075, undefined, 0.40);
    tone(1318.5, 0.34, "square", 0.085, undefined, 0.48);
    tone(659.25, 0.34, "triangle", 0.07, undefined, 0.48);
    tone(1046.5, 0.34, "triangle", 0.055, undefined, 0.48);
  },
  teleport: () => {
    tone(640, 0.11, "triangle", 0.08, 170);
    tone(210, 0.16, "sawtooth", 0.065, 860, 0.07);
  },
  // === Boss-spezifische Attacken-SFX ===
  // 1. Wald-Schleim
  slimePop: () => {
    tone(190, 0.08, "sine", 0.09, 460);
    tone(420, 0.07, "triangle", 0.06, 140, 0.05);
    noiseBurst(0.06, 0.06, 900, 0.03);
  },
  slimePuddle: () => {
    tone(240, 0.05, "sine", 0.06, 390);
    tone(310, 0.06, "sine", 0.06, 520, 0.07);
    tone(270, 0.07, "sine", 0.055, 440, 0.15);
  },
  slimeSlam: () => {
    tone(135, 0.22, "sawtooth", 0.11, 38);
    noiseBurst(0.18, 0.12, 650);
  },
  // 2. Giga-Staubsauger
  vacuumSuck: () => {
    tone(88, 0.38, "sawtooth", 0.085, 220);
    tone(176, 0.34, "triangle", 0.055, 340, 0.04);
    noiseBurst(0.42, 0.11, 1400);
  },
  electricBeam: () => {
    tone(140, 0.16, "sawtooth", 0.075, 290);
    tone(880, 0.09, "square", 0.045, 520, 0.03);
    noiseBurst(0.14, 0.07, 3200, 0.02);
  },
  dustShot: () => {
    noiseBurst(0.11, 0.09, 950);
    tone(210, 0.08, "triangle", 0.07, 95);
  },
  // 3. Dr. Pieks
  syringeThrow: () => {
    tone(1280, 0.07, "triangle", 0.065, 560);
    noiseBurst(0.09, 0.075, 3600);
  },
  ecgWarn: () => {
    tone(1046, 0.07, "sine", 0.075);
    tone(1046, 0.09, "sine", 0.075, undefined, 0.11);
  },
  medGas: () => {
    noiseBurst(0.32, 0.095, 2200);
    tone(420, 0.22, "sine", 0.04, 240, 0.04);
  },
  pillSwarm: () => {
    tone(680, 0.04, "square", 0.05, 820);
    tone(820, 0.04, "square", 0.05, 620, 0.05);
    tone(740, 0.05, "square", 0.05, 960, 0.1);
  },
  // 4. Schatten-Jaeger
  smokeBomb: () => {
    tone(160, 0.12, "sawtooth", 0.1, 48);
    noiseBurst(0.38, 0.13, 1500, 0.03);
  },
  arrowShot: () => {
    tone(520, 0.06, "triangle", 0.07, 190);
    noiseBurst(0.08, 0.08, 2800);
  },
  bolaSpin: () => {
    tone(280, 0.1, "triangle", 0.07, 460);
    tone(460, 0.1, "triangle", 0.065, 260, 0.09);
    noiseBurst(0.12, 0.05, 1900, 0.04);
  },
  netSnap: () => {
    tone(220, 0.07, "square", 0.075, 540);
    noiseBurst(0.11, 0.09, 2100, 0.05);
  },
  spotlight: () => {
    tone(320, 0.05, "square", 0.06, 640);
    tone(640, 0.16, "sine", 0.05, 580, 0.05);
  },
  shotgun: () => {
    // Wuchtiger Schrotflinten-Knall + Pump-Action Klick
    tone(125, 0.16, "sawtooth", 0.13, 36);
    noiseBurst(0.22, 0.16, 2100);
    tone(420, 0.04, "square", 0.05, 290, 0.24);
    tone(560, 0.05, "square", 0.05, 720, 0.31);
  },
  bearTrap: () => {
    // Metallisches Zuschnappen einer Baerenfalle
    tone(920, 0.04, "square", 0.085, 260);
    noiseBurst(0.09, 0.12, 3400, 0.01);
    tone(180, 0.09, "sawtooth", 0.08, 70, 0.03);
  },
};

// ============================================================================
// 8-Bit / 16-Bit Chiptune Musik-Sequencer fuer die Vampire-Boss-Arena
// 4 Schwierigkeits-Themes (Wald-Schleim, Giga-Staubsauger, Dr. Pieks, Schatten-Jaeger)
// jeweils mit Mob-Wellen-Track & intensiver Boss-Musik (+ Enrage-Tempo-Boost)
// ============================================================================

export type ArenaMusicMode = "mobs" | "boss";

type TrackPattern = {
  bpm: number;
  leadWave: OscillatorType;
  bassWave: OscillatorType;
  arpWave: OscillatorType;
  lead: readonly number[]; // 32 Schritte (16tel), 0 = Pause, MIDI-Notennummer
  arp: readonly number[];  // 32 Schritte
  bass: readonly number[]; // 32 Schritte
  kick: readonly number[]; // 32 Schritte (0/1)
  snare: readonly number[];
  hat: readonly number[];
};

const ARENA_TRACKS: Record<number, Record<ArenaMusicMode, TrackPattern>> = {
  // 0: Wald-Schleim — lockeres D-Dorian Abenteuer -> dringliche D-Moll Boss-Musik
  0: {
    mobs: {
      bpm: 122,
      leadWave: "square",
      bassWave: "triangle",
      arpWave: "triangle",
      lead: [
        62, 0, 65, 0, 69, 0, 67, 65, 62, 0, 60, 0, 62, 0, 0, 0,
        65, 0, 69, 0, 72, 0, 71, 69, 67, 0, 65, 64, 62, 0, 0, 0,
      ],
      arp: [
        74, 0, 77, 0, 81, 0, 77, 0, 72, 0, 76, 0, 79, 0, 76, 0,
        77, 0, 81, 0, 84, 0, 81, 0, 79, 0, 77, 0, 74, 0, 77, 0,
      ],
      bass: [
        50, 0, 0, 50, 57, 0, 50, 0, 48, 0, 0, 48, 55, 0, 48, 0,
        53, 0, 0, 53, 57, 0, 53, 0, 55, 0, 57, 0, 50, 0, 50, 0,
      ],
      kick:  [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 0, 0],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0],
      hat:   [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0],
    },
    boss: {
      bpm: 146,
      leadWave: "sawtooth",
      bassWave: "sawtooth",
      arpWave: "square",
      lead: [
        62, 62, 65, 0, 69, 0, 70, 69, 67, 65, 64, 0, 62, 0, 57, 0,
        69, 0, 70, 72, 74, 0, 72, 70, 69, 67, 65, 64, 62, 0, 69, 0,
      ],
      arp: [
        74, 77, 81, 77, 74, 77, 81, 77, 70, 74, 77, 74, 72, 76, 79, 76,
        74, 77, 81, 86, 81, 77, 74, 77, 70, 74, 77, 74, 73, 76, 81, 76,
      ],
      bass: [
        38, 50, 38, 50, 38, 50, 38, 50, 46, 58, 46, 58, 48, 60, 48, 60,
        38, 50, 38, 50, 41, 53, 41, 53, 46, 58, 46, 58, 45, 57, 45, 57,
      ],
      kick:  [1, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1],
      hat:   [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    },
  },

  // 1: Giga-Staubsauger — mystischer C-Moll Synth-Arpeggio -> wuchtiger Boss-Track
  1: {
    mobs: {
      bpm: 128,
      leadWave: "square",
      bassWave: "triangle",
      arpWave: "square",
      lead: [
        72, 0, 75, 0, 79, 0, 75, 0, 74, 0, 72, 0, 70, 0, 67, 0,
        68, 0, 72, 0, 75, 0, 74, 72, 74, 0, 79, 0, 74, 0, 0, 0,
      ],
      arp: [
        60, 63, 67, 72, 67, 63, 60, 63, 58, 62, 65, 70, 65, 62, 58, 62,
        56, 60, 63, 68, 63, 60, 56, 60, 55, 59, 62, 67, 62, 59, 55, 59,
      ],
      bass: [
        48, 0, 48, 0, 48, 0, 55, 0, 46, 0, 46, 0, 46, 0, 53, 0,
        44, 0, 44, 0, 44, 0, 51, 0, 43, 0, 43, 0, 43, 0, 50, 0,
      ],
      kick:  [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 0],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0],
      hat:   [0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1],
    },
    boss: {
      bpm: 152,
      leadWave: "sawtooth",
      bassWave: "sawtooth",
      arpWave: "square",
      lead: [
        72, 0, 72, 75, 79, 0, 78, 75, 72, 0, 70, 72, 75, 0, 74, 0,
        79, 0, 80, 79, 75, 74, 72, 70, 68, 0, 70, 72, 74, 0, 79, 0,
      ],
      arp: [
        60, 67, 72, 75, 60, 67, 72, 75, 58, 65, 70, 74, 58, 65, 70, 74,
        56, 63, 68, 72, 56, 63, 68, 72, 55, 62, 67, 71, 55, 62, 67, 71,
      ],
      bass: [
        36, 36, 48, 36, 36, 36, 48, 36, 34, 34, 46, 34, 34, 34, 46, 34,
        32, 32, 44, 32, 32, 32, 44, 32, 31, 31, 43, 31, 43, 46, 47, 43,
      ],
      kick:  [1, 0, 1, 0, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 0],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1],
      hat:   [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    },
  },

  // 2: Dr. Pieks — epischer, kuehler E-Moll Action-Track -> Grusel-Klinik-Hymne
  2: {
    mobs: {
      bpm: 138,
      leadWave: "square",
      bassWave: "sawtooth",
      arpWave: "triangle",
      lead: [
        76, 0, 79, 0, 78, 0, 74, 0, 76, 0, 71, 0, 72, 74, 71, 0,
        76, 0, 79, 81, 83, 0, 81, 79, 78, 0, 76, 74, 76, 0, 0, 0,
      ],
      arp: [
        64, 67, 71, 76, 71, 67, 64, 67, 60, 64, 67, 72, 67, 64, 60, 64,
        62, 66, 69, 74, 69, 66, 62, 66, 59, 63, 66, 71, 66, 63, 59, 63,
      ],
      bass: [
        40, 52, 40, 52, 40, 52, 40, 52, 48, 60, 48, 60, 48, 60, 48, 60,
        50, 62, 50, 62, 50, 62, 50, 62, 47, 59, 47, 59, 47, 59, 47, 59,
      ],
      kick:  [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0],
      hat:   [1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1],
    },
    boss: {
      bpm: 162,
      leadWave: "sawtooth",
      bassWave: "sawtooth",
      arpWave: "square",
      lead: [
        76, 76, 79, 83, 81, 0, 79, 78, 76, 74, 72, 74, 76, 0, 71, 0,
        83, 0, 84, 83, 81, 79, 78, 76, 78, 79, 81, 78, 76, 0, 83, 0,
      ],
      arp: [
        64, 71, 76, 79, 64, 71, 76, 79, 60, 67, 72, 76, 62, 69, 74, 78,
        64, 71, 76, 83, 60, 67, 72, 79, 62, 69, 74, 81, 59, 66, 71, 78,
      ],
      bass: [
        40, 40, 52, 40, 40, 40, 52, 40, 48, 48, 60, 48, 50, 50, 62, 50,
        40, 40, 52, 40, 48, 48, 60, 48, 50, 50, 62, 50, 47, 47, 59, 47,
      ],
      kick:  [1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 1, 0, 1, 1, 0, 1],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1],
      hat:   [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    },
  },

  // 3: Schatten-Jaeger — duesterer F#-Phrygisch/Harmonisch-Moll Jagd-Nightmare!
  3: {
    mobs: {
      bpm: 148,
      leadWave: "sawtooth",
      bassWave: "sawtooth",
      arpWave: "square",
      lead: [
        66, 0, 67, 69, 73, 0, 74, 73, 71, 69, 67, 66, 65, 0, 66, 0,
        73, 0, 74, 76, 78, 0, 77, 74, 73, 71, 69, 67, 66, 0, 73, 0,
      ],
      arp: [
        66, 69, 73, 78, 73, 69, 66, 69, 62, 66, 69, 74, 69, 66, 62, 66,
        61, 65, 68, 73, 68, 65, 61, 65, 66, 69, 73, 78, 73, 69, 66, 69,
      ],
      bass: [
        42, 42, 54, 42, 42, 42, 54, 42, 38, 38, 50, 38, 38, 38, 50, 38,
        37, 37, 49, 37, 37, 37, 49, 37, 42, 42, 54, 42, 43, 42, 40, 37,
      ],
      kick:  [1, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0],
      hat:   [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    },
    boss: {
      bpm: 170,
      leadWave: "sawtooth",
      bassWave: "sawtooth",
      arpWave: "square",
      lead: [
        78, 77, 74, 73, 78, 0, 79, 78, 76, 74, 73, 71, 73, 0, 66, 0,
        85, 84, 81, 79, 78, 76, 74, 73, 74, 76, 78, 79, 81, 78, 85, 0,
      ],
      arp: [
        66, 73, 78, 81, 66, 73, 78, 81, 62, 69, 74, 78, 61, 68, 73, 77,
        66, 73, 78, 85, 62, 69, 74, 81, 64, 71, 76, 83, 61, 68, 73, 80,
      ],
      bass: [
        42, 54, 42, 54, 43, 55, 42, 54, 38, 50, 38, 50, 37, 49, 37, 49,
        42, 54, 42, 54, 38, 50, 38, 50, 40, 52, 40, 52, 37, 49, 43, 49,
      ],
      kick:  [1, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1],
      snare: [0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1],
      hat:   [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    },
  },
};

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

let musicBus: GainNode | null = null;
let musicNoiseBuf: AudioBuffer | null = null;
let musicTimer: number | null = null;
let musicRunning = false;
let musicDiff = 0;
let musicMode: ArenaMusicMode = "mobs";
let musicEnraged = false;
let musicDucked = false;
let musicStep = 0;
let musicNextTime = 0;

function targetMusicGain(): number {
  if (audioSettings.muted || audioSettings.musicVolume <= 0.001) return 0.0001;
  return audioSettings.musicVolume * (musicDucked ? 0.28 : 1);
}

function ensureMusicNodes(c: AudioContext) {
  if (!musicBus || musicBus.context !== c) {
    musicBus = c.createGain();
    musicBus.gain.setValueAtTime(targetMusicGain(), c.currentTime);
    musicBus.connect(c.destination);
  }
  if (!musicNoiseBuf || musicNoiseBuf.sampleRate !== c.sampleRate) {
    const len = Math.floor(c.sampleRate * 0.2);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    musicNoiseBuf = buf;
  }
}

function syncMusicGain() {
  if (!ctx || !musicBus) return;
  musicBus.gain.setTargetAtTime(targetMusicGain(), ctx.currentTime, 0.04);
}

function scheduleNote(
  c: AudioContext,
  when: number,
  freq: number,
  dur: number,
  wave: OscillatorType,
  vol: number,
  filterHz?: number,
) {
  if (!musicBus) return;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, when);

  g.gain.setValueAtTime(0.0001, when);
  g.gain.linearRampToValueAtTime(vol, when + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0008, when + dur);

  if (filterHz) {
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(filterHz, when);
    osc.connect(f);
    f.connect(g);
  } else {
    osc.connect(g);
  }
  g.connect(musicBus);
  osc.start(when);
  osc.stop(when + dur + 0.02);
}

function scheduleKick(c: AudioContext, when: number, vol: number) {
  if (!musicBus) return;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(135, when);
  osc.frequency.exponentialRampToValueAtTime(42, when + 0.09);
  g.gain.setValueAtTime(vol, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.11);
  osc.connect(g);
  g.connect(musicBus);
  osc.start(when);
  osc.stop(when + 0.12);
}

function scheduleDrumNoise(c: AudioContext, when: number, dur: number, vol: number, type: BiquadFilterType, freq: number) {
  if (!musicBus || !musicNoiseBuf) return;
  const src = c.createBufferSource();
  src.buffer = musicNoiseBuf;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, when);
  const g = c.createGain();
  g.gain.setValueAtTime(vol, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + dur);
  src.connect(f);
  f.connect(g);
  g.connect(musicBus);
  src.start(when);
  src.stop(when + dur + 0.01);
}

function pumpArenaMusic() {
  if (!musicRunning) return;
  const c = getCtx();
  if (!c || c.state !== "running") return;
  ensureMusicNodes(c);

  const track = (ARENA_TRACKS[musicDiff] ?? ARENA_TRACKS[0])[musicMode];
  const effBpm = track.bpm * (musicMode === "boss" && musicEnraged ? 1.08 : 1);
  const stepDur = 60 / effBpm / 4; // 16tel

  if (musicNextTime < c.currentTime - 0.15) {
    musicNextTime = c.currentTime + 0.02;
  }

  while (musicNextTime < c.currentTime + 0.14) {
    const i = musicStep % 32;
    const t = musicNextTime;

    const leadMidi = track.lead[i];
    if (leadMidi > 0) {
      scheduleNote(c, t, midiToFreq(leadMidi), stepDur * 1.45, track.leadWave, 0.042, 2600);
    }

    const arpMidi = track.arp[i];
    if (arpMidi > 0) {
      scheduleNote(c, t, midiToFreq(arpMidi), stepDur * 0.85, track.arpWave, 0.02, 2200);
    }

    const bassMidi = track.bass[i];
    if (bassMidi > 0) {
      scheduleNote(c, t, midiToFreq(bassMidi), stepDur * 1.15, track.bassWave, 0.055, 780);
    }

    if (track.kick[i]) scheduleKick(c, t, 0.085);
    if (track.snare[i]) scheduleDrumNoise(c, t, 0.09, 0.042, "bandpass", 1500);
    if (track.hat[i]) scheduleDrumNoise(c, t, 0.028, 0.016, "highpass", 6500);

    musicNextTime += stepDur;
    musicStep = (musicStep + 1) % 32;
  }
}

export function startArenaMusic(difficulty: number, mode: ArenaMusicMode = "mobs") {
  musicDiff = Math.max(0, Math.min(3, Math.floor(difficulty)));
  musicMode = mode;
  musicEnraged = false;
  musicDucked = false;
  musicStep = 0;
  musicRunning = true;

  const c = getCtx();
  if (c) {
    ensureMusicNodes(c);
    syncMusicGain();
    musicNextTime = c.currentTime + 0.03;
  }

  if (musicTimer !== null) window.clearInterval(musicTimer);
  musicTimer = window.setInterval(pumpArenaMusic, 40);
  pumpArenaMusic();
}

export function setArenaMusicState(opts: { mode?: ArenaMusicMode; enraged?: boolean; ducked?: boolean }) {
  const modeChanged = opts.mode !== undefined && opts.mode !== musicMode;
  if (opts.mode !== undefined) musicMode = opts.mode;
  if (opts.enraged !== undefined) musicEnraged = opts.enraged;
  if (opts.ducked !== undefined) {
    musicDucked = opts.ducked;
    syncMusicGain();
  }
  if (modeChanged) {
    musicStep = 0;
    if (ctx) musicNextTime = Math.max(musicNextTime, ctx.currentTime + 0.02);
  }
}

export function stopArenaMusic() {
  musicRunning = false;
  if (musicTimer !== null) {
    window.clearInterval(musicTimer);
    musicTimer = null;
  }
  if (ctx && musicBus) {
    musicBus.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05);
  }
}

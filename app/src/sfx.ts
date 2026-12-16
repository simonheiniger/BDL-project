// Kleiner 8-Bit WebAudio Chiptune-Synthesizer fuer Retro-Minispiele (0 Abhaengigkeiten)

let ctx: AudioContext | null = null;
let muted = false;

function getCtx(): AudioContext | null {
  if (muted || typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

export function isSfxMuted() {
  return muted;
}

export function toggleSfxMuted(): boolean {
  muted = !muted;
  return muted;
}

function tone(freq: number, dur: number, type: OscillatorType = "square", gain = 0.08, endFreq?: number, delay = 0) {
  const c = getCtx();
  if (!c) return;
  const now = c.currentTime + delay;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
  g.gain.setValueAtTime(gain, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + dur);
  osc.connect(g);
  g.connect(c.destination);
  osc.start(now);
  osc.stop(now + dur + 0.01);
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
};

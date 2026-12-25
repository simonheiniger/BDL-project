import { useEffect, useRef, useState } from "react";
import { ArcadeHud, type NewGameProps } from "./NewMiniGames";
import { PixelIcon } from "./PixelIcons";
import { sfx } from "../sfx";

function seededRng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 480x270 = echtes 16:9 16-Bit-SNES-Pixel-Art-Raster (skaliert knackscharf bis 900px)
const VIEW_W = 480;
const VIEW_H = 270;
const WORLD_W = 1280;
const MAX_CAM = WORLD_W - VIEW_W;
const ROUND_MS = 60000;
const MAX_AMMO = 8;

type Chicken = {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseY: number;
  tier: 0 | 1 | 2; // 0=nah (+5), 1=mittel (+10), 2=fern (+25)
  kind: "normal" | "gold" | "peeker" | "soot" | "castle";
  peekTimer?: number;
  peekY?: number;
  flap: number;
  dead: boolean;
  rot: number;
  fallVy: number;
};

type SkyEvent = {
  active: boolean;
  kind: "zeppelin" | "biplane" | "ufo";
  x: number;
  y: number;
  vx: number;
  hit: boolean;
};

type Feather = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  life: number;
  size: number;
};

type FloatPop = {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
};

type MuzzleFlash = { x: number; y: number; life: number };
type Cloud = { x: number; y: number; size: number; speed: number };

const PEEK_SPOTS = [150, 390, 620, 880, 1110];
const TREE_X = [90, 290, 520, 760, 990, 1185];
const BUSH_X = [60, 150, 390, 620, 810, 880, 1110, 1220];
const COTTAGE_X = 215;
const SCARECROW_X = 455;
const SIGN_X = 675;
const WINDMILL_X = 910;
const CASTLE_X = 560; // im Parallax-Layer (0.38x)
const MUSHROOM_X = 335;
const SPIDER_TREE_X = 760;

/** 16-Bit SNES Pixel-Moorhuhn mit mehrfarbiger Schattierung, dunkler Outline & 3-Frame-Flatterflügel */
function drawPixelMoorhuhn(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  dir: 1 | -1,
  flapPhase: number,
  opts: { dead?: boolean; rot?: number; kind?: Chicken["kind"] },
) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  if (opts.rot) ctx.rotate(opts.rot);
  ctx.scale(dir * scale, scale);

  const isGold = opts.kind === "gold";
  const isSoot = opts.kind === "soot";
  const isPeeker = opts.kind === "peeker";
  const isCastle = opts.kind === "castle";

  const out = "#181425";
  const cDark = isGold ? "#b45309" : isSoot ? "#1f2937" : "#6b3114";
  const cMid = isGold ? "#f59e0b" : isSoot ? "#374151" : "#a85224";
  const cHi = isGold ? "#fef08a" : isSoot ? "#6b7280" : "#df8b46";
  const cBelly = isGold ? "#fffbeb" : isSoot ? "#9ca3af" : "#f6d4a4";
  const cComb = "#e11d48";
  const cCombHi = "#fb7185";
  const cBeak = "#fbbf24";
  const cBeakDark = "#d97706";

  // Schwanzfedern (gestuft)
  ctx.fillStyle = out;
  ctx.fillRect(-15, -4, 6, 8);
  ctx.fillStyle = cDark;
  ctx.fillRect(-14, -3, 5, 6);
  ctx.fillStyle = cMid;
  ctx.fillRect(-14, -3, 4, 2);
  ctx.fillRect(-13, 0, 3, 2);

  // Beine (hängend beim Fliegen)
  if (!isPeeker && !isCastle) {
    ctx.fillStyle = out;
    ctx.fillRect(-5, 6, 3, 6);
    ctx.fillRect(1, 6, 3, 6);
    ctx.fillStyle = cBeak;
    ctx.fillRect(-4, 6, 1, 5);
    ctx.fillRect(2, 6, 1, 5);
    ctx.fillRect(-6, 10, 4, 2);
    ctx.fillRect(0, 10, 4, 2);
  }

  // Körper (16-Bit mehrstufig schattiert)
  ctx.fillStyle = out;
  ctx.fillRect(-11, -6, 20, 14);
  ctx.fillRect(-10, -7, 18, 16);
  ctx.fillStyle = cDark;
  ctx.fillRect(-10, -5, 18, 12);
  ctx.fillStyle = cMid;
  ctx.fillRect(-10, -6, 17, 10);
  ctx.fillStyle = cHi;
  ctx.fillRect(-8, -6, 13, 4);
  ctx.fillStyle = cBelly;
  ctx.fillRect(-5, 1, 10, 5);

  // Flügel (3-Frame-Pixel-Animation)
  if (!isPeeker && !isCastle) {
    const wf = Math.sin(flapPhase);
    if (wf > 0.35) {
      // Flügel hoch
      ctx.fillStyle = out;
      ctx.fillRect(-9, -15, 12, 10);
      ctx.fillStyle = cDark;
      ctx.fillRect(-8, -14, 10, 8);
      ctx.fillStyle = cMid;
      ctx.fillRect(-8, -14, 9, 5);
      ctx.fillStyle = cHi;
      ctx.fillRect(-7, -14, 7, 2);
    } else if (wf < -0.35) {
      // Flügel runter
      ctx.fillStyle = out;
      ctx.fillRect(-9, -1, 12, 9);
      ctx.fillStyle = cDark;
      ctx.fillRect(-8, 0, 10, 7);
      ctx.fillStyle = cMid;
      ctx.fillRect(-7, 0, 8, 4);
    } else {
      // Flügel mitte
      ctx.fillStyle = out;
      ctx.fillRect(-10, -7, 13, 7);
      ctx.fillStyle = cDark;
      ctx.fillRect(-9, -6, 11, 5);
      ctx.fillStyle = cHi;
      ctx.fillRect(-8, -6, 9, 2);
    }
  }

  // Hals & Kopf
  ctx.fillStyle = out;
  ctx.fillRect(3, -14, 12, 12);
  ctx.fillRect(4, -15, 10, 14);
  ctx.fillStyle = cMid;
  ctx.fillRect(4, -13, 10, 10);
  ctx.fillStyle = cHi;
  ctx.fillRect(5, -14, 8, 5);

  // Kopfbedeckung: Krone (Gold), Ritterhelm (Burg-Huhn) oder roter Kamm
  if (isGold) {
    ctx.fillStyle = out;
    ctx.fillRect(5, -19, 9, 6);
    ctx.fillStyle = "#fde047";
    ctx.fillRect(6, -18, 1, 4);
    ctx.fillRect(9, -19, 2, 5);
    ctx.fillRect(12, -18, 1, 4);
    ctx.fillRect(6, -15, 7, 2);
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(9, -16, 1, 1);
  } else if (isCastle) {
    ctx.fillStyle = out;
    ctx.fillRect(3, -18, 12, 7);
    ctx.fillStyle = "#94a3b8";
    ctx.fillRect(4, -17, 10, 5);
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(5, -17, 6, 2);
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(7, -20, 4, 2);
  } else {
    ctx.fillStyle = out;
    ctx.fillRect(5, -18, 8, 5);
    ctx.fillStyle = cComb;
    ctx.fillRect(6, -17, 2, 3);
    ctx.fillRect(8, -18, 2, 4);
    ctx.fillRect(10, -17, 2, 3);
    ctx.fillStyle = cCombHi;
    ctx.fillRect(8, -18, 1, 1);
  }

  // Schnabel & Kehllappen
  ctx.fillStyle = out;
  ctx.fillRect(13, -10, 7, 5);
  ctx.fillStyle = cBeak;
  ctx.fillRect(14, -9, 5, 2);
  ctx.fillStyle = cBeakDark;
  ctx.fillRect(14, -7, 4, 1);
  ctx.fillStyle = out;
  ctx.fillRect(11, -5, 4, 4);
  ctx.fillStyle = cComb;
  ctx.fillRect(12, -4, 2, 2);

  // Typische große Moorhuhn-Glubschaugen
  ctx.fillStyle = out;
  ctx.fillRect(7, -12, 6, 6);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(8, -11, 4, 4);
  if (opts.dead) {
    ctx.fillStyle = out;
    ctx.fillRect(8, -11, 1, 1);
    ctx.fillRect(11, -11, 1, 1);
    ctx.fillRect(9, -10, 2, 2);
    ctx.fillRect(8, -8, 1, 1);
    ctx.fillRect(11, -8, 1, 1);
  } else {
    ctx.fillStyle = out;
    ctx.fillRect(10, -10, 2, 2);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(10, -10, 1, 1);
  }

  ctx.restore();
}

/** 16-Bit SNES Wolke mit 3-Stufen-Pixel-Schattierung (wie im Referenzbild) */
function drawPixelCloud(ctx: CanvasRenderingContext2D, x: number, y: number, w: number) {
  const cx = Math.round(x);
  const cy = Math.round(y);
  const h = Math.round(w * 0.36);
  // Unterer blauer Schatten
  ctx.fillStyle = "#8ecae6";
  ctx.fillRect(cx + 4, cy + h - 4, w - 8, 5);
  ctx.fillRect(cx + 1, cy + h - 7, w - 2, 4);
  // Mittleres Hellblau
  ctx.fillStyle = "#d8f3ff";
  ctx.fillRect(cx + 2, cy + h - 10, w - 4, 6);
  ctx.fillRect(cx + 8, cy + 2, w - 16, h - 6);
  // Helles Weiß oben
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(cx + 6, cy + 4, w - 12, h - 11);
  ctx.fillRect(cx + Math.round(w * 0.22), cy - 4, Math.round(w * 0.36), 10);
  ctx.fillRect(cx + Math.round(w * 0.48), cy - 1, Math.round(w * 0.28), 8);
}

/** 16-Bit SNES Burg mit roten Spitzdächern, Zinnen, Stein-Schattierung & wehenden Fahnen */
function drawPixelCastle(ctx: CanvasRenderingContext2D, x: number, y: number, flagShot: boolean, now: number) {
  const cx = Math.round(x);
  const cy = Math.round(y);
  const out = "#181425";
  const stDark = "#4b5563";
  const stMid = "#7c8aa0";
  const stHi = "#cbd5e1";
  const roofDark = "#991b1b";
  const roofHi = "#ef4444";

  // Hauptmauer
  ctx.fillStyle = out;
  ctx.fillRect(cx + 14, cy + 32, 54, 42);
  ctx.fillStyle = stMid;
  ctx.fillRect(cx + 16, cy + 34, 50, 38);
  ctx.fillStyle = stHi;
  ctx.fillRect(cx + 16, cy + 34, 18, 38);
  ctx.fillStyle = stDark;
  ctx.fillRect(cx + 50, cy + 34, 16, 38);

  // Zinnen auf Hauptmauer
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = out;
    ctx.fillRect(cx + 15 + i * 11, cy + 27, 8, 7);
    ctx.fillStyle = i < 2 ? stHi : stMid;
    ctx.fillRect(cx + 16 + i * 11, cy + 28, 6, 5);
  }

  // Linker Turm
  ctx.fillStyle = out;
  ctx.fillRect(cx, cy + 24, 22, 50);
  ctx.fillStyle = stMid;
  ctx.fillRect(cx + 2, cy + 26, 18, 46);
  ctx.fillStyle = stHi;
  ctx.fillRect(cx + 2, cy + 26, 7, 46);
  ctx.fillStyle = stDark;
  ctx.fillRect(cx + 14, cy + 26, 6, 46);
  // Rotes Spitzdach links
  for (let r = 0; r < 14; r++) {
    const rw = Math.max(2, 24 - r * 2);
    const rx = cx - 1 + r;
    ctx.fillStyle = out;
    ctx.fillRect(rx - 1, cy + 24 - r, rw + 2, 2);
    ctx.fillStyle = r % 2 === 0 ? roofHi : roofDark;
    ctx.fillRect(rx, cy + 24 - r, Math.max(1, Math.floor(rw * 0.55)), 1);
    ctx.fillStyle = roofDark;
    ctx.fillRect(rx + Math.floor(rw * 0.55), cy + 24 - r, Math.ceil(rw * 0.45), 1);
  }

  // Rechter hoher Hauptturm
  ctx.fillStyle = out;
  ctx.fillRect(cx + 30, cy + 8, 24, 30);
  ctx.fillStyle = stMid;
  ctx.fillRect(cx + 32, cy + 10, 20, 26);
  ctx.fillStyle = stHi;
  ctx.fillRect(cx + 32, cy + 10, 8, 26);
  ctx.fillStyle = stDark;
  ctx.fillRect(cx + 46, cy + 10, 6, 26);
  // Rotes Spitzdach Mitte
  for (let r = 0; r < 16; r++) {
    const rw = Math.max(2, 28 - r * 2);
    const rx = cx + 28 + r;
    ctx.fillStyle = out;
    ctx.fillRect(rx - 1, cy + 8 - r, rw + 2, 2);
    ctx.fillStyle = roofHi;
    ctx.fillRect(rx, cy + 8 - r, Math.max(1, Math.floor(rw * 0.5)), 1);
    ctx.fillStyle = roofDark;
    ctx.fillRect(rx + Math.floor(rw * 0.5), cy + 8 - r, Math.ceil(rw * 0.5), 1);
  }

  // Rechter Außenturm
  ctx.fillStyle = out;
  ctx.fillRect(cx + 62, cy + 28, 18, 46);
  ctx.fillStyle = stMid;
  ctx.fillRect(cx + 64, cy + 30, 14, 42);
  ctx.fillStyle = stDark;
  ctx.fillRect(cx + 72, cy + 30, 6, 42);
  for (let r = 0; r < 11; r++) {
    const rw = Math.max(2, 20 - r * 2);
    const rx = cx + 61 + r;
    ctx.fillStyle = out;
    ctx.fillRect(rx - 1, cy + 28 - r, rw + 2, 2);
    ctx.fillStyle = roofHi;
    ctx.fillRect(rx, cy + 28 - r, Math.max(1, Math.floor(rw * 0.5)), 1);
    ctx.fillStyle = roofDark;
    ctx.fillRect(rx + Math.floor(rw * 0.5), cy + 28 - r, Math.ceil(rw * 0.5), 1);
  }

  // Burgtor & Fenster
  ctx.fillStyle = out;
  ctx.fillRect(cx + 34, cy + 52, 14, 20);
  ctx.fillStyle = "#312e47";
  ctx.fillRect(cx + 36, cy + 54, 10, 18);
  ctx.fillStyle = out;
  ctx.fillRect(cx + 40, cy + 54, 2, 18);
  ctx.fillRect(cx + 9, cy + 38, 4, 8);
  ctx.fillRect(cx + 39, cy + 18, 5, 9);
  ctx.fillRect(cx + 69, cy + 40, 4, 7);

  // Fahne auf linkem Turm (abschießbar als Easter Egg!)
  const fWave = Math.floor(now / 180) % 2;
  ctx.fillStyle = out;
  ctx.fillRect(cx + 10, cy + 2, 2, 10);
  if (!flagShot) {
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(cx + 1, cy + 2 + fWave, 9, 4);
    ctx.fillStyle = "#fca5a5";
    ctx.fillRect(cx + 3, cy + 2 + fWave, 5, 1);
  }
}

export function MoorhuhnGame({ seed, onDone }: NewGameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const doneRef = useRef(false);
  const rngRef = useRef<() => number>(seededRng(`${seed}:moorhuhn16`));

  const stateRef = useRef({
    started: false,
    leftMs: ROUND_MS,
    score: 0,
    hits: 0,
    shots: 0,
    combo: 0,
    ammo: MAX_AMMO,
    reloadMs: 0,
    emptyFlash: 0,
    camX: Math.round(MAX_CAM / 2),
    panDir: 0 as -1 | 0 | 1,
    mouseX: VIEW_W / 2,
    mouseY: VIEW_H / 2,
    mouseIn: false,
    recoil: 0,
    shake: 0,
    windmillAng: 0,
    windmillSpeed: 1.15,
    windmillBirdAlive: true,
    scarecrowStage: 0, // 0=intakt, 1=Hut weg, 2=Kopf weg, 3=Stroh weg
    castleFlagShot: false,
    chimneyCooldown: 0,
    mushroomAlive: true,
    mushroomTimer: 0,
    signHit: false,
    signWobble: 0,
    spiderY: 164,
    spiderDir: 1,
    spiderAlive: true,
    spiderRespawn: 0,
    secretsFound: new Set<string>(),
    nextId: 1,
    spawnTimer: 0.4,
    peekTimer: 3.0,
    castleBirdTimer: 6.5,
    skyEventTimer: 8.5,
    lastCountdownSec: 6,
    chickens: [] as Chicken[],
    skyEvent: { active: false, kind: "zeppelin", x: -80, y: 52, vx: 32, hit: false } as SkyEvent,
    feathers: [] as Feather[],
    floats: [] as FloatPop[],
    flashes: [] as MuzzleFlash[],
    clouds: [
      { x: 60, y: 24, size: 68, speed: 5 },
      { x: 270, y: 42, size: 84, speed: 3.8 },
      { x: 520, y: 20, size: 74, speed: 4.6 },
      { x: 780, y: 38, size: 92, speed: 3.4 },
      { x: 1060, y: 26, size: 66, speed: 5.2 },
    ] as Cloud[],
  });

  const dragRef = useRef<{ id: number; startX: number; startCam: number; moved: boolean } | null>(null);
  const [started, setStarted] = useState(false);
  const [hud, setHud] = useState({ left: "60.0s", score: 0, ammo: MAX_AMMO, combo: 0, secrets: 0, reloading: false });

  function finish(finalScore: number) {
    if (doneRef.current) return;
    doneRef.current = true;
    sfx.win();
    onDone(finalScore);
  }

  function triggerReload() {
    const st = stateRef.current;
    if (doneRef.current || st.reloadMs > 0 || st.ammo === MAX_AMMO) return;
    st.reloadMs = 500;
    st.emptyFlash = 0;
    sfx.reload();
  }

  function addBurst(st: typeof stateRef.current, x: number, y: number, colors: string[], count = 14) {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 35 + Math.random() * 95;
      st.feathers.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        color: colors[i % colors.length],
        life: 0.65 + Math.random() * 0.45,
        size: i % 3 === 0 ? 4 : 3,
      });
    }
  }

  function spawnFlyingChicken(st: typeof stateRef.current) {
    const r = rngRef.current;
    const roll = r();
    const isGold = roll < 0.08;
    const tier: 0 | 1 | 2 = isGold ? 2 : roll < 0.36 ? 2 : roll < 0.72 ? 1 : 0;
    const fromLeft = r() < 0.5;
    const speedBase = tier === 2 ? 92 : tier === 1 ? 66 : 46;
    const vx = (fromLeft ? 1 : -1) * (speedBase + r() * 34) * (isGold ? 1.2 : 1);
    const yMin = tier === 2 ? 28 : tier === 1 ? 58 : 96;
    const yMax = tier === 2 ? 95 : tier === 1 ? 148 : 178;
    const baseY = yMin + r() * (yMax - yMin);
    st.chickens.push({
      id: st.nextId++,
      x: fromLeft ? -30 : WORLD_W + 30,
      y: baseY,
      baseY,
      vx,
      vy: 0,
      tier,
      kind: isGold ? "gold" : "normal",
      flap: r() * Math.PI * 2,
      dead: false,
      rot: 0,
      fallVy: 0,
    });
  }

  function spawnPeeker(st: typeof stateRef.current) {
    if (st.chickens.some((c) => c.kind === "peeker" && !c.dead)) return;
    const r = rngRef.current;
    const spot = PEEK_SPOTS[Math.floor(r() * PEEK_SPOTS.length)];
    st.chickens.push({
      id: st.nextId++,
      x: spot,
      y: 256,
      baseY: 256,
      peekY: 214,
      vx: 0,
      vy: 0,
      tier: 0,
      kind: "peeker",
      peekTimer: 2.35,
      flap: 0,
      dead: false,
      rot: 0,
      fallVy: 0,
    });
  }

  function spawnCastleBird(st: typeof stateRef.current) {
    if (st.chickens.some((c) => c.kind === "castle" && !c.dead)) return;
    st.chickens.push({
      id: st.nextId++,
      x: CASTLE_X + 42, // in Parallax-Koordinaten, wird beim Zeichnen & Treffen mit 0.38x behandelt
      y: 122,
      baseY: 122,
      peekY: 103,
      vx: 0,
      vy: 0,
      tier: 2,
      kind: "castle",
      peekTimer: 3.1,
      flap: 0,
      dead: false,
      rot: 0,
      fallVy: 0,
    });
  }

  function fireAt(canvasX: number, canvasY: number) {
    const st = stateRef.current;
    if (doneRef.current) return;
    if (!st.started) {
      st.started = true;
      setStarted(true);
    }
    if (st.reloadMs > 0) return;
    if (st.ammo <= 0) {
      st.emptyFlash = 0.75;
      sfx.empty();
      return;
    }

    st.ammo--;
    st.shots++;
    st.recoil = 1;
    st.shake = 4;
    st.flashes.push({ x: canvasX, y: canvasY, life: 0.09 });
    sfx.shot();

    const worldX = canvasX + st.camX;
    const worldY = canvasY;
    let hitSomething = false;

    // 1. Moorhühner (vorne zuerst)
    const candidates = st.chickens
      .filter((c) => !c.dead)
      .sort((a, b) => a.tier - b.tier);

    for (const c of candidates) {
      const cxScreen = c.kind === "castle" ? c.x - st.camX * 0.38 : c.x - st.camX;
      const scale = c.kind === "peeker" ? 1.85 : c.kind === "castle" ? 0.8 : c.tier === 0 ? 1.45 : c.tier === 1 ? 1.0 : 0.68;
      const hitRx = 18 * scale + 6;
      const hitRy = 15 * scale + 6;
      const dx = canvasX - cxScreen;
      const dy = canvasY - (c.y - 3 * scale);
      if ((dx * dx) / (hitRx * hitRx) + (dy * dy) / (hitRy * hitRy) <= 1) {
        c.dead = true;
        c.fallVy = -90;
        hitSomething = true;
        st.hits++;
        st.combo++;
        const basePts =
          c.kind === "gold"
            ? 50
            : c.kind === "castle"
              ? 35
              : c.kind === "soot"
                ? 25
                : c.kind === "peeker"
                  ? 15
                  : c.tier === 2
                    ? 25
                    : c.tier === 1
                      ? 10
                      : 5;
        const pts = basePts + (st.combo >= 5 ? 5 : 0);
        st.score += pts;
        sfx.chicken();
        if (c.kind === "gold" || c.kind === "castle" || c.tier === 2) sfx.coin();
        if (c.kind === "castle") st.secretsFound.add("castleBird");
        if (c.kind === "soot") st.secretsFound.add("chimney");

        const burstX = c.kind === "castle" ? cxScreen + st.camX : c.x;
        const cols =
          c.kind === "gold"
            ? ["#fde047", "#f59e0b", "#ffffff"]
            : c.kind === "soot"
              ? ["#374151", "#9ca3af", "#181425"]
              : ["#a85224", "#df8b46", "#f6d4a4", "#ffffff"];
        addBurst(st, burstX, c.y, cols, 14);
        st.floats.push({
          x: burstX,
          y: c.y - 12,
          text:
            c.kind === "gold"
              ? `+${pts} GOLD!`
              : c.kind === "castle"
                ? `+${pts} BURG!`
                : c.kind === "soot"
                  ? `+${pts} KAMIN!`
                  : `+${pts}`,
          color: c.kind === "gold" ? "#fde047" : c.kind === "castle" ? "#7fd4e6" : c.tier === 2 ? "#fbbf24" : "#86efac",
          life: 0.95,
        });
        break;
      }
    }

    // 2. Himmels-Event: Zeppelin (+25), Doppeldecker-Banner (+30), Pixel-UFO (+50)
    if (!hitSomething && st.skyEvent.active && !st.skyEvent.hit) {
      const sx = st.skyEvent.x - st.camX * 0.55;
      const sy = st.skyEvent.y;
      if (Math.abs(canvasX - sx) < 30 && Math.abs(canvasY - sy) < 18) {
        st.skyEvent.hit = true;
        st.skyEvent.active = false;
        hitSomething = true;
        st.hits++;
        st.combo++;
        const pts = st.skyEvent.kind === "ufo" ? 50 : st.skyEvent.kind === "biplane" ? 30 : 25;
        const label = st.skyEvent.kind === "ufo" ? "+50 UFO!" : st.skyEvent.kind === "biplane" ? "+30 FLIEGER!" : "+25 ZEPPELIN!";
        st.score += pts;
        st.secretsFound.add(st.skyEvent.kind);
        sfx.coin();
        addBurst(st, sx + st.camX, sy, ["#ef4444", "#fde047", "#38bdf8", "#4ade80"], 18);
        st.floats.push({ x: sx + st.camX, y: sy - 10, text: label, color: "#7fd4e6", life: 1.05 });
      }
    }

    // 3. Easter Egg: Mühlen-Huhn auf dem drehenden Windmühlen-Flügel (+25)
    const hOff = st.camX * 0.72;
    if (!hitSomething && st.windmillBirdAlive) {
      const wmX = WINDMILL_X - hOff;
      const wmY = 132;
      const bx = wmX + Math.cos(st.windmillAng) * 34;
      const by = wmY + Math.sin(st.windmillAng) * 34;
      if (Math.hypot(canvasX - bx, canvasY - by) <= 18) {
        st.windmillBirdAlive = false;
        st.windmillSpeed = 3.2;
        hitSomething = true;
        st.hits++;
        st.combo++;
        st.score += 25;
        st.secretsFound.add("windmill");
        sfx.chicken();
        sfx.coin();
        addBurst(st, bx + st.camX, by, ["#a85224", "#fde047", "#ffffff"], 14);
        st.floats.push({ x: bx + st.camX, y: by - 12, text: "+25 MÜHLE!", color: "#fde047", life: 1.05 });
      }
    }

    // 4. Easter Egg: 3-stufige Vogelscheuche (Hut -> Kopf -> Körper)
    if (!hitSomething && st.scarecrowStage < 3) {
      const scX = SCARECROW_X - hOff;
      const targetY = st.scarecrowStage === 0 ? 156 : st.scarecrowStage === 1 ? 168 : 184;
      if (Math.abs(canvasX - scX) < 18 && Math.abs(canvasY - targetY) < 14) {
        st.scarecrowStage++;
        hitSomething = true;
        st.hits++;
        st.combo++;
        st.score += 25;
        st.secretsFound.add("scarecrow");
        sfx.coin();
        addBurst(st, scX + st.camX, targetY, ["#fbbf24", "#d97706", "#ef4444"], 12);
        const txt = st.scarecrowStage === 1 ? "+25 HUT!" : st.scarecrowStage === 2 ? "+25 KOPF!" : "+25 STROH!";
        st.floats.push({ x: scX + st.camX, y: targetY - 12, text: txt, color: "#fde047", life: 1.05 });
      }
    }

    // 5. Easter Egg: Hütten-Kamin schießen -> Kamin-Huhn schießt heraus!
    if (!hitSomething && st.chimneyCooldown <= 0) {
      const chimX = COTTAGE_X + 44 - hOff;
      const chimY = 138;
      if (Math.abs(canvasX - chimX) < 14 && Math.abs(canvasY - chimY) < 14) {
        st.chimneyCooldown = 7;
        hitSomething = true;
        sfx.spring();
        st.chickens.push({
          id: st.nextId++,
          x: chimX + st.camX,
          y: chimY - 6,
          baseY: chimY - 38,
          vx: (rngRef.current() < 0.5 ? -1 : 1) * 76,
          vy: -40,
          tier: 1,
          kind: "soot",
          flap: 0,
          dead: false,
          rot: 0,
          fallVy: 0,
        });
        addBurst(st, chimX + st.camX, chimY, ["#374151", "#9ca3af", "#ffffff"], 10);
        st.floats.push({ x: chimX + st.camX, y: chimY - 12, text: "KAMIN-HUHN!", color: "#e2e8f0", life: 0.9 });
      }
    }

    // 6. Easter Egg: Rot-weißer 16-Bit-Pilz (+20)
    if (!hitSomething && st.mushroomAlive) {
      const mx = MUSHROOM_X - hOff;
      const my = 198;
      if (Math.abs(canvasX - mx) < 14 && Math.abs(canvasY - my) < 14) {
        st.mushroomAlive = false;
        st.mushroomTimer = 14;
        hitSomething = true;
        st.hits++;
        st.combo++;
        st.score += 20;
        st.secretsFound.add("mushroom");
        sfx.coin();
        addBurst(st, mx + st.camX, my, ["#ef4444", "#ffffff", "#fde68a"], 12);
        st.floats.push({ x: mx + st.camX, y: my - 12, text: "+20 PILZ!", color: "#f87171", life: 1.0 });
      }
    }

    // 7. Easter Egg: Baum-Spinne am Faden (+20)
    if (!hitSomething && st.spiderAlive) {
      const spX = SPIDER_TREE_X - st.camX;
      const spY = st.spiderY;
      if (Math.hypot(canvasX - spX, canvasY - spY) <= 15) {
        st.spiderAlive = false;
        st.spiderRespawn = 12;
        hitSomething = true;
        st.hits++;
        st.combo++;
        st.score += 20;
        st.secretsFound.add("spider");
        sfx.coin();
        addBurst(st, worldX, spY, ["#c084fc", "#181425", "#bef264"], 10);
        st.floats.push({ x: worldX, y: spY - 10, text: "+20 SPINNE!", color: "#c084fc", life: 1.0 });
      }
    }

    // 8. Easter Egg: Burg-Fahne (+15)
    if (!hitSomething && !st.castleFlagShot) {
      const fx = CASTLE_X + 6 - st.camX * 0.38;
      const fy = 78;
      if (Math.abs(canvasX - fx) < 14 && Math.abs(canvasY - fy) < 12) {
        st.castleFlagShot = true;
        hitSomething = true;
        st.hits++;
        st.combo++;
        st.score += 15;
        st.secretsFound.add("flag");
        sfx.coin();
        addBurst(st, fx + st.camX, fy, ["#ef4444", "#fca5a5"], 10);
        st.floats.push({ x: fx + st.camX, y: fy - 10, text: "+15 FAHNE!", color: "#fb7185", life: 1.0 });
      }
    }

    // 9. Easter Egg: Holzschild "MOORHUHN" (+15 beim 1. Treffer + Wackeln)
    if (!hitSomething) {
      const sgX = SIGN_X - hOff;
      const sgY = 172;
      if (Math.abs(canvasX - sgX) < 28 && Math.abs(canvasY - sgY) < 12) {
        st.signWobble = 0.5;
        sfx.chop();
        if (!st.signHit) {
          st.signHit = true;
          hitSomething = true;
          st.hits++;
          st.score += 15;
          st.secretsFound.add("sign");
          st.floats.push({ x: sgX + st.camX, y: sgY - 12, text: "+15 SCHILD!", color: "#fbbf24", life: 1.0 });
        }
      }
    }

    if (!hitSomething) st.combo = 0;
  }

  useEffect(() => {
    const keys = new Set<string>();
    const syncPan = () => {
      const left = keys.has("ArrowLeft") || keys.has("KeyA");
      const right = keys.has("ArrowRight") || keys.has("KeyD");
      stateRef.current.panDir = left && !right ? -1 : right && !left ? 1 : 0;
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA" || e.code === "ArrowRight" || e.code === "KeyD") {
        e.preventDefault();
        keys.add(e.code);
        syncPan();
      } else if (e.code === "KeyR" || e.code === "Space") {
        e.preventDefault();
        triggerReload();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (keys.delete(e.code)) syncPan();
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, []);

  useEffect(() => {
    const stInit = stateRef.current;
    if (stInit.chickens.length === 0) {
      for (let i = 0; i < 6; i++) {
        spawnFlyingChicken(stInit);
        const c = stInit.chickens[stInit.chickens.length - 1];
        c.x = 100 + rngRef.current() * (WORLD_W - 200);
      }
    }

    let raf = 0;
    let last = performance.now();
    let hudAcc = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const st = stateRef.current;

      // Kamera-Schwenk
      let camVel = st.panDir * 350;
      if (camVel === 0 && st.mouseIn && !dragRef.current) {
        const edge = 76;
        if (st.mouseX < edge) camVel = -((edge - st.mouseX) / edge) * 330;
        else if (st.mouseX > VIEW_W - edge) camVel = ((st.mouseX - (VIEW_W - edge)) / edge) * 330;
      }
      st.camX = Math.max(0, Math.min(MAX_CAM, st.camX + camVel * dt));

      st.windmillAng += dt * st.windmillSpeed;
      if (st.windmillSpeed > 1.15) st.windmillSpeed = Math.max(1.15, st.windmillSpeed - dt * 0.6);
      if (st.signWobble > 0) st.signWobble = Math.max(0, st.signWobble - dt);
      if (st.chimneyCooldown > 0) st.chimneyCooldown = Math.max(0, st.chimneyCooldown - dt);

      if (!st.mushroomAlive) {
        st.mushroomTimer -= dt;
        if (st.mushroomTimer <= 0) st.mushroomAlive = true;
      }
      if (st.spiderAlive) {
        st.spiderY += st.spiderDir * 22 * dt;
        if (st.spiderY > 196) st.spiderDir = -1;
        if (st.spiderY < 156) st.spiderDir = 1;
      } else {
        st.spiderRespawn -= dt;
        if (st.spiderRespawn <= 0) st.spiderAlive = true;
      }

      for (const cl of st.clouds) {
        cl.x += cl.speed * dt;
        if (cl.x > WORLD_W + 100) cl.x = -100;
      }

      if (st.recoil > 0) st.recoil = Math.max(0, st.recoil - dt * 7);
      if (st.shake > 0) st.shake = Math.max(0, st.shake - dt * 24);
      if (st.emptyFlash > 0) st.emptyFlash = Math.max(0, st.emptyFlash - dt);

      if (st.reloadMs > 0) {
        st.reloadMs -= dt * 1000;
        if (st.reloadMs <= 0) {
          st.reloadMs = 0;
          st.ammo = MAX_AMMO;
        }
      }

      if (st.started && !doneRef.current) {
        st.leftMs = Math.max(0, st.leftMs - dt * 1000);
        const secLeft = Math.ceil(st.leftMs / 1000);
        if (secLeft <= 5 && secLeft > 0 && secLeft < st.lastCountdownSec) {
          st.lastCountdownSec = secLeft;
          sfx.tap();
        }
        if (st.leftMs <= 0) finish(st.score);

        st.spawnTimer -= dt;
        const aliveFlying = st.chickens.filter((c) => !c.dead && c.kind !== "peeker" && c.kind !== "castle").length;
        if (st.spawnTimer <= 0 && aliveFlying < 11) {
          spawnFlyingChicken(st);
          st.spawnTimer = 0.55 + rngRef.current() * 0.65;
        }

        st.peekTimer -= dt;
        if (st.peekTimer <= 0) {
          spawnPeeker(st);
          st.peekTimer = 4.0 + rngRef.current() * 3.0;
        }

        st.castleBirdTimer -= dt;
        if (st.castleBirdTimer <= 0) {
          spawnCastleBird(st);
          st.castleBirdTimer = 8.5 + rngRef.current() * 4.5;
        }

        st.skyEventTimer -= dt;
        if (st.skyEventTimer <= 0 && !st.skyEvent.active) {
          const r = rngRef.current();
          const kind: SkyEvent["kind"] = r < 0.25 ? "ufo" : r < 0.62 ? "biplane" : "zeppelin";
          st.skyEvent = {
            active: true,
            kind,
            x: -60,
            y: kind === "ufo" ? 32 : 42 + rngRef.current() * 30,
            vx: kind === "ufo" ? 95 : kind === "biplane" ? 56 : 30,
            hit: false,
          };
          st.skyEventTimer = 14 + rngRef.current() * 5;
        }
      }

      if (st.skyEvent.active) {
        st.skyEvent.x += st.skyEvent.vx * dt;
        if (st.skyEvent.x > WORLD_W + 90) st.skyEvent.active = false;
      }

      for (const c of st.chickens) {
        if (c.dead) {
          c.fallVy += 420 * dt;
          c.y += c.fallVy * dt;
          c.x += c.vx * 0.25 * dt;
          c.rot += (c.vx >= 0 ? 1 : -1) * 9 * dt;
        } else if (c.kind === "peeker" || c.kind === "castle") {
          c.peekTimer = (c.peekTimer ?? 2) - dt;
          const targetY = c.peekTimer > 0.35 ? (c.peekY ?? 214) : c.baseY + 12;
          c.y += (targetY - c.y) * Math.min(1, dt * 10);
          if (c.peekTimer <= 0 && c.y > c.baseY + 4) c.y = VIEW_H + 80;
        } else {
          c.flap += dt * (c.tier === 2 ? 16 : c.tier === 1 ? 13 : 10);
          c.x += c.vx * dt;
          c.y = c.baseY + Math.sin(c.flap * 0.45) * (c.tier === 2 ? 9 : 6);
        }
      }
      st.chickens = st.chickens.filter((c) => c.x > -70 && c.x < WORLD_W + 70 && c.y < VIEW_H + 55);

      for (const f of st.feathers) {
        f.vy += 120 * dt;
        f.vx *= 0.975;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.life -= dt;
      }
      st.feathers = st.feathers.filter((f) => f.life > 0);

      for (const p of st.floats) {
        p.y -= 28 * dt;
        p.life -= dt;
      }
      st.floats = st.floats.filter((p) => p.life > 0);

      for (const m of st.flashes) m.life -= dt;
      st.flashes = st.flashes.filter((m) => m.life > 0);

      hudAcc += dt;
      if (hudAcc >= 0.08) {
        hudAcc = 0;
        setHud({
          left: `${(st.leftMs / 1000).toFixed(1)}s`,
          score: st.score,
          ammo: st.ammo,
          combo: st.combo,
          secrets: st.secretsFound.size,
          reloading: st.reloadMs > 0,
        });
      }

      // ======================== 16-BIT SNES PIXEL RENDER ========================
      const cv = canvasRef.current;
      const ctx = cv?.getContext("2d");
      if (ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.save();
        if (st.shake > 0.2) {
          ctx.translate(Math.round((Math.random() - 0.5) * st.shake), Math.round((Math.random() - 0.5) * st.shake));
        }

        // 1. 16-Bit Himmel (gestufte SNES-Bänder wie im Referenzbild)
        const skyBands = ["#1d8ef0", "#279cf5", "#35abf9", "#4bb9fc", "#6ec9fd", "#99dcff", "#cdeeff"];
        const bandH = Math.ceil(190 / skyBands.length);
        for (let i = 0; i < skyBands.length; i++) {
          ctx.fillStyle = skyBands[i];
          ctx.fillRect(0, i * bandH, VIEW_W, bandH + 1);
        }

        // 16-Bit Pixel-Sonne mit abgestuften Ringen (wie im Referenzbild)
        const sunX = Math.round(350 - st.camX * 0.12);
        const sunY = 38;
        ctx.fillStyle = "rgba(254, 240, 138, 0.28)";
        ctx.fillRect(sunX - 24, sunY - 24, 48, 48);
        ctx.fillStyle = "#f59e0b";
        ctx.fillRect(sunX - 18, sunY - 12, 36, 24);
        ctx.fillRect(sunX - 12, sunY - 18, 24, 36);
        ctx.fillStyle = "#fde047";
        ctx.fillRect(sunX - 15, sunY - 10, 30, 20);
        ctx.fillRect(sunX - 10, sunY - 15, 20, 30);
        ctx.fillStyle = "#fffbeb";
        ctx.fillRect(sunX - 11, sunY - 8, 22, 16);
        ctx.fillRect(sunX - 8, sunY - 11, 16, 22);

        // Große flauschige 16-Bit-Wolken
        for (const cl of st.clouds) {
          const cx = cl.x - st.camX * 0.2;
          if (cx < -110 || cx > VIEW_W + 110) continue;
          drawPixelCloud(ctx, cx, cl.y, cl.size);
        }

        // 2. Ferne Highland-Berge & 16-Bit-SNES-Schloss (0.38x Parallax)
        const mOff = st.camX * 0.38;
        ctx.fillStyle = "#5b79a8";
        ctx.beginPath();
        ctx.moveTo(0, 200);
        const peaks = [
          [0, 152], [90, 114], [185, 146], [290, 102], [405, 140],
          [520, 116], [640, 146], [760, 106], [890, 142], [1020, 118], [1160, 152],
        ];
        for (const [px, py] of peaks) ctx.lineTo(Math.round(px - mOff), py);
        ctx.lineTo(VIEW_W + 20, 200);
        ctx.closePath();
        ctx.fill();

        // Burg-Huhn (hinter Zinnen)
        for (const c of st.chickens) {
          if (c.kind === "castle") {
            drawPixelMoorhuhn(ctx, c.x - mOff, c.y, 0.82, 1, 0, { dead: c.dead, rot: c.rot, kind: "castle" });
          }
        }

        // 16-Bit Schloss mit roten Türmen
        const castScreenX = CASTLE_X - mOff;
        if (castScreenX > -100 && castScreenX < VIEW_W + 100) {
          drawPixelCastle(ctx, castScreenX, 76, st.castleFlagShot, now);
        }

        // Himmels-Event (Zeppelin / Doppeldecker / Pixel-UFO)
        if (st.skyEvent.active && !st.skyEvent.hit) {
          const sx = Math.round(st.skyEvent.x - st.camX * 0.55);
          const sy = Math.round(st.skyEvent.y);
          if (st.skyEvent.kind === "zeppelin") {
            ctx.fillStyle = "#181425";
            ctx.fillRect(sx - 20, sy - 10, 40, 18);
            ctx.fillStyle = "#ef4444";
            ctx.fillRect(sx - 18, sy - 8, 36, 14);
            ctx.fillStyle = "#fde047";
            ctx.fillRect(sx - 18, sy - 3, 36, 4);
            ctx.fillStyle = "#78350f";
            ctx.fillRect(sx - 6, sy + 8, 12, 5);
          } else if (st.skyEvent.kind === "biplane") {
            // Roter Pixel-Doppeldecker mit Banner
            ctx.fillStyle = "#181425";
            ctx.fillRect(sx - 14, sy - 6, 26, 10);
            ctx.fillStyle = "#dc2626";
            ctx.fillRect(sx - 12, sy - 4, 22, 6);
            ctx.fillStyle = "#fde047";
            ctx.fillRect(sx - 6, sy - 8, 14, 3);
            ctx.fillRect(sx - 6, sy + 2, 14, 3);
            // Banner hinterhergezogen
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(sx - 44, sy - 5, 26, 9);
            ctx.fillStyle = "#181425";
            ctx.fillRect(sx - 18, sy - 1, 5, 1);
            ctx.font = "bold 6px Silkscreen, monospace";
            ctx.textAlign = "center";
            ctx.fillText("BONUS", sx - 31, sy + 2);
          } else {
            // Pixel-UFO
            ctx.fillStyle = "#181425";
            ctx.fillRect(sx - 15, sy - 4, 30, 10);
            ctx.fillStyle = "#94a3b8";
            ctx.fillRect(sx - 14, sy - 2, 28, 6);
            ctx.fillStyle = "#38bdf8";
            ctx.fillRect(sx - 7, sy - 7, 14, 6);
            ctx.fillStyle = Math.floor(now / 120) % 2 ? "#4ade80" : "#fde047";
            ctx.fillRect(sx - 10, sy, 3, 2);
            ctx.fillRect(sx - 1, sy, 3, 2);
            ctx.fillRect(sx + 8, sy, 3, 2);
          }
        }

        // Ferne Moorhühner (tier 2)
        for (const c of st.chickens) {
          if (c.tier === 2 && c.kind !== "castle") {
            drawPixelMoorhuhn(ctx, c.x - st.camX, c.y, 0.68, c.vx >= 0 ? 1 : -1, c.flap, {
              dead: c.dead,
              rot: c.rot,
              kind: c.kind,
            });
          }
        }

        // 3. 16-Bit Grüne Hügel mit abgestufter Rasen-Kante (0.72x Parallax)
        const hOff = st.camX * 0.72;
        ctx.fillStyle = "#2d8a3e";
        ctx.beginPath();
        ctx.moveTo(0, VIEW_H);
        for (let wx = -20; wx <= 1100; wx += 24) {
          const hy = Math.round(166 + Math.sin(wx * 0.011) * 14 + Math.cos(wx * 0.022) * 7);
          ctx.lineTo(Math.round(wx - hOff), hy);
        }
        ctx.lineTo(VIEW_W + 20, VIEW_H);
        ctx.closePath();
        ctx.fill();

        // Steinhütte mit Kamin-Easter-Egg
        const cotX = Math.round(COTTAGE_X - hOff);
        if (cotX > -90 && cotX < VIEW_W + 90) {
          ctx.fillStyle = "#181425";
          ctx.fillRect(cotX + 38, 130, 12, 20);
          ctx.fillStyle = "#78350f";
          ctx.fillRect(cotX + 40, 132, 8, 16);
          const smk = Math.floor((now * 0.018) % 16);
          ctx.fillStyle = "rgba(255,255,255,0.75)";
          ctx.fillRect(cotX + 41, 124 - smk, 5, 5);
          ctx.fillRect(cotX + 44, 118 - smk, 4, 4);
          // Hauskörper
          ctx.fillStyle = "#181425";
          ctx.fillRect(cotX - 2, 152, 58, 36);
          ctx.fillStyle = "#fef3c7";
          ctx.fillRect(cotX, 154, 54, 32);
          ctx.fillStyle = "#d6c7a1";
          ctx.fillRect(cotX + 40, 154, 14, 32);
          // Dach
          ctx.fillStyle = "#181425";
          ctx.fillRect(cotX - 6, 144, 66, 12);
          ctx.fillStyle = "#b91c1c";
          ctx.fillRect(cotX - 4, 146, 62, 8);
          ctx.fillStyle = "#ef4444";
          ctx.fillRect(cotX, 140, 54, 6);
          // Tür & Fenster
          ctx.fillStyle = "#78350f";
          ctx.fillRect(cotX + 8, 166, 12, 20);
          ctx.fillStyle = "#fde047";
          ctx.fillRect(cotX + 30, 162, 14, 12);
          ctx.fillStyle = "#78350f";
          ctx.fillRect(cotX + 36, 162, 2, 12);
          ctx.fillRect(cotX + 30, 167, 14, 2);
        }

        // Rot-weißer 16-Bit-Pilz (Referenzbild-Easter-Egg!)
        if (st.mushroomAlive) {
          const mx = Math.round(MUSHROOM_X - hOff);
          if (mx > -30 && mx < VIEW_W + 30) {
            ctx.fillStyle = "#181425";
            ctx.fillRect(mx - 6, 198, 12, 10);
            ctx.fillStyle = "#fde68a";
            ctx.fillRect(mx - 4, 199, 8, 8);
            ctx.fillStyle = "#181425";
            ctx.fillRect(mx - 10, 188, 20, 12);
            ctx.fillStyle = "#ef4444";
            ctx.fillRect(mx - 8, 190, 16, 8);
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(mx - 6, 191, 4, 4);
            ctx.fillRect(mx + 2, 192, 4, 3);
          }
        }

        // 3-stufige Vogelscheuche
        const scX = Math.round(SCARECROW_X - hOff);
        if (scX > -50 && scX < VIEW_W + 50) {
          ctx.fillStyle = "#5c2a0c";
          ctx.fillRect(scX - 2, 166, 4, 34);
          ctx.fillRect(scX - 15, 176, 30, 3);
          if (st.scarecrowStage < 3) {
            ctx.fillStyle = "#181425";
            ctx.fillRect(scX - 8, 172, 16, 15);
            ctx.fillStyle = "#dc2626";
            ctx.fillRect(scX - 7, 173, 14, 13);
            ctx.fillStyle = "#fbbf24";
            ctx.fillRect(scX - 11, 175, 4, 4);
            ctx.fillRect(scX + 7, 175, 4, 4);
          }
          if (st.scarecrowStage < 2) {
            ctx.fillStyle = "#181425";
            ctx.fillRect(scX - 6, 161, 12, 12);
            ctx.fillStyle = "#fde68a";
            ctx.fillRect(scX - 5, 162, 10, 10);
            ctx.fillStyle = "#181425";
            ctx.fillRect(scX - 3, 165, 2, 2);
            ctx.fillRect(scX + 1, 165, 2, 2);
          }
          if (st.scarecrowStage < 1) {
            ctx.fillStyle = "#181425";
            ctx.fillRect(scX - 11, 157, 22, 4);
            ctx.fillRect(scX - 6, 150, 12, 8);
            ctx.fillStyle = "#d97706";
            ctx.fillRect(scX - 10, 158, 20, 2);
            ctx.fillRect(scX - 5, 151, 10, 7);
            ctx.fillStyle = "#ef4444";
            ctx.fillRect(scX - 5, 156, 10, 2);
          }
        }

        // Holzschild "MOORHUHN"
        const sgX = Math.round(SIGN_X - hOff);
        if (sgX > -60 && sgX < VIEW_W + 60) {
          ctx.save();
          ctx.translate(sgX, 198);
          if (st.signWobble > 0) ctx.rotate(Math.sin(now * 0.05) * st.signWobble * 0.45);
          ctx.fillStyle = "#5c2a0c";
          ctx.fillRect(-2, -24, 4, 24);
          ctx.fillStyle = "#181425";
          ctx.fillRect(-26, -34, 52, 16);
          ctx.fillStyle = "#c77438";
          ctx.fillRect(-24, -32, 48, 12);
          ctx.fillStyle = "#181425";
          ctx.font = "bold 7px Silkscreen, monospace";
          ctx.textAlign = "center";
          ctx.fillText("MOORHUHN", 0, -24);
          ctx.restore();
        }

        // 16-Bit Windmühle mit Mühlen-Huhn auf dem Flügel!
        const wmX = Math.round(WINDMILL_X - hOff);
        if (wmX > -90 && wmX < VIEW_W + 90) {
          ctx.fillStyle = "#181425";
          ctx.fillRect(wmX - 18, 128, 36, 66);
          ctx.fillStyle = "#b45309";
          ctx.fillRect(wmX - 16, 130, 32, 62);
          ctx.fillStyle = "#92400e";
          ctx.fillRect(wmX + 4, 130, 12, 62);
          ctx.fillStyle = "#7f1d1d";
          ctx.fillRect(wmX - 20, 118, 40, 12);
          ctx.fillRect(wmX - 12, 111, 24, 8);
          ctx.fillStyle = "#451a03";
          ctx.fillRect(wmX - 6, 168, 12, 24);
          // Flügel
          ctx.save();
          ctx.translate(wmX, 132);
          ctx.rotate(st.windmillAng);
          for (let b = 0; b < 4; b++) {
            ctx.rotate(Math.PI / 2);
            ctx.fillStyle = "#451a03";
            ctx.fillRect(-2, 0, 4, 42);
            ctx.fillStyle = "#fef3c7";
            ctx.fillRect(2, 8, 9, 30);
            ctx.fillStyle = "#b45309";
            ctx.fillRect(2, 17, 9, 2);
            ctx.fillRect(2, 27, 9, 2);
          }
          ctx.fillStyle = "#fbbf24";
          ctx.fillRect(-3, -3, 6, 6);
          ctx.restore();
          // Mühlen-Huhn fährt auf dem Flügel mit!
          if (st.windmillBirdAlive) {
            const bx = wmX + Math.cos(st.windmillAng) * 34;
            const by = 132 + Math.sin(st.windmillAng) * 34;
            drawPixelMoorhuhn(ctx, bx, by, 0.85, 1, now * 0.015, { kind: "normal" });
          }
        }

        // Mittlere Moorhühner (tier 1)
        for (const c of st.chickens) {
          if (c.tier === 1) {
            drawPixelMoorhuhn(ctx, c.x - st.camX, c.y, 1.0, c.vx >= 0 ? 1 : -1, c.flap, {
              dead: c.dead,
              rot: c.rot,
              kind: c.kind,
            });
          }
        }

        // 4. 16-Bit Vordergrund-Boden (SNES Gras + braune Erde wie im Referenzbild!)
        ctx.fillStyle = "#181425";
        ctx.fillRect(0, 202, VIEW_W, 2);
        ctx.fillStyle = "#4ade80";
        ctx.fillRect(0, 204, VIEW_W, 5);
        ctx.fillStyle = "#22c55e";
        ctx.fillRect(0, 209, VIEW_W, 7);
        ctx.fillStyle = "#15803d";
        ctx.fillRect(0, 216, VIEW_W, 4);
        // Pixel-Graszacken
        for (let gx = -((Math.round(st.camX)) % 12); gx < VIEW_W + 12; gx += 12) {
          ctx.fillStyle = "#15803d";
          ctx.fillRect(gx, 220, 6, 4);
        }
        // Brauner 16-Bit-Erdboden
        ctx.fillStyle = "#8b5a2b";
        ctx.fillRect(0, 224, VIEW_W, 46);
        ctx.fillStyle = "#6b421f";
        for (let bx = -((Math.round(st.camX)) % 24); bx < VIEW_W + 24; bx += 24) {
          ctx.fillRect(bx, 228, 22, 18);
          ctx.fillRect(bx + 12, 248, 22, 18);
        }

        // 16-Bit Bäume + Baum-Spinne am Faden
        for (const tx of TREE_X) {
          const sx = Math.round(tx - st.camX);
          if (sx < -50 || sx > VIEW_W + 50) continue;
          ctx.fillStyle = "#181425";
          ctx.fillRect(sx - 6, 160, 12, 44);
          ctx.fillStyle = "#78350f";
          ctx.fillRect(sx - 4, 162, 8, 42);
          ctx.fillStyle = "#181425";
          ctx.fillRect(sx - 22, 126, 44, 38);
          ctx.fillStyle = "#166534";
          ctx.fillRect(sx - 20, 128, 40, 34);
          ctx.fillStyle = "#22c55e";
          ctx.fillRect(sx - 18, 124, 36, 26);
          ctx.fillStyle = "#4ade80";
          ctx.fillRect(sx - 12, 126, 18, 10);
          // Baum-Spinne!
          if (tx === SPIDER_TREE_X && st.spiderAlive) {
            ctx.fillStyle = "#e2e8f0";
            ctx.fillRect(sx + 10, 152, 1, Math.round(st.spiderY - 152));
            ctx.fillStyle = "#181425";
            ctx.fillRect(sx + 6, Math.round(st.spiderY) - 4, 9, 8);
            ctx.fillStyle = "#a855f7";
            ctx.fillRect(sx + 7, Math.round(st.spiderY) - 3, 7, 6);
            ctx.fillStyle = "#bef264";
            ctx.fillRect(sx + 8, Math.round(st.spiderY) - 1, 2, 2);
            ctx.fillRect(sx + 11, Math.round(st.spiderY) - 1, 2, 2);
          }
        }

        // Holzzaun
        ctx.fillStyle = "#78350f";
        ctx.fillRect(0, 206, VIEW_W, 4);
        ctx.fillRect(0, 218, VIEW_W, 4);
        for (let fx = 0; fx <= WORLD_W; fx += 52) {
          const sx = Math.round(fx - st.camX);
          if (sx < -12 || sx > VIEW_W + 12) continue;
          ctx.fillStyle = "#181425";
          ctx.fillRect(sx - 4, 198, 8, 30);
          ctx.fillStyle = "#92400e";
          ctx.fillRect(sx - 3, 199, 6, 28);
        }

        // Großes Nahaufnahme-Peeker-Huhn (hinter Büschen!)
        for (const c of st.chickens) {
          if (c.kind === "peeker") {
            drawPixelMoorhuhn(ctx, c.x - st.camX, c.y, 1.85, 1, 0, {
              dead: c.dead,
              rot: c.rot,
              kind: "peeker",
            });
          }
        }

        // Vordergrund-Büsche
        for (const bx of BUSH_X) {
          const sx = Math.round(bx - st.camX);
          if (sx < -45 || sx > VIEW_W + 45) continue;
          ctx.fillStyle = "#181425";
          ctx.fillRect(sx - 24, 224, 48, 28);
          ctx.fillStyle = "#14532d";
          ctx.fillRect(sx - 22, 226, 44, 24);
          ctx.fillStyle = "#16a34a";
          ctx.fillRect(sx - 18, 220, 36, 20);
          ctx.fillStyle = "#4ade80";
          ctx.fillRect(sx - 12, 222, 16, 8);
          ctx.fillStyle = "#fde047";
          ctx.fillRect(sx - 10, 232, 3, 3);
          ctx.fillStyle = "#c084fc";
          ctx.fillRect(sx + 8, 228, 3, 3);
        }

        // Nahe Moorhühner (tier 0)
        for (const c of st.chickens) {
          if (c.tier === 0 && c.kind !== "peeker") {
            drawPixelMoorhuhn(ctx, c.x - st.camX, c.y, 1.45, c.vx >= 0 ? 1 : -1, c.flap, {
              dead: c.dead,
              rot: c.rot,
              kind: c.kind,
            });
          }
        }

        // Pixel-Federn
        for (const f of st.feathers) {
          ctx.globalAlpha = Math.max(0, Math.min(1, f.life * 1.4));
          ctx.fillStyle = f.color;
          ctx.fillRect(Math.round(f.x - st.camX), Math.round(f.y), f.size, f.size);
        }
        ctx.globalAlpha = 1;

        // Punkte-Popups
        for (const p of st.floats) {
          ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.4));
          ctx.font = "bold 11px Silkscreen, monospace";
          ctx.textAlign = "center";
          ctx.fillStyle = "#181425";
          ctx.fillText(p.text, Math.round(p.x - st.camX) + 1, Math.round(p.y) + 1);
          ctx.fillStyle = p.color;
          ctx.fillText(p.text, Math.round(p.x - st.camX), Math.round(p.y));
        }
        ctx.globalAlpha = 1;

        // Mündungsblitz
        for (const m of st.flashes) {
          const r = Math.round(14 * (m.life / 0.09));
          ctx.fillStyle = "#fde047";
          ctx.fillRect(Math.round(m.x) - r, Math.round(m.y) - 2, r * 2, 4);
          ctx.fillRect(Math.round(m.x) - 2, Math.round(m.y) - r, 4, r * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(Math.round(m.x) - 4, Math.round(m.y) - 4, 8, 8);
        }

        // Dezente 16-Bit-Scanlines (wie im Referenzbild!)
        ctx.fillStyle = "rgba(10, 14, 30, 0.06)";
        for (let y = 0; y < VIEW_H; y += 3) {
          ctx.fillRect(0, y, VIEW_W, 1);
        }

        // ======================== IN-CANVAS HUD ========================
        // Panorama-Radar (oben Mitte)
        const radW = 120;
        const radX = Math.round((VIEW_W - radW) / 2);
        const radY = 7;
        ctx.fillStyle = "rgba(18, 14, 34, 0.78)";
        ctx.fillRect(radX, radY, radW, 11);
        ctx.strokeStyle = "#475569";
        ctx.strokeRect(radX + 0.5, radY + 0.5, radW - 1, 10);
        const winX = radX + Math.round((st.camX / WORLD_W) * radW);
        const winW = Math.round((VIEW_W / WORLD_W) * radW);
        ctx.fillStyle = "rgba(127, 212, 230, 0.25)";
        ctx.fillRect(winX, radY + 1, winW, 9);
        ctx.strokeStyle = "#7fd4e6";
        ctx.strokeRect(winX + 0.5, radY + 1.5, winW - 1, 8);
        for (const c of st.chickens) {
          if (c.dead) continue;
          const bx = radX + Math.max(2, Math.min(radW - 4, Math.round((c.x / WORLD_W) * radW)));
          ctx.fillStyle = c.kind === "gold" ? "#fde047" : c.kind === "peeker" ? "#f472b6" : "#fb923c";
          ctx.fillRect(bx, radY + 4, 2, 3);
        }

        // Geheimnis-Zähler (oben links)
        ctx.fillStyle = "rgba(18, 14, 34, 0.78)";
        ctx.fillRect(8, 7, 94, 14);
        ctx.strokeStyle = "#fbbf24";
        ctx.strokeRect(8.5, 7.5, 93, 13);
        ctx.font = "bold 7px Silkscreen, monospace";
        ctx.textAlign = "left";
        ctx.fillStyle = "#fde047";
        ctx.fillText(`EXTRAS: ${st.secretsFound.size}/8`, 14, 17);

        // 8-Schuss-Patronen-Magazin (unten rechts)
        const magX = VIEW_W - 134;
        const magY = VIEW_H - 30;
        ctx.fillStyle = "rgba(18, 14, 34, 0.82)";
        ctx.fillRect(magX - 5, magY - 4, 133, 29);
        ctx.strokeStyle = st.ammo === 0 ? "#ef4444" : "#475569";
        ctx.strokeRect(magX - 4.5, magY - 3.5, 132, 28);
        for (let i = 0; i < MAX_AMMO; i++) {
          const sx = magX + i * 16;
          const loaded = i < st.ammo && st.reloadMs <= 0;
          ctx.fillStyle = loaded ? "#181425" : "rgba(255,255,255,0.12)";
          ctx.fillRect(sx, magY, 11, 21);
          if (loaded) {
            ctx.fillStyle = "#dc2626";
            ctx.fillRect(sx + 1, magY + 1, 9, 13);
            ctx.fillStyle = "#f87171";
            ctx.fillRect(sx + 2, magY + 2, 3, 10);
            ctx.fillStyle = "#fbbf24";
            ctx.fillRect(sx + 1, magY + 14, 9, 6);
          }
        }

        if (st.reloadMs > 0) {
          ctx.fillStyle = "rgba(18, 14, 34, 0.85)";
          ctx.fillRect(VIEW_W / 2 - 64, VIEW_H - 32, 128, 19);
          ctx.font = "bold 9px Silkscreen, monospace";
          ctx.textAlign = "center";
          ctx.fillStyle = "#7fd4e6";
          ctx.fillText("LÄDT NACH...", VIEW_W / 2, VIEW_H - 19);
        } else if (st.ammo === 0 || st.emptyFlash > 0) {
          ctx.fillStyle = "rgba(127, 29, 29, 0.92)";
          ctx.fillRect(VIEW_W / 2 - 96, VIEW_H - 32, 192, 19);
          ctx.font = "bold 8px Silkscreen, monospace";
          ctx.textAlign = "center";
          ctx.fillStyle = "#fde047";
          ctx.fillText("NACHLADEN! (RECHTSKLICK / R)", VIEW_W / 2, VIEW_H - 19);
        }

        // Pixel-Zielkreuz
        if (st.mouseIn) {
          const cx = Math.round(st.mouseX);
          const cy = Math.round(st.mouseY);
          const sp = 5 + Math.round(st.recoil * 7);
          ctx.strokeStyle = "#181425";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(cx, cy, sp + 3, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = st.reloadMs > 0 ? "#7fd4e6" : st.ammo === 0 ? "#94a3b8" : "#ef4444";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(cx, cy, sp + 3, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(cx - 1, cy - 1, 2, 2);
          ctx.fillStyle = st.reloadMs > 0 ? "#7fd4e6" : "#ef4444";
          ctx.fillRect(cx - sp - 7, cy - 1, 6, 2);
          ctx.fillRect(cx + sp + 1, cy - 1, 6, 2);
          ctx.fillRect(cx - 1, cy - sp - 7, 2, 6);
          ctx.fillRect(cx - 1, cy + sp + 1, 2, 6);
        }

        ctx.restore();
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  function toCanvasCoords(clientX: number, clientY: number) {
    const cv = canvasRef.current;
    if (!cv) return { x: VIEW_W / 2, y: VIEW_H / 2 };
    const r = cv.getBoundingClientRect();
    return {
      x: ((clientX - r.left) / r.width) * VIEW_W,
      y: ((clientY - r.top) / r.height) * VIEW_H,
    };
  }

  return (
    <div className="arc-cabinet arc-cabinet-xl">
      <ArcadeHud
        title="MOORHUHN-JAGD"
        extra={hud.combo >= 3 ? `${hud.combo}× SERIE!` : `${hud.secrets}/8 EXTRAS`}
        timer={hud.left}
        score={hud.score}
      />
      <div className="arc-legend xs muted">
        <span className="row" style={{ gap: 4 }}>
          <PixelIcon name="chicken" size={14} /> +5 / +10 / +25
        </span>
        <span className="row" style={{ gap: 4 }}>
          <PixelIcon name="crown" size={14} /> Gold &amp; UFO +50
        </span>
        <span className="row" style={{ gap: 4 }}>
          <PixelIcon name="target" size={14} /> 8 Geheimnisse (Mühle, Burg, Scheuche, Kamin, Pilz, Spinne…)
        </span>
      </div>
      <div
        className="moorhuhn-stage arc-screen"
        onContextMenu={(e) => {
          e.preventDefault();
          triggerReload();
        }}
      >
        <canvas
          ref={canvasRef}
          width={VIEW_W}
          height={VIEW_H}
          className="moorhuhn-canvas"
          style={{ touchAction: "none" }}
          onPointerEnter={(e) => {
            if (e.pointerType !== "touch") stateRef.current.mouseIn = true;
          }}
          onPointerLeave={() => {
            stateRef.current.mouseIn = false;
          }}
          onPointerMove={(e) => {
            if (e.pointerType !== "touch") {
              const p = toCanvasCoords(e.clientX, e.clientY);
              stateRef.current.mouseX = p.x;
              stateRef.current.mouseY = p.y;
            }
            if (dragRef.current && dragRef.current.id === e.pointerId) {
              const dx = e.clientX - dragRef.current.startX;
              if (Math.abs(dx) > 24) dragRef.current.moved = true;
              if (dragRef.current.moved) {
                stateRef.current.camX = Math.max(0, Math.min(MAX_CAM, dragRef.current.startCam - dx * 1.1));
              }
            }
          }}
          onPointerDown={(e) => {
            if (e.button === 2) {
              e.preventDefault();
              triggerReload();
              return;
            }
            const p = toCanvasCoords(e.clientX, e.clientY);
            if (e.pointerType === "touch") {
              stateRef.current.mouseIn = false;
              dragRef.current = {
                id: e.pointerId,
                startX: e.clientX,
                startCam: stateRef.current.camX,
                moved: false,
              };
            } else {
              stateRef.current.mouseX = p.x;
              stateRef.current.mouseY = p.y;
              fireAt(p.x, p.y);
            }
          }}
          onPointerUp={(e) => {
            if (dragRef.current && dragRef.current.id === e.pointerId) {
              const wasDrag = dragRef.current.moved;
              dragRef.current = null;
              if (!wasDrag) {
                const p = toCanvasCoords(e.clientX, e.clientY);
                fireAt(p.x, p.y);
              }
            }
          }}
          onPointerCancel={(e) => {
            if (dragRef.current && dragRef.current.id === e.pointerId) {
              dragRef.current = null;
            }
          }}
        />
        {!started && !doneRef.current && (
          <div
            className="game-overlay"
            onPointerDown={(e) => {
              e.preventDefault();
              stateRef.current.started = true;
              setStarted(true);
              sfx.reload();
            }}
          >
            <div className="row" style={{ gap: 8 }}>
              <PixelIcon name="chicken" size={24} /> MOORHUHN-JAGD STARTEN!
            </div>
            <div className="xs" style={{ fontFamily: "var(--font-body)", opacity: 0.9 }}>
              Klicken/Tippen = Schiessen · Rechtsklick / R = Nachladen · Rand / ← → / Wischen = Schwenken
            </div>
          </div>
        )}
      </div>
      <div className="row between wrap" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 6 }}>
          <button
            type="button"
            className="btn secondary arc-ctrl row"
            style={{ gap: 4 }}
            onPointerDown={(e) => {
              e.preventDefault();
              stateRef.current.panDir = -1;
            }}
            onPointerUp={() => (stateRef.current.panDir = 0)}
            onPointerLeave={() => (stateRef.current.panDir = 0)}
          >
            <PixelIcon name="arrowLeft" size={16} /> LINKS
          </button>
          <button
            type="button"
            className="btn secondary arc-ctrl row"
            style={{ gap: 4 }}
            onPointerDown={(e) => {
              e.preventDefault();
              stateRef.current.panDir = 1;
            }}
            onPointerUp={() => (stateRef.current.panDir = 0)}
            onPointerLeave={() => (stateRef.current.panDir = 0)}
          >
            RECHTS <PixelIcon name="arrowRight" size={16} />
          </button>
        </div>
        <button
          type="button"
          className={`btn arc-ctrl row ${hud.ammo === 0 ? "primary" : "secondary"}`}
          style={{ gap: 6 }}
          disabled={hud.reloading || hud.ammo === MAX_AMMO}
          onPointerDown={(e) => {
            e.preventDefault();
            triggerReload();
          }}
        >
          <PixelIcon name="rotate" size={16} />
          {hud.reloading ? "LÄDT…" : `NACHLADEN (${hud.ammo}/${MAX_AMMO})`}
        </button>
      </div>
    </div>
  );
}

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

const VIEW_W = 640;
const VIEW_H = 380;
const WORLD_W = 1600;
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
  gold?: boolean;
  peeker?: boolean;
  peekTimer?: number;
  peekY?: number;
  flap: number;
  dead: boolean;
  rot: number;
  fallVy: number;
};

type Balloon = {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  popped: boolean;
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

type MuzzleFlash = {
  x: number;
  y: number;
  life: number;
};

type Cloud = { x: number; y: number; w: number; speed: number };

const PEEK_SPOTS = [190, 460, 740, 1080, 1380];
const TREE_X = [110, 340, 620, 920, 1210, 1470];
const BUSH_X = [70, 190, 460, 740, 980, 1080, 1380, 1520];
const SCARECROW_X = 520;
const WINDMILL_X = 1130;
const COTTAGE_X = 270;
const SIGN_X = 835;

/** Zeichnet ein klassisches Moorhuhn im Retro-Pixel-Art-Stil */
function drawMoorhuhn(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  dir: 1 | -1,
  flapPhase: number,
  opts: { dead?: boolean; rot?: number; gold?: boolean; peeker?: boolean },
) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  if (opts.rot) ctx.rotate(opts.rot);
  ctx.scale(dir * scale, scale);

  const dark = "#141020";
  const body = opts.gold ? "#fbbf24" : "#9a5228";
  const bodyLight = opts.gold ? "#fef08a" : "#c77438";
  const belly = opts.gold ? "#fffbeb" : "#e5b27a";
  const wingCol = opts.gold ? "#f59e0b" : "#743b1a";
  const comb = "#ef4444";
  const beak = "#fbbf24";

  // Schwanzfedern
  ctx.fillStyle = dark;
  ctx.fillRect(-20, -6, 8, 10);
  ctx.fillStyle = wingCol;
  ctx.fillRect(-19, -5, 6, 3);
  ctx.fillRect(-18, -1, 5, 3);

  // Beine (haengend beim Fliegen)
  if (!opts.peeker) {
    ctx.fillStyle = beak;
    ctx.fillRect(-5, 9, 2, 6);
    ctx.fillRect(2, 9, 2, 6);
    ctx.fillRect(-7, 14, 5, 2);
    ctx.fillRect(1, 14, 5, 2);
  }

  // Koerper
  ctx.fillStyle = dark;
  ctx.fillRect(-14, -9, 26, 20);
  ctx.fillStyle = body;
  ctx.fillRect(-12, -7, 22, 16);
  ctx.fillStyle = bodyLight;
  ctx.fillRect(-10, -7, 18, 6);
  ctx.fillStyle = belly;
  ctx.fillRect(-6, 1, 12, 7);

  // Fluegel (3-Frame-Flatter-Zyklus)
  if (!opts.peeker) {
    const wf = Math.sin(flapPhase);
    const wingY = wf > 0.35 ? -18 : wf < -0.35 ? 1 : -8;
    const wingH = wf > 0.35 ? 11 : wf < -0.35 ? 10 : 8;
    ctx.fillStyle = dark;
    ctx.fillRect(-10, wingY - 1, 15, wingH + 2);
    ctx.fillStyle = wingCol;
    ctx.fillRect(-9, wingY, 13, wingH);
    ctx.fillStyle = bodyLight;
    ctx.fillRect(-8, wingY + 1, 10, 3);
  }

  // Hals & Kopf
  ctx.fillStyle = dark;
  ctx.fillRect(5, -18, 15, 16);
  ctx.fillStyle = bodyLight;
  ctx.fillRect(7, -16, 11, 12);

  // Kamm (oder goldene Krone)
  if (opts.gold) {
    ctx.fillStyle = dark;
    ctx.fillRect(7, -24, 11, 7);
    ctx.fillStyle = "#fde047";
    ctx.fillRect(8, -22, 2, 4);
    ctx.fillRect(11, -23, 3, 5);
    ctx.fillRect(15, -22, 2, 4);
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(12, -20, 1, 2);
  } else {
    ctx.fillStyle = dark;
    ctx.fillRect(7, -23, 10, 6);
    ctx.fillStyle = comb;
    ctx.fillRect(8, -22, 3, 4);
    ctx.fillRect(11, -21, 2, 3);
    ctx.fillRect(13, -22, 3, 4);
  }

  // Schnabel & Kehllappen
  ctx.fillStyle = dark;
  ctx.fillRect(18, -12, 8, 6);
  ctx.fillStyle = beak;
  ctx.fillRect(18, -11, 7, 4);
  ctx.fillStyle = comb;
  ctx.fillRect(16, -6, 4, 4);

  // Grosse Cartoon-Augen (bei Treffer: X-Augen!)
  if (opts.dead) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(10, -14, 7, 6);
    ctx.fillStyle = dark;
    ctx.fillRect(11, -13, 2, 2);
    ctx.fillRect(14, -13, 2, 2);
    ctx.fillRect(12, -11, 3, 2);
    ctx.fillRect(11, -10, 2, 2);
    ctx.fillRect(14, -10, 2, 2);
  } else {
    ctx.fillStyle = dark;
    ctx.fillRect(9, -15, 8, 7);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(10, -14, 6, 5);
    ctx.fillStyle = dark;
    ctx.fillRect(13, -13, 3, 3);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(13, -13, 1, 1);
  }

  ctx.restore();
}

export function MoorhuhnGame({ seed, onDone }: NewGameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const doneRef = useRef(false);
  const rngRef = useRef<() => number>(seededRng(`${seed}:moorhuhn`));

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
    hatOff: false,
    hatX: SCARECROW_X,
    hatY: 222,
    hatVx: 0,
    hatVy: 0,
    hatRot: 0,
    nextId: 1,
    spawnTimer: 0.4,
    peekTimer: 3.2,
    balloonTimer: 11,
    lastCountdownSec: 6,
    chickens: [] as Chicken[],
    balloon: { active: false, x: -60, y: 78, vx: 38, popped: false } as Balloon,
    feathers: [] as Feather[],
    floats: [] as FloatPop[],
    flashes: [] as MuzzleFlash[],
    clouds: [
      { x: 90, y: 46, w: 72, speed: 6 },
      { x: 380, y: 68, w: 94, speed: 4.5 },
      { x: 740, y: 38, w: 82, speed: 5.5 },
      { x: 1120, y: 62, w: 100, speed: 4 },
      { x: 1410, y: 44, w: 68, speed: 6.2 },
    ] as Cloud[],
  });

  const dragRef = useRef<{ id: number; startX: number; startCam: number; moved: boolean } | null>(null);
  const [started, setStarted] = useState(false);
  const [hud, setHud] = useState({ left: "60.0s", score: 0, ammo: MAX_AMMO, combo: 0, reloading: false });

  function finish(finalScore: number) {
    if (doneRef.current) return;
    doneRef.current = true;
    sfx.win();
    onDone(finalScore);
  }

  function triggerReload() {
    const st = stateRef.current;
    if (doneRef.current || st.reloadMs > 0 || st.ammo === MAX_AMMO) return;
    st.reloadMs = 520;
    st.emptyFlash = 0;
    sfx.reload();
  }

  function spawnFlyingChicken(st: typeof stateRef.current) {
    const r = rngRef.current;
    const roll = r();
    const gold = roll < 0.07;
    const tier: 0 | 1 | 2 = gold ? 2 : roll < 0.36 ? 2 : roll < 0.72 ? 1 : 0;
    const fromLeft = r() < 0.5;
    const speedBase = tier === 2 ? 115 : tier === 1 ? 84 : 58;
    const vx = (fromLeft ? 1 : -1) * (speedBase + r() * 44) * (gold ? 1.25 : 1);
    const yMin = tier === 2 ? 42 : tier === 1 ? 82 : 128;
    const yMax = tier === 2 ? 135 : tier === 1 ? 205 : 245;
    const baseY = yMin + r() * (yMax - yMin);
    st.chickens.push({
      id: st.nextId++,
      x: fromLeft ? -40 : WORLD_W + 40,
      y: baseY,
      baseY,
      vx,
      vy: 0,
      tier,
      gold,
      flap: r() * Math.PI * 2,
      dead: false,
      rot: 0,
      fallVy: 0,
    });
  }

  function spawnPeeker(st: typeof stateRef.current) {
    if (st.chickens.some((c) => c.peeker && !c.dead)) return;
    const r = rngRef.current;
    const spot = PEEK_SPOTS[Math.floor(r() * PEEK_SPOTS.length)];
    st.chickens.push({
      id: st.nextId++,
      x: spot,
      y: 348,
      baseY: 348,
      peekY: 294,
      vx: 0,
      vy: 0,
      tier: 0,
      peeker: true,
      peekTimer: 2.35,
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
    st.shake = 5;
    st.flashes.push({ x: canvasX, y: canvasY, life: 0.1 });
    sfx.shot();

    const worldX = canvasX + st.camX;
    const worldY = canvasY;
    let hitSomething = false;

    // 1. Check chickens (sort near-to-far so foreground hits take priority)
    const candidates = st.chickens
      .filter((c) => !c.dead)
      .sort((a, b) => a.tier - b.tier);

    for (const c of candidates) {
      const scale = c.peeker ? 1.38 : c.tier === 0 ? 1.3 : c.tier === 1 ? 0.88 : 0.58;
      const hitRx = 26 * scale + 6;
      const hitRy = 22 * scale + 6;
      const dx = worldX - c.x;
      const dy = worldY - (c.y - 3 * scale);
      if ((dx * dx) / (hitRx * hitRx) + (dy * dy) / (hitRy * hitRy) <= 1) {
        c.dead = true;
        c.fallVy = -110;
        hitSomething = true;
        st.hits++;
        st.combo++;
        const basePts = c.gold ? 50 : c.peeker ? 15 : c.tier === 2 ? 25 : c.tier === 1 ? 10 : 5;
        const bonus = st.combo >= 5 ? 5 : 0;
        const pts = basePts + bonus;
        st.score += pts;
        sfx.chicken();
        if (c.gold || c.tier === 2) sfx.coin();

        // Feather burst
        const fCols = c.gold ? ["#fde047", "#fbbf24", "#ffffff"] : ["#b45309", "#d97706", "#f5d0a9", "#ffffff"];
        for (let i = 0; i < 14; i++) {
          const ang = (Math.PI * 2 * i) / 14 + Math.random() * 0.4;
          const spd = 45 + Math.random() * 125;
          st.feathers.push({
            x: c.x,
            y: c.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 40,
            color: fCols[i % fCols.length],
            life: 0.65 + Math.random() * 0.45,
            size: i % 3 === 0 ? 5 : 3,
          });
        }
        st.floats.push({
          x: c.x,
          y: c.y - 16,
          text: c.gold ? `+${pts} GOLD!` : `+${pts}`,
          color: c.gold ? "#fde047" : c.tier === 2 ? "#fbbf24" : c.peeker ? "#f472b6" : c.tier === 1 ? "#78e08f" : "#ffffff",
          life: 0.95,
        });
        break;
      }
    }

    // 2. Check Balloon (mid-sky parallax 0.55)
    if (!hitSomething && st.balloon.active && !st.balloon.popped) {
      const bx = st.balloon.x - st.camX * 0.55;
      const by = st.balloon.y;
      if (Math.hypot(canvasX - bx, canvasY - by) <= 28) {
        st.balloon.popped = true;
        st.balloon.active = false;
        hitSomething = true;
        st.hits++;
        st.combo++;
        st.score += 25;
        sfx.coin();
        const cols = ["#ef4444", "#fbbf24", "#38bdf8", "#4ade80", "#f472b6"];
        for (let i = 0; i < 18; i++) {
          const ang = (Math.PI * 2 * i) / 18;
          st.feathers.push({
            x: bx + st.camX,
            y: by,
            vx: Math.cos(ang) * (60 + Math.random() * 100),
            vy: Math.sin(ang) * (60 + Math.random() * 100) - 30,
            color: cols[i % cols.length],
            life: 0.8,
            size: 4,
          });
        }
        st.floats.push({ x: bx + st.camX, y: by - 14, text: "+25 BALLON!", color: "#7fd4e6", life: 1.0 });
      }
    }

    // 3. Easter Egg: Scarecrow Hat (midground parallax 0.72)
    if (!hitSomething && !st.hatOff) {
      const sx = SCARECROW_X - st.camX * 0.72;
      const sy = 222;
      if (Math.abs(canvasX - sx) < 20 && Math.abs(canvasY - sy) < 15) {
        st.hatOff = true;
        st.hatX = SCARECROW_X;
        st.hatY = 222;
        st.hatVx = 65;
        st.hatVy = -190;
        hitSomething = true;
        st.hits++;
        st.combo++;
        st.score += 25;
        sfx.coin();
        st.floats.push({ x: sx + st.camX, y: sy - 16, text: "+25 HUT!", color: "#fde047", life: 1.1 });
      }
    }

    if (!hitSomething) {
      st.combo = 0;
    }
  }

  // Keyboard controls (A/D, Arrows to pan, R/Space to reload)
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

  // Main 60/120Hz game loop + crisp pixel renderer
  useEffect(() => {
    // Seed initial flock so panorama is immediately alive
    const stInit = stateRef.current;
    if (stInit.chickens.length === 0) {
      for (let i = 0; i < 6; i++) {
        spawnFlyingChicken(stInit);
        const c = stInit.chickens[stInit.chickens.length - 1];
        c.x = 120 + rngRef.current() * (WORLD_W - 240);
      }
    }

    let raf = 0;
    let last = performance.now();
    let hudAcc = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const st = stateRef.current;

      // Update camera panning (keyboard / buttons / mouse edge)
      let camVel = st.panDir * 440;
      if (camVel === 0 && st.mouseIn && !dragRef.current) {
        const edge = 96;
        if (st.mouseX < edge) camVel = -((edge - st.mouseX) / edge) * 420;
        else if (st.mouseX > VIEW_W - edge) camVel = ((st.mouseX - (VIEW_W - edge)) / edge) * 420;
      }
      st.camX = Math.max(0, Math.min(MAX_CAM, st.camX + camVel * dt));

      // Ambient animations
      st.windmillAng += dt * 1.15;
      for (const cl of st.clouds) {
        cl.x += cl.speed * dt;
        if (cl.x > WORLD_W + 120) cl.x = -120;
      }

      if (st.recoil > 0) st.recoil = Math.max(0, st.recoil - dt * 7);
      if (st.shake > 0) st.shake = Math.max(0, st.shake - dt * 28);
      if (st.emptyFlash > 0) st.emptyFlash = Math.max(0, st.emptyFlash - dt);

      if (st.reloadMs > 0) {
        st.reloadMs -= dt * 1000;
        if (st.reloadMs <= 0) {
          st.reloadMs = 0;
          st.ammo = MAX_AMMO;
        }
      }

      if (st.hatOff && st.hatY < VIEW_H + 40) {
        st.hatVy += 480 * dt;
        st.hatX += st.hatVx * dt;
        st.hatY += st.hatVy * dt;
        st.hatRot += 7 * dt;
      }

      // Active gameplay updates
      if (st.started && !doneRef.current) {
        st.leftMs = Math.max(0, st.leftMs - dt * 1000);
        const secLeft = Math.ceil(st.leftMs / 1000);
        if (secLeft <= 5 && secLeft > 0 && secLeft < st.lastCountdownSec) {
          st.lastCountdownSec = secLeft;
          sfx.tap();
        }
        if (st.leftMs <= 0) {
          finish(st.score);
        }

        // Spawn chickens
        st.spawnTimer -= dt;
        const aliveFlying = st.chickens.filter((c) => !c.dead && !c.peeker).length;
        if (st.spawnTimer <= 0 && aliveFlying < 11) {
          spawnFlyingChicken(st);
          st.spawnTimer = 0.55 + rngRef.current() * 0.65;
        }

        // Spawn peeking chicken
        st.peekTimer -= dt;
        if (st.peekTimer <= 0) {
          spawnPeeker(st);
          st.peekTimer = 4.2 + rngRef.current() * 3.5;
        }

        // Spawn Balloon
        st.balloonTimer -= dt;
        if (st.balloonTimer <= 0 && !st.balloon.active) {
          st.balloon = { active: true, x: -50, y: 58 + rngRef.current() * 44, vx: 36, popped: false };
          st.balloonTimer = 22 + rngRef.current() * 8;
        }
      }

      // Update Balloon
      if (st.balloon.active) {
        st.balloon.x += st.balloon.vx * dt;
        if (st.balloon.x > WORLD_W + 80) st.balloon.active = false;
      }

      // Update Chickens
      for (const c of st.chickens) {
        if (c.dead) {
          c.fallVy += 560 * dt;
          c.y += c.fallVy * dt;
          c.x += c.vx * 0.25 * dt;
          c.rot += (c.vx >= 0 ? 1 : -1) * 9 * dt;
        } else if (c.peeker) {
          c.peekTimer = (c.peekTimer ?? 2) - dt;
          const targetY = c.peekTimer > 0.35 ? (c.peekY ?? 294) : 358;
          c.y += (targetY - c.y) * Math.min(1, dt * 10);
          if (c.peekTimer <= 0 && c.y > 350) c.y = VIEW_H + 100;
        } else {
          c.flap += dt * (c.tier === 2 ? 16 : c.tier === 1 ? 13 : 10);
          c.x += c.vx * dt;
          c.y = c.baseY + Math.sin(c.flap * 0.45) * (c.tier === 2 ? 12 : 8);
        }
      }
      st.chickens = st.chickens.filter(
        (c) => c.x > -90 && c.x < WORLD_W + 90 && c.y < VIEW_H + 70,
      );

      // Update Feathers, Floats, Flashes
      for (const f of st.feathers) {
        f.vy += 170 * dt;
        f.vx *= 0.985;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.life -= dt;
      }
      st.feathers = st.feathers.filter((f) => f.life > 0);

      for (const p of st.floats) {
        p.y -= 36 * dt;
        p.life -= dt;
      }
      st.floats = st.floats.filter((p) => p.life > 0);

      for (const m of st.flashes) m.life -= dt;
      st.flashes = st.flashes.filter((m) => m.life > 0);

      // Throttled HUD sync
      hudAcc += dt;
      if (hudAcc >= 0.08) {
        hudAcc = 0;
        setHud({
          left: `${(st.leftMs / 1000).toFixed(1)}s`,
          score: st.score,
          ammo: st.ammo,
          combo: st.combo,
          reloading: st.reloadMs > 0,
        });
      }

      // ======================== RENDER ========================
      const cv = canvasRef.current;
      const ctx = cv?.getContext("2d");
      if (ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.save();
        if (st.shake > 0.2) {
          ctx.translate((Math.random() - 0.5) * st.shake, (Math.random() - 0.5) * st.shake);
        }

        // 1. Sky gradient (golden Highland afternoon)
        const sky = ctx.createLinearGradient(0, 0, 0, 250);
        sky.addColorStop(0, "#2563eb");
        sky.addColorStop(0.55, "#60a5fa");
        sky.addColorStop(0.86, "#bae6fd");
        sky.addColorStop(1, "#fef08a");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);

        // Sun (0.12x parallax)
        const sunX = 520 - st.camX * 0.12;
        ctx.fillStyle = "rgba(254, 240, 138, 0.28)";
        ctx.fillRect(sunX - 30, 26, 60, 60);
        ctx.fillStyle = "#fde047";
        ctx.fillRect(sunX - 18, 38, 36, 36);
        ctx.fillStyle = "#fef9c3";
        ctx.fillRect(sunX - 12, 44, 24, 24);

        // Clouds (0.2x parallax)
        for (const cl of st.clouds) {
          const cx = cl.x - st.camX * 0.2;
          if (cx < -130 || cx > VIEW_W + 130) continue;
          ctx.fillStyle = "#e0f2fe";
          ctx.fillRect(cx, cl.y + 8, cl.w, 12);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(cx + 8, cl.y, cl.w - 16, 14);
          ctx.fillRect(cx + 18, cl.y - 8, cl.w - 36, 10);
        }

        // 2. Far Scottish Mountains + Castle Ruin (0.35x parallax)
        const mOff = st.camX * 0.35;
        ctx.fillStyle = "#5b6ea6";
        ctx.beginPath();
        ctx.moveTo(0, 250);
        const peaks = [
          [0, 190], [110, 140], [220, 178], [350, 118], [490, 172],
          [630, 128], [760, 168], [910, 112], [1050, 175], [1180, 142], [1320, 185],
        ];
        for (const [px, py] of peaks) ctx.lineTo(px - mOff, py);
        ctx.lineTo(VIEW_W + 40, 250);
        ctx.closePath();
        ctx.fill();

        // Castle ruin on ridge
        const castleX = 690 - mOff;
        if (castleX > -80 && castleX < VIEW_W + 80) {
          ctx.fillStyle = "#334155";
          ctx.fillRect(castleX, 114, 22, 46);
          ctx.fillRect(castleX + 22, 128, 30, 32);
          ctx.fillRect(castleX + 48, 120, 16, 40);
          // Battlements
          ctx.fillRect(castleX, 108, 6, 6);
          ctx.fillRect(castleX + 8, 108, 6, 6);
          ctx.fillRect(castleX + 16, 108, 6, 6);
          ctx.fillStyle = "#1e293b";
          ctx.fillRect(castleX + 8, 124, 6, 10);
          ctx.fillRect(castleX + 33, 138, 8, 12);
          // Tiny fluttering red pennant
          ctx.fillStyle = "#ef4444";
          ctx.fillRect(castleX + 11, 98, 10, 5);
          ctx.fillStyle = "#cbd5e1";
          ctx.fillRect(castleX + 10, 98, 2, 12);
        }

        // Far Balloon (0.55x parallax)
        if (st.balloon.active && !st.balloon.popped) {
          const bx = st.balloon.x - st.camX * 0.55;
          const by = st.balloon.y;
          ctx.fillStyle = "#141020";
          ctx.fillRect(bx - 18, by - 22, 36, 30);
          ctx.fillStyle = "#ef4444";
          ctx.fillRect(bx - 16, by - 20, 32, 26);
          ctx.fillStyle = "#fde047";
          ctx.fillRect(bx - 6, by - 20, 12, 26);
          ctx.fillStyle = "#92400e";
          ctx.fillRect(bx - 6, by + 12, 12, 8);
          ctx.fillStyle = "#141020";
          ctx.fillRect(bx - 4, by + 8, 2, 4);
          ctx.fillRect(bx + 2, by + 8, 2, 4);
        }

        // Far Chickens (tier 2)
        for (const c of st.chickens) {
          if (c.tier === 2 && !c.peeker) {
            drawMoorhuhn(ctx, c.x - st.camX, c.y, 0.58, c.vx >= 0 ? 1 : -1, c.flap, {
              dead: c.dead,
              rot: c.rot,
              gold: c.gold,
            });
          }
        }

        // 3. Midground Rolling Hills + Cottage + Scarecrow + Windmill (0.72x parallax)
        const hOff = st.camX * 0.72;
        ctx.fillStyle = "#3f8a4e";
        ctx.beginPath();
        ctx.moveTo(0, VIEW_H);
        for (let wx = -40; wx <= 1400; wx += 40) {
          const hy = 236 + Math.sin(wx * 0.008) * 20 + Math.cos(wx * 0.015) * 10;
          ctx.lineTo(wx - hOff, hy);
        }
        ctx.lineTo(VIEW_W + 40, VIEW_H);
        ctx.closePath();
        ctx.fill();

        // Cozy Highland Cottage
        const cotX = COTTAGE_X - hOff;
        if (cotX > -120 && cotX < VIEW_W + 120) {
          ctx.fillStyle = "#78350f";
          ctx.fillRect(cotX + 54, 178, 12, 26);
          // Chimney smoke puff
          const smk = (now * 0.025) % 24;
          ctx.fillStyle = "rgba(255,255,255,0.65)";
          ctx.fillRect(cotX + 56, 168 - smk, 8, 8);
          ctx.fillRect(cotX + 60, 158 - smk * 1.2, 6, 6);
          // Walls
          ctx.fillStyle = "#141020";
          ctx.fillRect(cotX - 2, 206, 78, 48);
          ctx.fillStyle = "#fef3c7";
          ctx.fillRect(cotX, 208, 74, 44);
          // Roof
          ctx.fillStyle = "#991b1b";
          ctx.fillRect(cotX - 8, 194, 90, 16);
          ctx.fillStyle = "#b91c1c";
          ctx.fillRect(cotX - 2, 184, 78, 12);
          // Door & glowing window
          ctx.fillStyle = "#78350f";
          ctx.fillRect(cotX + 12, 224, 16, 28);
          ctx.fillStyle = "#fde047";
          ctx.fillRect(cotX + 42, 220, 18, 16);
          ctx.fillStyle = "#78350f";
          ctx.fillRect(cotX + 50, 220, 2, 16);
          ctx.fillRect(cotX + 42, 227, 18, 2);
        }

        // Classic Scarecrow (Easter egg hat!)
        const scX = SCARECROW_X - hOff;
        if (scX > -60 && scX < VIEW_W + 60) {
          ctx.fillStyle = "#78350f";
          ctx.fillRect(scX - 2, 232, 5, 44);
          ctx.fillRect(scX - 20, 244, 41, 4);
          // Shirt
          ctx.fillStyle = "#dc2626";
          ctx.fillRect(scX - 10, 240, 20, 18);
          // Pumpkin/Straw head
          ctx.fillStyle = "#fde68a";
          ctx.fillRect(scX - 7, 226, 14, 14);
          ctx.fillStyle = "#141020";
          ctx.fillRect(scX - 4, 230, 2, 2);
          ctx.fillRect(scX + 2, 230, 2, 2);
          // Hat (if not shot off)
          if (!st.hatOff) {
            ctx.fillStyle = "#92400e";
            ctx.fillRect(scX - 14, 222, 28, 4);
            ctx.fillRect(scX - 8, 212, 16, 10);
            ctx.fillStyle = "#fbbf24";
            ctx.fillRect(scX - 8, 220, 16, 2);
          }
        }
        if (st.hatOff && st.hatY < VIEW_H + 40) {
          ctx.save();
          ctx.translate(st.hatX - hOff, st.hatY);
          ctx.rotate(st.hatRot);
          ctx.fillStyle = "#92400e";
          ctx.fillRect(-14, -2, 28, 4);
          ctx.fillRect(-8, -12, 16, 10);
          ctx.restore();
        }

        // Signpost "MOORHUHN"
        const sgX = SIGN_X - hOff;
        if (sgX > -80 && sgX < VIEW_W + 80) {
          ctx.fillStyle = "#78350f";
          ctx.fillRect(sgX - 3, 244, 6, 36);
          ctx.fillStyle = "#141020";
          ctx.fillRect(sgX - 34, 226, 68, 22);
          ctx.fillStyle = "#d97706";
          ctx.fillRect(sgX - 32, 228, 64, 18);
          ctx.fillStyle = "#141020";
          ctx.font = "bold 9px Silkscreen, monospace";
          ctx.textAlign = "center";
          ctx.fillText("MOORHUHN", sgX, 240);
        }

        // Classic Rotating Wooden Windmill
        const wmX = WINDMILL_X - hOff;
        if (wmX > -120 && wmX < VIEW_W + 120) {
          // Tower
          ctx.fillStyle = "#141020";
          ctx.fillRect(wmX - 24, 178, 48, 86);
          ctx.fillStyle = "#b45309";
          ctx.fillRect(wmX - 22, 180, 44, 82);
          ctx.fillStyle = "#92400e";
          ctx.fillRect(wmX - 18, 184, 36, 74);
          // Cap roof
          ctx.fillStyle = "#7f1d1d";
          ctx.fillRect(wmX - 26, 166, 52, 14);
          ctx.fillRect(wmX - 16, 158, 32, 10);
          // Door
          ctx.fillStyle = "#451a03";
          ctx.fillRect(wmX - 8, 232, 16, 28);
          // Spinning Blades
          ctx.save();
          ctx.translate(wmX, 184);
          ctx.rotate(st.windmillAng);
          for (let b = 0; b < 4; b++) {
            ctx.rotate(Math.PI / 2);
            ctx.fillStyle = "#451a03";
            ctx.fillRect(-2, 0, 4, 54);
            ctx.fillStyle = "#fef3c7";
            ctx.fillRect(2, 12, 12, 38);
            ctx.fillStyle = "#92400e";
            ctx.fillRect(2, 24, 12, 2);
            ctx.fillRect(2, 36, 12, 2);
          }
          ctx.fillStyle = "#141020";
          ctx.fillRect(-5, -5, 10, 10);
          ctx.fillStyle = "#fbbf24";
          ctx.fillRect(-3, -3, 6, 6);
          ctx.restore();
        }

        // Midground Chickens (tier 1)
        for (const c of st.chickens) {
          if (c.tier === 1 && !c.peeker) {
            drawMoorhuhn(ctx, c.x - st.camX, c.y, 0.88, c.vx >= 0 ? 1 : -1, c.flap, {
              dead: c.dead,
              rot: c.rot,
              gold: c.gold,
            });
          }
        }

        // 4. Foreground Meadow, Trees, Wooden Fence (1.0x parallax)
        ctx.fillStyle = "#2d6a3e";
        ctx.fillRect(0, 280, VIEW_W, 100);
        ctx.fillStyle = "#225431";
        ctx.fillRect(0, 318, VIEW_W, 62);

        // Trees
        for (const tx of TREE_X) {
          const sx = tx - st.camX;
          if (sx < -60 || sx > VIEW_W + 60) continue;
          ctx.fillStyle = "#5c3317";
          ctx.fillRect(sx - 6, 230, 12, 62);
          ctx.fillStyle = "#166534";
          ctx.fillRect(sx - 26, 184, 52, 48);
          ctx.fillStyle = "#22c55e";
          ctx.fillRect(sx - 20, 174, 40, 34);
          ctx.fillStyle = "#4ade80";
          ctx.fillRect(sx - 12, 178, 16, 12);
        }

        // Wooden Fence
        ctx.fillStyle = "#78350f";
        ctx.fillRect(0, 292, VIEW_W, 5);
        ctx.fillRect(0, 310, VIEW_W, 5);
        for (let fx = 0; fx <= WORLD_W; fx += 64) {
          const sx = fx - st.camX;
          if (sx < -20 || sx > VIEW_W + 20) continue;
          ctx.fillStyle = "#5c2a0c";
          ctx.fillRect(sx - 4, 282, 9, 44);
          ctx.fillStyle = "#92400e";
          ctx.fillRect(sx - 2, 284, 4, 40);
        }

        // Peeking Chickens (behind foreground bushes!)
        for (const c of st.chickens) {
          if (c.peeker) {
            drawMoorhuhn(ctx, c.x - st.camX, c.y, 1.38, 1, 0, {
              dead: c.dead,
              rot: c.rot,
              peeker: true,
            });
          }
        }

        // Foreground Bushes & Wildflowers
        for (const bx of BUSH_X) {
          const sx = bx - st.camX;
          if (sx < -60 || sx > VIEW_W + 60) continue;
          ctx.fillStyle = "#14532d";
          ctx.fillRect(sx - 34, 318, 68, 36);
          ctx.fillStyle = "#15803d";
          ctx.fillRect(sx - 26, 308, 52, 34);
          ctx.fillStyle = "#22c55e";
          ctx.fillRect(sx - 18, 312, 24, 14);
          // Wildflowers
          ctx.fillStyle = "#fde047";
          ctx.fillRect(sx - 16, 326, 4, 4);
          ctx.fillStyle = "#f472b6";
          ctx.fillRect(sx + 12, 322, 4, 4);
        }

        // Near Chickens (tier 0)
        for (const c of st.chickens) {
          if (c.tier === 0 && !c.peeker) {
            drawMoorhuhn(ctx, c.x - st.camX, c.y, 1.32, c.vx >= 0 ? 1 : -1, c.flap, {
              dead: c.dead,
              rot: c.rot,
              gold: c.gold,
            });
          }
        }

        // Feathers
        for (const f of st.feathers) {
          ctx.globalAlpha = Math.max(0, Math.min(1, f.life * 1.4));
          ctx.fillStyle = f.color;
          ctx.fillRect(f.x - st.camX, f.y, f.size, f.size);
        }
        ctx.globalAlpha = 1;

        // Floating score popups
        for (const p of st.floats) {
          ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.4));
          ctx.font = "bold 14px Silkscreen, monospace";
          ctx.textAlign = "center";
          ctx.fillStyle = "#141020";
          ctx.fillText(p.text, p.x - st.camX + 2, p.y + 2);
          ctx.fillStyle = p.color;
          ctx.fillText(p.text, p.x - st.camX, p.y);
        }
        ctx.globalAlpha = 1;

        // Muzzle Flashes
        for (const m of st.flashes) {
          ctx.fillStyle = "rgba(254, 240, 138, 0.85)";
          ctx.beginPath();
          ctx.arc(m.x, m.y, 16 * (m.life / 0.1), 0, Math.PI * 2);
          ctx.fill();
        }

        // ======================== IN-CANVAS HUD ========================
        // Panorama Mini-Radar (top center)
        const radW = 148;
        const radX = (VIEW_W - radW) / 2;
        const radY = 10;
        ctx.fillStyle = "rgba(11, 8, 23, 0.72)";
        ctx.fillRect(radX, radY, radW, 14);
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 1;
        ctx.strokeRect(radX + 0.5, radY + 0.5, radW - 1, 13);
        // Camera window
        const winX = radX + (st.camX / WORLD_W) * radW;
        const winW = (VIEW_W / WORLD_W) * radW;
        ctx.fillStyle = "rgba(127, 212, 230, 0.25)";
        ctx.fillRect(winX, radY + 1, winW, 12);
        ctx.strokeStyle = "#7fd4e6";
        ctx.strokeRect(winX + 0.5, radY + 1.5, winW - 1, 11);
        // Chicken blips on radar
        for (const c of st.chickens) {
          if (c.dead) continue;
          const bx = radX + Math.max(2, Math.min(radW - 4, (c.x / WORLD_W) * radW));
          ctx.fillStyle = c.gold ? "#fde047" : c.peeker ? "#f472b6" : "#fb923c";
          ctx.fillRect(bx, radY + 5, 3, 4);
        }

        // Shotgun Shell Magazine (bottom-right, just like original Moorhuhn!)
        const magX = VIEW_W - 178;
        const magY = VIEW_H - 42;
        ctx.fillStyle = "rgba(11, 8, 23, 0.78)";
        ctx.fillRect(magX - 8, magY - 6, 178, 40);
        ctx.strokeStyle = st.ammo === 0 ? "#ef4444" : "#334155";
        ctx.lineWidth = 2;
        ctx.strokeRect(magX - 8, magY - 6, 178, 40);

        for (let i = 0; i < MAX_AMMO; i++) {
          const sx = magX + i * 21;
          const loaded = i < st.ammo && st.reloadMs <= 0;
          ctx.fillStyle = loaded ? "#141020" : "rgba(255,255,255,0.12)";
          ctx.fillRect(sx, magY, 14, 28);
          if (loaded) {
            ctx.fillStyle = "#dc2626";
            ctx.fillRect(sx + 2, magY + 2, 10, 17);
            ctx.fillStyle = "#f87171";
            ctx.fillRect(sx + 3, magY + 3, 3, 14);
            ctx.fillStyle = "#fbbf24";
            ctx.fillRect(sx + 2, magY + 19, 10, 7);
          }
        }

        // Reload / Empty prompt banner
        if (st.reloadMs > 0) {
          ctx.fillStyle = "rgba(11, 8, 23, 0.8)";
          ctx.fillRect(VIEW_W / 2 - 90, VIEW_H - 44, 180, 26);
          ctx.font = "bold 12px Silkscreen, monospace";
          ctx.textAlign = "center";
          ctx.fillStyle = "#7fd4e6";
          ctx.fillText("LÄDT NACH...", VIEW_W / 2, VIEW_H - 27);
        } else if (st.ammo === 0 || st.emptyFlash > 0) {
          ctx.fillStyle = "rgba(127, 29, 29, 0.9)";
          ctx.fillRect(VIEW_W / 2 - 120, VIEW_H - 44, 240, 26);
          ctx.font = "bold 11px Silkscreen, monospace";
          ctx.textAlign = "center";
          ctx.fillStyle = "#fde047";
          ctx.fillText("NACHLADEN! (RECHTSKLICK / R)", VIEW_W / 2, VIEW_H - 27);
        }

        // Custom Pixel Crosshair (Desktop hover)
        if (st.mouseIn) {
          const cx = Math.round(st.mouseX);
          const cy = Math.round(st.mouseY);
          const spread = 6 + Math.round(st.recoil * 10);
          ctx.strokeStyle = "#141020";
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(cx, cy, spread + 4, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = st.reloadMs > 0 ? "#7fd4e6" : st.ammo === 0 ? "#94a3b8" : "#ef4444";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, spread + 4, 0, Math.PI * 2);
          ctx.stroke();

          // Cross ticks
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(cx - 1, cy - 1, 2, 2);
          ctx.fillStyle = st.reloadMs > 0 ? "#7fd4e6" : "#ef4444";
          ctx.fillRect(cx - spread - 10, cy - 1, 8, 2);
          ctx.fillRect(cx + spread + 2, cy - 1, 8, 2);
          ctx.fillRect(cx - 1, cy - spread - 10, 2, 8);
          ctx.fillRect(cx - 1, cy + spread + 2, 2, 8);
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
        extra={hud.combo >= 3 ? `${hud.combo}× SERIE!` : `${hud.ammo}/${MAX_AMMO} SCHUSS`}
        timer={hud.left}
        score={hud.score}
      />
      <div className="arc-legend xs muted">
        <span className="row" style={{ gap: 4 }}>
          <PixelIcon name="chicken" size={14} /> Nah +5 · Mittel +10 · Fern +25
        </span>
        <span className="row" style={{ gap: 4 }}>
          <PixelIcon name="crown" size={14} /> Gold +50
        </span>
        <span className="row" style={{ gap: 4 }}>
          <PixelIcon name="target" size={14} /> Busch/Ballon/Hut +15–25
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
          className="retro-canvas moorhuhn-canvas"
          onPointerEnter={() => {
            stateRef.current.mouseIn = true;
          }}
          onPointerLeave={() => {
            stateRef.current.mouseIn = false;
          }}
          onPointerMove={(e) => {
            const p = toCanvasCoords(e.clientX, e.clientY);
            stateRef.current.mouseX = p.x;
            stateRef.current.mouseY = p.y;
            if (dragRef.current && dragRef.current.id === e.pointerId) {
              const dx = e.clientX - dragRef.current.startX;
              if (Math.abs(dx) > 10) dragRef.current.moved = true;
              if (dragRef.current.moved) {
                stateRef.current.camX = Math.max(0, Math.min(MAX_CAM, dragRef.current.startCam - dx * 1.4));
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
            stateRef.current.mouseX = p.x;
            stateRef.current.mouseY = p.y;
            if (e.pointerType === "touch") {
              dragRef.current = {
                id: e.pointerId,
                startX: e.clientX,
                startCam: stateRef.current.camX,
                moved: false,
              };
            } else {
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

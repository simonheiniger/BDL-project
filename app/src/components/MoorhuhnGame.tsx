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

const VIEW_W = 960;
const VIEW_H = 540;
const WORLD_W = 2400;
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
  rot: number;
  vrot: number;
  color: string;
  life: number;
  maxLife: number;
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

type Cloud = { x: number; y: number; scale: number; speed: number };

const PEEK_SPOTS = [285, 690, 1110, 1620, 2070];
const TREE_X = [160, 510, 930, 1380, 1815, 2210];
const BUSH_X = [105, 285, 690, 1110, 1470, 1620, 2070, 2280];
const SCARECROW_X = 780;
const WINDMILL_X = 1695;
const COTTAGE_X = 405;
const SIGN_X = 1255;

/** Zeichnet ein liebevoll illustriertes Moorhuhn mit runden Formen, Farbverläufen & fließendem Flügelschlag */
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
  ctx.translate(x, y);
  if (opts.rot) ctx.rotate(opts.rot);
  ctx.scale(dir * scale, scale);

  const outline = "#231712";
  const bodyDark = opts.gold ? "#b45309" : "#6b3416";
  const bodyMid = opts.gold ? "#f59e0b" : "#a35628";
  const bodyLight = opts.gold ? "#fef08a" : "#d98848";
  const bellyCol = opts.gold ? "#fffbeb" : "#f3cfa2";
  const wingDark = opts.gold ? "#d97706" : "#5e2d13";
  const combCol = "#e11d48";

  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // Schwanzfedern (gefächert)
  for (let i = -1; i <= 1; i++) {
    ctx.save();
    ctx.translate(-22, -2 + i * 4);
    ctx.rotate(-0.35 + i * 0.28);
    ctx.fillStyle = i === 0 ? bodyMid : wingDark;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(-6, 0, 11, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Beine (hängend beim Fliegen)
  if (!opts.peeker) {
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-6, 12);
    ctx.lineTo(-9, 22);
    ctx.lineTo(-14, 24);
    ctx.moveTo(-9, 22);
    ctx.lineTo(-5, 25);
    ctx.moveTo(4, 12);
    ctx.lineTo(2, 22);
    ctx.lineTo(-3, 24);
    ctx.moveTo(2, 22);
    ctx.lineTo(7, 25);
    ctx.stroke();
  }

  // Hinterer Flügel
  if (!opts.peeker) {
    const wf = Math.sin(flapPhase);
    ctx.save();
    ctx.translate(-2, -6);
    ctx.rotate(-0.45 + wf * 0.72);
    ctx.fillStyle = wingDark;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(-6, -12, 10, 16, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Körper (rundes, schattiertes Federkleid)
  const bodyGrad = ctx.createRadialGradient(-2, -6, 3, 0, 2, 24);
  bodyGrad.addColorStop(0, bodyLight);
  bodyGrad.addColorStop(0.55, bodyMid);
  bodyGrad.addColorStop(1, bodyDark);
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(-2, 1, 22, 15, -0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Heller Bauch
  ctx.fillStyle = bellyCol;
  ctx.beginPath();
  ctx.ellipse(2, 6, 13, 8, 0.08, 0, Math.PI * 2);
  ctx.fill();

  // Vorderer Flügel (mit weichem Flügelschlag)
  if (!opts.peeker) {
    const wf = Math.sin(flapPhase);
    ctx.save();
    ctx.translate(-4, -2);
    ctx.rotate(-0.2 + wf * 0.85);
    const wGrad = ctx.createLinearGradient(0, -18, 0, 12);
    wGrad.addColorStop(0, bodyLight);
    wGrad.addColorStop(1, wingDark);
    ctx.fillStyle = wGrad;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.quadraticCurveTo(2, -22, -16, -15);
    ctx.quadraticCurveTo(-22, -4, -10, 6);
    ctx.quadraticCurveTo(0, 8, 8, 0);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Hals & Kopf
  const headGrad = ctx.createRadialGradient(14, -15, 2, 15, -13, 14);
  headGrad.addColorStop(0, bodyLight);
  headGrad.addColorStop(1, bodyMid);
  ctx.fillStyle = headGrad;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(15, -12, 12, 11.5, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Kamm oder goldene Krone
  if (opts.gold) {
    ctx.fillStyle = "#fde047";
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(8, -22);
    ctx.lineTo(7, -32);
    ctx.lineTo(12, -26);
    ctx.lineTo(16, -34);
    ctx.lineTo(20, -26);
    ctx.lineTo(24, -31);
    ctx.lineTo(22, -21);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.arc(16, -24, 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = combCol;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(10, -23, 4.5, Math.PI * 0.7, Math.PI * 2.1);
    ctx.arc(15, -25, 5, Math.PI * 0.9, Math.PI * 2.1);
    ctx.arc(20, -22, 4, Math.PI * 0.9, Math.PI * 2.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Kehllappen
  ctx.fillStyle = combCol;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(23, -4, 3.5, 5, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Schnabel
  ctx.fillStyle = "#fbbf24";
  ctx.strokeStyle = outline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(24, -15);
  ctx.quadraticCurveTo(36, -12, 34, -8);
  ctx.lineTo(24, -7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Ausdrucksstarkes Cartoon-Auge (bei Treffer: X-Auge)
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = outline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(18, -14, 5.5, 6.2, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (opts.dead) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(15, -17);
    ctx.lineTo(21, -11);
    ctx.moveTo(21, -17);
    ctx.lineTo(15, -11);
    ctx.stroke();
  } else {
    ctx.fillStyle = "#111827";
    ctx.beginPath();
    ctx.arc(19.5, -14, 2.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(20.5, -15.3, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawCloud(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  // Warmer Schatten unter der Wolke
  ctx.fillStyle = "rgba(186, 214, 245, 0.72)";
  ctx.beginPath();
  ctx.ellipse(0, 14, 54, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  // Flauschige weisse Wolkenballen
  ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
  ctx.beginPath();
  ctx.arc(-32, 6, 18, 0, Math.PI * 2);
  ctx.arc(-10, -4, 24, 0, Math.PI * 2);
  ctx.arc(18, -1, 21, 0, Math.PI * 2);
  ctx.arc(36, 8, 15, 0, Math.PI * 2);
  ctx.fill();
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
    hatY: 315,
    hatVx: 0,
    hatVy: 0,
    hatRot: 0,
    nextId: 1,
    spawnTimer: 0.4,
    peekTimer: 3.0,
    balloonTimer: 10,
    lastCountdownSec: 6,
    chickens: [] as Chicken[],
    balloon: { active: false, x: -90, y: 112, vx: 52, popped: false } as Balloon,
    feathers: [] as Feather[],
    floats: [] as FloatPop[],
    flashes: [] as MuzzleFlash[],
    clouds: [
      { x: 140, y: 74, scale: 1.0, speed: 9 },
      { x: 560, y: 104, scale: 1.25, speed: 6.5 },
      { x: 1080, y: 62, scale: 1.1, speed: 8 },
      { x: 1650, y: 92, scale: 1.3, speed: 6 },
      { x: 2120, y: 70, scale: 0.95, speed: 9.5 },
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
    const gold = roll < 0.08;
    const tier: 0 | 1 | 2 = gold ? 2 : roll < 0.36 ? 2 : roll < 0.72 ? 1 : 0;
    const fromLeft = r() < 0.5;
    const speedBase = tier === 2 ? 175 : tier === 1 ? 128 : 88;
    const vx = (fromLeft ? 1 : -1) * (speedBase + r() * 64) * (gold ? 1.2 : 1);
    const yMin = tier === 2 ? 62 : tier === 1 ? 118 : 185;
    const yMax = tier === 2 ? 195 : tier === 1 ? 295 : 352;
    const baseY = yMin + r() * (yMax - yMin);
    st.chickens.push({
      id: st.nextId++,
      x: fromLeft ? -60 : WORLD_W + 60,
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
      y: 500,
      baseY: 500,
      peekY: 422,
      vx: 0,
      vy: 0,
      tier: 0,
      peeker: true,
      peekTimer: 2.4,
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
    st.shake = 7;
    st.flashes.push({ x: canvasX, y: canvasY, life: 0.11 });
    sfx.shot();

    const worldX = canvasX + st.camX;
    const worldY = canvasY;
    let hitSomething = false;

    const candidates = st.chickens
      .filter((c) => !c.dead)
      .sort((a, b) => a.tier - b.tier);

    for (const c of candidates) {
      const scale = c.peeker ? 1.45 : c.tier === 0 ? 1.32 : c.tier === 1 ? 0.9 : 0.6;
      const hitRx = 34 * scale + 8;
      const hitRy = 28 * scale + 8;
      const dx = worldX - c.x;
      const dy = worldY - (c.y - 4 * scale);
      if ((dx * dx) / (hitRx * hitRx) + (dy * dy) / (hitRy * hitRy) <= 1) {
        c.dead = true;
        c.fallVy = -165;
        hitSomething = true;
        st.hits++;
        st.combo++;
        const basePts = c.gold ? 50 : c.peeker ? 15 : c.tier === 2 ? 25 : c.tier === 1 ? 10 : 5;
        const bonus = st.combo >= 5 ? 5 : 0;
        const pts = basePts + bonus;
        st.score += pts;
        sfx.chicken();
        if (c.gold || c.tier === 2) sfx.coin();

        const fCols = c.gold ? ["#fde047", "#f59e0b", "#fffbeb"] : ["#8c451d", "#c77438", "#f3cfa2", "#ffffff"];
        for (let i = 0; i < 16; i++) {
          const ang = (Math.PI * 2 * i) / 16 + Math.random() * 0.4;
          const spd = 60 + Math.random() * 170;
          const life = 0.75 + Math.random() * 0.6;
          st.feathers.push({
            x: c.x,
            y: c.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 65,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 9,
            color: fCols[i % fCols.length],
            life,
            maxLife: life,
            size: 5 + Math.random() * 5,
          });
        }
        st.floats.push({
          x: c.x,
          y: c.y - 24,
          text: c.gold ? `+${pts} GOLD!` : `+${pts}`,
          color: c.gold ? "#fde047" : c.tier === 2 ? "#fbbf24" : c.peeker ? "#f472b6" : c.tier === 1 ? "#86efac" : "#ffffff",
          life: 1.0,
        });
        break;
      }
    }

    // Heißluftballon
    if (!hitSomething && st.balloon.active && !st.balloon.popped) {
      const bx = st.balloon.x - st.camX * 0.55;
      const by = st.balloon.y;
      if (Math.hypot(canvasX - bx, canvasY - by) <= 40) {
        st.balloon.popped = true;
        st.balloon.active = false;
        hitSomething = true;
        st.hits++;
        st.combo++;
        st.score += 25;
        sfx.coin();
        const cols = ["#ef4444", "#fbbf24", "#38bdf8", "#4ade80", "#f472b6"];
        for (let i = 0; i < 20; i++) {
          const ang = (Math.PI * 2 * i) / 20;
          const life = 0.85;
          st.feathers.push({
            x: bx + st.camX,
            y: by,
            vx: Math.cos(ang) * (80 + Math.random() * 140),
            vy: Math.sin(ang) * (80 + Math.random() * 140) - 40,
            rot: Math.random() * Math.PI,
            vrot: (Math.random() - 0.5) * 10,
            color: cols[i % cols.length],
            life,
            maxLife: life,
            size: 6,
          });
        }
        st.floats.push({ x: bx + st.camX, y: by - 20, text: "+25 BALLON!", color: "#7fd4e6", life: 1.05 });
      }
    }

    // Easter Egg: Strohhut der Vogelscheuche
    if (!hitSomething && !st.hatOff) {
      const sx = SCARECROW_X - st.camX * 0.72;
      const sy = 315;
      if (Math.abs(canvasX - sx) < 30 && Math.abs(canvasY - sy) < 22) {
        st.hatOff = true;
        st.hatX = SCARECROW_X;
        st.hatY = 315;
        st.hatVx = 95;
        st.hatVy = -260;
        hitSomething = true;
        st.hits++;
        st.combo++;
        st.score += 25;
        sfx.coin();
        st.floats.push({ x: sx + st.camX, y: sy - 24, text: "+25 HUT!", color: "#fde047", life: 1.1 });
      }
    }

    if (!hitSomething) {
      st.combo = 0;
    }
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
        c.x = 180 + rngRef.current() * (WORLD_W - 360);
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
      let camVel = st.panDir * 640;
      if (camVel === 0 && st.mouseIn && !dragRef.current) {
        const edge = 140;
        if (st.mouseX < edge) camVel = -((edge - st.mouseX) / edge) * 600;
        else if (st.mouseX > VIEW_W - edge) camVel = ((st.mouseX - (VIEW_W - edge)) / edge) * 600;
      }
      st.camX = Math.max(0, Math.min(MAX_CAM, st.camX + camVel * dt));

      st.windmillAng += dt * 1.1;
      for (const cl of st.clouds) {
        cl.x += cl.speed * dt;
        if (cl.x > WORLD_W + 180) cl.x = -180;
      }

      if (st.recoil > 0) st.recoil = Math.max(0, st.recoil - dt * 7);
      if (st.shake > 0) st.shake = Math.max(0, st.shake - dt * 36);
      if (st.emptyFlash > 0) st.emptyFlash = Math.max(0, st.emptyFlash - dt);

      if (st.reloadMs > 0) {
        st.reloadMs -= dt * 1000;
        if (st.reloadMs <= 0) {
          st.reloadMs = 0;
          st.ammo = MAX_AMMO;
        }
      }

      if (st.hatOff && st.hatY < VIEW_H + 60) {
        st.hatVy += 680 * dt;
        st.hatX += st.hatVx * dt;
        st.hatY += st.hatVy * dt;
        st.hatRot += 7 * dt;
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
        const aliveFlying = st.chickens.filter((c) => !c.dead && !c.peeker).length;
        if (st.spawnTimer <= 0 && aliveFlying < 11) {
          spawnFlyingChicken(st);
          st.spawnTimer = 0.55 + rngRef.current() * 0.65;
        }

        st.peekTimer -= dt;
        if (st.peekTimer <= 0) {
          spawnPeeker(st);
          st.peekTimer = 4.2 + rngRef.current() * 3.5;
        }

        st.balloonTimer -= dt;
        if (st.balloonTimer <= 0 && !st.balloon.active) {
          st.balloon = { active: true, x: -80, y: 86 + rngRef.current() * 62, vx: 52, popped: false };
          st.balloonTimer = 22 + rngRef.current() * 8;
        }
      }

      if (st.balloon.active) {
        st.balloon.x += st.balloon.vx * dt;
        if (st.balloon.x > WORLD_W + 120) st.balloon.active = false;
      }

      for (const c of st.chickens) {
        if (c.dead) {
          c.fallVy += 780 * dt;
          c.y += c.fallVy * dt;
          c.x += c.vx * 0.25 * dt;
          c.rot += (c.vx >= 0 ? 1 : -1) * 9 * dt;
        } else if (c.peeker) {
          c.peekTimer = (c.peekTimer ?? 2) - dt;
          const targetY = c.peekTimer > 0.35 ? (c.peekY ?? 422) : 515;
          c.y += (targetY - c.y) * Math.min(1, dt * 10);
          if (c.peekTimer <= 0 && c.y > 505) c.y = VIEW_H + 120;
        } else {
          c.flap += dt * (c.tier === 2 ? 16 : c.tier === 1 ? 13 : 10);
          c.x += c.vx * dt;
          c.y = c.baseY + Math.sin(c.flap * 0.45) * (c.tier === 2 ? 16 : 11);
        }
      }
      st.chickens = st.chickens.filter(
        (c) => c.x > -130 && c.x < WORLD_W + 130 && c.y < VIEW_H + 100,
      );

      for (const f of st.feathers) {
        f.vy += 190 * dt;
        f.vx *= 0.975;
        f.x += f.vx * dt + Math.sin(now * 0.01 + f.rot) * 18 * dt;
        f.y += f.vy * dt;
        f.rot += f.vrot * dt;
        f.life -= dt;
      }
      st.feathers = st.feathers.filter((f) => f.life > 0);

      for (const p of st.floats) {
        p.y -= 52 * dt;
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
          reloading: st.reloadMs > 0,
        });
      }

      // ======================== SMOOTH ILLUSTRATED RENDER ========================
      const cv = canvasRef.current;
      const ctx = cv?.getContext("2d");
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.save();
        if (st.shake > 0.2) {
          ctx.translate((Math.random() - 0.5) * st.shake, (Math.random() - 0.5) * st.shake);
        }

        // 1. Warmer schottischer Nachmittags-Himmel
        const sky = ctx.createLinearGradient(0, 0, 0, 360);
        sky.addColorStop(0, "#1d4ed8");
        sky.addColorStop(0.45, "#60a5fa");
        sky.addColorStop(0.8, "#bae6fd");
        sky.addColorStop(1, "#fef3c7");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);

        // Weiche Sonne mit Strahlen-Halo
        const sunX = 780 - st.camX * 0.12;
        const sunGrad = ctx.createRadialGradient(sunX, 82, 14, sunX, 82, 115);
        sunGrad.addColorStop(0, "#fffbeb");
        sunGrad.addColorStop(0.25, "rgba(253, 224, 71, 0.85)");
        sunGrad.addColorStop(0.55, "rgba(253, 224, 71, 0.22)");
        sunGrad.addColorStop(1, "rgba(253, 224, 71, 0)");
        ctx.fillStyle = sunGrad;
        ctx.beginPath();
        ctx.arc(sunX, 82, 115, 0, Math.PI * 2);
        ctx.fill();

        // Flauschige Wolken
        for (const cl of st.clouds) {
          const cx = cl.x - st.camX * 0.2;
          if (cx < -160 || cx > VIEW_W + 160) continue;
          drawCloud(ctx, cx, cl.y, cl.scale);
        }

        // 2. Ferne schottische Bergkette (0.28x Parallax)
        const mFar = st.camX * 0.28;
        const farGrad = ctx.createLinearGradient(0, 150, 0, 340);
        farGrad.addColorStop(0, "#64748b");
        farGrad.addColorStop(1, "#94a3b8");
        ctx.fillStyle = farGrad;
        ctx.beginPath();
        ctx.moveTo(-40, 360);
        const farPeaks = [
          [0, 270], [180, 192], [350, 245], [560, 168], [760, 238],
          [980, 175], [1180, 240], [1380, 162], [1580, 236], [1780, 190], [1980, 265],
        ];
        for (let i = 0; i < farPeaks.length; i++) {
          const [px, py] = farPeaks[i];
          ctx.lineTo(px - mFar, py);
        }
        ctx.lineTo(VIEW_W + 60, 360);
        ctx.closePath();
        ctx.fill();

        // Nähere violette Highland-Berge + Burgruine (0.38x Parallax)
        const mOff = st.camX * 0.38;
        const midMtn = ctx.createLinearGradient(0, 190, 0, 360);
        midMtn.addColorStop(0, "#4c5b8a");
        midMtn.addColorStop(1, "#6d83a8");
        ctx.fillStyle = midMtn;
        ctx.beginPath();
        ctx.moveTo(-40, 370);
        const peaks = [
          [0, 290], [170, 224], [340, 275], [530, 200], [740, 265],
          [950, 205], [1150, 262], [1370, 195], [1580, 268], [1790, 224], [2020, 286],
        ];
        for (const [px, py] of peaks) ctx.lineTo(px - mOff, py);
        ctx.lineTo(VIEW_W + 60, 370);
        ctx.closePath();
        ctx.fill();

        // Schottische Burgruine auf dem Bergkamm
        const castleX = 1045 - mOff;
        if (castleX > -140 && castleX < VIEW_W + 140) {
          ctx.fillStyle = "#334155";
          ctx.fillRect(castleX, 175, 34, 68);
          ctx.fillRect(castleX + 34, 196, 46, 47);
          ctx.fillRect(castleX + 74, 184, 24, 59);
          // Zinnen
          for (let b = 0; b < 3; b++) ctx.fillRect(castleX + b * 12, 166, 9, 9);
          for (let b = 0; b < 2; b++) ctx.fillRect(castleX + 74 + b * 14, 176, 9, 8);
          // Bogenfenster
          ctx.fillStyle = "#1e293b";
          ctx.beginPath();
          ctx.arc(castleX + 17, 196, 5, Math.PI, 0);
          ctx.lineTo(castleX + 22, 208);
          ctx.lineTo(castleX + 12, 208);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(castleX + 56, 214, 7, Math.PI, 0);
          ctx.lineTo(castleX + 63, 228);
          ctx.lineTo(castleX + 49, 228);
          ctx.fill();
          // Wehende Flagge
          const wave = Math.sin(now * 0.008) * 3;
          ctx.strokeStyle = "#cbd5e1";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(castleX + 17, 166);
          ctx.lineTo(castleX + 17, 144);
          ctx.stroke();
          ctx.fillStyle = "#dc2626";
          ctx.beginPath();
          ctx.moveTo(castleX + 18, 145);
          ctx.quadraticCurveTo(castleX + 28, 143 + wave, castleX + 36, 149 - wave * 0.5);
          ctx.lineTo(castleX + 18, 155);
          ctx.closePath();
          ctx.fill();
        }

        // Heißluftballon (0.55x Parallax)
        if (st.balloon.active && !st.balloon.popped) {
          const bx = st.balloon.x - st.camX * 0.55;
          const by = st.balloon.y;
          ctx.save();
          ctx.translate(bx, by);
          const bGrad = ctx.createRadialGradient(-8, -10, 4, 0, 0, 32);
          bGrad.addColorStop(0, "#fca5a5");
          bGrad.addColorStop(0.5, "#ef4444");
          bGrad.addColorStop(1, "#991b1b");
          ctx.fillStyle = bGrad;
          ctx.strokeStyle = "#231712";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(0, -4, 24, 28, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          // Goldener Mittelstreifen
          ctx.fillStyle = "#fde047";
          ctx.beginPath();
          ctx.ellipse(0, -4, 9, 27, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          // Korb & Seile
          ctx.strokeStyle = "#451a03";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(-7, 22);
          ctx.lineTo(-5, 32);
          ctx.moveTo(7, 22);
          ctx.lineTo(5, 32);
          ctx.stroke();
          ctx.fillStyle = "#92400e";
          ctx.fillRect(-8, 32, 16, 11);
          ctx.strokeRect(-8, 32, 16, 11);
          ctx.restore();
        }

        // Ferne Moorhühner (tier 2)
        for (const c of st.chickens) {
          if (c.tier === 2 && !c.peeker) {
            drawMoorhuhn(ctx, c.x - st.camX, c.y, 0.6, c.vx >= 0 ? 1 : -1, c.flap, {
              dead: c.dead,
              rot: c.rot,
              gold: c.gold,
            });
          }
        }

        // 3. Sanfte grüne Highland-Hügel (0.72x Parallax)
        const hOff = st.camX * 0.72;
        const hillGrad = ctx.createLinearGradient(0, 300, 0, 460);
        hillGrad.addColorStop(0, "#5cb85c");
        hillGrad.addColorStop(0.55, "#3f8a4e");
        hillGrad.addColorStop(1, "#2a6439");
        ctx.fillStyle = hillGrad;
        ctx.beginPath();
        ctx.moveTo(-40, VIEW_H);
        for (let wx = -40; wx <= 2100; wx += 40) {
          const hy = 338 + Math.sin(wx * 0.0055) * 28 + Math.cos(wx * 0.011) * 14;
          ctx.lineTo(wx - hOff, hy);
        }
        ctx.lineTo(VIEW_W + 40, VIEW_H);
        ctx.closePath();
        ctx.fill();

        // Gemütliche schottische Steinhütte mit Rauch
        const cotX = COTTAGE_X - hOff;
        if (cotX > -180 && cotX < VIEW_W + 180) {
          // Schornstein & weicher Rauch
          ctx.fillStyle = "#78350f";
          ctx.fillRect(cotX + 82, 256, 18, 38);
          for (let s = 0; s < 3; s++) {
            const p = ((now * 0.00055 + s * 0.33) % 1);
            ctx.fillStyle = `rgba(255, 255, 255, ${(1 - p) * 0.55})`;
            ctx.beginPath();
            ctx.arc(cotX + 91 + p * 18, 250 - p * 44, 7 + p * 10, 0, Math.PI * 2);
            ctx.fill();
          }
          // Hauswand
          const wallGrad = ctx.createLinearGradient(cotX, 294, cotX, 368);
          wallGrad.addColorStop(0, "#fffbeb");
          wallGrad.addColorStop(1, "#e7dcc3");
          ctx.fillStyle = wallGrad;
          ctx.strokeStyle = "#231712";
          ctx.lineWidth = 2.2;
          ctx.fillRect(cotX, 296, 114, 68);
          ctx.strokeRect(cotX, 296, 114, 68);
          // Satteldach
          ctx.fillStyle = "#991b1b";
          ctx.beginPath();
          ctx.moveTo(cotX - 14, 300);
          ctx.lineTo(cotX + 57, 252);
          ctx.lineTo(cotX + 128, 300);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          // Holztür & warmes Fenster
          ctx.fillStyle = "#78350f";
          ctx.fillRect(cotX + 18, 322, 24, 42);
          ctx.strokeRect(cotX + 18, 322, 24, 42);
          ctx.fillStyle = "#fde047";
          ctx.fillRect(cotX + 62, 316, 28, 24);
          ctx.strokeRect(cotX + 62, 316, 28, 24);
          ctx.beginPath();
          ctx.moveTo(cotX + 76, 316);
          ctx.lineTo(cotX + 76, 340);
          ctx.moveTo(cotX + 62, 328);
          ctx.lineTo(cotX + 90, 328);
          ctx.stroke();
        }

        // Klassische Vogelscheuche (abschießbarer Strohhut!)
        const scX = SCARECROW_X - hOff;
        if (scX > -90 && scX < VIEW_W + 90) {
          ctx.strokeStyle = "#5c2a0c";
          ctx.lineWidth = 7;
          ctx.beginPath();
          ctx.moveTo(scX, 330);
          ctx.lineTo(scX, 398);
          ctx.moveTo(scX - 32, 350);
          ctx.lineTo(scX + 32, 350);
          ctx.stroke();
          // Hemd
          ctx.fillStyle = "#dc2626";
          ctx.strokeStyle = "#231712";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(scX - 16, 342, 32, 28, 5);
          ctx.fill();
          ctx.stroke();
          // Kopf
          ctx.fillStyle = "#fde68a";
          ctx.beginPath();
          ctx.arc(scX, 330, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#231712";
          ctx.beginPath();
          ctx.arc(scX - 4, 328, 2, 0, Math.PI * 2);
          ctx.arc(scX + 4, 328, 2, 0, Math.PI * 2);
          ctx.fill();
          // Strohhut
          if (!st.hatOff) {
            ctx.fillStyle = "#d97706";
            ctx.beginPath();
            ctx.ellipse(scX, 319, 23, 5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(scX - 12, 318);
            ctx.lineTo(scX - 8, 302);
            ctx.lineTo(scX + 8, 302);
            ctx.lineTo(scX + 12, 318);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#ef4444";
            ctx.fillRect(scX - 10, 313, 20, 4);
          }
        }
        if (st.hatOff && st.hatY < VIEW_H + 60) {
          ctx.save();
          ctx.translate(st.hatX - hOff, st.hatY);
          ctx.rotate(st.hatRot);
          ctx.fillStyle = "#d97706";
          ctx.strokeStyle = "#231712";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(0, 0, 23, 5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillRect(-10, -14, 20, 14);
          ctx.strokeRect(-10, -14, 20, 14);
          ctx.restore();
        }

        // Holzschild "MOORHUHN"
        const sgX = SIGN_X - hOff;
        if (sgX > -120 && sgX < VIEW_W + 120) {
          ctx.fillStyle = "#6b3416";
          ctx.fillRect(sgX - 4, 348, 8, 52);
          ctx.fillStyle = "#c77438";
          ctx.strokeStyle = "#231712";
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.roundRect(sgX - 52, 322, 104, 30, 5);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#231712";
          ctx.font = "bold 13px Silkscreen, monospace";
          ctx.textAlign = "center";
          ctx.fillText("MOORHUHN", sgX, 342);
        }

        // Klassische schottische Windmühle
        const wmX = WINDMILL_X - hOff;
        if (wmX > -180 && wmX < VIEW_W + 180) {
          const twGrad = ctx.createLinearGradient(wmX - 36, 0, wmX + 36, 0);
          twGrad.addColorStop(0, "#92400e");
          twGrad.addColorStop(0.45, "#b45309");
          twGrad.addColorStop(1, "#78350f");
          ctx.fillStyle = twGrad;
          ctx.strokeStyle = "#231712";
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(wmX - 28, 250);
          ctx.lineTo(wmX + 28, 250);
          ctx.lineTo(wmX + 40, 382);
          ctx.lineTo(wmX - 40, 382);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          // Kegeldach
          ctx.fillStyle = "#7f1d1d";
          ctx.beginPath();
          ctx.moveTo(wmX - 34, 252);
          ctx.lineTo(wmX, 214);
          ctx.lineTo(wmX + 34, 252);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          // Rundbogentür
          ctx.fillStyle = "#451a03";
          ctx.beginPath();
          ctx.arc(wmX, 350, 12, Math.PI, 0);
          ctx.lineTo(wmX + 12, 382);
          ctx.lineTo(wmX - 12, 382);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          // Drehende Flügel
          ctx.save();
          ctx.translate(wmX, 260);
          ctx.rotate(st.windmillAng);
          for (let b = 0; b < 4; b++) {
            ctx.rotate(Math.PI / 2);
            ctx.fillStyle = "#451a03";
            ctx.fillRect(-3, 0, 6, 84);
            ctx.fillStyle = "#fef3c7";
            ctx.strokeStyle = "#78350f";
            ctx.lineWidth = 1.5;
            ctx.fillRect(3, 18, 20, 60);
            ctx.strokeRect(3, 18, 20, 60);
            ctx.beginPath();
            ctx.moveTo(3, 38);
            ctx.lineTo(23, 38);
            ctx.moveTo(3, 58);
            ctx.lineTo(23, 58);
            ctx.stroke();
          }
          ctx.fillStyle = "#fbbf24";
          ctx.strokeStyle = "#231712";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // Mittlere Moorhühner (tier 1)
        for (const c of st.chickens) {
          if (c.tier === 1 && !c.peeker) {
            drawMoorhuhn(ctx, c.x - st.camX, c.y, 0.9, c.vx >= 0 ? 1 : -1, c.flap, {
              dead: c.dead,
              rot: c.rot,
              gold: c.gold,
            });
          }
        }

        // 4. Vordergrund-Wiese, Bäume & Holzzaun (1.0x Parallax)
        const meadowGrad = ctx.createLinearGradient(0, 400, 0, VIEW_H);
        meadowGrad.addColorStop(0, "#2f7a41");
        meadowGrad.addColorStop(0.55, "#235c31");
        meadowGrad.addColorStop(1, "#184222");
        ctx.fillStyle = meadowGrad;
        ctx.fillRect(0, 402, VIEW_W, VIEW_H - 402);

        // Bäume mit runden Baumkronen
        for (const tx of TREE_X) {
          const sx = tx - st.camX;
          if (sx < -100 || sx > VIEW_W + 100) continue;
          // Stamm
          ctx.fillStyle = "#6b3a1c";
          ctx.strokeStyle = "#231712";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sx - 8, 326);
          ctx.lineTo(sx + 8, 326);
          ctx.lineTo(sx + 13, 418);
          ctx.lineTo(sx - 13, 418);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          // Laubkrone (Schatten + Hauptgrün + Sonnenlicht)
          ctx.fillStyle = "#166534";
          ctx.beginPath();
          ctx.arc(sx - 24, 306, 28, 0, Math.PI * 2);
          ctx.arc(sx + 24, 308, 26, 0, Math.PI * 2);
          ctx.arc(sx, 282, 36, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#22c55e";
          ctx.beginPath();
          ctx.arc(sx - 16, 296, 22, 0, Math.PI * 2);
          ctx.arc(sx + 14, 298, 20, 0, Math.PI * 2);
          ctx.arc(sx - 2, 274, 28, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#4ade80";
          ctx.beginPath();
          ctx.arc(sx - 8, 266, 15, 0, Math.PI * 2);
          ctx.fill();
        }

        // Holzzaun
        ctx.fillStyle = "#7c421c";
        ctx.fillRect(0, 418, VIEW_W, 8);
        ctx.fillRect(0, 444, VIEW_W, 8);
        ctx.strokeStyle = "#231712";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-2, 418, VIEW_W + 4, 8);
        ctx.strokeRect(-2, 444, VIEW_W + 4, 8);
        for (let fx = 0; fx <= WORLD_W; fx += 96) {
          const sx = fx - st.camX;
          if (sx < -30 || sx > VIEW_W + 30) continue;
          ctx.fillStyle = "#6b3416";
          ctx.fillRect(sx - 6, 404, 13, 66);
          ctx.fillStyle = "#9a5228";
          ctx.fillRect(sx - 3, 406, 5, 62);
          ctx.strokeRect(sx - 6, 404, 13, 66);
        }

        // Busch-Späher (hinter Vordergrund-Büschen!)
        for (const c of st.chickens) {
          if (c.peeker) {
            drawMoorhuhn(ctx, c.x - st.camX, c.y, 1.45, 1, 0, {
              dead: c.dead,
              rot: c.rot,
              peeker: true,
            });
          }
        }

        // Vordergrund-Büsche & schottisches Heidekraut
        for (const bx of BUSH_X) {
          const sx = bx - st.camX;
          if (sx < -90 || sx > VIEW_W + 90) continue;
          ctx.fillStyle = "#14532d";
          ctx.beginPath();
          ctx.arc(sx - 28, 488, 30, 0, Math.PI * 2);
          ctx.arc(sx + 28, 490, 28, 0, Math.PI * 2);
          ctx.arc(sx, 474, 36, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#16a34a";
          ctx.beginPath();
          ctx.arc(sx - 18, 480, 22, 0, Math.PI * 2);
          ctx.arc(sx + 16, 482, 20, 0, Math.PI * 2);
          ctx.arc(sx, 468, 25, 0, Math.PI * 2);
          ctx.fill();
          // Heidekraut & Wildblumen
          ctx.fillStyle = "#c084fc";
          ctx.beginPath();
          ctx.arc(sx - 22, 476, 4, 0, Math.PI * 2);
          ctx.arc(sx + 18, 472, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fde047";
          ctx.beginPath();
          ctx.arc(sx - 4, 486, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }

        // Nahe Moorhühner (tier 0)
        for (const c of st.chickens) {
          if (c.tier === 0 && !c.peeker) {
            drawMoorhuhn(ctx, c.x - st.camX, c.y, 1.32, c.vx >= 0 ? 1 : -1, c.flap, {
              dead: c.dead,
              rot: c.rot,
              gold: c.gold,
            });
          }
        }

        // Schwebende Federn (organische Feder-Ovale)
        for (const f of st.feathers) {
          ctx.save();
          ctx.globalAlpha = Math.max(0, Math.min(1, f.life / f.maxLife));
          ctx.translate(f.x - st.camX, f.y);
          ctx.rotate(f.rot);
          ctx.fillStyle = f.color;
          ctx.beginPath();
          ctx.ellipse(0, 0, f.size * 1.4, f.size * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Schwebende Punkte-Popups
        for (const p of st.floats) {
          ctx.save();
          ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.4));
          ctx.font = "bold 20px Silkscreen, monospace";
          ctx.textAlign = "center";
          ctx.lineWidth = 4;
          ctx.strokeStyle = "#141020";
          ctx.strokeText(p.text, p.x - st.camX, p.y);
          ctx.fillStyle = p.color;
          ctx.fillText(p.text, p.x - st.camX, p.y);
          ctx.restore();
        }

        // Mündungsblitz
        for (const m of st.flashes) {
          const r = 28 * (m.life / 0.11);
          const fGrad = ctx.createRadialGradient(m.x, m.y, 2, m.x, m.y, r);
          fGrad.addColorStop(0, "rgba(255, 255, 255, 0.95)");
          fGrad.addColorStop(0.45, "rgba(253, 224, 71, 0.8)");
          fGrad.addColorStop(1, "rgba(239, 68, 68, 0)");
          ctx.fillStyle = fGrad;
          ctx.beginPath();
          ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
          ctx.fill();
        }

        // ======================== IN-CANVAS HUD ========================
        // Panorama Mini-Radar (oben Mitte)
        const radW = 210;
        const radX = (VIEW_W - radW) / 2;
        const radY = 14;
        ctx.fillStyle = "rgba(11, 8, 23, 0.72)";
        ctx.beginPath();
        ctx.roundRect(radX, radY, radW, 18, 6);
        ctx.fill();
        ctx.strokeStyle = "rgba(148, 163, 184, 0.6)";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const winX = radX + (st.camX / WORLD_W) * radW;
        const winW = (VIEW_W / WORLD_W) * radW;
        ctx.fillStyle = "rgba(127, 212, 230, 0.25)";
        ctx.fillRect(winX, radY + 2, winW, 14);
        ctx.strokeStyle = "#7fd4e6";
        ctx.strokeRect(winX, radY + 2, winW, 14);

        for (const c of st.chickens) {
          if (c.dead) continue;
          const bx = radX + Math.max(4, Math.min(radW - 6, (c.x / WORLD_W) * radW));
          ctx.fillStyle = c.gold ? "#fde047" : c.peeker ? "#f472b6" : "#fb923c";
          ctx.beginPath();
          ctx.arc(bx, radY + 9, 3, 0, Math.PI * 2);
          ctx.fill();
        }

        // 8-Schuss-Schrotpatronen-Magazin (unten rechts)
        const magW = 256;
        const magX = VIEW_W - magW - 14;
        const magY = VIEW_H - 58;
        ctx.fillStyle = "rgba(11, 8, 23, 0.78)";
        ctx.beginPath();
        ctx.roundRect(magX, magY, magW, 46, 8);
        ctx.fill();
        ctx.strokeStyle = st.ammo === 0 ? "#ef4444" : "rgba(148, 163, 184, 0.5)";
        ctx.lineWidth = 2;
        ctx.stroke();

        for (let i = 0; i < MAX_AMMO; i++) {
          const sx = magX + 12 + i * 30;
          const sy = magY + 6;
          const loaded = i < st.ammo && st.reloadMs <= 0;
          if (loaded) {
            const shGrad = ctx.createLinearGradient(sx, sy, sx + 18, sy);
            shGrad.addColorStop(0, "#b91c1c");
            shGrad.addColorStop(0.4, "#ef4444");
            shGrad.addColorStop(1, "#991b1b");
            ctx.fillStyle = shGrad;
            ctx.beginPath();
            ctx.roundRect(sx, sy, 18, 24, [4, 4, 0, 0]);
            ctx.fill();
            const brGrad = ctx.createLinearGradient(sx, sy, sx + 18, sy);
            brGrad.addColorStop(0, "#b45309");
            brGrad.addColorStop(0.45, "#fde047");
            brGrad.addColorStop(1, "#92400e");
            ctx.fillStyle = brGrad;
            ctx.fillRect(sx, sy + 24, 18, 10);
            ctx.strokeStyle = "#141020";
            ctx.lineWidth = 1.5;
            ctx.strokeRect(sx, sy, 18, 34);
          } else {
            ctx.fillStyle = "rgba(255,255,255,0.1)";
            ctx.beginPath();
            ctx.roundRect(sx, sy, 18, 34, 3);
            ctx.fill();
          }
        }

        // Nachlade-Hinweis
        if (st.reloadMs > 0) {
          ctx.fillStyle = "rgba(11, 8, 23, 0.82)";
          ctx.beginPath();
          ctx.roundRect(VIEW_W / 2 - 120, VIEW_H - 58, 240, 34, 8);
          ctx.fill();
          ctx.font = "bold 15px Silkscreen, monospace";
          ctx.textAlign = "center";
          ctx.fillStyle = "#7fd4e6";
          ctx.fillText("LÄDT NACH...", VIEW_W / 2, VIEW_H - 36);
        } else if (st.ammo === 0 || st.emptyFlash > 0) {
          ctx.fillStyle = "rgba(127, 29, 29, 0.92)";
          ctx.beginPath();
          ctx.roundRect(VIEW_W / 2 - 170, VIEW_H - 58, 340, 34, 8);
          ctx.fill();
          ctx.font = "bold 14px Silkscreen, monospace";
          ctx.textAlign = "center";
          ctx.fillStyle = "#fde047";
          ctx.fillText("NACHLADEN! (RECHTSKLICK / R)", VIEW_W / 2, VIEW_H - 36);
        }

        // Optisches Zielkreuz
        if (st.mouseIn) {
          const cx = st.mouseX;
          const cy = st.mouseY;
          const spread = 10 + st.recoil * 14;
          ctx.strokeStyle = "rgba(20, 16, 32, 0.85)";
          ctx.lineWidth = 4.5;
          ctx.beginPath();
          ctx.arc(cx, cy, spread + 6, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = st.reloadMs > 0 ? "#7fd4e6" : st.ammo === 0 ? "#94a3b8" : "#ef4444";
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(cx, cy, spread + 6, 0, Math.PI * 2);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(cx - spread - 14, cy);
          ctx.lineTo(cx - spread + 2, cy);
          ctx.moveTo(cx + spread - 2, cy);
          ctx.lineTo(cx + spread + 14, cy);
          ctx.moveTo(cx, cy - spread - 14);
          ctx.lineTo(cx, cy - spread + 2);
          ctx.moveTo(cx, cy + spread - 2);
          ctx.lineTo(cx, cy + spread + 14);
          ctx.stroke();

          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
          ctx.fill();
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
          className="moorhuhn-canvas"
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
                stateRef.current.camX = Math.max(0, Math.min(MAX_CAM, dragRef.current.startCam - dx * 2.0));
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

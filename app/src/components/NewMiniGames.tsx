import { useEffect, useMemo, useRef, useState } from "react";
import { PixelIcon, type PixelIconName } from "./PixelIcons";
import { isSfxMuted, sfx, toggleSfxMuted } from "../sfx";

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

export type NewGameProps = {
  seed: string;
  onDone: (score: number) => void;
};

/** Gemeinsame Retro-Arcade-Kopfzeile mit Pixel-HUD und 8-Bit-SFX-Schalter */
export function ArcadeHud({
  title,
  timer,
  score,
  scoreLabel = "PKT",
  extra,
  lives,
  maxLives,
}: {
  title: string;
  timer?: string;
  score: number | string;
  scoreLabel?: string;
  extra?: string;
  lives?: number;
  maxLives?: number;
}) {
  const [muted, setMuted] = useState(isSfxMuted);
  return (
    <div className="arc-hud">
      <div className="arc-hud-left">
        <span className="arc-hud-title">{title}</span>
        {extra && <span className="arc-hud-extra">{extra}</span>}
      </div>
      <div className="arc-hud-right">
        {lives !== undefined && <ArcadeHearts lives={lives} max={maxLives ?? Math.max(3, lives)} />}
        {timer && <span className="arc-hud-pill time">{timer}</span>}
        <span className="arc-hud-pill pts">
          {score}
          {scoreLabel ? ` ${scoreLabel}` : ""}
        </span>
        <button
          type="button"
          className="arc-sfx-btn"
          title={muted ? "8-Bit Sound an" : "8-Bit Sound aus"}
          onClick={() => setMuted(toggleSfxMuted())}
        >
          {muted ? "MUTE" : "SFX"}
        </button>
      </div>
    </div>
  );
}

/** 8-Bit Pixel-Herzen für Lebensanzeigen in Retro-Spielen */
export function ArcadeHearts({ lives, max = 3 }: { lives: number; max?: number }) {
  const safeLives = Math.max(0, lives);
  const count = Math.max(max, safeLives);
  return (
    <span className="arc-hearts" aria-label={`${safeLives} von ${count} Leben`}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={`arc-heart ${i < safeLives ? "on" : "off"}`}>
          <PixelIcon name="heart" size={14} />
        </span>
      ))}
    </span>
  );
}

/** Einheitliches Retro-Steuerkreuz mit Pixel-Pfeilen & sofortigem PointerDown */
export function ArcadeDpad({ onDir }: { onDir: (dir: 0 | 1 | 2 | 3) => void }) {
  return (
    <div className="dpad arc-dpad">
      <span />
      <button
        type="button"
        className="btn secondary arc-ctrl"
        onPointerDown={(e) => {
          e.preventDefault();
          onDir(0);
        }}
        aria-label="Hoch"
      >
        <PixelIcon name="arrowUp" size={20} />
      </button>
      <span />
      <button
        type="button"
        className="btn secondary arc-ctrl"
        onPointerDown={(e) => {
          e.preventDefault();
          onDir(3);
        }}
        aria-label="Links"
      >
        <PixelIcon name="arrowLeft" size={20} />
      </button>
      <button
        type="button"
        className="btn secondary arc-ctrl"
        onPointerDown={(e) => {
          e.preventDefault();
          onDir(2);
        }}
        aria-label="Runter"
      >
        <PixelIcon name="arrowDown" size={20} />
      </button>
      <button
        type="button"
        className="btn secondary arc-ctrl"
        onPointerDown={(e) => {
          e.preventDefault();
          onDir(1);
        }}
        aria-label="Rechts"
      >
        <PixelIcon name="arrowRight" size={20} />
      </button>
    </div>
  );
}

/** Hilfsfunktion: zeichnet einen suessen 16x16 Pixel-Pet-Kopf/Koerper auf ein Canvas */
function drawPixelPet(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale = 1,
  opts?: { body?: string; accent?: string; dir?: -1 | 1; axe?: boolean; glove?: boolean },
) {
  const s = scale;
  const body = opts?.body ?? "#f6c177";
  const dark = "#1a1228";
  const cheek = "#ff7597";
  const dir = opts?.dir ?? 1;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(dir, 1);
  // Ohren
  ctx.fillStyle = dark;
  ctx.fillRect(-10 * s, -16 * s, 6 * s, 6 * s);
  ctx.fillRect(4 * s, -16 * s, 6 * s, 6 * s);
  ctx.fillStyle = body;
  ctx.fillRect(-9 * s, -15 * s, 4 * s, 4 * s);
  ctx.fillRect(5 * s, -15 * s, 4 * s, 4 * s);
  // Kopf/Koerper Outline + Fill
  ctx.fillStyle = dark;
  ctx.fillRect(-12 * s, -11 * s, 24 * s, 22 * s);
  ctx.fillStyle = body;
  ctx.fillRect(-10 * s, -9 * s, 20 * s, 18 * s);
  // Bauch hell
  ctx.fillStyle = "#fff4e0";
  ctx.fillRect(-6 * s, 1 * s, 12 * s, 7 * s);
  // Augen
  ctx.fillStyle = dark;
  ctx.fillRect(-6 * s, -5 * s, 3 * s, 4 * s);
  ctx.fillRect(3 * s, -5 * s, 3 * s, 4 * s);
  ctx.fillStyle = "#fff";
  ctx.fillRect(-6 * s, -5 * s, 1 * s, 1 * s);
  ctx.fillRect(3 * s, -5 * s, 1 * s, 1 * s);
  // Wangen
  ctx.fillStyle = cheek;
  ctx.fillRect(-9 * s, -1 * s, 3 * s, 2 * s);
  ctx.fillRect(6 * s, -1 * s, 3 * s, 2 * s);
  // Optional: Pixel-Axt
  if (opts?.axe) {
    ctx.fillStyle = "#8b5a2b";
    ctx.fillRect(10 * s, -8 * s, 3 * s, 14 * s);
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(12 * s, -10 * s, 7 * s, 6 * s);
    ctx.fillStyle = "#fff";
    ctx.fillRect(16 * s, -10 * s, 3 * s, 6 * s);
  }
  // Optional: Boxhandschuh
  if (opts?.glove) {
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(10 * s, -4 * s, 8 * s, 8 * s);
    ctx.fillStyle = "#fca5a5";
    ctx.fillRect(11 * s, -3 * s, 3 * s, 3 * s);
  }
  ctx.restore();
}

/* ============================================================================
 * 1. TIMBER-PET (+STR) — Vollwertiges Pixel-Canvas Holzhacker-Arcade-Spiel
 * ========================================================================== */
type TimberSeg = { branch: -1 | 0 | 1; kind: "normal" | "gold" | "ice" };
type ChipPart = { x: number; y: number; vx: number; vy: number; color: string; life: number };
type FloatTxt = { x: number; y: number; text: string; color: string; life: number };

export function TimberGame({ seed, onDone }: NewGameProps) {
  const segs = useMemo<TimberSeg[]>(() => {
    const r = seededRng(`${seed}:timber`);
    const out: TimberSeg[] = [
      { branch: 0, kind: "normal" },
      { branch: 0, kind: "normal" },
    ];
    for (let i = 2; i < 240; i++) {
      const prev = out[i - 1].branch;
      let branch: -1 | 0 | 1 = 0;
      if (prev === 0) {
        const x = r();
        branch = x < 0.38 ? -1 : x < 0.76 ? 1 : 0;
      } else {
        branch = r() < 0.42 ? prev : 0;
      }
      const k = r();
      const kind: TimberSeg["kind"] = k < 0.13 ? "gold" : k < 0.2 ? "ice" : "normal";
      out.push({ branch, kind });
    }
    return out;
  }, [seed]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({
    idx: 0,
    side: -1 as -1 | 1,
    score: 0,
    combo: 0,
    leftMs: 25000,
    swing: 0,
    dropY: 0,
    shake: 0,
    chips: [] as ChipPart[],
    floats: [] as FloatTxt[],
  });
  const [hud, setHud] = useState({ left: "25.0s", score: 0, combo: 0 });
  const doneRef = useRef(false);

  function finish(finalScore: number) {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone(finalScore);
  }

  function chop(dir: -1 | 1) {
    if (doneRef.current) return;
    const st = stateRef.current;
    st.side = dir;
    st.swing = 7;
    const cur = segs[st.idx];
    const next = segs[st.idx + 1];
    if (cur.branch === dir || next.branch === dir) {
      sfx.miss();
      finish(st.score);
      return;
    }
    st.combo++;
    const fever = st.combo >= 10 ? 2 : 1;
    const pts = (cur.kind === "gold" ? 3 : 1) * fever;
    st.score += pts;
    st.idx++;
    st.dropY = 38;
    st.shake = 5;

    const chipCol = cur.kind === "gold" ? "#fbbf24" : cur.kind === "ice" ? "#7dd3fc" : "#b45309";
    for (let i = 0; i < 7; i++) {
      st.chips.push({
        x: 160,
        y: 266,
        vx: -dir * (2 + Math.random() * 4.5),
        vy: -2.5 - Math.random() * 3.5,
        color: i % 2 ? chipCol : "#fde68a",
        life: 24,
      });
    }

    if (cur.kind === "gold") {
      sfx.coin();
      st.floats.push({ x: 160, y: 235, text: `GOLD +${pts}!`, color: "#fbbf24", life: 32 });
    } else if (cur.kind === "ice") {
      sfx.coin();
      st.leftMs = Math.min(30000, st.leftMs + 2000);
      st.floats.push({ x: 160, y: 235, text: "+2.0s EIS!", color: "#7dd3fc", life: 34 });
    } else {
      sfx.chop();
      if (st.combo === 10) {
        sfx.win();
        st.floats.push({ x: 160, y: 220, text: "FIEBER 2x!", color: "#ff7597", life: 42 });
      }
    }
  }

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastHudKey = "";
    const W = 320;
    const H = 310;

    const loop = (now: number) => {
      if (doneRef.current) return;
      const dt = Math.min(50, now - last);
      const step = Math.min(2.2, dt / 16.667);
      last = now;
      const st = stateRef.current;
      st.leftMs = Math.max(0, st.leftMs - dt);
      if (st.swing > 0) st.swing = Math.max(0, st.swing - step);
      if (st.dropY > 0.2) st.dropY *= Math.pow(0.68, step);
      else st.dropY = 0;
      if (st.shake > 0) st.shake = Math.max(0, st.shake - step);
      if (st.leftMs <= 0) {
        sfx.win();
        finish(st.score);
        return;
      }

      for (const c of st.chips) {
        c.x += c.vx * step;
        c.y += c.vy * step;
        c.vy += 0.28 * step;
        c.life -= step;
      }
      st.chips = st.chips.filter((c) => c.life > 0);
      for (const f of st.floats) {
        f.y -= 1.1 * step;
        f.life -= step;
      }
      st.floats = st.floats.filter((f) => f.life > 0);

      const leftStr = `${(st.leftMs / 1000).toFixed(1)}s`;
      const hk = `${leftStr}|${st.score}|${st.combo}`;
      if (hk !== lastHudKey) {
        lastHudKey = hk;
        setHud({ left: leftStr, score: st.score, combo: st.combo });
      }

      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) {
        ctx.save();
        if (st.shake > 0) {
          const mag = st.shake * 0.7;
          ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag);
        }
        // Pixel-Abendhimmel
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, st.combo >= 10 ? "#2e1065" : "#0f172a");
        sky.addColorStop(0.75, st.combo >= 10 ? "#4c1d95" : "#1e293b");
        sky.addColorStop(1, "#14532d");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);

        // Sterne & Pixel-Mond
        ctx.fillStyle = "rgba(255,255,255,0.45)";
        for (let i = 0; i < 16; i++) ctx.fillRect((i * 47 + 12) % W, (i * 29 + 10) % 150, 2, 2);
        ctx.fillStyle = "#fde68a";
        ctx.fillRect(262, 22, 20, 20);
        ctx.fillStyle = st.combo >= 10 ? "#2e1065" : "#0f172a";
        ctx.fillRect(270, 24, 14, 14);

        // Hintergrund-Tannen (Pixel-Silhouetten)
        ctx.fillStyle = "#0f2e22";
        for (let x = -10; x < W + 20; x += 48) {
          ctx.fillRect(x + 14, 220, 12, 55);
          ctx.fillRect(x + 6, 232, 28, 30);
          ctx.fillRect(x, 248, 40, 28);
        }

        // Wiese & Gras-Kante
        ctx.fillStyle = "#166534";
        ctx.fillRect(0, 274, W, 36);
        ctx.fillStyle = "#22c55e";
        ctx.fillRect(0, 274, W, 6);

        // Baumstamm (6 sichtbare Segmente von unten nach oben)
        const segH = 42;
        const trunkW = 58;
        const tx = (W - trunkW) / 2;
        for (let k = 0; k < 7; k++) {
          const s = segs[st.idx + k];
          const sy = 274 - (k + 1) * segH - st.dropY;
          // Stamm-Farbe & Maserung
          ctx.fillStyle = s.kind === "gold" ? "#f59e0b" : s.kind === "ice" ? "#38bdf8" : "#78350f";
          ctx.fillRect(tx, sy, trunkW, segH);
          ctx.fillStyle = s.kind === "gold" ? "#fde047" : s.kind === "ice" ? "#bae6fd" : "#92400e";
          ctx.fillRect(tx + 8, sy, trunkW - 18, segH);
          ctx.fillStyle = s.kind === "gold" ? "#b45309" : s.kind === "ice" ? "#0284c7" : "#451a03";
          ctx.fillRect(tx, sy, 6, segH);
          ctx.fillRect(tx + trunkW - 6, sy, 6, segH);
          ctx.fillRect(tx + 16, sy + 10, 4, 14);
          ctx.fillRect(tx + 34, sy + 20, 4, 12);

          // Pixel-Aeste mit Blaettern
          if (s.branch !== 0) {
            const bx = s.branch === -1 ? tx - 76 : tx + trunkW;
            ctx.fillStyle = "#5c3a1a";
            ctx.fillRect(bx, sy + 14, 76, 12);
            ctx.fillStyle = "#15803d";
            ctx.fillRect(s.branch === -1 ? bx - 8 : bx + 20, sy + 4, 64, 18);
            ctx.fillStyle = "#4ade80";
            ctx.fillRect(s.branch === -1 ? bx - 2 : bx + 26, sy + 6, 46, 8);
          }
        }

        // Lumberjack-Pet mit Pixel-Axt
        const petX = st.side === -1 ? tx - 34 + (st.swing > 3 ? 10 : 0) : tx + trunkW + 34 - (st.swing > 3 ? 10 : 0);
        drawPixelPet(ctx, petX, 258, 1.15, { dir: st.side === -1 ? 1 : -1, axe: true });

        // Holzspaene-Partikel
        for (const c of st.chips) {
          ctx.fillStyle = c.color;
          ctx.fillRect(c.x, c.y, 6, 6);
        }

        // Schwebende Texte
        ctx.font = "bold 12px monospace";
        ctx.textAlign = "center";
        for (const f of st.floats) {
          ctx.fillStyle = "#090714";
          ctx.fillText(f.text, f.x + 1, f.y + 1);
          ctx.fillStyle = f.color;
          ctx.fillText(f.text, f.x, f.y);
        }
        ctx.restore();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
        e.preventDefault();
        chop(-1);
      } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
        e.preventDefault();
        chop(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
    };
  }, [segs]);

  return (
    <div className="arc-cabinet">
      <ArcadeHud
        title="TIMBER-PET"
        timer={hud.left}
        score={hud.score}
        extra={hud.combo >= 10 ? `FIEBER ${hud.combo}x!` : `SERIE ${hud.combo}`}
      />
      <canvas
        ref={canvasRef}
        width={320}
        height={310}
        className="mg-canvas arc-screen"
        onPointerDown={(e) => {
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          chop(e.clientX - rect.left < rect.width / 2 ? -1 : 1);
        }}
      />
      <div className="mg-btn-row">
        <button
          type="button"
          className="btn secondary mg-big-btn arc-ctrl"
          onPointerDown={(e) => {
            e.preventDefault();
            chop(-1);
          }}
        >
          ← LINKS HACKEN
        </button>
        <button
          type="button"
          className="btn secondary mg-big-btn arc-ctrl"
          onPointerDown={(e) => {
            e.preventDefault();
            chop(1);
          }}
        >
          RECHTS HACKEN →
        </button>
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. SANDSACK-KOMBO (+STR) — Pixel-Boxring mit schwingendem Sandsack & Funken
 * ========================================================================== */
type PunchMove = 0 | 1 | 2 | 3 | 4;
const PUNCH_LABELS: { id: PunchMove; short: string; danger?: boolean }[] = [
  { id: 0, short: "←" },
  { id: 1, short: "↑" },
  { id: 2, short: "→" },
  { id: 3, short: "⚡" },
  { id: 4, short: "DUCK!", danger: true },
];

export function PunchGame({ seed, onDone }: NewGameProps) {
  const combos = useMemo<PunchMove[][]>(() => {
    const r = seededRng(`${seed}:punch`);
    const list: PunchMove[][] = [];
    for (let c = 0; c < 40; c++) {
      const len = Math.min(6, 3 + Math.floor(c / 4));
      const seq: PunchMove[] = [];
      for (let i = 0; i < len; i++) {
        seq.push(r() < 0.16 && c >= 1 ? 4 : (Math.floor(r() * 4) as PunchMove));
      }
      list.push(seq);
    }
    return list;
  }, [seed]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animRef = useRef({
    bagAngle: 0,
    bagVel: 0,
    petAnim: 0,
    duckAnim: 0,
    hitFlash: 0,
    missFlash: 0,
    sparks: [] as ChipPart[],
    floats: [] as FloatTxt[],
    dangerActive: false,
  });

  const [cIdx, setCIdx] = useState(0);
  const [step, setStep] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [left, setLeft] = useState(25);
  const doneRef = useRef(false);
  const scoreRef = useRef(0);
  scoreRef.current = score;

  const curCombo = combos[cIdx % combos.length];
  const expected = curCombo[step];
  animRef.current.dangerActive = expected === 4;

  useEffect(() => {
    const t = setInterval(() => setLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (left > 0 || doneRef.current) return;
    doneRef.current = true;
    sfx.win();
    onDone(scoreRef.current);
  }, [left, onDone]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const W = 320;
    const H = 176;
    const loop = (now: number) => {
      if (doneRef.current) return;
      const step = Math.min(2.2, Math.min(50, now - last) / 16.667);
      last = now;
      const a = animRef.current;
      a.bagVel += -a.bagAngle * 0.14 * step;
      a.bagVel *= Math.pow(0.84, step);
      a.bagAngle += a.bagVel * step;
      if (a.petAnim > 0) a.petAnim = Math.max(0, a.petAnim - step);
      if (a.duckAnim > 0) a.duckAnim = Math.max(0, a.duckAnim - step);
      if (a.hitFlash > 0) a.hitFlash = Math.max(0, a.hitFlash - step);
      if (a.missFlash > 0) a.missFlash = Math.max(0, a.missFlash - step);
      for (const s of a.sparks) {
        s.x += s.vx * step;
        s.y += s.vy * step;
        s.vy += 0.2 * step;
        s.life -= step;
      }
      a.sparks = a.sparks.filter((s) => s.life > 0);
      for (const f of a.floats) {
        f.y -= 1 * step;
        f.life -= step;
      }
      a.floats = a.floats.filter((f) => f.life > 0);

      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) {
        ctx.fillStyle = a.missFlash > 0 ? "#450a0a" : "#171129";
        ctx.fillRect(0, 0, W, H);
        // Boxring-Seile & Boden
        ctx.fillStyle = "#2b2149";
        ctx.fillRect(0, 134, W, 42);
        ctx.fillStyle = "#4c3b7a";
        ctx.fillRect(0, 134, W, 4);
        for (const ry of [46, 78, 110]) {
          ctx.fillStyle = "#3b2c63";
          ctx.fillRect(0, ry, W, 3);
        }

        // Sandsack an Kette (schwingt physikalisch!)
        ctx.save();
        ctx.translate(198, 0);
        ctx.rotate(a.bagAngle);
        ctx.fillStyle = "#94a3b8";
        ctx.fillRect(-2, 0, 4, 34);
        ctx.fillStyle = "#7f1d1d";
        ctx.fillRect(-22, 34, 44, 78);
        ctx.fillStyle = a.hitFlash > 0 ? "#fbbf24" : "#dc2626";
        ctx.fillRect(-18, 38, 36, 70);
        ctx.fillStyle = "#fca5a5";
        ctx.fillRect(-14, 44, 6, 56);
        ctx.fillStyle = "#1a1228";
        ctx.fillRect(-22, 54, 44, 6);
        ctx.fillRect(-22, 92, 44, 6);
        ctx.restore();

        // Roter Konter-Blitz bei DUCK-Signal
        if (a.dangerActive) {
          ctx.fillStyle = "rgba(239,68,68,0.35)";
          ctx.fillRect(0, 52, W, 34);
          ctx.fillStyle = "#ef4444";
          ctx.fillRect(0, 52, W, 4);
          ctx.fillRect(0, 82, W, 4);
        }

        // Boxer-Pet
        const px = 112 + (a.petAnim > 0 ? 18 : 0);
        const py = a.duckAnim > 0 ? 132 : 112;
        drawPixelPet(ctx, px, py, 1.35, { dir: 1, glove: true });

        // Treffer-Funken
        for (const s of a.sparks) {
          ctx.fillStyle = s.color;
          ctx.fillRect(s.x, s.y, 5, 5);
        }
        ctx.font = "bold 13px monospace";
        ctx.textAlign = "center";
        for (const f of a.floats) {
          ctx.fillStyle = f.color;
          ctx.fillText(f.text, f.x, f.y);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  function press(m: PunchMove) {
    if (left <= 0 || doneRef.current) return;
    const a = animRef.current;
    if (m === expected) {
      if (m === 4) {
        sfx.duck();
        a.duckAnim = 12;
        a.floats.push({ x: 112, y: 82, text: "AUSGEWICHEN!", color: "#78e08f", life: 28 });
      } else {
        sfx.punch();
        a.petAnim = 8;
        a.hitFlash = 6;
        a.bagVel = m === 3 ? -0.26 : -0.15;
        for (let i = 0; i < 8; i++) {
          a.sparks.push({
            x: 178,
            y: 78,
            vx: -3 + Math.random() * 6,
            vy: -3 + Math.random() * 4,
            color: i % 2 ? "#fbbf24" : "#fff",
            life: 18,
          });
        }
      }
      const ns = streak + 1;
      setStreak(ns);
      if (step + 1 >= curCombo.length) {
        const bonus = curCombo.length + (ns >= 8 ? 3 : 1);
        sfx.coin();
        a.floats.push({ x: 198, y: 55, text: `KOMBO +${bonus}!`, color: "#fbbf24", life: 32 });
        setScore((s) => s + bonus);
        setCIdx((i) => i + 1);
        setStep(0);
      } else {
        setScore((s) => s + 1);
        setStep((s) => s + 1);
      }
    } else {
      sfx.miss();
      a.missFlash = 10;
      setStreak(0);
      setScore((s) => Math.max(0, s - 2));
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "a") press(0);
      else if (e.key === "ArrowUp" || e.key === "w") press(1);
      else if (e.key === "ArrowRight" || e.key === "d") press(2);
      else if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        press(3);
      } else if (e.key === "ArrowDown" || e.key === "s") press(4);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="arc-cabinet">
      <ArcadeHud title="SANDSACK-KOMBO" timer={`${left}s`} score={score} extra={`KOMBO ${streak}x`} />
      <canvas ref={canvasRef} width={320} height={176} className="mg-canvas arc-screen" />

      <div className="punch-seq">
        {curCombo.map((mv, i) => {
          const meta = PUNCH_LABELS[mv];
          const active = i === step;
          const done = i < step;
          return (
            <div
              key={i}
              className={`punch-pip ${active ? "active" : ""} ${done ? "done" : ""} ${meta.danger ? "danger" : ""}`}
            >
              {mv === 3 ? <PixelIcon name="bolt" size={18} /> : meta.short}
            </div>
          );
        })}
      </div>

      <div className="punch-pad">
        <button type="button" className="btn secondary mg-big-btn arc-ctrl" onPointerDown={(e) => { e.preventDefault(); press(0); }}>← LINKS</button>
        <button type="button" className="btn secondary mg-big-btn arc-ctrl" onPointerDown={(e) => { e.preventDefault(); press(1); }}>↑ HAKEN</button>
        <button type="button" className="btn secondary mg-big-btn arc-ctrl" onPointerDown={(e) => { e.preventDefault(); press(2); }}>→ RECHTS</button>
        <button type="button" className="btn primary mg-big-btn arc-ctrl" onPointerDown={(e) => { e.preventDefault(); press(3); }}>
          <PixelIcon name="bolt" size={16} /> POWER
        </button>
        <button type="button" className="btn danger mg-big-btn punch-duck-btn arc-ctrl" onPointerDown={(e) => { e.preventDefault(); press(4); }}>
          ↓ DUCKEN (BEI ROT!)
        </button>
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. SNACK-KOCH (+VIT) — Retro Pixel-Diner mit Markise, Tablett & VIP-Menüs
 * ========================================================================== */
const INGREDIENTS: { id: number; name: string; icon: PixelIconName; color: string }[] = [
  { id: 0, name: "Apfel", icon: "apple", color: "#ff7597" },
  { id: 1, name: "Stern", icon: "star", color: "#fbbf24" },
  { id: 2, name: "Herz", icon: "heart", color: "#f43f5e" },
  { id: 3, name: "Trank", icon: "fuel", color: "#38bdf8" },
  { id: 4, name: "Keks", icon: "coin", color: "#f6c177" },
  { id: 5, name: "Ei-Snack", icon: "egg", color: "#c084fc" },
];

type Order = { items: number[]; vip: boolean };

export function CookGame({ seed, onDone }: NewGameProps) {
  const orders = useMemo<Order[]>(() => {
    const r = seededRng(`${seed}:cook`);
    const list: Order[] = [];
    for (let o = 0; o < 45; o++) {
      const vip = o > 0 && (o % 4 === 0 || r() < 0.2);
      const len = vip ? Math.min(6, 4 + Math.floor(o / 8)) : Math.min(5, 3 + Math.floor(o / 6));
      const items = Array.from({ length: len }, () => Math.floor(r() * INGREDIENTS.length));
      list.push({ items, vip });
    }
    return list;
  }, [seed]);

  const [oIdx, setOIdx] = useState(0);
  const [tray, setTray] = useState<number[]>([]);
  const [serving, setServing] = useState(false);
  const [score, setScore] = useState(0);
  const [served, setServed] = useState(0);
  const [left, setLeft] = useState(32);
  const [pop, setPop] = useState<{ text: string; ok: boolean } | null>(null);
  const doneRef = useRef(false);
  const scoreRef = useRef(0);
  scoreRef.current = score;

  useEffect(() => {
    const t = setInterval(() => setLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (left > 0 || doneRef.current) return;
    doneRef.current = true;
    sfx.win();
    onDone(scoreRef.current);
  }, [left, onDone]);

  const order = orders[oIdx % orders.length];

  function pick(ingId: number) {
    if (left <= 0 || doneRef.current || serving) return;
    const expected = order.items[tray.length];
    if (ingId !== expected) {
      sfx.miss();
      setTray([]);
      setScore((s) => Math.max(0, s - 1));
      setPop({ text: "FALSCHE ZUTAT – TABLETT GELEERT! (-1)", ok: false });
      return;
    }
    const next = [...tray, ingId];
    setTray(next);
    if (next.length >= order.items.length) {
      setServing(true);
      const pts = order.vip ? order.items.length * 2 : order.items.length;
      setScore((s) => s + pts);
      setServed((n) => n + 1);
      if (order.vip) {
        sfx.catch();
        setLeft((t) => Math.min(40, t + 3));
        setPop({ text: `VIP-MENÜ SERVIERT! +${pts} PKT & +3s`, ok: true });
      } else {
        sfx.coin();
        setPop({ text: `MENÜ SERVIERT! +${pts} PKT`, ok: true });
      }
      setTimeout(() => {
        setOIdx((i) => i + 1);
        setTray([]);
        setServing(false);
      }, 280);
    } else {
      sfx.hop();
      setPop(null);
    }
  }

  const goalPct = Math.min(100, Math.round((score / 28) * 100));

  return (
    <div className="arc-cabinet">
      <ArcadeHud
        title="PET-DINER"
        timer={`${left}s`}
        score={score}
        extra={`${served} ${served === 1 ? "MENÜ" : "MENÜS"}`}
      />

      <div className="diner-awning" aria-hidden="true" />

      {/* Ziel-Fortschritt fuer volle 40 XP */}
      <div className="diner-goal-row">
        <span className="xs muted">Ziel: 28 Pkt (= 40 XP) · Reihenfolge 1 → {order.items.length} nachbauen</span>
        <div className="diner-goal-bar">
          <div className="diner-goal-fill" style={{ width: `${goalPct}%` }} />
        </div>
      </div>

      {/* Kunden-Bestellung */}
      <div className={`cook-order ${order.vip ? "vip" : ""}`}>
        <div className="row between">
          <strong className="pixel-font xs" style={{ color: order.vip ? "#fbbf24" : "var(--accent2)" }}>
            {order.vip ? "★ VIP-BESTELLUNG (2× PKT + 3s)" : `BESTELLUNG #${oIdx + 1}`}
          </strong>
          <span className="pixel-font xs muted">
            {tray.length}/{order.items.length}
          </span>
        </div>
        <div className="cook-seq">
          {order.items.map((id, i) => {
            const ing = INGREDIENTS[id];
            const done = i < tray.length;
            const current = i === tray.length && !serving;
            return (
              <div key={i} className={`cook-slot ${done ? "done" : ""} ${current ? "current" : ""}`}>
                <span className="cook-step-num">{done ? "✓" : i + 1}</span>
                <PixelIcon name={ing.icon} size={24} />
                <span className="xs">{ing.name}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sichtbares Serviertablett mit den bisher ausgewaehlten Zutaten */}
      <div className={`diner-tray ${serving ? "served" : ""}`}>
        <div className="row between">
          <span className="pixel-font xs" style={{ color: serving ? "var(--ok)" : "#f6c177" }}>
            {serving ? "✓ SERVIERT!" : "DEIN TABLETT"}
          </span>
          {pop && (
            <span className="pixel-font xs" style={{ color: pop.ok ? "var(--ok)" : "var(--danger)" }}>
              {pop.text}
            </span>
          )}
        </div>
        <div className="diner-tray-slots">
          {order.items.map((_, i) => {
            const pickedId = tray[i];
            const ing = pickedId !== undefined ? INGREDIENTS[pickedId] : null;
            return (
              <div key={i} className={`diner-plate-slot ${ing ? "filled" : ""}`}>
                {ing ? (
                  <>
                    <PixelIcon name={ing.icon} size={26} />
                    <span className="xs">{ing.name}</span>
                  </>
                ) : (
                  <span className="xs muted">#{i + 1}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="cook-pad">
        {INGREDIENTS.map((ing) => (
          <button
            key={ing.id}
            type="button"
            className="cook-ing-btn"
            style={{ "--ing-col": ing.color } as React.CSSProperties}
            onPointerDown={(e) => {
              e.preventDefault();
              pick(ing.id);
            }}
          >
            <PixelIcon name={ing.icon} size={30} />
            <span>{ing.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. PET-ANGELN (+VIT) — Stardew-Valley Pixel-See Canvas mit 5 Pixel-Fischen!
 * ========================================================================== */
const FISH_TYPES = [
  { name: "Karpfen", pts: 5, speed: 0.45, dart: 0.02, color: "#78e08f", fin: "#15803d" },
  { name: "Forelle", pts: 8, speed: 0.75, dart: 0.04, color: "#38bdf8", fin: "#0369a1" },
  { name: "Zitteraal", pts: 11, speed: 1.05, dart: 0.07, color: "#c084fc", fin: "#7e22ce" },
  { name: "Gold-Koi", pts: 14, speed: 1.25, dart: 0.06, color: "#fbbf24", fin: "#d97706" },
  { name: "Schatz-Krabbe", pts: 18, speed: 1.45, dart: 0.09, color: "#ff7597", fin: "#be123c" },
] as const;

export function FishGame({ seed, onDone }: NewGameProps) {
  const fishQueue = useMemo(() => {
    const r = seededRng(`${seed}:fish`);
    return Array.from({ length: 20 }, (_, i) => {
      const maxIdx = Math.min(FISH_TYPES.length - 1, 1 + Math.floor(i / 2));
      return Math.floor(r() * (maxIdx + 1));
    });
  }, [seed]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hud, setHud] = useState({ left: 32, score: 0, caught: 0, fIdx: 0 });
  const holdingRef = useRef(false);
  const doneRef = useRef(false);

  const stRef = useRef({
    barY: 55,
    barV: 0,
    fishY: 50,
    fishTarget: 35,
    prog: 28,
    fIdx: 0,
    score: 0,
    caught: 0,
    leftMs: 32000,
    t: 0,
    floats: [] as FloatTxt[],
    rng: seededRng(`${seed}:fish-ai`),
  });

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastHudKey = "";
    const W = 320;
    const H = 240;
    const BAR_H = 26;

    const loop = (now: number) => {
      if (doneRef.current) return;
      const dt = Math.min(50, now - last);
      const step = Math.min(2.2, dt / 16.667);
      last = now;
      const st = stRef.current;
      st.t += dt * 0.005;
      st.leftMs = Math.max(0, st.leftMs - dt);
      if (st.leftMs <= 0) {
        doneRef.current = true;
        sfx.win();
        onDone(st.score);
        return;
      }

      const fish = FISH_TYPES[fishQueue[st.fIdx % fishQueue.length]];
      st.barV += (holdingRef.current ? -0.4 : 0.34) * step;
      st.barV *= Math.pow(0.9, step);
      st.barY += st.barV * step;
      if (st.barY < 0) {
        st.barY = 0;
        st.barV = 0;
      } else if (st.barY > 100 - BAR_H) {
        st.barY = 100 - BAR_H;
        st.barV = -st.barV * 0.25;
      }

      if (Math.abs(st.fishY - st.fishTarget) < 3 || st.rng() < fish.dart * step) {
        st.fishTarget = 10 + st.rng() * 80;
      }
      const diff = st.fishTarget - st.fishY;
      st.fishY += Math.sign(diff) * Math.min(Math.abs(diff), fish.speed * step);

      const onFish = st.fishY >= st.barY - 3 && st.fishY <= st.barY + BAR_H + 3;
      st.prog = Math.max(0, Math.min(100, st.prog + (onFish ? 0.98 : -0.4) * step));

      if (st.prog >= 100) {
        sfx.catch();
        st.score += fish.pts;
        st.caught++;
        st.floats.push({ x: 160, y: 90, text: `${fish.name.toUpperCase()} +${fish.pts}!`, color: fish.color, life: 40 });
        st.fIdx++;
        st.prog = 28;
        st.fishY = 50;
      }

      for (const f of st.floats) {
        f.y -= 0.9 * step;
        f.life -= step;
      }
      st.floats = st.floats.filter((f) => f.life > 0);
      const secLeft = Math.ceil(st.leftMs / 1000);
      const hk = `${secLeft}|${st.score}|${st.caught}|${st.fIdx}`;
      if (hk !== lastHudKey) {
        lastHudKey = hk;
        setHud({ left: secLeft, score: st.score, caught: st.caught, fIdx: st.fIdx });
      }

      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) {
        // See-Szene links + Angel-Minigame-Saeule rechts (Stardew-Stil)
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, "#1e1b4b");
        sky.addColorStop(0.35, "#312e81");
        sky.addColorStop(0.36, "#0ea5e9");
        sky.addColorStop(1, "#0f172a");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);

        // Holzsteg & Pet mit Angel links
        ctx.fillStyle = "#78350f";
        ctx.fillRect(0, 86, 94, 14);
        ctx.fillStyle = "#92400e";
        ctx.fillRect(0, 86, 94, 4);
        ctx.fillStyle = "#451a03";
        ctx.fillRect(14, 100, 8, 40);
        ctx.fillRect(72, 100, 8, 40);
        drawPixelPet(ctx, 56, 72, 1.0, { dir: 1 });
        // Angelrute + Schnur
        ctx.strokeStyle = "#d97706";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(68, 72);
        ctx.lineTo(126, 42);
        ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255,0.65)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(126, 42);
        ctx.lineTo(126, 118 + Math.sin(st.t * 2) * 4);
        ctx.stroke();
        // Schwimmer
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(122, 114 + Math.sin(st.t * 2) * 4, 8, 6);
        ctx.fillStyle = "#fff";
        ctx.fillRect(122, 120 + Math.sin(st.t * 2) * 4, 8, 4);

        // Wasserwellen
        ctx.fillStyle = "rgba(186,230,253,0.22)";
        for (let wy = 0; wy < 5; wy++) {
          const wx = ((wy * 43 + st.t * 14) % 140) + 10;
          ctx.fillRect(wx, 115 + wy * 24, 24, 3);
        }

        // Angel-Saeule (rechts)
        const colX = 186;
        const colY = 16;
        const colW = 64;
        const colH = H - 32;
        ctx.fillStyle = "#082f49";
        ctx.fillRect(colX - 4, colY - 4, colW + 8, colH + 8);
        ctx.fillStyle = "#0369a1";
        ctx.fillRect(colX, colY, colW, colH);
        // Gruener Fang-Balken
        const by = colY + (st.barY / 100) * colH;
        const bh = (BAR_H / 100) * colH;
        ctx.fillStyle = onFish ? "rgba(120,224,143,0.78)" : "rgba(120,224,143,0.35)";
        ctx.fillRect(colX + 4, by, colW - 8, bh);
        ctx.strokeStyle = "#78e08f";
        ctx.lineWidth = 2;
        ctx.strokeRect(colX + 4, by, colW - 8, bh);

        // Pixel-Fisch Sprite!
        const fy = colY + (st.fishY / 100) * colH;
        const fx = colX + colW / 2;
        ctx.fillStyle = "#131026";
        ctx.fillRect(fx - 14, fy - 8, 24, 16);
        ctx.fillStyle = fish.color;
        ctx.fillRect(fx - 12, fy - 6, 20, 12);
        ctx.fillStyle = fish.fin;
        ctx.fillRect(fx + 8, fy - 8, 6, 16); // Schwanzflosse
        ctx.fillRect(fx - 4, fy - 10, 8, 4); // Rueckenflosse
        ctx.fillStyle = "#131026";
        ctx.fillRect(fx - 8, fy - 2, 3, 3); // Auge
        ctx.fillStyle = "#fff";
        ctx.fillRect(fx - 8, fy - 2, 1, 1);

        // Vertikale Fang-Leiste daneben
        const px = 266;
        ctx.fillStyle = "#131026";
        ctx.fillRect(px - 2, colY - 2, 24, colH + 4);
        const fh = (st.prog / 100) * colH;
        ctx.fillStyle = st.prog > 70 ? "#78e08f" : st.prog > 35 ? "#fbbf24" : "#ff7597";
        ctx.fillRect(px, colY + colH - fh, 20, fh);

        ctx.font = "bold 12px monospace";
        ctx.textAlign = "center";
        for (const f of st.floats) {
          ctx.fillStyle = "#090714";
          ctx.fillText(f.text, f.x + 1, f.y + 1);
          ctx.fillStyle = f.color;
          ctx.fillText(f.text, f.x, f.y);
        }
        ctx.restore();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const down = (e: KeyboardEvent) => {
      if (e.key === " " || e.key === "ArrowUp") {
        e.preventDefault();
        holdingRef.current = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === " " || e.key === "ArrowUp") holdingRef.current = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [fishQueue, onDone]);

  const curFish = FISH_TYPES[fishQueue[hud.fIdx % fishQueue.length]];

  return (
    <div className="arc-cabinet">
      <ArcadeHud title="PET-ANGELN" timer={`${hud.left}s`} score={hud.score} extra={`${hud.caught} FISCHE`} />
      <div className="row between xs" style={{ padding: "0 4px" }}>
        <span style={{ color: curFish.color }}>
          Am Haken: <strong>{curFish.name}</strong> (+{curFish.pts})
        </span>
        <span className="muted">Halten = Hoch · Loslassen = Sinken</span>
      </div>
      <canvas
        ref={canvasRef}
        width={320}
        height={240}
        className="mg-canvas arc-screen"
        onPointerDown={(e) => {
          e.preventDefault();
          holdingRef.current = true;
        }}
        onPointerUp={() => (holdingRef.current = false)}
        onPointerLeave={() => (holdingRef.current = false)}
      />
      <button
        type="button"
        className="btn primary mg-big-btn full arc-ctrl"
        onPointerDown={(e) => {
          e.preventDefault();
          holdingRef.current = true;
        }}
        onPointerUp={() => (holdingRef.current = false)}
        onPointerLeave={() => (holdingRef.current = false)}
        onPointerCancel={() => (holdingRef.current = false)}
      >
        ANGEL ZIEHEN (GEDRÜCKT HALTEN)
      </button>
    </div>
  );
}

/* ============================================================================
 * 5. WOLKEN-HÜPFER (+AGI) — Endlos-Doodle-Jump: Wolken werden laufend nachgeneriert und mit der Hoehe schwieriger
 * ========================================================================== */
type CloudPlat = {
  x: number;
  y: number;
  w: number;
  kind: "normal" | "move" | "break" | "spring";
  vx: number;
  broken?: boolean;
  star?: boolean;
};

export function JumpGame({ seed, onDone }: NewGameProps) {
  // Ref statt Dep: neue onDone-Identitaet (z.B. Duell-Re-Render) darf die Runde nicht neu starten
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dirRef = useRef<-1 | 0 | 1>(0);
  const dragXRef = useRef<number | null>(null);
  const doneRef = useRef(false);
  const [hud, setHud] = useState({ score: 0, level: 1, idle: 0 });

  useEffect(() => {
    const W = 320;
    const H = 360;
    const IDLE_LIMIT = 12; // s ohne neue Hoehe -> Runde vorbei (kein endloses Auf-der-Stelle-Huepfen)
    const r = seededRng(`${seed}:jump`);
    const plats: CloudPlat[] = [{ x: W / 2 - 38, y: H - 24, w: 76, kind: "normal", vx: 0 }];
    let count = 1;
    let topY = H - 24;

    /** 0 am Boden -> 1 ab ~6000 px Hoehe */
    const difficulty = (y: number) => Math.min(1, Math.max(0, (H - 24 - y) / 6000));

    // Naechste Wolke ueber der hoechsten erzeugen; Abstand bleibt unter der Sprunghoehe einer Broesel-Wolke (~100 px)
    const spawnPlat = () => {
      const d = difficulty(topY);
      const y = topY - (44 + d * 32 + r() * 8 * d);
      const k = r();
      const pSpring = 0.16 - d * 0.08;
      const pMove = pSpring + 0.2 + d * 0.16;
      const pBreak = pMove + 0.16 + d * 0.12;
      const kind: CloudPlat["kind"] =
        count > 3 && k < pSpring ? "spring" : count > 5 && k < pMove ? "move" : count > 8 && k < pBreak ? "break" : "normal";
      const w = Math.round((kind === "break" ? 58 : 68) - d * 18);
      const speed = 1.4 + d * 1.4;
      plats.push({
        x: 10 + r() * (W - w - 20),
        y,
        w,
        kind,
        vx: kind === "move" ? (r() < 0.5 ? -speed : speed) : 0,
        star: r() < 0.24,
      });
      topY = y;
      count++;
    };

    let px = W / 2;
    let vx = 0;
    let py = H - 48;
    let vy = -8.6;
    let facing: -1 | 1 = 1;
    let camY = 0;
    let maxHeight = 0;
    let bonus = 0;
    const puffs: ChipPart[] = [];
    let lastGainMs = Date.now();
    let last = performance.now();
    let lastHudKey = "";
    let raf = 0;

    const finish = () => {
      if (doneRef.current) return;
      doneRef.current = true;
      sfx.win();
      onDoneRef.current(Math.max(0, Math.floor(maxHeight / 18) + bonus));
    };

    const tick = (now: number) => {
      if (doneRef.current) return;
      const step = Math.min(2.2, Math.min(50, now - last) / 16.667);
      last = now;
      // Wolken oben nachliefern (2 Bildschirme Vorlauf), unten Verschwundene entfernen
      while (topY > camY - H * 2) spawnPlat();
      while (plats.length && plats[0].y - camY > H + 60) plats.shift();

      const idle = (Date.now() - lastGainMs) / 1000;
      if (idle >= IDLE_LIMIT) {
        finish();
        return;
      }

      if (dragXRef.current !== null) {
        const dx = dragXRef.current - px;
        vx = Math.max(-7, Math.min(7, dx * 0.25));
        if (Math.abs(vx) > 0.3) facing = vx > 0 ? 1 : -1;
      } else {
        const targetVx = dirRef.current * 5.0;
        vx += (targetVx - vx) * Math.min(1, 0.26 * step);
        if (dirRef.current !== 0) facing = dirRef.current;
      }
      px += vx * step;
      if (px < -10) px = W + 10;
      if (px > W + 10) px = -10;

      vy += 0.31 * step;
      py += vy * step;

      for (const p of plats) {
        if (p.kind === "move") {
          p.x += p.vx * step;
          if (p.x < 4 || p.x + p.w > W - 4) p.vx *= -1;
        }
        if (p.star && Math.hypot(px - (p.x + p.w / 2), py - (p.y - 16)) < 22) {
          p.star = false;
          bonus += 4;
          sfx.coin();
        }
        if (!p.broken && vy > 0 && px > p.x - 12 && px < p.x + p.w + 12 && py + 12 >= p.y && py + 12 <= p.y + 16) {
          if (p.kind === "break") {
            p.broken = true;
            vy = -8.0;
            sfx.chop();
          } else if (p.kind === "spring") {
            vy = -13.8;
            sfx.spring();
          } else {
            vy = -8.9;
            sfx.jump();
          }
          for (let k = 0; k < 5; k++) {
            puffs.push({ x: px, y: p.y, vx: -2 + Math.random() * 4, vy: -1 - Math.random() * 2, color: "#fff", life: 14 });
          }
        }
      }

      for (const pf of puffs) {
        pf.x += pf.vx * step;
        pf.y += pf.vy * step;
        pf.life -= step;
      }
      while (puffs.length && puffs[0].life <= 0) puffs.shift();

      if (py - camY < H * 0.42) camY += (py - H * 0.42 - camY) * Math.min(1, 0.22 * step);
      if (-camY > maxHeight + 1) {
        maxHeight = -camY;
        lastGainMs = Date.now();
      }
      if (py - camY > H + 30) {
        sfx.miss();
        finish();
        return;
      }

      const curScore = Math.floor(maxHeight / 18) + bonus;
      const level = 1 + Math.floor(difficulty(H - 24 - maxHeight) * 9);
      const idleWarn = idle >= IDLE_LIMIT / 2 ? Math.ceil(IDLE_LIMIT - idle) : 0;
      const hk = `${curScore}|${level}|${idleWarn}`;
      if (hk !== lastHudKey) {
        lastHudKey = hk;
        setHud({ score: curScore, level, idle: idleWarn });
      }

      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) {
        // Hoehenabhaengiger Pixel-Himmel (Wiese -> Abendrot -> Weltraum!)
        const alt = Math.min(1, maxHeight / 2600);
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, alt > 0.6 ? "#090714" : "#1e1b4b");
        sky.addColorStop(1, alt > 0.6 ? "#1e1b4b" : "#312e81");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        for (let s = 0; s < 24; s++) {
          ctx.fillRect((s * 53) % W, (((s * 89 - camY * 0.25) % H) + H) % H, s % 3 === 0 ? 3 : 2, s % 3 === 0 ? 3 : 2);
        }

        // Pixel-Wolken-Plattformen
        for (const p of plats) {
          const sy = p.y - camY;
          if (sy < -24 || sy > H + 24 || p.broken) continue;
          const base =
            p.kind === "spring" ? "#f59e0b" : p.kind === "move" ? "#0284c7" : p.kind === "break" ? "#92400e" : "#16a34a";
          const top =
            p.kind === "spring" ? "#fde047" : p.kind === "move" ? "#7dd3fc" : p.kind === "break" ? "#d97706" : "#86efac";
          ctx.fillStyle = "#131026";
          ctx.fillRect(p.x - 2, sy - 2, p.w + 4, 14);
          ctx.fillStyle = base;
          ctx.fillRect(p.x, sy, p.w, 10);
          ctx.fillStyle = top;
          ctx.fillRect(p.x + 2, sy, p.w - 4, 4);
          if (p.kind === "spring") {
            ctx.fillStyle = "#e2e8f0";
            ctx.fillRect(p.x + p.w / 2 - 7, sy - 6, 14, 6);
            ctx.fillStyle = "#ef4444";
            ctx.fillRect(p.x + p.w / 2 - 9, sy - 9, 18, 4);
          }
          if (p.star) {
            const sx = p.x + p.w / 2;
            const sty = sy - 18;
            ctx.fillStyle = "#fde047";
            ctx.fillRect(sx - 2, sty - 6, 4, 12);
            ctx.fillRect(sx - 6, sty - 2, 12, 4);
            ctx.fillStyle = "#fff";
            ctx.fillRect(sx - 1, sty - 1, 2, 2);
          }
        }

        for (const pf of puffs) {
          ctx.fillStyle = "rgba(255,255,255,0.7)";
          ctx.fillRect(pf.x, pf.y - camY, 4, 4);
        }

        drawPixelPet(ctx, px, py - camY, 1.0, { dir: facing });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const kd = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "a") dirRef.current = -1;
      if (e.key === "ArrowRight" || e.key === "d") dirRef.current = 1;
    };
    const ku = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "ArrowRight" || e.key === "d") dirRef.current = 0;
    };
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
    };
  }, [seed]);

  return (
    <div className="arc-cabinet">
      <ArcadeHud
        title="WOLKEN-HÜPFER"
        timer={hud.idle ? `HÖHER! ${hud.idle}s` : undefined}
        score={hud.score}
        extra={`STUFE ${hud.level}${hud.level >= 10 ? " MAX" : ""}`}
      />
      <canvas
        ref={canvasRef}
        width={320}
        height={360}
        className="mg-canvas arc-screen"
        onPointerDown={(e) => {
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          dragXRef.current = ((e.clientX - rect.left) / rect.width) * 320;
        }}
        onPointerMove={(e) => {
          if (dragXRef.current === null) return;
          const rect = e.currentTarget.getBoundingClientRect();
          dragXRef.current = ((e.clientX - rect.left) / rect.width) * 320;
        }}
        onPointerUp={() => (dragXRef.current = null)}
        onPointerCancel={() => (dragXRef.current = null)}
        onPointerLeave={() => (dragXRef.current = null)}
      />
      <div className="mg-btn-row">
        <button
          type="button"
          className="btn secondary mg-big-btn arc-ctrl"
          onPointerDown={() => (dirRef.current = -1)}
          onPointerUp={() => (dirRef.current = 0)}
          onPointerLeave={() => (dirRef.current = 0)}
        >
          ← LINKS
        </button>
        <button
          type="button"
          className="btn secondary mg-big-btn arc-ctrl"
          onPointerDown={() => (dirRef.current = 1)}
          onPointerUp={() => (dirRef.current = 0)}
          onPointerLeave={() => (dirRef.current = 0)}
        >
          RECHTS →
        </button>
      </div>
    </div>
  );
}

/* ============================================================================
 * 6. CROSSY-PET (+AGI) — Pixel Crossy-Road mit Autos, Flüssen, Bäumen & Münzen
 * ========================================================================== */
type Lane = {
  kind: "grass" | "road" | "river";
  speed: number;
  items: { x: number; w: number; color: string }[];
  trees: number[];
  coinCol: number | null;
};

export function CrossyGame({ seed, onDone }: NewGameProps) {
  // Ref statt Dep: neue onDone-Identitaet (z.B. Duell-Re-Render) darf die Runde nicht neu starten
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const doneRef = useRef(false);
  const moveRef = useRef<(dx: number, dy: number) => void>(() => {});
  const [hud, setHud] = useState({ score: 0, left: 35 });

  useEffect(() => {
    const COLS = 9;
    const CELL = 34;
    const W = COLS * CELL;
    const ROWS_VIS = 10;
    const H = ROWS_VIS * CELL;
    const r = seededRng(`${seed}:crossy`);

    const lanes: Lane[] = [];
    for (let y = 0; y < 90; y++) {
      if (y <= 1) {
        lanes.push({ kind: "grass", speed: 0, items: [], trees: [], coinCol: null });
        continue;
      }
      const k = r();
      const kind: Lane["kind"] = k < 0.25 ? "grass" : k < 0.68 ? "road" : "river";
      const dir = r() < 0.5 ? -1 : 1;
      const spd = (0.7 + r() * 1.15) * dir;
      const items: Lane["items"] = [];
      const trees: number[] = [];
      if (kind === "grass") {
        for (let c = 0; c < COLS; c++) if (r() < 0.26) trees.push(c);
        if (trees.length >= COLS - 1) trees.length = 2;
      } else if (kind === "road") {
        const count = 2 + Math.floor(r() * 2);
        const fast = Math.abs(spd) > 1.3;
        for (let i = 0; i < count; i++) {
          items.push({
            x: (i * (W / count) + r() * 35) % W,
            w: fast ? 38 : 50,
            color: fast ? "#ff7597" : i % 2 ? "#fbbf24" : "#38bdf8",
          });
        }
      } else {
        const count = 2 + Math.floor(r() * 2);
        for (let i = 0; i < count; i++) {
          items.push({
            x: (i * (W / count) + r() * 20) % W,
            w: 72 + Math.floor(r() * 24),
            color: "#92400e",
          });
        }
      }
      const coinCol = kind !== "river" && r() < 0.24 ? Math.floor(r() * COLS) : null;
      lanes.push({ kind, speed: spd, items, trees, coinCol });
    }

    let px = Math.floor(COLS / 2) * CELL + CELL / 2;
    let visX = px;
    let py = 0;
    let visY = 0;
    let camRow = 0;
    let hopArc = 0;
    let maxRow = 0;
    let coins = 0;
    let facing: -1 | 1 = 1;
    const startMs = Date.now();
    let last = performance.now();
    let lastHudKey = "";
    let raf = 0;

    const finish = () => {
      if (doneRef.current) return;
      doneRef.current = true;
      onDoneRef.current(maxRow + coins * 3);
    };

    moveRef.current = (dx: number, dy: number) => {
      if (doneRef.current) return;
      if (dx !== 0) facing = dx > 0 ? 1 : -1;
      const ny = Math.max(0, Math.min(lanes.length - 1, py + dy));
      const nx = Math.max(CELL / 2, Math.min(W - CELL / 2, px + dx * CELL));
      const col = Math.floor(nx / CELL);
      if (lanes[ny].kind === "grass" && lanes[ny].trees.includes(col)) return;
      px = nx;
      py = ny;
      hopArc = 1;
      sfx.hop();
      if (py > maxRow) maxRow = py;
      if (lanes[py].coinCol === col) {
        lanes[py].coinCol = null;
        coins++;
        sfx.coin();
      }
    };

    const tick = (now: number) => {
      if (doneRef.current) return;
      const step = Math.min(2.2, Math.min(50, now - last) / 16.667);
      last = now;
      const left = Math.max(0, 35 - Math.floor((Date.now() - startMs) / 1000));
      if (left <= 0) {
        sfx.win();
        finish();
        return;
      }

      for (const l of lanes) {
        if (l.speed === 0) continue;
        for (const it of l.items) {
          it.x += l.speed * step;
          if (l.speed > 0 && it.x > W + 12) it.x = -it.w - 12;
          if (l.speed < 0 && it.x + it.w < -12) it.x = W + 12;
        }
      }

      const cur = lanes[py];
      if (cur.kind === "road") {
        for (const car of cur.items) {
          if (px + 9 > car.x && px - 9 < car.x + car.w) {
            sfx.miss();
            finish();
            return;
          }
        }
      } else if (cur.kind === "river") {
        let onLog = false;
        for (const log of cur.items) {
          if (px + 6 > log.x && px - 6 < log.x + log.w) {
            onLog = true;
            px += cur.speed * step;
            visX += cur.speed * step;
            break;
          }
        }
        if (!onLog || px < 0 || px > W) {
          sfx.miss();
          finish();
          return;
        }
      }

      // Weiche Huepf-Interpolation + sanft mitgleitende Kamera (kein Wackeln/Springen!)
      visX += (px - visX) * Math.min(1, 0.34 * step);
      visY += (py - visY) * Math.min(1, 0.34 * step);
      const targetCam = Math.max(0, visY - 2);
      camRow += (targetCam - camRow) * Math.min(1, 0.18 * step);
      if (hopArc > 0) hopArc = Math.max(0, hopArc - 0.14 * step);

      const curScore = maxRow + coins * 3;
      const hk = `${curScore}|${left}`;
      if (hk !== lastHudKey) {
        lastHudKey = hk;
        setHud({ score: curScore, left });
      }

      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) {
        const firstLane = Math.max(0, Math.floor(camRow) - 1);
        const lastLane = Math.min(lanes.length - 1, Math.floor(camRow) + ROWS_VIS + 1);
        for (let laneIdx = firstLane; laneIdx <= lastLane; laneIdx++) {
          const sy = H - (laneIdx - camRow + 1) * CELL;
          const l = lanes[laneIdx];
          if (!l) continue;
          ctx.fillStyle = l.kind === "grass" ? (laneIdx % 2 ? "#166534" : "#15803d") : l.kind === "road" ? "#1e1b2e" : "#0369a1";
          ctx.fillRect(0, sy, W, CELL);
          if (l.kind === "road") {
            ctx.fillStyle = "rgba(255,255,255,0.22)";
            for (let d = 6; d < W; d += 28) ctx.fillRect(d, sy + CELL / 2 - 1, 14, 2);
          } else if (l.kind === "river") {
            ctx.fillStyle = "rgba(186,230,253,0.2)";
            ctx.fillRect(((laneIdx * 37) % W), sy + 8, 22, 3);
            ctx.fillRect(((laneIdx * 71 + 90) % W), sy + 22, 18, 3);
          }
          // Pixel-Tannen
          for (const tCol of l.trees) {
            const tx = tCol * CELL;
            ctx.fillStyle = "#5c3a1a";
            ctx.fillRect(tx + 14, sy + 22, 6, 9);
            ctx.fillStyle = "#064e3b";
            ctx.fillRect(tx + 5, sy + 4, 24, 20);
            ctx.fillStyle = "#10b981";
            ctx.fillRect(tx + 8, sy + 6, 18, 12);
          }
          // Pixel-Autos & Baumstaemme
          for (const it of l.items) {
            if (l.kind === "road") {
              ctx.fillStyle = "#090714";
              ctx.fillRect(it.x - 1, sy + 4, it.w + 2, CELL - 8);
              ctx.fillStyle = it.color;
              ctx.fillRect(it.x, sy + 5, it.w, CELL - 10);
              // Windschutzscheibe & Lichter
              ctx.fillStyle = "#bae6fd";
              const wx = l.speed > 0 ? it.x + it.w - 14 : it.x + 5;
              ctx.fillRect(wx, sy + 8, 9, CELL - 16);
              ctx.fillStyle = "#fde047";
              const lx = l.speed > 0 ? it.x + it.w - 3 : it.x;
              ctx.fillRect(lx, sy + 7, 3, 5);
              ctx.fillRect(lx, sy + CELL - 12, 3, 5);
            } else {
              ctx.fillStyle = "#451a03";
              ctx.fillRect(it.x, sy + 5, it.w, CELL - 10);
              ctx.fillStyle = "#92400e";
              ctx.fillRect(it.x + 3, sy + 7, it.w - 6, CELL - 14);
              ctx.fillStyle = "#b45309";
              ctx.fillRect(it.x + 8, sy + 10, it.w - 16, 4);
            }
          }
          // Gold-Muenze
          if (l.coinCol !== null) {
            const cx = l.coinCol * CELL + 11;
            ctx.fillStyle = "#d97706";
            ctx.fillRect(cx, sy + 10, 12, 12);
            ctx.fillStyle = "#fde047";
            ctx.fillRect(cx + 2, sy + 12, 8, 8);
          }
        }
        const petSy = H - (visY - camRow + 1) * CELL + CELL / 2 - Math.sin(hopArc * Math.PI) * 6;
        drawPixelPet(ctx, visX, petSy, 0.88, { dir: facing });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp" || e.key === "w") {
        e.preventDefault();
        moveRef.current(0, 1);
      } else if (e.key === "ArrowDown" || e.key === "s") {
        e.preventDefault();
        moveRef.current(0, -1);
      } else if (e.key === "ArrowLeft" || e.key === "a") {
        e.preventDefault();
        moveRef.current(-1, 0);
      } else if (e.key === "ArrowRight" || e.key === "d") {
        e.preventDefault();
        moveRef.current(1, 0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
    };
  }, [seed]);

  return (
    <div className="arc-cabinet">
      <ArcadeHud title="CROSSY-PET" timer={`${hud.left}s`} score={hud.score} extra="MÜNZE +3" />
      <canvas
        ref={canvasRef}
        width={306}
        height={340}
        className="mg-canvas arc-screen"
        onPointerDown={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLCanvasElement & { _sx?: number; _sy?: number })._sx = e.clientX;
          (e.currentTarget as HTMLCanvasElement & { _sx?: number; _sy?: number })._sy = e.clientY;
        }}
        onPointerUp={(e) => {
          const el = e.currentTarget as HTMLCanvasElement & { _sx?: number; _sy?: number };
          if (el._sx === undefined || el._sy === undefined) return;
          const dx = e.clientX - el._sx;
          const dy = e.clientY - el._sy;
          el._sx = undefined;
          if (Math.hypot(dx, dy) < 16) {
            moveRef.current(0, 1);
          } else if (Math.abs(dx) > Math.abs(dy)) {
            moveRef.current(dx > 0 ? 1 : -1, 0);
          } else {
            moveRef.current(0, dy < 0 ? 1 : -1);
          }
        }}
      />
      <div className="crossy-dpad">
        <div />
        <button type="button" className="btn primary mg-big-btn arc-ctrl" onPointerDown={(e) => { e.preventDefault(); moveRef.current(0, 1); }}>↑ VOR</button>
        <div />
        <button type="button" className="btn secondary mg-big-btn arc-ctrl" onPointerDown={(e) => { e.preventDefault(); moveRef.current(-1, 0); }}>←</button>
        <button type="button" className="btn secondary mg-big-btn arc-ctrl" onPointerDown={(e) => { e.preventDefault(); moveRef.current(0, -1); }}>↓</button>
        <button type="button" className="btn secondary mg-big-btn arc-ctrl" onPointerDown={(e) => { e.preventDefault(); moveRef.current(1, 0); }}>→</button>
      </div>
    </div>
  );
}

/* ============================================================================
 * 7. WARIO-BLITZ (+INT) — Retro-CRT Mikrospiel-TV mit brennender Zündschnur!
 * ========================================================================== */
type MicroTask =
  | { kind: "max" | "min"; prompt: string; choices: number[]; answer: number }
  | { kind: "notRed"; prompt: string; colors: string[]; answer: number }
  | { kind: "odd"; prompt: string; icons: PixelIconName[]; answer: number }
  | { kind: "arrow"; prompt: string; dir: number }
  | { kind: "mash"; prompt: string; target: number }
  | { kind: "stroop"; prompt: string; word: string; colorIdx: number; options: { label: string; hex: string }[] }
  | { kind: "math"; prompt: string; expr: string; choices: number[]; answer: number };

const STROOP_COLORS = [
  { label: "ROT", hex: "#ff6b81" },
  { label: "BLAU", hex: "#38bdf8" },
  { label: "GRÜN", hex: "#78e08f" },
  { label: "GELB", hex: "#fbbf24" },
];
const ODD_ICONS: PixelIconName[] = ["star", "heart", "bolt", "crown", "paw", "flame", "shield", "apple"];

export function WarioGame({ seed, onDone }: NewGameProps) {
  const tasks = useMemo<MicroTask[]>(() => {
    const r = seededRng(`${seed}:wario`);
    const list: MicroTask[] = [];
    for (let i = 0; i < 10; i++) {
      const t = Math.floor(r() * 8);
      if (t === 0 || t === 1) {
        const set = new Set<number>();
        while (set.size < 4) set.add(10 + Math.floor(r() * 89));
        const choices = [...set];
        const target = t === 0 ? Math.max(...choices) : Math.min(...choices);
        list.push({
          kind: t === 0 ? "max" : "min",
          prompt: t === 0 ? "TIPPE DIE GRÖSSTE ZAHL!" : "TIPPE DIE KLEINSTE ZAHL!",
          choices,
          answer: choices.indexOf(target),
        });
      } else if (t === 2) {
        const safe = Math.floor(r() * 4);
        const safeColors = ["#38bdf8", "#78e08f", "#fbbf24", "#c084fc"];
        const colors = Array.from({ length: 4 }, (_, idx) => (idx === safe ? safeColors[Math.floor(r() * safeColors.length)] : "#ef4444"));
        list.push({ kind: "notRed", prompt: "TIPPE NICHT ROT!", colors, answer: safe });
      } else if (t === 3) {
        const base = ODD_ICONS[Math.floor(r() * ODD_ICONS.length)];
        let diff = ODD_ICONS[Math.floor(r() * ODD_ICONS.length)];
        while (diff === base) diff = ODD_ICONS[Math.floor(r() * ODD_ICONS.length)];
        const ans = Math.floor(r() * 9);
        const icons = Array.from({ length: 9 }, (_, idx) => (idx === ans ? diff : base));
        list.push({ kind: "odd", prompt: "FINDE DEN AUSREISSER!", icons, answer: ans });
      } else if (t === 4) {
        const dir = Math.floor(r() * 4);
        list.push({ kind: "arrow", prompt: "FOLGE DEM PFEIL!", dir });
      } else if (t === 5) {
        list.push({ kind: "mash", prompt: "4× SCHNELL TIPPEN!", target: 4 });
      } else if (t === 6) {
        const wordIdx = Math.floor(r() * 4);
        let colorIdx = Math.floor(r() * 4);
        while (colorIdx === wordIdx) colorIdx = Math.floor(r() * 4);
        list.push({
          kind: "stroop",
          prompt: "WELCHE FARBE HAT DER TEXT?",
          word: STROOP_COLORS[wordIdx].label,
          colorIdx,
          options: STROOP_COLORS,
        });
      } else {
        const a = 4 + Math.floor(r() * 14);
        const b = 3 + Math.floor(r() * 11);
        const plus = r() < 0.6;
        const val = plus ? a + b : a + 10 - b;
        const expr = plus ? `${a} + ${b} = ?` : `${a + 10} − ${b} = ?`;
        const set = new Set<number>([val]);
        while (set.size < 4) set.add(Math.max(1, val + Math.floor(r() * 9) - 4));
        const choices = [...set].sort(() => r() - 0.5);
        list.push({ kind: "math", prompt: "BLITZ-RECHNEN!", expr, choices, answer: choices.indexOf(val) });
      }
    }
    return list;
  }, [seed]);

  const [round, setRound] = useState(0);
  const [score, setScore] = useState(0);
  const [results, setResults] = useState<(boolean | null)[]>(() => Array(10).fill(null));
  const [mash, setMash] = useState(0);
  const [timeLeft, setTimeLeft] = useState(4200);
  const [banner, setBanner] = useState<{ text: string; ok: boolean } | null>(null);
  const doneRef = useRef(false);
  const scoreRef = useRef(0);
  scoreRef.current = score;

  const roundMs = Math.max(2800, 4200 - round * 140);

  function nextRound(won: boolean) {
    if (doneRef.current) return;
    if (won) sfx.coin();
    else sfx.miss();
    const gain = won ? 10 : 0;
    const nextScore = scoreRef.current + gain;
    setScore(nextScore);
    setResults((prev) => prev.map((v, idx) => (idx === round ? won : v)));
    setBanner({ text: won ? "RICHTIG! +10" : "OH NEIN!", ok: won });
    setMash(0);
    if (round + 1 >= tasks.length) {
      doneRef.current = true;
      setTimeout(() => {
        sfx.win();
        onDone(nextScore);
      }, 380);
    } else {
      setTimeout(() => {
        setBanner(null);
        setRound((n) => n + 1);
        setTimeLeft(Math.max(2800, 4200 - (round + 1) * 140));
      }, 340);
    }
  }

  useEffect(() => {
    if (banner || doneRef.current) return;
    const t = setInterval(() => {
      setTimeLeft((ms) => {
        if (ms <= 100) {
          nextRound(false);
          return 0;
        }
        return ms - 100;
      });
    }, 100);
    return () => clearInterval(t);
  }, [round, banner]);

  const task = tasks[round];
  const pct = Math.max(0, Math.min(100, Math.round((timeLeft / roundMs) * 100)));

  return (
    <div className="arc-cabinet">
      <ArcadeHud title="WARIO-BLITZ" timer={`#${round + 1}/10`} score={score} extra={round >= 5 ? "SPEED UP!" : undefined} />

      {/* 10 LED-Runden-Lichter */}
      <div className="wario-leds">
        {results.map((r, i) => (
          <span key={i} className={`wario-led ${r === true ? "ok" : r === false ? "bad" : i === round ? "now" : ""}`} />
        ))}
      </div>

      {/* Brennende Bomben-Zuendschnur */}
      <div className="wario-fuse-row">
        <PixelIcon name="bomb" size={20} />
        <div className="wario-timer-bar grow">
          <div className="wario-timer-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className={`wario-stage ${banner ? (banner.ok ? "ok" : "bad") : ""}`}>
        <div className="wario-prompt">{banner ? banner.text : task.prompt}</div>

        {!banner && (task.kind === "max" || task.kind === "min" || task.kind === "math") && (
          <>
            {task.kind === "math" && <div className="wario-big-text">{task.expr}</div>}
            <div className="wario-grid-2">
              {task.choices.map((n, i) => (
                <button key={i} type="button" className="btn secondary mg-big-btn arc-ctrl" onPointerDown={(e) => { e.preventDefault(); nextRound(i === task.answer); }}>
                  {n}
                </button>
              ))}
            </div>
          </>
        )}

        {!banner && task.kind === "notRed" && (
          <div className="wario-grid-2">
            {task.colors.map((col, i) => (
              <button
                key={i}
                type="button"
                className="mg-big-btn wario-color-btn"
                style={{ background: col }}
                onPointerDown={(e) => { e.preventDefault(); nextRound(i === task.answer); }}
              />
            ))}
          </div>
        )}

        {!banner && task.kind === "odd" && (
          <div className="wario-grid-3">
            {task.icons.map((ic, i) => (
              <button key={i} type="button" className="wario-odd-btn" onPointerDown={(e) => { e.preventDefault(); nextRound(i === task.answer); }}>
                <PixelIcon name={ic} size={28} />
              </button>
            ))}
          </div>
        )}

        {!banner && task.kind === "arrow" && (
          <>
            <div className="wario-big-text">{["↑", "→", "↓", "←"][task.dir]}</div>
            <div className="wario-grid-2">
              {["↑ HOCH", "→ RECHTS", "↓ RUNTER", "← LINKS"].map((lbl, i) => (
                <button key={i} type="button" className="btn secondary mg-big-btn arc-ctrl" onPointerDown={(e) => { e.preventDefault(); nextRound(i === task.dir); }}>
                  {lbl}
                </button>
              ))}
            </div>
          </>
        )}

        {!banner && task.kind === "mash" && (
          <button
            type="button"
            className="btn primary wario-mash-btn"
            onPointerDown={(e) => {
              e.preventDefault();
              sfx.hop();
              const nm = mash + 1;
              setMash(nm);
              if (nm >= task.target) nextRound(true);
            }}
          >
            <PixelIcon name="bolt" size={34} />
            <span>
              {mash} / {task.target}
            </span>
          </button>
        )}

        {!banner && task.kind === "stroop" && (
          <>
            <div className="wario-big-text" style={{ color: task.options[task.colorIdx].hex }}>
              {task.word}
            </div>
            <div className="wario-grid-2">
              {task.options.map((opt, i) => (
                <button key={i} type="button" className="btn secondary mg-big-btn arc-ctrl" onPointerDown={(e) => { e.preventDefault(); nextRound(i === task.colorIdx); }}>
                  {opt.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

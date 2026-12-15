import { useEffect, useMemo, useRef, useState } from "react";
import { PixelIcon, type PixelIconName } from "./PixelIcons";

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

/* ============================================================================
 * 1. TIMBER-PET (+STR) — Holzhacken mit Ästen, Gold-Stämmen & Eis-Zeitbonus
 * ========================================================================== */
type TimberSeg = { branch: -1 | 0 | 1; kind: "normal" | "gold" | "ice" };

export function TimberGame({ seed, onDone }: NewGameProps) {
  const segs = useMemo<TimberSeg[]>(() => {
    const r = seededRng(`${seed}:timber`);
    const out: TimberSeg[] = [{ branch: 0, kind: "normal" }, { branch: 0, kind: "normal" }];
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
      const kind: TimberSeg["kind"] = k < 0.12 ? "gold" : k < 0.19 ? "ice" : "normal";
      out.push({ branch, kind });
    }
    return out;
  }, [seed]);

  const [idx, setIdx] = useState(0);
  const [side, setSide] = useState<-1 | 1>(-1);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [leftMs, setLeftMs] = useState(25000);
  const [msg, setMsg] = useState("Hacke links oder rechts – weiche den Ästen aus!");
  const doneRef = useRef(false);
  const scoreRef = useRef(0);
  scoreRef.current = score;

  function finish(finalScore: number) {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone(finalScore);
  }

  useEffect(() => {
    const t = setInterval(() => {
      setLeftMs((ms) => {
        if (ms <= 100) {
          finish(scoreRef.current);
          return 0;
        }
        return ms - 100;
      });
    }, 100);
    return () => clearInterval(t);
  }, []);

  function chop(dir: -1 | 1) {
    if (doneRef.current) return;
    setSide(dir);
    const cur = segs[idx];
    const next = segs[idx + 1];
    if (cur.branch === dir || next.branch === dir) {
      setMsg("Ast getroffen!");
      finish(scoreRef.current);
      return;
    }
    const nextCombo = combo + 1;
    const fever = nextCombo >= 10 ? 2 : 1;
    const pts = (cur.kind === "gold" ? 3 : 1) * fever;
    const ns = score + pts;
    setScore(ns);
    setCombo(nextCombo);
    setIdx((i) => i + 1);
    if (cur.kind === "gold") setMsg(`GOLD-STAMM! +${pts} Pkt`);
    else if (cur.kind === "ice") {
      setLeftMs((m) => Math.min(30000, m + 2000));
      setMsg("EIS-STAMM! +2s Zeitbonus!");
    } else if (nextCombo === 10) setMsg("FIEBER-MODUS! 2× Punkte!");
    else setMsg(fever > 1 ? `Fieber ${nextCombo}× (2× Pkt)` : `Serie: ${nextCombo}`);
  }

  useEffect(() => {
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
    return () => window.removeEventListener("keydown", onKey);
  });

  const visible = segs.slice(idx, idx + 6).reverse();

  return (
    <div className="stack-sm">
      <div className="reflex-hud">
        <span className="reflex-timer">{(leftMs / 1000).toFixed(1)}s</span>
        <span>
          Punkte: <strong>{score}</strong> · Serie: <strong>{combo}</strong>
        </span>
      </div>
      <div className="xs muted" style={{ textAlign: "center" }}>{msg}</div>

      <div className="timber-stage">
        {visible.map((s, k) => {
          const isBottom = k === visible.length - 1;
          return (
            <div key={idx + (visible.length - 1 - k)} className="timber-row">
              <div className={`timber-side ${s.branch === -1 ? "has-branch" : ""}`}>
                {s.branch === -1 && <div className="timber-branch left" />}
                {isBottom && side === -1 && (
                  <div className="timber-pet">
                    <PixelIcon name="sword" size={26} />
                  </div>
                )}
              </div>
              <div className={`timber-trunk ${s.kind}`}>
                {s.kind === "gold" ? <PixelIcon name="star" size={16} /> : s.kind === "ice" ? <PixelIcon name="clock" size={16} /> : null}
              </div>
              <div className={`timber-side ${s.branch === 1 ? "has-branch" : ""}`}>
                {s.branch === 1 && <div className="timber-branch right" />}
                {isBottom && side === 1 && (
                  <div className="timber-pet">
                    <PixelIcon name="sword" size={26} />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mg-btn-row">
        <button type="button" className="btn secondary mg-big-btn" onClick={() => chop(-1)}>
          ← LINKS HACKEN
        </button>
        <button type="button" className="btn secondary mg-big-btn" onClick={() => chop(1)}>
          RECHTS HACKEN →
        </button>
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. SANDSACK-KOMBO (+STR) — Schlag-Kombos + roter Konter-Block (Ducken!)
 * ========================================================================== */
type PunchMove = 0 | 1 | 2 | 3 | 4; // 0=Links, 1=Haken, 2=Rechts, 3=Power, 4=DUCKEN (Rot!)
const PUNCH_LABELS: { id: PunchMove; label: string; short: string; key: string; danger?: boolean }[] = [
  { id: 0, label: "← Links", short: "←", key: "ArrowLeft" },
  { id: 1, label: "↑ Haken", short: "↑", key: "ArrowUp" },
  { id: 2, label: "→ Rechts", short: "→", key: "ArrowRight" },
  { id: 3, label: "Power", short: "⚡", key: "Space" },
  { id: 4, label: "↓ Ducken", short: "DUCK!", key: "ArrowDown", danger: true },
];

export function PunchGame({ seed, onDone }: NewGameProps) {
  const combos = useMemo<PunchMove[][]>(() => {
    const r = seededRng(`${seed}:punch`);
    const list: PunchMove[][] = [];
    for (let c = 0; c < 40; c++) {
      const len = Math.min(6, 3 + Math.floor(c / 4));
      const seq: PunchMove[] = [];
      for (let i = 0; i < len; i++) {
        const x = r();
        seq.push(x < 0.16 && c >= 1 ? 4 : (Math.floor(r() * 4) as PunchMove));
      }
      list.push(seq);
    }
    return list;
  }, [seed]);

  const [cIdx, setCIdx] = useState(0);
  const [step, setStep] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [left, setLeft] = useState(25);
  const [flash, setFlash] = useState<"hit" | "miss" | null>(null);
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
    onDone(scoreRef.current);
  }, [left, onDone]);

  const curCombo = combos[cIdx % combos.length];
  const expected = curCombo[step];

  function press(m: PunchMove) {
    if (left <= 0 || doneRef.current) return;
    if (m === expected) {
      setFlash("hit");
      const ns = streak + 1;
      setStreak(ns);
      if (step + 1 >= curCombo.length) {
        setScore((s) => s + curCombo.length + (ns >= 8 ? 3 : 1));
        setCIdx((i) => i + 1);
        setStep(0);
      } else {
        setScore((s) => s + 1);
        setStep((s) => s + 1);
      }
    } else {
      setFlash("miss");
      setStreak(0);
      setScore((s) => Math.max(0, s - 2));
    }
    setTimeout(() => setFlash(null), 130);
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
    <div className="stack-sm">
      <div className="reflex-hud">
        <span className="reflex-timer">{left}s</span>
        <span>
          Punkte: <strong>{score}</strong> · Kombo: <strong>{streak}×</strong>
        </span>
      </div>

      <div className={`punch-bag-box ${flash ?? ""}`}>
        <div className="xs muted">Kombo #{cIdx + 1} – bei Rot unbedingt DUCKEN!</div>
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
      </div>

      <div className="punch-pad">
        <button type="button" className="btn secondary mg-big-btn" onClick={() => press(0)}>← Links</button>
        <button type="button" className="btn secondary mg-big-btn" onClick={() => press(1)}>↑ Haken</button>
        <button type="button" className="btn secondary mg-big-btn" onClick={() => press(2)}>→ Rechts</button>
        <button type="button" className="btn primary mg-big-btn" onClick={() => press(3)}>
          <PixelIcon name="bolt" size={16} /> Power
        </button>
        <button type="button" className="btn danger mg-big-btn punch-duck-btn" onClick={() => press(4)}>
          ↓ DUCKEN (bei Rot!)
        </button>
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. SNACK-KOCH (+VIT) — Pixel-Rezepte & VIP-Goldbestellungen zusammenbauen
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
  const [score, setScore] = useState(0);
  const [served, setServed] = useState(0);
  const [left, setLeft] = useState(32);
  const [feedback, setFeedback] = useState<string>("Baue die Bestellung in exakter Reihenfolge nach!");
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
    onDone(scoreRef.current);
  }, [left, onDone]);

  const order = orders[oIdx % orders.length];

  function pick(ingId: number) {
    if (left <= 0 || doneRef.current) return;
    const expected = order.items[tray.length];
    if (ingId !== expected) {
      setTray([]);
      setScore((s) => Math.max(0, s - 1));
      setFeedback("Falsche Zutat – Teller neu gestartet! (-1)");
      return;
    }
    const next = [...tray, ingId];
    if (next.length >= order.items.length) {
      const pts = order.vip ? order.items.length * 2 : order.items.length;
      setScore((s) => s + pts);
      setServed((n) => n + 1);
      if (order.vip) {
        setLeft((t) => Math.min(40, t + 3));
        setFeedback(`VIP-MENÜ SERVIERT! +${pts} Pkt & +3s Bonus!`);
      } else {
        setFeedback(`Serviert! +${pts} Pkt`);
      }
      setOIdx((i) => i + 1);
      setTray([]);
    } else {
      setTray(next);
    }
  }

  return (
    <div className="stack-sm">
      <div className="reflex-hud">
        <span className="reflex-timer">{left}s</span>
        <span>
          Punkte: <strong>{score}</strong> · Menüs: <strong>{served}</strong>
        </span>
      </div>

      <div className={`cook-order ${order.vip ? "vip" : ""}`}>
        <div className="row between">
          <strong className="xs">{order.vip ? "★ VIP-GOLD-BESTELLUNG (2× Pkt + 3s)" : `Bestellung #${oIdx + 1}`}</strong>
          <span className="xs muted">{tray.length}/{order.items.length}</span>
        </div>
        <div className="cook-seq">
          {order.items.map((id, i) => {
            const ing = INGREDIENTS[id];
            const done = i < tray.length;
            const current = i === tray.length;
            return (
              <div key={i} className={`cook-slot ${done ? "done" : ""} ${current ? "current" : ""}`}>
                <PixelIcon name={ing.icon} size={24} />
                <span className="xs">{ing.name}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="xs muted" style={{ textAlign: "center" }}>{feedback}</div>

      <div className="cook-pad">
        {INGREDIENTS.map((ing) => (
          <button key={ing.id} type="button" className="cook-ing-btn" onClick={() => pick(ing.id)}>
            <PixelIcon name={ing.icon} size={28} />
            <span>{ing.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. PET-ANGELN (+VIT) — Stardew-Valley-Stil mit 5 Fisch-Arten & Mustern
 * ========================================================================== */
const FISH_TYPES = [
  { name: "Karpfen", pts: 5, speed: 0.45, dart: 0.02, color: "#78e08f" },
  { name: "Forelle", pts: 8, speed: 0.75, dart: 0.04, color: "#38bdf8" },
  { name: "Zitteraal", pts: 11, speed: 1.05, dart: 0.07, color: "#c084fc" },
  { name: "Gold-Koi", pts: 14, speed: 1.25, dart: 0.06, color: "#fbbf24" },
  { name: "Schatz-Krabbe", pts: 18, speed: 1.45, dart: 0.09, color: "#ff7597" },
] as const;

export function FishGame({ seed, onDone }: NewGameProps) {
  const fishQueue = useMemo(() => {
    const r = seededRng(`${seed}:fish`);
    return Array.from({ length: 20 }, (_, i) => {
      const maxIdx = Math.min(FISH_TYPES.length - 1, 1 + Math.floor(i / 2));
      return Math.floor(r() * (maxIdx + 1));
    });
  }, [seed]);

  const [fIdx, setFIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [caught, setCaught] = useState(0);
  const [left, setLeft] = useState(32);
  const [ui, setUi] = useState({ barY: 50, fishY: 50, prog: 25, onFish: false });
  const holdingRef = useRef(false);
  const doneRef = useRef(false);
  const scoreRef = useRef(0);
  scoreRef.current = score;

  const stateRef = useRef({
    barY: 55,
    barV: 0,
    fishY: 50,
    fishTarget: 35,
    prog: 28,
    fIdx: 0,
    rng: seededRng(`${seed}:fish-ai`),
  });

  useEffect(() => {
    const t = setInterval(() => setLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (left > 0 || doneRef.current) return;
    doneRef.current = true;
    onDone(scoreRef.current);
  }, [left, onDone]);

  useEffect(() => {
    let raf = 0;
    const BAR_H = 26;
    const loop = () => {
      if (doneRef.current) return;
      const st = stateRef.current;
      const fish = FISH_TYPES[fishQueue[st.fIdx % fishQueue.length]];

      // Balken-Physik (Stardew-Style)
      st.barV += holdingRef.current ? -0.42 : 0.36;
      st.barV *= 0.9;
      st.barY += st.barV;
      if (st.barY < 0) {
        st.barY = 0;
        st.barV = 0;
      } else if (st.barY > 100 - BAR_H) {
        st.barY = 100 - BAR_H;
        st.barV = -st.barV * 0.25;
      }

      // Fisch-KI
      if (Math.abs(st.fishY - st.fishTarget) < 3 || st.rng() < fish.dart) {
        st.fishTarget = 8 + st.rng() * 84;
      }
      const diff = st.fishTarget - st.fishY;
      st.fishY += Math.sign(diff) * Math.min(Math.abs(diff), fish.speed);

      const onFish = st.fishY >= st.barY - 3 && st.fishY <= st.barY + BAR_H + 3;
      st.prog = Math.max(0, Math.min(100, st.prog + (onFish ? 0.95 : -0.42)));

      if (st.prog >= 100) {
        setScore((s) => s + fish.pts);
        setCaught((c) => c + 1);
        st.fIdx++;
        st.prog = 28;
        st.fishY = 50;
        setFIdx(st.fIdx);
      }

      setUi({ barY: st.barY, fishY: st.fishY, prog: st.prog, onFish });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [fishQueue]);

  useEffect(() => {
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
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const curFish = FISH_TYPES[fishQueue[fIdx % fishQueue.length]];

  return (
    <div className="stack-sm">
      <div className="reflex-hud">
        <span className="reflex-timer">{left}s</span>
        <span>
          Punkte: <strong>{score}</strong> · Gefangen: <strong>{caught}</strong>
        </span>
      </div>

      <div className="row between xs">
        <span style={{ color: curFish.color }}>
          Am Haken: <strong>{curFish.name}</strong> (+{curFish.pts} Pkt)
        </span>
        <span className="muted">Halten = Hoch · Loslassen = Sinken</span>
      </div>

      <div className="fish-arena">
        <div className="fish-water">
          <div
            className={`fish-bar ${ui.onFish ? "hit" : ""}`}
            style={{ top: `${ui.barY}%`, height: "26%" }}
          />
          <div
            className="fish-sprite"
            style={{ top: `${ui.fishY}%`, background: curFish.color }}
            title={curFish.name}
          >
            <PixelIcon name="star" size={14} />
          </div>
        </div>
        <div className="fish-prog-wrap">
          <div className="fish-prog-fill" style={{ height: `${ui.prog}%` }} />
        </div>
      </div>

      <button
        type="button"
        className="btn primary mg-big-btn full"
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
 * 5. WOLKEN-HÜPFER (+AGI) — Doodle-Jump mit 4 Wolken-Typen & Bonus-Sternen
 * ========================================================================== */
type CloudPlat = { x: number; y: number; w: number; kind: "normal" | "move" | "break" | "spring"; vx: number; broken?: boolean; star?: boolean };

export function JumpGame({ seed, onDone }: NewGameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dirRef = useRef<-1 | 0 | 1>(0);
  const doneRef = useRef(false);
  const [hud, setHud] = useState({ score: 0, left: 30 });

  useEffect(() => {
    const W = 300;
    const H = 360;
    const r = seededRng(`${seed}:jump`);
    const plats: CloudPlat[] = [{ x: W / 2 - 36, y: H - 24, w: 72, kind: "normal", vx: 0 }];
    for (let i = 1; i < 120; i++) {
      const y = H - 24 - i * 44;
      const k = r();
      const kind: CloudPlat["kind"] =
        i > 3 && k < 0.16 ? "spring" : i > 5 && k < 0.36 ? "move" : i > 8 && k < 0.52 ? "break" : "normal";
      const w = kind === "break" ? 56 : 64;
      plats.push({
        x: 10 + r() * (W - w - 20),
        y,
        w,
        kind,
        vx: kind === "move" ? (r() < 0.5 ? -1.4 : 1.4) : 0,
        star: r() < 0.22,
      });
    }

    let px = W / 2;
    let py = H - 48;
    let vy = -8.5;
    let camY = 0;
    let maxHeight = 0;
    let bonus = 0;
    const startMs = Date.now();
    let raf = 0;

    const finish = () => {
      if (doneRef.current) return;
      doneRef.current = true;
      onDone(Math.max(0, Math.floor(maxHeight / 18) + bonus));
    };

    const tick = () => {
      if (doneRef.current) return;
      const elapsed = Math.floor((Date.now() - startMs) / 1000);
      const left = Math.max(0, 30 - elapsed);
      if (left <= 0) {
        finish();
        return;
      }

      px += dirRef.current * 4.4;
      if (px < -10) px = W + 10;
      if (px > W + 10) px = -10;

      vy += 0.32;
      py += vy;

      for (const p of plats) {
        if (p.kind === "move") {
          p.x += p.vx;
          if (p.x < 4 || p.x + p.w > W - 4) p.vx *= -1;
        }
        if (p.star && Math.hypot(px - (p.x + p.w / 2), py - (p.y - 16)) < 18) {
          p.star = false;
          bonus += 4;
        }
        if (!p.broken && vy > 0 && px > p.x - 8 && px < p.x + p.w + 8 && py + 12 >= p.y && py + 12 <= p.y + 14) {
          if (p.kind === "break") {
            p.broken = true;
            vy = -7.8;
          } else if (p.kind === "spring") {
            vy = -13.5;
          } else {
            vy = -8.8;
          }
        }
      }

      if (py - camY < H * 0.42) {
        camY = py - H * 0.42;
      }
      maxHeight = Math.max(maxHeight, -camY);

      if (py - camY > H + 30) {
        finish();
        return;
      }

      const curScore = Math.floor(maxHeight / 18) + bonus;
      setHud({ score: curScore, left });

      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#120e24";
        ctx.fillRect(0, 0, W, H);
        // Sterne im Hintergrund
        ctx.fillStyle = "rgba(255,255,255,0.12)";
        for (let s = 0; s < 18; s++) {
          ctx.fillRect((s * 53) % W, ((s * 89 - camY * 0.2) % H + H) % H, 2, 2);
        }
        // Plattformen
        for (const p of plats) {
          const sy = p.y - camY;
          if (sy < -20 || sy > H + 20 || p.broken) continue;
          ctx.fillStyle =
            p.kind === "spring" ? "#fbbf24" : p.kind === "move" ? "#38bdf8" : p.kind === "break" ? "#b45309" : "#78e08f";
          ctx.fillRect(p.x, sy, p.w, 10);
          ctx.fillStyle = "rgba(255,255,255,0.35)";
          ctx.fillRect(p.x + 2, sy + 2, p.w - 4, 3);
          if (p.kind === "spring") {
            ctx.fillStyle = "#fff";
            ctx.fillRect(p.x + p.w / 2 - 6, sy - 5, 12, 5);
          }
          if (p.star) {
            ctx.fillStyle = "#fde047";
            ctx.fillRect(p.x + p.w / 2 - 5, sy - 20, 10, 10);
          }
        }
        // Pet-Sprite (Pixel-Kopf)
        const sy = py - camY;
        ctx.fillStyle = "#f6c177";
        ctx.fillRect(px - 11, sy - 11, 22, 22);
        ctx.fillStyle = "#131026";
        ctx.fillRect(px - 6, sy - 4, 4, 4);
        ctx.fillRect(px + 2, sy - 4, 4, 4);
        ctx.fillStyle = "#ff7597";
        ctx.fillRect(px - 3, sy + 3, 6, 3);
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
  }, [seed, onDone]);

  return (
    <div className="stack-sm">
      <div className="reflex-hud">
        <span className="reflex-timer">{hud.left}s</span>
        <span>Höhe &amp; Sterne: <strong>{hud.score}</strong></span>
      </div>
      <div className="xs muted" style={{ textAlign: "center" }}>
        Grün = Fest · Blau = Beweglich · Braun = Bricht · Gold = Sprungfeder!
      </div>
      <canvas ref={canvasRef} width={300} height={360} className="mg-canvas" />
      <div className="mg-btn-row">
        <button
          type="button"
          className="btn secondary mg-big-btn"
          onPointerDown={() => (dirRef.current = -1)}
          onPointerUp={() => (dirRef.current = 0)}
          onPointerLeave={() => (dirRef.current = 0)}
        >
          ← LINKS
        </button>
        <button
          type="button"
          className="btn secondary mg-big-btn"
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
 * 6. CROSSY-PET (+AGI) — Frogger/Crossy-Road mit Straßen, Flüssen & Münzen
 * ========================================================================== */
type Lane = {
  kind: "grass" | "road" | "river";
  speed: number;
  items: { x: number; w: number; color: string }[];
  trees: number[];
  coinCol: number | null;
};

export function CrossyGame({ seed, onDone }: NewGameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const doneRef = useRef(false);
  const moveRef = useRef<(dx: number, dy: number) => void>(() => {});
  const [hud, setHud] = useState({ score: 0, left: 35 });

  useEffect(() => {
    const COLS = 9;
    const CELL = 32;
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
        for (let c = 0; c < COLS; c++) {
          if (r() < 0.26) trees.push(c);
        }
        if (trees.length >= COLS - 1) trees.length = 2;
      } else if (kind === "road") {
        const count = 2 + Math.floor(r() * 2);
        const fast = Math.abs(spd) > 1.3;
        for (let i = 0; i < count; i++) {
          items.push({
            x: (i * (W / count) + r() * 35) % W,
            w: fast ? 34 : 46,
            color: fast ? "#ff7597" : "#fbbf24",
          });
        }
      } else {
        const count = 2 + Math.floor(r() * 2);
        for (let i = 0; i < count; i++) {
          items.push({
            x: (i * (W / count) + r() * 20) % W,
            w: 68 + Math.floor(r() * 24),
            color: "#b45309",
          });
        }
      }
      const coinCol = kind !== "river" && r() < 0.22 ? Math.floor(r() * COLS) : null;
      lanes.push({ kind, speed: spd, items, trees, coinCol });
    }

    let px = Math.floor(COLS / 2) * CELL + CELL / 2;
    let py = 0; // lane index (going up)
    let maxRow = 0;
    let coins = 0;
    const startMs = Date.now();
    let raf = 0;

    const finish = () => {
      if (doneRef.current) return;
      doneRef.current = true;
      onDone(maxRow + coins * 3);
    };

    moveRef.current = (dx: number, dy: number) => {
      if (doneRef.current) return;
      const ny = Math.max(0, Math.min(lanes.length - 1, py + dy));
      const nx = Math.max(CELL / 2, Math.min(W - CELL / 2, px + dx * CELL));
      const col = Math.floor(nx / CELL);
      if (lanes[ny].kind === "grass" && lanes[ny].trees.includes(col)) return;
      px = nx;
      py = ny;
      if (py > maxRow) maxRow = py;
      if (lanes[py].coinCol === col) {
        lanes[py].coinCol = null;
        coins++;
      }
    };

    const tick = () => {
      if (doneRef.current) return;
      const left = Math.max(0, 35 - Math.floor((Date.now() - startMs) / 1000));
      if (left <= 0) {
        finish();
        return;
      }

      for (const l of lanes) {
        if (l.speed === 0) continue;
        for (const it of l.items) {
          it.x += l.speed;
          if (l.speed > 0 && it.x > W + 10) it.x = -it.w - 10;
          if (l.speed < 0 && it.x + it.w < -10) it.x = W + 10;
        }
      }

      const cur = lanes[py];
      if (cur.kind === "road") {
        for (const car of cur.items) {
          if (px + 9 > car.x && px - 9 < car.x + car.w) {
            finish();
            return;
          }
        }
      } else if (cur.kind === "river") {
        let onLog = false;
        for (const log of cur.items) {
          if (px + 6 > log.x && px - 6 < log.x + log.w) {
            onLog = true;
            px += cur.speed;
            break;
          }
        }
        if (!onLog || px < 0 || px > W) {
          finish();
          return;
        }
      }

      setHud({ score: maxRow + coins * 3, left });

      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) {
        const baseRow = Math.max(0, py - 2);
        for (let rIdx = 0; rIdx < ROWS_VIS; rIdx++) {
          const laneIdx = baseRow + rIdx;
          const sy = H - (rIdx + 1) * CELL;
          const l = lanes[laneIdx];
          if (!l) continue;
          ctx.fillStyle = l.kind === "grass" ? "#1e3a2f" : l.kind === "road" ? "#1f1d2e" : "#153657";
          ctx.fillRect(0, sy, W, CELL);
          if (l.kind === "road") {
            ctx.fillStyle = "rgba(255,255,255,0.16)";
            for (let d = 6; d < W; d += 26) ctx.fillRect(d, sy + CELL / 2 - 1, 12, 2);
          }
          for (const tCol of l.trees) {
            ctx.fillStyle = "#15803d";
            ctx.fillRect(tCol * CELL + 5, sy + 4, CELL - 10, CELL - 8);
          }
          for (const it of l.items) {
            ctx.fillStyle = it.color;
            ctx.fillRect(it.x, sy + 5, it.w, CELL - 10);
            ctx.fillStyle = "rgba(255,255,255,0.3)";
            ctx.fillRect(it.x + 3, sy + 7, it.w - 6, 4);
          }
          if (l.coinCol !== null) {
            ctx.fillStyle = "#fde047";
            ctx.fillRect(l.coinCol * CELL + 11, sy + 11, 10, 10);
          }
        }
        // Pet zeichnen
        const petSy = H - (py - baseRow + 1) * CELL + 5;
        ctx.fillStyle = "#f6c177";
        ctx.fillRect(px - 10, petSy, 20, 22);
        ctx.fillStyle = "#131026";
        ctx.fillRect(px - 5, petSy + 6, 3, 3);
        ctx.fillRect(px + 2, petSy + 6, 3, 3);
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
  }, [seed, onDone]);

  return (
    <div className="stack-sm">
      <div className="reflex-hud">
        <span className="reflex-timer">{hud.left}s</span>
        <span>Punkte: <strong>{hud.score}</strong></span>
      </div>
      <canvas ref={canvasRef} width={288} height={320} className="mg-canvas" />
      <div className="crossy-dpad">
        <div />
        <button type="button" className="btn primary mg-big-btn" onClick={() => moveRef.current(0, 1)}>↑ VOR</button>
        <div />
        <button type="button" className="btn secondary mg-big-btn" onClick={() => moveRef.current(-1, 0)}>←</button>
        <button type="button" className="btn secondary mg-big-btn" onClick={() => moveRef.current(0, -1)}>↓</button>
        <button type="button" className="btn secondary mg-big-btn" onClick={() => moveRef.current(1, 0)}>→</button>
      </div>
    </div>
  );
}

/* ============================================================================
 * 7. WARIO-BLITZ (+INT) — 10 schnelle Mikrospiele aus 8 Variationen!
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
  const [mash, setMash] = useState(0);
  const [timeLeft, setTimeLeft] = useState(4200);
  const [banner, setBanner] = useState<string | null>(null);
  const doneRef = useRef(false);
  const scoreRef = useRef(0);
  scoreRef.current = score;

  const roundMs = Math.max(2800, 4200 - round * 140);

  function nextRound(won: boolean) {
    if (doneRef.current) return;
    const gain = won ? 10 : 0;
    const nextScore = scoreRef.current + gain;
    setScore(nextScore);
    setBanner(won ? "RICHTIG! +10" : "ZU LANGSAM / FALSCH!");
    setMash(0);
    if (round + 1 >= tasks.length) {
      doneRef.current = true;
      setTimeout(() => onDone(nextScore), 350);
    } else {
      setTimeout(() => {
        setBanner(null);
        setRound((n) => n + 1);
        setTimeLeft(Math.max(2800, 4200 - (round + 1) * 140));
      }, 320);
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
    <div className="stack-sm">
      <div className="reflex-hud">
        <span className="reflex-timer">
          {round + 1}/{tasks.length}
        </span>
        <span>
          Punkte: <strong>{score}</strong>
        </span>
      </div>

      <div className="wario-timer-bar">
        <div className="wario-timer-fill" style={{ width: `${pct}%` }} />
      </div>

      <div className="wario-stage">
        <div className="wario-prompt">{banner ?? task.prompt}</div>

        {!banner && (task.kind === "max" || task.kind === "min" || task.kind === "math") && (
          <>
            {task.kind === "math" && <div className="wario-big-text">{task.expr}</div>}
            <div className="wario-grid-2">
              {task.choices.map((n, i) => (
                <button key={i} type="button" className="btn secondary mg-big-btn" onClick={() => nextRound(i === task.answer)}>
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
                onClick={() => nextRound(i === task.answer)}
              />
            ))}
          </div>
        )}

        {!banner && task.kind === "odd" && (
          <div className="wario-grid-3">
            {task.icons.map((ic, i) => (
              <button key={i} type="button" className="wario-odd-btn" onClick={() => nextRound(i === task.answer)}>
                <PixelIcon name={ic} size={28} />
              </button>
            ))}
          </div>
        )}

        {!banner && task.kind === "arrow" && (
          <>
            <div className="wario-big-text">{["↑", "→", "↓", "←"][task.dir]}</div>
            <div className="wario-grid-2">
              {["↑ Hoch", "→ Rechts", "↓ Runter", "← Links"].map((lbl, i) => (
                <button key={i} type="button" className="btn secondary mg-big-btn" onClick={() => nextRound(i === task.dir)}>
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
            onClick={() => {
              const nm = mash + 1;
              setMash(nm);
              if (nm >= task.target) nextRound(true);
            }}
          >
            <PixelIcon name="bolt" size={32} />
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
                <button key={i} type="button" className="btn secondary mg-big-btn" onClick={() => nextRound(i === task.colorIdx)}>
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

import { useEffect, useMemo, useRef, useState } from "react";
import { ITEM_EMOJI, RARITY, SPRITE_COLORS } from "../contracts";
import { useItemSpriteData, type Item } from "../hooks";

// ================================================================ Item-Pixel-Art

const spriteCache = new Map<string, React.ReactElement | null>();

/** Accessoire als Pixel-Art (on-chain Sprite, auf den genutzten Bereich zugeschnitten); Fallback: Emoji */
export function ItemSprite({ item, size = 48 }: { item: Item; size?: number }) {
  const { data: sprites } = useItemSpriteData();
  const svg = useMemo(() => {
    if (!sprites) return null;
    // Einmal pro Item und Groesse bauen: in der Walze tauchen staendig neue Kacheln auf
    const key = `${item.id}:${size}`;
    if (!spriteCache.has(key)) spriteCache.set(key, buildSprite(sprites[item.id], size));
    return spriteCache.get(key)!;
  }, [sprites, item.id, size]);
  return (
    <span className="item-sprite" style={{ width: size, height: size }} title={item.name}>
      {svg ?? <span style={{ fontSize: size * 0.6 }}>{ITEM_EMOJI[item.name] ?? "✨"}</span>}
    </span>
  );
}

/** 4-Bit-Sprite (32x32) -> SVG, quadratisch auf den genutzten Bereich zugeschnitten */
function buildSprite(d: Uint8Array | undefined, size: number) {
  if (!d || d.length < 512) return null;
  const px = (i: number) => (i & 1 ? d[i >> 1] & 15 : d[i >> 1] >> 4);
  let x0 = 32,
    y0 = 32,
    x1 = -1,
    y1 = -1;
  for (let i = 0; i < 1024; i++) {
    if (!px(i)) continue;
    const x = i & 31,
      y = i >> 5;
    ((x0 = Math.min(x0, x)), (y0 = Math.min(y0, y)), (x1 = Math.max(x1, x)), (y1 = Math.max(y1, y)));
  }
  if (x1 < 0) return null;
  // quadratisch zuschneiden, damit kleine Items (Fliege, Monokel) gross genug erscheinen
  const side = Math.max(x1 - x0, y1 - y0) + 3;
  const cx = (x0 + x1 + 1) / 2,
    cy = (y0 + y1 + 1) / 2;
  const rects: React.ReactNode[] = [];
  for (let y = 0; y < 32; y++) {
    let x = 0;
    while (x < 32) {
      const v = px(y * 32 + x);
      if (!v) {
        x++;
        continue;
      }
      let w = 1;
      while (x + w < 32 && px(y * 32 + x + w) === v) w++;
      rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={w} height={1} fill={SPRITE_COLORS[v]} />);
      x += w;
    }
  }
  return (
    <svg
      viewBox={`${cx - side / 2} ${cy - side / 2} ${side} ${side}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
    >
      {rects}
    </svg>
  );
}

/** Kachel mit Seltenheits-Rahmen (Walze, Box-Inhalt, Gewinn) */
export function ItemTile({ item, size = 56, label = true }: { item: Item; size?: number; label?: boolean }) {
  const r = RARITY[item.rarity] ?? RARITY[0];
  return (
    <div className={`item-tile rarity-${item.rarity}`} style={{ "--rar": r.color } as React.CSSProperties}>
      <ItemSprite item={item} size={size} />
      {label && <span className="item-tile-name">{item.name}</span>}
    </div>
  );
}

// ================================================================ Konfetti

export function Confetti({ color, count = 36 }: { color: string; count?: number }) {
  const bits = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.4,
        dur: 1.2 + Math.random() * 1.1,
        dx: (Math.random() - 0.5) * 160,
        c: i % 3 === 0 ? "#fff8ee" : i % 3 === 1 ? color : "#ff8fb1",
      })),
    [color, count],
  );
  return (
    <div className="confetti" aria-hidden>
      {bits.map((b, i) => (
        <span
          key={i}
          style={
            {
              left: `${b.left}%`,
              background: b.c,
              animationDelay: `${b.delay}s`,
              animationDuration: `${b.dur}s`,
              "--dx": `${b.dx}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

// ================================================================ Gluecksrad

type Slice = { tier: number; a0: number; a1: number };

/** Jede Seltenheit in mehrere Stuecke geteilt und abwechselnd verteilt -> Rad sieht bunt aus, Flaechen bleiben ehrlich */
function buildSlices(odds: number[]): Slice[] {
  const pieces = [4, 3, 2, 1];
  const order: number[] = [];
  const left = [...pieces];
  while (left.some((n) => n > 0)) {
    for (const t of [0, 1, 0, 2, 0, 1, 3]) if (left[t] > 0 && odds[t] > 0) (order.push(t), left[t]--);
    for (let t = 0; t < 4; t++) if (odds[t] === 0) left[t] = 0;
  }
  const total = odds.reduce((a, b) => a + b, 0) || 1;
  const slices: Slice[] = [];
  let a = 0;
  for (const t of order) {
    const span = (odds[t] / total / pieces[t]) * 360;
    slices.push({ tier: t, a0: a, a1: a + span });
    a += span;
  }
  return slices;
}

const polar = (deg: number, r: number) => {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [100 + r * Math.cos(rad), 100 + r * Math.sin(rad)];
};

/**
 * Gluecksrad: `spinning` = dreht schnell (Transaktion laeuft), `result` gesetzt = bremst auf ein Feld dieser
 * Seltenheit ab und ruft danach `onStop`. Zeiger oben.
 */
export function LuckyWheel({
  odds,
  spinning,
  result,
  onStop,
}: {
  odds: number[];
  spinning: boolean;
  result: number | null;
  onStop?: () => void;
}) {
  const slices = useMemo(() => buildSlices(odds), [odds]);
  const [angle, setAngle] = useState(0);
  const st = useRef({
    angle: 0,
    speed: 0,
    target: null as null | { from: number; to: number; t0: number },
  });
  const stopRef = useRef(onStop);
  stopRef.current = onStop;

  useEffect(() => {
    if (result === null) st.current.target = null;
  }, [result]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const DUR = 4200;
    const MAX = 0.9; // Grad pro ms
    const tick = (now: number) => {
      const s = st.current;
      const dt = Math.min(64, now - last);
      last = now;
      // Ergebnis da: erst auf volle Fahrt kommen (der Reveal-Bot antwortet oft schneller, als das Rad anlaeuft),
      // dann so abbremsen, dass die Anfangsgeschwindigkeit des Bremsens zur aktuellen passt -> kein Ruck
      if (result !== null && !s.target && s.speed >= MAX * 0.95) {
        // Ziel: zufaelliger Punkt (mit Rand) in einem Feld der gewuerfelten Seltenheit
        const cands = slices.filter((x) => x.tier === result);
        const sl = cands[Math.floor(Math.random() * cands.length)] ?? slices[0];
        const m = Math.min(4, (sl.a1 - sl.a0) / 4);
        const at = sl.a0 + m + Math.random() * (sl.a1 - sl.a0 - 2 * m);
        // Ease-out-Quart startet mit 4*Strecke/DUR -> Strecke = Tempo*DUR/4, auf das Zielfeld gerundet
        const base = s.angle + (s.speed * DUR) / 4 - 180;
        const to = base + ((((360 - at - base) % 360) + 360) % 360);
        s.target = { from: s.angle, to, t0: now };
      }
      if (s.target) {
        const p = Math.min(1, (now - s.target.t0) / DUR);
        const e = 1 - Math.pow(1 - p, 4);
        s.angle = s.target.from + (s.target.to - s.target.from) * e;
        setAngle(s.angle);
        if (p >= 1) {
          stopRef.current?.();
          return;
        }
      } else {
        const want = spinning || result !== null ? MAX : 0.04;
        s.speed += (want - s.speed) * Math.min(1, 0.004 * dt); // ~1 s bis volle Fahrt
        s.angle += s.speed * dt;
        setAngle(s.angle);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [spinning, result, slices]);

  return (
    <div className={`wheel ${spinning || (result !== null && st.current.target) ? "wheel-live" : ""}`}>
      <div className="wheel-pointer" aria-hidden>
        ▼
      </div>
      <div className="wheel-disc">
        <svg viewBox="0 0 200 200" className="wheel-svg" style={{ transform: `rotate(${angle}deg)` }}>
          <circle cx="100" cy="100" r="98" fill="#0e0b1b" />
          {slices.map((s, i) => {
            const [x0, y0] = polar(s.a0, 92);
            const [x1, y1] = polar(s.a1, 92);
            const large = s.a1 - s.a0 > 180 ? 1 : 0;
            const mid = (s.a0 + s.a1) / 2;
            const [tx, ty] = polar(mid, 66);
            return (
              <g key={i}>
                <path
                  d={`M100 100 L${x0} ${y0} A92 92 0 ${large} 1 ${x1} ${y1} Z`}
                  fill={RARITY[s.tier].color}
                  stroke="#151226"
                  strokeWidth="2"
                  opacity={i % 2 ? 0.88 : 1}
                />
                {s.a1 - s.a0 > 9 && (
                  <text
                    x={tx}
                    y={ty}
                    fill="#151226"
                    fontSize="9"
                    fontFamily="Silkscreen, monospace"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    transform={`rotate(${mid} ${tx} ${ty})`}
                  >
                    {RARITY[s.tier].name.slice(0, s.a1 - s.a0 > 22 ? 9 : 1)}
                  </text>
                )}
              </g>
            );
          })}
          <circle cx="100" cy="100" r="92" fill="none" stroke="#f6c177" strokeWidth="4" strokeDasharray="4 6" />
          <circle cx="100" cy="100" r="16" fill="#211d38" stroke="#f6c177" strokeWidth="3" />
          <text x="100" y="101" textAnchor="middle" dominantBaseline="middle" fontSize="14">
            🥚
          </text>
        </svg>
      </div>
    </div>
  );
}

/** Legende mit echten Chancen */
export function OddsLegend({ odds }: { odds: number[] }) {
  return (
    <div className="odds-legend">
      {odds.map((o, t) => (
        <span key={t} style={{ "--rar": RARITY[t].color } as React.CSSProperties}>
          <i /> {RARITY[t].name} {(o / 100).toLocaleString("de-CH", { maximumFractionDigits: 1 })} %
        </span>
      ))}
    </div>
  );
}

// ================================================================ Item-Walze (CS-Kisten-Stil)

const TILE = 104; // Kachelbreite inkl. Abstand (px), muss zu .reel-tile passen
const LOOP = 60; // Fuell-Kacheln, die sich endlos wiederholen
const SPEED = { slow: 0.18, fast: 1.15 }; // px pro ms
const STOP_MS = 5200; // Dauer des Abbremsens

/** Zufaelliges Fuell-Item nach Box-Chancen (nur Optik) */
function fillerItem(items: Item[], odds: number[]): Item {
  let r = Math.random() * 10_000;
  let tier = 0;
  while (tier < 3 && r >= odds[tier]) r -= odds[tier++];
  const pool = items.filter((i) => i.rarity === tier);
  const list = pool.length ? pool : items;
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * Walze (CS-Kisten-Stil), eine durchgehende Bewegung per requestAnimationFrame:
 * `speed` slow (bezahlen) / fast (oeffnen); sobald `winner` feststeht, bremst sie aus der aktuellen Geschwindigkeit
 * weich auf das Gewinner-Item unter der Markierung ab und ruft `onStop`. Die Kacheln wiederholen sich endlos,
 * es werden nur die sichtbaren gerendert.
 */
export function ItemReel({
  items,
  odds,
  speed = "slow",
  winner,
  onStop,
}: {
  items: Item[];
  odds: number[];
  speed?: keyof typeof SPEED;
  winner: Item | null;
  onStop?: () => void;
}) {
  // Einmal beim Oeffnen festlegen: Items/Odds werden pro Block neu geladen, die Walze darf sich nicht veraendern
  const [strip] = useState(() => Array.from({ length: LOOP }, () => fillerItem(items, odds)));
  const viewRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  // Nur bei neuer erster Kachel neu rendern (~10x/s), die Bewegung selbst laeuft direkt am DOM
  const [first, setFirst] = useState(-1);
  const [width, setWidth] = useState(600);
  const [landed, setLanded] = useState(false);
  const [winIndex, setWinIndex] = useState<number | null>(null);
  const st = useRef({ x: 0, v: 0, first: -1, stop: null as null | { from: number; to: number; t0: number; dur: number } });
  const stopRef = useRef(onStop);
  stopRef.current = onStop;
  const speedRef = useRef(speed);
  speedRef.current = speed;

  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // Ergebnis da: Ziel so weit voraus legen, dass das Abbremsen genau mit der aktuellen Geschwindigkeit beginnt
  useEffect(() => {
    const s = st.current;
    if (!winner || s.stop) return;
    const v = Math.max(s.v, SPEED.fast * 0.6);
    // easeOutQuart: Startgeschwindigkeit = 4 * Strecke / Dauer -> Strecke passend zur aktuellen Geschwindigkeit
    const index = Math.round((s.x + width / 2 + (v * STOP_MS) / 4) / TILE - 0.5);
    const jitter = (Math.random() - 0.5) * (TILE - 34);
    const to = index * TILE + TILE / 2 - width / 2 + jitter;
    s.stop = { from: s.x, to, t0: performance.now(), dur: (4 * (to - s.x)) / v };
    setWinIndex(index);
  }, [winner, width]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let doneTimer = 0;
    const tick = (now: number) => {
      const s = st.current;
      const dt = Math.min(50, now - last);
      last = now;
      let finished = false;
      if (s.stop) {
        const p = Math.min(1, (now - s.stop.t0) / s.stop.dur);
        s.x = s.stop.from + (s.stop.to - s.stop.from) * (1 - Math.pow(1 - p, 4));
        finished = p >= 1;
      } else {
        s.v += (SPEED[speedRef.current] - s.v) * Math.min(1, dt / 500); // weich beschleunigen
        s.x += s.v * dt;
      }
      if (trackRef.current) trackRef.current.style.transform = `translate3d(${-s.x}px,0,0)`;
      const f = Math.floor(s.x / TILE) - 1;
      if (f !== s.first) {
        s.first = f;
        setFirst(f);
      }
      if (finished) {
        // Gewinner kurz aufleuchten lassen, dann weiter zur Enthuellung
        setLanded(true);
        doneTimer = window.setTimeout(() => stopRef.current?.(), 900);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(doneTimer);
    };
  }, []);

  const count = Math.ceil(width / TILE) + 3;
  const tiles = Array.from({ length: count }, (_, k) => first + k);

  return (
    <div className={`reel ${landed ? "landed" : ""}`} ref={viewRef}>
      <div className="reel-marker" aria-hidden />
      <div className="reel-window">
        <div className="reel-track" ref={trackRef}>
          {tiles.map((i) => {
            const win = i === winIndex && winner;
            const it = win ? winner : strip[((i % LOOP) + LOOP) % LOOP];
            return (
              <div key={i} className={`reel-tile ${win ? "reel-win" : ""}`} style={{ left: i * TILE }}>
                <ItemTile item={it} size={52} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

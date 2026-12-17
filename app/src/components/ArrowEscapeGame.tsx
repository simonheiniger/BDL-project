import { useEffect, useMemo, useRef, useState } from "react";
import { sfx } from "../sfx";
import { ArcadeHud, type NewGameProps } from "./NewMiniGames";
import { PixelIcon } from "./PixelIcons";

type Cell = { r: number; c: number };
type Dir = { dr: number; dc: number };
type Pt = { x: number; y: number };

type Arrow = {
  id: number;
  cells: Cell[]; // cells[0] = tail, cells[last] = head
  dir: Dir;
};

type Board = {
  rows: number;
  cols: number;
  arrows: Arrow[];
};

const DIRS: readonly Dir[] = [
  { dr: -1, dc: 0 }, // UP
  { dr: 1, dc: 0 },  // DOWN
  { dr: 0, dc: -1 }, // LEFT
  { dr: 0, dc: 1 },  // RIGHT
];

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cellKey(r: number, c: number): number {
  return (r << 5) | c;
}

/** Prueft, ob der Ausgangsstrahl eines Pfeils (ab head+dir bis Spielfeldrand) frei ist */
function isArrowFree(arrow: Arrow, occupiedByOthers: Set<number>, rows: number, cols: number): boolean {
  const head = arrow.cells[arrow.cells.length - 1];
  let r = head.r + arrow.dir.dr;
  let c = head.c + arrow.dir.dc;
  while (r >= 0 && r < rows && c >= 0 && c < cols) {
    if (occupiedByOthers.has(cellKey(r, c))) return false;
    r += arrow.dir.dr;
    c += arrow.dir.dc;
  }
  return true;
}

/** Exakte topologische Loesbarkeitspruefung (garantiert 0 Deadlocks / 100% loesbar!) */
function isBoardSolvable(arrows: Arrow[], rows: number, cols: number): boolean {
  const remaining = new Set<number>(arrows.map((a) => a.id));
  const byId = new Map<number, Arrow>(arrows.map((a) => [a.id, a]));

  while (remaining.size > 0) {
    const occ = new Map<number, number>();
    for (const id of remaining) {
      const a = byId.get(id)!;
      for (const cell of a.cells) occ.set(cellKey(cell.r, cell.c), id);
    }

    let removedAny = false;
    for (const id of remaining) {
      const a = byId.get(id)!;
      const head = a.cells[a.cells.length - 1];
      let r = head.r + a.dir.dr;
      let c = head.c + a.dir.dc;
      let blocked = false;
      while (r >= 0 && r < rows && c >= 0 && c < cols) {
        const owner = occ.get(cellKey(r, c));
        if (owner !== undefined && owner !== id) {
          blocked = true;
          break;
        }
        r += a.dir.dr;
        c += a.dir.dc;
      }
      if (!blocked) {
        remaining.delete(id);
        removedAny = true;
      }
    }
    if (!removedAny) return false;
  }
  return true;
}

/** Deterministischer Generator fuer dicht gepackte, lange verwinkelte Pfeile (wie im Original!) */
function generateArrowBoard(seed: string, boardIdx: number): Board {
  const rnd = mulberry32(hashSeed(`${seed}:arrow-escape-v2:${boardIdx}`));
  const rows = boardIdx === 0 ? 7 : boardIdx === 1 ? 8 : boardIdx === 2 ? 9 : 10;
  const cols = boardIdx === 0 ? 6 : boardIdx === 1 ? 7 : boardIdx === 2 ? 8 : 8;
  const maxArrows = boardIdx === 0 ? 14 : boardIdx === 1 ? 18 : boardIdx === 2 ? 23 : 28;

  const occupied = new Set<number>();
  const arrows: Arrow[] = [];
  let nextId = 1;

  // Zwei Durchgaenge: erst lange, verwinkelte Pfeile (4..9), dann kuerzere (2..4) fuer dichte Fuellung
  for (let pass = 0; pass < 2; pass++) {
    const attempts = pass === 0 ? 260 : 220;
    for (let att = 0; att < attempts && arrows.length < maxArrows; att++) {
      const startR = Math.floor(rnd() * rows);
      const startC = Math.floor(rnd() * cols);
      if (occupied.has(cellKey(startR, startC))) continue;

      const targetLen =
        pass === 0
          ? 4 + Math.floor(rnd() * (boardIdx === 0 ? 4 : 6))
          : 2 + Math.floor(rnd() * 3);
      const path: Cell[] = [{ r: startR, c: startC }];
      const pathSet = new Set<number>([cellKey(startR, startC)]);
      let lastDir: Dir | null = null;

      for (let step = 1; step < targetLen; step++) {
        const cur = path[path.length - 1];
        const candidates: Dir[] = [];
        for (const d of DIRS) {
          const nr = cur.r + d.dr;
          const nc = cur.c + d.dc;
          if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
          const k = cellKey(nr, nc);
          if (occupied.has(k) || pathSet.has(k)) continue;
          candidates.push(d);
        }
        if (candidates.length === 0) break;

        let chosen: Dir;
        if (lastDir && candidates.length > 1 && rnd() < 0.58) {
          const turns = candidates.filter((d) => d.dr !== lastDir!.dr || d.dc !== lastDir!.dc);
          chosen = turns.length > 0 ? turns[Math.floor(rnd() * turns.length)] : candidates[Math.floor(rnd() * candidates.length)];
        } else {
          chosen = candidates[Math.floor(rnd() * candidates.length)];
        }
        lastDir = chosen;
        const nxt = { r: cur.r + chosen.dr, c: cur.c + chosen.dc };
        path.push(nxt);
        pathSet.add(cellKey(nxt.r, nxt.c));
      }

      if (path.length < 2) continue;

      const head = path[path.length - 1];
      const prev = path[path.length - 2];
      const dir: Dir = { dr: head.r - prev.r, dc: head.c - prev.c };

      // Eigen-Kollision ausschliessen
      let selfHit = false;
      let rr = head.r + dir.dr;
      let cc = head.c + dir.dc;
      while (rr >= 0 && rr < rows && cc >= 0 && cc < cols) {
        if (pathSet.has(cellKey(rr, cc))) {
          selfHit = true;
          break;
        }
        rr += dir.dr;
        cc += dir.dc;
      }
      if (selfHit) continue;

      const candidate: Arrow = { id: nextId, cells: path, dir };
      const nextArrows = [...arrows, candidate];
      if (!isBoardSolvable(nextArrows, rows, cols)) continue;

      arrows.push(candidate);
      nextId++;
      for (const cell of path) occupied.add(cellKey(cell.r, cell.c));
    }
  }

  if (arrows.length < 3) {
    return {
      rows: 5,
      cols: 5,
      arrows: [
        { id: 1, cells: [{ r: 0, c: 2 }, { r: 0, c: 1 }, { r: 0, c: 0 }], dir: { dr: 0, dc: -1 } },
        { id: 2, cells: [{ r: 3, c: 1 }, { r: 2, c: 1 }, { r: 1, c: 1 }], dir: { dr: -1, dc: 0 } },
        { id: 3, cells: [{ r: 3, c: 2 }, { r: 3, c: 3 }, { r: 3, c: 4 }], dir: { dr: 0, dc: 1 } },
      ],
    };
  }

  return { rows, cols, arrows };
}

type FlyingArrow = {
  arrow: Arrow;
  startMs: number;
  durMs: number;
  exitDist: number;
};

type BumpAnim = {
  id: number;
  startMs: number;
  durMs: number;
};

const GAME_SEC = 60;
const CELL_PX = 34;
const PAD_PX = 20;

function cellCenter(cell: Cell): Pt {
  return {
    x: PAD_PX + cell.c * CELL_PX + CELL_PX / 2,
    y: PAD_PX + cell.r * CELL_PX + CELL_PX / 2,
  };
}

/**
 * Schneidet ein Fenster [sStart, sEnd] aus einer Polyline (Schlangen-Gleit-Animation entlang aller Kurven!).
 * Liefert die sichtbaren Punkte + die Position und Richtung der Pfeilspitze am vorderen Ende.
 */
function slicePolyline(
  track: Pt[],
  sStart: number,
  sEnd: number,
): { pts: Pt[]; head: Pt; dir: { dx: number; dy: number } } {
  // Kumulierte Segmentlaengen berechnen
  const cum: number[] = [0];
  for (let i = 1; i < track.length; i++) {
    const seg = Math.hypot(track[i].x - track[i - 1].x, track[i].y - track[i - 1].y);
    cum.push(cum[i - 1] + seg);
  }
  const totalLen = cum[cum.length - 1];
  const a = Math.max(0, Math.min(totalLen, sStart));
  const b = Math.max(a, Math.min(totalLen, sEnd));

  function pointAt(dist: number): { pt: Pt; segIdx: number } {
    for (let i = 1; i < cum.length; i++) {
      if (dist <= cum[i] || i === cum.length - 1) {
        const segLen = cum[i] - cum[i - 1] || 1;
        const frac = Math.max(0, Math.min(1, (dist - cum[i - 1]) / segLen));
        return {
          pt: {
            x: track[i - 1].x + (track[i].x - track[i - 1].x) * frac,
            y: track[i - 1].y + (track[i].y - track[i - 1].y) * frac,
          },
          segIdx: i,
        };
      }
    }
    return { pt: track[track.length - 1], segIdx: track.length - 1 };
  }

  const startInfo = pointAt(a);
  const endInfo = pointAt(b);
  const pts: Pt[] = [startInfo.pt];
  for (let i = startInfo.segIdx; i < endInfo.segIdx; i++) {
    pts.push(track[i]);
  }
  pts.push(endInfo.pt);

  // Tangentenrichtung am Kopf
  const prevPt = track[endInfo.segIdx - 1];
  const nextPt = track[endInfo.segIdx];
  const segL = Math.hypot(nextPt.x - prevPt.x, nextPt.y - prevPt.y) || 1;
  return {
    pts,
    head: endInfo.pt,
    dir: { dx: (nextPt.x - prevPt.x) / segL, dy: (nextPt.y - prevPt.y) / segL },
  };
}

function ptsToPathD(pts: Pt[]): string {
  return pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
}

function headPointsFromDir(head: Pt, dx: number, dy: number): string {
  const tipX = head.x + dx * 9.5;
  const tipY = head.y + dy * 9.5;
  const baseX = head.x - dx * 2.5;
  const baseY = head.y - dy * 2.5;
  const perpX = -dy * 6.8;
  const perpY = dx * 6.8;
  return `${tipX.toFixed(1)},${tipY.toFixed(1)} ${(baseX + perpX).toFixed(1)},${(baseY + perpY).toFixed(1)} ${(baseX - perpX).toFixed(1)},${(baseY - perpY).toFixed(1)}`;
}

/** Baut die durchgehende Bahn (Koerper + gerade Ausfahrts-Strecke bis ausserhalb des Boards) */
function buildArrowTrack(arrow: Arrow, extraDist: number): { track: Pt[]; bodyLen: number } {
  const pts = arrow.cells.map(cellCenter);
  const last = pts[pts.length - 1];
  const bodyLen = (arrow.cells.length - 1) * CELL_PX;
  pts.push({
    x: last.x + arrow.dir.dc * extraDist,
    y: last.y + arrow.dir.dr * extraDist,
  });
  return { track: pts, bodyLen };
}

/** Kuerzester Abstand von Punkt (px, py) zum Liniensegment (ax, ay)-(bx, by) */
function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  if (len2 <= 0.0001) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2));
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}

/** Kuerzester Abstand von Punkt (px, py) zu einem aktiven Pfeil in SVG-Koordinaten */
function distToArrow(px: number, py: number, arrow: Arrow): number {
  const pts = arrow.cells.map(cellCenter);
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(px - pts[i].x, py - pts[i].y);
    if (d < best) best = d;
    if (i > 0) {
      const sd = distToSegment(px, py, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
      if (sd < best) best = sd;
    }
  }
  return best;
}

export function ArrowEscapeGame({ seed, onDone }: NewGameProps) {
  const [boardIdx, setBoardIdx] = useState(0);
  const board = useMemo(() => generateArrowBoard(seed, boardIdx), [seed, boardIdx]);

  const [removedIds, setRemovedIds] = useState<Set<number>>(() => new Set());
  const [flying, setFlying] = useState<FlyingArrow[]>([]);
  const [bump, setBump] = useState<BumpAnim | null>(null);
  const [lives, setLives] = useState(3);
  const [score, setScore] = useState(0);
  const [left, setLeft] = useState(GAME_SEC);
  const [banner, setBanner] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => performance.now());

  const scoreRef = useRef(0);
  const doneRef = useRef(false);
  scoreRef.current = score;

  useEffect(() => {
    setRemovedIds(new Set());
    setFlying([]);
    setBump(null);
  }, [boardIdx]);

  useEffect(() => {
    const t = window.setInterval(() => setLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if ((left > 0 && lives > 0) || doneRef.current) return;
    doneRef.current = true;
    const t = window.setTimeout(() => onDone(scoreRef.current), 350);
    return () => window.clearTimeout(t);
  }, [left, lives, onDone]);

  // 60fps Animations-Loop fuer herausgleitende Schlangen-Pfeile & Abprall-Feedback
  const animating = flying.length > 0 || bump !== null;
  useEffect(() => {
    if (!animating) return;
    let raf = 0;
    const tick = (t: number) => {
      setNowMs(t);
      setFlying((prev) => prev.filter((f) => t - f.startMs < f.durMs));
      setBump((prev) => (prev && t - prev.startMs < prev.durMs ? prev : null));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [animating]);

  const activeArrows = useMemo(
    () => board.arrows.filter((a) => !removedIds.has(a.id)),
    [board.arrows, removedIds],
  );

  function tapArrow(arrow: Arrow) {
    if (doneRef.current || left <= 0 || lives <= 0) return;
    if (removedIds.has(arrow.id)) return;

    const occ = new Set<number>();
    for (const other of activeArrows) {
      if (other.id === arrow.id) continue;
      for (const cell of other.cells) occ.add(cellKey(cell.r, cell.c));
    }

    if (isArrowFree(arrow, occ, board.rows, board.cols)) {
      sfx.coin();
      const nextRemoved = new Set(removedIds);
      nextRemoved.add(arrow.id);
      setRemovedIds(nextRemoved);

      // Abstand bis komplett aus dem sichtbaren Bereich (Koerperlaenge + Strecke zum Rand)
      const head = arrow.cells[arrow.cells.length - 1];
      const stepsToEdge =
        arrow.dir.dc === 1
          ? board.cols - head.c
          : arrow.dir.dc === -1
            ? head.c + 1
            : arrow.dir.dr === 1
              ? board.rows - head.r
              : head.r + 1;
      const bodyLen = (arrow.cells.length - 1) * CELL_PX;
      const exitDist = stepsToEdge * CELL_PX + bodyLen + PAD_PX + 24;
      const durMs = Math.min(440, Math.max(240, 170 + exitDist * 0.45));

      setFlying((prev) => [
        ...prev,
        { arrow, startMs: performance.now(), durMs, exitDist },
      ]);

      const remainingAfter = board.arrows.length - nextRemoved.size;
      if (remainingAfter === 0) {
        const clearBonus = 120 + boardIdx * 30;
        setScore((s) => s + 25 + clearBonus);
        setLives((lv) => Math.min(3, lv + 1));
        sfx.win();
        setBanner(`LEVEL ${boardIdx + 1} GESCHAFFT! +${clearBonus}`);
        window.setTimeout(() => {
          setBanner(null);
          setBoardIdx((idx) => idx + 1);
        }, 680);
      } else {
        setScore((s) => s + 25);
      }
    } else {
      sfx.miss();
      setBump({ id: arrow.id, startMs: performance.now(), durMs: 280 });
      setLives((lv) => Math.max(0, lv - 1));
    }
  }

  const svgW = PAD_PX * 2 + board.cols * CELL_PX;
  const svgH = PAD_PX * 2 + board.rows * CELL_PX;

  /**
   * Zuverlaessiges Touch- & Maus-Hit-Testing ueber das gesamte Spielfeld:
   * 1) Exakte Grid-Zelle unter dem Finger pruefen (immer 100 % praezise, keine SVG-Ueberlappung)
   * 2) Falls knapp daneben / auf freier Zelle: naechsten Pfeil im grosszuegigen Fangradius waehlen
   */
  function handleBoardPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (doneRef.current || left <= 0 || lives <= 0) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();

    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const sx = ((e.clientX - rect.left) / rect.width) * svgW;
    const sy = ((e.clientY - rect.top) / rect.height) * svgH;

    // 1) Direkter Treffer in einer Grid-Zelle
    const col = Math.floor((sx - PAD_PX) / CELL_PX);
    const row = Math.floor((sy - PAD_PX) / CELL_PX);
    if (row >= 0 && row < board.rows && col >= 0 && col < board.cols) {
      for (const a of activeArrows) {
        if (a.cells.some((c) => c.r === row && c.c === col)) {
          tapArrow(a);
          return;
        }
      }
    }

    // 2) Naechstgelegener Pfeil per Segment-Abstand (fuer schnelles Tippen am Handy)
    let bestArrow: Arrow | null = null;
    let bestDist = CELL_PX * 0.9;
    for (const a of activeArrows) {
      const d = distToArrow(sx, sy, a);
      if (d < bestDist) {
        bestDist = d;
        bestArrow = a;
      }
    }
    if (bestArrow) tapArrow(bestArrow);
  }

  return (
    <div className="arc-cabinet arrow-cabinet">
      <ArcadeHud
        title={`PFEIL-FLUCHT · LV ${boardIdx + 1}`}
        timer={`${left}s`}
        score={score}
        extra={`${activeArrows.length} ÜBRIG`}
      />

      {/* 3 Pixel-Herzen oben (wie im Original!) */}
      <div className="arrow-hearts-bar" aria-label={`${lives} von 3 Leben`}>
        {Array.from({ length: 3 }, (_, i) => (
          <span key={i} className={`arrow-heart ${i < lives ? "alive" : "lost"}`}>
            <PixelIcon name="heart" size={18} />
          </span>
        ))}
      </div>

      <div className="arrow-stage arc-screen">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="arrow-svg"
          style={{ touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }}
          role="application"
          aria-label="Pfeil-Flucht Spielfeld"
          onPointerDown={handleBoardPointerDown}
        >
          <defs>
            <clipPath id="arrow-board-clip">
              <rect x={0} y={0} width={svgW} height={svgH} rx={8} />
            </clipPath>
          </defs>

          <g clipPath="url(#arrow-board-clip)">
            {/* Schlangen-Gleit-Animation entlang der eigenen Kurven-Bahn! */}
            {flying.map((f) => {
              const t = Math.min(1, Math.max(0, (nowMs - f.startMs) / f.durMs));
              // Sanfte Beschleunigung beim Herausgleiten
              const ease = t < 0.25 ? t * t * 2 : 0.125 + (t - 0.25) * 1.167;
              const { track, bodyLen } = buildArrowTrack(f.arrow, f.exitDist + 40);
              const offset = f.exitDist * Math.min(1, ease);
              const sliced = slicePolyline(track, offset, offset + bodyLen);
              const dStr = ptsToPathD(sliced.pts);
              return (
                <g key={`fly-${f.arrow.id}-${f.startMs}`} pointerEvents="none">
                  <path
                    d={dStr}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth={4.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polygon
                    points={headPointsFromDir(sliced.head, sliced.dir.dx, sliced.dir.dy)}
                    fill="#38bdf8"
                  />
                </g>
              );
            })}

            {/* Aktive Pfeile im klaren, dicht gepackten Original-Look */}
            {activeArrows.map((arrow) => {
              const isBumping = bump?.id === arrow.id;
              let bumpOffset = 0;
              if (isBumping && bump) {
                const bt = Math.min(1, Math.max(0, (nowMs - bump.startMs) / bump.durMs));
                // Kurzer Vorwaerts-Stoss gegen das Hindernis & elastisch zurueck
                bumpOffset = Math.sin(bt * Math.PI) * 9;
              }
              const { track, bodyLen } = buildArrowTrack(arrow, 20);
              const sliced = slicePolyline(track, bumpOffset, bumpOffset + bodyLen);
              const dStr = ptsToPathD(sliced.pts);
              const strokeCol = isBumping ? "#ef4444" : "#e2e8f0";

              return (
                <g
                  key={arrow.id}
                  className="arrow-piece"
                  pointerEvents="none"
                >
                  {/* Scharfe, aufgeraeumte Pfeil-Linie */}
                  <path
                    d={dStr}
                    fill="none"
                    stroke={strokeCol}
                    strokeWidth={4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polygon
                    points={headPointsFromDir(sliced.head, sliced.dir.dx, sliced.dir.dy)}
                    fill={strokeCol}
                  />
                </g>
              );
            })}
          </g>
        </svg>

        {banner && <div className="hexflow-banner">{banner}</div>}
      </div>

      <div className="xs muted" style={{ textAlign: "center", paddingTop: 2 }}>
        Tippe Pfeile mit freiem Weg an – sie schlängeln sich aus dem Feld! Blockierte Pfeile kosten 1 Herz.
      </div>
    </div>
  );
}

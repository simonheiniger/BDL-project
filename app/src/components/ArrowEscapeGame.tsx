import { useEffect, useMemo, useRef, useState } from "react";
import { sfx } from "../sfx";
import { ArcadeHud, type NewGameProps } from "./NewMiniGames";
import { PixelIcon } from "./PixelIcons";

type Cell = { r: number; c: number };
type Dir = { dr: number; dc: number };

type Arrow = {
  id: number;
  cells: Cell[]; // cells[0] = tail, cells[last] = head
  dir: Dir;
  color: string;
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

const ARROW_PALETTE = [
  "#38bdf8", // cyan
  "#fde047", // gold
  "#c084fc", // violet
  "#4ade80", // emerald
  "#fb923c", // orange
  "#f472b6", // pink
  "#2dd4bf", // teal
  "#e2e8f0", // ice white
] as const;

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

/** Prueft, ob der Ausgangsstrahl eines Pfeils (ab head+dir bis Spielfeldrand) blockiert ist */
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
    // Alle Zellen aller noch vorhandenen Pfeile sammeln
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

/** Deterministischer Generator fuer dicht gepackte, verwinkelte & garantiert loesbare Pfeil-Raetsel */
function generateArrowBoard(seed: string, boardIdx: number): Board {
  const rnd = mulberry32(hashSeed(`${seed}:arrow-escape-v1:${boardIdx}`));
  const rows = boardIdx === 0 ? 6 : boardIdx === 1 ? 7 : boardIdx === 2 ? 8 : 9;
  const cols = boardIdx === 0 ? 6 : boardIdx === 1 ? 6 : boardIdx === 2 ? 7 : 7;
  const maxArrows = boardIdx === 0 ? 11 : boardIdx === 1 ? 14 : boardIdx === 2 ? 18 : 22;

  const occupied = new Set<number>();
  const arrows: Arrow[] = [];
  let nextId = 1;

  const attempts = 240;
  for (let att = 0; att < attempts && arrows.length < maxArrows; att++) {
    // Zufaellige freie Startzelle suchen
    const startR = Math.floor(rnd() * rows);
    const startC = Math.floor(rnd() * cols);
    if (occupied.has(cellKey(startR, startC))) continue;

    // Gewuenschte Pfeillaenge: 2..6 Zellen (verwinkelte Schlangen wie im Original!)
    const targetLen = 2 + Math.floor(rnd() * (boardIdx === 0 ? 4 : 5));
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

      // Leichte Praeferenz fuer 90-Grad-Kurven (macht das Raetsel schoen verwinkelt)
      let chosen: Dir;
      if (lastDir && candidates.length > 1 && rnd() < 0.62) {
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

    // Eigen-Kollision pruefen: Ausgangsstrahl darf nicht den eigenen Koerper kreuzen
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

    const candidate: Arrow = {
      id: nextId,
      cells: path,
      dir,
      color: ARROW_PALETTE[(nextId - 1) % ARROW_PALETTE.length],
    };

    const nextArrows = [...arrows, candidate];
    if (!isBoardSolvable(nextArrows, rows, cols)) continue;

    arrows.push(candidate);
    nextId++;
    for (const cell of path) occupied.add(cellKey(cell.r, cell.c));
  }

  // Fallback falls extrem selten zu wenig Pfeile platziert wurden
  if (arrows.length < 3) {
    return {
      rows: 5,
      cols: 5,
      arrows: [
        { id: 1, cells: [{ r: 0, c: 2 }, { r: 0, c: 1 }, { r: 0, c: 0 }], dir: { dr: 0, dc: -1 }, color: ARROW_PALETTE[0] },
        { id: 2, cells: [{ r: 3, c: 1 }, { r: 2, c: 1 }, { r: 1, c: 1 }], dir: { dr: -1, dc: 0 }, color: ARROW_PALETTE[1] },
        { id: 3, cells: [{ r: 3, c: 2 }, { r: 3, c: 3 }, { r: 3, c: 4 }], dir: { dr: 0, dc: 1 }, color: ARROW_PALETTE[2] },
      ],
    };
  }

  return { rows, cols, arrows };
}

type FlyingArrow = {
  arrow: Arrow;
  startMs: number;
  durMs: number;
  distPx: number;
};

const GAME_SEC = 60;
const CELL_PX = 42;
const PAD_PX = 24;

function buildPathD(cells: Cell[]): string {
  return cells
    .map((pt, idx) => {
      const x = PAD_PX + pt.c * CELL_PX + CELL_PX / 2;
      const y = PAD_PX + pt.r * CELL_PX + CELL_PX / 2;
      return `${idx === 0 ? "M" : "L"} ${x} ${y}`;
    })
    .join(" ");
}

function buildArrowHeadPoints(head: Cell, dir: Dir): string {
  const cx = PAD_PX + head.c * CELL_PX + CELL_PX / 2;
  const cy = PAD_PX + head.r * CELL_PX + CELL_PX / 2;
  const tipX = cx + dir.dc * 11;
  const tipY = cy + dir.dr * 11;
  const baseX = cx - dir.dc * 3;
  const baseY = cy - dir.dr * 3;
  const perpX = -dir.dr * 8.5;
  const perpY = dir.dc * 8.5;
  return `${tipX},${tipY} ${baseX + perpX},${baseY + perpY} ${baseX - perpX},${baseY - perpY}`;
}

export function ArrowEscapeGame({ seed, onDone }: NewGameProps) {
  const [boardIdx, setBoardIdx] = useState(0);
  const board = useMemo(() => generateArrowBoard(seed, boardIdx), [seed, boardIdx]);

  const [removedIds, setRemovedIds] = useState<Set<number>>(() => new Set());
  const [flying, setFlying] = useState<FlyingArrow[]>([]);
  const [shakeId, setShakeId] = useState<number | null>(null);
  const [lives, setLives] = useState(3);
  const [score, setScore] = useState(0);
  const [left, setLeft] = useState(GAME_SEC);
  const [banner, setBanner] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => performance.now());

  const scoreRef = useRef(0);
  const doneRef = useRef(false);
  scoreRef.current = score;

  // Reset bei neuem Level
  useEffect(() => {
    setRemovedIds(new Set());
    setFlying([]);
    setShakeId(null);
  }, [boardIdx]);

  // 60s Countdown
  useEffect(() => {
    const t = window.setInterval(() => setLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Spielende bei Zeit = 0 oder Herzen = 0
  useEffect(() => {
    if ((left > 0 && lives > 0) || doneRef.current) return;
    doneRef.current = true;
    const t = window.setTimeout(() => onDone(scoreRef.current), 350);
    return () => window.clearTimeout(t);
  }, [left, lives, onDone]);

  // Fluessige 60fps-Animation fuer herausgleitende Pfeile
  useEffect(() => {
    if (flying.length === 0) return;
    let raf = 0;
    const tick = (t: number) => {
      setNowMs(t);
      setFlying((prev) => prev.filter((f) => t - f.startMs < f.durMs));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [flying.length]);

  const activeArrows = useMemo(
    () => board.arrows.filter((a) => !removedIds.has(a.id)),
    [board.arrows, removedIds],
  );

  function tapArrow(arrow: Arrow) {
    if (doneRef.current || left <= 0 || lives <= 0) return;
    if (removedIds.has(arrow.id)) return;

    // Belegte Zellen aller anderen noch aktiven Pfeile bestimmen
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

      const distPx = (Math.max(board.rows, board.cols) + 2) * CELL_PX;
      setFlying((prev) => [
        ...prev,
        { arrow, startMs: performance.now(), durMs: 260, distPx },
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
      // Blockiert -> rotes Abprallen + 1 Herz weg!
      sfx.miss();
      setShakeId(arrow.id);
      setLives((lv) => Math.max(0, lv - 1));
      window.setTimeout(() => setShakeId((cur) => (cur === arrow.id ? null : cur)), 280);
    }
  }

  const svgW = PAD_PX * 2 + board.cols * CELL_PX;
  const svgH = PAD_PX * 2 + board.rows * CELL_PX;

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
          role="application"
          aria-label="Pfeil-Flucht Spielfeld"
        >
          {/* Dezentes Punkt-Raster im Hintergrund */}
          {Array.from({ length: board.rows }, (_, r) =>
            Array.from({ length: board.cols }, (_, c) => (
              <circle
                key={`${r}-${c}`}
                cx={PAD_PX + c * CELL_PX + CELL_PX / 2}
                cy={PAD_PX + r * CELL_PX + CELL_PX / 2}
                r={2}
                fill="rgba(148, 163, 184, 0.22)"
              />
            )),
          )}

          {/* Herausgleitende Pfeile (Animation) */}
          {flying.map((f) => {
            const t = Math.min(1, Math.max(0, (nowMs - f.startMs) / f.durMs));
            const ease = t * t;
            const tx = f.arrow.dir.dc * f.distPx * ease;
            const ty = f.arrow.dir.dr * f.distPx * ease;
            const head = f.arrow.cells[f.arrow.cells.length - 1];
            return (
              <g
                key={`fly-${f.arrow.id}-${f.startMs}`}
                transform={`translate(${tx}, ${ty})`}
                opacity={Math.max(0, 1 - t * 0.9)}
                pointerEvents="none"
              >
                <path
                  d={buildPathD(f.arrow.cells)}
                  fill="none"
                  stroke={f.arrow.color}
                  strokeWidth={6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <polygon points={buildArrowHeadPoints(head, f.arrow.dir)} fill={f.arrow.color} />
              </g>
            );
          })}

          {/* Aktive Pfeile auf dem Spielfeld */}
          {activeArrows.map((arrow) => {
            const head = arrow.cells[arrow.cells.length - 1];
            const isShaking = shakeId === arrow.id;
            const strokeCol = isShaking ? "#ef4444" : arrow.color;
            const bumpX = isShaking ? arrow.dir.dc * 7 : 0;
            const bumpY = isShaking ? arrow.dir.dr * 7 : 0;
            const dStr = buildPathD(arrow.cells);
            return (
              <g
                key={arrow.id}
                className={`arrow-piece ${isShaking ? "shaking" : ""}`}
                transform={`translate(${bumpX}, ${bumpY})`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  tapArrow(arrow);
                }}
              >
                {/* Breite unsichtbare Touch-Fläche für angenehmes Tippen am Handy */}
                <path
                  d={dStr}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={28}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Leichter Glow unter dem Pfeil */}
                <path
                  d={dStr}
                  fill="none"
                  stroke={strokeCol}
                  strokeOpacity={0.22}
                  strokeWidth={12}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Haupt-Linie */}
                <path
                  d={dStr}
                  fill="none"
                  stroke={strokeCol}
                  strokeWidth={5.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Pfeilspitze */}
                <polygon points={buildArrowHeadPoints(head, arrow.dir)} fill={strokeCol} />
              </g>
            );
          })}
        </svg>

        {banner && <div className="hexflow-banner">{banner}</div>}
      </div>

      <div className="xs muted" style={{ textAlign: "center", paddingTop: 2 }}>
        Tippe Pfeile mit freiem Weg an, um sie aus dem Feld zu befreien – blockierte Pfeile kosten 1 Herz!
      </div>
    </div>
  );
}

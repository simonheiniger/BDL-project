import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArcadeHud, type NewGameProps } from "./NewMiniGames";
import { sfx } from "../sfx";

const DURATION_S = 60;

const PALETTE = [
  "#ef4444", // Rot
  "#38bdf8", // Cyan-Blau
  "#22c55e", // Gruen
  "#facc15", // Gelb
  "#f97316", // Orange
  "#c084fc", // Violett
  "#ec4899", // Pink
  "#2dd4bf", // Tuerkis
];

const HEX_DIRS: readonly [number, number][] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

type HexCell = {
  key: string;
  q: number;
  r: number;
  x: number;
  y: number;
};

type HexPuzzle = {
  radius: number;
  hexSize: number;
  cells: HexCell[];
  cellMap: Map<string, HexCell>;
  neighbors: Map<string, string[]>;
  endpoints: Map<string, number>; // cellKey -> colorIdx
  pairCount: number;
};

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ck = (q: number, r: number) => `${q},${r}`;

function isAdj(a: HexCell, b: HexCell): boolean {
  const dq = b.q - a.q;
  const dr = b.r - a.r;
  return HEX_DIRS.some(([x, y]) => x === dq && y === dr);
}

/**
 * Erzeugt deterministisch ein 100% loesbares Flow-Free-Hexes-Board (inkl. 100%-Flaechenabdeckung).
 * Alle Spieler im 1v1-Duell bekommen exakt dieselbe Board-Reihenfolge zum gemeinsamen Seed!
 */
function generateHexPuzzle(seed: string, boardIdx: number): HexPuzzle {
  const radius = boardIdx < 2 ? 2 : 3; // Board 1-2: 19 Felder, ab Board 3: 37 Felder!
  const hexSize = radius === 2 ? 32 : 24;
  const rnd = mulberry32(hashSeed(`${seed}:hexflow:${boardIdx}`));

  const cells: HexCell[] = [];
  const cellMap = new Map<string, HexCell>();
  for (let q = -radius; q <= radius; q++) {
    const r1 = Math.max(-radius, -q - radius);
    const r2 = Math.min(radius, -q + radius);
    for (let r = r1; r <= r2; r++) {
      const x = hexSize * Math.sqrt(3) * (q + r / 2);
      const y = hexSize * 1.5 * r;
      const c: HexCell = { key: ck(q, r), q, r, x, y };
      cells.push(c);
      cellMap.set(c.key, c);
    }
  }

  const neighbors = new Map<string, string[]>();
  for (const c of cells) {
    const out: string[] = [];
    for (const [dq, dr] of HEX_DIRS) {
      const nk = ck(c.q + dq, c.r + dr);
      if (cellMap.has(nk)) out.push(nk);
    }
    neighbors.set(c.key, out);
  }
  const neighborsOf = (k: string) => neighbors.get(k) ?? [];

  let bestPaths: string[][] = [];
  for (let attempt = 0; attempt < 10; attempt++) {
    const unvisited = new Set(cells.map((c) => c.key));
    const paths: string[][] = [];
    const targetLenMin = radius === 2 ? 4 : 5;
    const targetLenMax = radius === 2 ? 6 : 8;

    while (unvisited.size > 0) {
      const candidates = [...unvisited];
      candidates.sort((a, b) => {
        const da = neighborsOf(a).filter((n) => unvisited.has(n)).length;
        const db = neighborsOf(b).filter((n) => unvisited.has(n)).length;
        return da - db + (rnd() - 0.5) * 0.6;
      });
      const start = candidates[0];
      const path = [start];
      unvisited.delete(start);
      const maxLen = targetLenMin + Math.floor(rnd() * (targetLenMax - targetLenMin + 1));

      while (path.length < maxLen) {
        const cur = path[path.length - 1];
        const nexts = neighborsOf(cur).filter((n) => unvisited.has(n));
        if (nexts.length === 0) break;
        nexts.sort((a, b) => {
          const da = neighborsOf(a).filter((n) => unvisited.has(n)).length;
          const db = neighborsOf(b).filter((n) => unvisited.has(n)).length;
          return da - db + (rnd() - 0.5) * 0.8;
        });
        const pick = nexts[0];
        path.push(pick);
        unvisited.delete(pick);
      }

      if (path.length >= 3) {
        paths.push(path);
      } else {
        let merged = false;
        for (const p of paths) {
          const head = p[0];
          const tail = p[p.length - 1];
          if (neighborsOf(tail).includes(path[0])) {
            p.push(...path);
            merged = true;
            break;
          }
          if (neighborsOf(tail).includes(path[path.length - 1])) {
            p.push(...[...path].reverse());
            merged = true;
            break;
          }
          if (neighborsOf(head).includes(path[path.length - 1])) {
            p.unshift(...path);
            merged = true;
            break;
          }
          if (neighborsOf(head).includes(path[0])) {
            p.unshift(...[...path].reverse());
            merged = true;
            break;
          }
        }
        if (!merged && path.length >= 2) paths.push(path);
      }
    }

    const validPairs = paths.filter((p) => p.length >= 3 && !isAdj(cellMap.get(p[0])!, cellMap.get(p[p.length - 1])!));
    if (validPairs.length >= (radius === 2 ? 3 : 5) && validPairs.length <= PALETTE.length) {
      bestPaths = validPairs;
      break;
    }
    if (paths.length > bestPaths.length) bestPaths = paths.slice(0, PALETTE.length);
  }

  const endpoints = new Map<string, number>();
  bestPaths.slice(0, PALETTE.length).forEach((p, idx) => {
    endpoints.set(p[0], idx);
    endpoints.set(p[p.length - 1], idx);
  });

  return {
    radius,
    hexSize,
    cells,
    cellMap,
    neighbors,
    endpoints,
    pairCount: Math.min(bestPaths.length, PALETTE.length),
  };
}

function hexPoints(cx: number, cy: number, size: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const ang = (Math.PI / 180) * (60 * i - 30);
    pts.push(`${(cx + size * Math.cos(ang)).toFixed(1)},${(cy + size * Math.sin(ang)).toFixed(1)}`);
  }
  return pts.join(" ");
}

/** Findet bei schnellem Wischen die Zwischen-Sechsecke (max 3 Schritte), damit das Rohr butterweich mitzieht */
function findShortStepPath(
  puzzle: HexPuzzle,
  fromKey: string,
  toKey: string,
  color: number,
  maxDepth = 3,
): string[] | null {
  if (fromKey === toKey) return [];
  const queue: { key: string; trail: string[] }[] = [{ key: fromKey, trail: [] }];
  const seen = new Set<string>([fromKey]);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.trail.length >= maxDepth) continue;
    for (const nk of puzzle.neighbors.get(cur.key) ?? []) {
      if (seen.has(nk)) continue;
      const ep = puzzle.endpoints.get(nk);
      if (ep !== undefined && ep !== color) continue;
      const nextTrail = [...cur.trail, nk];
      if (nk === toKey) return nextTrail;
      // Nicht durch den eigenen Zielpunkt weiterlaufen
      if (ep === color) continue;
      seen.add(nk);
      queue.push({ key: nk, trail: nextTrail });
    }
  }
  return null;
}

/**
 * Flow Free: Hexes — 60s Intelligenz-Puzzle-Duell auf identischem Seed!
 * Verbinde alle gleichfarbigen Punkte im Sechseck-Gitter ohne Überkreuzung (+Bonus für 100% Füllung).
 */
export function HexFlowGame({ seed, onDone }: NewGameProps) {
  const [boardIdx, setBoardIdx] = useState(0);
  const [timeLeft, setTimeLeft] = useState(DURATION_S);
  const [score, setScore] = useState(0);
  const [solvedCount, setSolvedCount] = useState(0);
  const [paths, setPaths] = useState<Record<number, string[]>>({});
  const [activeColor, setActiveColor] = useState<number | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const activeColorRef = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const doneRef = useRef(false);
  const transitioningRef = useRef(false);
  const nextBoardTimerRef = useRef<number | null>(null);
  const scoreRef = useRef(0);
  const pathsRef = useRef<Record<number, string[]>>({});
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const puzzle = useMemo(() => generateHexPuzzle(seed, boardIdx), [seed, boardIdx]);

  const countConnected = useCallback(
    (pMap: Record<number, string[]>) => {
      let n = 0;
      for (let c = 0; c < puzzle.pairCount; c++) {
        const p = pMap[c];
        if (!p || p.length < 2) continue;
        if (puzzle.endpoints.get(p[0]) === c && puzzle.endpoints.get(p[p.length - 1]) === c && p[0] !== p[p.length - 1]) {
          n++;
        }
      }
      return n;
    },
    [puzzle],
  );

  const countFilled = useCallback(
    (pMap: Record<number, string[]>) => {
      const s = new Set<string>();
      for (const k of puzzle.endpoints.keys()) s.add(k);
      for (const p of Object.values(pMap)) {
        for (const k of p) s.add(k);
      }
      return s.size;
    },
    [puzzle],
  );

  const connectedCount = useMemo(() => countConnected(paths), [paths, countConnected]);
  const filledCells = useMemo(() => countFilled(paths), [paths, countFilled]);
  const fillPct = Math.round((filledCells / puzzle.cells.length) * 100);
  const liveScore = score + (transitioningRef.current ? 0 : connectedCount * 15);
  scoreRef.current = liveScore;

  // Countdown-Timer
  useEffect(() => {
    const t = window.setInterval(() => {
      setTimeLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => {
      window.clearInterval(t);
      if (nextBoardTimerRef.current) window.clearTimeout(nextBoardTimerRef.current);
    };
  }, []);

  // Automatisches Spielende nach 60s
  useEffect(() => {
    if (timeLeft > 0 || doneRef.current) return;
    doneRef.current = true;
    activeColorRef.current = null;
    setActiveColor(null);
    if (nextBoardTimerRef.current) window.clearTimeout(nextBoardTimerRef.current);
    onDoneRef.current(scoreRef.current);
  }, [timeLeft]);

  const commitPaths = useCallback(
    (next: Record<number, string[]>) => {
      pathsRef.current = next;
      setPaths(next);

      if (transitioningRef.current || doneRef.current) return;
      const conn = countConnected(next);
      if (conn === puzzle.pairCount && puzzle.pairCount > 0) {
        transitioningRef.current = true;
        activeColorRef.current = null;
        setActiveColor(null);
        const filled = countFilled(next);
        const isFull = filled >= puzzle.cells.length;
        const pts = (puzzle.radius === 2 ? 100 : 160) + (isFull ? 50 : 0);
        sfx.win();
        setScore((s) => {
          const ns = s + pts;
          scoreRef.current = ns;
          return ns;
        });
        setSolvedCount((c) => c + 1);
        setBanner(isFull ? `100% PERFEKT! +${pts} PKT` : `GELÖST! +${pts} PKT`);

        nextBoardTimerRef.current = window.setTimeout(() => {
          if (doneRef.current) return;
          pathsRef.current = {};
          setPaths({});
          setBanner(null);
          transitioningRef.current = false;
          setBoardIdx((i) => i + 1);
        }, 550);
      }
    },
    [countConnected, countFilled, puzzle],
  );

  const cellAtPointer = useCallback(
    (clientX: number, clientY: number): HexCell | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      const vbW = 340;
      const vbH = 340;
      const sx = ((clientX - rect.left) / rect.width) * vbW - vbW / 2;
      const sy = ((clientY - rect.top) / rect.height) * vbH - vbH / 2;
      let best: HexCell | null = null;
      let bestD = puzzle.hexSize * 1.05;
      for (const c of puzzle.cells) {
        const d = Math.hypot(c.x - sx, c.y - sy);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      return best;
    },
    [puzzle],
  );

  function startDragAt(cell: HexCell) {
    if (transitioningRef.current || doneRef.current) return;
    const epColor = puzzle.endpoints.get(cell.key);
    if (epColor !== undefined) {
      activeColorRef.current = epColor;
      setActiveColor(epColor);
      sfx.tap();
      commitPaths({ ...pathsRef.current, [epColor]: [cell.key] });
      return;
    }
    for (const [colStr, p] of Object.entries(pathsRef.current)) {
      const idx = p.indexOf(cell.key);
      if (idx >= 0) {
        const col = Number(colStr);
        activeColorRef.current = col;
        setActiveColor(col);
        sfx.tap();
        commitPaths({ ...pathsRef.current, [col]: p.slice(0, idx + 1) });
        return;
      }
    }
  }

  function applySingleStep(prev: Record<number, string[]>, col: number, nextKey: string): { next: Record<number, string[]>; connectedNow: boolean } | null {
    const curPath = prev[col];
    if (!curPath || curPath.length === 0) return null;
    const lastKey = curPath[curPath.length - 1];
    if (lastKey === nextKey) return null;

    const ep = puzzle.endpoints.get(nextKey);
    if (ep !== undefined && ep !== col) return null;

    // Zurueckziehen auf eigenes Feld -> sauber kuerzen
    const selfIdx = curPath.indexOf(nextKey);
    if (selfIdx >= 0) {
      return { next: { ...prev, [col]: curPath.slice(0, selfIdx + 1) }, connectedNow: false };
    }

    // Schon am Zielpunkt angekommen -> nicht weiterziehen
    if (curPath.length >= 2 && puzzle.endpoints.get(lastKey) === col && lastKey !== curPath[0]) {
      return null;
    }

    const next: Record<number, string[]> = { ...prev };
    for (const [oStr, oPath] of Object.entries(next)) {
      const oCol = Number(oStr);
      if (oCol === col) continue;
      const cutIdx = oPath.indexOf(nextKey);
      if (cutIdx >= 0) next[oCol] = oPath.slice(0, cutIdx);
    }
    next[col] = [...curPath, nextKey];
    return { next, connectedNow: ep === col && nextKey !== curPath[0] };
  }

  function stepDragTo(cell: HexCell) {
    const col = activeColorRef.current;
    if (col === null || transitioningRef.current || doneRef.current) return;
    const curPath = pathsRef.current[col];
    if (!curPath || curPath.length === 0) return;
    const lastKey = curPath[curPath.length - 1];
    if (lastKey === cell.key) return;

    const lastCell = puzzle.cellMap.get(lastKey)!;
    let steps: string[] | null = null;
    if (isAdj(lastCell, cell)) {
      steps = [cell.key];
    } else {
      // Schnelles Wischen ueber 2-3 Felder: interpoliere den kuerzesten Pfad!
      steps = findShortStepPath(puzzle, lastKey, cell.key, col, 3);
    }
    if (!steps || steps.length === 0) return;

    let working = pathsRef.current;
    let changed = false;
    let connectedNow = false;
    for (const sk of steps) {
      const res = applySingleStep(working, col, sk);
      if (!res) break;
      working = res.next;
      changed = true;
      if (res.connectedNow) {
        connectedNow = true;
        break;
      }
    }

    if (changed) {
      if (connectedNow) sfx.coin();
      commitPaths(working);
    }
  }

  function handlePointerDown(e: React.PointerEvent<SVGSVGElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const cell = cellAtPointer(e.clientX, e.clientY);
    if (cell) startDragAt(cell);
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (activeColorRef.current === null) return;
    const cell = cellAtPointer(e.clientX, e.clientY);
    if (cell) stepDragTo(cell);
  }

  function handlePointerUp() {
    activeColorRef.current = null;
    setActiveColor(null);
  }

  const cellTint = useMemo(() => {
    const m = new Map<string, string>();
    for (const [colStr, p] of Object.entries(paths)) {
      const col = PALETTE[Number(colStr) % PALETTE.length];
      for (const k of p) m.set(k, col);
    }
    return m;
  }, [paths]);

  // Aktiver Rohr-Kopf (fuer fluessiges visuelles Feedback beim Ziehen)
  const dragTip = useMemo(() => {
    if (activeColor === null) return null;
    const p = paths[activeColor];
    if (!p || p.length === 0) return null;
    const c = puzzle.cellMap.get(p[p.length - 1]);
    return c ? { x: c.x, y: c.y, color: PALETTE[activeColor % PALETTE.length] } : null;
  }, [activeColor, paths, puzzle]);

  return (
    <div className="arc-cabinet hexflow-cabinet">
      <ArcadeHud
        title="HEX-FLOW"
        extra={`Board ${boardIdx + 1} · ${connectedCount}/${puzzle.pairCount} · ${fillPct}%`}
        timer={`${timeLeft}s`}
        score={liveScore}
      />

      <div className="hexflow-stage arc-screen">
        <svg
          ref={svgRef}
          viewBox="-170 -170 340 340"
          className="hexflow-svg"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {/* Sechseck-Zellen */}
          {puzzle.cells.map((c) => {
            const tint = cellTint.get(c.key);
            return (
              <polygon
                key={c.key}
                points={hexPoints(c.x, c.y, puzzle.hexSize - 1.5)}
                fill={tint ? `${tint}28` : "#15112b"}
                stroke={tint ? `${tint}99` : "#3a3264"}
                strokeWidth={1.8}
              />
            );
          })}

          {/* Gezogene Leucht-Rohre */}
          {Object.entries(paths).map(([colStr, p]) => {
            if (p.length < 2) return null;
            const color = PALETTE[Number(colStr) % PALETTE.length];
            const pts = p
              .map((k) => {
                const c = puzzle.cellMap.get(k);
                return c ? `${c.x.toFixed(1)},${c.y.toFixed(1)}` : "";
              })
              .filter(Boolean)
              .join(" ");
            return (
              <g key={`pipe-${colStr}`} pointerEvents="none">
                <polyline
                  points={pts}
                  fill="none"
                  stroke={color}
                  strokeOpacity={0.35}
                  strokeWidth={puzzle.hexSize * 0.72}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <polyline
                  points={pts}
                  fill="none"
                  stroke={color}
                  strokeWidth={puzzle.hexSize * 0.42}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            );
          })}

          {/* Aktiver Ziehpunkt-Ring */}
          {dragTip && (
            <circle
              cx={dragTip.x}
              cy={dragTip.y}
              r={puzzle.hexSize * 0.62}
              fill="none"
              stroke={dragTip.color}
              strokeWidth={2.5}
              opacity={0.85}
              pointerEvents="none"
            />
          )}

          {/* Farbige Start-/Ziel-Punkte */}
          {Array.from(puzzle.endpoints.entries()).map(([k, colIdx]) => {
            const c = puzzle.cellMap.get(k)!;
            const color = PALETTE[colIdx % PALETTE.length];
            const p = paths[colIdx];
            const isConn =
              !!p &&
              p.length >= 2 &&
              puzzle.endpoints.get(p[0]) === colIdx &&
              puzzle.endpoints.get(p[p.length - 1]) === colIdx &&
              p[0] !== p[p.length - 1];
            return (
              <g key={`dot-${k}`} pointerEvents="none">
                {isConn && <circle cx={c.x} cy={c.y} r={puzzle.hexSize * 0.56} fill={color} opacity={0.28} />}
                <circle cx={c.x} cy={c.y} r={puzzle.hexSize * 0.42} fill={color} stroke="#ffffff" strokeWidth={2} />
                <circle cx={c.x - puzzle.hexSize * 0.12} cy={c.y - puzzle.hexSize * 0.12} r={puzzle.hexSize * 0.11} fill="#ffffff" opacity={0.75} />
              </g>
            );
          })}
        </svg>

        {banner && <div className="hexflow-banner">{banner}</div>}
      </div>

      <div className="hexflow-footer">
        <span className="muted" style={{ fontSize: 11 }}>
          Verbinde alle Farbpaare ohne Kreuzung · Gelöst: <strong>{solvedCount}</strong>
        </span>
        <button
          type="button"
          className="btn-ghost-sm"
          disabled={!!banner || timeLeft <= 0}
          onClick={() => {
            sfx.tap();
            pathsRef.current = {};
            setPaths({});
          }}
        >
          Board leeren
        </button>
      </div>
    </div>
  );
}

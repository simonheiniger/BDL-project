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

/** Prueft, ob ein Pfad "chordless" (abkuerzungsfrei) ist: keine zwei nicht-benachbarten Pfad-Felder beruehren sich! */
function isChordless(path: string[], cellMap: Map<string, HexCell>): boolean {
  for (let i = 0; i < path.length; i++) {
    const ci = cellMap.get(path[i])!;
    for (let j = i + 2; j < path.length; j++) {
      if (isAdj(ci, cellMap.get(path[j])!)) return false;
    }
  }
  return true;
}

/**
 * Erzeugt deterministisch ein echtes, abkuerzungsfreies Flow-Free-Hexes-Board (100% Flaechenabdeckung!).
 */
function generateHexPuzzle(seed: string, boardIdx: number): HexPuzzle {
  const radius = boardIdx < 2 ? 2 : 3; // Board 1-2: 19 Felder, ab Board 3: 37 Felder!
  const hexSize = radius === 2 ? 32 : 24;
  const rnd = mulberry32(hashSeed(`${seed}:hexflow3:${boardIdx}`));

  const cells: HexCell[] = [];
  const cellMap = new Map<string, HexCell>();
  for (let r = -radius; r <= radius; r++) {
    const q1 = Math.max(-radius, -r - radius);
    const q2 = Math.min(radius, -r + radius);
    for (let q = q1; q <= q2; q++) {
      // Flache Oberseite: Board ist hoeher als breit -> nutzt Hochkant-Handys besser (groessere Hexes)
      const x = hexSize * 1.5 * q;
      const y = hexSize * Math.sqrt(3) * (r + q / 2);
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

  const minPairs = radius === 2 ? 4 : 6;
  const maxPairs = radius === 2 ? 5 : 8;
  let bestPaths: string[][] | null = null;

  for (let attempt = 0; attempt < 220; attempt++) {
    const unvisited = new Set(cells.map((c) => c.key));
    const paths: string[][] = [];
    let failed = false;

    while (unvisited.size > 0) {
      const cands = [...unvisited];
      cands.sort((a, b) => {
        const da = (neighbors.get(a) ?? []).filter((n) => unvisited.has(n)).length;
        const db = (neighbors.get(b) ?? []).filter((n) => unvisited.has(n)).length;
        return da - db + (rnd() - 0.5) * 0.7;
      });
      const start = cands[0];
      const path = [start];
      unvisited.delete(start);
      const maxLen = (radius === 2 ? 4 : 5) + Math.floor(rnd() * (radius === 2 ? 3 : 4));

      while (path.length < maxLen) {
        const cur = path[path.length - 1];
        const nexts = (neighbors.get(cur) ?? []).filter((n) => {
          if (!unvisited.has(n)) return false;
          const nc = cellMap.get(n)!;
          for (let i = 0; i < path.length - 1; i++) {
            if (isAdj(nc, cellMap.get(path[i])!)) return false;
          }
          return true;
        });
        if (nexts.length === 0) break;
        nexts.sort((a, b) => {
          const da = (neighbors.get(a) ?? []).filter((n) => unvisited.has(n)).length;
          const db = (neighbors.get(b) ?? []).filter((n) => unvisited.has(n)).length;
          return da - db + (rnd() - 0.5) * 0.8;
        });
        const pick = nexts[0];
        path.push(pick);
        unvisited.delete(pick);
      }

      if (path.length < 3) {
        failed = true;
        break;
      }
      paths.push(path);
      if (paths.length > maxPairs) {
        failed = true;
        break;
      }
    }

    if (
      !failed &&
      unvisited.size === 0 &&
      paths.length >= minPairs &&
      paths.length <= maxPairs &&
      paths.every((p) => p.length >= 3 && isChordless(p, cellMap))
    ) {
      bestPaths = paths;
      break;
    }
  }

  if (!bestPaths) {
    const rot = Math.floor(rnd() * 6);
    const rotCell = (q: number, r: number): string => {
      let cq = q;
      let cr = r;
      for (let i = 0; i < rot; i++) {
        const s = -cq - cr;
        cq = -cr;
        cr = -s;
      }
      return ck(cq, cr);
    };
    const rawR2: [number, number][][] = [
      [[0, -2], [1, -2], [2, -2], [2, -1], [2, 0]],
      [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1]],
      [[-2, 0], [-1, 0], [0, 0], [0, 1], [0, 2]],
      [[-2, 1], [-2, 2], [-1, 2], [-1, 1]],
    ];
    if (radius === 2) {
      bestPaths = rawR2.map((seg) => seg.map(([q, r]) => rotCell(q, r)));
    } else {
      bestPaths = [];
      for (let r = -radius; r <= radius; r++) {
        const q1 = Math.max(-radius, -r - radius);
        const q2 = Math.min(radius, -r + radius);
        const row: string[] = [];
        for (let q = q1; q <= q2; q++) row.push(rotCell(q, r));
        bestPaths.push(row);
      }
    }
  }

  const endpoints = new Map<string, number>();
  bestPaths.forEach((p, idx) => {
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
    pairCount: bestPaths.length,
  };
}

function hexPoints(cx: number, cy: number, size: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const ang = (Math.PI / 180) * (60 * i);
    pts.push(`${(cx + size * Math.cos(ang)).toFixed(1)},${(cy + size * Math.sin(ang)).toFixed(1)}`);
  }
  return pts.join(" ");
}

/** Berechnet aus Basis-Snapshot + aktivem Zieh-Pfad die aktuelle Darstellung (fremde Linien werden erst beim Loslassen dauerhaft gekuerzt!) */
function applyActiveOverlay(
  basePaths: Record<number, string[]>,
  activeColor: number | null,
  activePath: string[],
): Record<number, string[]> {
  if (activeColor === null) return basePaths;
  const occupied = new Set(activePath);
  const out: Record<number, string[]> = {};
  for (const [colStr, p] of Object.entries(basePaths)) {
    const col = Number(colStr);
    if (col === activeColor) continue;
    // Wenn der aktive Pfad diese fremde Linie kreuzt -> temporaer bis zur Kreuzungsstelle kuerzen!
    // Zieht der Spieler wieder zurueck, stellt sich die fremde Linie automatisch wieder her!
    const cutIdx = p.findIndex((k) => occupied.has(k));
    out[col] = cutIdx >= 0 ? p.slice(0, cutIdx) : p;
  }
  out[activeColor] = activePath;
  return out;
}

/** Findet bei schnellem Wischen die Zwischen-Sechsecke (bevorzugt freie Felder, max 4 Schritte) */
function findShortStepPath(
  puzzle: HexPuzzle,
  fromKey: string,
  toKey: string,
  color: number,
  occupiedOther: Set<string>,
  maxDepth = 4,
): string[] | null {
  if (fromKey === toKey) return [];
  const queue: { key: string; trail: string[]; cost: number }[] = [{ key: fromKey, trail: [], cost: 0 }];
  const bestCost = new Map<string, number>([[fromKey, 0]]);
  let bestAns: { trail: string[]; cost: number } | null = null;

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift()!;
    if (cur.trail.length >= maxDepth) continue;
    if (bestAns && cur.cost >= bestAns.cost) continue;

    for (const nk of puzzle.neighbors.get(cur.key) ?? []) {
      const ep = puzzle.endpoints.get(nk);
      if (ep !== undefined && ep !== color) continue;
      const stepCost = 1 + (occupiedOther.has(nk) ? 12 : 0);
      const nextCost = cur.cost + stepCost;
      if ((bestCost.get(nk) ?? Infinity) <= nextCost) continue;
      bestCost.set(nk, nextCost);
      const nextTrail = [...cur.trail, nk];
      if (nk === toKey) {
        bestAns = { trail: nextTrail, cost: nextCost };
        continue;
      }
      if (ep === color) continue;
      queue.push({ key: nk, trail: nextTrail, cost: nextCost });
    }
  }
  return bestAns ? bestAns.trail : null;
}

/**
 * Flow Free: Hexes — 60s Intelligenz-Puzzle-Duell auf identischem Seed!
 * Echtes Flow-Free-Gefuehl: butterweiches Ziehen, Live-Kuerzen mit automatischem Wiederherstellen beim Zurueckziehen!
 */
export function HexFlowGame({ seed, onDone }: NewGameProps) {
  const [boardIdx, setBoardIdx] = useState(0);
  const [timeLeft, setTimeLeft] = useState(DURATION_S);
  const [score, setScore] = useState(0);
  const [solvedCount, setSolvedCount] = useState(0);

  // `committedPaths` = fest gespeicherte Pfade; waehrend dem Ziehen wird `dragPath` live darueber gelegt!
  const [committedPaths, setCommittedPaths] = useState<Record<number, string[]>>({});
  const [activeColor, setActiveColor] = useState<number | null>(null);
  const [dragPath, setDragPath] = useState<string[]>([]);
  const [pointerSvg, setPointerSvg] = useState<{ x: number; y: number } | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const committedRef = useRef<Record<number, string[]>>({});
  const activeColorRef = useRef<number | null>(null);
  const dragPathRef = useRef<string[]>([]);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const doneRef = useRef(false);
  const transitioningRef = useRef(false);
  const nextBoardTimerRef = useRef<number | null>(null);
  const scoreRef = useRef(0);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const puzzle = useMemo(() => generateHexPuzzle(seed, boardIdx), [seed, boardIdx]);

  // Live-Pfade (enthaelt den aktuellen Zieh-Pfad + reversibles Schneiden fremder Linien!)
  const paths = useMemo(
    () => applyActiveOverlay(committedPaths, activeColor, dragPath),
    [committedPaths, activeColor, dragPath],
  );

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
    setPointerSvg(null);
    if (nextBoardTimerRef.current) window.clearTimeout(nextBoardTimerRef.current);
    onDoneRef.current(scoreRef.current);
  }, [timeLeft]);

  const checkBoardWin = useCallback(
    (finalMap: Record<number, string[]>) => {
      if (transitioningRef.current || doneRef.current) return;
      const conn = countConnected(finalMap);
      const filled = countFilled(finalMap);
      if (conn === puzzle.pairCount && puzzle.pairCount > 0 && filled >= puzzle.cells.length) {
        transitioningRef.current = true;
        activeColorRef.current = null;
        setActiveColor(null);
        setPointerSvg(null);
        const pts = puzzle.radius === 2 ? 150 : 220;
        sfx.win();
        setScore((s) => {
          const ns = s + pts;
          scoreRef.current = ns;
          return ns;
        });
        setSolvedCount((c) => c + 1);
        setBanner(`100% GELÖST! +${pts} PKT`);

        nextBoardTimerRef.current = window.setTimeout(() => {
          if (doneRef.current) return;
          committedRef.current = {};
          dragPathRef.current = [];
          setCommittedPaths({});
          setDragPath([]);
          setBanner(null);
          transitioningRef.current = false;
          setBoardIdx((i) => i + 1);
        }, 520);
      }
    },
    [countConnected, countFilled, puzzle],
  );

  // viewBox eng um das Board (Hex-Aussenmass + kleiner Rand fuer Punkt-Umrandung)
  const { halfW, halfH } = useMemo(() => {
    let mx = 0;
    let my = 0;
    for (const c of puzzle.cells) {
      mx = Math.max(mx, Math.abs(c.x));
      my = Math.max(my, Math.abs(c.y));
    }
    return { halfW: mx + puzzle.hexSize + 3, halfH: my + (puzzle.hexSize * Math.sqrt(3)) / 2 + 3 };
  }, [puzzle]);

  const pointerToSvg = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      return {
        x: ((clientX - rect.left) / rect.width) * (halfW * 2) - halfW,
        y: ((clientY - rect.top) / rect.height) * (halfH * 2) - halfH,
      };
    },
    [halfW, halfH],
  );

  const cellAtSvg = useCallback(
    (sx: number, sy: number, generous = false): HexCell | null => {
      let best: HexCell | null = null;
      let bestD = puzzle.hexSize * (generous ? 1.28 : 1.02);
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
      dragPathRef.current = [cell.key];
      setActiveColor(epColor);
      setDragPath([cell.key]);
      sfx.tap();
      return;
    }
    for (const [colStr, p] of Object.entries(committedRef.current)) {
      const idx = p.indexOf(cell.key);
      if (idx >= 0) {
        const col = Number(colStr);
        const sub = p.slice(0, idx + 1);
        activeColorRef.current = col;
        dragPathRef.current = sub;
        setActiveColor(col);
        setDragPath(sub);
        sfx.tap();
        return;
      }
    }
  }

  function stepDragTo(cell: HexCell) {
    const col = activeColorRef.current;
    if (col === null || transitioningRef.current || doneRef.current) return;
    const curPath = dragPathRef.current;
    if (curPath.length === 0) return;
    const lastKey = curPath[curPath.length - 1];
    if (lastKey === cell.key) return;

    const lastCell = puzzle.cellMap.get(lastKey)!;
    let steps: string[] | null = null;
    if (isAdj(lastCell, cell)) {
      steps = [cell.key];
    } else {
      const occupiedOther = new Set<string>();
      for (const [oStr, oPath] of Object.entries(committedRef.current)) {
        if (Number(oStr) === col) continue;
        for (const k of oPath) occupiedOther.add(k);
      }
      steps = findShortStepPath(puzzle, lastKey, cell.key, col, occupiedOther, 4);
    }
    if (!steps || steps.length === 0) return;

    let working = curPath;
    let changed = false;
    let connectedNow = false;

    for (const nextKey of steps) {
      const curLast = working[working.length - 1];
      if (curLast === nextKey) continue;
      const ep = puzzle.endpoints.get(nextKey);
      if (ep !== undefined && ep !== col) break;

      // Zurueckziehen auf eigenes Feld -> sauber kuerzen (und gekreuzte fremde Linien stellen sich automatisch wieder her!)
      const selfIdx = working.indexOf(nextKey);
      if (selfIdx >= 0) {
        working = working.slice(0, selfIdx + 1);
        changed = true;
        continue;
      }

      // Schon am Zielpunkt angekommen -> nicht weiter verlaengern
      if (working.length >= 2 && puzzle.endpoints.get(curLast) === col && curLast !== working[0]) {
        break;
      }

      working = [...working, nextKey];
      changed = true;
      if (ep === col && nextKey !== working[0]) {
        connectedNow = true;
        break;
      }
    }

    if (changed) {
      dragPathRef.current = working;
      setDragPath(working);
      if (connectedNow) {
        sfx.coin();
        // Wenn das ganze Board sofort 100% geloest ist -> direkt abschliessen!
        const liveMap = applyActiveOverlay(committedRef.current, col, working);
        if (countConnected(liveMap) === puzzle.pairCount && countFilled(liveMap) >= puzzle.cells.length) {
          committedRef.current = liveMap;
          setCommittedPaths(liveMap);
          checkBoardWin(liveMap);
        }
      }
    }
  }

  function handlePointerDown(e: React.PointerEvent<SVGSVGElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = pointerToSvg(e.clientX, e.clientY);
    if (!pt) return;
    setPointerSvg(pt);
    const cell = cellAtSvg(pt.x, pt.y, true);
    if (cell) startDragAt(cell);
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (activeColorRef.current === null) return;
    e.preventDefault();
    const pt = pointerToSvg(e.clientX, e.clientY);
    if (!pt) return;
    setPointerSvg(pt);
    const cell = cellAtSvg(pt.x, pt.y, false);
    if (cell) stepDragTo(cell);
  }

  function handlePointerUp() {
    const col = activeColorRef.current;
    if (col !== null) {
      // Erst beim Loslassen werden gekreuzte fremde Linien dauerhaft uebernommen!
      const nextCommitted = applyActiveOverlay(committedRef.current, col, dragPathRef.current);
      committedRef.current = nextCommitted;
      setCommittedPaths(nextCommitted);
      activeColorRef.current = null;
      dragPathRef.current = [];
      setActiveColor(null);
      setDragPath([]);
      checkBoardWin(nextCommitted);
    }
    setPointerSvg(null);
  }

  const cellTint = useMemo(() => {
    const m = new Map<string, string>();
    for (const [colStr, p] of Object.entries(paths)) {
      const col = PALETTE[Number(colStr) % PALETTE.length];
      for (const k of p) m.set(k, col);
    }
    return m;
  }, [paths]);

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
          viewBox={`${-halfW} ${-halfH} ${halfW * 2} ${halfH * 2}`}
          className="hexflow-svg"
          style={{ aspectRatio: `${halfW} / ${halfH}` }}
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
                points={hexPoints(c.x, c.y, puzzle.hexSize - 1.1)}
                fill={tint ? `${tint}3d` : "#0b0818"}
                stroke={tint ? `${tint}cc` : "#2e2654"}
                strokeWidth={1.8}
              />
            );
          })}

          {/* Gezogene Leucht-Rohre (wie im Original Flow Free: Hexes) */}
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
                  strokeOpacity={0.34}
                  strokeWidth={puzzle.hexSize * 0.84}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <polyline
                  points={pts}
                  fill="none"
                  stroke={color}
                  strokeWidth={puzzle.hexSize * 0.52}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <polyline
                  points={pts}
                  fill="none"
                  stroke="#ffffff"
                  strokeOpacity={0.28}
                  strokeWidth={puzzle.hexSize * 0.14}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            );
          })}

          {/* Live-Gummiband-Verlaengerung & Finger-Halo beim Ziehen */}
          {activeColor !== null && pointerSvg && (() => {
            const color = PALETTE[activeColor % PALETTE.length];
            const lastKey = dragPath[dragPath.length - 1];
            const lastCell = lastKey ? puzzle.cellMap.get(lastKey) : null;
            const alreadyConnected =
              dragPath.length >= 2 &&
              puzzle.endpoints.get(lastKey) === activeColor &&
              lastKey !== dragPath[0];
            let tipX = pointerSvg.x;
            let tipY = pointerSvg.y;
            if (lastCell) {
              const dx = pointerSvg.x - lastCell.x;
              const dy = pointerSvg.y - lastCell.y;
              const d = Math.hypot(dx, dy);
              const maxLen = puzzle.hexSize * 0.95;
              if (d > maxLen && d > 0) {
                tipX = lastCell.x + (dx / d) * maxLen;
                tipY = lastCell.y + (dy / d) * maxLen;
              }
            }
            return (
              <g pointerEvents="none">
                {lastCell && !alreadyConnected && (
                  <line
                    x1={lastCell.x}
                    y1={lastCell.y}
                    x2={tipX}
                    y2={tipY}
                    stroke={color}
                    strokeOpacity={0.65}
                    strokeWidth={puzzle.hexSize * 0.42}
                    strokeLinecap="round"
                  />
                )}
                <circle cx={pointerSvg.x} cy={pointerSvg.y} r={puzzle.hexSize * 0.85} fill={color} opacity={0.24} />
              </g>
            );
          })()}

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
                {isConn && <circle cx={c.x} cy={c.y} r={puzzle.hexSize * 0.64} fill={color} opacity={0.34} />}
                <circle cx={c.x} cy={c.y} r={puzzle.hexSize * 0.49} fill={color} stroke="#ffffff" strokeWidth={2.2} />
                <circle cx={c.x - puzzle.hexSize * 0.14} cy={c.y - puzzle.hexSize * 0.14} r={puzzle.hexSize * 0.13} fill="#ffffff" opacity={0.85} />
              </g>
            );
          })}
        </svg>

        {banner && <div className="hexflow-banner">{banner}</div>}
      </div>

      <div className="hexflow-footer">
        <span className="muted hexflow-hint" style={{ fontSize: 11 }}>
          {connectedCount === puzzle.pairCount && filledCells < puzzle.cells.length ? (
            <strong style={{ color: "#fde047" }}>
              Noch {puzzle.cells.length - filledCells} freie Felder füllen!
            </strong>
          ) : (
            <>
              100% füllen · Gelöst: <strong>{solvedCount}</strong>
            </>
          )}
        </span>
        <button
          type="button"
          className="btn-ghost-sm"
          disabled={!!banner || timeLeft <= 0}
          onClick={() => {
            sfx.tap();
            committedRef.current = {};
            dragPathRef.current = [];
            activeColorRef.current = null;
            setActiveColor(null);
            setDragPath([]);
            setCommittedPaths({});
          }}
        >
          Board leeren
        </button>
      </div>
    </div>
  );
}

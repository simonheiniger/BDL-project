// Spiellogik fuer die Minispiele – identisch im Browser (Spielen) und auf dem Server (Pruefen).
// Der Server vertraut nie einer vom Browser gemeldeten Punktzahl: Er spielt die Eingaben (Kartenzuege,
// Antworten, Sprung-Zeitpunkte) mit demselben Code nach und berechnet die XP selbst.
// Bewusst ohne Node-/Browser-Abhaengigkeiten (nur viem fuer keccak256, laeuft in beiden).

import { keccak256, toBytes } from "viem";

// Reihenfolge = `kind` im Gutschein (PetGames). Nur hinten anfuegen, sonst aendern alte Gutscheine ihre Bedeutung.
export const GAME_KINDS = ["memory", "quiz", "race", "flappy", "simon", "puzzle", "hash", "catch", "snake", "whack", "g2048"] as const;
export type GameKind = (typeof GAME_KINDS)[number];
export const MAX_XP = 40; // = PetGames.MAX_XP_PER_VOUCHER

/** Deterministischer Zufall aus einem Seed-String (mulberry32 ueber FNV-Hash) */
export function rng(seed: string) {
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

// ------------------------------------------------------------------ Memory

export const MEMORY_SYMBOLS = ["🐱", "🦊", "🐰", "🐻", "🐸", "🐲", "🦒", "🐘"];

/** 16 Karten = 8 Paare, gemischt aus dem Seed */
export function memoryLayout(seed: string): number[] {
  const r = rng(seed);
  const deck = [...Array(8).keys(), ...Array(8).keys()];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/** Zuege nachspielen. Gueltig nur, wenn alle Paare gefunden wurden. XP sinken mit jedem Fehlversuch. */
export function memoryResult(seed: string, moves: [number, number][]) {
  const layout = memoryLayout(seed);
  const matched = new Set<number>();
  for (const [a, b] of moves) {
    if (a === b || a < 0 || b < 0 || a > 15 || b > 15 || matched.has(a) || matched.has(b)) return { ok: false, xp: 0, moves: moves.length };
    if (layout[a] === layout[b]) matched.add(a).add(b);
  }
  const ok = matched.size === 16;
  const misses = moves.length - 8;
  return { ok, moves: moves.length, xp: ok ? Math.max(10, MAX_XP - 2 * misses) : 0 };
}

// ------------------------------------------------------------------ Quiz (Stoff aus dem BDL-Kurs)

export type Question = { q: string; options: string[]; answer: number };

export const QUIZ: Question[] = [
  { q: "Was garantiert eine kryptografische Hashfunktion NICHT?", options: ["Kollisionsresistenz", "Einwegeigenschaft", "Verschlüsselung der Daten", "Feste Ausgabelänge"], answer: 2 },
  { q: "Womit wird eine digitale Signatur geprüft?", options: ["Mit dem Private Key", "Mit dem Public Key", "Mit dem Seed", "Mit dem Blockhash"], answer: 1 },
  { q: "Wozu dient ein Merkle Tree in einem Block?", options: ["Transaktionen effizient beweisen", "Mining beschleunigen", "Wallets verschlüsseln", "Gas berechnen"], answer: 0 },
  { q: "Wie gross ist ein Merkle-Beweis bei n Transaktionen?", options: ["O(1)", "O(log n)", "O(n)", "O(n²)"], answer: 1 },
  { q: "Was bestimmt bei Bitcoin die gültige Chain?", options: ["Die längste/schwerste Chain", "Die neueste Chain", "Der Dozent", "Die Chain mit den meisten Wallets"], answer: 0 },
  { q: "Was ist die Nonce beim Proof-of-Work?", options: ["Eine Wallet-Adresse", "Ein Wert, den Miner variieren", "Die Blockgrösse", "Ein Smart Contract"], answer: 1 },
  { q: "Welches Modell nutzt Ethereum für Kontostände?", options: ["UTXO", "Account-Modell", "DAG", "Merkle-Liste"], answer: 1 },
  { q: "Welches Modell nutzt Bitcoin?", options: ["Account-Modell", "UTXO", "eUTXO", "Patricia Trie"], answer: 1 },
  { q: "Welche Datenstruktur speichert den Ethereum-State?", options: ["Merkle Patricia Trie", "Binärbaum", "Hashtabelle ohne Beweise", "Linked List"], answer: 0 },
  { q: "Wofür steht ERC-721?", options: ["Fungible Token", "Non-Fungible Token", "Soulbound Token", "Stablecoin"], answer: 1 },
  { q: "Was macht ERC-6551 (Token Bound Account)?", options: ["Gibt jedem NFT eine eigene Wallet", "Verbrennt NFTs", "Macht NFTs fungibel", "Ersetzt MetaMask"], answer: 0 },
  { q: "Warum sind Trophäen in BDL Pets soulbound?", options: ["Damit Historie nicht käuflich ist", "Damit sie billiger sind", "Weil ERC-721 es verlangt", "Damit sie verschwinden"], answer: 0 },
  { q: "Was verhindert Commit-Reveal im Turnier?", options: ["Dass der Organizer den Zufall nachträglich wählt", "Dass Gas anfällt", "Dass Pets fusionieren", "Dass jemand teilnimmt"], answer: 0 },
  { q: "Was ist Gas in Ethereum?", options: ["Ein Token", "Mass für Rechenaufwand", "Ein Konsensverfahren", "Ein Wallet-Typ"], answer: 1 },
  { q: "Was ist bei Proof-of-Stake die Grundlage der Blockauswahl?", options: ["Rechenleistung", "Hinterlegter Einsatz (Stake)", "Alter des Accounts", "Anzahl Transaktionen"], answer: 1 },
  { q: "Ab welchem Anteil ehrlicher Validatoren ist Casper FFG sicher?", options: ["> 1/2", "> 2/3", "> 1/3", "100 %"], answer: 1 },
  { q: "Was ist RANDAO in Ethereum?", options: ["Zufallsquelle aus Validator-Beiträgen", "Eine DAO", "Ein Token-Standard", "Ein Mining-Pool"], answer: 0 },
  { q: "Was bedeutet 'Not your keys, not your coins'?", options: ["Wer die Keys hat, kontrolliert die Coins", "Coins brauchen keine Keys", "Börsen sind immer sicher", "Keys sind öffentlich"], answer: 0 },
  { q: "Warum geht der Standort im Turnier NICHT on-chain?", options: ["Ledger ist öffentlich und permanent", "Zu wenig Speicher", "GPS ist verboten", "Solidity kennt keine Zahlen"], answer: 0 },
  { q: "Was prüft EIP-712?", options: ["Strukturierte, lesbare Signaturen", "Blockgrösse", "Token-Preise", "Netzwerk-Latenz"], answer: 0 },
  { q: "Was ist ein Cardano Slot Leader?", options: ["Darf im Slot einen Block erstellen", "Ein Wallet", "Ein Smart Contract", "Ein Miner bei Bitcoin"], answer: 0 },
  { q: "Warum lohnt es sich bei Cardano nicht, einen Pool aufzuteilen?", options: ["Gewinnwahrscheinlichkeit bleibt gleich", "Es ist verboten", "Es kostet Gas", "Pools sind immer gleich gross"], answer: 0 },
  { q: "Was passiert beim Burn eines NFT?", options: ["Es wird dauerhaft vernichtet", "Es wird kopiert", "Es wird verkauft", "Es wird gesperrt und später zurückgegeben"], answer: 0 },
  { q: "Wo liegt bei BDL Pets das Bild des Pets?", options: ["On-chain, aus der DNA erzeugt", "Auf IPFS", "Auf einem ZHAW-Server", "In MetaMask"], answer: 0 },
];

export const QUIZ_LEN = 5;

/** 5 Fragen aus dem Seed (ohne Wiederholung), Antwortreihenfolge pro Frage neu gemischt */
export function quizRound(seed: string): { id: number; order: number[] }[] {
  const r = rng(seed);
  const shuffle = (xs: number[]) => {
    for (let i = xs.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [xs[i], xs[j]] = [xs[j], xs[i]];
    }
    return xs;
  };
  return shuffle([...QUIZ.keys()])
    .slice(0, QUIZ_LEN)
    .map((id) => ({ id, order: shuffle([...QUIZ[id].options.keys()]) }));
}

export function quizResult(seed: string, answers: number[]) {
  const round = quizRound(seed);
  const correct = round.filter(({ id, order }, i) => order[answers[i]] === QUIZ[id].answer).length;
  return { ok: answers.length === QUIZ_LEN, correct, xp: answers.length === QUIZ_LEN ? correct * 8 : 0 };
}

// ------------------------------------------------------------------ Rennen (Huerdenlauf, deterministisch)

export const RACE = { tickMs: 50, maxTicks: 600, jumpTicks: 9, firstObstacle: 30 };

/** Huerden-Zeitpunkte (in Ticks). Abstaende werden enger, bleiben aber immer schaffbar (> Sprungdauer). */
export function raceObstacles(seed: string): number[] {
  const r = rng(seed);
  const out: number[] = [];
  let t = RACE.firstObstacle;
  while (t < RACE.maxTicks) {
    out.push(t);
    const tighten = Math.floor((t / RACE.maxTicks) * 10);
    t += RACE.jumpTicks + 4 + Math.floor(r() * (22 - tighten));
  }
  return out;
}

/** Simulation: Sprung dauert jumpTicks; nur vom Boden aus moeglich. Kollision = Huerde trifft Pet am Boden. */
export function raceSimulate(seed: string, jumps: number[]) {
  const obstacles = new Set(raceObstacles(seed));
  const valid: number[] = [];
  let airUntil = -1;
  for (const j of [...jumps].sort((a, b) => a - b)) {
    if (j > airUntil && j >= 0 && j < RACE.maxTicks) {
      valid.push(j);
      airUntil = j + RACE.jumpTicks;
    }
  }
  const airborne = (t: number) => valid.some((j) => t > j && t <= j + RACE.jumpTicks);
  for (let t = 0; t < RACE.maxTicks; t++) {
    if (obstacles.has(t) && !airborne(t)) return { ticks: t, crashed: true };
  }
  return { ticks: RACE.maxTicks, crashed: false };
}

export function raceResult(seed: string, jumps: number[]) {
  const s = raceSimulate(seed, jumps);
  return { ok: true, ticks: s.ticks, crashed: s.crashed, xp: Math.min(MAX_XP, 5 + Math.floor(s.ticks / 17)) };
}

// ------------------------------------------------------------------ Flappy-Pet (ganzzahlige Physik -> Browser und Server rechnen bitgleich)

export const FLAPPY = {
  tickMs: 40,
  maxTicks: 750, // 30 s
  height: 1000, // Spielfeldhoehe in Einheiten (0 = oben)
  gravity: 4,
  flap: -38, // Geschwindigkeit nach einem Fluegelschlag
  maxFall: 40,
  gapHalf: 200, // halbe Lueckenhoehe
  r: 45, // Trefferradius des Pets
  pipeHalf: 3, // Ticks, die eine Roehre das Pet ueberdeckt (vor/nach)
  firstPipe: 60,
};

export type FlappyPipe = { t: number; g: number }; // t = Tick, an dem die Roehre beim Pet ist; g = Lueckenmitte

/** Roehren aus dem Seed. Sprung der Lueckenmitte begrenzt -> immer schaffbar (siehe Bot-Test). */
export function flappyPipes(seed: string): FlappyPipe[] {
  const r = rng(seed);
  const out: FlappyPipe[] = [];
  let g = 500;
  for (let t = FLAPPY.firstPipe; t < FLAPPY.maxTicks; t += 38 + Math.floor(r() * 14)) {
    g = Math.max(260, Math.min(740, g + Math.floor((r() - 0.5) * 440)));
    out.push({ t, g });
  }
  return out;
}

export type FlappyState = { y: number; vy: number };
export const flappyStart = (): FlappyState => ({ y: 500, vy: 0 });

/** Ein Tick. Gibt true zurueck, wenn das Pet in diesem Tick aufprallt. */
export function flappyStep(s: FlappyState, flap: boolean, t: number, pipes: FlappyPipe[]): boolean {
  s.vy = flap ? FLAPPY.flap : Math.min(s.vy + FLAPPY.gravity, FLAPPY.maxFall);
  s.y += s.vy;
  if (s.y < FLAPPY.r || s.y > FLAPPY.height - FLAPPY.r) return true;
  for (const p of pipes) {
    if (Math.abs(t - p.t) <= FLAPPY.pipeHalf && Math.abs(s.y - p.g) > FLAPPY.gapHalf - FLAPPY.r) return true;
  }
  return false;
}

export function flappySimulate(seed: string, flaps: number[]) {
  const pipes = flappyPipes(seed);
  const set = new Set(flaps.filter((f) => Number.isInteger(f) && f >= 0 && f < FLAPPY.maxTicks));
  const s = flappyStart();
  let t = 0;
  for (; t < FLAPPY.maxTicks; t++) if (flappyStep(s, set.has(t), t, pipes)) break;
  const passed = pipes.filter((p) => p.t + FLAPPY.pipeHalf < t).length;
  return { ticks: t, crashed: t < FLAPPY.maxTicks, passed };
}

export function flappyResult(seed: string, flaps: number[]) {
  if (!Array.isArray(flaps) || flaps.length > FLAPPY.maxTicks) return { ok: false, ticks: 0, passed: 0, xp: 0 };
  const s = flappySimulate(seed, flaps);
  return { ok: s.passed > 0, ticks: s.ticks, passed: s.passed, xp: Math.min(MAX_XP, 4 + s.passed * 3) };
}

// ------------------------------------------------------------------ Simon Says

export const SIMON = { colors: 4, maxLen: 12, stepMs: 550 };

export function simonSequence(seed: string): number[] {
  const r = rng(seed);
  return Array.from({ length: SIMON.maxLen }, () => Math.floor(r() * SIMON.colors));
}

/** `attempts[k]` = Eingabe in Runde k+1 (Laenge k+1). Gezaehlt werden lueckenlos richtige Runden. */
export function simonResult(seed: string, attempts: number[][]) {
  const seq = simonSequence(seed);
  let rounds = 0;
  if (Array.isArray(attempts)) {
    for (const a of attempts.slice(0, SIMON.maxLen)) {
      if (!Array.isArray(a) || a.length !== rounds + 1 || a.some((x, i) => x !== seq[i])) break;
      rounds++;
    }
  }
  return { ok: rounds > 0, rounds, xp: Math.min(MAX_XP, rounds * 4) };
}

/** Zeit, die allein das Vorspielen der geschafften Runden dauert (Plausibilitaet) */
export const simonMinMs = (rounds: number) => ((rounds * (rounds + 1)) / 2) * SIMON.stepMs * 0.8;

// ------------------------------------------------------------------ Schiebe-Puzzle 3x3 (8 = Luecke)

const PUZZLE_N = 3;
const BLANK = PUZZLE_N * PUZZLE_N - 1;
export const PUZZLE = { n: PUZZLE_N, maxMoves: 500, minMs: 15000 };

const neighbours = (i: number) =>
  [i - PUZZLE_N, i + PUZZLE_N, i % PUZZLE_N ? i - 1 : -1, (i + 1) % PUZZLE_N ? i + 1 : -1].filter((j) => j >= 0 && j <= BLANK);

const solved = (b: number[]) => b.every((v, i) => v === i);

/** Mischen durch zufaellige GUELTIGE Zuege ab dem geloesten Bild -> garantiert loesbar */
export function puzzleBoard(seed: string): number[] {
  const r = rng(seed);
  const b = [...Array(BLANK + 1).keys()];
  let blank = BLANK;
  let prev = -1;
  for (let k = 0; k < 80 || solved(b); k++) {
    const opts = neighbours(blank).filter((j) => j !== prev);
    const j = opts[Math.floor(r() * opts.length)];
    [b[blank], b[j]] = [b[j], b[blank]];
    prev = blank;
    blank = j;
  }
  return b;
}

/** Einen Zug ausfuehren: `pos` = Feld des Teils, das in die Luecke rutscht. false = ungueltig. */
export function puzzleMove(b: number[], pos: number): boolean {
  const blank = b.indexOf(BLANK);
  if (!neighbours(blank).includes(pos)) return false;
  [b[blank], b[pos]] = [b[pos], b[blank]];
  return true;
}

export function puzzleResult(seed: string, moves: number[]) {
  const b = puzzleBoard(seed);
  if (!Array.isArray(moves) || moves.length > PUZZLE.maxMoves) return { ok: false, moves: 0, xp: 0 };
  for (const m of moves) if (!puzzleMove(b, m)) return { ok: false, moves: moves.length, xp: 0 };
  const ok = solved(b);
  // Optimum liegt bei <= 31 Zuegen; pro 5 Zuege darueber 1 XP weniger, mindestens 10
  return { ok, moves: moves.length, xp: ok ? Math.max(10, Math.min(MAX_XP, MAX_XP - Math.floor((moves.length - 30) / 5))) : 0 };
}

// ------------------------------------------------------------------ Hash-Raetsel: Mini-Proof-of-Work

export const HASH = { blocks: 3, prefix: "0x0", minMs: 12000, maxNonce: 1_000_000 };
const PEOPLE = ["Alice", "Bob", "Carol", "Dave", "Eve", "Noel", "Simon", "Mallory"];

/** Pro Block eine Transaktion aus dem Seed */
export function hashTxs(seed: string): string[] {
  const r = rng(seed);
  return Array.from({ length: HASH.blocks }, () => {
    const a = PEOPLE[Math.floor(r() * PEOPLE.length)];
    let b = PEOPLE[Math.floor(r() * PEOPLE.length)];
    if (b === a) b = PEOPLE[(PEOPLE.indexOf(a) + 1) % PEOPLE.length];
    return `${a} -> ${b}: ${1 + Math.floor(r() * 9)} ETH`;
  });
}

/** Block-Inhalt: Nummer, Hash des Vorgaengers (Verkettung!), Transaktion, Nonce */
export const hashBlockText = (i: number, prev: string, tx: string, nonce: number) => `#${i + 1}|prev=${prev}|tx=${tx}|nonce=${nonce}`;
export const blockHash = (text: string) => keccak256(toBytes(text));
export const GENESIS = "0x" + "0".repeat(64);

/** Gueltig = Hash beginnt mit 0x0 (Schwierigkeit 1 Hex-Ziffer -> im Schnitt 16 Versuche pro Block) */
export function hashResult(seed: string, nonces: number[]) {
  const txs = hashTxs(seed);
  let prev = GENESIS;
  let blocks = 0;
  if (Array.isArray(nonces)) {
    for (let i = 0; i < HASH.blocks; i++) {
      const n = nonces[i];
      if (!Number.isInteger(n) || n < 0 || n > HASH.maxNonce) break;
      const h = blockHash(hashBlockText(i, prev, txs[i], n));
      if (!h.startsWith(HASH.prefix)) break;
      prev = h;
      blocks++;
    }
  }
  return { ok: blocks > 0, blocks, xp: blocks === HASH.blocks ? MAX_XP : blocks * 13 };
}

// ------------------------------------------------------------------ Snack-Faenger (5 Spuren, 25 s)

export const CATCH = { lanes: 5, tickMs: 50, maxTicks: 500, fallTicks: 24, lives: 3 };
export type CatchDrop = { t: number; lane: number; kind: 0 | 1 | 2 }; // 0 Apfel (+1), 1 Stern (+2), 2 Bombe (-1 Leben)

export function catchDrops(seed: string): CatchDrop[] {
  const r = rng(seed);
  const out: CatchDrop[] = [];
  let t = 28;
  while (t < CATCH.maxTicks - 6) {
    const lane = Math.floor(r() * CATCH.lanes);
    const roll = r();
    const kind: 0 | 1 | 2 = roll < 0.56 ? 0 : roll < 0.76 ? 1 : 2;
    out.push({ t, lane, kind });
    const tighten = Math.floor((t / CATCH.maxTicks) * 5);
    t += 11 + Math.floor(r() * (11 - tighten));
  }
  return out;
}

/** `moves`: [tick, lane] Liste aller Spurwechsel. Server spielt exakt dieselben Ticks nach. */
export function catchSimulate(seed: string, moves: [number, number][]) {
  const drops = catchDrops(seed);
  const byTick = new Map<number, CatchDrop[]>();
  for (const d of drops) {
    const arr = byTick.get(d.t) ?? [];
    arr.push(d);
    byTick.set(d.t, arr);
  }
  const cleanMoves = Array.isArray(moves)
    ? moves
        .filter((m) => Array.isArray(m) && Number.isInteger(m[0]) && Number.isInteger(m[1]) && m[0] >= 0 && m[0] < CATCH.maxTicks && m[1] >= 0 && m[1] < CATCH.lanes)
        .sort((a, b) => a[0] - b[0])
    : [];
  let mi = 0;
  let lane = 2;
  let score = 0;
  let lives = CATCH.lives;
  let t = 0;
  for (; t < CATCH.maxTicks && lives > 0; t++) {
    while (mi < cleanMoves.length && cleanMoves[mi][0] <= t) {
      // Max 1 Spur pro Tick erlaubt (verhindert Teleport-Bots)
      const target = cleanMoves[mi][1];
      if (Math.abs(target - lane) <= 1) lane = target;
      mi++;
    }
    const list = byTick.get(t);
    if (list) {
      for (const d of list) {
        if (d.lane === lane) {
          if (d.kind === 0) score += 1;
          else if (d.kind === 1) score += 2;
          else lives -= 1;
        }
      }
    }
  }
  return { ticks: t, score, lives };
}

export function catchResult(seed: string, moves: [number, number][]) {
  if (!Array.isArray(moves) || moves.length > CATCH.maxTicks * 2) return { ok: false, ticks: 0, score: 0, xp: 0 };
  const s = catchSimulate(seed, moves);
  return { ok: s.score > 0, ticks: s.ticks, score: s.score, xp: Math.min(MAX_XP, s.score * 3) };
}

// ------------------------------------------------------------------ Pet-Snake (10x10 Grid, deterministische Aepfel)

export const SNAKE = { size: 10, stepMs: 175, maxSteps: 450 };
// Richtungen: 0 oben, 1 rechts, 2 unten, 3 links
export const SNAKE_DX = [0, 1, 0, -1] as const;
export const SNAKE_DY = [-1, 0, 1, 0] as const;

export function snakeNextApple(r: () => number, body: number[]): number {
  const occupied = new Set(body);
  const free: number[] = [];
  for (let i = 0; i < SNAKE.size * SNAKE.size; i++) if (!occupied.has(i)) free.push(i);
  if (free.length === 0) return -1;
  return free[Math.floor(r() * free.length)];
}

export function snakeInit(seed: string) {
  const r = rng(seed);
  const start = 5 * SNAKE.size + 4; // Mitte (4,5)
  const body = [start, start - 1, start - 2];
  const apple = snakeNextApple(r, body);
  return { r, body, dir: 1, apple };
}

/** `turns`: [step, dir] Liste der Richtungswechsel vor dem jeweiligen Schritt */
export function snakeSimulate(seed: string, turns: [number, number][]) {
  const { r, body, apple: initApple } = snakeInit(seed);
  let dir = 1;
  let apple = initApple;
  let eaten = 0;
  const turnMap = new Map<number, number>();
  if (Array.isArray(turns)) {
    for (const t of turns) {
      if (Array.isArray(t) && Number.isInteger(t[0]) && Number.isInteger(t[1]) && t[1] >= 0 && t[1] <= 3) {
        turnMap.set(t[0], t[1]);
      }
    }
  }
  let step = 0;
  for (; step < SNAKE.maxSteps; step++) {
    const req = turnMap.get(step);
    // Keine 180-Grad-Wende in sich selbst
    if (req !== undefined && (req + 2) % 4 !== dir) dir = req;
    const head = body[0];
    const nx = (head % SNAKE.size) + SNAKE_DX[dir];
    const ny = Math.floor(head / SNAKE.size) + SNAKE_DY[dir];
    if (nx < 0 || nx >= SNAKE.size || ny < 0 || ny >= SNAKE.size) break;
    const next = ny * SNAKE.size + nx;
    const willEat = next === apple;
    const checkBody = willEat ? body : body.slice(0, -1);
    if (checkBody.includes(next)) break;
    body.unshift(next);
    if (willEat) {
      eaten++;
      apple = snakeNextApple(r, body);
      if (apple < 0) {
        step++;
        break;
      }
    } else {
      body.pop();
    }
  }
  return { steps: step, eaten };
}

export function snakeResult(seed: string, turns: [number, number][]) {
  if (!Array.isArray(turns) || turns.length > SNAKE.maxSteps) return { ok: false, steps: 0, eaten: 0, xp: 0 };
  const s = snakeSimulate(seed, turns);
  return { ok: s.eaten > 0, steps: s.steps, eaten: s.eaten, xp: Math.min(MAX_XP, s.eaten * 4) };
}

// ------------------------------------------------------------------ Ziel-Jagd / Whack-a-Bug (3x3, 20 s)

export const WHACK = { holes: 9, tickMs: 100, maxTicks: 200 };
export type WhackSpawn = { id: number; t: number; dur: number; hole: number; kind: 0 | 1 | 2 }; // 0 Bug (+1), 1 Gold-Coin (+2), 2 Bombe (-2)

export function whackSpawns(seed: string): WhackSpawn[] {
  const r = rng(seed);
  const out: WhackSpawn[] = [];
  let t = 6;
  let id = 0;
  let lastHole = -1;
  while (t < WHACK.maxTicks - 12) {
    let hole = Math.floor(r() * WHACK.holes);
    if (hole === lastHole) hole = (hole + 1) % WHACK.holes;
    lastHole = hole;
    const roll = r();
    const kind: 0 | 1 | 2 = roll < 0.62 ? 0 : roll < 0.8 ? 1 : 2;
    const dur = kind === 1 ? 10 : 13; // 1.0 s bzw. 1.3 s sichtbar
    out.push({ id: id++, t, dur, hole, kind });
    t += 7 + Math.floor(r() * 5);
  }
  return out;
}

/** `hits`: [tick, hole] Liste der Klicks */
export function whackResult(seed: string, hits: [number, number][]) {
  if (!Array.isArray(hits) || hits.length > 100) return { ok: false, score: 0, xp: 0 };
  const spawns = whackSpawns(seed);
  const claimed = new Set<number>();
  let score = 0;
  let lastTick = -1;
  for (const h of hits) {
    if (!Array.isArray(h) || !Number.isInteger(h[0]) || !Number.isInteger(h[1])) continue;
    const [tick, hole] = h;
    if (tick < lastTick || tick < 0 || tick >= WHACK.maxTicks || hole < 0 || hole >= WHACK.holes) continue;
    lastTick = tick;
    const target = spawns.find((s) => !claimed.has(s.id) && s.hole === hole && tick >= s.t && tick < s.t + s.dur);
    if (!target) continue;
    claimed.add(target.id);
    if (target.kind === 0) score += 1;
    else if (target.kind === 1) score += 2;
    else score = Math.max(0, score - 2);
  }
  return { ok: score > 0, score, xp: Math.min(MAX_XP, score * 3) };
}

// ------------------------------------------------------------------ 2048 Retro (4x4, deterministische Spawns)

export const G2048 = { n: 4, maxMoves: 400, minMs: 6000 };

function g2048Spawn(r: () => number, board: number[]) {
  const free: number[] = [];
  for (let i = 0; i < 16; i++) if (board[i] === 0) free.push(i);
  if (free.length === 0) return;
  const idx = free[Math.floor(r() * free.length)];
  board[idx] = r() < 0.9 ? 2 : 4;
}

/** Schiebt eine einzelne Zeile nach links + mergt gleiche Nachbarn */
function slideLine(line: number[]): { out: number[]; gain: number; moved: boolean } {
  const nz = line.filter((x) => x !== 0);
  const out: number[] = [];
  let gain = 0;
  for (let i = 0; i < nz.length; i++) {
    if (i + 1 < nz.length && nz[i] === nz[i + 1]) {
      const v = nz[i] * 2;
      out.push(v);
      gain += v;
      i++;
    } else {
      out.push(nz[i]);
    }
  }
  while (out.length < 4) out.push(0);
  const moved = out.some((v, i) => v !== line[i]);
  return { out, gain, moved };
}

/** dir: 0 oben, 1 rechts, 2 unten, 3 links */
export function g2048Slide(board: number[], dir: number): { board: number[]; gain: number; moved: boolean } {
  const next = [...board];
  let moved = false;
  let gain = 0;
  for (let k = 0; k < 4; k++) {
    const idxs: number[] = [];
    for (let j = 0; j < 4; j++) {
      if (dir === 3) idxs.push(k * 4 + j); // links
      else if (dir === 1) idxs.push(k * 4 + (3 - j)); // rechts
      else if (dir === 0) idxs.push(j * 4 + k); // oben
      else idxs.push((3 - j) * 4 + k); // unten
    }
    const res = slideLine(idxs.map((i) => next[i]));
    if (res.moved) moved = true;
    gain += res.gain;
    idxs.forEach((pos, j) => (next[pos] = res.out[j]));
  }
  return { board: next, gain, moved };
}

export function g2048CanMove(board: number[]): boolean {
  for (let d = 0; d < 4; d++) if (g2048Slide(board, d).moved) return true;
  return false;
}

export function g2048Init(seed: string) {
  const r = rng(seed);
  const board = Array(16).fill(0) as number[];
  g2048Spawn(r, board);
  g2048Spawn(r, board);
  return { r, board };
}

export function g2048Step(r: () => number, board: number[], dir: number) {
  const res = g2048Slide(board, dir);
  if (res.moved) g2048Spawn(r, res.board);
  return res;
}

export function g2048XpForMax(maxTile: number): number {
  if (maxTile >= 256) return MAX_XP;
  if (maxTile >= 128) return 32;
  if (maxTile >= 64) return 22;
  if (maxTile >= 32) return 14;
  if (maxTile >= 16) return 8;
  return 0;
}

export function g2048Result(seed: string, moves: number[]) {
  if (!Array.isArray(moves) || moves.length > G2048.maxMoves) return { ok: false, maxTile: 0, score: 0, xp: 0 };
  const { r, board: start } = g2048Init(seed);
  let board = start;
  let score = 0;
  for (const d of moves) {
    if (!Number.isInteger(d) || d < 0 || d > 3) return { ok: false, maxTile: 0, score: 0, xp: 0 };
    const step = g2048Step(r, board, d);
    if (!step.moved) continue;
    board = step.board;
    score += step.gain;
  }
  const maxTile = Math.max(...board);
  const xp = g2048XpForMax(maxTile);
  return { ok: xp > 0, maxTile, score, xp };
}

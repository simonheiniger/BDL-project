// Spiellogik fuer die Minispiele – identisch im Browser (Spielen) und auf dem Server (Pruefen).
// Der Server vertraut nie einer vom Browser gemeldeten Punktzahl: Er spielt die Eingaben (Kartenzuege,
// Antworten, Sprung-Zeitpunkte) mit demselben Code nach und berechnet die XP selbst.
// Bewusst ohne Node-/Browser-Abhaengigkeiten (nur viem fuer keccak256, laeuft in beiden).

import { keccak256, toBytes } from "viem";

// Reihenfolge = `kind` im Gutschein (PetGames). Nur hinten anfuegen, sonst aendern alte Gutscheine ihre Bedeutung.
export const GAME_KINDS = [
  "memory",
  "quiz",
  "race",
  "flappy",
  "simon",
  "puzzle",
  "hash",
  "catch",
  "snake",
  "whack",
  "g2048",
  "tower",
  "tetris",
  "breakout",
  "space",
  "mines",
  "code",
  "timber",
  "punch",
  "cook",
  "fish",
  "jump",
  "crossy",
  "wario",
  "moorhuhn",
  "hexflow",
  "arrowescape",
] as const;
export type GameKind = (typeof GAME_KINDS)[number];
// Spiele, die im Smart Contract ueber kind=2 den AGI-Wert trainieren (alle anderen trainieren INT)
export const AGI_GAMES: ReadonlySet<GameKind> = new Set([
  "race",
  "flappy",
  "catch",
  "snake",
  "whack",
  "tower",
  "breakout",
  "space",
  "timber",
  "punch",
  "jump",
  "crossy",
  "moorhuhn",
]);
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
  return { ok, moves: moves.length, xp: ok ? Math.max(8, MAX_XP - 3 * misses) : 0 };
}

// ------------------------------------------------------------------ Quiz (Stoff aus dem BDL-Kurs)

export type Question = { q: string; options: string[]; answer: number; why: string };

export const QUIZ: Question[] = [
  { q: "Was garantiert eine kryptografische Hashfunktion NICHT?", options: ["Kollisionsresistenz", "Einwegeigenschaft", "Verschlüsselung der Daten", "Feste Ausgabelänge"], answer: 2 , why: "Ein Hash ist eine Einwegfunktion: aus dem Hash lassen sich die Daten nicht zurückgewinnen – auch nicht mit Schlüssel. Verschlüsselung ist umkehrbar, Hashing nicht." },
  { q: "Womit wird eine digitale Signatur geprüft?", options: ["Mit dem Private Key", "Mit dem Public Key", "Mit dem Seed", "Mit dem Blockhash"], answer: 1 , why: "Signiert wird mit dem geheimen Private Key, prüfen kann jeder mit dem öffentlichen Public Key." },
  { q: "Wozu dient ein Merkle Tree in einem Block?", options: ["Transaktionen effizient beweisen", "Mining beschleunigen", "Wallets verschlüsseln", "Gas berechnen"], answer: 0 , why: "Der Merkle Root fasst alle Transaktionen in einem Hash zusammen. Mit wenigen Hashes (Merkle-Pfad) beweist man, dass eine Transaktion im Block steckt." },
  { q: "Wie gross ist ein Merkle-Beweis bei n Transaktionen?", options: ["O(1)", "O(log n)", "O(n)", "O(n²)"], answer: 1 , why: "Pro Baumebene braucht es einen Geschwister-Hash. Ein Binärbaum mit n Blättern hat log₂ n Ebenen → O(log n)." },
  { q: "Was bestimmt bei Bitcoin die gültige Chain?", options: ["Die längste/schwerste Chain", "Die neueste Chain", "Der Dozent", "Die Chain mit den meisten Wallets"], answer: 0 , why: "Nakamoto-Konsens: Gültig ist die Chain mit der meisten kumulierten Arbeit (Proof-of-Work), meist die längste." },
  { q: "Was ist die Nonce beim Proof-of-Work?", options: ["Eine Wallet-Adresse", "Ein Wert, den Miner variieren", "Die Blockgrösse", "Ein Smart Contract"], answer: 1 , why: "Miner ändern die Nonce im Block-Header so lange, bis der Hash unter dem Zielwert (Difficulty) liegt." },
  { q: "Welches Modell nutzt Ethereum für Kontostände?", options: ["UTXO", "Account-Modell", "DAG", "Merkle-Liste"], answer: 1 , why: "Ethereum speichert pro Adresse einen Kontostand und Nonce (Account-Modell) statt einzelner unverbrauchter Outputs." },
  { q: "Welches Modell nutzt Bitcoin?", options: ["Account-Modell", "UTXO", "eUTXO", "Patricia Trie"], answer: 1 , why: "Bitcoin kennt keine Kontostände: Guthaben = Summe der unverbrauchten Transaktions-Outputs (UTXO)." },
  { q: "Welche Datenstruktur speichert den Ethereum-State?", options: ["Merkle Patricia Trie", "Binärbaum", "Hashtabelle ohne Beweise", "Linked List"], answer: 0 , why: "Der Merkle Patricia Trie verbindet Merkle-Beweise mit effizienter Schlüssel-Suche; sein Root steht im Block-Header (stateRoot)." },
  { q: "Wofür steht ERC-721?", options: ["Fungible Token", "Non-Fungible Token", "Soulbound Token", "Stablecoin"], answer: 1 , why: "ERC-721 ist der Standard für Non-Fungible Tokens: jedes Token hat eine eigene ID und ist einzigartig – wie jedes BDL Pet." },
  { q: "Was macht ERC-6551 (Token Bound Account)?", options: ["Gibt jedem NFT eine eigene Wallet", "Verbrennt NFTs", "Macht NFTs fungibel", "Ersetzt MetaMask"], answer: 0 , why: "ERC-6551 gibt jedem NFT eine eigene Smart-Contract-Wallet. So besitzt dein Pet seinen Rucksack selbst." },
  { q: "Warum sind Trophäen in BDL Pets soulbound?", options: ["Damit Historie nicht käuflich ist", "Damit sie billiger sind", "Weil ERC-721 es verlangt", "Damit sie verschwinden"], answer: 0 , why: "Soulbound = nicht übertragbar. So kann niemand Siege kaufen – die Urkunde zeigt echte Erfolge des Pets." },
  { q: "Was verhindert Commit-Reveal im Turnier?", options: ["Dass der Organizer den Zufall nachträglich wählt", "Dass Gas anfällt", "Dass Pets fusionieren", "Dass jemand teilnimmt"], answer: 0 , why: "Der Organizer legt sich vorab mit einem Hash (Commit) auf den Seed fest. Später offenlegen (Reveal) geht nur mit genau diesem Seed – nachträglich schummeln unmöglich." },
  { q: "Was ist Gas in Ethereum?", options: ["Ein Token", "Mass für Rechenaufwand", "Ein Konsensverfahren", "Ein Wallet-Typ"], answer: 1 , why: "Gas misst den Rechenaufwand einer Transaktion. Bezahlt wird Gas × Gaspreis – das schützt das Netz vor Endlosschleifen und Spam." },
  { q: "Was ist bei Proof-of-Stake die Grundlage der Blockauswahl?", options: ["Rechenleistung", "Hinterlegter Einsatz (Stake)", "Alter des Accounts", "Anzahl Transaktionen"], answer: 1 , why: "Bei PoS wählt das Protokoll Validatoren nach hinterlegtem Einsatz (Stake) – wer betrügt, verliert ihn (Slashing)." },
  { q: "Ab welchem Anteil ehrlicher Validatoren ist Casper FFG sicher?", options: ["> 1/2", "> 2/3", "> 1/3", "100 %"], answer: 1 , why: "Finalität braucht eine Zweidrittelmehrheit (Supermajority). Solange mehr als 2/3 des Stakes ehrlich ist, gibt es keine widersprüchlichen finalen Blöcke." },
  { q: "Was ist RANDAO in Ethereum?", options: ["Zufallsquelle aus Validator-Beiträgen", "Eine DAO", "Ein Token-Standard", "Ein Mining-Pool"], answer: 0 , why: "Jeder Validator steuert einen Zufallsbeitrag bei; gemischt ergeben sie die Zufallsquelle für die Auswahl künftiger Proposer." },
  { q: "Was bedeutet 'Not your keys, not your coins'?", options: ["Wer die Keys hat, kontrolliert die Coins", "Coins brauchen keine Keys", "Börsen sind immer sicher", "Keys sind öffentlich"], answer: 0 , why: "Wer den Private Key besitzt, kontrolliert die Coins. Liegen sie auf einer Börse, hat die Börse die Kontrolle." },
  { q: "Warum geht der Standort im Turnier NICHT on-chain?", options: ["Ledger ist öffentlich und permanent", "Zu wenig Speicher", "GPS ist verboten", "Solidity kennt keine Zahlen"], answer: 0 , why: "Alles on-chain ist öffentlich und bleibt für immer. GPS-Daten wären Datenschutz-Problem – darum prüft ein Check-in-Dienst und signiert nur die Zone." },
  { q: "Was prüft EIP-712?", options: ["Strukturierte, lesbare Signaturen", "Blockgrösse", "Token-Preise", "Netzwerk-Latenz"], answer: 0 , why: "EIP-712 definiert strukturierte Signaturen: MetaMask zeigt lesbar an, was man signiert, statt eines kryptischen Hex-Strings." },
  { q: "Was ist ein Cardano Slot Leader?", options: ["Darf im Slot einen Block erstellen", "Ein Wallet", "Ein Smart Contract", "Ein Miner bei Bitcoin"], answer: 0 , why: "Cardano (Ouroboros) teilt die Zeit in Slots. Pro Slot wird per Stake-gewichtetem Los ein Slot Leader bestimmt, der einen Block erstellen darf." },
  { q: "Warum lohnt es sich bei Cardano nicht, einen Pool aufzuteilen?", options: ["Gewinnwahrscheinlichkeit bleibt gleich", "Es ist verboten", "Es kostet Gas", "Pools sind immer gleich gross"], answer: 0 , why: "Die Chance, Slot Leader zu werden, ist proportional zum Stake. Zwei halbe Pools haben zusammen dieselbe Chance wie ein ganzer." },
  { q: "Was passiert beim Burn eines NFT?", options: ["Es wird dauerhaft vernichtet", "Es wird kopiert", "Es wird verkauft", "Es wird gesperrt und später zurückgegeben"], answer: 0 , why: "Burn = Token wird an keine Adresse mehr gebunden und existiert nicht mehr. Bei BDL Pets passiert das beim Fusionieren und Freilassen." },
  { q: "Wo liegt bei BDL Pets das Bild des Pets?", options: ["On-chain, aus der DNA erzeugt", "Auf IPFS", "Auf einem ZHAW-Server", "In MetaMask"], answer: 0 , why: "Der PetRenderer-Contract zeichnet das Bild direkt on-chain aus der DNA – kein externer Server, kein IPFS nötig." },
];

export const QUIZ_LEN = 8;

/** 8 Fragen aus dem Seed (ohne Wiederholung), Antwortreihenfolge pro Frage neu gemischt */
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
  return { ok: answers.length === QUIZ_LEN, correct, xp: answers.length === QUIZ_LEN ? correct * 5 : 0 };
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
  maxTicks: 1000, // 40 s (gemuetliche Luecke, laengere Strecke fuer 40 XP)
  height: 1000, // Spielfeldhoehe in Einheiten (0 = oben)
  gravity: 4,
  flap: -38, // Geschwindigkeit nach einem Fluegelschlag
  maxFall: 40,
  gapHalf: 200, // faire Lueckenhoehe
  r: 45, // Trefferradius des Pets
  pipeHalf: 3, // Ticks, die eine Roehre das Pet ueberdeckt (vor/nach)
  firstPipe: 60,
};

export type FlappyPipe = { t: number; g: number }; // t = Tick, an dem die Roehre beim Pet ist; g = Lueckenmitte

/** Roehren aus dem Seed. Werden ueber den Flug enger & abwechslungsreicher, bleiben aber schaffbar. */
export function flappyPipes(seed: string): FlappyPipe[] {
  const r = rng(seed);
  const out: FlappyPipe[] = [];
  let g = 500;
  let t = FLAPPY.firstPipe;
  while (t < FLAPPY.maxTicks) {
    const prog = t / FLAPPY.maxTicks; // 0 -> 1
    const swing = 360 + prog * 180;
    g = Math.max(250, Math.min(750, g + Math.floor((r() - 0.5) * swing)));
    out.push({ t, g });
    const baseStep = Math.round(44 - prog * 14); // 44 -> 30 Ticks Abstand
    t += baseStep + Math.floor(r() * 10);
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
  return { ok: s.passed > 0, ticks: s.ticks, passed: s.passed, xp: Math.min(MAX_XP, Math.floor(s.passed * 2.5)) };
}

// ------------------------------------------------------------------ Simon Says

export const SIMON = { colors: 4, maxLen: 14, stepMs: 540 };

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
  const xp = rounds >= SIMON.maxLen ? MAX_XP : Math.min(MAX_XP, Math.floor(rounds * 2.8));
  return { ok: rounds > 0, rounds, xp };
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
  // Fair: <= 28 Zuege = volle 40 XP; pro 3 Zuege darueber 1 XP weniger, mindestens 10
  return { ok, moves: moves.length, xp: ok ? Math.max(10, Math.min(MAX_XP, MAX_XP - Math.floor(Math.max(0, moves.length - 28) / 3))) : 0 };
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

export const CATCH = { lanes: 5, tickMs: 50, maxTicks: 700, fallTicks: 24, lives: 3 };
export type CatchDrop = { t: number; lane: number; kind: 0 | 1 | 2 }; // 0 Apfel (+1), 1 Stern (+2), 2 Bombe (-1 Leben)

export function catchDrops(seed: string): CatchDrop[] {
  const r = rng(seed);
  const out: CatchDrop[] = [];
  let t = 28;
  while (t < CATCH.maxTicks - 6) {
    const prog = t / CATCH.maxTicks; // 0 -> 1: startet locker, wird spuerbar flotter & mehr Bomben
    const lane = Math.floor(r() * CATCH.lanes);
    const bombChance = 0.16 + prog * 0.18; // 16 % -> 34 % Bomben
    const starChance = 0.2;
    const roll = r();
    const kind: 0 | 1 | 2 = roll < bombChance ? 2 : roll < bombChance + starChance ? 1 : 0;
    out.push({ t, lane, kind });
    const baseGap = Math.round(16 - prog * 9); // 16 -> 7 Ticks
    t += baseGap + Math.floor(r() * 6);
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
  return { ok: s.score > 0, ticks: s.ticks, score: s.score, xp: Math.min(MAX_XP, Math.floor(s.score * 1.5)) };
}

// ------------------------------------------------------------------ Pet-Snake (10x10 Grid, deterministische Aepfel)

export const SNAKE = { size: 10, stepMs: 185, minStepMs: 82, maxSteps: 650 };
/** Wird mit jedem gegessenen Apfel spuerbar schneller (185 ms -> 82 ms) */
export function snakeStepMs(eaten: number): number {
  return Math.max(SNAKE.minStepMs, SNAKE.stepMs - eaten * 5);
}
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
  let durationMs = 0;
  for (; step < SNAKE.maxSteps; step++) {
    durationMs += snakeStepMs(eaten);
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
  return { steps: step, eaten, durationMs };
}

export function snakeResult(seed: string, turns: [number, number][]) {
  if (!Array.isArray(turns) || turns.length > SNAKE.maxSteps) return { ok: false, steps: 0, eaten: 0, durationMs: 0, xp: 0 };
  const s = snakeSimulate(seed, turns);
  return { ok: s.eaten > 0, steps: s.steps, eaten: s.eaten, durationMs: s.durationMs, xp: Math.min(MAX_XP, s.eaten * 2) };
}

// ------------------------------------------------------------------ Ziel-Jagd / Whack-a-Bug (3x3, 28 s, wird schneller)

export const WHACK = { holes: 9, tickMs: 100, maxTicks: 280 };
export type WhackSpawn = { id: number; t: number; dur: number; hole: number; kind: 0 | 1 | 2 }; // 0 Bug (+1), 1 Gold-Coin (+2), 2 Bombe (-2)

export function whackSpawns(seed: string): WhackSpawn[] {
  const r = rng(seed);
  const out: WhackSpawn[] = [];
  let t = 6;
  let id = 0;
  let lastHole = -1;
  while (t < WHACK.maxTicks - 10) {
    const prog = t / WHACK.maxTicks; // 0 -> 1: am Anfang 1.4 s sichtbar, gegen Ende nur noch 0.8 s
    let hole = Math.floor(r() * WHACK.holes);
    if (hole === lastHole) hole = (hole + 1) % WHACK.holes;
    lastHole = hole;
    const bombChance = 0.14 + prog * 0.16; // 14 % -> 30 % Bomben
    const roll = r();
    const kind: 0 | 1 | 2 = roll < bombChance ? 2 : roll < bombChance + 0.2 ? 1 : 0;
    const baseDur = Math.round(14 - prog * 6); // 14 -> 8 Ticks
    const dur = Math.max(6, kind === 1 ? baseDur - 2 : baseDur);
    out.push({ id: id++, t, dur, hole, kind });
    const baseStep = Math.round(10 - prog * 5); // 10 -> 5 Ticks Pause
    t += baseStep + Math.floor(r() * 3);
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
  return { ok: score > 0, score, xp: Math.min(MAX_XP, score * 2) };
}

// ------------------------------------------------------------------ 2048 Retro (4x4, deterministische Spawns)

export const G2048 = { n: 4, maxMoves: 600, minMs: 6000 };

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
  if (maxTile >= 512) return MAX_XP;
  if (maxTile >= 256) return 30;
  if (maxTile >= 128) return 20;
  if (maxTile >= 64) return 12;
  if (maxTile >= 32) return 6;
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

// ------------------------------------------------------------------ Pet-Turm (Tower Stack)

export const TOWER = {
  width: 300,
  baseW: 120,
  baseX: 90,
  tickMs: 20,
  maxLevels: 45,
  maxTickPerLevel: 1500,
  minBlockW: 10,
  perfectTol: 5,
  growStep: 6,
};

export function towerSpeed(level: number): number {
  return Math.min(9.0, 2.4 + level * 0.32);
}

export function towerBlockX(level: number, tick: number, w: number): number {
  const range = TOWER.width - w;
  if (range <= 0) return 0;
  const dist = tick * towerSpeed(level);
  const phase = dist % (2 * range);
  const pos = phase <= range ? phase : 2 * range - phase;
  return level % 2 === 0 ? pos : range - pos;
}

export function towerDrop(prevX: number, prevW: number, level: number, tick: number, combo: number) {
  const curX = towerBlockX(level, tick, prevW);
  if (Math.abs(curX - prevX) <= TOWER.perfectTol) {
    const nextCombo = combo + 1;
    const nextW = nextCombo >= 3 ? Math.min(TOWER.baseW, prevW + TOWER.growStep) : prevW;
    const nextX = Math.max(0, Math.min(TOWER.width - nextW, prevX - (nextW - prevW) / 2));
    return { hit: true, perfect: true, x: nextX, w: nextW, curX, combo: nextCombo };
  }
  const left = Math.max(prevX, curX);
  const right = Math.min(prevX + prevW, curX + prevW);
  const overlap = right - left;
  if (overlap < TOWER.minBlockW) {
    return { hit: false, perfect: false, x: curX, w: 0, curX, combo: 0 };
  }
  return { hit: true, perfect: false, x: left, w: overlap, curX, combo: 0 };
}

export function towerXp(stacked: number, perfects: number): number {
  if (stacked <= 0) return 0;
  return Math.min(MAX_XP, stacked * 2 + Math.floor(perfects / 2));
}

export function towerResult(_seed: string, dropTicks: number[]) {
  if (!Array.isArray(dropTicks) || dropTicks.length === 0 || dropTicks.length > TOWER.maxLevels) {
    return { ok: false, stacked: 0, perfects: 0, totalTicks: 0, xp: 0 };
  }
  let prevX = TOWER.baseX;
  let prevW = TOWER.baseW;
  let combo = 0;
  let stacked = 0;
  let perfects = 0;
  let totalTicks = 0;
  for (let level = 0; level < dropTicks.length; level++) {
    const t = dropTicks[level];
    if (!Number.isInteger(t) || t < 1 || t > TOWER.maxTickPerLevel) {
      return { ok: false, stacked: 0, perfects: 0, totalTicks: 0, xp: 0 };
    }
    totalTicks += t;
    const res = towerDrop(prevX, prevW, level, t, combo);
    if (!res.hit) break;
    stacked++;
    if (res.perfect) perfects++;
    prevX = res.x;
    prevW = res.w;
    combo = res.combo;
  }
  const xp = towerXp(stacked, perfects);
  return { ok: xp > 0, stacked, perfects, totalTicks, xp };
}

// ------------------------------------------------------------------ Pet-Tetris (10x18, 7-Bag + BFS-Pruefung)

export const TETRIS = { cols: 10, rows: 18, maxPieces: 150, minMs: 4000 };

// 7 klassische Tetrominos mit jeweils 4 Drehungen als [dx, dy]-Zellen
export const TETRIS_SHAPES: readonly (readonly (readonly [number, number][])[])[] = [
  // 0: I (Cyan)
  [
    [[0, 1], [1, 1], [2, 1], [3, 1]],
    [[2, 0], [2, 1], [2, 2], [2, 3]],
    [[0, 2], [1, 2], [2, 2], [3, 2]],
    [[1, 0], [1, 1], [1, 2], [1, 3]],
  ],
  // 1: O (Gold)
  [
    [[1, 0], [2, 0], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [2, 1]],
  ],
  // 2: T (Lila)
  [
    [[1, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [1, 1], [2, 1], [1, 2]],
    [[0, 1], [1, 1], [2, 1], [1, 2]],
    [[1, 0], [0, 1], [1, 1], [1, 2]],
  ],
  // 3: S (Gruen)
  [
    [[1, 0], [2, 0], [0, 1], [1, 1]],
    [[1, 0], [1, 1], [2, 1], [2, 2]],
    [[1, 1], [2, 1], [0, 2], [1, 2]],
    [[0, 0], [0, 1], [1, 1], [1, 2]],
  ],
  // 4: Z (Pink/Rot)
  [
    [[0, 0], [1, 0], [1, 1], [2, 1]],
    [[2, 0], [1, 1], [2, 1], [1, 2]],
    [[0, 1], [1, 1], [1, 2], [2, 2]],
    [[1, 0], [0, 1], [1, 1], [0, 2]],
  ],
  // 5: J (Blau)
  [
    [[0, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [1, 2]],
    [[0, 1], [1, 1], [2, 1], [2, 2]],
    [[1, 0], [1, 1], [0, 2], [1, 2]],
  ],
  // 6: L (Orange)
  [
    [[2, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [1, 1], [1, 2], [2, 2]],
    [[0, 1], [1, 1], [2, 1], [0, 2]],
    [[0, 0], [1, 0], [1, 1], [1, 2]],
  ],
];

export const TETRIS_KICKS = [0, -1, 1, -2, 2] as const;

export function tetrisBag(seed: string, count = TETRIS.maxPieces + 5): number[] {
  const r = rng(seed);
  const out: number[] = [];
  while (out.length < count) {
    const bag = [0, 1, 2, 3, 4, 5, 6];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    out.push(...bag);
  }
  return out.slice(0, count);
}

export function tetrisCollides(board: number[], piece: number, rot: number, x: number, y: number): boolean {
  const cells = TETRIS_SHAPES[piece][rot & 3];
  for (const [dx, dy] of cells) {
    const cx = x + dx;
    const cy = y + dy;
    if (cx < 0 || cx >= TETRIS.cols || cy < 0 || cy >= TETRIS.rows) return true;
    if (board[cy * TETRIS.cols + cx] !== 0) return true;
  }
  return false;
}

export function tetrisGhostY(board: number[], piece: number, rot: number, x: number, y: number): number {
  let gy = y;
  while (!tetrisCollides(board, piece, rot, x, gy + 1)) gy++;
  return gy;
}

export function tetrisLockAndClear(board: number[], piece: number, rot: number, x: number, y: number) {
  const next = [...board];
  for (const [dx, dy] of TETRIS_SHAPES[piece][rot & 3]) {
    next[(y + dy) * TETRIS.cols + (x + dx)] = piece + 1;
  }
  const clearedRows: number[] = [];
  const kept: number[] = [];
  for (let row = 0; row < TETRIS.rows; row++) {
    const start = row * TETRIS.cols;
    let full = true;
    for (let c = 0; c < TETRIS.cols; c++) {
      if (next[start + c] === 0) {
        full = false;
        break;
      }
    }
    if (full) clearedRows.push(row);
    else kept.push(...next.slice(start, start + TETRIS.cols));
  }
  const cleared = clearedRows.length;
  const padded = [...Array(cleared * TETRIS.cols).fill(0), ...kept];
  return { board: padded, cleared, clearedRows };
}

/** Prueft per BFS (max 720 Zustaende), ob eine Position vom Spawn aus legal erreichbar ist */
export function tetrisReachable(board: number[], piece: number, targetRot: number, targetX: number, targetY: number): boolean {
  if (tetrisCollides(board, piece, targetRot, targetX, targetY)) return false;
  if (!tetrisCollides(board, piece, targetRot, targetX, targetY + 1)) return false; // muss aufliegen
  const sx = 3;
  const sy = 0;
  if (tetrisCollides(board, piece, 0, sx, sy)) return false;

  const key = (x: number, y: number, r: number) => ((y * (TETRIS.cols + 6) + (x + 3)) << 2) | r;
  const seen = new Set<number>([key(sx, sy, 0)]);
  const queue: [number, number, number][] = [[sx, sy, 0]];
  let head = 0;
  while (head < queue.length) {
    const [x, y, r] = queue[head++];
    if (x === targetX && y === targetY && r === (targetRot & 3)) return true;

    const push = (nx: number, ny: number, nr: number) => {
      if (tetrisCollides(board, piece, nr, nx, ny)) return;
      const k = key(nx, ny, nr);
      if (!seen.has(k)) {
        seen.add(k);
        queue.push([nx, ny, nr]);
      }
    };
    push(x - 1, y, r);
    push(x + 1, y, r);
    push(x, y + 1, r);
    for (const dr of [1, 3]) {
      const nr = (r + dr) & 3;
      for (const kx of TETRIS_KICKS) {
        if (!tetrisCollides(board, piece, nr, x + kx, y)) {
          push(x + kx, y, nr);
          break;
        }
      }
    }
  }
  return false;
}

export function tetrisXp(lines: number, placed: number): number {
  if (lines === 0 && placed < 10) return 0;
  return Math.min(MAX_XP, lines * 4 + Math.min(4, Math.floor(placed / 10) * 2));
}

export type TetrisPlacement = { rot: number; x: number; y: number };

export function tetrisResult(seed: string, placements: TetrisPlacement[]) {
  if (!Array.isArray(placements) || placements.length === 0 || placements.length > TETRIS.maxPieces) {
    return { ok: false, lines: 0, placed: 0, score: 0, xp: 0 };
  }
  const bag = tetrisBag(seed, placements.length);
  let board = Array(TETRIS.cols * TETRIS.rows).fill(0) as number[];
  let lines = 0;
  let score = 0;
  const linePts = [0, 100, 300, 500, 800];
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    if (!p || !Number.isInteger(p.rot) || !Number.isInteger(p.x) || !Number.isInteger(p.y)) {
      return { ok: false, lines: 0, placed: 0, score: 0, xp: 0 };
    }
    const piece = bag[i];
    const rot = p.rot & 3;
    if (!tetrisReachable(board, piece, rot, p.x, p.y)) {
      return { ok: false, lines: 0, placed: 0, score: 0, xp: 0 };
    }
    const res = tetrisLockAndClear(board, piece, rot, p.x, p.y);
    board = res.board;
    lines += res.cleared;
    score += (linePts[res.cleared] ?? 800) + 10;
  }
  const xp = tetrisXp(lines, placements.length);
  return { ok: xp > 0, lines, placed: placements.length, score, xp };
}

// ------------------------------------------------------------------ Pet-Breakout (Brick Breaker, fixe Ticks)

export const BREAKOUT = {
  w: 324,
  h: 380,
  paddleW: 72,
  paddleH: 12,
  paddleY: 344,
  paddleSpeed: 7,
  ballR: 6,
  cols: 8,
  rows: 5,
  brickW: 34,
  brickH: 18,
  brickGap: 4,
  marginX: 12,
  brickTop: 42,
  tickMs: 16,
  maxTicks: 4600,
  lives: 3,
};

export type BreakoutBrick = {
  id: number;
  row: number;
  col: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  bonus: boolean;
};

export type BreakoutState = {
  tick: number;
  paddleX: number;
  ballX: number;
  ballY: number;
  vx: number;
  vy: number;
  serveTicks: number;
  lives: number;
  score: number;
  broken: number;
  done: boolean;
  won: boolean;
  bricks: BreakoutBrick[];
  serveDirs: number[];
  serveIdx: number;
  lastHit?: { x: number; y: number; row: number; bonus: boolean } | null;
};

export function breakoutInit(seed: string): BreakoutState {
  const r = rng(seed);
  const bricks: BreakoutBrick[] = [];
  const total = BREAKOUT.rows * BREAKOUT.cols;
  const bonusSet = new Set<number>();
  while (bonusSet.size < 6) bonusSet.add(Math.floor(r() * total));

  let id = 0;
  for (let row = 0; row < BREAKOUT.rows; row++) {
    for (let col = 0; col < BREAKOUT.cols; col++) {
      const x = BREAKOUT.marginX + col * (BREAKOUT.brickW + BREAKOUT.brickGap);
      const y = BREAKOUT.brickTop + row * (BREAKOUT.brickH + BREAKOUT.brickGap);
      const maxHp = row === 0 ? 2 : 1;
      bricks.push({ id, row, col, x, y, hp: maxHp, maxHp, bonus: bonusSet.has(id) });
      id++;
    }
  }
  const serveDirs = Array.from({ length: 6 }, () => (r() < 0.5 ? -1 : 1) * (1.5 + r() * 1.1));
  const paddleX = Math.round((BREAKOUT.w - BREAKOUT.paddleW) / 2);
  return {
    tick: 0,
    paddleX,
    ballX: paddleX + BREAKOUT.paddleW / 2,
    ballY: BREAKOUT.paddleY - BREAKOUT.ballR - 1,
    vx: 0,
    vy: 0,
    serveTicks: 30,
    lives: BREAKOUT.lives,
    score: 0,
    broken: 0,
    done: false,
    won: false,
    bricks,
    serveDirs,
    serveIdx: 0,
    lastHit: null,
  };
}

export function breakoutStep(s: BreakoutState, targetX: number): BreakoutState {
  if (s.done) return s;
  s.lastHit = null;
  s.tick++;

  const clampedTarget = Math.max(0, Math.min(BREAKOUT.w - BREAKOUT.paddleW, targetX));
  const diff = clampedTarget - s.paddleX;
  if (Math.abs(diff) <= BREAKOUT.paddleSpeed) s.paddleX = clampedTarget;
  else s.paddleX += Math.sign(diff) * BREAKOUT.paddleSpeed;

  if (s.serveTicks > 0) {
    s.serveTicks--;
    s.ballX = s.paddleX + BREAKOUT.paddleW / 2;
    s.ballY = BREAKOUT.paddleY - BREAKOUT.ballR - 1;
    if (s.serveTicks === 0) {
      const dx = s.serveDirs[s.serveIdx % s.serveDirs.length];
      s.serveIdx++;
      s.vx = dx;
      s.vy = -4.2;
    }
    if (s.tick >= BREAKOUT.maxTicks) s.done = true;
    return s;
  }

  s.ballX += s.vx;
  s.ballY += s.vy;

  // Waende
  if (s.ballX - BREAKOUT.ballR < 0) {
    s.ballX = BREAKOUT.ballR;
    s.vx = Math.abs(s.vx);
  } else if (s.ballX + BREAKOUT.ballR > BREAKOUT.w) {
    s.ballX = BREAKOUT.w - BREAKOUT.ballR;
    s.vx = -Math.abs(s.vx);
  }
  if (s.ballY - BREAKOUT.ballR < 0) {
    s.ballY = BREAKOUT.ballR;
    s.vy = Math.abs(s.vy);
  }

  // Paddle
  if (
    s.vy > 0 &&
    s.ballY + BREAKOUT.ballR >= BREAKOUT.paddleY &&
    s.ballY - BREAKOUT.ballR <= BREAKOUT.paddleY + BREAKOUT.paddleH &&
    s.ballX + BREAKOUT.ballR >= s.paddleX - 2 &&
    s.ballX - BREAKOUT.ballR <= s.paddleX + BREAKOUT.paddleW + 2
  ) {
    const rel = Math.max(-0.85, Math.min(0.85, (s.ballX - (s.paddleX + BREAKOUT.paddleW / 2)) / (BREAKOUT.paddleW / 2)));
    const speed = Math.min(6.6, 4.0 + s.broken * 0.065);
    const angle = rel * 1.15;
    s.vx = Math.sin(angle) * speed;
    s.vy = -Math.cos(angle) * speed;
    s.ballY = BREAKOUT.paddleY - BREAKOUT.ballR - 0.5;
  }

  // Steine
  for (const b of s.bricks) {
    if (b.hp <= 0) continue;
    if (
      s.ballX + BREAKOUT.ballR >= b.x &&
      s.ballX - BREAKOUT.ballR <= b.x + BREAKOUT.brickW &&
      s.ballY + BREAKOUT.ballR >= b.y &&
      s.ballY - BREAKOUT.ballR <= b.y + BREAKOUT.brickH
    ) {
      const overlapL = s.ballX + BREAKOUT.ballR - b.x;
      const overlapR = b.x + BREAKOUT.brickW - (s.ballX - BREAKOUT.ballR);
      const overlapT = s.ballY + BREAKOUT.ballR - b.y;
      const overlapB = b.y + BREAKOUT.brickH - (s.ballY - BREAKOUT.ballR);
      const minX = Math.min(overlapL, overlapR);
      const minY = Math.min(overlapT, overlapB);
      if (minX < minY) s.vx = -s.vx;
      else s.vy = -s.vy;

      b.hp--;
      s.lastHit = { x: b.x + BREAKOUT.brickW / 2, y: b.y + BREAKOUT.brickH / 2, row: b.row, bonus: b.bonus };
      if (b.hp === 0) {
        s.broken++;
        s.score += b.bonus ? 2 : 1;
      }
      break;
    }
  }

  if (s.broken >= s.bricks.length) {
    s.done = true;
    s.won = true;
    return s;
  }

  // Verpasst
  if (s.ballY - BREAKOUT.ballR > BREAKOUT.h) {
    s.lives--;
    if (s.lives <= 0) {
      s.done = true;
      return s;
    }
    s.serveTicks = 40;
    s.vx = 0;
    s.vy = 0;
    s.ballX = s.paddleX + BREAKOUT.paddleW / 2;
    s.ballY = BREAKOUT.paddleY - BREAKOUT.ballR - 1;
  }

  if (s.tick >= BREAKOUT.maxTicks) s.done = true;
  return s;
}

export function breakoutXp(score: number, won: boolean): number {
  if (won) return MAX_XP;
  if (score <= 0) return 0;
  return Math.min(36, Math.floor(score * 0.75));
}

export function breakoutResult(seed: string, answer: { moves: [number, number][]; endTick: number }) {
  if (!answer || !Array.isArray(answer.moves) || !Number.isInteger(answer.endTick)) {
    return { ok: false, broken: 0, score: 0, ticks: 0, won: false, xp: 0 };
  }
  const maxT = Math.max(0, Math.min(BREAKOUT.maxTicks, answer.endTick));
  const state = breakoutInit(seed);
  let targetX = state.paddleX;
  let mi = 0;
  const moves = answer.moves;
  for (let t = 0; t < maxT && !state.done; t++) {
    while (mi < moves.length && Array.isArray(moves[mi]) && moves[mi][0] <= t) {
      const tx = Number(moves[mi][1]);
      if (Number.isFinite(tx)) targetX = tx;
      mi++;
    }
    breakoutStep(state, targetX);
  }
  const xp = breakoutXp(state.score, state.won);
  return { ok: xp > 0, broken: state.broken, score: state.score, ticks: state.tick, won: state.won, xp };
}

// ------------------------------------------------------------------ Space-Pet (Pixel Invaders, fixe Ticks)

export const SPACE = {
  w: 320,
  h: 380,
  shipW: 34,
  shipH: 26,
  shipY: 334,
  shipSpeed: 6,
  fireEvery: 14,
  alienW: 28,
  alienH: 20,
  cols: 6,
  rows: 3,
  tickMs: 20,
  maxTicks: 3200,
  lives: 3,
};

export type SpaceAlien = { id: number; row: number; col: number; x: number; y: number; hp: number; kind: number };
export type SpaceBullet = { x: number; y: number; vy: number; enemy: boolean };
export type SpaceUfo = { x: number; y: number; vx: number; active: boolean };

export type SpaceState = {
  tick: number;
  shipX: number;
  lives: number;
  invuln: number;
  wave: number;
  kills: number;
  ufos: number;
  done: boolean;
  alienDir: number;
  aliens: SpaceAlien[];
  bullets: SpaceBullet[];
  ufo: SpaceUfo | null;
  shotOrder: number[];
  shotIdx: number;
  nextShotTick: number;
  nextUfoTick: number;
  hitEvents: { x: number; y: number; color: string }[];
};

function spawnSpaceWave(wave: number): SpaceAlien[] {
  const aliens: SpaceAlien[] = [];
  let id = wave * 100;
  for (let row = 0; row < SPACE.rows; row++) {
    for (let col = 0; col < SPACE.cols; col++) {
      const hp = wave >= 2 && row === 0 ? 2 : 1;
      aliens.push({
        id: id++,
        row,
        col,
        x: 34 + col * 44,
        y: 52 + row * 34,
        hp,
        kind: row,
      });
    }
  }
  return aliens;
}

export function spaceInit(seed: string): SpaceState {
  const r = rng(seed);
  const shotOrder = Array.from({ length: 160 }, () => Math.floor(r() * SPACE.cols));
  return {
    tick: 0,
    shipX: Math.round((SPACE.w - SPACE.shipW) / 2),
    lives: SPACE.lives,
    invuln: 0,
    wave: 1,
    kills: 0,
    ufos: 0,
    done: false,
    alienDir: 1,
    aliens: spawnSpaceWave(1),
    bullets: [],
    ufo: null,
    shotOrder,
    shotIdx: 0,
    nextShotTick: 32,
    nextUfoTick: 220,
    hitEvents: [],
  };
}

export function spaceStep(s: SpaceState, targetX: number): SpaceState {
  if (s.done) return s;
  s.hitEvents = [];
  s.tick++;
  if (s.invuln > 0) s.invuln--;

  // Raumschiff bewegen
  const clamped = Math.max(8, Math.min(SPACE.w - SPACE.shipW - 8, targetX));
  const diff = clamped - s.shipX;
  if (Math.abs(diff) <= SPACE.shipSpeed) s.shipX = clamped;
  else s.shipX += Math.sign(diff) * SPACE.shipSpeed;

  // Auto-Laser
  const playerBullets = s.bullets.filter((b) => !b.enemy).length;
  if (s.tick % SPACE.fireEvery === 1 && playerBullets < 4) {
    s.bullets.push({ x: s.shipX + SPACE.shipW / 2, y: SPACE.shipY - 4, vy: -7.5, enemy: false });
  }

  // UFO spawnen & bewegen
  if (!s.ufo && s.tick >= s.nextUfoTick) {
    const dir = s.shotOrder[s.shotIdx % s.shotOrder.length] % 2 === 0 ? 1 : -1;
    s.ufo = { x: dir === 1 ? -32 : SPACE.w + 32, y: 24, vx: dir * 2.2, active: true };
    s.nextUfoTick = s.tick + 340;
  }
  if (s.ufo) {
    s.ufo.x += s.ufo.vx;
    if (s.ufo.x < -40 || s.ufo.x > SPACE.w + 40) s.ufo = null;
  }

  // Aliens bewegen
  const alive = s.aliens.filter((a) => a.hp > 0);
  if (alive.length === 0) {
    s.wave++;
    s.aliens = spawnSpaceWave(s.wave);
    s.alienDir = 1;
    s.bullets = s.bullets.filter((b) => !b.enemy);
  } else {
    const speed = Math.min(3.5, 0.85 + (s.wave - 1) * 0.45 + (18 - alive.length) * 0.065);
    let edge = false;
    for (const a of alive) {
      a.x += s.alienDir * speed;
      if (a.x <= 8 || a.x + SPACE.alienW >= SPACE.w - 8) edge = true;
    }
    if (edge) {
      s.alienDir = -s.alienDir;
      for (const a of alive) {
        a.y += 14;
        if (a.y + SPACE.alienH >= SPACE.shipY - 4) {
          s.done = true;
          return s;
        }
      }
    }

    // Alien-Schuesse (werden von Welle zu Welle schneller & haeufiger)
    if (s.tick >= s.nextShotTick) {
      const prefCol = s.shotOrder[s.shotIdx % s.shotOrder.length];
      s.shotIdx++;
      // Untersten lebenden Alien in der Spalte (oder naechster lebender) suchen
      let shooter: SpaceAlien | null = null;
      for (let off = 0; off < SPACE.cols; off++) {
        const col = (prefCol + off) % SPACE.cols;
        const inCol = alive.filter((a) => a.col === col);
        if (inCol.length > 0) {
          shooter = inCol.reduce((best, cur) => (cur.y > best.y ? cur : best));
          break;
        }
      }
      if (shooter) {
        s.bullets.push({
          x: shooter.x + SPACE.alienW / 2,
          y: shooter.y + SPACE.alienH + 2,
          vy: Math.min(6.0, 3.4 + (s.wave - 1) * 0.55),
          enemy: true,
        });
      }
      s.nextShotTick = s.tick + Math.max(15, 44 - (s.wave - 1) * 8);
    }
  }

  // Schuesse bewegen & Treffer pruefen
  const nextBullets: SpaceBullet[] = [];
  for (const b of s.bullets) {
    b.y += b.vy;
    if (b.y < -10 || b.y > SPACE.h + 10) continue;

    if (!b.enemy) {
      let hit = false;
      // UFO-Treffer
      if (s.ufo && Math.abs(b.x - s.ufo.x) < 18 && Math.abs(b.y - s.ufo.y) < 12) {
        s.hitEvents.push({ x: s.ufo.x, y: s.ufo.y, color: "#f6c177" });
        s.ufo = null;
        s.ufos++;
        hit = true;
      }
      // Alien-Treffer
      if (!hit) {
        for (const a of s.aliens) {
          if (a.hp <= 0) continue;
          if (b.x >= a.x - 2 && b.x <= a.x + SPACE.alienW + 2 && b.y >= a.y && b.y <= a.y + SPACE.alienH) {
            a.hp--;
            if (a.hp === 0) s.kills++;
            s.hitEvents.push({ x: a.x + SPACE.alienW / 2, y: a.y + SPACE.alienH / 2, color: a.kind === 0 ? "#ff7597" : a.kind === 1 ? "#c77dff" : "#78e08f" });
            hit = true;
            break;
          }
        }
      }
      if (!hit) nextBullets.push(b);
    } else {
      // Treffer auf Pet-Raumschiff
      if (
        s.invuln === 0 &&
        b.x >= s.shipX + 3 &&
        b.x <= s.shipX + SPACE.shipW - 3 &&
        b.y >= SPACE.shipY + 2 &&
        b.y <= SPACE.shipY + SPACE.shipH
      ) {
        s.lives--;
        s.invuln = 50;
        s.hitEvents.push({ x: s.shipX + SPACE.shipW / 2, y: SPACE.shipY + SPACE.shipH / 2, color: "#ff7597" });
        if (s.lives <= 0) {
          s.done = true;
          return s;
        }
      } else {
        nextBullets.push(b);
      }
    }
  }
  s.bullets = nextBullets;

  if (s.tick >= SPACE.maxTicks) s.done = true;
  return s;
}

export function spaceXp(kills: number, ufos: number): number {
  const pts = kills + ufos * 3;
  return pts <= 0 ? 0 : Math.min(MAX_XP, pts);
}

export function spaceResult(seed: string, answer: { moves: [number, number][]; endTick: number }) {
  if (!answer || !Array.isArray(answer.moves) || !Number.isInteger(answer.endTick)) {
    return { ok: false, kills: 0, ufos: 0, wave: 1, ticks: 0, xp: 0 };
  }
  const maxT = Math.max(0, Math.min(SPACE.maxTicks, answer.endTick));
  const state = spaceInit(seed);
  let targetX = state.shipX;
  let mi = 0;
  const moves = answer.moves;
  for (let t = 0; t < maxT && !state.done; t++) {
    while (mi < moves.length && Array.isArray(moves[mi]) && moves[mi][0] <= t) {
      const tx = Number(moves[mi][1]);
      if (Number.isFinite(tx)) targetX = tx;
      mi++;
    }
    spaceStep(state, targetX);
  }
  const xp = spaceXp(state.kills, state.ufos);
  return { ok: xp > 0, kills: state.kills, ufos: state.ufos, wave: state.wave, ticks: state.tick, xp };
}

// ------------------------------------------------------------------ Minen-Suche (8x8 Minesweeper, sicherer Erstklick)

export const MINES = { n: 8, count: 10, safe: 54, minMs: 3500 };

export function minesLayout(seed: string, firstIdx: number): boolean[] {
  const n = MINES.n;
  const r0 = Math.floor(firstIdx / n);
  const c0 = firstIdx % n;
  const pool: number[] = [];
  for (let i = 0; i < n * n; i++) {
    const r = Math.floor(i / n);
    const c = i % n;
    if (Math.abs(r - r0) <= 1 && Math.abs(c - c0) <= 1) continue;
    pool.push(i);
  }
  const rnd = rng(`${seed}:${firstIdx}`);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const mines = Array(n * n).fill(false) as boolean[];
  for (let i = 0; i < MINES.count; i++) mines[pool[i]] = true;
  return mines;
}

export function minesAdjacent(mines: boolean[]): number[] {
  const n = MINES.n;
  const adj = Array(n * n).fill(0) as number[];
  for (let i = 0; i < n * n; i++) {
    if (mines[i]) {
      adj[i] = -1;
      continue;
    }
    const r = Math.floor(i / n);
    const c = i % n;
    let cnt = 0;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < n && nc >= 0 && nc < n && mines[nr * n + nc]) cnt++;
      }
    }
    adj[i] = cnt;
  }
  return adj;
}

export function minesReveal(mines: boolean[], adj: number[], revealed: boolean[], idx: number): { hitMine: boolean; opened: number } {
  if (idx < 0 || idx >= mines.length || revealed[idx]) return { hitMine: false, opened: 0 };
  if (mines[idx]) {
    revealed[idx] = true;
    return { hitMine: true, opened: 0 };
  }
  const n = MINES.n;
  const queue: number[] = [idx];
  revealed[idx] = true;
  let opened = 1;
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (adj[cur] !== 0) continue;
    const r = Math.floor(cur / n);
    const c = cur % n;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
        const ni = nr * n + nc;
        if (!revealed[ni] && !mines[ni]) {
          revealed[ni] = true;
          opened++;
          queue.push(ni);
        }
      }
    }
  }
  return { hitMine: false, opened };
}

export function minesXp(safeRevealed: number, won: boolean): number {
  if (won) return MAX_XP;
  if (safeRevealed < 18) return 0;
  return Math.min(24, Math.floor(((safeRevealed - 14) / (MINES.safe - 14)) * 24));
}

export function minesResult(seed: string, clicks: number[]) {
  if (!Array.isArray(clicks) || clicks.length === 0 || clicks.length > MINES.n * MINES.n) {
    return { ok: false, revealed: 0, won: false, hitMine: false, xp: 0, clickCount: 0 };
  }
  const first = clicks[0];
  if (!Number.isInteger(first) || first < 0 || first >= MINES.n * MINES.n) {
    return { ok: false, revealed: 0, won: false, hitMine: false, xp: 0, clickCount: 0 };
  }
  const mines = minesLayout(seed, first);
  const adj = minesAdjacent(mines);
  const revealed = Array(MINES.n * MINES.n).fill(false) as boolean[];
  let safeCount = 0;
  let hitMine = false;
  let usedClicks = 0;
  for (const idx of clicks) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= mines.length) {
      return { ok: false, revealed: 0, won: false, hitMine: false, xp: 0, clickCount: 0 };
    }
    if (revealed[idx]) continue;
    usedClicks++;
    const step = minesReveal(mines, adj, revealed, idx);
    if (step.hitMine) {
      hitMine = true;
      break;
    }
    safeCount += step.opened;
    if (safeCount >= MINES.safe) break;
  }
  const won = !hitMine && safeCount >= MINES.safe;
  const xp = minesXp(safeCount, won);
  return { ok: xp > 0, revealed: safeCount, won, hitMine, xp, clickCount: usedClicks };
}

// ------------------------------------------------------------------ Zahlen-Code (Wordle mit Zahlen)
// Geheimer 4-stelliger Code (waehlbar: Doppelte erlaubt oder alle verschieden), 6 Versuche. Der Code verlaesst nie den Server: Jeder Versuch geht
// ueber op "guess", die bisherigen Versuche stecken versiegelt im Runden-Token.

export const CODE = { len: 4, maxGuesses: 6, minMs: 8000 };
/** XP je nach Versuch, in dem der Code geknackt wurde (1. ... 6.) */
export const CODE_XP = [40, 40, 35, 30, 25, 20];

/** unique: alle Ziffern verschieden (leichter), sonst duerfen Ziffern mehrfach vorkommen */
export function codeSecret(seed: string, unique = false): number[] {
  const r = rng(`${seed}:code`);
  const pool = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  return Array.from({ length: CODE.len }, () => (unique ? pool.splice(Math.floor(r() * pool.length), 1)[0] : Math.floor(r() * 10)));
}

export const isCodeGuess = (g: unknown): g is number[] =>
  Array.isArray(g) && g.length === CODE.len && g.every((d) => Number.isInteger(d) && d >= 0 && d <= 9);

/** Wordle-Regel: 2 = richtige Stelle (gruen), 1 = kommt vor, andere Stelle (gelb), 0 = nicht (mehr) im Code (grau).
 *  Erst die Gruenen, dann Gelb mit Restzaehler je Ziffer -> eine Ziffer wird nur so oft markiert, wie sie vorkommt. */
export function codeFeedback(secret: number[], guess: number[]): (0 | 1 | 2)[] {
  const out: (0 | 1 | 2)[] = guess.map((d, i) => (d === secret[i] ? 2 : 0));
  const left = Array(10).fill(0) as number[];
  secret.forEach((d, i) => out[i] !== 2 && left[d]++);
  guess.forEach((d, i) => {
    if (out[i] === 0 && left[d] > 0) (out[i] = 1), left[d]--;
  });
  return out;
}

export function codeResult(seed: string, guesses: number[][], unique = false) {
  if (!Array.isArray(guesses) || guesses.length === 0 || guesses.length > CODE.maxGuesses || !guesses.every(isCodeGuess)) {
    return { ok: false, xp: 0, tries: 0 };
  }
  const secret = codeSecret(seed, unique);
  const hit = guesses.findIndex((g) => g.every((d, i) => d === secret[i]));
  return hit < 0 ? { ok: false, xp: 0, tries: guesses.length } : { ok: true, xp: CODE_XP[hit], tries: hit + 1 };
}

// ------------------------------------------------------------------ 7 neue Trainings- & 1v1-Spiele
// Deterministische Seed-Runden (Timber-Pet, Sandsack-Kombo, Snack-Koch, Pet-Angeln, Wolken-Huepfer, Crossy-Pet, Wario-Blitz)

export const NEW_ARCADE_CFG = {
  timber: { target: 45, maxScore: 400, minMs: 5000 },
  punch: { target: 35, maxScore: 300, minMs: 5000 },
  cook: { target: 28, maxScore: 250, minMs: 6000 },
  fish: { target: 24, maxScore: 220, minMs: 6000 },
  jump: { target: 40, maxScore: 2000, minMs: 5000 }, // Endlos-Modus: hohe Laeufe nicht verwerfen
  crossy: { target: 24, maxScore: 250, minMs: 5000 },
  wario: { target: 70, maxScore: 150, minMs: 8000 },
  moorhuhn: { target: 220, maxScore: 1500, minMs: 8000 },
  hexflow: { target: 300, maxScore: 2500, minMs: 8000 },
  arrowescape: { target: 350, maxScore: 3000, minMs: 8000 },
} as const;

export type NewArcadeKind = keyof typeof NEW_ARCADE_CFG;

export function newArcadeResult(kind: NewArcadeKind, answer: unknown) {
  const cfg = NEW_ARCADE_CFG[kind];
  const raw = typeof answer === "object" && answer !== null ? (answer as { score?: unknown }).score : answer;
  const score = Number(raw);
  if (!Number.isFinite(score) || score < 0 || score > cfg.maxScore * 4) {
    return { ok: false, score: 0, xp: 0 };
  }
  const clean = Math.floor(score);
  const xp = clean <= 0 ? 0 : Math.min(MAX_XP, Math.max(4, Math.round((clean / cfg.target) * MAX_XP)));
  return { ok: xp > 0, score: clean, xp };
}

// Spiele-Server: startet Runden und stellt nach geprueftem Ergebnis signierte XP-Gutscheine aus (EIP-712).
// Zustandslos: Die Runde steckt in einem verschluesselten Token (AES-256-GCM). Der Browser kann ihn weder lesen
// (Seed bleibt geheim -> Spieldaten nur ueber diesen Server, obwohl der Code oeffentlich ist) noch faelschen.
// Der Gutschein-Nonce wird aus der Runden-ID abgeleitet -> pro Runde hoechstens ein Gutschein (Contract prueft).
//
// Env: GAME_PRIVATE_KEY (eigener Key NUR fuer Gutscheine, nie der Deploy-Key)
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { keccak256, toBytes, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  GAME_KINDS,
  AGI_GAMES,
  memoryLayout,
  memoryResult,
  quizRound,
  quizResult,
  raceObstacles,
  raceResult,
  RACE,
  FLAPPY,
  flappyPipes,
  flappyResult,
  simonSequence,
  simonResult,
  simonMinMs,
  PUZZLE,
  puzzleBoard,
  puzzleResult,
  HASH,
  hashTxs,
  hashResult,
  CATCH,
  catchDrops,
  catchResult,
  SNAKE,
  snakeResult,
  WHACK,
  whackSpawns,
  whackResult,
  G2048,
  g2048Result,
  TOWER,
  towerResult,
  TETRIS,
  tetrisResult,
  BREAKOUT,
  breakoutResult,
  SPACE,
  spaceResult,
  MINES,
  minesResult,
  CODE,
  codeSecret,
  codeFeedback,
  codeResult,
  isCodeGuess,
  NEW_ARCADE_CFG,
  newArcadeResult,
  type GameKind,
} from "./_games.js";
import { QUIZ_ANSWER, QUIZ_IDS, quizCat, quizText } from "./_quiz/index.js";

// Lokal (Hardhat): oeffentlicher Test-Key #6. Auf Vercel MUSS GAME_PRIVATE_KEY gesetzt sein.
const DEV_KEY = "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e";
// Key robust einlesen: Leerzeichen/Zeilenumbruch weg, fehlendes 0x ergaenzen (haeufiger Copy-Paste-Fehler im Vercel-Dashboard)
const RAW = (process.env.GAME_PRIVATE_KEY ?? (process.env.VERCEL ? "" : DEV_KEY)).trim();
const KEY = (RAW && !RAW.startsWith("0x") ? `0x${RAW}` : RAW) as `0x${string}`;
const TOKEN_TTL_MS = 30 * 60 * 1000;
const VOUCHER_TTL_S = 7 * 24 * 3600;

const deployments = JSON.parse(readFileSync(new URL("../src/contracts/deployments.json", import.meta.url), "utf8"));

// guesses/unique: nur Zahlen-Code – bisherige Versuche (versiegelt, der Geheimcode verlaesst nie den Server) und
// ob alle Ziffern verschieden sind
type Round = {
  id: string;
  kind: GameKind;
  petId: string;
  player: Address;
  chainId: number;
  seed: string;
  iat: number;
  guesses?: number[][];
  unique?: boolean;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const tokenKey = () => Buffer.from(keccak256(toBytes(`${KEY}:game-token`)).slice(2), "hex"); // 32 Byte

function seal(r: Round) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(r)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64url");
}

function open(token: string): Round | null {
  try {
    const raw = Buffer.from(String(token), "base64url");
    const d = createDecipheriv("aes-256-gcm", tokenKey(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    const r = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString()) as Round;
    return Date.now() - r.iat > TOKEN_TTL_MS ? null : r;
  } catch {
    return null; // manipuliert oder falscher Key
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    return await handle(request);
  } catch (e) {
    console.error(e);
    return json({ error: `Spiele-Server-Fehler: ${(e as Error).message.split("\n")[0]}` }, 500);
  }
}

async function handle(request: Request): Promise<Response> {
  if (!KEY) return json({ error: "Spiele nicht konfiguriert (GAME_PRIVATE_KEY fehlt)" }, 500);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid json" }, 400);
  }

  if (body.op === "start") {
    const kind = body.kind as GameKind;
    if (!GAME_KINDS.includes(kind)) return json({ error: "unbekanntes Spiel" }, 400);
    const chainId = Number(body.chainId);
    if (!deployments[String(chainId)]?.PetGames) return json({ error: `keine Spiele auf Chain ${chainId}` }, 400);
    const r: Round = {
      id: randomBytes(16).toString("hex"),
      kind,
      petId: String(BigInt(String(body.petId))),
      player: String(body.player) as Address,
      chainId,
      seed: randomBytes(16).toString("hex"),
      iat: Date.now(),
      ...(kind === "code" ? { unique: body.unique === true } : {}),
    };
    // Spieldaten fuer den Browser: Memory-Layout und Quiz-Loesungen sind sichtbar (Schummeln moeglich -> Tageslimit
    // begrenzt Schaden), das Rennen wird nachsimuliert.
    // Simon: ganze Folge geht mit (wie Memory-Layout) -> Tageslimit + Mindestzeit begrenzen Bots.
    // Hash: Bots "schummeln" hier nur, indem sie echt minen – genau das ist Proof-of-Work.
    const lang = typeof body.lang === "string" ? body.lang.slice(0, 5) : "de"; // Sprache der Quizfragen
    const data: Record<GameKind, () => unknown> = {
      memory: () => ({ layout: memoryLayout(r.seed) }),
      // Loesung + Erklaerung gehen mit (Sofort-Feedback nach jeder Antwort). Wie beim Memory-Layout: Schummeln waere
      // moeglich, das Tageslimit begrenzt den Schaden; gezaehlt wird trotzdem nur, was der Server nachrechnet.
      quiz: () => ({
        questions: quizRound(r.seed).map(({ id, order }) => {
          const qid = QUIZ_IDS[id];
          const text = quizText(qid, lang);
          return {
            q: text.q,
            options: order.map((k) => text.options[k]),
            answer: order.indexOf(QUIZ_ANSWER),
            why: text.why,
            cat: quizCat(qid, lang),
          };
        }),
      }),
      race: () => ({ obstacles: raceObstacles(r.seed), ...RACE }),
      flappy: () => ({ pipes: flappyPipes(r.seed) }),
      simon: () => ({ sequence: simonSequence(r.seed) }),
      puzzle: () => ({ board: puzzleBoard(r.seed) }),
      hash: () => ({ txs: hashTxs(r.seed) }),
      catch: () => ({ drops: catchDrops(r.seed) }),
      snake: () => ({ seed: r.seed }),
      whack: () => ({ spawns: whackSpawns(r.seed) }),
      g2048: () => ({ seed: r.seed }),
      tower: () => ({ seed: r.seed }),
      tetris: () => ({ seed: r.seed }),
      breakout: () => ({ seed: r.seed }),
      space: () => ({ seed: r.seed }),
      mines: () => ({ seed: r.seed }),
      code: () => ({ len: CODE.len, maxGuesses: CODE.maxGuesses, unique: r.unique === true }),
      timber: () => ({ seed: r.seed }),
      punch: () => ({ seed: r.seed }),
      cook: () => ({ seed: r.seed }),
      fish: () => ({ seed: r.seed }),
      jump: () => ({ seed: r.seed }),
      crossy: () => ({ seed: r.seed }),
      wario: () => ({ seed: r.seed }),
      moorhuhn: () => ({ seed: r.seed }),
      hexflow: () => ({ seed: r.seed }),
      arrowescape: () => ({ seed: r.seed }),
    };
    return json({ token: seal(r), kind, data: data[kind]() });
  }

  // Zahlen-Code: ein Versuch -> Feedback aller Versuche + neuer Token (mit dem Versuch). Nach Treffer oder letztem
  // Versuch wird der Code aufgeloest.
  if (body.op === "guess") {
    const r = open(String(body.token));
    if (!r || r.kind !== "code") return json({ error: "Runde ungueltig oder abgelaufen" }, 400);
    const guesses = r.guesses ?? [];
    const secret = codeSecret(r.seed, r.unique);
    if (guesses.length >= CODE.maxGuesses || guesses.some((g) => g.every((d, i) => d === secret[i])))
      return json({ error: "Runde ist schon vorbei" }, 400);
    if (!isCodeGuess(body.guess)) return json({ error: `bitte genau ${CODE.len} Ziffern` }, 400);
    const next = { ...r, guesses: [...guesses, body.guess] };
    const feedback = next.guesses.map((g) => codeFeedback(secret, g));
    const done = feedback[feedback.length - 1].every((f) => f === 2) || next.guesses.length >= CODE.maxGuesses;
    return json({ token: seal(next), guesses: next.guesses, feedback, done, secret: done ? secret : undefined });
  }

  if (body.op === "finish") {
    const r = open(String(body.token));
    if (!r) return json({ error: "Runde ungueltig oder abgelaufen" }, 400);
    const elapsed = Date.now() - r.iat;
    const answer = body.answer as never;
    // Server spielt die Eingaben selbst nach; dazu je eine Mindestdauer, die ein Mensch sicher braucht
    const check: Record<GameKind, () => { res: { ok: boolean; xp: number }; minMs: number }> = {
      memory: () => ({ res: memoryResult(r.seed, answer), minMs: 8000 }),
      quiz: () => ({ res: quizResult(r.seed, answer), minMs: 10000 }),
      race: () => {
        const res = raceResult(r.seed, answer);
        return { res, minMs: res.ticks * RACE.tickMs * 0.9 };
      },
      flappy: () => {
        const res = flappyResult(r.seed, answer);
        return { res, minMs: res.ticks * FLAPPY.tickMs * 0.9 };
      },
      simon: () => {
        const res = simonResult(r.seed, answer);
        return { res, minMs: simonMinMs(res.rounds) };
      },
      puzzle: () => ({ res: puzzleResult(r.seed, answer), minMs: PUZZLE.minMs }),
      hash: () => ({ res: hashResult(r.seed, answer), minMs: HASH.minMs }),
      catch: () => {
        const res = catchResult(r.seed, answer);
        return { res, minMs: res.ticks * CATCH.tickMs * 0.85 };
      },
      snake: () => {
        const res = snakeResult(r.seed, answer);
        return { res, minMs: res.durationMs * 0.75 };
      },
      whack: () => ({ res: whackResult(r.seed, answer), minMs: WHACK.maxTicks * WHACK.tickMs * 0.85 }),
      g2048: () => ({ res: g2048Result(r.seed, answer), minMs: G2048.minMs }),
      tower: () => {
        const res = towerResult(r.seed, answer);
        return { res, minMs: Math.max(2000, res.totalTicks * TOWER.tickMs * 0.75) };
      },
      tetris: () => {
        const res = tetrisResult(r.seed, answer);
        return { res, minMs: Math.max(TETRIS.minMs, res.placed * 280) };
      },
      breakout: () => {
        const res = breakoutResult(r.seed, answer);
        return { res, minMs: Math.max(2500, res.ticks * BREAKOUT.tickMs * 0.75) };
      },
      space: () => {
        const res = spaceResult(r.seed, answer);
        return { res, minMs: Math.max(2500, res.ticks * SPACE.tickMs * 0.75) };
      },
      mines: () => {
        const res = minesResult(r.seed, answer);
        return { res, minMs: Math.max(MINES.minMs, res.clickCount * 220) };
      },
      // gewertet werden die im Token versiegelten Versuche, nicht die Antwort des Browsers
      code: () => ({ res: codeResult(r.seed, r.guesses ?? [], r.unique), minMs: CODE.minMs }),
      timber: () => ({ res: newArcadeResult("timber", answer), minMs: NEW_ARCADE_CFG.timber.minMs }),
      punch: () => ({ res: newArcadeResult("punch", answer), minMs: NEW_ARCADE_CFG.punch.minMs }),
      cook: () => ({ res: newArcadeResult("cook", answer), minMs: NEW_ARCADE_CFG.cook.minMs }),
      fish: () => ({ res: newArcadeResult("fish", answer), minMs: NEW_ARCADE_CFG.fish.minMs }),
      jump: () => ({ res: newArcadeResult("jump", answer), minMs: NEW_ARCADE_CFG.jump.minMs }),
      crossy: () => ({ res: newArcadeResult("crossy", answer), minMs: NEW_ARCADE_CFG.crossy.minMs }),
      wario: () => ({ res: newArcadeResult("wario", answer), minMs: NEW_ARCADE_CFG.wario.minMs }),
      moorhuhn: () => ({ res: newArcadeResult("moorhuhn", answer), minMs: NEW_ARCADE_CFG.moorhuhn.minMs }),
      hexflow: () => ({ res: newArcadeResult("hexflow", answer), minMs: NEW_ARCADE_CFG.hexflow.minMs }),
      arrowescape: () => ({ res: newArcadeResult("arrowescape", answer), minMs: NEW_ARCADE_CFG.arrowescape.minMs }),
    };
    const { res, minMs } = check[r.kind]();
    if (elapsed < minMs) return json({ error: "zu schnell – Runde ungueltig" }, 400);
    if (!res.ok || res.xp <= 0) return json({ result: res, voucher: null });

    const account = privateKeyToAccount(KEY);
    const voucher = {
      player: r.player,
      petId: BigInt(r.petId),
      // Smart Contract nutzt kind==2 fuer +AGI, alle anderen kind-Werte fuer +INT
      kind: AGI_GAMES.has(r.kind) ? 2 : GAME_KINDS.indexOf(r.kind),
      xp: res.xp,
      nonce: BigInt(keccak256(toBytes(`bdl-game:${r.id}`))),
      expiry: BigInt(Math.floor(Date.now() / 1000) + VOUCHER_TTL_S),
    };
    const signature = await account.signTypedData({
      domain: { name: "BDL Pet Games", version: "1", chainId: r.chainId, verifyingContract: deployments[String(r.chainId)].PetGames },
      types: {
        Voucher: [
          { name: "player", type: "address" },
          { name: "petId", type: "uint256" },
          { name: "kind", type: "uint8" },
          { name: "xp", type: "uint16" },
          { name: "nonce", type: "uint256" },
          { name: "expiry", type: "uint64" },
        ],
      },
      primaryType: "Voucher",
      message: voucher,
    });
    const v = Object.fromEntries(Object.entries(voucher).map(([k, x]) => [k, typeof x === "bigint" ? x.toString() : x]));
    return json({ result: res, voucher: { ...v, chainId: r.chainId }, signature });
  }

  return json({ error: "op muss start, guess oder finish sein" }, 400);
}

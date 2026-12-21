// Spiele-Server: startet Runden und stellt nach geprueftem Ergebnis signierte XP-Gutscheine aus (EIP-712).
// Zustandslos: Die Runde steckt in einem verschluesselten Token (AES-256-GCM). Der Browser kann ihn weder lesen
// (Seed bleibt geheim -> Spieldaten nur ueber diesen Server, obwohl der Code oeffentlich ist) noch faelschen.
// Der Gutschein-Nonce wird aus der Runden-ID abgeleitet -> pro Runde hoechstens ein Gutschein (Contract prueft).
//
// Env: GAME_PRIVATE_KEY (eigener Key NUR fuer Gutscheine, nie der Deploy-Key)
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createPublicClient, http, keccak256, toBytes, type Abi, type Address } from "viem";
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
import {
  WEEKLY_AGI,
  WEEKLY_GAMES,
  WEEKLY_REWARD_XP,
  challengeScore,
  rankValue,
  scoreFromRank,
  weekEnd,
  weeklyClaimNonceKey,
  weeklyXpChunks,
  weekIndex,
  weeklyGame,
  type WeeklyGame,
} from "./_challenge.js";
import { kv, pairs } from "./_kv.js";

// Lokal (Hardhat): oeffentlicher Test-Key #6. Auf Vercel MUSS GAME_PRIVATE_KEY gesetzt sein.
const DEV_KEY = "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e";
// Key robust einlesen: Leerzeichen/Zeilenumbruch weg, fehlendes 0x ergaenzen (haeufiger Copy-Paste-Fehler im Vercel-Dashboard)
const RAW = (process.env.GAME_PRIVATE_KEY ?? (process.env.VERCEL ? "" : DEV_KEY)).trim();
const KEY = (RAW && !RAW.startsWith("0x") ? `0x${RAW}` : RAW) as `0x${string}`;
const TOKEN_TTL_MS = 30 * 60 * 1000;
const VOUCHER_TTL_S = 7 * 24 * 3600;

const deployments = JSON.parse(readFileSync(new URL("../src/contracts/deployments.json", import.meta.url), "utf8"));
const abis = JSON.parse(readFileSync(new URL("../src/contracts/abis.json", import.meta.url), "utf8")) as Record<string, Abi>;
const RPC: Record<number, string | undefined> = {
  24888: process.env.BDL_RPC_URL ?? "http://185.48.228.49:8545",
  31337: process.env.VERCEL ? undefined : (process.env.LOCAL_RPC_URL ?? "http://127.0.0.1:8545"),
};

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
  week?: number; // Wochen-Challenge: Index der Woche, deren Seed gespielt wird
};

/** Rangliste einer Woche (Redis Sorted Set: Mitglied = petId, Wert = rankValue) */
const boardKey = (chainId: number, week: number) => `bdl:weekly:${chainId}:${week}`;
const BOARD_TTL_S = 60 * 24 * 3600; // Ranglisten 60 Tage aufbewahren (Ruhmeshalle, Abholen der Belohnung)

/** Seed der Woche: aus dem Server-Schluessel abgeleitet -> fuer alle gleich, aber vorher nicht berechenbar */
const weeklySeed = (chainId: number, week: number) => keccak256(toBytes(`${KEY}:weekly:${chainId}:${week}`)).slice(2, 34);

async function topOf(chainId: number, week: number, n: number) {
  const [flat] = await kv([["ZREVRANGE", boardKey(chainId, week), 0, n - 1, "WITHSCORES"]]);
  return pairs(flat).map((p, i) => ({ rank: i + 1, petId: p.member, score: scoreFromRank(p.score) }));
}

/** XP-Gutschein (EIP-712, PetGames) signieren; nonce muss pro Gutschein eindeutig sein */
async function signVoucher(chainId: number, player: Address, petId: string, kind: number, xp: number, nonceSeed: string) {
  const account = privateKeyToAccount(KEY);
  const voucher = {
    player,
    petId: BigInt(petId),
    kind,
    xp,
    nonce: BigInt(keccak256(toBytes(nonceSeed))),
    expiry: BigInt(Math.floor(Date.now() / 1000) + VOUCHER_TTL_S),
  };
  const signature = await account.signTypedData({
    domain: { name: "BDL Pet Games", version: "1", chainId, verifyingContract: deployments[String(chainId)].PetGames },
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
  return { voucher: { ...v, chainId }, signature };
}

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

  // Wochen-Challenge: aktuelles Spiel, Restzeit, Rangliste (+ eigene Plaetze) und Top 3 der Vorwoche
  if (body.op === "weekly") {
    const chainId = Number(body.chainId);
    const week = weekIndex();
    const mine = Array.isArray(body.petIds) ? body.petIds.slice(0, 50).map((x) => String(BigInt(String(x)))) : [];
    const [top, prev, myRanks] = await Promise.all([
      topOf(chainId, week, 20),
      topOf(chainId, week - 1, 3),
      kv(mine.flatMap((id) => [["ZREVRANK", boardKey(chainId, week), id], ["ZSCORE", boardKey(chainId, week), id]])),
    ]);
    const me = mine
      .map((petId, i) => ({ petId, rank: myRanks[i * 2], value: myRanks[i * 2 + 1] }))
      .filter((x) => x.rank !== null && x.rank !== undefined)
      .map((x) => ({ petId: x.petId, rank: Number(x.rank) + 1, score: scoreFromRank(Number(x.value)) }));
    return json({
      week,
      game: weeklyGame(week),
      endsAt: weekEnd(week),
      top,
      me,
      prev: { week: week - 1, game: weeklyGame(week - 1), top: prev },
      rewards: WEEKLY_REWARD_XP,
    });
  }

  // Belohnung der Vorwoche abholen (Platz 1-3: 1200 / 900 / 600 XP direkt ueber WeeklyRewards, sonst 300-XP-Pakete ueber PetProgression)
  if (body.op === "claimWeekly") {
    const chainId = Number(body.chainId);
    const weeklyRewards = deployments[String(chainId)]?.WeeklyRewards as Address | undefined;
    const progression = deployments[String(chainId)]?.PetProgression as Address | undefined;
    if (!weeklyRewards && !progression) return json({ error: `keine WeeklyRewards/PetProgression auf Chain ${chainId}` }, 400);
    const week = weekIndex() - 1;
    const petId = String(BigInt(String(body.petId)));
    const entry = (await topOf(chainId, week, 3)).find((e) => e.petId === petId);
    if (!entry) return json({ code: "WEEKLY_NOT_RANKED", error: "Dieses Pet war letzte Woche nicht in den Top 3." }, 403);
    const totalXp = WEEKLY_REWARD_XP[entry.rank - 1];
    const focusStat = WEEKLY_AGI.has(weeklyGame(week)) ? 1 : 2;
    const expiry = BigInt(Math.floor(Date.now() / 1000) + VOUCHER_TTL_S);
    const acct = privateKeyToAccount(KEY);

    if (weeklyRewards) {
      const reward = {
        player: String(body.player) as Address,
        petId: BigInt(petId),
        xp: totalXp,
        focusStat,
        nonce: BigInt(keccak256(toBytes(weeklyClaimNonceKey(chainId, week, petId, 0)))),
        expiry,
      };
      const sig = await acct.signTypedData({
        domain: { name: "BDL Weekly Rewards", version: "1", chainId, verifyingContract: weeklyRewards },
        types: {
          WeeklyReward: [
            { name: "player", type: "address" },
            { name: "petId", type: "uint256" },
            { name: "xp", type: "uint16" },
            { name: "focusStat", type: "uint8" },
            { name: "nonce", type: "uint256" },
            { name: "expiry", type: "uint64" },
          ],
        },
        primaryType: "WeeklyReward",
        message: reward,
      });
      const asStrings = Object.fromEntries(Object.entries(reward).map(([k, x]) => [k, typeof x === "bigint" ? x.toString() : x]));
      return json({ week, rank: entry.rank, directReward: { reward: asStrings, sig }, totalXp });
    }

    const chunks = weeklyXpChunks(totalXp);
    const battleClaims = await Promise.all(
      chunks.map(async (chunkXp, idx) => {
        const result = {
          player: String(body.player) as Address,
          petId: BigInt(petId),
          difficulty: 0, // Gebuehrenstufe 0 (guenstigste)
          won: false, // zaehlt nicht als PvE-Sieg
          xp: chunkXp,
          focusStat,
          nonce: BigInt(keccak256(toBytes(weeklyClaimNonceKey(chainId, week, petId, idx)))),
          expiry,
        };
        const sig = await acct.signTypedData({
          domain: { name: "BDL Pet Games", version: "1", chainId, verifyingContract: progression! },
          types: {
            BattleResult: [
              { name: "player", type: "address" },
              { name: "petId", type: "uint256" },
              { name: "difficulty", type: "uint8" },
              { name: "won", type: "bool" },
              { name: "xp", type: "uint16" },
              { name: "focusStat", type: "uint8" },
              { name: "nonce", type: "uint256" },
              { name: "expiry", type: "uint64" },
            ],
          },
          primaryType: "BattleResult",
          message: result,
        });
        const asStrings = Object.fromEntries(Object.entries(result).map(([k, x]) => [k, typeof x === "bigint" ? x.toString() : x]));
        return { result: asStrings, sig };
      }),
    );
    return json({ week, rank: entry.rank, battleClaim: battleClaims[0], battleClaims, totalXp });
  }

  // Wochen-Liga abschliessen (Contract WeeklyLeague.settle): Trophaeen an die Top 3 der Rangliste,
  // Preisgeld an die besten Pets mit Startgeld. Signatur des Servers, senden darf jeder.
  if (body.op === "settleWeekly") {
    const chainId = Number(body.chainId);
    const league = deployments[String(chainId)]?.WeeklyLeague as Address | undefined;
    if (!league || !RPC[chainId]) return json({ error: `keine Wochen-Liga auf Chain ${chainId}` }, 400);
    const week = weekIndex() - 1;
    const board = await topOf(chainId, week, 50);
    const pc = createPublicClient({ transport: http(RPC[chainId]) });
    const entered = await Promise.all(
      board.map((e) =>
        pc.readContract({ address: league, abi: abis.WeeklyLeague, functionName: "entered", args: [BigInt(week), BigInt(e.petId)] }),
      ),
    );
    const pad3 = (ids: string[]) => [0, 1, 2].map((i) => BigInt(ids[i] ?? 0)) as [bigint, bigint, bigint];
    const trophyPets = pad3(board.slice(0, 3).map((e) => e.petId));
    const potPets = pad3(board.filter((_, i) => entered[i] === true).slice(0, 3).map((e) => e.petId));
    const game = WEEKLY_GAMES.indexOf(weeklyGame(week));
    const sig = await privateKeyToAccount(KEY).signTypedData({
      domain: { name: "BDL Weekly League", version: "1", chainId, verifyingContract: league },
      types: {
        Settlement: [
          { name: "week", type: "uint256" },
          { name: "game", type: "uint8" },
          { name: "trophy1", type: "uint256" },
          { name: "trophy2", type: "uint256" },
          { name: "trophy3", type: "uint256" },
          { name: "pot1", type: "uint256" },
          { name: "pot2", type: "uint256" },
          { name: "pot3", type: "uint256" },
        ],
      },
      primaryType: "Settlement",
      message: {
        week: BigInt(week),
        game,
        trophy1: trophyPets[0],
        trophy2: trophyPets[1],
        trophy3: trophyPets[2],
        pot1: potPets[0],
        pot2: potPets[1],
        pot3: potPets[2],
      },
    });
    return json({ week, game, trophyPets: trophyPets.map(String), potPets: potPets.map(String), sig });
  }

  if (body.op === "start") {
    const kind = body.kind as GameKind;
    if (!GAME_KINDS.includes(kind)) return json({ error: "unbekanntes Spiel" }, 400);
    const chainId = Number(body.chainId);
    if (!deployments[String(chainId)]?.PetGames) return json({ error: `keine Spiele auf Chain ${chainId}` }, 400);
    // Wochen-Challenge: nur das Spiel der Woche, Seed fuer alle gleich
    const week = body.challenge === true ? weekIndex() : undefined;
    if (week !== undefined && kind !== weeklyGame(week)) {
      return json({ code: "WEEKLY_WRONG_GAME", error: "Diese Woche wird ein anderes Spiel gespielt." }, 400);
    }
    const r: Round = {
      id: randomBytes(16).toString("hex"),
      kind,
      petId: String(BigInt(String(body.petId))),
      player: String(body.player) as Address,
      chainId,
      seed: week !== undefined ? weeklySeed(chainId, week) : randomBytes(16).toString("hex"),
      iat: Date.now(),
      ...(kind === "code" ? { unique: body.unique === true } : {}),
      ...(week !== undefined ? { week } : {}),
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
    // Wochen-Challenge: Bestwert des Pets eintragen (nur waehrend der Woche; ZADD GT behaelt den besseren Wert)
    let challenge: { score: number; rank: number } | undefined;
    if (r.week !== undefined && r.week === weekIndex() && (WEEKLY_GAMES as readonly string[]).includes(r.kind)) {
      const score = challengeScore(r.kind as WeeklyGame, res as unknown as Record<string, unknown>);
      const key = boardKey(r.chainId, r.week);
      if (score > 0) {
        const [, , rank] = await kv([
          ["ZADD", key, "GT", rankValue(score, Date.now(), r.week), r.petId],
          ["EXPIRE", key, BOARD_TTL_S],
          ["ZREVRANK", key, r.petId],
        ]);
        challenge = { score, rank: Number(rank) + 1 };
      } else {
        challenge = { score: 0, rank: 0 };
      }
    }

    if (!res.ok || res.xp <= 0) return json({ result: res, voucher: null, challenge });

    // Smart Contract nutzt kind==2 fuer +AGI, alle anderen kind-Werte fuer +INT
    const kind = AGI_GAMES.has(r.kind) ? 2 : GAME_KINDS.indexOf(r.kind);
    const signed = await signVoucher(r.chainId, r.player, r.petId, kind, res.xp, `bdl-game:${r.id}`);
    return json({ result: res, ...signed, challenge });
  }

  return json({ error: "op muss weekly, claimWeekly, settleWeekly, start, guess oder finish sein" }, 400);
}

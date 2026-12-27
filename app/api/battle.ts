// Server-Verifikation & EIP-712 Signatur fuer die Echtzeit Vampire-Boss-Arena (PC & Handy-Caretaker).
// Env: GAME_PRIVATE_KEY (wie api/game.ts)
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createPublicClient, http, keccak256, parseAbi, toBytes, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  BOSSES,
  ENDLESS,
  bossMaxHpFor,
  computeArenaSummary,
  endlessBoss,
  endlessBossScale,
  endlessScore,
  endlessScoreParts,
  endlessXp,
  petMaxHpFor,
  type ArenaFinishPayload,
  type ArenaSummary,
  type BossDifficulty,
  type UpgradeId,
} from "./_battle.js";
import {
  WEEKLY_REWARD_XP,
  endlessWeeklyClaimNonceKey,
  rankValue,
  weekEnd,
  weekIndex,
  weeklyXpChunks,
} from "./_challenge.js";
import { kv, pairs } from "./_kv.js";

const DEV_KEY = "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e";
const RAW = (process.env.GAME_PRIVATE_KEY ?? (process.env.VERCEL ? "" : DEV_KEY)).trim();
const KEY = (RAW && !RAW.startsWith("0x") ? `0x${RAW}` : RAW) as `0x${string}`;
const TOKEN_TTL_MS = 20 * 60 * 1000;
const ENDLESS_TOKEN_TTL_MS = 3 * 3600 * 1000; // Endlos-Laeufe koennen lange dauern
const ENDLESS_BOARD_TTL_S = 60 * 24 * 3600;
/** Wochen-Rangliste Boss-Endlos (Redis Sorted Set: Mitglied = petId, Wert = rankValue(endlessScore)) */
const endlessKey = (chainId: number, week: number) => `bdl:endless:${chainId}:${week}`;
const CLAIM_TTL_S = 24 * 3600;

const deployments = JSON.parse(readFileSync(new URL("../src/contracts/deployments.json", import.meta.url), "utf8"));
const RPC_URL = process.env.BDL_RPC_URL ?? "http://185.48.228.49:8545";
const petExistsAbi = parseAbi(["function exists(uint256 tokenId) view returns (bool)"]);

/** Entfernt geloeschte/verbrannte Pets aus einem Endlos-Leaderboard (Redis ZSET) und gibt nur existierende zurueck. */
async function filterExistingPets(
  chainId: number,
  boardKey: string,
  list: { member: string; score: number }[],
): Promise<{ member: string; score: number }[]> {
  const petNft = deployments[String(chainId)]?.PetNFT as Address | undefined;
  if (!petNft || list.length === 0) return list;
  try {
    const client = createPublicClient({ transport: http(RPC_URL) });
    const checks = await Promise.all(
      list.map(async (p) => {
        try {
          const ok = await client.readContract({
            address: petNft,
            abi: petExistsAbi,
            functionName: "exists",
            args: [BigInt(p.member)],
          });
          return { p, ok: Boolean(ok) };
        } catch {
          return { p, ok: true }; // bei RPC-Fehler nicht versehentlich loeschen
        }
      }),
    );
    const dead = checks.filter((c) => !c.ok).map((c) => c.p.member);
    if (dead.length > 0) {
      await kv([["ZREM", boardKey, ...dead]]).catch(() => {});
    }
    return checks.filter((c) => c.ok).map((c) => c.p);
  } catch {
    return list;
  }
}

type BattleToken = {
  id: string;
  seed: string;
  difficulty: BossDifficulty;
  petId: string;
  player: Address;
  chainId: number;
  stats: [number, number, number, number];
  equipCount: number;
  iat: number;
  endless?: boolean;
};

const CORS = {
  "access-control-allow-origin": "https://localhost",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS },
  });

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

const tokenKey = () => Buffer.from(keccak256(toBytes(`${KEY}:battle-token`)).slice(2), "hex");

function seal(r: BattleToken) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(r)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64url");
}

function open(token: string): BattleToken | null {
  try {
    const raw = Buffer.from(String(token), "base64url");
    const d = createDecipheriv("aes-256-gcm", tokenKey(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    const r = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString()) as BattleToken;
    return Date.now() - r.iat > (r.endless ? ENDLESS_TOKEN_TTL_MS : TOKEN_TTL_MS) ? null : r;
  } catch {
    return null;
  }
}

async function signClaims(tok: BattleToken, summary: ArenaSummary) {
  const dep = deployments[String(tok.chainId)];
  const account = privateKeyToAccount(KEY);
  const nonce = BigInt(keccak256(toBytes(`battle:${tok.id}`)));
  const expiry = BigInt(Math.floor(Date.now() / 1000) + CLAIM_TTL_S);

  let battleClaim: { result: Record<string, unknown>; sig: `0x${string}` } | null = null;
  if (dep?.PetProgression) {
    // On-chain PetProgression akzeptiert difficulty 0..2 (Alptraum-Boss 3 nutzt Tier-2 Gebuehr & volle 120 XP)
    const chainDiff = Math.min(2, tok.difficulty);
    const result = {
      player: tok.player,
      petId: BigInt(tok.petId),
      difficulty: chainDiff,
      won: summary.won,
      xp: summary.xp,
      focusStat: summary.focusStat,
      nonce,
      expiry,
    };
    const sig = await account.signTypedData({
      domain: { name: "BDL Pet Games", version: "1", chainId: tok.chainId, verifyingContract: dep.PetProgression as Address },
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
    battleClaim = {
      result: { ...result, petId: tok.petId, nonce: nonce.toString(), expiry: expiry.toString() },
      sig,
    };
  }

  let fallbackVoucher: { v: Record<string, unknown>; sig: `0x${string}` } | null = null;
  if (dep?.PetGames) {
    const vXp = Math.min(40, summary.xp);
    const kind = summary.focusStat === 1 ? 2 : 1;
    const v = { player: tok.player, petId: BigInt(tok.petId), kind, xp: vXp, nonce, expiry };
    const sig = await account.signTypedData({
      domain: { name: "BDL Pet Games", version: "1", chainId: tok.chainId, verifyingContract: dep.PetGames as Address },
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
      message: v,
    });
    fallbackVoucher = {
      v: { ...v, petId: tok.petId, nonce: nonce.toString(), expiry: expiry.toString(), chainId: tok.chainId },
      sig,
    };
  }

  return { battleClaim, fallbackVoucher };
}

export async function POST(request: Request): Promise<Response> {
  if (!KEY) return json({ error: "Kampf-Server nicht konfiguriert (GAME_PRIVATE_KEY fehlt)" }, 500);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid json" }, 400);
  }

  // Rangliste Boss-Endlos: aktuelle Woche (Top 20 + eigene Pets) und Top 3 der Vorwoche
  if (body.op === "endlessBoard") {
    const chainId = Number(body.chainId);
    const week = weekIndex();
    const mine = Array.isArray(body.petIds) ? body.petIds.slice(0, 50).map((x) => String(BigInt(String(x)))) : [];
    const curKey = endlessKey(chainId, week);
    const prevKey = endlessKey(chainId, week - 1);
    const [cur, prev, ...mineRes] = await kv([
      ["ZREVRANGE", curKey, 0, 29, "WITHSCORES"],
      ["ZREVRANGE", prevKey, 0, 14, "WITHSCORES"],
      ...mine.flatMap((id) => [["ZREVRANK", curKey, id], ["ZSCORE", curKey, id]]),
    ]);
    const [curAlive, prevAlive] = await Promise.all([
      filterExistingPets(chainId, curKey, pairs(cur)),
      filterExistingPets(chainId, prevKey, pairs(prev)),
    ]);
    const entry = (p: { member: string; score: number }, i: number) => ({
      rank: i + 1,
      petId: p.member,
      ...endlessScoreParts(Math.floor(p.score / 1_000_000)),
    });
    const top = curAlive.slice(0, 20).map(entry);
    const prevTop = prevAlive.slice(0, 3).map(entry);
    const me = mine
      .map((petId, i) => ({ petId, rank: mineRes[i * 2], value: mineRes[i * 2 + 1] }))
      .filter((x) => x.rank !== null && x.rank !== undefined)
      .map((x) => {
        const inTop = top.find((t) => t.petId === x.petId);
        return {
          petId: x.petId,
          rank: inTop ? inTop.rank : Number(x.rank) + 1,
          ...endlessScoreParts(Math.floor(Number(x.value) / 1_000_000)),
        };
      });
    return json({ week, prevWeek: week - 1, endsAt: weekEnd(week), rewards: WEEKLY_REWARD_XP, top, prev: prevTop, me });
  }

  // Wochenpreis Boss-Endlos der Vorwoche abholen (Platz 1-3: 1200 / 900 / 600 XP direkt ueber WeeklyRewards, sonst 300-XP-Pakete ueber PetProgression)
  if (body.op === "claimEndlessWeekly") {
    const chainId = Number(body.chainId);
    const weeklyRewards = deployments[String(chainId)]?.WeeklyRewards as Address | undefined;
    const progression = deployments[String(chainId)]?.PetProgression as Address | undefined;
    if (!weeklyRewards && !progression) return json({ error: `keine WeeklyRewards/PetProgression auf Chain ${chainId}` }, 400);
    const week = weekIndex() - 1;
    const petId = String(BigInt(String(body.petId)));
    const prevKey = endlessKey(chainId, week);
    const [prevRaw] = await kv([["ZREVRANGE", prevKey, 0, 14, "WITHSCORES"]]);
    const prevAlive = await filterExistingPets(chainId, prevKey, pairs(prevRaw));
    const prevTop = prevAlive.slice(0, 3).map((p, i) => ({ rank: i + 1, petId: p.member }));
    const entry = prevTop.find((e) => e.petId === petId);
    if (!entry) return json({ code: "WEEKLY_NOT_RANKED", error: "Dieses Pet war letzte Woche nicht in den Top 3." }, 403);
    const totalXp = WEEKLY_REWARD_XP[entry.rank - 1];
    const expiry = BigInt(Math.floor(Date.now() / 1000) + CLAIM_TTL_S);
    const acct = privateKeyToAccount(KEY);

    if (weeklyRewards) {
      const reward = {
        player: String(body.player) as Address,
        petId: BigInt(petId),
        xp: totalXp,
        focusStat: 0, // STR (PvE-Boss)
        nonce: BigInt(keccak256(toBytes(endlessWeeklyClaimNonceKey(chainId, week, petId, 0)))),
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
          won: false, // zaehlt nicht als Einzel-Boss-Sieg
          xp: chunkXp,
          focusStat: 0, // STR (PvE-Boss)
          nonce: BigInt(keccak256(toBytes(endlessWeeklyClaimNonceKey(chainId, week, petId, idx)))),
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

  if (body.op === "start") {
    const endless = body.endless === true;
    const difficulty = endless ? endlessBoss(1) : Number(body.difficulty);
    if (difficulty !== 0 && difficulty !== 1 && difficulty !== 2 && difficulty !== 3)
      return json({ error: "ungueltige Schwierigkeit" }, 400);
    const chainId = Number(body.chainId);
    const dep = deployments[String(chainId)];
    if (!dep?.PetProgression && !dep?.PetGames) return json({ code: "BATTLE_UNAVAILABLE", error: `nicht verfuegbar auf Chain ${chainId}` }, 400);
    const rawStats = Array.isArray(body.stats) ? body.stats.map((x) => Math.max(1, Math.min(200, Number(x) || 10))) : [15, 15, 15, 15];
    const stats: [number, number, number, number] = [rawStats[0] ?? 15, rawStats[1] ?? 15, rawStats[2] ?? 15, rawStats[3] ?? 15];
    const equipCount = Math.max(0, Math.min(7, Math.round(Number(body.equipCount) || 0)));

    const tok: BattleToken = {
      id: randomBytes(16).toString("hex"),
      seed: randomBytes(16).toString("hex"),
      difficulty,
      petId: String(BigInt(String(body.petId))),
      player: String(body.player) as Address,
      chainId,
      stats,
      equipCount,
      iat: Date.now(),
      ...(endless ? { endless: true } : {}),
    };

    return json({
      token: seal(tok),
      seed: tok.seed,
      petMaxHp: petMaxHpFor(stats),
      bossMaxHp: bossMaxHpFor(difficulty, stats),
    });
  }

  if (body.op === "finish_arena") {
    const tok = open(String(body.token ?? ""));
    if (!tok) return json({ code: "BATTLE_EXPIRED", error: "Kampf abgelaufen oder ungueltig" }, 400);

    const serverElapsed = Date.now() - tok.iat;
    const boss = BOSSES[tok.difficulty];
    const claimedWon = !!body.won;
    if (claimedWon && serverElapsed < boss.minWinMs) {
      return json({ code: "BATTLE_TOO_SHORT", error: "Kampf zu kurz für einen gültigen Sieg" }, 400);
    }

    const payload: ArenaFinishPayload = {
      won: claimedWon,
      elapsedMs: Math.min(serverElapsed, Math.max(1000, Number(body.elapsedMs) || serverElapsed)),
      petHpLeft: Number(body.petHpLeft) || 0,
      bossHpLeft: Number(body.bossHpLeft) || 0,
      levelReached: Number(body.levelReached) || 1,
      upgradesPicked: Array.isArray(body.upgradesPicked) ? (body.upgradesPicked as UpgradeId[]) : [],
      dmgDealt: Number(body.dmgDealt) || 0,
      kills: Number(body.kills) || 0,
    };

    if (tok.endless) {
      // Endlos: kein Sieg; erreichte Welle gegen die Zeit plausibilisieren (min. 40 s pro abgeschlossener Welle)
      const maxWave = 1 + Math.floor(serverElapsed / ENDLESS.minMsPerWave);
      const wave = Math.max(1, Math.min(maxWave, Math.round(Number(body.wave) || 1)));
      const maxKills = Math.ceil(serverElapsed / 1000) * 5; // mehr als 5 Kills pro Sekunde ist unplausibel
      const waveDiff = endlessBoss(wave);
      const waveBossMaxHp = Math.round(bossMaxHpFor(waveDiff, tok.stats) * endlessBossScale(wave));
      const base = computeArenaSummary(waveDiff, tok.stats, {
        ...payload,
        won: false,
        kills: Math.min(payload.kills, maxKills),
      });
      const bossHp = Math.max(0, Math.min(waveBossMaxHp, Math.round(payload.bossHpLeft)));
      const summary = { ...base, won: false, bossHp, bossMaxHp: waveBossMaxHp, wave, xp: endlessXp(wave, base.kills) };
      const claims = await signClaims({ ...tok, difficulty: ENDLESS.feeTier }, summary);
      const week = weekIndex();
      const key = endlessKey(tok.chainId, week);
      const [, , rank] = await kv([
        ["ZADD", key, "GT", rankValue(endlessScore(wave, summary.kills), Date.now(), week), tok.petId],
        ["EXPIRE", key, ENDLESS_BOARD_TTL_S],
        ["ZREVRANK", key, tok.petId],
      ]);
      return json({ summary, ...claims, endless: { wave, rank: Number(rank) + 1 } });
    }

    const summary = computeArenaSummary(tok.difficulty, tok.stats, payload);
    const claims = await signClaims(tok, summary);
    return json({ summary, ...claims });
  }

  return json({ error: "unbekannte Aktion" }, 400);
}

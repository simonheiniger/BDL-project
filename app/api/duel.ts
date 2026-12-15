// Async-1v1-Skill-Duell-Server: verwaltet gemeinsame Seeds & geheime Scores in Redis (wie api/relay.ts)
// und signiert nach beiden Laeufen das EIP-712 DuelSettlement fuer PetProgression.settleDuel.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { keccak256, toBytes, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const URL_ = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
const DEV_KEY = "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e";
const RAW = (process.env.GAME_PRIVATE_KEY ?? (process.env.VERCEL ? "" : DEV_KEY)).trim();
const KEY = (RAW && !RAW.startsWith("0x") ? `0x${RAW}` : RAW) as `0x${string}`;
const TTL_S = 7 * 24 * 3600;

const deployments = JSON.parse(readFileSync(new URL("../src/contracts/deployments.json", import.meta.url), "utf8"));

type DuelRecord = {
  duelId: string;
  chainId: number;
  seed: string;
  seedHash: `0x${string}`;
  gameKind: number; // 0 Reflex-Matrix, 1 Zahlen-Code
  creatorPet: string;
  creatorScore: number | null;
  challengerPet: string | null;
  challengerScore: number | null;
};

const mem = new Map<string, { v: string; exp: number }>();

async function kvGet(key: string): Promise<string | null> {
  if (!URL_ || !TOKEN) {
    const e = mem.get(key);
    if (!e || e.exp < Date.now()) return null;
    return e.v;
  }
  const r = await fetch(`${URL_}/pipeline`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify([["GET", key]]),
  });
  const out = (await r.json()) as { result?: string | null }[];
  return out[0]?.result ?? null;
}

async function kvSet(key: string, val: string): Promise<void> {
  if (!URL_ || !TOKEN) {
    mem.set(key, { v: val, exp: Date.now() + TTL_S * 1000 });
    return;
  }
  await fetch(`${URL_}/pipeline`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify([["SET", key, val, "EX", TTL_S]]),
  });
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function POST(request: Request): Promise<Response> {
  if (!KEY) return json({ error: "Duell-Server nicht konfiguriert (GAME_PRIVATE_KEY fehlt)" }, 500);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid json" }, 400);
  }

  // 1) Neuen Seed fuer createDuel vorbereiten (noch ohne duelId -> temporaerer Key ueber seedHash)
  if (body.op === "prepare") {
    const seed = randomBytes(16).toString("hex");
    const seedHash = keccak256(toBytes(`duel-seed:${seed}`));
    await kvSet(`bdl:duel:seed:${seedHash}`, seed);
    return json({ seed, seedHash });
  }

  // 2) Creator meldet seinen geprüften Lauf fuer eine on-chain duelId
  if (body.op === "submitCreator") {
    const chainId = Number(body.chainId);
    const duelId = String(BigInt(String(body.duelId)));
    const seedHash = String(body.seedHash) as `0x${string}`;
    const seed = await kvGet(`bdl:duel:seed:${seedHash}`);
    if (!seed) return json({ error: "Duell-Seed nicht gefunden" }, 404);
    const score = Math.max(0, Math.min(10000, Math.floor(Number(body.score) || 0)));
    const rec: DuelRecord = {
      duelId,
      chainId,
      seed,
      seedHash,
      gameKind: Number(body.gameKind) || 0,
      creatorPet: String(BigInt(String(body.creatorPet))),
      creatorScore: score,
      challengerPet: null,
      challengerScore: null,
    };
    await kvSet(`bdl:duel:${chainId}:${duelId}`, JSON.stringify(rec));
    return json({ ok: true });
  }

  // 3) Challenger holt sich denselben Seed (Creator-Score bleibt geheim!)
  if (body.op === "getSeed") {
    const chainId = Number(body.chainId);
    const duelId = String(BigInt(String(body.duelId)));
    const raw = await kvGet(`bdl:duel:${chainId}:${duelId}`);
    if (!raw) return json({ error: "Duell-Daten noch nicht bereit (Ersteller hat seinen Lauf evtl. noch nicht beendet)" }, 404);
    const rec = JSON.parse(raw) as DuelRecord;
    return json({ seed: rec.seed, gameKind: rec.gameKind });
  }

  // 4) Challenger reicht seinen Score ein -> Vergleich + EIP-712 Settlement-Signatur
  if (body.op === "finishChallenger") {
    const chainId = Number(body.chainId);
    const duelId = String(BigInt(String(body.duelId)));
    const raw = await kvGet(`bdl:duel:${chainId}:${duelId}`);
    if (!raw) return json({ error: "Duell nicht gefunden" }, 404);
    const rec = JSON.parse(raw) as DuelRecord;
    const challengerPet = String(BigInt(String(body.challengerPet)));
    const challengerScore = Math.max(0, Math.min(10000, Math.floor(Number(body.score) || 0)));
    const creatorScore = rec.creatorScore ?? 0;

    rec.challengerPet = challengerPet;
    rec.challengerScore = challengerScore;
    await kvSet(`bdl:duel:${chainId}:${duelId}`, JSON.stringify(rec));

    const winnerPet = challengerScore > creatorScore ? challengerPet : rec.creatorPet;
    const winnerXp = 80;
    const loserXp = 25;
    const focusStat = rec.gameKind === 1 ? 2 : 1; // Code -> INT, Reflex -> AGI
    const expiry = BigInt(Math.floor(Date.now() / 1000) + 24 * 3600);

    const dep = deployments[String(chainId)];
    let settlement: { payload: Record<string, unknown>; sig: `0x${string}` } | null = null;
    if (dep?.PetProgression) {
      const account = privateKeyToAccount(KEY);
      const payload = {
        duelId: BigInt(duelId),
        winnerPet: BigInt(winnerPet),
        winnerXp,
        loserXp,
        focusStat,
        expiry,
      };
      const sig = await account.signTypedData({
        domain: { name: "BDL Pet Games", version: "1", chainId, verifyingContract: dep.PetProgression as Address },
        types: {
          DuelSettlement: [
            { name: "duelId", type: "uint256" },
            { name: "winnerPet", type: "uint256" },
            { name: "winnerXp", type: "uint16" },
            { name: "loserXp", type: "uint16" },
            { name: "focusStat", type: "uint8" },
            { name: "expiry", type: "uint64" },
          ],
        },
        primaryType: "DuelSettlement",
        message: payload,
      });
      settlement = {
        payload: {
          duelId,
          winnerPet,
          winnerXp,
          loserXp,
          focusStat,
          expiry: expiry.toString(),
        },
        sig,
      };
    }

    return json({
      creatorScore,
      challengerScore,
      winnerPet,
      winnerXp,
      loserXp,
      settlement,
    });
  }

  return json({ error: "unbekannte Aktion" }, 400);
}

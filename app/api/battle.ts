// Server-Verifikation & EIP-712 Signatur fuer die Echtzeit Vampire-Boss-Arena (PC & Handy-Caretaker).
// Env: GAME_PRIVATE_KEY (wie api/game.ts)
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { keccak256, toBytes, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  BOSSES,
  bossMaxHpFor,
  computeArenaSummary,
  petMaxHpFor,
  type ArenaFinishPayload,
  type ArenaSummary,
  type BossDifficulty,
  type UpgradeId,
} from "./_battle.js";

const DEV_KEY = "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e";
const RAW = (process.env.GAME_PRIVATE_KEY ?? (process.env.VERCEL ? "" : DEV_KEY)).trim();
const KEY = (RAW && !RAW.startsWith("0x") ? `0x${RAW}` : RAW) as `0x${string}`;
const TOKEN_TTL_MS = 20 * 60 * 1000;
const CLAIM_TTL_S = 24 * 3600;

const deployments = JSON.parse(readFileSync(new URL("../src/contracts/deployments.json", import.meta.url), "utf8"));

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
    return Date.now() - r.iat > TOKEN_TTL_MS ? null : r;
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

  if (body.op === "start") {
    const difficulty = Number(body.difficulty);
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

    const summary = computeArenaSummary(tok.difficulty, tok.stats, payload);
    const claims = await signClaims(tok, summary);
    return json({ summary, ...claims });
  }

  return json({ error: "unbekannte Aktion" }, 400);
}

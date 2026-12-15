// Server-Verifikation & EIP-712 Signatur fuer PvE-Taktikkampfe (PC & Handy-Caretaker).
// Env: GAME_PRIVATE_KEY (wie api/game.ts)
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { keccak256, toBytes, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { battlePlan, simulateBattle, type BattleMove } from "./_battle.js";

const DEV_KEY = "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e";
const RAW = (process.env.GAME_PRIVATE_KEY ?? (process.env.VERCEL ? "" : DEV_KEY)).trim();
const KEY = (RAW && !RAW.startsWith("0x") ? `0x${RAW}` : RAW) as `0x${string}`;
const TOKEN_TTL_MS = 20 * 60 * 1000;
const CLAIM_TTL_S = 24 * 3600;

const deployments = JSON.parse(readFileSync(new URL("../src/contracts/deployments.json", import.meta.url), "utf8"));

type BattleToken = {
  id: string;
  seed: string;
  difficulty: 0 | 1 | 2;
  petId: string;
  player: Address;
  chainId: number;
  stats: [number, number, number, number];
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
    if (difficulty !== 0 && difficulty !== 1 && difficulty !== 2) return json({ error: "ungueltige Schwierigkeit" }, 400);
    const chainId = Number(body.chainId);
    const dep = deployments[String(chainId)];
    if (!dep?.PetProgression && !dep?.PetGames) return json({ error: `nicht verfuegbar auf Chain ${chainId}` }, 400);
    const rawStats = Array.isArray(body.stats) ? body.stats.map((x) => Math.max(1, Math.min(200, Number(x) || 10))) : [15, 15, 15, 15];
    const stats: [number, number, number, number] = [rawStats[0] ?? 15, rawStats[1] ?? 15, rawStats[2] ?? 15, rawStats[3] ?? 15];

    const tok: BattleToken = {
      id: randomBytes(16).toString("hex"),
      seed: randomBytes(16).toString("hex"),
      difficulty,
      petId: String(BigInt(String(body.petId))),
      player: String(body.player) as Address,
      chainId,
      stats,
      iat: Date.now(),
    };
    const plan = battlePlan(tok.seed, difficulty);
    return json({
      token: seal(tok),
      cues: plan.map((p) => p.cue),
      maxRounds: plan.length,
    });
  }

  if (body.op === "finish") {
    const tok = open(String(body.token ?? ""));
    if (!tok) return json({ error: "Kampf abgelaufen oder ungueltig" }, 400);
    const moves = Array.isArray(body.moves)
      ? body.moves.map(Number).filter((m): m is BattleMove => m === 0 || m === 1 || m === 2 || m === 3)
      : [];
    if (moves.length === 0) return json({ error: "keine Zuege" }, 400);

    const summary = simulateBattle(tok.seed, tok.difficulty, tok.stats, moves);
    const dep = deployments[String(tok.chainId)];
    const account = privateKeyToAccount(KEY);
    const nonce = BigInt(keccak256(toBytes(`battle:${tok.id}`)));
    const expiry = BigInt(Math.floor(Date.now() / 1000) + CLAIM_TTL_S);

    let battleClaim: { result: Record<string, unknown>; sig: `0x${string}` } | null = null;
    if (dep?.PetProgression) {
      const result = {
        player: tok.player,
        petId: BigInt(tok.petId),
        difficulty: tok.difficulty,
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

    // Fallback-Voucher fuer bestehenden PetGames-Contract (bis PetProgression auf Chain 24888 deployed ist)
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

    return json({ summary, battleClaim, fallbackVoucher });
  }

  return json({ error: "unbekannte Aktion" }, 400);
}

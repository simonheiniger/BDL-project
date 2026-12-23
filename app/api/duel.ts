// Async-1v1-Skill-Duell-Server: verwaltet gemeinsame Seeds, gezielte Gegner & geheime Scores in Redis
// und sendet Push-Benachrichtigungen (FCM) an herausgeforderte Spieler + signiert EIP-712 DuelSettlement.
import { createSign, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createPublicClient, http, keccak256, toBytes, verifyMessage, type Abi, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const URL_ = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
const DEV_KEY = "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e";
const RAW = (process.env.GAME_PRIVATE_KEY ?? (process.env.VERCEL ? "" : DEV_KEY)).trim();
const KEY = (RAW && !RAW.startsWith("0x") ? `0x${RAW}` : RAW) as `0x${string}`;
const TTL_S = 7 * 24 * 3600;

const DUEL_GAME_META: Record<number, { label: string; focusStat: number }> = {
  0: { label: "Reflex-Matrix", focusStat: 1 }, // AGI
  1: { label: "Zahlen-Code Blitz", focusStat: 2 }, // INT
  2: { label: "Timber-Pet", focusStat: 0 }, // STR
  3: { label: "Sandsack-Kombo", focusStat: 0 }, // STR
  4: { label: "Snack-Koch", focusStat: 3 }, // VIT
  5: { label: "Pet-Angeln", focusStat: 3 }, // VIT
  6: { label: "Wolken-Hüpfer", focusStat: 1 }, // AGI
  7: { label: "Crossy-Pet", focusStat: 1 }, // AGI
  8: { label: "Wario-Blitz", focusStat: 2 }, // INT
  9: { label: "Moorhuhn-Jagd", focusStat: 1 }, // AGI
  10: { label: "Hex-Flow", focusStat: 2 }, // INT
  11: { label: "Pfeil-Flucht", focusStat: 2 }, // INT
};

const deployments = JSON.parse(readFileSync(new URL("../src/contracts/deployments.json", import.meta.url), "utf8"));
const abis = JSON.parse(readFileSync(new URL("../src/contracts/abis.json", import.meta.url), "utf8")) as Record<string, Abi>;
const RPC: Record<number, string | undefined> = {
  24888: process.env.BDL_RPC_URL ?? "http://185.48.228.49:8545",
  31337: process.env.VERCEL ? undefined : (process.env.LOCAL_RPC_URL ?? "http://127.0.0.1:8545"),
};

/** Text, den Konto oder Handy fuer "meine Duell-Punkte" signieren (gleich in src/components/DuelPanel.tsx) */
const myScoresMessage = (owner: string, until: number) =>
  `BDL Pets – meine Duell-Punkte anzeigen\nKonto: ${owner.toLowerCase()}\nGültig bis: ${until}`;

/** Darf `signer` die Punkte von `owner` sehen? Das Konto selbst oder ein on-chain freigegebenes Handy (Caretaker). */
async function mayViewScores(chainId: number, owner: Address, signer: Address): Promise<boolean> {
  if (owner.toLowerCase() === signer.toLowerCase()) return true;
  const pets = deployments[String(chainId)]?.PetNFT as Address | undefined;
  if (!pets || !RPC[chainId]) return false;
  const until = (await createPublicClient({ transport: http(RPC[chainId]) }).readContract({
    address: pets,
    abi: abis.PetNFT,
    functionName: "caretakerUntil",
    args: [owner, signer],
  })) as bigint;
  return until > BigInt(Math.floor(Date.now() / 1000));
}

type DuelRecord = {
  duelId: string;
  chainId: number;
  seed: string;
  seedHash: `0x${string}`;
  gameKind: number; // 0 Reflex-Matrix, 1 Zahlen-Code
  creatorPet: string;
  creatorAddress?: string | null;
  creatorName?: string | null;
  targetAddress?: string | null;
  targetName?: string | null;
  stakeEth?: string | null;
  creatorScore: number | null;
  challengerPet: string | null;
  challengerScore: number | null;
};

type ServiceAccount = { project_id: string; client_email: string; private_key: string };
const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

async function sendPlayerPush(wallet: string | null | undefined, title: string, body: string, tag: string) {
  if (!wallet || !/^0x[0-9a-fA-F]{40}$/.test(wallet)) return;
  const rawSa = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!rawSa) return;
  try {
    const sa = JSON.parse(rawSa) as ServiceAccount;
    const now = Math.floor(Date.now() / 1000);
    const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claim = b64url(
      JSON.stringify({
        iss: sa.client_email,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      }),
    );
    const sig = createSign("RSA-SHA256").update(`${head}.${claim}`).sign(sa.private_key, "base64url");
    const tr = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${sig}` }),
    });
    const tb = (await tr.json()) as { access_token?: string };
    if (!tb.access_token) return;
    await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: "POST",
      headers: { authorization: `Bearer ${tb.access_token}`, "content-type": "application/json" },
      body: JSON.stringify({
        message: {
          topic: `player-${wallet.toLowerCase()}`,
          notification: { title, body },
          android: { priority: "high", notification: { tag, channel_id: "turniere" } },
          webpush: {
            headers: { Urgency: "high" },
            notification: { title, body, icon: "/apple-touch-icon.png", badge: "/apple-touch-icon.png", tag },
            fcm_options: { link: "/" },
          },
        },
      }),
    });
  } catch {
    /* Push-Fehler blockieren das Duell nicht */
  }
}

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

async function kvMGet(keys: string[]): Promise<(string | null)[]> {
  if (keys.length === 0) return [];
  if (!URL_ || !TOKEN) {
    return keys.map((k) => {
      const e = mem.get(k);
      return e && e.exp >= Date.now() ? e.v : null;
    });
  }
  const r = await fetch(`${URL_}/pipeline`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(keys.map((k) => ["GET", k])),
  });
  const out = (await r.json()) as { result?: string | null }[];
  return out.map((o) => o?.result ?? null);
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

export async function POST(request: Request): Promise<Response> {
  if (!KEY) return json({ error: "Duell-Server nicht konfiguriert (GAME_PRIVATE_KEY fehlt)" }, 500);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid json" }, 400);
  }

  // 0a) Geschenk-Push an den Besitzer eines fremden Pets senden
  if (body.op === "gift-notify") {
    const targetAddress = typeof body.targetAddress === "string" && /^0x[0-9a-fA-F]{40}$/.test(body.targetAddress) ? body.targetAddress : "";
    const petName = String(body.petName ?? "dein Pet").slice(0, 40);
    const itemName = String(body.itemName ?? "ein Accessoire").slice(0, 40);
    const fromAddr = typeof body.fromAddress === "string" && /^0x[0-9a-fA-F]{40}$/.test(body.fromAddress)
      ? `${body.fromAddress.slice(0, 6)}…${body.fromAddress.slice(-4)}`
      : "einem Spieler";
    if (!targetAddress) return json({ error: "targetAddress fehlt" }, 400);
    await sendPlayerPush(
      targetAddress,
      `Geschenk für ${petName}!`,
      `Dir wurde „${itemName}“ von ${fromAddr} geschenkt – schau in den Rucksack!`,
      `gift-${Date.now()}`,
    );
    return json({ ok: true });
  }

  // 0b) Marktplatz-Angebot-Push an den Besitzer eines Pets senden
  if (body.op === "offer-notify") {
    const targetAddress = typeof body.targetAddress === "string" && /^0x[0-9a-fA-F]{40}$/.test(body.targetAddress) ? body.targetAddress : "";
    const petName = String(body.petName ?? "dein Pet").slice(0, 40);
    const amountEth = String(body.amountEth ?? "?").slice(0, 20);
    const fromAddr = typeof body.fromAddress === "string" && /^0x[0-9a-fA-F]{40}$/.test(body.fromAddress)
      ? `${body.fromAddress.slice(0, 6)}…${body.fromAddress.slice(-4)}`
      : "einem Spieler";
    if (!targetAddress) return json({ error: "targetAddress fehlt" }, 400);
    await sendPlayerPush(
      targetAddress,
      `Kaufangebot für ${petName}!`,
      `${fromAddr} bietet ${amountEth} ETH für ${petName} – schau auf dem Marktplatz vorbei!`,
      `offer-${Date.now()}`,
    );
    return json({ ok: true });
  }

  // 0c) Push an Bieter, wenn sein Kaufangebot angenommen wurde
  if (body.op === "offer-accepted-notify") {
    const targetAddress = typeof body.targetAddress === "string" && /^0x[0-9a-fA-F]{40}$/.test(body.targetAddress) ? body.targetAddress : "";
    const petName = String(body.petName ?? "dein neues Pet").slice(0, 40);
    const amountEth = String(body.amountEth ?? "?").slice(0, 20);
    if (!targetAddress) return json({ error: "targetAddress fehlt" }, 400);
    await sendPlayerPush(
      targetAddress,
      `Angebot für ${petName} angenommen!`,
      `Dein Gebot über ${amountEth} ETH wurde angenommen – ${petName} gehört jetzt dir!`,
      `offer-acc-${Date.now()}`,
    );
    return json({ ok: true });
  }

  // 0) Metadaten (Ziel-Gegner, Namen) fuer Lobby-Anzeige abrufen (ohne Seed & ohne Score!)
  if (body.op === "meta") {
    const chainId = Number(body.chainId);
    const ids = Array.isArray(body.duelIds) ? body.duelIds.slice(0, 40).map((x) => String(x)) : [];
    const rawList = await kvMGet(ids.map((id) => `bdl:duel:${chainId}:${id}`));
    const meta: Record<
      string,
      {
        targetAddress: string | null;
        targetName: string | null;
        creatorName: string | null;
        creatorScore?: number;
        challengerScore?: number;
      }
    > = {};
    ids.forEach((id, i) => {
      if (!rawList[i]) return;
      try {
        const rec = JSON.parse(rawList[i]!) as DuelRecord;
        // Erst wenn beide gespielt haben, sind die Punkte kein Geheimnis mehr (Verlauf zeigt den Punktestand)
        const both = rec.challengerScore !== null && rec.creatorScore !== null;
        meta[id] = {
          targetAddress: rec.targetAddress ?? null,
          targetName: rec.targetName ?? null,
          creatorName: rec.creatorName ?? null,
          ...(both ? { creatorScore: rec.creatorScore!, challengerScore: rec.challengerScore! } : {}),
        };
      } catch {
        /* egal */
      }
    });
    return json({ meta });
  }

  // 0b) Eigene Punkte in offenen Duellen (nur fuer das Konto selbst bzw. sein freigegebenes Handy, signiert)
  if (body.op === "myScores") {
    const chainId = Number(body.chainId);
    const owner = String(body.owner ?? "");
    const signer = String(body.signer ?? "");
    const until = Number(body.until);
    const sig = String(body.sig ?? "") as `0x${string}`;
    const now = Math.floor(Date.now() / 1000);
    if (!/^0x[0-9a-fA-F]{40}$/.test(owner) || !/^0x[0-9a-fA-F]{40}$/.test(signer)) return json({ error: "ungueltige Adresse" }, 400);
    if (!Number.isFinite(until) || until < now || until > now + 25 * 3600) return json({ code: "SCORES_SIGNATURE_EXPIRED", error: "Signatur abgelaufen" }, 401);
    const valid = await verifyMessage({ address: signer as Address, message: myScoresMessage(owner, until), signature: sig }).catch(
      () => false,
    );
    if (!valid || !(await mayViewScores(chainId, owner as Address, signer as Address))) {
      return json({ code: "SCORES_FORBIDDEN", error: "nicht berechtigt" }, 403);
    }
    const ids = Array.isArray(body.duelIds) ? body.duelIds.slice(0, 40).map((x) => String(x)) : [];
    const rawList = await kvMGet(ids.map((id) => `bdl:duel:${chainId}:${id}`));
    const scores: Record<string, number> = {};
    ids.forEach((id, i) => {
      if (!rawList[i]) return;
      try {
        const rec = JSON.parse(rawList[i]!) as DuelRecord;
        if (rec.creatorAddress === owner.toLowerCase() && rec.creatorScore !== null) scores[id] = rec.creatorScore;
      } catch {
        /* egal */
      }
    });
    return json({ scores });
  }

  // 1) Neuen Seed fuer createDuel vorbereiten
  if (body.op === "prepare") {
    const seed = randomBytes(16).toString("hex");
    const seedHash = keccak256(toBytes(`duel-seed:${seed}`));
    await kvSet(`bdl:duel:seed:${seedHash}`, seed);
    return json({ seed, seedHash });
  }

  // 2) Creator meldet seinen Lauf fuer eine on-chain duelId (+ optional gezielter Gegner -> Push!)
  if (body.op === "submitCreator") {
    const chainId = Number(body.chainId);
    const duelId = String(BigInt(String(body.duelId)));
    const seedHash = String(body.seedHash) as `0x${string}`;
    const seed = await kvGet(`bdl:duel:seed:${seedHash}`);
    if (!seed) return json({ code: "DUEL_SEED_MISSING", error: "Duell-Seed nicht gefunden" }, 404);
    const score = Math.max(0, Math.min(10000, Math.floor(Number(body.score) || 0)));
    const rawTarget = typeof body.targetAddress === "string" ? body.targetAddress.trim() : "";
    const targetAddress = /^0x[0-9a-fA-F]{40}$/.test(rawTarget) ? rawTarget.toLowerCase() : null;
    const targetName = typeof body.targetName === "string" && body.targetName.trim() ? body.targetName.trim().slice(0, 40) : null;
    const creatorName = typeof body.creatorName === "string" && body.creatorName.trim() ? body.creatorName.trim().slice(0, 40) : `Pet #${body.creatorPet}`;
    const creatorAddress =
      typeof body.creatorAddress === "string" && /^0x[0-9a-fA-F]{40}$/.test(body.creatorAddress)
        ? body.creatorAddress.toLowerCase()
        : null;
    const stakeEth = typeof body.stakeEth === "string" ? body.stakeEth : "0";
    const gameKind = Number(body.gameKind) || 0;

    const rec: DuelRecord = {
      duelId,
      chainId,
      seed,
      seedHash,
      gameKind,
      creatorPet: String(BigInt(String(body.creatorPet))),
      creatorAddress,
      creatorName,
      targetAddress,
      targetName,
      stakeEth,
      creatorScore: score,
      challengerPet: null,
      challengerScore: null,
    };
    await kvSet(`bdl:duel:${chainId}:${duelId}`, JSON.stringify(rec));

    if (targetAddress) {
      const gameLabel = DUEL_GAME_META[gameKind]?.label ?? "1v1-Duell";
      const stakeLabel = Number(stakeEth) > 0 ? `${stakeEth} ETH Einsatz` : "Gratis";
      await sendPlayerPush(
        targetAddress,
        "Duell-Herausforderung!",
        `${creatorName} fordert dich im ${gameLabel} heraus (${stakeLabel}) – Duell #${duelId}!`,
        `duel-invite-${duelId}`,
      );
    }

    return json({ ok: true });
  }

  // 3) Challenger holt sich denselben Seed (Creator-Score bleibt geheim!)
  if (body.op === "getSeed") {
    const chainId = Number(body.chainId);
    const duelId = String(BigInt(String(body.duelId)));
    const raw = await kvGet(`bdl:duel:${chainId}:${duelId}`);
    if (!raw) return json({ code: "DUEL_NOT_READY", error: "Duell-Daten noch nicht bereit (Ersteller hat seinen Lauf evtl. noch nicht beendet)" }, 404);
    const rec = JSON.parse(raw) as DuelRecord;
    return json({ seed: rec.seed, gameKind: rec.gameKind });
  }

  // 4) Challenger reicht seinen Score ein -> Vergleich + EIP-712 Settlement-Signatur + Push an Ersteller
  if (body.op === "finishChallenger") {
    const chainId = Number(body.chainId);
    const duelId = String(BigInt(String(body.duelId)));
    const raw = await kvGet(`bdl:duel:${chainId}:${duelId}`);
    if (!raw) return json({ code: "DUEL_NOT_FOUND", error: "Duell nicht gefunden" }, 404);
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
    const focusStat = DUEL_GAME_META[rec.gameKind]?.focusStat ?? 1;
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

    if (rec.creatorAddress) {
      const creatorWon = winnerPet === rec.creatorPet;
      await sendPlayerPush(
        rec.creatorAddress,
        creatorWon ? `🏆 Duell #${duelId} gewonnen!` : `🥊 Duell #${duelId} beendet`,
        creatorWon
          ? `Dein Pet hat mit ${creatorScore} vs. ${challengerScore} gewonnen – hol dir deinen Gewinn ab!`
          : `Dein Gegner hat mit ${challengerScore} vs. ${creatorScore} gewonnen.`,
        `duel-done-${duelId}`,
      );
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

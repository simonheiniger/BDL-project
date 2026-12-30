// Gas-Tankstelle fuer Handy-Schluessel (Caretaker): Das Handy bekommt beim Koppeln kein ETH mehr, sondern holt sich
// hier bei Bedarf einen kleinen Betrag fuer Gas + Pflegegebuehr. Geht ein Handy verloren oder wird die App
// deinstalliert, ist hoechstens dieser Kleinbetrag weg (frueher: das ganze beim Koppeln mitgeschickte Guthaben).
//
// Missbrauchsschutz: nur on-chain freigegebene Handys, deren Besitzer mind. 1 Pet hat; nur wenn das Handy fast leer
// ist; Tageslimit pro Handy und pro Besitzer. Das ETH geht immer an das freigegebene Handy, nie an den Anfragenden.
//
// Einladungscodes ({ op: "invite", code, address }): Startguthaben fuer neue Spieler. Jeder Code gilt einmal, jede
// Adresse bekommt nur einmal etwas. Codes erzeugen: scripts/invite-codes.ts
//
// Einladungen aus der App ({ op: "inviteCreate" | "inviteList", signer, until, sig }): nur der Besitzer von PetHouse oder
// ein Handy, das er on-chain freigegeben hat.
//
// Env: INVITE_SECRET (mind. 32 Zeichen; ohne sind Einladungen aus), INVITE_ETH (Startguthaben, Default 0.0005),
//      GAS_STATION_PRIVATE_KEY (sonst REVEAL_PRIVATE_KEY), optional BASE_RPC_URL, Redis wie api/relay.ts
import { readFileSync } from "node:fs";
import {
  createWalletClient,
  formatEther,
  http,
  isAddress,
  parseEther,
  verifyMessage,
  type Abi,
  type Address,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CHAIN_ID, RPC_URL, chainOf, clientFor } from "./_chain.js";
import { APP_START, inviteAdminMessage, makeInvite, readInvite } from "./_invite.js";
import { kv, kvPersistent } from "./_kv.js";

const DEV_KEY = "0x4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356"; // Hardhat-Test-Key #7 (nur lokal)
const RAW = (process.env.GAS_STATION_PRIVATE_KEY ?? process.env.REVEAL_PRIVATE_KEY ?? (process.env.VERCEL ? "" : DEV_KEY)).trim();
const KEY = (RAW && !RAW.startsWith("0x") ? `0x${RAW}` : RAW) as `0x${string}`;

const TOP_UP = parseEther("0.0001"); // Standard-Aufladung fuer Pflege, Boss-Gebuehren & Duelle
const LOW = parseEther("0.00005"); // Standard-Schwelle: rechtzeitig nachfuellen (gleich wie src/caretaker.ts)
const MAX_NEEDED = parseEther("0.0015"); // Max. per Tankstelle abgedeckter Bedarf (Ei, Boxen, Duell-Einsatz, Marktplatz)
const GAS_BUFFER = parseEther("0.00005");
const MAX_PER_PHONE_DAY = 25;
const MAX_PER_OWNER_DAY = 40;
const INVITE_ETH = parseEther(process.env.INVITE_ETH?.trim() || "0.0005");
const MAX_INVITE_TRIES_DAY = 20; // pro IP, gegen Durchprobieren

const deployments = JSON.parse(readFileSync(new URL("../src/contracts/deployments.json", import.meta.url), "utf8"));
const abis = JSON.parse(readFileSync(new URL("../src/contracts/abis.json", import.meta.url), "utf8")) as Record<string, Abi>;

// ---- Zaehler (Upstash Redis / Vercel KV REST, lokal In-Memory) ----------------------------------------------------
const URL_ = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
const mem = new Map<string, number>();

/** Zaehler erhoehen (laeuft nach 2 Tagen ab) und neuen Stand liefern */
async function bump(key: string): Promise<number> {
  if (!URL_ || !TOKEN) {
    const n = (mem.get(key) ?? 0) + 1;
    mem.set(key, n);
    return n;
  }
  const r = await fetch(`${URL_}/pipeline`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify([
      ["INCR", key],
      ["EXPIRE", key, 172800],
    ]),
  });
  if (!r.ok) throw new Error(`store ${r.status}`);
  const [incr] = (await r.json()) as { result?: number; error?: string }[];
  if (incr.error) throw new Error(incr.error);
  return Number(incr.result);
}

// ---- Handler --------------------------------------------------------------------------------------------------------
// Handy-App (Capacitor, Android) hat die Origin https://localhost; normale Aufrufe sind same-origin
function corsHeaders(request?: Request) {
  const origin = request?.headers.get("origin") ?? "";
  const allowed =
    origin === "https://localhost" ||
    origin === "http://localhost" ||
    origin === "capacitor://localhost" ||
    origin.endsWith(".vercel.app")
      ? origin
      : "https://localhost";
  return {
    "access-control-allow-origin": allowed,
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
  };
}
const json = (body: unknown, status = 200, request?: Request) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...corsHeaders(request) },
  });

/** Diagnose: Tankstellen-Adresse + Kontostand. Gibt nie den Key heraus. */
export async function GET(request: Request): Promise<Response> {
  if (!KEY) return json({ configured: false }, 200, request);
  const address = privateKeyToAccount(KEY).address;
  try {
    const balance = await clientFor(CHAIN_ID).getBalance({ address });
    return json({ configured: true, address, balance: formatEther(balance) }, 200, request);
  } catch (e) {
    return json({ configured: true, address, error: (e as Error).message.split("\n")[0] }, 200, request);
  }
}

export function OPTIONS(request: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request: Request): Promise<Response> {
  try {
    return await handle(request);
  } catch (e) {
    console.error(e);
    return json({ error: `Tankstellen-Fehler: ${(e as Error).message.split("\n")[0]}` }, 500, request);
  }
}

async function handle(request: Request): Promise<Response> {
  if (!KEY) return json({ error: "Tankstelle nicht konfiguriert (GAS_STATION_PRIVATE_KEY fehlt)" }, 500, request);
  let body: { op?: unknown; signer?: unknown; until?: unknown; sig?: unknown; code?: unknown; address?: unknown; caretaker?: unknown; chainId?: unknown; neededWei?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid json" }, 400, request);
  }
  if (body.op === "invite") return redeemInvite(request, body.code, body.address);
  if (body.op === "inviteCreate" || body.op === "inviteList") return manageInvites(request, body.op, body);
  const caretaker = body.caretaker;
  if (typeof caretaker !== "string" || !isAddress(caretaker)) return json({ error: "ungueltige Handy-Adresse" }, 400, request);
  if (Number(body.chainId ?? CHAIN_ID) !== CHAIN_ID) return json({ error: "Tankstelle nur auf Base Sepolia" }, 400, request);

  let needed = 0n;
  if (typeof body.neededWei === "string" && /^\d+$/.test(body.neededWei)) {
    const parsed = BigInt(body.neededWei);
    needed = parsed > MAX_NEEDED ? MAX_NEEDED : parsed;
  }
  const threshold = needed > 0n ? (needed + GAS_BUFFER > LOW ? needed + GAS_BUFFER : LOW) : LOW;

  const pets = { address: deployments[String(CHAIN_ID)].PetNFT as Address, abi: abis.PetNFT };
  const pc = clientFor(CHAIN_ID);

  const balance = await pc.getBalance({ address: caretaker });
  if (balance >= threshold) return json({ ok: true, skipped: "genug Guthaben", balance: formatEther(balance) }, 200, request);

  // Freigaben dieses Handys: unter allen Pet-Besitzern suchen
  const total = (await pc.readContract({ ...pets, functionName: "totalMinted" })) as bigint;
  const petOwners = await Promise.all(
    Array.from({ length: Number(total) }, (_, i) =>
      (pc.readContract({ ...pets, functionName: "ownerOf", args: [BigInt(i + 1)] }) as Promise<Address>).catch(() => null),
    ),
  );
  const candidates = [...new Set(petOwners.filter((o): o is Address => !!o))]; // hat also mind. 1 Pet
  const untils = await Promise.all(
    candidates.map((o) => pc.readContract({ ...pets, functionName: "caretakerUntil", args: [o, caretaker] }) as Promise<bigint>),
  );
  const now = BigInt(Math.floor(Date.now() / 1000));
  const owner = candidates.find((_, i) => untils[i] > now);
  if (!owner) return json({ code: "GAS_NOT_AUTHORIZED", error: "Handy ist nicht (mehr) freigegeben" }, 403, request);

  const day = Math.floor(Date.now() / 86_400_000);
  const [perPhone, perOwner] = await Promise.all([
    bump(`gas:c:${caretaker.toLowerCase()}:${day}`),
    bump(`gas:o:${owner.toLowerCase()}:${day}`),
  ]);
  if (perPhone > MAX_PER_PHONE_DAY || perOwner > MAX_PER_OWNER_DAY) {
    return json({ code: "GAS_DAILY_LIMIT", error: "Tageslimit der Tankstelle erreicht – morgen wieder oder am PC aufladen" }, 429, request);
  }

  const deficit = threshold - balance;
  const amount = deficit > TOP_UP ? deficit : TOP_UP;

  const account = privateKeyToAccount(KEY);
  const stationBal = await pc.getBalance({ address: account.address });
  if (stationBal < amount + GAS_BUFFER) {
    return json({ code: "GAS_EMPTY", error: "Gas-Tankstelle hat nicht genug Test-ETH" }, 503, request);
  }
  const hash = await sendEth(caretaker, amount);
  const rc = await pc.waitForTransactionReceipt({ hash, timeout: 60_000 });
  if (rc.status !== "success") return json({ code: "GAS_FAILED", error: "Aufladen fehlgeschlagen" }, 500, request);
  return json({ ok: true, hash, amount: formatEther(amount) }, 200, request);
}

/** ETH senden; bei paralleler Nutzung des Schluessels (Nonce schon vergeben) nochmal versuchen */
async function sendEth(to: Address, value: bigint) {
  const wallet = createWalletClient({ account: privateKeyToAccount(KEY), chain: chainOf(CHAIN_ID), transport: http(RPC_URL) });
  for (let i = 1; ; i++) {
    try {
      return await wallet.sendTransaction({ to, value } as never);
    } catch (e) {
      if (i >= 4 || !/nonce too low|already known|underpriced/i.test(String((e as Error).message))) throw e;
      await new Promise((r) => setTimeout(r, 1_000));
    }
  }
}

async function redeemInvite(request: Request, code: unknown, address: unknown): Promise<Response> {
  const fail = (status: number, error: string) => json({ code: "INVITE", error }, status, request);
  const secret = process.env.INVITE_SECRET?.trim();
  if (!secret || secret.length < 32 || !kvPersistent) return fail(503, "Einladungen sind gerade nicht aktiv");
  if (typeof address !== "string" || !isAddress(address)) return fail(400, "Ungültige Wallet-Adresse");

  const ip = (request.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  if ((await bump(`invite:ip:${ip}:${Math.floor(Date.now() / 86_400_000)}`)) > MAX_INVITE_TRIES_DAY) {
    return fail(429, "Zu viele Versuche – bitte morgen nochmal");
  }
  const n = typeof code === "string" ? readInvite(secret, code) : null;
  if (n === null) return fail(400, "Dieser Einladungscode ist ungültig");

  const pc = clientFor(CHAIN_ID);
  const station = await pc.getBalance({ address: privateKeyToAccount(KEY).address });
  if (station < INVITE_ETH + GAS_BUFFER) return fail(503, "Der Topf für Startguthaben ist leer – bitte Admin Bescheid geben");

  // Erst reservieren, dann senden: zwei gleichzeitige Anfragen koennen den Code nicht doppelt einloesen
  const addrKey = `bdl:invite:addr:${CHAIN_ID}:${address.toLowerCase()}`;
  const codeKey = `bdl:invite:code:${CHAIN_ID}:${n}`;
  if ((await kv([["SET", addrKey, String(n), "NX"]]))[0] !== "OK") return fail(409, "Diese Wallet hat ihr Startguthaben schon bekommen");
  if ((await kv([["SET", codeKey, address.toLowerCase(), "NX"]]))[0] !== "OK") {
    await kv([["DEL", addrKey]]);
    return fail(409, "Dieser Einladungscode wurde schon eingelöst");
  }
  let hash;
  try {
    hash = await sendEth(address, INVITE_ETH);
  } catch (e) {
    await kv([["DEL", codeKey], ["DEL", addrKey]]); // nichts gesendet -> Code bleibt gueltig
    throw e;
  }
  // Ab hier ist das ETH unterwegs: Reservierung bleibt, auch wenn das Warten fehlschlaegt
  await pc.waitForTransactionReceipt({ hash, timeout: 45_000 }).catch(() => {});
  return json({ ok: true, hash, amount: formatEther(INVITE_ETH) }, 200, request);
}

const MAX_INVITES_DAY = 30;
const INVITES_SHOWN = 30;

/** Unterschrift gueltig und Unterzeichner = Besitzer von PetHouse oder dessen freigegebenes Handy? */
async function isInviteAdmin(signer: Address, until: number, sig: `0x${string}`): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(until) || until < now || until > now + 3700) return false;
  const valid = await verifyMessage({ address: signer, message: inviteAdminMessage(CHAIN_ID, until), signature: sig }).catch(() => false);
  if (!valid) return false;
  const d = deployments[String(CHAIN_ID)];
  const pc = clientFor(CHAIN_ID);
  const owner = (await pc.readContract({ address: d.PetHouse, abi: abis.PetHouse, functionName: "owner" })) as Address;
  if (owner.toLowerCase() === signer.toLowerCase()) return true;
  const granted = (await pc.readContract({ address: d.PetNFT, abi: abis.PetNFT, functionName: "caretakerUntil", args: [owner, signer] })) as bigint;
  return granted > BigInt(now);
}

async function manageInvites(request: Request, op: string, body: { signer?: unknown; until?: unknown; sig?: unknown }): Promise<Response> {
  const fail = (status: number, error: string) => json({ code: "INVITE", error }, status, request);
  const secret = process.env.INVITE_SECRET?.trim();
  if (!secret || secret.length < 32 || !kvPersistent) return fail(503, "Einladungen sind gerade nicht aktiv");
  const { signer, until, sig } = body;
  if (typeof signer !== "string" || !isAddress(signer) || typeof sig !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(sig)) {
    return fail(400, "Unterschrift fehlt");
  }
  if (!(await isInviteAdmin(signer, Number(until), sig as `0x${string}`))) return fail(403, "Nur der Spielleiter kann einladen");

  const counter = `bdl:invite:count:${CHAIN_ID}`;
  let created: string | undefined;
  if (op === "inviteCreate") {
    if ((await bump(`invite:made:${CHAIN_ID}:${Math.floor(Date.now() / 86_400_000)}`)) > MAX_INVITES_DAY) {
      return fail(429, "Heute wurden schon viele Einladungen erstellt – morgen geht es weiter");
    }
    created = makeInvite(secret, APP_START + Number((await kv([["INCR", counter]]))[0]));
  }
  const count = Number((await kv([["GET", counter]]))[0] ?? 0);
  const numbers = Array.from({ length: Math.min(count, INVITES_SHOWN) }, (_, i) => APP_START + count - i); // neueste zuerst
  const used = await kv(numbers.map((n) => ["GET", `bdl:invite:code:${CHAIN_ID}:${n}`]));
  return json({ code: created, invites: numbers.map((n, i) => ({ code: makeInvite(secret, n), usedBy: used[i] ?? null })) }, 200, request);
}

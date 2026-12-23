// Gas-Tankstelle fuer Handy-Schluessel (Caretaker): Das Handy bekommt beim Koppeln kein ETH mehr, sondern holt sich
// hier bei Bedarf einen kleinen Betrag fuer Gas + Pflegegebuehr. Geht ein Handy verloren oder wird die App
// deinstalliert, ist hoechstens dieser Kleinbetrag weg (frueher: das ganze beim Koppeln mitgeschickte Guthaben).
//
// Missbrauchsschutz: nur on-chain freigegebene Handys, deren Besitzer mind. 1 Pet hat; nur wenn das Handy fast leer
// ist; Tageslimit pro Handy und pro Besitzer. Das ETH geht immer an das freigegebene Handy, nie an den Anfragenden.
//
// Env: GAS_STATION_PRIVATE_KEY (sonst REVEAL_PRIVATE_KEY), optional BDL_RPC_URL, Redis wie api/relay.ts
import { readFileSync } from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  http,
  isAddress,
  parseAbiItem,
  parseEther,
  type Abi,
  type Address,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const DEV_KEY = "0x4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356"; // Hardhat-Test-Key #7 (nur lokal)
const RAW = (process.env.GAS_STATION_PRIVATE_KEY ?? process.env.REVEAL_PRIVATE_KEY ?? (process.env.VERCEL ? "" : DEV_KEY)).trim();
const KEY = (RAW && !RAW.startsWith("0x") ? `0x${RAW}` : RAW) as `0x${string}`;
const RPC = process.env.BDL_RPC_URL ?? "http://185.48.228.49:8545";
const CHAIN_ID = 24888;

const TOP_UP = parseEther("0.01"); // Standard-Aufladung fuer Pflege, Boss-Gebuehren & Duelle
const LOW = parseEther("0.002"); // Standard-Schwelle: rechtzeitig nachfuellen
const MAX_NEEDED = parseEther("0.055"); // Max. per Tankstelle abgedeckter Bedarf (inkl. 0.05 ETH Duell-Einsatz auf dem Handy)
const GAS_BUFFER = parseEther("0.002");
const MAX_PER_PHONE_DAY = 25;
const MAX_PER_OWNER_DAY = 40;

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
    const balance = await createPublicClient({ transport: http(RPC) }).getBalance({ address });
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
  let body: { caretaker?: unknown; chainId?: unknown; neededWei?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid json" }, 400, request);
  }
  const caretaker = body.caretaker;
  if (typeof caretaker !== "string" || !isAddress(caretaker)) return json({ error: "ungueltige Handy-Adresse" }, 400, request);
  if (Number(body.chainId ?? CHAIN_ID) !== CHAIN_ID) return json({ error: "Tankstelle nur auf dem BDL-Testnetz" }, 400, request);

  let needed = 0n;
  if (typeof body.neededWei === "string" && /^\d+$/.test(body.neededWei)) {
    const parsed = BigInt(body.neededWei);
    needed = parsed > MAX_NEEDED ? MAX_NEEDED : parsed;
  }
  const threshold = needed > 0n ? (needed + GAS_BUFFER > LOW ? needed + GAS_BUFFER : LOW) : LOW;

  const pets = { address: deployments[String(CHAIN_ID)].PetNFT as Address, abi: abis.PetNFT };
  const pc = createPublicClient({ transport: http(RPC) });

  const balance = await pc.getBalance({ address: caretaker });
  if (balance >= threshold) return json({ ok: true, skipped: "genug Guthaben", balance: formatEther(balance) }, 200, request);

  // Freigaben dieses Handys: Besitzer aus den Events, gegen den aktuellen Contract-Stand geprueft
  const logs = await pc.getLogs({
    address: pets.address,
    event: parseAbiItem("event CaretakerSet(address indexed owner, address indexed caretaker, uint64 until)"),
    args: { caretaker },
    fromBlock: 0n,
  });
  const now = BigInt(Math.floor(Date.now() / 1000));
  let owner: Address | null = null;
  for (const o of new Set(logs.map((l) => l.args.owner as Address))) {
    const until = (await pc.readContract({ ...pets, functionName: "caretakerUntil", args: [o, caretaker] })) as bigint;
    if (until <= now) continue;
    const petCount = (await pc.readContract({ ...pets, functionName: "balanceOf", args: [o] })) as bigint;
    if (petCount > 0n) {
      owner = o;
      break;
    }
  }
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
  const wallet = createWalletClient({ account, transport: http(RPC) });
  const chain = { id: CHAIN_ID, name: "BDL", nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
  const hash = await wallet.sendTransaction({ chain, to: caretaker, value: amount });
  const rc = await pc.waitForTransactionReceipt({ hash, timeout: 60_000 });
  if (rc.status !== "success") return json({ code: "GAS_FAILED", error: "Aufladen fehlgeschlagen" }, 500, request);
  return json({ ok: true, hash, amount: formatEther(amount) }, 200, request);
}

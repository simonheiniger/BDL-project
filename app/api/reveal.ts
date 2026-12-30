// Reveal-Bot: schickt die 2. Transaktion des Commit-Reveal (PetNFT.hatch / GiftBoxes.open) fuer den Spieler,
// damit Ei/Box mit nur EINER MetaMask-Bestaetigung (dem Kauf) auskommen.
// Der Zufall bleibt der Hash des Kauf-Blocks: beim Signieren des Kaufs unbekannt, danach fix. Wer den Reveal
// sendet, aendert nichts am Ergebnis (beide Funktionen darf jeder aufrufen, Item/Stats gehen immer ans Pet).
// Der Bot kann also nichts manipulieren – er bezahlt nur das Gas.
//
// Turniere (api/_tournament.ts): { kind: "seed", id, seed } hinterlegt den Seed, { kind: "tournament", id } lost aus.
// GET ?settle=1 (taeglicher Vercel-Cron) schliesst liegengebliebene Turniere ab.
//
// Env: REVEAL_PRIVATE_KEY (eigener Key NUR fuer Reveals, mit etwas Test-ETH fuer Gas), optional BASE_RPC_URL
import { readFileSync } from "node:fs";
import { createWalletClient, formatEther, http, parseEventLogs, type Abi, type Address, type Hash } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CHAIN_ID, RPC, chainOf, clientFor, recentLogs } from "./_chain.js";
import { settleDue, settleTournament, storeSeed } from "./_tournament.js";

// Lokal (Hardhat): oeffentlicher Test-Key #7. Auf Vercel MUSS REVEAL_PRIVATE_KEY gesetzt sein.
const DEV_KEY = "0x4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356";
// Key robust einlesen: Leerzeichen/Zeilenumbruch weg, fehlendes 0x ergaenzen (haeufiger Copy-Paste-Fehler im Vercel-Dashboard)
const RAW = (process.env.REVEAL_PRIVATE_KEY ?? (process.env.VERCEL ? "" : DEV_KEY)).trim();
const KEY = (RAW && !RAW.startsWith("0x") ? `0x${RAW}` : RAW) as `0x${string}`;

const GAS_LIMIT = 2_000_000n;

const deployments = JSON.parse(readFileSync(new URL("../src/contracts/deployments.json", import.meta.url), "utf8"));
const abis = JSON.parse(readFileSync(new URL("../src/contracts/abis.json", import.meta.url), "utf8")) as Record<string, Abi>;

// Handy-App (Capacitor, Android) hat die Origin https://localhost; normale Aufrufe sind same-origin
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

function arenaOf(chainId: number) {
  const address = RPC[chainId] ? (deployments[String(chainId)]?.Arena as Address | undefined) : undefined;
  return address ? { address, abi: abis.Arena } : null;
}

async function tournament(kind: string, idRaw: unknown, seed: unknown, chainId: number): Promise<Response> {
  const arena = arenaOf(chainId);
  if (!arena) return json({ error: `keine Arena auf Chain ${chainId}` }, 400);
  if (typeof idRaw !== "string" || !/^\d{1,20}$/.test(idRaw)) return json({ error: "id erforderlich" }, 400);
  const id = BigInt(idRaw);
  try {
    if (kind === "seed") {
      if (typeof seed !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(seed)) return json({ error: "seed ungueltig" }, 400);
      const ok = await storeSeed(chainId, arena, id, seed as Hash);
      return ok ? json({ ok }) : json({ error: "Seed passt nicht zum Turnier" }, 409);
    }
    return json(await settleTournament(chainId, arena, id, privateKeyToAccount(KEY)));
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message.split("\n")[0] }, 502);
  }
}

/** Diagnose: Bot-Adresse + Kontostand (braucht Test-ETH fuers Gas). Gibt nie den Key heraus. */
export async function GET(request?: Request): Promise<Response> {
  if (!KEY) return json({ configured: false });
  if (request && new URL(request.url).searchParams.get("settle") === "1") {
    const arena = arenaOf(CHAIN_ID);
    if (!arena) return json({ error: "keine Arena" }, 400);
    return json({ settled: await settleDue(CHAIN_ID, arena, privateKeyToAccount(KEY)) });
  }
  const address = privateKeyToAccount(KEY).address;
  try {
    const balance = await clientFor(CHAIN_ID).getBalance({ address });
    return json({ configured: true, address, balance: formatEther(balance) });
  } catch (e) {
    return json({ configured: true, address, error: (e as Error).message.split("\n")[0] });
  }
}

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

type Kind = "egg" | "box" | "box2";
type Result = { hash: Hash | null; tier?: number; itemId?: number; rarity?: number };

const SPEC = {
  egg: { contract: "PetNFT", fn: "hatch", done: "Hatched", rearmed: "HatchRearmed", idArg: "petId" },
  box: { contract: "GiftBoxes", fn: "open", done: "BoxOpened", rearmed: "BoxRearmed", idArg: "ticketId" },
  // zweite Box-Reihe (Kleiderschrank): gleicher Contract-Code und dieselbe ABI wie GiftBoxes
  box2: { contract: "GiftBoxes2", fn: "open", done: "BoxOpened", rearmed: "BoxRearmed", idArg: "ticketId" },
} as const;

function toResult(kind: Kind, hash: Hash | null, args: Record<string, unknown>): Result {
  return kind === "egg"
    ? { hash, tier: Number(args.tier) }
    : { hash, itemId: Number(args.itemId), rarity: Number(args.rarity) };
}

const isNonceRace = (e: unknown) => /nonce too low|already known|replacement transaction underpriced/i.test(String((e as Error)?.message));

export async function POST(request: Request): Promise<Response> {
  if (!KEY) return json({ error: "Reveal-Bot nicht konfiguriert (REVEAL_PRIVATE_KEY fehlt)" }, 500);

  let body: { kind?: unknown; id?: unknown; chainId?: unknown; seed?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid json" }, 400);
  }
  const kind = body.kind === "egg" || body.kind === "box" || body.kind === "box2" ? (body.kind as Kind) : null;
  const chainId = Number(body.chainId ?? CHAIN_ID);
  if (body.kind === "seed" || body.kind === "tournament") return tournament(body.kind, body.id, body.seed, chainId);
  if (!kind || typeof body.id !== "string" || !/^\d{1,20}$/.test(body.id)) return json({ error: "kind, id erforderlich" }, 400);
  const id = BigInt(body.id);
  const rpc = RPC[chainId];
  const spec = SPEC[kind];
  const address = deployments[String(chainId)]?.[spec.contract] as Address | undefined;
  if (!rpc || !address) return json({ error: `kein ${spec.contract} auf Chain ${chainId}` }, 400);
  const abi = abis[spec.contract];

  const account = privateKeyToAccount(KEY);
  const pc = clientFor(chainId);
  const wc = createWalletClient({ account, transport: http(rpc) });
  const chain = chainOf(chainId);

  try {
    // Commit-Block lesen; 0 bzw. "opened" = schon enthuellt -> Ergebnis aus dem Event holen
    let commit: bigint;
    if (kind === "egg") {
      commit = BigInt((await pc.readContract({ address, abi, functionName: "eggBlock", args: [id] })) as bigint);
    } else {
      const t = (await pc.readContract({ address, abi, functionName: "tickets", args: [id] })) as readonly [Address, bigint, number, boolean, bigint];
      if (/^0x0{40}$/i.test(t[0])) return json({ error: "unbekanntes Ticket" }, 404);
      commit = t[3] ? 0n : BigInt(t[1]);
    }
    if (commit === 0n) {
      const logs = await recentLogs(pc, (range) =>
        pc.getContractEvents({ address, abi, eventName: spec.done, args: { [spec.idArg]: id }, ...range }),
      );
      const last = logs.at(-1) as { args: Record<string, unknown>; transactionHash: Hash } | undefined;
      if (!last) return json({ error: kind === "egg" ? "kein Ei" : "Ticket schon geöffnet" }, 409);
      return json(toResult(kind, last.transactionHash, last.args));
    }

    // Liegt der Kauf im letzten Block (lokal: Hardhat erzeugt Bloecke nur bei neuen Transaktionen),
    // wuerde eine Simulation "TooEarly" melden – die Reveal-Tx selbst landet aber im naechsten Block und darf das.
    // Dann ohne Simulation und mit festem Gas-Limit senden (ungenutztes Gas wird nicht berechnet).
    const idle = (await pc.getBlockNumber()) <= commit;

    // Max. 3 Versuche: Nonce-Kollision bei parallelen Aufrufen oder neu scharf gestellt (> 256 Bloecke liegengelassen)
    for (let attempt = 0; attempt < 3; attempt++) {
      let hash: Hash;
      try {
        if (idle && attempt === 0) {
          hash = await wc.writeContract({ address, abi, functionName: spec.fn, args: [id], account, chain, gas: GAS_LIMIT });
        } else {
          const { request: req } = await pc.simulateContract({ address, abi, functionName: spec.fn, args: [id], account, chain });
          hash = await wc.writeContract(req);
        }
      } catch (e) {
        if (isNonceRace(e)) continue;
        throw e;
      }
      const rc = await pc.waitForTransactionReceipt({ hash });
      if (rc.status !== "success") return json({ error: "Reveal-Transaktion fehlgeschlagen" }, 502);
      const logs = parseEventLogs({ abi, logs: rc.logs }) as unknown as { eventName: string; args: Record<string, unknown> }[];
      const done = logs.find((l) => l.eventName === spec.done);
      if (done) return json(toResult(kind, hash, done.args));
      if (!logs.some((l) => l.eventName === spec.rearmed)) return json({ error: "kein Ergebnis-Event" }, 502);
      // neu scharf gestellt: naechster Block liefert den Hash
    }
    return json({ error: "Reveal nach mehreren Versuchen nicht möglich" }, 503);
  } catch (e) {
    const msg = (e as Error).message ?? String(e);
    // Ein paralleler Aufruf war schneller -> Frontend fragt einfach nochmal (liefert dann das Event)
    if (/AlreadyOpened|AlreadyHatched/.test(msg)) return json({ error: "already revealed", retry: true }, 409);
    return json({ error: msg.split("\n")[0] }, 502);
  }
}

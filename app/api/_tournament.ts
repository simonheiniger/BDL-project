// Turniere automatisch auslosen: Der Veranstalter hinterlegt den geheimen Seed beim Eroeffnen; nach Anmeldeschluss
// schickt der Bot close() und gleich darauf reveal(). Das muss schnell gehen: Arena.REVEAL_WINDOW sind 200 Bloecke,
// auf Base nur gut 6 Minuten. Der Bot kann den Sieger nicht waehlen: Der Seed ist vorab per Hash festgelegt, und der
// Hash des close-Blocks ist beim Senden noch unbekannt.
import { createWalletClient, encodeAbiParameters, http, keccak256, parseEventLogs, type Abi, type Address, type Hash, type Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { RPC, chainOf, clientFor } from "./_chain.js";
import { kv, kvPersistent } from "./_kv.js";

const REVEAL_WINDOW = 200n;
const seedKey = (chainId: number, id: bigint) => `bdl:seed:${chainId}:${id}`;
const lockKey = (chainId: number, id: bigint) => `bdl:settle:${chainId}:${id}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Arena = { address: Address; abi: Abi };
type Tournament = { end: bigint; seedCommit: Hex; closeBlock: bigint; status: number };
export type SettleResult = { status: "settled" | "refunded" | "waiting" | "empty" | "done" | "noseed" | "busy" | "unknown"; hash?: Hash };

async function readTournament(chainId: number, arena: Arena, id: bigint): Promise<Tournament> {
  const t = (await clientFor(chainId).readContract({ ...arena, functionName: "tournaments", args: [id] })) as readonly unknown[];
  return { end: t[2] as bigint, seedCommit: t[4] as Hex, closeBlock: t[7] as bigint, status: Number(t[8]) };
}

/** Seed hinterlegen; nur wenn er zum on-chain Hash passt. false = passt nicht / Turnier unbekannt */
export async function storeSeed(chainId: number, arena: Arena, id: bigint, seed: Hex): Promise<boolean> {
  if (!kvPersistent) throw new Error("Kein Speicher fuer Turnier-Seeds eingerichtet");
  const commit = keccak256(encodeAbiParameters([{ type: "bytes32" }], [seed]));
  // Direkt nach dem Eroeffnen kennt evtl. noch nicht jeder RPC-Node das Turnier
  for (let i = 0; i < 5; i++) {
    const t = await readTournament(chainId, arena, id);
    if (t.status !== 0) {
      if (t.seedCommit.toLowerCase() !== commit) return false;
      if (t.status < 3) await kv([["SET", seedKey(chainId, id), seed]]);
      return true;
    }
    await sleep(1_000);
  }
  return false;
}

/** Turnier abschliessen, falls faellig. Mehrfach aufrufbar; darf jeder anstossen. */
export async function settleTournament(chainId: number, arena: Arena, id: bigint, account: PrivateKeyAccount): Promise<SettleResult> {
  const pc = clientFor(chainId);
  const t = await readTournament(chainId, arena, id);
  if (t.status === 0) return { status: "unknown" };
  if (t.status >= 3) return { status: "done" };
  if (t.status === 1) {
    // Der naechste Block traegt etwa die aktuelle Uhrzeit; der letzte kann (lokal) alt sein
    const chainNow = (await pc.getBlock()).timestamp;
    const wallNow = BigInt(Math.floor(Date.now() / 1000)) - 2n;
    if ((chainNow > wallNow ? chainNow : wallNow) <= t.end) return { status: "waiting" };
    const entries = (await pc.readContract({ ...arena, functionName: "getEntries", args: [id] })) as unknown[];
    if (entries.length === 0) return { status: "empty" };
  }
  const missed = t.status === 2 && (await pc.getBlockNumber()) > t.closeBlock + REVEAL_WINDOW;
  const seed = (await kv([["GET", seedKey(chainId, id)]]))[0] as Hex | null;
  // Ohne Seed nicht schliessen: sonst liefe das Auslosungsfenster ab, bevor der Veranstalter von Hand auslosen kann
  if (!seed && !missed) return { status: "noseed" };

  const [locked] = await kv([["SET", lockKey(chainId, id), "1", "NX", "EX", 120]]);
  if (locked !== "OK") return { status: "busy" };
  try {
    const wallet = createWalletClient({ account, chain: chainOf(chainId), transport: http(RPC[chainId]) });
    // Wiederholen: anderer RPC-Node haengt nach, oder der Bot sendet gerade parallel (Nonce)
    const send = async (functionName: string, args: unknown[]) => {
      for (let i = 1; ; i++) {
        try {
          const { request } = await pc.simulateContract({ ...arena, functionName, args, account } as never);
          const rc = await pc.waitForTransactionReceipt({ hash: await wallet.writeContract(request as never), timeout: 60_000 });
          if (rc.status !== "success") throw new Error(`${functionName} fehlgeschlagen`);
          return rc;
        } catch (e) {
          if (i >= 6) throw e;
          await sleep(1_500);
        }
      }
    };
    if (missed) return { status: "refunded", hash: (await send("refund", [id])).transactionHash };

    const closeBlock = t.status === 1 ? (await send("close", [id])).blockNumber : t.closeBlock;
    for (let i = 0; (await pc.getBlockNumber({ cacheTime: 0 })) <= closeBlock; i++) {
      // Lokaler Hardhat-Node macht ohne Transaktion keinen neuen Block -> selbst einen ausloesen
      if (i === 8) await wallet.sendTransaction({ to: account.address, value: 0n } as never);
      if (i > 20) throw new Error("kein neuer Block");
      await sleep(1_000);
    }
    const rc = await send("reveal", [id, seed]);
    await kv([["DEL", seedKey(chainId, id)]]);
    const settled = parseEventLogs({ abi: arena.abi, logs: rc.logs, eventName: "Settled" as never }).length > 0;
    return { status: settled ? "settled" : "refunded", hash: rc.transactionHash };
  } finally {
    await kv([["DEL", lockKey(chainId, id)]]).catch(() => {});
  }
}

/** Alle faelligen Turniere abschliessen (taeglicher Vercel-Cron als Sicherheitsnetz) */
export async function settleDue(chainId: number, arena: Arena, account: PrivateKeyAccount) {
  const n = (await clientFor(chainId).readContract({ ...arena, functionName: "tournamentCount" })) as bigint;
  const out: Record<string, string> = {};
  for (let id = n; id > 0n && id > n - 50n; id--) {
    const status = await settleTournament(chainId, arena, id, account).then((r) => r.status, (e: Error) => e.message.split("\n")[0]);
    if (status !== "done" && status !== "waiting") out[id.toString()] = status;
  }
  return out;
}

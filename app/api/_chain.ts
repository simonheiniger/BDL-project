// Eine Stelle fuer das Netz, auf dem das Spiel laeuft (Unterstrich = keine eigene Vercel-Function).
// Env: BASE_RPC_URL (optional, eigener RPC-Zugang; sonst der oeffentliche, auf 25 Anfragen/s begrenzte)
import { createPublicClient, defineChain, http, type Chain, type PublicClient } from "viem";
import { baseSepolia, hardhat } from "viem/chains";

export const CHAIN_ID: number = baseSepolia.id;
export const RPC_URL = process.env.BASE_RPC_URL?.trim() || "https://sepolia.base.org";

const LOCAL_RPC = process.env.VERCEL ? undefined : (process.env.LOCAL_RPC_URL ?? "http://127.0.0.1:8545");

/** RPC je Chain; unbekannte Chains (und lokal auf Vercel) -> undefined */
export const RPC: Record<number, string | undefined> = { [CHAIN_ID]: RPC_URL, [hardhat.id]: LOCAL_RPC };

// Ohne die OP-Stack-Formate von viem: die passen nicht zum allgemeinen Typ PublicClient
const live = defineChain({
  id: baseSepolia.id,
  name: baseSepolia.name,
  nativeCurrency: baseSepolia.nativeCurrency,
  rpcUrls: { default: { http: [RPC_URL] } },
  contracts: { multicall3: baseSepolia.contracts.multicall3 },
});

export const chainOf = (chainId: number): Chain => (chainId === hardhat.id ? hardhat : live);

/** Lese-Client. Gleichzeitige Aufrufe werden per Multicall3 gebuendelt (Hardhat hat keinen -> einzeln). */
export function clientFor(chainId: number): PublicClient {
  const url = RPC[chainId];
  if (!url) throw new Error(`Chain ${chainId} nicht unterstuetzt`);
  return createPublicClient({
    chain: chainOf(chainId),
    transport: http(url, { timeout: 20_000 }),
    batch: { multicall: { batchSize: 4_096 } },
    pollingInterval: 1_000,
  });
}

/** Oeffentliche RPCs erlauben eth_getLogs nur ueber wenige Bloecke -> die letzten ~2000 (gut 1 h) in Stuecken lesen */
const LOG_STEP = 200n;
export async function recentLogs<T>(
  pc: PublicClient,
  query: (range: { fromBlock: bigint; toBlock: bigint }) => Promise<T[]>,
  blocks = 2_000n,
): Promise<T[]> {
  const head = await pc.getBlockNumber();
  const start = head > blocks ? head - blocks : 0n;
  // neueste zuerst: ein gerade erst enthuelltes Ei liegt meist im ersten Stueck
  for (let to = head; ; to -= LOG_STEP) {
    const from = to >= start + LOG_STEP ? to - LOG_STEP + 1n : start;
    const logs = await query({ fromBlock: from, toBlock: to });
    if (logs.length > 0 || from === start) return logs;
  }
}

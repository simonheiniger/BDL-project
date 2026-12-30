import { fallback, http, createConfig } from "wagmi";
import { injected, mock } from "wagmi/connectors";
import { defineChain, type Chain } from "viem";
import { baseSepolia } from "viem/chains";
import { API_BASE } from "./native";

// Lokaler Hardhat-Node. Hostname der Seite statt 127.0.0.1 -> funktioniert auch vom Handy im selben WLAN
// (Node dann mit `npx hardhat node --hostname 0.0.0.0` starten).
const localRpc = import.meta.env.VITE_LOCAL_RPC_URL ?? `http://${location.hostname}:8545`;

export const local = defineChain({
  id: 31337,
  name: "Hardhat lokal",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [localRpc] } },
});

/** Oeffentliches Spiel-Netz: Base Sepolia (Testnetz, chainId 84532) */
const liveRpc = (import.meta.env.VITE_LIVE_RPC_URL as string | undefined) || baseSepolia.rpcUrls.default.http[0];
// Eigene Definition statt baseSepolia direkt: dessen OP-Stack-Formate vertragen sich nicht mit dem Typ PublicClient
export const live = defineChain({
  id: baseSepolia.id,
  name: baseSepolia.name,
  nativeCurrency: baseSepolia.nativeCurrency,
  rpcUrls: { default: { http: [liveRpc] } },
  blockExplorers: baseSepolia.blockExplorers,
  contracts: { multicall3: baseSepolia.contracts.multicall3 },
  testnet: true,
});

/** App ist fest auf dem oeffentlichen Netz (Produktion, Handy-App) -> kein Demo-Modus */
export const IS_LIVE = import.meta.env.VITE_DEFAULT_CHAIN === String(live.id);
const defaultChain = IS_LIVE ? live : local;

// Demo-Wallet: die ersten Hardhat-Accounts sind auf dem lokalen Node "unlocked" -> der Node signiert selbst.
// Nur fuer lokale Demos (z.B. Handy ohne MetaMask). Auf dem oeffentlichen Netz immer MetaMask verwenden.
const demoAccounts = [
  "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
] as const;
const demoIndex = Number(new URLSearchParams(location.search).get("demo") ?? 0) % demoAccounts.length;

// mock-Connector kennt nach Reload seinen Zustand nicht -> Wahl merken (z.B. NFC-Scan oeffnet Seite neu)
const DEMO_KEY = "demo-wallet";
const storage = {
  get: () => {
    try {
      return localStorage.getItem(DEMO_KEY) === "1";
    } catch {
      return false;
    }
  },
  set: (on: boolean) => {
    try {
      if (on) localStorage.setItem(DEMO_KEY, "1");
      else localStorage.removeItem(DEMO_KEY);
    } catch {
      /* privater Modus */
    }
  },
};
export const demoWallet = storage;

export const config = createConfig({
  chains: IS_LIVE ? [live, local] : [local, live],
  connectors: [
    injected(),
    mock({ accounts: [demoAccounts[demoIndex]], features: { reconnect: true, defaultConnected: storage.get() } }),
  ],
  // Gleichzeitige Lesezugriffe buendelt Multicall3 zu einem eth_call (Hardhat hat keinen -> dort nur JSON-RPC-Batch).
  // Der oeffentliche RPC erlaubt 25 Anfragen/s pro IP -> kleine Batches; faellt er aus, uebernimmt der Proxy /api/rpc.
  batch: { multicall: { wait: 20, batchSize: 4_096 } },
  transports: {
    [local.id]: http(undefined, { batch: { batchSize: 50, wait: 20 } }),
    [live.id]: fallback([
      http(liveRpc, { batch: { batchSize: 10, wait: 20 } }),
      http(`${API_BASE}/api/rpc`, { batch: { batchSize: 10, wait: 20 } }),
    ]),
  },
});

/** Parameter fuer wallet_addEthereumChain */
export const addChainParams = (chain: Chain) => ({
  chainId: `0x${chain.id.toString(16)}`,
  chainName: chain.name,
  nativeCurrency: { name: chain.nativeCurrency.name, symbol: chain.nativeCurrency.symbol, decimals: 18 },
  rpcUrls: [...chain.rpcUrls.default.http],
  ...(chain.blockExplorers ? { blockExplorerUrls: [chain.blockExplorers.default.url] } : {}),
});

/**
 * Wechselt die Wallet-Chain auf `targetId` und fuegt unbekannte Chains (4902) automatisch
 * hinzu. Wird sowohl vom ChainGuard-Banner als auch vor Transaktionen (useTx) genutzt.
 */
export async function ensureWalletChain(
  targetId: number,
  fallbackSwitch?: (args: { chainId: (typeof config.chains)[number]["id"] }) => Promise<unknown>,
) {
  const eth = (window as unknown as { ethereum?: { request: (a: unknown) => Promise<unknown> } }).ethereum;
  const hexId = `0x${targetId.toString(16)}`;
  if (eth) {
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
      return;
    } catch (switchErr) {
      const code =
        (switchErr as { code?: number; data?: { originalError?: { code?: number } } })?.code ??
        (switchErr as { data?: { originalError?: { code?: number } } })?.data?.originalError?.code;
      if (code === 4001 || code === -32002) throw switchErr; // User hat abgelehnt oder Request bereits offen
      // Chain unbekannt (4902) -> automatisch hinzufuegen
      const target = config.chains.find((c) => c.id === targetId);
      if (!target) throw switchErr;
      await eth.request({ method: "wallet_addEthereumChain", params: [addChainParams(target)] });
      return;
    }
  }
  if (fallbackSwitch) {
    await fallbackSwitch({ chainId: targetId as (typeof config.chains)[number]["id"] });
  }
}

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}

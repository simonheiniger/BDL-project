import { http, createConfig } from "wagmi";
import { injected, mock } from "wagmi/connectors";
import { defineChain } from "viem";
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

/** Kurs-Testnetz (Hardhat-Node der ZHAW, chainId 24888) */
export const bdl = defineChain({
  id: 24888,
  name: "BDL Testnet",
  nativeCurrency: { name: "Test-Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [import.meta.env.VITE_BDL_RPC_URL ?? "http://127.0.0.1:8545"] } },
  testnet: true,
});

// Relativer Proxy-Pfad (/api/rpc) braucht in der Handy-App die absolute Basis-URL
const readRpcRaw = import.meta.env.VITE_BDL_READ_RPC as string | undefined;
export const readRpc = readRpcRaw ? (readRpcRaw.startsWith("/") ? `${API_BASE}${readRpcRaw}` : readRpcRaw) : undefined;

const defaultChain = import.meta.env.VITE_DEFAULT_CHAIN === "24888" ? bdl : local;

// Demo-Wallet: die ersten Hardhat-Accounts sind auf dem lokalen Node "unlocked" -> der Node signiert selbst.
// Nur fuer lokale Demos (z.B. Handy ohne MetaMask). Auf dem Kurs-Testnetz immer MetaMask verwenden.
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
  chains: defaultChain.id === bdl.id ? [bdl, local] : [local, bdl],
  connectors: [
    injected(),
    mock({ accounts: [demoAccounts[demoIndex]], features: { reconnect: true, defaultConnected: storage.get() } }),
  ],
  // Lesen ueber VITE_BDL_READ_RPC (auf Vercel: https-Proxy /api/rpc), sonst direkt ueber die Chain-RPC.
  // Batch (wait: 20ms): gleichzeitige Calls mehrerer Komponenten gehen als EIN JSON-RPC-Array raus (max. 50)
  transports: {
    [local.id]: http(undefined, { batch: { batchSize: 50, wait: 20 } }),
    [bdl.id]: http(readRpc, { batch: { batchSize: 50, wait: 20 } }),
  },
});

/**
 * Wechselt die Wallet-Chain auf `targetId` und fuegt unbekannte Chains (4902) automatisch mit HTTPS-Proxy (/api/rpc)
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
      // Chain unbekannt (4902) -> automatisch hinzufuegen (mit HTTPS-Proxy auf Vercel!)
      const target = config.chains.find((c) => c.id === targetId);
      const rpcUrl =
        targetId === 24888 && location.protocol === "https:"
          ? `${location.origin}/api/rpc`
          : target?.rpcUrls.default.http[0] ?? "http://185.48.228.49:8545";
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: hexId,
            chainName: targetId === 24888 ? "BDL-Test" : target?.name ?? `Chain ${targetId}`,
            nativeCurrency: { name: "Test-Ether", symbol: "ETH", decimals: 18 },
            rpcUrls: [rpcUrl],
          },
        ],
      });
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

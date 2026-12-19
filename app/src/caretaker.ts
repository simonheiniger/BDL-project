import { readRpc } from "./wagmi";
import { createWalletClient, http, type Abi, type Address, type Chain, type Hex, type PublicClient } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Contracts } from "./contracts";
import { waitReceipt } from "./hooks";

/**
 * Handy-App: eigener Schluessel ("Caretaker"), nicht die Haupt-Wallet. Der Besitzer berechtigt ihn am PC fuer
 * <= 90 Tage (PetNFT.authorizeCaretaker). Er darf nur `interact` – nie verkaufen, uebertragen oder fusionieren.
 */
const KEY = "bdl.caretaker-key";
const memory: { key?: Hex } = {};

export function caretakerKey(): Hex {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored && /^0x[0-9a-f]{64}$/.test(stored)) return stored as Hex;
    const key = generatePrivateKey();
    localStorage.setItem(KEY, key);
    return key;
  } catch {
    return (memory.key ??= generatePrivateKey());
  }
}

/** Neue Identitaet: alten Schluessel verwerfen (Abmelden). Die alte Freigabe am PC danach widerrufen. */
export function resetCaretakerKey() {
  memory.key = undefined;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignorieren */
  }
}

export const caretakerAddress = (): Address => privateKeyToAccount(caretakerKey()).address;

/** Kurzcode zum Abgleichen am PC (gegen Unterschieben einer fremden Adresse) */
export const fingerprint = (a: string) => a.slice(2, 6).toUpperCase();

export type Grant = { owner: Address; until: number };

/** Alle Besitzer, die diesen Schluessel (noch) berechtigt haben – gegen den aktuellen Contract-Stand geprueft */
export async function loadGrants(pc: PublicClient, c: Contracts, who: Address): Promise<Grant[]> {
  const logs = await pc.getContractEvents({
    address: c.PetNFT.address,
    abi: c.PetNFT.abi,
    eventName: "CaretakerSet",
    args: { caretaker: who },
    fromBlock: 0n,
  });
  const owners = [...new Set(logs.map((l) => (l as unknown as { args: { owner: Address } }).args.owner))];
  const now = Math.floor(Date.now() / 1000);
  const grants: Grant[] = [];
  for (const owner of owners) {
    const until = Number(
      (await pc.readContract({ address: c.PetNFT.address, abi: c.PetNFT.abi, functionName: "caretakerUntil", args: [owner, who] })) as bigint,
    );
    if (until > now) grants.push({ owner, until });
  }
  return grants;
}

/** Transaktion mit dem Caretaker-Schluessel senden (nur Funktionen, die der Contract Caretakern erlaubt) */
export async function sendAsCaretaker(args: {
  pc: PublicClient;
  chain: Chain;
  target: { address: Address; abi: Abi };
  functionName:
    | "interact"
    | "moveIn"
    | "moveOut"
    | "claimBattle"
    | "createDuel"
    | "joinDuel"
    | "settleDuel"
    | "cancelDuel"
    | "playdate"
    | "claimStreakReward"
    | "claimMilestone"
    | "syncCareStreak";
  args: readonly unknown[];
  value?: bigint;
}) {
  const wallet = createWalletClient({
    account: privateKeyToAccount(caretakerKey()),
    chain: args.chain,
    // Im Browser (iPhone, https) blockiert Safari die http-RPC -> ueber den Vercel-Proxy senden; App: direkt
    transport: http((args.chain.id === 24888 && readRpc) || args.chain.rpcUrls.default.http[0]),
  });
  const hash = await wallet.writeContract({
    address: args.target.address,
    abi: args.target.abi,
    functionName: args.functionName,
    args: args.args,
    ...(args.value && args.value > 0n ? { value: args.value } : {}),
  });
  const rc = await waitReceipt(args.pc, hash);
  if (rc.status !== "success") throw new Error("Transaktion revertiert");
  return rc;
}

/** Pflege senden: signiert lokal mit dem Caretaker-Schluessel, Gas zahlt der Caretaker (vom PC beim Koppeln befuellt) */
export async function sendCare(args: {
  pc: PublicClient;
  chain: Chain;
  pets: { address: Address; abi: Abi };
  petId: bigint;
  action: number;
  expiry: bigint;
  signature: Hex;
}) {
  // Abwaertskompatibel: aelteres Deployment ohne careFee() nutzt kostenlose, non-payable interact()
  const value = (await args.pc.readContract({ ...args.pets, functionName: "careFee" }).catch(() => 0n)) as bigint;
  return sendAsCaretaker({
    pc: args.pc,
    chain: args.chain,
    target: args.pets,
    functionName: "interact",
    args: [args.petId, args.action, args.expiry, args.signature],
    ...(value > 0n ? { value } : {}),
  });
}

/**
 * Restguthaben des Caretaker-Schluessels an den Besitzer zuruecksenden (vor Handywechsel / Abmelden).
 * Sonst bleibt das ETH auf diesem Schluessel liegen und ist mit der App-Deinstallation verloren.
 */
export async function sweepToOwner(args: { pc: PublicClient; chain: Chain; to: Address }) {
  const account = privateKeyToAccount(caretakerKey());
  const wallet = createWalletClient({
    account,
    chain: args.chain,
    transport: http((args.chain.id === 24888 && readRpc) || args.chain.rpcUrls.default.http[0]),
  });
  const [balance, gasPrice] = await Promise.all([args.pc.getBalance({ address: account.address }), args.pc.getGasPrice()]);
  const gas = 21_000n; // reine ETH-Ueberweisung an eine Wallet
  const value = balance - gas * gasPrice;
  if (value <= 0n) throw new Error("Kein Guthaben zum Zurücksenden");
  const hash = await wallet.sendTransaction({ to: args.to, value, gas, gasPrice });
  const rc = await waitReceipt(args.pc, hash);
  if (rc.status !== "success") throw new Error("Transaktion revertiert");
  return value;
}

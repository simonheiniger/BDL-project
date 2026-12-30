import { live } from "./wagmi";
import { allPetIds } from "./chainData";
import { createWalletClient, http, parseAbi, type Abi, type Address, type Chain, type Hex, type PublicClient } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Contracts } from "./contracts";
import { waitReceipt } from "./hooks";
import { API_BASE } from "./native";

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
  // Nur Pet-Besitzer koennen etwas zum Pflegen freigegeben haben
  const all = await Promise.all(
    (await allPetIds(pc, c)).map((id) =>
      (pc.readContract({ ...c.PetNFT, functionName: "ownerOf", args: [id] }) as Promise<Address>).catch(() => null),
    ),
  );
  const owners = [...new Set(all.filter((o): o is Address => !!o))];
  const now = Math.floor(Date.now() / 1000);
  const untils = await Promise.all(
    owners.map((owner) =>
      pc
        .readContract({ address: c.PetNFT.address, abi: c.PetNFT.abi, functionName: "caretakerUntil", args: [owner, who] })
        .then((u) => Number(u as bigint))
        .catch(() => 0),
    ),
  );
  const grants: Grant[] = [];
  owners.forEach((owner, i) => {
    if (untils[i] > now) grants.push({ owner, until: untils[i] });
  });
  return grants;
}

/** Unter diesem Guthaben holt sich das Handy vor einer Transaktion Nachschub bei der Gas-Tankstelle (api/gas.ts) */
const GAS_LOW = 50_000_000_000_000n; // 0.00005 ETH (gleich wie LOW in api/gas.ts)
const GAS_MIN_FOR_TX = 10_000_000_000_000n; // 0.00001 ETH Mindest-Puffer fuer Gas

/**
 * Fast leeres Handy bei der Gas-Tankstelle auffuellen.
 * Wenn die Tankstelle ablehnt und das Guthaben wirklich nicht reicht, wird der genaue Grund gemeldet statt
 * erst spaeter generisch mit "Zu wenig TEST-ETH" zu scheitern.
 */
export async function ensureGas(pc: PublicClient, chain: Chain, who: Address, value: bigint) {
  if (chain.id !== live.id) return;
  const balance = await pc.getBalance({ address: who });
  if (balance >= GAS_LOW + value) return;
  let apiErr: string | null = null;
  try {
    const r = await fetch(`${API_BASE}/api/gas`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ caretaker: who, chainId: chain.id, ...(value > 0n ? { neededWei: value.toString() } : {}) }),
    });
    if (!r.ok) {
      const data = (await r.json().catch(() => ({}))) as { error?: string };
      apiErr = data.error ?? `HTTP ${r.status}`;
      console.warn("Gas-Tankstelle:", apiErr);
    } else {
      // Kurz warten bis der RPC-Node das neue Guthaben sicher sieht
      const minNeeded = value + GAS_MIN_FOR_TX;
      for (let i = 0; i < 6; i++) {
        const cur = await pc.getBalance({ address: who });
        if (cur >= minNeeded) return;
        await new Promise((res) => setTimeout(res, 500));
      }
      return;
    }
  } catch (e) {
    apiErr = "Gas-Tankstelle nicht erreichbar";
    console.warn(apiErr, e);
  }
  if (apiErr && balance < value + GAS_MIN_FOR_TX) {
    throw new Error(`Gas-Tankstelle: ${apiErr}`);
  }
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
    | "syncCareStreak"
    | "settle"
    | "claimReward"
    | "mintFor"
    | "hatch"
    | "buyProductsFor"
    | "equip"
    | "unequip"
    | "setOutfit"
    | "fuse"
    | "revive"
    | "release"
    | "approveFor"
    | "setName"
    | "buy"
    | "open"
    | "claim"
    | "list"
    | "cancel"
    | "buyFor"
    | "withdrawFor"
    | "makeOffer"
    | "makeOfferFor"
    | "acceptOffer"
    | "cancelOffer"
    | "join";
  args: readonly unknown[];
  value?: bigint;
}) {
  const account = privateKeyToAccount(caretakerKey());
  await ensureGas(args.pc, args.chain, account.address, args.value ?? 0n);
  const wallet = createWalletClient({
    account,
    chain: args.chain,
    transport: http(args.chain.rpcUrls.default.http[0]),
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
    transport: http(args.chain.rpcUrls.default.http[0]),
  });
  const [balance, gasPrice] = await Promise.all([args.pc.getBalance({ address: account.address }), args.pc.getGasPrice()]);
  const gas = 21_000n; // reine ETH-Ueberweisung an eine Wallet
  // Base verrechnet zusaetzlich eine L1-Gebuehr, die im Gaspreis nicht steckt (Reserve: doppelt)
  const l1Fee = await args.pc
    .readContract({
      address: "0x420000000000000000000000000000000000000F",
      abi: parseAbi(["function getL1FeeUpperBound(uint256 unsignedTxSize) view returns (uint256)"]),
      functionName: "getL1FeeUpperBound",
      args: [120n],
    })
    .catch(() => 0n);
  const value = balance - gas * gasPrice - 2n * l1Fee;
  if (value <= 0n) throw new Error("Kein Guthaben zum Zurücksenden");
  const hash = await wallet.sendTransaction({ to: args.to, value, gas, gasPrice });
  const rc = await waitReceipt(args.pc, hash);
  if (rc.status !== "success") throw new Error("Transaktion revertiert");
  return value;
}

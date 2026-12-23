import type { Address, PublicClient } from "viem";
import type { Contracts } from "./contracts";
import { loadPet, type PetView } from "./hooks";
import { API_BASE } from "./native";

export type MarketOffer = {
  id: bigint;
  buyer: Address;
  amount: bigint;
  petId: bigint;
  accountState: bigint;
  expiresAt: bigint;
  active: boolean;
  pet: PetView | null;
};

const ACCOUNT_STATE_ABI = [
  { name: "state", type: "function", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
] as const;

export async function readPetAccountState(pc: PublicClient, account: Address): Promise<bigint> {
  return (await pc.readContract({
    address: account,
    abi: ACCOUNT_STATE_ABI,
    functionName: "state",
  })) as bigint;
}

/** Alle offenen (und noch nicht abgelaufenen oder eigenen) Angebote aus dem Marketplace laden */
export async function loadActiveOffers(pc: PublicClient, c: Contracts): Promise<MarketOffer[]> {
  const next = (await pc
    .readContract({ ...c.Marketplace, functionName: "nextOfferId" })
    .catch(() => 0n)) as bigint;
  if (next === 0n) return [];
  const ids = Array.from({ length: Number(next) }, (_, i) => BigInt(i + 1));
  const raw = await Promise.all(
    ids.map(async (id) => {
      const [buyer, amount, petId, accountState, expiresAt, active] = (await pc.readContract({
        ...c.Marketplace,
        functionName: "offers",
        args: [id],
      })) as [Address, bigint, bigint, bigint, bigint, boolean];
      return { id, buyer, amount, petId, accountState, expiresAt, active };
    }),
  );
  const activeOnly = raw.filter((o) => o.active);
  const petIds = [...new Set(activeOnly.map((o) => o.petId.toString()))];
  const petMap = new Map<string, PetView | null>();
  await Promise.all(
    petIds.map(async (pid) => {
      petMap.set(pid, await loadPet(pc, c, BigInt(pid)).catch(() => null));
    }),
  );
  return activeOnly
    .map((o) => ({ ...o, pet: petMap.get(o.petId.toString()) ?? null }))
    .sort((a, b) => Number(b.id - a.id));
}

/** Alle lebenden fremden Pets im Netzwerk laden (fuer "Angebot machen") */
export async function loadForeignPets(pc: PublicClient, c: Contracts, myAddress: Address): Promise<PetView[]> {
  const total = Number(
    ((await pc.readContract({ ...c.PetNFT, functionName: "totalSupply" }).catch(() => 0n)) as bigint),
  );
  if (total === 0) return [];
  const ids = await Promise.all(
    Array.from({ length: total }, (_, i) =>
      pc.readContract({ ...c.PetNFT, functionName: "tokenByIndex", args: [BigInt(i)] }) as Promise<bigint>,
    ),
  );
  const me = myAddress.toLowerCase();
  const views = await Promise.all(ids.map((id) => loadPet(pc, c, id).catch(() => null)));
  return views
    .filter((v): v is PetView => !!v && !v.dead && v.owner.toLowerCase() !== me)
    .sort((a, b) => Number(b.pet.level - a.pet.level) || Number(a.id - b.id));
}

/** Push-Benachrichtigung an den Pet-Besitzer bei neuem Angebot (best-effort) */
export function notifyNewOffer(targetAddress: Address, petName: string, amountEth: string, fromAddress: Address) {
  void fetch(`${API_BASE}/api/duel`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ op: "offer-notify", targetAddress, petName, amountEth, fromAddress }),
  }).catch(() => {});
}

/** Push-Benachrichtigung an den Bieter, wenn sein Angebot angenommen wurde (best-effort) */
export function notifyOfferAccepted(targetAddress: Address, petName: string, amountEth: string) {
  void fetch(`${API_BASE}/api/duel`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ op: "offer-accepted-notify", targetAddress, petName, amountEth }),
  }).catch(() => {});
}

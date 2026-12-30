import type { Address, PublicClient } from "viem";
import type { Contracts } from "./contracts";

// Bestaende direkt aus dem Contract-Stand lesen statt aus Events: Oeffentliche RPCs erlauben eth_getLogs nur ueber
// wenige Bloecke. Die Einzelabfragen buendelt viem per Multicall3 (siehe wagmi.ts), es bleiben also wenige Requests.

const range = (n: bigint) => Array.from({ length: Number(n) }, (_, i) => BigInt(i + 1));
const same = (a: string | null, b: string) => a?.toLowerCase() === b.toLowerCase();

/** Alle je vergebenen Pet-Nummern (inkl. verbrannter) */
export async function allPetIds(pc: PublicClient, c: Contracts): Promise<bigint[]> {
  return range((await pc.readContract({ ...c.PetNFT, functionName: "totalMinted" })) as bigint);
}

async function ownedOf(pc: PublicClient, token: Contracts["PetNFT"], ids: bigint[], owner: Address): Promise<bigint[]> {
  const owners = await Promise.all(
    ids.map((id) => (pc.readContract({ ...token, functionName: "ownerOf", args: [id] }) as Promise<Address>).catch(() => null)),
  );
  return ids.filter((_, i) => same(owners[i], owner));
}

export const ownedPetIds = async (pc: PublicClient, c: Contracts, owner: Address) =>
  ownedOf(pc, c.PetNFT, await allPetIds(pc, c), owner);

export async function ownedHouseIds(pc: PublicClient, c: Contracts, owner: Address): Promise<bigint[]> {
  const next = (await pc.readContract({ ...c.PetHouse, functionName: "nextHouseId" })) as bigint;
  return ownedOf(pc, c.PetHouse, range(next - 1n), owner);
}

export async function petIdsInHouse(pc: PublicClient, c: Contracts, houseId: bigint): Promise<bigint[]> {
  const ids = await allPetIds(pc, c);
  const homes = await Promise.all(
    ids.map((id) => pc.readContract({ ...c.PetHouse, functionName: "houseOf", args: [id] }) as Promise<bigint>),
  );
  return ids.filter((_, i) => homes[i] === houseId);
}

export type Listing = { id: bigint; seller: Address; price: bigint; accountState: bigint };

/** Offene Marktplatz-Angebote */
export async function activeListings(pc: PublicClient, c: Contracts): Promise<Listing[]> {
  const rows = await Promise.all(
    (await allPetIds(pc, c)).map(async (id) => {
      const [seller, price, accountState] = (await pc.readContract({
        ...c.Marketplace,
        functionName: "listings",
        args: [id],
      })) as [Address, bigint, bigint];
      return { id, seller, price, accountState };
    }),
  );
  return rows.filter((r) => !/^0x0{40}$/.test(r.seller));
}

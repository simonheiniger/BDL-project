// Rauchtest der API-Functions und Lese-Helfer gegen einen lokalen Node, der sich als Base Sepolia ausgibt:
//   cd contracts && LOCAL_CHAIN_ID=84532 npx hardhat node --port 8546      (Multicall3-Code per hardhat_setCode einspielen)
//   LOCAL_CHAIN_ID=84532 LOCAL_RPC_URL=http://127.0.0.1:8546 npx hardhat run scripts/migrate.ts --network localhost
//   cd app && BASE_RPC_URL=http://127.0.0.1:8546 npx tsx scripts/smoke-live.ts
import { readFileSync } from "node:fs";
import { createWalletClient, http, parseEther, parseEventLogs, type Address } from "viem";
import { generatePrivateKey, mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import { CHAIN_ID, RPC_URL, chainOf, clientFor } from "../api/_chain";
import { activeListings, ownedHouseIds, ownedPetIds, petIdsInHouse } from "../src/chainData";
import type { Contracts } from "../src/contracts";

if (!/127\.0\.0\.1|localhost/.test(RPC_URL)) throw new Error("Nur gegen einen lokalen Node (BASE_RPC_URL)");
const json = (f: string) => JSON.parse(readFileSync(new URL(`../src/contracts/${f}`, import.meta.url), "utf8"));
const dep = json("deployments.json")[String(CHAIN_ID)];
const abis = json("abis.json");
const c = Object.fromEntries(Object.keys(abis).map((n) => [n, { address: dep[n], abi: abis[n] }])) as unknown as Contracts;

let requests = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (...a) => (requests++, realFetch(...a));

let failed = 0;
const check = (name: string, ok: boolean, info: unknown = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "✓" : "✗"} ${name}`, info);
};
const post = async (mod: string, body: unknown) => {
  const { POST } = await import(`../api/${mod}.ts`);
  const r: Response = await POST(new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) }));
  return { status: r.status, body: await r.json() };
};

const pc = clientFor(CHAIN_ID);
const mnemonic = "test test test test test test test test test test test junk"; // oeffentliche Hardhat-Testkonten
const player = mnemonicToAccount(mnemonic, { addressIndex: 1 });
const wallet = createWalletClient({ account: player, chain: chainOf(CHAIN_ID), transport: http(RPC_URL) });
const tx = async (req: object) => pc.waitForTransactionReceipt({ hash: await wallet.writeContract(req as never) });

const mine = "0x8EfaF79f97c4A6275D027d9395A3Ccc38A338De1" as Address;
requests = 0;
check("eigene Pets", (await ownedPetIds(pc, c, mine)).join() === "10,12,19,53,62,86,87,88,90");
check("gebuendelt per Multicall", requests <= 3, `${requests} Requests`);
check("Haeuser", (await ownedHouseIds(pc, c, mine)).length > 0, (await ownedHouseIds(pc, c, mine)).join());
check("Bewohner Haus #7", (await petIdsInHouse(pc, c, 7n)).join() === "10,12,19,53,86", (await petIdsInHouse(pc, c, 7n)).join());
check("keine Angebote", (await activeListings(pc, c)).length === 0);

// Haus vom Admin (Eier brauchen einen freien Hausplatz)
const admin = createWalletClient({ account: mnemonicToAccount(mnemonic), chain: chainOf(CHAIN_ID), transport: http(RPC_URL) });
const house = (await pc.readContract({ ...c.PetHouse, functionName: "nextHouseId" })) as bigint;
const tag = privateKeyToAccount(generatePrivateKey()).address;
await pc.waitForTransactionReceipt({
  hash: await admin.writeContract({ ...c.PetHouse, functionName: "mintHouse", args: [player.address, 0, tag] } as never),
});

// Ei kaufen -> Reveal-Bot, zweiter Aufruf liefert dasselbe Ergebnis aus den letzten Bloecken
const price = (await pc.readContract({ ...c.PetNFT, functionName: "mintPrice" })) as bigint;
const rc = await tx({ ...c.PetNFT, functionName: "mint", args: [house], value: price });
const minted = parseEventLogs({ abi: c.PetNFT.abi, logs: rc.logs }).find((l) => l.eventName === "Minted") as unknown as { args: { petId: bigint } };
const id = minted.args.petId;
const r1 = await post("reveal", { kind: "egg", id: String(id) });
check("Reveal-Bot bruetet aus", r1.status === 200 && r1.body.tier !== undefined, r1.body);
const r2 = await post("reveal", { kind: "egg", id: String(id) });
check("Ergebnis erneut abrufbar", r2.status === 200 && r2.body.hash === r1.body.hash);

// Handy freigeben -> Tankstelle fuellt genau dieses auf, fremde nicht
const phone = privateKeyToAccount(generatePrivateKey()).address;
const denied = await post("gas", { caretaker: phone });
check("Tankstelle lehnt fremdes Handy ab", denied.status === 403, denied.body.code);
const now = (await pc.getBlock()).timestamp;
await tx({ ...c.PetNFT, functionName: "authorizeCaretaker", args: [phone, now + 86_400n], value: 0n });
const gas = await post("gas", { caretaker: phone });
check("Tankstelle fuellt freigegebenes Handy", gas.status === 200 && (await pc.getBalance({ address: phone })) > 0n, gas.body);
check("Tankstelle verweigert andere Chain", (await post("gas", { caretaker: phone, chainId: 24888 })).status === 400);
check("caretakersOf", ((await pc.readContract({ ...c.PetNFT, functionName: "caretakersOf", args: [player.address] })) as string[]).includes(phone));

// Angebot einstellen -> erscheint in der Liste
await tx({ ...c.PetNFT, functionName: "approve", args: [c.Marketplace.address, id] });
await tx({ ...c.Marketplace, functionName: "list", args: [id, parseEther("0.01")] });
check("Angebot sichtbar", (await activeListings(pc, c)).map((l) => l.id).join() === String(id));

// Metadaten-Function (tokenURI) und Proxy
const [pet, worn] = (await Promise.all([
  pc.readContract({ ...c.PetNFT, functionName: "getPet", args: [19n] }),
  pc.readContract({ ...c.Wardrobe!, functionName: "equipped", args: [19n] }),
])) as [{ dna: bigint; level: number; generation: number; equipped: number }, number];
const k = `petmeta2:${dep.PetRenderer}:${dep.PetNFT}:19:${pet.dna}:${pet.level}:${pet.generation}:${pet.equipped}:${Number(worn)}`;
const meta = await (await import("../api/meta")).GET(new Request(`http://localhost/api/meta?id=19&k=${encodeURIComponent(k)}`));
check("Bild ueber /api/meta", meta.status === 200 && String((await meta.json()).image).startsWith("data:image"));
const proxy = await post("rpc", { jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] });
check("RPC-Proxy", proxy.body.result === "0x14a34");
check("Proxy sperrt eth_sendTransaction", (await post("rpc", { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{}] })).status === 403);

console.log(failed ? `${failed} fehlgeschlagen` : "alles ok");
process.exit(failed ? 1 : 0);

// Rauchtest der API-Functions und Lese-Helfer gegen einen lokalen Node, der sich als Base Sepolia ausgibt:
//   cd contracts && LOCAL_CHAIN_ID=84532 npx hardhat node --port 8546      (Multicall3-Code per hardhat_setCode einspielen)
//   LOCAL_CHAIN_ID=84532 LOCAL_RPC_URL=http://127.0.0.1:8546 npx hardhat run scripts/migrate.ts --network localhost
//   cd app && BASE_RPC_URL=http://127.0.0.1:8546 npx tsx scripts/smoke-live.ts
import { readFileSync } from "node:fs";
import { createWalletClient, encodeAbiParameters, http, keccak256, parseEther, parseEventLogs, stringToHex, type Address, type Hex } from "viem";
import { generatePrivateKey, mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import { CHAIN_ID, RPC_URL, chainOf, clientFor } from "../api/_chain";
import { activeListings, ownedHouseIds, ownedPetIds, petIdsInHouse } from "../src/chainData";
import type { Contracts } from "../src/contracts";
import { inviteAdminMessage, makeInvite } from "../api/_invite";

process.env.INVITE_SECRET = "nur-fuer-den-lokalen-rauchtest-0123456789";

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

// Einladung: jeder Code einmal, jede Adresse einmal, auch bei gleichzeitigen Anfragen
const newbie = () => privateKeyToAccount(generatePrivateKey()).address;
const code1 = makeInvite(process.env.INVITE_SECRET!, 1);
const [a, b] = [newbie(), newbie()];
check("falscher Code abgelehnt", (await post("gas", { op: "invite", code: "BDL-1-AAAAAAAAAA", address: a })).status === 400);
const both = await Promise.all([a, b].map((address) => post("gas", { op: "invite", code: code1, address })));
check("Code nur einmal einloesbar", both.map((x) => x.status).sort().join() === "200,409", both.map((x) => x.body.error ?? x.body.amount));
const winner = both[0].status === 200 ? a : b;
const loser = winner === a ? b : a;
check("Startguthaben angekommen", (await pc.getBalance({ address: winner })) === parseEther("0.0005"));
check("Adresse nur einmal", (await post("gas", { op: "invite", code: makeInvite(process.env.INVITE_SECRET!, 2), address: winner })).status === 409);
const second = await Promise.all([loser, newbie()].map((address, i) => post("gas", { op: "invite", code: makeInvite(process.env.INVITE_SECRET!, 3 + i).toLowerCase(), address })));
check("zwei Einladungen gleichzeitig", second.every((x) => x.status === 200), second.map((x) => x.body.error ?? x.body.amount));

// Einladen aus der App: nur Besitzer der Contracts oder sein freigegebenes Handy
const invAuth = async (acc: { address: Address; signMessage: (a: { message: string }) => Promise<Hex> }, sec = 3600, chain = CHAIN_ID) => {
  const until = Math.floor(Date.now() / 1000) + sec;
  return { signer: acc.address, until, sig: await acc.signMessage({ message: inviteAdminMessage(chain, until) }) };
};
const boss = mnemonicToAccount(mnemonic, { addressIndex: 0 });
const stranger = privateKeyToAccount(generatePrivateKey());
const phone2 = privateKeyToAccount(generatePrivateKey());
const make = async (auth: object) => post("gas", { op: "inviteCreate", ...auth });
const bossAuth = await invAuth(boss);
const first = await make(bossAuth);
check("Besitzer laedt ein", first.status === 200 && /^BDL-1001-/.test(first.body.code), first.body.error);
check("Fremder darf nicht einladen", (await make(await invAuth(stranger))).status === 403);
check("fremde Unterschrift abgelehnt", (await make({ ...(await invAuth(stranger)), signer: boss.address })).status === 403);
check("abgelaufene Unterschrift abgelehnt", (await make(await invAuth(boss, -5))).status === 403);
check("zu lange Unterschrift abgelehnt", (await make(await invAuth(boss, 90000))).status === 403);
check("andere Chain abgelehnt", (await make(await invAuth(boss, 3600, 1))).status === 403);
check("Handy ohne Freigabe abgelehnt", (await make(await invAuth(phone2))).status === 403);
const chainTime = (await pc.getBlock()).timestamp;
await pc.waitForTransactionReceipt({ hash: await admin.writeContract({ ...c.PetNFT, functionName: "authorizeCaretaker", args: [phone2.address, chainTime + 86400n * 30n], value: 0n } as never) });
const viaPhone = await make(await invAuth(phone2));
check("freigegebenes Handy laedt ein", viaPhone.status === 200 && /^BDL-1002-/.test(viaPhone.body.code), viaPhone.body.error);
const guest = newbie();
check("App-Code einloesbar", (await post("gas", { op: "invite", code: first.body.code, address: guest })).status === 200);
const listed = await post("gas", { op: "inviteList", ...bossAuth });
check("Liste zeigt offen und eingeloest", listed.body.invites?.length === 2 && listed.body.invites[0].usedBy === null && listed.body.invites[1].usedBy === guest.toLowerCase(), listed.body);

// Turnier: Seed hinterlegen, Frist abwarten, Bot lost aus
const rpc = (method: string, params: unknown[] = []) => pc.request({ method, params } as never) as Promise<unknown>;
const checkin = mnemonicToAccount(mnemonic, { addressIndex: 5 });
const arena = c.Arena;
async function open(seed: Hex): Promise<bigint> {
  const t = (await pc.getBlock()).timestamp;
  const commit = keccak256(encodeAbiParameters([{ type: "bytes32" }], [seed]));
  await tx({ ...arena, functionName: "createTournament", args: [stringToHex("u0qnnw", { size: 8 }), t, t + 3600n, 1000n, commit, player.address] });
  return (await pc.readContract({ ...arena, functionName: "tournamentCount" })) as bigint;
}
async function join(tid: bigint) {
  const expiry = (await pc.getBlock()).timestamp + 600n;
  const sig = await checkin.signTypedData({
    domain: { name: "BDL Pet Arena", version: "1", chainId: CHAIN_ID, verifyingContract: arena.address },
    types: { CheckIn: [{ name: "player", type: "address" }, { name: "petId", type: "uint256" }, { name: "tournamentId", type: "uint256" }, { name: "expiry", type: "uint256" }] },
    primaryType: "CheckIn",
    message: { player: player.address, petId: id, tournamentId: tid, expiry },
  });
  await tx({ ...arena, functionName: "join", args: [tid, id, expiry, sig], value: 1000n });
}
const later = async (sec: number) => (await rpc("evm_increaseTime", [sec]), await rpc("evm_mine"));
const settle = (tid: bigint) => post("reveal", { kind: "tournament", id: String(tid) });
const statusOf = async (tid: bigint) => Number(((await pc.readContract({ ...arena, functionName: "tournaments", args: [tid] })) as unknown[])[8]);

const seed1 = generatePrivateKey();
const t1 = await open(seed1);
check("falscher Seed abgelehnt", (await post("reveal", { kind: "seed", id: String(t1), seed: generatePrivateKey() })).status === 409);
check("Seed hinterlegt", (await post("reveal", { kind: "seed", id: String(t1), seed: seed1 })).status === 200);
await join(t1);
check("vor Fristende keine Auslosung", (await settle(t1)).body.status === "waiting");
const seed2 = generatePrivateKey();
const t2 = await open(seed2); // Seed fehlt absichtlich
await join(t2);
const seed3 = generatePrivateKey();
const t3 = await open(seed3); // niemand meldet sich an
await post("reveal", { kind: "seed", id: String(t3), seed: seed3 });
await later(3700);
const races = (await Promise.all([settle(t1), settle(t1), settle(t1)])).map((x) => x.body.status ?? x.body.error);
check("Bot lost genau einmal aus", races.filter((x) => x === "settled").length === 1 && (await statusOf(t1)) === 3, races);
check("ohne Seed bleibt das Turnier offen", (await settle(t2)).body.status === "noseed" && (await statusOf(t2)) === 1);
check("leeres Turnier kostet nichts", (await settle(t3)).body.status === "empty" && (await statusOf(t3)) === 1);
// jemand schliesst von Hand und niemand lost aus -> Startgeld zurueck
await tx({ ...arena, functionName: "close", args: [t2] });
await rpc("hardhat_mine", ["0xc9"]);
const cron = await (await import("../api/reveal")).GET(new Request("http://localhost/api/reveal?settle=1"));
check("Cron erstattet verpasste Auslosung", (await statusOf(t2)) === 4, await cron.json());

console.log(failed ? `${failed} fehlgeschlagen` : "alles ok");
process.exit(failed ? 1 : 0);

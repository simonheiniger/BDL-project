import { ethers } from "hardhat";
import type { EventLog } from "ethers";
import fs from "fs";
import path from "path";
import { deploySuite, writeAppFiles } from "./deploy";
import { SEED_DIR } from "./lib";

/**
 * Umzug auf neue Contracts OHNE Verlust (z.B. nach neuen Spielregeln, die einen Neu-Deploy brauchen):
 *   1. alten Stand lesen (Adressen aus app/src/contracts/deployments.json, bevor sie ueberschrieben werden)
 *   2. alles neu deployen (deploy.ts)
 *   3. uebernehmen: Haeuser (gleiche Nummer + gleicher Chip-Schluessel -> NFC-Sticker bleiben gueltig),
 *      Pets (gleiche Nummer, Besitzer, DNA, Stats, Level), Bewohner + Zufriedenheit, Accessoires im Rucksack,
 *      Siegerurkunden, Handy-Freigaben, Haus-Minter
 *   4. Import-Funktionen fuer immer sperren (closeMigration)
 *
 *   npx hardhat run scripts/migrate.ts --network bdl
 *
 * Probelauf ohne Risiko: Testnetz lokal forken und dort migrieren
 *   npx hardhat node --fork http://<bdl-rpc>:8545
 *   OLD_CHAIN=24888 npx hardhat run scripts/migrate.ts --network localhost
 *
 * Nicht uebernommen: offene Marktplatz-Angebote, laufende Turniere, ETH in alten Pet-Rucksaecken und
 * Guthaben in altem Markt/Arena (bleiben im alten Contract abholbar; das Skript listet sie auf).
 * Snapshot des alten Stands: contracts/seeds/migration-<chainId>-<zeit>.json (gitignored).
 */

const OLD = {
  PetNFT: [
    "function totalMinted() view returns (uint256)",
    "function ownerOf(uint256) view returns (address)",
    "function getPet(uint256) view returns (tuple(uint16[4] stats, uint8[4] focus, uint16 level, uint32 xp, uint64 lastAction, uint64 dayStart, uint16 actionsToday, uint8 fusionCount, uint8 generation, uint32 equipped, uint256 dna))",
    "function caretakerUntil(address, address) view returns (uint64)",
    "event CaretakerSet(address indexed owner, address indexed caretaker, uint64 until)",
  ],
  PetNames: ["function isNamed(uint256) view returns (bool)", "function nameOf(uint256) view returns (string)"],
  PetHouse: [
    "function nextHouseId() view returns (uint256)",
    "function ownerOf(uint256) view returns (address)",
    "function houses(uint256) view returns (uint8 tier, uint8 occupants, address tag, uint64 nonce)",
    "function houseOf(uint256) view returns (uint256)",
    "function moodOf(uint256) view returns (uint256)",
    "function minters(address) view returns (bool)",
    "event MinterSet(address indexed minter, bool allowed)",
  ],
  Cosmetics: [
    "function itemCount() view returns (uint256)",
    "function balanceOf(address, uint256) view returns (uint256)",
  ],
  Trophy: [
    "function totalSupply() view returns (uint256)",
    "function tokenByIndex(uint256) view returns (uint256)",
    "function ownerOf(uint256) view returns (address)",
    "function info(uint256) view returns (uint64 tournamentId, bytes8 zone, uint64 timestamp, uint16 entrants)",
  ],
  Pending: ["function pending(address) view returns (uint256)"],
  Registry: [
    "function account(address impl, bytes32 salt, uint256 chainId, address tokenContract, uint256 tokenId) view returns (address)",
  ],
};

type PetSnap = {
  id: string;
  owner: string;
  oldAccount: string;
  pet: unknown[];
  houseId: string;
  mood: number;
  items: [number, number][];
  eth: string;
  /** eigener Rufname (PetNames), null = Zufallsname */
  name: string | null;
};

async function snapshot(dep: Record<string, string>, oldChainId: bigint) {
  const p = ethers.provider;
  // Alte Rucksaecke (TBA) ueber die Registry mit der ALTEN chainId: auf einem Fork waere block.chainid falsch
  const registry = new ethers.Contract(dep.ERC6551Registry, OLD.Registry, p);
  const oldAccountOf = (id: number): Promise<string> =>
    registry.account(dep.PetAccount, ethers.ZeroHash, oldChainId, dep.PetNFT, id);
  const oldPets = new ethers.Contract(dep.PetNFT, OLD.PetNFT, p);
  const oldHouses = new ethers.Contract(dep.PetHouse, OLD.PetHouse, p);
  const oldCos = new ethers.Contract(dep.Cosmetics, OLD.Cosmetics, p);
  const oldTrophy = new ethers.Contract(dep.Trophy, OLD.Trophy, p);
  // PetNames gibt es erst ab Dezember 2026; aeltere Deployments haben keine eigenen Namen
  const oldNames = dep.PetNames ? new ethers.Contract(dep.PetNames, OLD.PetNames, p) : null;

  const houses = [];
  const nHouses = Number(await oldHouses.nextHouseId()) - 1;
  for (let id = 1; id <= nHouses; id++) {
    const owner = await oldHouses.ownerOf(id).catch(() => null);
    if (!owner) continue;
    const h = await oldHouses.houses(id);
    houses.push({ id: String(id), owner, tier: Number(h.tier), tag: h.tag, nonce: String(h.nonce) });
  }

  const itemCount = Number(await oldCos.itemCount());
  const pets: PetSnap[] = [];
  const nPets = Number(await oldPets.totalMinted());
  for (let id = 1; id <= nPets; id++) {
    const owner = await oldPets.ownerOf(id).catch(() => null);
    if (!owner) continue; // durch Fusion verbrannt
    const pet = await oldPets.getPet(id);
    const oldAccount = await oldAccountOf(id);
    const items: [number, number][] = [];
    for (let i = 1; i <= itemCount; i++) {
      const bal = Number(await oldCos.balanceOf(oldAccount, i));
      if (bal > 0) items.push([i, bal]);
    }
    pets.push({
      id: String(id),
      owner,
      oldAccount,
      // Struct als Array (Reihenfolge = PetTypes.Pet), BigInts als String fuer JSON
      pet: pet.toArray(true).map((v: unknown) => (Array.isArray(v) ? v.map(String) : String(v))),
      houseId: String(await oldHouses.houseOf(id)),
      mood: Number(await oldHouses.moodOf(id)),
      items,
      eth: String(await p.getBalance(oldAccount)),
      name: oldNames && (await oldNames.isNamed(id)) ? String(await oldNames.nameOf(id)) : null,
    });
  }

  const trophies = [];
  const nTrophies = Number(await oldTrophy.totalSupply());
  for (let k = 0; k < nTrophies; k++) {
    const id = await oldTrophy.tokenByIndex(k);
    const i = await oldTrophy.info(id);
    trophies.push({
      id: String(id),
      ownerAccount: await oldTrophy.ownerOf(id),
      tournamentId: String(i.tournamentId),
      zone: i.zone,
      timestamp: String(i.timestamp),
      entrants: Number(i.entrants),
    });
  }

  // Handy-Freigaben: letzter Stand je (Besitzer, Handy), nur noch gueltige
  const now = BigInt((await p.getBlock("latest"))!.timestamp);
  const pairs = new Set<string>();
  for (const ev of await oldPets.queryFilter(oldPets.filters.CaretakerSet(), 0)) {
    const a = (ev as EventLog).args;
    pairs.add(`${a.owner}|${a.caretaker}`);
  }
  const caretakers = [];
  for (const pair of pairs) {
    const [owner, caretaker] = pair.split("|");
    const until: bigint = await oldPets.caretakerUntil(owner, caretaker);
    if (until > now) caretakers.push({ owner, caretaker, until: String(until) });
  }

  const minters = new Set<string>();
  for (const ev of await oldHouses.queryFilter(oldHouses.filters.MinterSet(), 0)) {
    const m = (ev as EventLog).args.minter as string;
    if (await oldHouses.minters(m)) minters.add(m);
  }

  // Guthaben, die im alten Markt/Arena liegen bleiben (koennen dort weiter abgeholt werden)
  const owners = new Set([...pets.map((x) => x.owner), ...houses.map((x) => x.owner)]);
  const pending = [];
  for (const [name, addr] of [
    ["Marketplace", dep.Marketplace],
    ["Arena", dep.Arena],
  ]) {
    const c = new ethers.Contract(addr, OLD.Pending, p);
    for (const o of owners) {
      const v: bigint = await c.pending(o).catch(() => 0n);
      if (v > 0n) pending.push({ contract: name, owner: o, amount: ethers.formatEther(v) });
    }
  }

  return { houses, pets, trophies, caretakers, minters: [...minters], pending };
}

async function main() {
  const { chainId } = await ethers.provider.getNetwork();
  const depFile = path.join(__dirname, "../../app/src/contracts/deployments.json");
  // OLD_CHAIN: Probelauf auf einem lokalen Fork (chainId 31337) mit den Adressen des Testnetzes (24888)
  const oldKey = process.env.OLD_CHAIN ?? chainId.toString();
  // Fork: erst einen eigenen Block minen, sonst gilt der Fork-Block als "historisch" (unbekannte Hardfork-Regeln)
  if (process.env.OLD_CHAIN) await ethers.provider.send("evm_mine", []);
  const old = JSON.parse(fs.readFileSync(depFile, "utf8"))[oldKey];
  if (!old) throw new Error(`Kein altes Deployment fuer chainId ${oldKey}`);
  console.log(`Alter Stand: PetNFT ${old.PetNFT}`);

  const snap = await snapshot(old, BigInt(oldKey));
  fs.mkdirSync(SEED_DIR, { recursive: true });
  const snapFile = path.join(SEED_DIR, `migration-${chainId}-${Date.now()}.json`);
  fs.writeFileSync(snapFile, JSON.stringify({ old, ...snap }, null, 2));
  console.log(
    `Snapshot: ${snap.houses.length} Haeuser, ${snap.pets.length} Pets, ${snap.trophies.length} Urkunden, ` +
      `${snap.caretakers.length} Handy-Freigaben -> ${path.relative(process.cwd(), snapFile)}`,
  );

  const { addresses, pets, houses, cosmetics, trophy, names } = await deploySuite();
  const [me] = await ethers.getSigners();
  const send = async (p: Promise<{ wait: () => Promise<unknown> }>) => (await p).wait();
  const any = (c: unknown) => c as any; // eslint-disable-line @typescript-eslint/no-explicit-any

  for (const h of snap.houses) await send(any(houses).importHouse(h.id, h.owner, h.tier, h.tag, h.nonce));
  for (const m of snap.minters) await send(any(houses).setMinter(m, true));
  console.log(`✓ ${snap.houses.length} Haeuser (Chip-Schluessel unveraendert)`);

  // equipped ist bereits im 4-Slot-Format (uint32, je 8 Bit) -> unveraendert uebernehmen
  const newAccount = new Map<string, string>(); // altes TBA -> neues TBA
  for (const s of snap.pets) {
    await send(any(pets).importPet(s.owner, s.id, s.pet));
    newAccount.set(s.oldAccount.toLowerCase(), await any(pets).accountOf(s.id));
    await send(any(houses).importResident(s.id, s.houseId, s.mood));
  }
  console.log(`✓ ${snap.pets.length} Pets inkl. Bewohner und Zufriedenheit`);

  await send(any(cosmetics).setMinter(me.address, true));
  let nItems = 0;
  for (const s of snap.pets) {
    for (const [itemId, amount] of s.items) {
      for (let k = 0; k < amount; k++) await send(any(cosmetics).mintTo(newAccount.get(s.oldAccount.toLowerCase()), itemId));
      nItems += amount;
    }
  }
  await send(any(cosmetics).setMinter(me.address, false));
  console.log(`✓ ${nItems} Accessoires in die neuen Rucksaecke`);

  let nTrophies = 0;
  for (const t of snap.trophies) {
    const to = newAccount.get(t.ownerAccount.toLowerCase());
    if (!to) {
      console.log(`  ! Urkunde #${t.id}: Besitzer ${t.ownerAccount} ist kein bekanntes Pet -> uebersprungen`);
      continue;
    }
    await send(any(trophy).importTrophy(to, [t.tournamentId, t.zone, t.timestamp, t.entrants]));
    nTrophies++;
  }
  console.log(`✓ ${nTrophies} Siegerurkunden`);

  const named = snap.pets.filter((s) => s.name);
  for (const s of named) await send(any(names).importName(s.id, s.name));
  console.log(`✓ ${named.length} eigene Pet-Namen`);

  for (const c of snap.caretakers) await send(any(pets).importCaretaker(c.owner, c.caretaker, c.until));
  console.log(`✓ ${snap.caretakers.length} Handy-Freigaben`);

  await send(any(pets).closeMigration());
  await send(any(houses).closeMigration());
  await send(any(trophy).closeMigration());
  await send(any(names).closeMigration());
  console.log("✓ Import-Funktionen gesperrt");

  await writeAppFiles(chainId, addresses);

  const eth = snap.pets.filter((s) => BigInt(s.eth) > 0n);
  if (eth.length || snap.pending.length) {
    console.log("\nHinweis – bleibt in den alten Contracts (Besitzer kann es dort weiter abholen):");
    for (const s of eth) console.log(`  Pet #${s.id}: ${ethers.formatEther(s.eth)} ETH im alten Rucksack ${s.oldAccount}`);
    for (const x of snap.pending) console.log(`  ${x.contract}: ${x.amount} ETH fuer ${x.owner}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

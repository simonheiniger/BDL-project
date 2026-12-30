import { ethers } from "hardhat";
import type { EventLog } from "ethers";
import fs from "fs";
import path from "path";
import { deploySuite, writeAppFiles } from "./deploy";
import { SEED_DIR } from "./lib";
import { readSnapshot } from "./snapshot";
import { enableJournal, retry } from "./journal";

/**
 * Umzug auf neue Contracts OHNE Verlust (z.B. nach neuen Spielregeln, die einen Neu-Deploy brauchen):
 *   0. vorher: ungeoeffnete Geschenkboxen oeffnen (Gewinn zieht mit um)
 *   1. alten Stand lesen (Adressen aus app/src/contracts/deployments.json, bevor sie ueberschrieben werden)
 *   2. alles neu deployen (deploy.ts)
 *   3. uebernehmen: Haeuser (gleiche Nummer + gleicher Chip-Schluessel -> NFC-Sticker bleiben gueltig),
 *      Pets (gleiche Nummer, Besitzer, DNA, Stats, Level), Bewohner + Zufriedenheit, Accessoires im Rucksack,
 *      Kleiderschrank-Items + Outfits, Accessoires in Wallets, Siegerurkunden, Handy-Freigaben, Haus-Minter
 *   4. Import-Funktionen fuer immer sperren (closeMigration)
 *
 *   npx hardhat run scripts/migrate.ts --network baseSepolia
 *
 * Probelauf ohne Risiko: Testnetz lokal forken und dort migrieren
 *   npx hardhat node --fork http://<bdl-rpc>:8545
 *   OLD_CHAIN=24888 npx hardhat run scripts/migrate.ts --network localhost
 *
 * Wiederherstellen aus Datei (alte Chain existiert nicht mehr, z.B. nach einem Reset oder fuer ein neues Netz):
 *   SNAPSHOT=seeds/migration-24888-<zeit>.json npx hardhat run scripts/migrate.ts --network localhost
 *   npx hardhat run scripts/verify-snapshot.ts --network localhost     (gleiche Env-Variablen: Soll/Ist-Vergleich)
 *   Bricht der Lauf ab (RPC-Fehler, ETH leer): gleichen Befehl nochmal starten, er setzt fort (scripts/journal.ts).
 *   OWNER_MAP=0xAlt=0xNeu,...   Besitzer mit verlorener Wallet auf eine neue Adresse umziehen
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
    "function eggBlock(uint256) view returns (uint64)",
    "event CaretakerSet(address indexed owner, address indexed caretaker, uint64 until)",
  ],
  Wardrobe: ["function equipped(uint256) view returns (uint24)"],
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
    "event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)",
    "event TransferBatch(address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values)",
  ],
  GiftBoxes: [
    "event BoxBought(uint256 indexed ticketId, address indexed buyer, uint256 indexed petId, uint256 boxId)",
    "function tickets(uint256) view returns (address buyer, uint64 blockNumber, uint32 boxId, bool opened, uint256 petId)",
    "function open(uint256 ticketId)",
  ],
  Marketplace: [
    "event Listed(uint256 indexed petId, address indexed seller, uint256 price, uint256 accountState)",
    "function listings(uint256) view returns (address seller, uint96 price, uint256 accountState)",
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

export type PetSnap = {
  id: string;
  owner: string;
  oldAccount: string;
  pet: unknown[];
  houseId: string;
  mood: number;
  items: [number, number][];
  /** Kleiderschrank-Items (Cosmetics2) im Rucksack */
  items2: [number, number][];
  /** Kleiderschrank-Ausruestung (Wardrobe.equipped, 3 Slots a 8 Bit) */
  worn: number;
  eth: string;
  /** eigener Rufname (PetNames), null = Zufallsname */
  name: string | null;
};

/**
 * Gekaufte, ungeoeffnete Geschenkboxen vor dem Snapshot oeffnen: Das darf jeder, das Ergebnis steht durch den
 * Kauf-Block fest. Der Gewinn landet im alten Rucksack und wird danach normal mit uebernommen.
 * Ist der Kauf-Block > 256 Bloecke alt, stellt der erste Aufruf nur neu scharf -> zweiter Aufruf oeffnet.
 */
async function openPendingBoxes(dep: Record<string, string>) {
  const [me] = await ethers.getSigners();
  for (const addr of [dep.GiftBoxes, dep.GiftBoxes2]) {
    if (!addr) continue;
    const g = new ethers.Contract(addr, OLD.GiftBoxes, me);
    for (const ev of await g.queryFilter(g.filters.BoxBought(), 0)) {
      const id = (ev as EventLog).args.ticketId as bigint;
      for (let attempt = 0; attempt < 3 && !(await g.tickets(id)).opened; attempt++) {
        await (await g.open(id)).wait();
      }
      console.log(`  Box-Ticket #${id} (${addr.slice(0, 8)}…): ${(await g.tickets(id)).opened ? "offen" : "NICHT geoeffnet"}`);
    }
  }
}

export type Snapshot = Awaited<ReturnType<typeof snapshot>>;

async function snapshot(dep: Record<string, string>, oldChainId: bigint) {
  const p = ethers.provider;
  // Alte Rucksaecke (TBA) ueber die Registry mit der ALTEN chainId: auf einem Fork waere block.chainid falsch
  const registry = new ethers.Contract(dep.ERC6551Registry, OLD.Registry, p);
  const oldAccountOf = (id: number): Promise<string> =>
    registry.account(dep.PetAccount, ethers.ZeroHash, oldChainId, dep.PetNFT, id);
  const oldPets = new ethers.Contract(dep.PetNFT, OLD.PetNFT, p);
  const oldHouses = new ethers.Contract(dep.PetHouse, OLD.PetHouse, p);
  const oldCos = new ethers.Contract(dep.Cosmetics, OLD.Cosmetics, p);
  const oldCos2 = dep.Cosmetics2 ? new ethers.Contract(dep.Cosmetics2, OLD.Cosmetics, p) : null;
  const oldWardrobe = dep.Wardrobe ? new ethers.Contract(dep.Wardrobe, OLD.Wardrobe, p) : null;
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
  const itemCount2 = oldCos2 ? Number(await oldCos2.itemCount()) : 0;
  const eggs: string[] = [];
  const pets: PetSnap[] = [];
  const nPets = Number(await oldPets.totalMinted());
  for (let id = 1; id <= nPets; id++) {
    const owner = await oldPets.ownerOf(id).catch(() => null);
    if (!owner) continue; // durch Fusion verbrannt
    const pet = await oldPets.getPet(id);
    if ((await oldPets.eggBlock(id).catch(() => 0n)) !== 0n) eggs.push(String(id));
    const oldAccount = await oldAccountOf(id);
    const items: [number, number][] = [];
    for (let i = 1; i <= itemCount; i++) {
      const bal = Number(await oldCos.balanceOf(oldAccount, i));
      if (bal > 0) items.push([i, bal]);
    }
    const items2: [number, number][] = [];
    for (let i = 1; i <= itemCount2; i++) {
      const bal = Number(await oldCos2!.balanceOf(oldAccount, i));
      if (bal > 0) items2.push([i, bal]);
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
      items2,
      worn: oldWardrobe ? Number(await oldWardrobe.equipped(id)) : 0,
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

  // Accessoires in Spieler-Wallets (z.B. nach Freilassen zurueckgegeben): aus Transfer-Events, dann per balanceOf bestaetigt.
  // Rucksaecke (auch die verbrannter Pets) zaehlen nicht dazu.
  const tbas = new Set<string>();
  for (let id = 1; id <= nPets; id++) tbas.add((await oldAccountOf(id)).toLowerCase());
  const walletItems: { source: 1 | 2; owner: string; id: number; amount: number }[] = [];
  for (const [source, c] of [
    [1, oldCos],
    [2, oldCos2],
  ] as const) {
    if (!c) continue;
    const pairs = new Set<string>();
    for (const ev of [...(await c.queryFilter(c.filters.TransferSingle(), 0)), ...(await c.queryFilter(c.filters.TransferBatch(), 0))]) {
      const a = (ev as EventLog).args;
      const ids: bigint[] = a.ids ?? [a.id];
      for (const id of ids) pairs.add(`${String(a.to).toLowerCase()}|${id}`);
    }
    for (const pair of pairs) {
      const [owner, id] = pair.split("|");
      if (owner === ethers.ZeroAddress || tbas.has(owner)) continue;
      const amount = Number(await c.balanceOf(owner, id));
      if (amount > 0) walletItems.push({ source, owner: ethers.getAddress(owner), id: Number(id), amount });
    }
  }

  // Gekaufte, noch ungeoeffnete Geschenkboxen und offene Marktangebote gehen nicht mit -> vorher melden
  const openTickets: { contract: string; ticketId: string; buyer: string; petId: string }[] = [];
  for (const [name, addr] of [
    ["GiftBoxes", dep.GiftBoxes],
    ["GiftBoxes2", dep.GiftBoxes2],
  ]) {
    if (!addr) continue;
    const g = new ethers.Contract(addr, OLD.GiftBoxes, p);
    for (const ev of await g.queryFilter(g.filters.BoxBought(), 0)) {
      const id = (ev as EventLog).args.ticketId as bigint;
      const t = await g.tickets(id);
      if (!t.opened) openTickets.push({ contract: name, ticketId: String(id), buyer: t.buyer, petId: String(t.petId) });
    }
  }
  const listings: { petId: string; seller: string; price: string }[] = [];
  const market = new ethers.Contract(dep.Marketplace, OLD.Marketplace, p);
  const listed = new Set((await market.queryFilter(market.filters.Listed(), 0)).map((e) => String((e as EventLog).args.petId)));
  for (const id of listed) {
    const l = await market.listings(id);
    if (l.seller !== ethers.ZeroAddress) listings.push({ petId: id, seller: l.seller, price: ethers.formatEther(l.price) });
  }

  return { houses, pets, trophies, caretakers, minters: [...minters], pending, walletItems, eggs, openTickets, listings };
}

/** Stand von der alten Chain lesen und als Datei sichern */
async function snapshotFromChain(chainId: bigint): Promise<Snapshot> {
  const depFile = path.join(__dirname, "../../app/src/contracts/deployments.json");
  // OLD_CHAIN: Probelauf auf einem lokalen Fork (chainId 31337) mit den Adressen des Testnetzes (24888)
  const oldKey = process.env.OLD_CHAIN ?? chainId.toString();
  // Frischer Block mit aktueller Zeit vor dem Snapshot: Die Kurs-Chain erzeugt nur bei Transaktionen Bloecke, und
  // Views rechnen Hunger/Zufriedenheit mit der Zeit des letzten Blocks -> sonst stimmt der Stand nicht (tote Pets
  // waeren im Snapshot noch lebendig). Fork: Block mit Wanduhr-Zeit minen (auch noetig, weil der Fork-Block sonst
  // als "historisch" gilt); echte Chain: 0-ETH-Transaktion an sich selbst.
  if (process.env.OLD_CHAIN) {
    // nie vor den letzten Block (die Chain-Uhr kann der Wanduhr voraus sein)
    const last = (await ethers.provider.getBlock("latest"))!.timestamp;
    await ethers.provider.send("evm_mine", [Math.max(Math.floor(Date.now() / 1000), last + 1)]);
  }
  else {
    const [me] = await ethers.getSigners();
    await (await me.sendTransaction({ to: me.address, value: 0 })).wait();
  }
  const old = JSON.parse(fs.readFileSync(depFile, "utf8"))[oldKey];
  if (!old) throw new Error(`Kein altes Deployment fuer chainId ${oldKey}`);
  console.log(`Alter Stand: PetNFT ${old.PetNFT}`);

  await openPendingBoxes(old);
  const snap = await snapshot(old, BigInt(oldKey));
  fs.mkdirSync(SEED_DIR, { recursive: true });
  const snapFile = path.join(SEED_DIR, `migration-${chainId}-${Date.now()}.json`);
  fs.writeFileSync(snapFile, JSON.stringify({ old, ...snap }, null, 2));
  console.log(
    `Snapshot: ${snap.houses.length} Haeuser, ${snap.pets.length} Pets, ${snap.trophies.length} Urkunden, ` +
      `${snap.caretakers.length} Handy-Freigaben -> ${path.relative(process.cwd(), snapFile)}`,
  );

  return snap;
}

async function main() {
  const { chainId } = await ethers.provider.getNetwork();
  const snap = process.env.SNAPSHOT ? readSnapshot(process.env.SNAPSHOT) : await snapshotFromChain(chainId);

  for (const t of snap.openTickets)
    console.log(`  ! Ungeoeffnete Box: ${t.contract} Ticket #${t.ticketId} (Pet #${t.petId}, ${t.buyer}) – geht verloren`);
  for (const l of snap.listings) console.log(`  ! Marktangebot Pet #${l.petId} (${l.price} ETH) – muss neu eingestellt werden`);
  if (snap.eggs.length && process.env.ALLOW_EGGS !== "1") {
    // importPet kennt keine Eier (eggBlock) -> sie koennten nie schluepfen. Vorher ausbrueten lassen.
    throw new Error(`Ungeschluepfte Eier: Pet #${snap.eggs.join(", #")} – zuerst ausbrueten (oder ALLOW_EGGS=1)`);
  }

  // Aus Datei: nach einem Abbruch einfach nochmal starten, es geht an derselben Stelle weiter
  const finish = process.env.SNAPSHOT ? await enableJournal(`migrate ${process.env.SNAPSHOT}`) : () => {};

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
    newAccount.set(s.oldAccount.toLowerCase(), await retry(() => any(pets).accountOf(s.id)));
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
  // Accessoires in Spieler-Wallets
  for (const w of snap.walletItems.filter((x) => x.source === 1)) {
    for (let k = 0; k < w.amount; k++) await send(any(cosmetics).mintTo(w.owner, w.id));
  }
  await send(any(cosmetics).setMinter(me.address, false));
  console.log(`✓ ${nItems} Accessoires in die neuen Rucksaecke, ${snap.walletItems.filter((x) => x.source === 1).length} Posten in Wallets`);

  // Kleiderschrank-Items (zweiter Cosmetics-Contract)
  const cos2 = await ethers.getContractAt("Cosmetics", addresses.Cosmetics2);
  await send(any(cos2).setMinter(me.address, true));
  let nItems2 = 0;
  for (const s of snap.pets) {
    for (const [itemId, amount] of s.items2 ?? []) {
      for (let k = 0; k < amount; k++) await send(any(cos2).mintTo(newAccount.get(s.oldAccount.toLowerCase()), itemId));
      nItems2 += amount;
    }
  }
  for (const w of snap.walletItems.filter((x) => x.source === 2)) {
    for (let k = 0; k < w.amount; k++) await send(any(cos2).mintTo(w.owner, w.id));
  }
  await send(any(cos2).setMinter(me.address, false));
  console.log(`✓ ${nItems2} Kleiderschrank-Items in die Rucksaecke`);
  const wardrobe = await ethers.getContractAt("Wardrobe", addresses.Wardrobe);
  const wearing = snap.pets.filter((s) => s.worn);
  for (const s of wearing) await send(any(wardrobe).importEquipped(s.id, s.worn));
  console.log(`✓ ${wearing.length} Kleiderschrank-Outfits`);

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

  // Aus einer aelteren Datei koennen Freigaben inzwischen abgelaufen sein
  const now = (await ethers.provider.getBlock("latest"))!.timestamp;
  const valid = snap.caretakers.filter((c) => Number(c.until) > now);
  for (const c of valid) await send(any(pets).importCaretaker(c.owner, c.caretaker, c.until));
  console.log(`✓ ${valid.length} Handy-Freigaben (${snap.caretakers.length - valid.length} abgelaufen)`);

  await send(any(pets).closeMigration());
  await send(any(houses).closeMigration());
  await send(any(trophy).closeMigration());
  await send(any(names).closeMigration());
  await send(any(wardrobe).closeMigration());
  console.log("✓ Import-Funktionen gesperrt");

  await writeAppFiles(chainId, addresses);
  finish();

  const eth = snap.pets.filter((s) => BigInt(s.eth) > 0n);
  if (eth.length || snap.pending.length) {
    console.log(
      process.env.SNAPSHOT
        ? "\nHinweis – ETH-Guthaben der alten Chain, nicht uebernommen:"
        : "\nHinweis – bleibt in den alten Contracts (Besitzer kann es dort weiter abholen):",
    );
    for (const s of eth) console.log(`  Pet #${s.id}: ${ethers.formatEther(s.eth)} ETH im alten Rucksack ${s.oldAccount}`);
    for (const x of snap.pending) console.log(`  ${x.contract}: ${x.amount} ETH fuer ${x.owner}`);
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}

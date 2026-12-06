import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAccount, useBlockNumber, useChainId, usePublicClient, useSwitchChain, useWriteContract } from "wagmi";
import { BaseError, encodeFunctionData, type Abi, type Address, type Hex, type PublicClient } from "viem";
import { useContracts, accountAbi, type Contracts, type Pet } from "./contracts";
import { loadScan, scanExpiry, signScan } from "./scan";
import { getPcPair, requestScanSignature } from "./relay";

/**
 * Lese-Query, die bei jedem neuen Block neu laedt (Blocknummer im Query-Key).
 * Bewusst ohne Multicall: der Hardhat-Node hat keinen Multicall3-Contract.
 */
export function useChainQuery<T>(key: unknown[], fn: (pc: PublicClient, c: Contracts) => Promise<T>, enabled = true) {
  const pc = usePublicClient();
  const c = useContracts();
  const chainId = useChainId();
  const { data: block } = useBlockNumber({ watch: true });
  return useQuery({
    queryKey: [chainId, ...key, block?.toString()],
    queryFn: () => fn(pc!, c!),
    enabled: enabled && !!pc && !!c,
    placeholderData: (prev) => prev,
  });
}

const read = <T>(pc: PublicClient, address: Address, abi: Abi, functionName: string, args: unknown[] = []) =>
  pc.readContract({ address, abi, functionName, args }) as Promise<T>;

/** Eigene Pets ueber Transfer-Events finden (PetNFT ist bewusst nicht ERC721Enumerable -> billigere Transfers) */
export function useMyPets(owner?: Address) {
  const { address: me } = useAccount();
  const address = owner ?? me;
  return useChainQuery(
    ["myPets", address],
    async (pc, c) => {
      const logs = await pc.getContractEvents({
        address: c.PetNFT.address,
        abi: c.PetNFT.abi,
        eventName: "Transfer",
        args: { to: address },
        fromBlock: 0n,
      });
      const ids = [...new Set(logs.map((l) => (l as unknown as { args: { tokenId: bigint } }).args.tokenId))];
      const owned: bigint[] = [];
      for (const id of ids) {
        const owner = await read<Address>(pc, c.PetNFT.address, c.PetNFT.abi, "ownerOf", [id]).catch(() => null);
        if (owner?.toLowerCase() === address!.toLowerCase()) owned.push(id);
      }
      return owned.sort((a, b) => Number(a - b));
    },
    !!address,
  );
}

export type PetView = {
  id: bigint;
  owner: Address;
  account: Address;
  pet: Pet;
  name: string;
  image: string;
  /** on-chain Metadaten (PetRenderer), z.B. attrs.Seltenheit, attrs.Stufe */
  attrs: Record<string, string | number>;
  /** Ungeschluepftes Ei (noch keine DNA): erst ausbruethen, dann pflegbar */
  egg: boolean;
  /** Kleiderschrank-Slots (Wardrobe.equipped): Kleidung, Anstecker, Ausruestung, je 8 Bit */
  worn: number;
};

type Meta = { name: string; image: string; attrs: Record<string, string | number> };
const metaMem = new Map<string, Meta>();

/** Wandelt bekannte on-chain ASCII-Umschreibungen (Loewe, Legendaer, Baer, ...) in echte deutsche Umlaute um */
const UMLAUT_MAP: [RegExp, string][] = [
  [/Schildkroete/g, "Schildkröte"],
  [/Legendaer/g, "Legendär"],
  [/Schlaefrig/g, "Schläfrig"],
  [/Laecheln/g, "Lächeln"],
  [/luegel/g, "lügel"],
  [/Ruecken/g, "Rücken"],
  [/ruestung/g, "rüstung"],
  [/uetze/g, "ütze"],
  [/oerner/g, "örner"],
  [/hoerer/g, "hörer"],
  [/Koenig/g, "König"],
  [/Raetsel/g, "Rätsel"],
  [/Loewe/g, "Löwe"],
  [/Baer/g, "Bär"],
];
export function prettyDe(text: string): string {
  let out = text;
  for (const [re, rep] of UMLAUT_MAP) out = out.replace(re, rep);
  return out;
}

/**
 * Metadaten-Cache: tokenURI rendert die Pixel-Art on-chain (~0.7 s pro Pet, der Node arbeitet seriell).
 * Das Bild haengt nur von DNA, Level, Generation, angezogenem Item und dem Renderer ab -> nur neu laden,
 * wenn sich davon etwas aendert. Speicher: RAM + localStorage (zweiter Besuch laedt sofort).
 */
async function petMeta(pc: PublicClient, c: Contracts, id: bigint, pet: Pet, worn: number): Promise<Meta> {
  const key = `petmeta2:${c.PetRenderer.address}:${c.PetNFT.address}:${id}:${pet.dna}:${pet.level}:${pet.generation}:${pet.equipped}:${worn}`;
  const mem = metaMem.get(key);
  if (mem) return mem;
  try {
    const stored = localStorage.getItem(key);
    if (stored) {
      const m = JSON.parse(stored) as Meta;
      metaMem.set(key, m);
      return m;
    }
  } catch {
    /* Storage gesperrt (Privatmodus) */
  }
  const uri = await read<string>(pc, c.PetNFT.address, c.PetNFT.abi, "tokenURI", [id]);
  const json = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(uri.split(",")[1]), (ch) => ch.charCodeAt(0))));
  const attrs = Object.fromEntries(
    (json.attributes as { trait_type: string; value: string | number }[]).map((a) => [
      prettyDe(a.trait_type),
      typeof a.value === "string" ? prettyDe(a.value) : a.value,
    ]),
  );
  const m: Meta = { name: prettyDe(String(json.name)), image: json.image, attrs };
  metaMem.set(key, m);
  try {
    localStorage.setItem(key, JSON.stringify(m));
  } catch {
    /* voll oder gesperrt -> nur RAM-Cache */
  }
  return m;
}

export async function loadPet(pc: PublicClient, c: Contracts, id: bigint): Promise<PetView | null> {
  const owner = await read<Address>(pc, c.PetNFT.address, c.PetNFT.abi, "ownerOf", [id]).catch(() => null);
  if (!owner) return null;
  const [pet, account] = await Promise.all([
    read<Pet>(pc, c.PetNFT.address, c.PetNFT.abi, "getPet", [id]),
    read<Address>(pc, c.PetNFT.address, c.PetNFT.abi, "accountOf", [id]),
  ]);
  const worn = c.Wardrobe ? Number(await read<number>(pc, c.Wardrobe.address, c.Wardrobe.abi, "equipped", [id])) : 0;
  const meta = await petMeta(pc, c, id, pet, worn);
  return { id, owner, account, pet, ...meta, egg: pet.dna === 0n, worn };
}

export function usePet(id: bigint | undefined) {
  return useChainQuery(["pet", id?.toString()], (pc, c) => loadPet(pc, c, id!), id !== undefined);
}

export type HouseView = { id: bigint; owner: Address; tier: number; occupants: number; tag: Address; nonce: bigint };

export async function loadHouse(pc: PublicClient, c: Contracts, id: bigint): Promise<HouseView | null> {
  const a = c.PetHouse;
  const owner = await read<Address>(pc, a.address, a.abi, "ownerOf", [id]).catch(() => null);
  if (!owner) return null;
  const [tier, occupants, tag, nonce] = await read<[number, number, Address, bigint]>(pc, a.address, a.abi, "houses", [id]);
  return { id, owner, tier: Number(tier), occupants: Number(occupants), tag, nonce };
}

export function useHouse(id: bigint | undefined) {
  return useChainQuery(["house", id?.toString()], (pc, c) => loadHouse(pc, c, id!), id !== undefined && id > 0n);
}

/** Eigene Haeuser (Transfer-Events wie bei den Pets) */
export function useMyHouses() {
  const { address } = useAccount();
  return useChainQuery(
    ["myHouses", address],
    async (pc, c) => {
      const logs = await pc.getContractEvents({
        address: c.PetHouse.address,
        abi: c.PetHouse.abi,
        eventName: "Transfer",
        args: { to: address },
        fromBlock: 0n,
      });
      const ids = [...new Set(logs.map((l) => (l as unknown as { args: { tokenId: bigint } }).args.tokenId))];
      const houses = await Promise.all(ids.map((id) => loadHouse(pc, c, id)));
      return houses.filter((h): h is HouseView => !!h && h.owner.toLowerCase() === address!.toLowerCase()).sort((a, b) => Number(a.id - b.id));
    },
    !!address,
  );
}

/** Wo wohnt das Pet (0 = nirgends) und wie zufrieden ist es (0..100) */
export function usePetHousing(petId: bigint | undefined) {
  return useChainQuery(
    ["housing", petId?.toString()],
    async (pc, c) => {
      const a = c.PetHouse;
      const [houseId, mood] = await Promise.all([
        read<bigint>(pc, a.address, a.abi, "houseOf", [petId]),
        read<bigint>(pc, a.address, a.abi, "moodOf", [petId]),
      ]);
      return { houseId, mood: Number(mood) };
    },
    petId !== undefined,
  );
}

/** Pets, die in einem Haus wohnen (Event-Log: MovedIn minus MovedOut, danach gegen houseOf geprueft) */
export function useHousePets(houseId: bigint | undefined) {
  return useChainQuery(
    ["housePets", houseId?.toString()],
    async (pc, c) => {
      const a = c.PetHouse;
      const logs = await pc.getContractEvents({ address: a.address, abi: a.abi, eventName: "MovedIn", args: { houseId }, fromBlock: 0n });
      const ids = [...new Set(logs.map((l) => (l as unknown as { args: { petId: bigint } }).args.petId))];
      const inside: bigint[] = [];
      for (const id of ids) {
        if ((await read<bigint>(pc, a.address, a.abi, "houseOf", [id])) === houseId) inside.push(id);
      }
      return inside.sort((x, y) => Number(x - y));
    },
    houseId !== undefined && houseId > 0n,
  );
}

export type Item = {
  /** ID im jeweiligen Cosmetics-Contract */
  id: number;
  /** 1 = Cosmetics (PetNFT-Slots), 2 = Cosmetics2 (Kleiderschrank) */
  source: 1 | 2;
  /** eindeutiger Schluessel ueber beide Contracts */
  uid: string;
  /** Bild-Index in SpriteCosmetics (Kleiderschrank-Items: ID + 32) */
  sprite: number;
  name: string;
  price: bigint;
  maxSupply: bigint;
  minted: bigint;
  /** 0 Common .. 3 Legendary */
  rarity: number;
  /** nur aus Geschenkboxen */
  boxOnly: boolean;
  /** Index in SLOTS: 0 Kopf, 1 Gesicht, 2 Hals, 3 Ruecken, 4 Kleidung, 5 Anstecker, 6 Ausruestung */
  slot: number;
};

/** Cosmetics-Contract eines Items */
export const itemContract = (c: Contracts, item: Pick<Item, "source">) => (item.source === 2 ? c.Cosmetics2! : c.Cosmetics);

/** Kleiderschrank-Items haben ihre Bilder ab Index 33 in SpriteCosmetics */
export const WARDROBE_SPRITE_OFFSET = 32;

async function loadItems(pc: PublicClient, ct: { address: Address; abi: Abi }, source: 1 | 2): Promise<Item[]> {
  const n = Number(await read<bigint>(pc, ct.address, ct.abi, "itemCount"));
  const items: Item[] = [];
  for (let i = 1; i <= n; i++) {
    const [name, price, maxSupply, minted, rarity, boxOnly, slot] = await read<
      [string, bigint, bigint, bigint, number | undefined, boolean | undefined, number | undefined]
    >(pc, ct.address, ct.abi, "items", [BigInt(i)]);
    items.push({
      id: i,
      source,
      uid: `${source}:${i}`,
      sprite: source === 2 ? i + WARDROBE_SPRITE_OFFSET : i,
      name: prettyDe(name),
      price,
      maxSupply,
      minted,
      rarity: Number(rarity ?? 0),
      boxOnly: !!boxOnly,
      slot: Number(slot ?? 0) + (source === 2 ? 4 : 0),
    });
  }
  return items;
}

/** Alle Accessoires: erster Cosmetics-Contract + Kleiderschrank (falls deployt) */
export function useShopItems() {
  return useChainQuery(["items"], async (pc, c) => [
    ...(await loadItems(pc, c.Cosmetics, 1)),
    ...(c.Cosmetics2 ? await loadItems(pc, c.Cosmetics2, 2) : []),
  ]);
}

const spriteMem = new Map<string, Uint8Array[]>();

/** Pixel-Art aller Accessoires (SpriteCosmetics, 4 Bit/Pixel) – aendert sich nie, darum einmal laden und merken */
export function useItemSpriteData() {
  const pc = usePublicClient();
  const c = useContracts();
  return useQuery({
    queryKey: ["itemSpriteData", c?.PetRenderer.address, c?.Cosmetics2?.address],
    enabled: !!pc && !!c,
    staleTime: Infinity,
    queryFn: async () => {
      const key = c!.PetRenderer.address;
      const mem = spriteMem.get(key);
      if (mem) return mem;
      const addr = await read<Address>(pc!, key, c!.PetRenderer.abi, "cosmetics");
      const abi = [
        { type: "function", name: "cosmetic", stateMutability: "pure", inputs: [{ type: "uint256" }], outputs: [{ type: "bytes" }] },
      ] as const;
      const out: Uint8Array[] = [new Uint8Array()];
      // Bilder bis zum letzten Kleiderschrank-Item (Index = ID + 32), sonst bis zum letzten Item im ersten Shop
      const n2 = c!.Cosmetics2 ? Number(await read<bigint>(pc!, c!.Cosmetics2.address, c!.Cosmetics2.abi, "itemCount")) : 0;
      const n = n2 > 0 ? WARDROBE_SPRITE_OFFSET + n2 : Number(await read<bigint>(pc!, c!.Cosmetics.address, c!.Cosmetics.abi, "itemCount"));
      for (let i = 1; i <= n; i++) {
        const hex = (await pc!.readContract({ address: addr, abi, functionName: "cosmetic", args: [BigInt(i)] })) as Hex;
        out.push(Uint8Array.from((hex.slice(2).match(/../g) ?? []).map((b) => parseInt(b, 16))));
      }
      spriteMem.set(key, out);
      return out;
    },
  });
}

export type GiftBox = {
  id: number;
  /** 1 = GiftBoxes (erste Reihe), 2 = GiftBoxes2 (Kleiderschrank) */
  source: 1 | 2;
  uid: string;
  name: string;
  price: bigint;
  active: boolean;
  odds: number[];
};

/** Box-Contract einer Box bzw. eines Tickets */
export const boxContract = (c: Contracts, x: Pick<GiftBox, "source">) => (x.source === 2 ? c.GiftBoxes2! : c.GiftBoxes);

async function loadBoxes(pc: PublicClient, ct: { address: Address; abi: Abi }, source: 1 | 2): Promise<GiftBox[]> {
  const n = Number(await read<bigint>(pc, ct.address, ct.abi, "boxCount"));
  const boxes: GiftBox[] = [];
  for (let i = 1; i <= n; i++) {
    const [name, price, active] = await read<[string, bigint, boolean]>(pc, ct.address, ct.abi, "boxes", [BigInt(i)]);
    const odds = await read<readonly number[]>(pc, ct.address, ct.abi, "oddsOf", [BigInt(i)]);
    boxes.push({ id: i, source, uid: `${source}:${i}`, name: prettyDe(name), price, active, odds: odds.map(Number) });
  }
  return boxes;
}

/** Geschenkboxen beider Reihen inkl. Chancen (Basispunkte je Seltenheit) */
export function useGiftBoxes() {
  return useChainQuery(["giftBoxes"], async (pc, c) => [
    ...(await loadBoxes(pc, c.GiftBoxes, 1)),
    ...(c.GiftBoxes2 ? await loadBoxes(pc, c.GiftBoxes2, 2) : []),
  ]);
}

export type Ticket = { id: bigint; source: 1 | 2; petId: bigint; boxId: number; opened: boolean };

async function loadTickets(pc: PublicClient, ct: { address: Address; abi: Abi }, source: 1 | 2, owner: Address) {
  const ids = await read<readonly bigint[]>(pc, ct.address, ct.abi, "ticketsOf", [owner]);
  const out: Ticket[] = [];
  for (const id of ids) {
    const [, , boxId, opened, petId] = await read<[Address, bigint, number, boolean, bigint]>(pc, ct.address, ct.abi, "tickets", [id]);
    out.push({ id, source, petId, boxId: Number(boxId), opened });
  }
  return out;
}

/** Eigene Geschenkbox-Tickets beider Reihen (gekauft, evtl. noch nicht geoeffnet) */
export function useMyTickets() {
  const { address } = useAccount();
  return useChainQuery(
    ["giftTickets", address],
    async (pc, c) => [
      ...(await loadTickets(pc, c.GiftBoxes, 1, address!)),
      ...(c.GiftBoxes2 ? await loadTickets(pc, c.GiftBoxes2, 2, address!) : []),
    ],
    !!address,
  );
}

/**
 * Kleiderschrank-Items (Cosmetics2) nimmt PetNFT.fuse()/release() nicht mit – der PetNFT kennt nur den ersten
 * Cosmetics-Contract. Liefert die Transaktion, die sie vorher ueber die Rucksack-Wallet (PetAccount.execute, darf
 * der Pet-Besitzer) nach `to` schickt, oder null, wenn keine da sind.
 */
export async function wardrobeItemsTransfer(pc: PublicClient, c: Contracts, account: Address, to: Address) {
  const ct = c.Cosmetics2;
  if (!ct) return null;
  const n = Number(await read<bigint>(pc, ct.address, ct.abi, "itemCount"));
  const ids: bigint[] = [];
  const amounts: bigint[] = [];
  for (let i = 1; i <= n; i++) {
    const a = await read<bigint>(pc, ct.address, ct.abi, "balanceOf", [account, BigInt(i)]);
    if (a > 0n) {
      ids.push(BigInt(i));
      amounts.push(a);
    }
  }
  if (ids.length === 0) return null;
  const data = encodeFunctionData({ abi: ct.abi, functionName: "safeBatchTransferFrom", args: [account, to, ids, amounts, "0x"] });
  return { address: account, abi: accountAbi, functionName: "execute", args: [ct.address, 0n, data, 0] as const };
}

export type Inventory = {
  eth: bigint;
  state: bigint;
  cosmetics: { item: Item; amount: bigint }[];
  trophies: { id: bigint; tournamentId: bigint; zone: string; entrants: number; timestamp: bigint; image: string | null }[];
};

const trophyImgMem = new Map<string, string | null>();

/** Bild der Siegerurkunde (on-chain SVG); aendert sich nur mit dem Besitzer-Pet -> im RAM merken */
async function trophyImage(pc: PublicClient, c: Contracts, id: bigint, account: Address) {
  const key = `${c.Trophy.address}:${id}:${account}`;
  if (trophyImgMem.has(key)) return trophyImgMem.get(key)!;
  const img = await read<string>(pc, c.Trophy.address, c.Trophy.abi, "svg", [id])
    .then((svg) => `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`)
    .catch(() => null); // alter Trophy-Contract ohne Bild
  trophyImgMem.set(key, img);
  return img;
}

/** Alles, was die Pet-Wallet (TBA) besitzt */
export async function loadInventory(pc: PublicClient, c: Contracts, account: Address, items: Item[]): Promise<Inventory> {
  const [eth, state] = await Promise.all([
    pc.getBalance({ address: account }),
    read<bigint>(pc, account, accountAbi, "state"),
  ]);
  const cosmetics = [];
  for (const item of items) {
    const ct = itemContract(c, item);
    const amount = await read<bigint>(pc, ct.address, ct.abi, "balanceOf", [account, BigInt(item.id)]);
    if (amount > 0n) cosmetics.push({ item, amount });
  }
  const nTrophies = await read<bigint>(pc, c.Trophy.address, c.Trophy.abi, "balanceOf", [account]);
  const trophies = [];
  for (let i = 0n; i < nTrophies; i++) {
    const id = await read<bigint>(pc, c.Trophy.address, c.Trophy.abi, "tokenOfOwnerByIndex", [account, i]);
    const [tournamentId, zone, timestamp, entrants] = await read<[bigint, string, bigint, number]>(
      pc,
      c.Trophy.address,
      c.Trophy.abi,
      "info",
      [id],
    );
    const image = await trophyImage(pc, c, id, account);
    trophies.push({ id, tournamentId, zone, timestamp, entrants: Number(entrants), image });
  }
  return { eth, state, cosmetics, trophies };
}

export function useInventory(account: Address | undefined) {
  const { data: items } = useShopItems();
  return useChainQuery(
    ["inv", account],
    (pc, c) => loadInventory(pc, c, account!, items!),
    !!account && !!items,
  );
}

/** Bekannte Wallet-Probleme in verstaendliche Anleitungen uebersetzen */
export function friendlyError(e: unknown): string {
  const raw = e instanceof BaseError ? `${e.shortMessage} ${e.details ?? ""}` : (e as Error).message;
  if (/nonce too high/i.test(raw)) {
    return (
      "MetaMask kennt alte Transaktionen dieses Accounts, die das Testnetz (nach einem Neustart) nicht mehr hat. " +
      "Lösung: MetaMask → ☰ → Einstellungen → Erweitert → „Aktivitäts- und Nonce-Daten löschen“ " +
      "(ältere Versionen: „Aktivitäts-Tab-Daten löschen“), dann nochmal versuchen."
    );
  }
  if (/Cooldown/.test(raw)) return "Noch Cooldown – kurz warten oder ein Pflegeprodukt benutzen.";
  if (/DailyLimit/.test(raw)) return "Diese Aktion hast du heute schon gemacht. Probier eine andere oder warte bis morgen.";
  if (/WrongPayment/.test(raw)) return "Falscher Betrag für die Pflegegebühr.";
  if (/NotHoused/.test(raw)) return "Dieses Pet wohnt in keinem Haus. Erst einziehen lassen.";
  if (/HouseFull/.test(raw)) return "Das Haus ist voll. Bessere Häuser haben mehr Plätze.";
  if (/NotHouseOwner/.test(raw)) return "Dieses Haus gehört dir nicht.";
  if (/ScanExpired|0x8f6acb87/i.test(raw)) return "Der Scan ist abgelaufen. Chip erneut scannen.";
  if (/BadScan/.test(raw)) return "Scan ungültig (falscher oder bereits ersetzter Chip). Chip erneut scannen.";
  if (/HouseNotEmpty/.test(raw)) return "Haus erst leeren: alle Pets ausziehen lassen.";
  if (/NotHatched/.test(raw)) return "Dieses Pet ist noch ein Ei. Erst ausbrüten!";
  if (/AlreadyHatched/.test(raw)) return "Dieses Ei ist schon geschlüpft.";
  if (/AlreadyOpened/.test(raw)) return "Diese Geschenkbox wurde schon geöffnet.";
  if (/TooEarly/.test(raw)) return "Noch einen Moment: Öffnen geht erst ab dem nächsten Block. Gleich nochmal versuchen.";
  if (/BoxOnly/.test(raw)) return "Dieses Accessoire gibt es nur in Geschenkboxen.";
  if (/SoldOut/.test(raw)) return "Dieses Accessoire ist ausverkauft.";
  if (/BadSignature|0x5cd5d233/i.test(raw)) {
    return "Ungültige Signatur (Gutschein oder Standort-Check abgelaufen bzw. falsches Netzwerk).";
  }
  if (/AlreadyJoined|0x003b2682/i.test(raw)) {
    return "Du bist bei diesem Turnier bereits mit einem Pet angemeldet (max. 1 Pet pro Wallet).";
  }
  if (/NotInWindow|0xe4670404/i.test(raw)) {
    return "Die Anmeldefrist für dieses Turnier ist nicht aktiv (noch nicht offen oder schon abgelaufen).";
  }
  if (/WrongStatus|0x8e78f0cb/i.test(raw)) {
    return "Diese Aktion ist im aktuellen Turnier-Status nicht möglich.";
  }
  if (/0xf36efb6f|\bFull\(\)/.test(raw)) {
    return "Dieses Turnier ist leider schon voll (max. 32 Teilnehmer).";
  }
  if (/BadReveal|0x8ff14e0d/i.test(raw)) {
    return "Der Auslosungs-Seed passt nicht zu diesem Turnier.";
  }
  if (/AlreadyUsed/.test(raw)) return "Dieser Gutschein wurde bereits eingelöst.";
  if (/Expired/.test(raw)) return "Dieser Gutschein ist abgelaufen.";
  if (/exceeds transaction gas cap/i.test(raw)) {
    return "Die Transaktion wurde vorab abgelehnt (ungültige Parameter oder fehlende Berechtigung – MetaMask konnte das Gas nicht schätzen).";
  }
  if (/insufficient funds/i.test(raw)) return "Zu wenig TEST-ETH auf diesem Account.";
  if (/user rejected|denied/i.test(raw)) return "In MetaMask abgebrochen.";
  return e instanceof BaseError ? e.shortMessage : (e as Error).message;
}

/** Pflege-Infos fuer ein Pet (Gebuehr, Tageslimit, erledigte Aktionen, Pflegeprodukte, Level-Cooldown) */
export function useCareMeta(petId: bigint | undefined, level: number | undefined, owner?: Address) {
  const { address: me } = useAccount();
  const who = owner ?? me;
  const info = useChainQuery(
    ["careInfo", petId?.toString(), who],
    async (pc, c) => {
      const rd = <T,>(functionName: string, args: unknown[] = []) =>
        pc.readContract({ ...c.PetNFT, functionName, args } as never) as Promise<T>;
      const [fee, productPrice, maxPerDay, done, products] = await Promise.all([
        rd<bigint>("careFee").catch(() => 0n),
        rd<bigint>("productPrice").catch(() => 0n),
        rd<bigint>("maxActionsPerDay").catch(() => 1000n),
        rd<readonly number[]>("doneToday", [petId]).catch(() => [0, 0, 0, 0]),
        who ? rd<bigint>("careProducts", [who]).catch(() => 0n) : Promise.resolve(0n),
      ]);
      return { fee, productPrice, maxPerDay: Number(maxPerDay), done: done.map(Number), products };
    },
    petId !== undefined,
  );
  const cd = useChainQuery(
    ["cdLevel", level?.toString()],
    async (pc, c) => {
      const v = (await pc
        .readContract({ ...c.PetNFT, functionName: "cooldownFor", args: [level!] })
        .catch(() => pc.readContract({ ...c.PetNFT, functionName: "cooldown" }).catch(() => 0n))) as bigint;
      return Number(v);
    },
    level !== undefined,
  );
  return { careInfo: info.data, cooldownSec: cd.data };
}

/** Transaktion senden + auf Receipt warten + UI-Status (pending/Erfolg/Fehler) */
/**
 * Auf die Quittung warten, indem direkt danach gefragt wird (jede Sekunde, max. 3 Minuten).
 * viem.waitForTransactionReceipt prueft nur bei neuen Bloecken – die Kurs-Chain erzeugt aber nur bei neuen
 * Transaktionen einen Block. Kam die erste Abfrage zu frueh, wartete die App sonst ewig.
 */
export async function waitReceipt(pc: PublicClient, hash: `0x${string}`) {
  for (let i = 0; i < 180; i++) {
    try {
      return await pc.getTransactionReceipt({ hash });
    } catch {
      /* noch nicht gemined */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("Keine Bestätigung von der Chain erhalten – Transaktion später im Verlauf prüfen.");
}

export function useTx() {
  const { writeContractAsync } = useWriteContract();
  const { switchChainAsync } = useSwitchChain();
  const { chainId: walletChain } = useAccount();
  const appChain = useChainId();
  const pc = usePublicClient();
  const qc = useQueryClient();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Eigener Request-Typ: ABIs kommen als JSON, viem kann "payable" darum nicht statisch ableiten
  type Req = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[]; value?: bigint };
  async function send(label: string, req: Req) {
    setError(null);
    setSuccess(null);
    setPending(label);
    try {
      // Sicherheit: Wallet muss auf derselben Chain sein, von der die App liest.
      // Sonst wuerde die Tx z.B. im Ethereum-Mainnet landen (echtes Geld, Contract existiert dort nicht).
      if (walletChain !== appChain) {
        setPending("Netzwerk in MetaMask wechseln");
        await switchChainAsync({ chainId: appChain });
        setPending(label);
      }
      const hash = await writeContractAsync({ ...req, chainId: appChain } as Parameters<typeof writeContractAsync>[0]);
      const rc = await waitReceipt(pc!, hash);
      if (rc.status !== "success") throw new Error("Transaktion wurde abgelehnt");
      await qc.invalidateQueries();
      setSuccess(`${label} erfolgreich!`);
      return rc;
    } catch (e) {
      setError(friendlyError(e));
      return null;
    } finally {
      setPending(null);
    }
  }
  const clear = () => {
    setError(null);
    setSuccess(null);
  };
  return { send, pending, error, success, setError, setPending, setSuccess, clear };
}

/**
 * Pflegen = Scan-Signatur des Chip-Schluessels + interact(). Ohne frischen NFC-Scan (loadScan) gibt es keine Signatur,
 * und der Contract lehnt die Pflege ab.
 */
export function useCare(tx: ReturnType<typeof useTx>) {
  const pc = usePublicClient();
  const c = useContracts();
  const { address } = useAccount();
  const chainId = useChainId();
  return async (petId: bigint, houseId: bigint, action: number, label: string) => {
    if (!pc || !c || !address) return null;
    const scan = loadScan(chainId, houseId);
    const pair = getPcPair();
    if (!scan && !pair) {
      tx.setError("Kein gültiger NFC-Scan. Chip des Hauses scannen oder ein Handy koppeln.");
      return null;
    }
    const h = await loadHouse(pc, c, houseId);
    if (!h) return null;
    const msg = { chainId, houses: c.PetHouse.address, houseId, petId, player: address, nonce: h.nonce };
    let expiry: bigint;
    let signature: Hex;
    try {
      if (scan) {
        ({ expiry, signature } = await signScan({ pc, key: scan.key, ...msg }));
      } else {
        // Chip-Schluessel liegt auf dem gekoppelten Handy: dort signieren lassen
        expiry = await scanExpiry(pc);
        tx.setError(null);
        tx.setPending("Warte auf Handy (Chip-Signatur)");
        ({ signature } = await requestScanSignature(pair!, {
          chainId,
          houses: msg.houses,
          houseId: houseId.toString(),
          petId: petId.toString(),
          player: address,
          nonce: h.nonce.toString(),
          expiry: expiry.toString(),
        }));
      }
    } catch (e) {
      tx.setError((e as Error).message);
      return null;
    } finally {
      tx.setPending(null);
    }
    const value = (await pc.readContract({ ...c.PetNFT, functionName: "careFee" }).catch(() => 0n)) as bigint;
    return tx.send(label, {
      ...c.PetNFT,
      functionName: "interact",
      args: [petId, action, expiry, signature],
      ...(value > 0n ? { value } : {}),
    });
  };
}

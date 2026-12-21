import type { Abi, Address } from "viem";
import { useChainId } from "wagmi";
import deployments from "./contracts/deployments.json";
import abis from "./contracts/abis.json";

// deployments.json + abis.json werden von contracts/scripts/deploy.ts geschrieben.
type Name =
  | "PetNFT"
  | "PetRenderer"
  | "PetAccount"
  | "Cosmetics"
  | "Trophy"
  | "Arena"
  | "Marketplace"
  | "PetHouse"
  | "PetGames"
  | "GiftBoxes";
/** Optionale Zusatz-Contracts (Kleiderschrank, Namen, Progression) – fehlen auf aelteren Deployments */
type WardrobeName = "Cosmetics2" | "Wardrobe" | "GiftBoxes2" | "PetNames" | "PetProgression" | "WeeklyLeague" | "WeeklyRewards";

type C = { address: Address; abi: Abi };
export type Contracts = Record<Name, C> & Partial<Record<WardrobeName, C>>;

export function useContracts(): Contracts | null {
  const chainId = useChainId();
  const d = (deployments as Record<string, Record<string, string>>)[String(chainId)];
  if (!d) return null;
  const c = (n: Name | WardrobeName) => ({ address: d[n] as Address, abi: (abis as Record<string, unknown>)[n] as Abi });
  const opt = (n: WardrobeName) => (d[n] ? c(n) : undefined);
  return {
    PetNFT: c("PetNFT"),
    PetRenderer: c("PetRenderer"),
    PetAccount: c("PetAccount"),
    Cosmetics: c("Cosmetics"),
    Trophy: c("Trophy"),
    Arena: c("Arena"),
    Marketplace: c("Marketplace"),
    PetHouse: c("PetHouse"),
    PetGames: c("PetGames"),
    GiftBoxes: c("GiftBoxes"),
    Cosmetics2: opt("Cosmetics2"),
    Wardrobe: opt("Wardrobe"),
    GiftBoxes2: opt("GiftBoxes2"),
    PetNames: opt("PetNames"),
    PetProgression: opt("PetProgression"),
    WeeklyLeague: opt("WeeklyLeague"),
    WeeklyRewards: opt("WeeklyRewards"),
  };
}

/** ABI fuer eine beliebige TBA-Adresse (alle TBAs teilen die PetAccount-ABI) */
export const accountAbi = (abis as Record<string, unknown>).PetAccount as Abi;

export const STAT_NAMES = ["STR", "AGI", "INT", "VIT"] as const;
/** key = Uebersetzungsschluessel common:actions.<key>; label = deutscher Text (PC-Seiten, noch nicht uebersetzt) */
export const ACTIONS = [
  { key: "train", label: "Trainieren", stat: "STR", emoji: "", icon: "sword" as const },
  { key: "play", label: "Spielen", stat: "AGI", emoji: "", icon: "bolt" as const },
  { key: "puzzle", label: "Rätseln", stat: "INT", emoji: "", icon: "brain" as const },
  { key: "feed", label: "Füttern", stat: "VIT", emoji: "", icon: "apple" as const },
] as const;

/** Haus-Stufen (muss zu PetHouse.sol passen: Plaetze = Index + 1, Zufriedenheitsverlust pro Tag) */
export const HOUSE_TIERS = [
  { name: "Hütte", emoji: "", capacity: 1, decay: 40 },
  { name: "Bauernhaus", emoji: "", capacity: 2, decay: 30 },
  { name: "Cottage", emoji: "", capacity: 3, decay: 20 },
  { name: "Herrenhaus", emoji: "", capacity: 4, decay: 12 },
  { name: "Villa", emoji: "", capacity: 5, decay: 6 },
] as const;

export const ITEM_EMOJI: Record<string, string> = {
  Zylinder: "",
  Sonnenbrille: "",
  Krone: "",
  Schal: "",
  Flügel: "",
  Schleife: "",
  Baseballcap: "",
  Stirnband: "",
  Fliege: "",
  Halsband: "",
  Ohrblume: "",
  Partyhut: "",
  Wollmütze: "",
  Nerdbrille: "",
  Piratenhut: "",
  Kopfhörer: "",
  Monokel: "",
  Cowboyhut: "",
  Zauberhut: "",
  Bandana: "",
  Herzbrille: "",
  Matrosenmütze: "",
  Kochmütze: "",
  Goldkette: "",
  Wikingerhelm: "",
  Ritterhelm: "",
  Umhang: "",
  Astronautenhelm: "",
  Teufelshörner: "",
  Heiligenschein: "",
  Drachenflügel: "",
  Diamantkrone: "",
  "T-Shirt": "",
  Hoodie: "",
  Latzhose: "",
  Fussballtrikot: "",
  Weihnachtspulli: "",
  Lederjacke: "",
  Tutu: "",
  Ritterrüstung: "",
  Krawatte: "",
  Medaille: "",
  Sheriffstern: "",
  Rettungsring: "",
  Rucksack: "",
  Gitarre: "",
  Bienenflügel: "",
  Schwert: "",
  Jetpack: "",
};

/**
 * Wo ein Accessoire sitzt; pro Slot ein Item, alle sieben gleichzeitig.
 * 0..3 im PetNFT (Cosmetics.Item.slot), 4..6 im Kleiderschrank (Wardrobe, Cosmetics2.Item.slot + 4).
 */
export const SLOTS = [
  { name: "Kopf", emoji: "" },
  { name: "Gesicht", emoji: "" },
  { name: "Hals", emoji: "" },
  { name: "Rücken", emoji: "" },
  { name: "Kleidung", emoji: "" },
  { name: "Anstecker", emoji: "" },
  { name: "Ausrüstung", emoji: "" },
] as const;

/** Item-ID (im jeweiligen Cosmetics-Contract) im Slot: Pet.equipped (4 Slots) bzw. Wardrobe (3 Slots), je 8 Bit */
export const slotItem = (equipped: number, worn: number, slot: number) =>
  slot < 4 ? (Number(equipped) >>> (8 * slot)) & 0xff : (Number(worn) >>> (8 * (slot - 4))) & 0xff;

/** Seltenheit (Pets und Items gemeinsam, Index = on-chain Wert 0..3) */
export const RARITY = [
  { name: "Common", color: "#a5a0c4", emoji: "" },
  { name: "Rare", color: "#4cc9f0", emoji: "" },
  { name: "Epic", color: "#c77dff", emoji: "" },
  { name: "Legendary", color: "#ffc83d", emoji: "" },
] as const;

/** Box-Optik der zweiten Box-Reihe (Kleiderschrank, GiftBoxes2), Reihenfolge = boxId 1..n */
export const BOX2_STYLE = [
  { emoji: "", blurb: "Kleidung, Anstecker und Ausrüstung – meist Alltägliches." },
  { emoji: "", blurb: "Abenteuer: gute Chancen auf Lederjacke, Schwert und Jetpack." },
] as const;

/** Box-Optik je Geschenkbox (Reihenfolge = boxId 1..n) */
export const BOX_STYLE = [
  { emoji: "", blurb: "Günstig, meist Alltags-Accessoires." },
  { emoji: "", blurb: "Bessere Chancen auf Rare und Epic." },
  { emoji: "", blurb: "Die Schatztruhe: hohe Chance auf Epic und Legendary." },
] as const;

/** Farben der Renderer-Palette (PetRenderer._style), Index = 4-Bit-Pixelwert; 2..4 = Fell (fuer Items unbenutzt) */
export const SPRITE_COLORS = [
  "",
  "#231b2e",
  "#d6a06e",
  "#f0d2aa",
  "#aa6e46",
  "#fff8ee",
  "#ff8fb1",
  "#ffc93c",
  "#1a1220",
  "#e23d4f",
  "#5cc45a",
  "#5fd8ff",
  "#c9ced8",
  "#7a4b2a",
  "#f28c28",
];

export type Pet = {
  stats: readonly number[];
  focus: readonly number[];
  level: number;
  xp: number;
  lastAction: bigint;
  dayStart: bigint;
  actionsToday: number;
  fusionCount: number;
  generation: number;
  equipped: number;
  dna: bigint;
};

export const TIERS = ["Common", "Rare", "Epic", "Legendary"] as const;

export const ZERO = "0x0000000000000000000000000000000000000000";

export const zoneString = (hex: string) => {
  const bytes = hex.slice(2).match(/../g) ?? [];
  return bytes
    .map((b) => parseInt(b, 16))
    .filter((b) => b !== 0)
    .map((b) => String.fromCharCode(b))
    .join("");
};

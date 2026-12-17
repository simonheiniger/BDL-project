// 16-Bit Gothic Pixel-Art Sprites fuer die Vampire-Survivors Boss-Arena (vor-gerendert auf Offscreen-Canvas)
// + 4 Vampire-Survivors Waffen-Evolutionen (Synergie-Kombos beim Kombinieren von 2 Upgrades!)
import type { BossDifficulty, UpgradeId } from "../../api/_battle";

export type EvolutionId =
  | "barrage"
  | "inferno_ring"
  | "blood_storm"
  | "phantom_dash"
  | "holy_storm"
  | "cataclysm"
  | "soul_eater"
  | "sky_cannon"
  | "swarm_fleet"
  | "plague_inferno"
  | "turbo_saw"
  | "star_singularity";

export type EvolutionDef = {
  id: EvolutionId;
  name: string;
  pair: [UpgradeId, UpgradeId];
  color: string;
  desc: string;
};

export const WEAPON_EVOLUTIONS: readonly EvolutionDef[] = [
  {
    id: "barrage",
    name: "MASCHINEN-SALVE",
    pair: ["multishot", "firerate"],
    color: "#fde047",
    desc: "Durchschlagender goldener 5-fach Plasma-Sturm!",
  },
  {
    id: "inferno_ring",
    name: "INFERNO-RING",
    pair: ["orbit", "nova"],
    color: "#fb923c",
    desc: "Riesige brennende Sensen mit Feuer-Spur!",
  },
  {
    id: "blood_storm",
    name: "BLUT-GEWITTER",
    pair: ["lightning", "vampiric"],
    color: "#f43f5e",
    desc: "3 rote Himmels-Blitze gleichzeitig + Lebensraub!",
  },
  {
    id: "phantom_dash",
    name: "PHANTOM-DASH",
    pair: ["boots", "shield_heal"],
    color: "#38bdf8",
    desc: "Jeder Dash zündet eine Explosions-Welle & lädt Schild!",
  },
  {
    id: "holy_storm",
    name: "HEILIGER STURM",
    pair: ["boomerang", "whip"],
    color: "#facc15",
    desc: "Goldene Doppel-Peitschen & 2 Riesen-Bumerang-Kreuze!",
  },
  {
    id: "cataclysm",
    name: "KATAKLYSMUS",
    pair: ["meteor", "frost_lance"],
    color: "#38bdf8",
    desc: "Eis- & Feuer-Meteore mit Frost-Lava & Eis-Verlangsamung!",
  },
  {
    id: "soul_eater",
    name: "SEELEN-FRESSER",
    pair: ["garlic", "vampiric"],
    color: "#f43f5e",
    desc: "Riesige blutrote Vampir-Aura, die permanent HP raubt!",
  },
  {
    id: "sky_cannon",
    name: "HIMMELS-KANONE",
    pair: ["beam", "lightning"],
    color: "#2dd4bf",
    desc: "Doppelter Mega-Laser + Blitz-Einschlag auf einmal!",
  },
  {
    id: "swarm_fleet",
    name: "SCHWARM-FLOTTE",
    pair: ["drone", "multishot"],
    color: "#facc15",
    desc: "4 goldene Kampf-Drohnen mit Fächer-Dauerfeuer!",
  },
  {
    id: "plague_inferno",
    name: "SEUCHEN-INFERNO",
    pair: ["poison_flask", "nova"],
    color: "#a3e635",
    desc: "Riesige toxische Feuer-Wolken verbrennen die ganze Arena!",
  },
  {
    id: "turbo_saw",
    name: "TURBO-KREISSÄGE",
    pair: ["sawblade", "boots"],
    color: "#38bdf8",
    desc: "Riesige Doppel-Sägeblätter prallen 6× ultraschnell ab!",
  },
  {
    id: "star_singularity",
    name: "STERNEN-SINGULARITÄT",
    pair: ["black_hole", "holy_rain"],
    color: "#c084fc",
    desc: "Schwarze Löcher ziehen Gegner direkt unter den Sternen-Hagel!",
  },
];

export function activeEvolutionsFor(upgrades: Partial<Record<UpgradeId, number>>): EvolutionDef[] {
  return WEAPON_EVOLUTIONS.filter((ev) => (upgrades[ev.pair[0]] ?? 0) > 0 && (upgrades[ev.pair[1]] ?? 0) > 0);
}

export function evolutionUnlockedBy(
  upgrades: Partial<Record<UpgradeId, number>>,
  candidate: UpgradeId,
): EvolutionDef | null {
  for (const ev of WEAPON_EVOLUTIONS) {
    if (ev.pair[0] === candidate && (upgrades[ev.pair[1]] ?? 0) > 0 && (upgrades[candidate] ?? 0) === 0) return ev;
    if (ev.pair[1] === candidate && (upgrades[ev.pair[0]] ?? 0) > 0 && (upgrades[candidate] ?? 0) === 0) return ev;
  }
  return null;
}

// === 16-BIT PIXEL ART MATRICES ===

const SLIME_PAL: Record<string, string> = {
  ".": "",
  "k": "#090714", // Gothic outline
  "d": "#14532d", // Deep shadow green
  "g": "#16a34a", // Mid green
  "l": "#4ade80", // Bright slime green
  "h": "#dcfce7", // Gloss highlight
  "y": "#facc15", // Crown gold
  "o": "#ca8a04", // Crown shadow
  "r": "#ef4444", // Crown gem / rage eye
  "w": "#ffffff", // Eye glint
};

const SLIME_F1 = [
  "......k..k..k.....",
  ".....kykkykkyk....",
  ".....koyryryok....",
  ".....koooooooK....".replace("K", "k"),
  "....kgggggggggk...",
  "...kggllhhhllggk..",
  "..kgglllhhlllgggk.",
  ".kgglllllllllggggk",
  ".kglkklgggglkklggk",
  "kgglkrlgggglkrlggk",
  "kgglkkllllllkklggk",
  "kgggllkggggkllgggk",
  "kggggllkkkkllggggk",
  "kdgggggllllgggggdk",
  ".kdddggggggggdddk.",
  "..kkddddddddddkk..",
  "....kkkkkkkkkk....",
];

const SLIME_F2 = [
  "..................",
  "......k..k..k.....",
  ".....kykkykkyk....",
  ".....koyryryok....",
  "....kkoooooookk...",
  "...kggllhhhllggk..",
  "..kgglllhhlllgggk.",
  ".kgglllllllllggggk",
  "kgglkklgggglkklggk",
  "kgglkrlgggglkrlggk",
  "kgglkkllllllkklggk",
  "kgggglkggggklggggk",
  "kggggglkkkklgggggk",
  "kddggggggggggggddk",
  ".kddddggggggddddk.",
  "..kkkddddddddkkk..",
  ".....kkkkkkkk.....",
];

const GOLEM_PAL: Record<string, string> = {
  ".": "",
  "k": "#090714",
  "s": "#2e2445", // Dark obsidian stone
  "m": "#4c3b73", // Mid stone
  "l": "#7a66a8", // Light stone highlight
  "p": "#9333ea", // Deep crystal purple
  "c": "#c084fc", // Bright amethyst
  "h": "#f5d0fe", // Crystal shine
  "y": "#fde047", // Glowing eyes
  "w": "#ffffff",
};

const GOLEM_F1 = [
  ".......kk.........",
  "......kchkk.......",
  ".....kpcchpk......",
  "....kkmmmmkk......",
  "..kkllmmmmllkk....",
  ".ksmmmkkkkmmmsk...",
  "kssmmkykkkykmmssk.",
  "kssmmkkkkkkkkmmssk",
  "ksssmmmmmmmmmmsssk",
  "ksssmmmkcpkmmmsssk",
  "ksssmmkchwckmmsssk",
  "ksssmmmkcpkmmmsssk",
  ".kssmmmmmmmmmmssk.",
  "..kkssmmkkmmsskk..",
  "...ksssk..ksssk...",
  "...ksssk..ksssk...",
  "...kkkkk..kkkkk...",
];

const GOLEM_F2 = [
  "......kk..........",
  ".....kchkk........",
  ".....kpcchpk......",
  "....kkmmmmkk......",
  "..kkllmmmmllkk....",
  ".ksmmmkkkkmmmsk...",
  "kssmmkykkkykmmssk.",
  "kssmmkkkkkkkkmmssk",
  "ksssmmmmmmmmmmsssk",
  "ksssmmkcwhckmmsssk",
  "ksssmmkchpckmmsssk",
  "ksssmmmkcpkmmmsssk",
  ".kssmmmmmmmmmmssk.",
  "..kkssmmkkmmsskk..",
  "..ksssk....ksssk..",
  "..ksssk....ksssk..",
  "..kkkkk....kkkkk..",
];

const DRAGON_PAL: Record<string, string> = {
  ".": "",
  "k": "#090714",
  "d": "#0c4a6e", // Deep ice blue
  "b": "#0284c7", // Wing / scale blue
  "c": "#38bdf8", // Bright ice cyan
  "l": "#bae6fd", // Frost highlight
  "w": "#ffffff", // Horns / glint
  "y": "#fde047", // Dragon eyes
  "r": "#ef4444", // Rage pupil
};

const DRAGON_F1 = [
  "....kk......kk....",
  "...kwwk....kwwk...",
  "k..kdwk.kk.kwdk..k",
  "kbk.kdkcccckdk.kbk",
  "kbbkkcccccccckkbbk",
  "kdbbbkcccccckbbbdk",
  "kddbbkcykkcykbbddk",
  ".kddbkcrkkcrkbddk.",
  "..kddkcccccckddk..",
  "...kkkccllcckkk...",
  "....kccclllcck....",
  "....kdcclllcdk....",
  ".....kddllldk.....",
  ".....kddkkddk.....",
  "....kddk..kddk....",
  "....kwwk..kwwk....",
  "....kkkk..kkkk....",
];

const DRAGON_F2 = [
  "....kk......kk....",
  "...kwwk....kwwk...",
  "...kdwk.kk.kwdk...",
  "....kdkcccckdk....",
  "..kkkcclllccckkk..",
  ".kbbbkcccccckbbbk.",
  "kdbbbkcykkcykbbbdk",
  "kddbbkcrkkcrkbbddk",
  "kdddbkcccccckbdddk",
  "kddd.kccllcck.dddk",
  ".kk..kccclllck..kk",
  ".....kdcclllcdk...",
  ".....kddllldk.....",
  ".....kddkkddk.....",
  "....kddk..kddk....",
  "....kwwk..kwwk....",
  "....kkkk..kkkk....",
];

const MINION_SLIME = [
  "..kkkk..",
  ".kllhgk.",
  "klkllklk",
  "kggggggk",
  "kddggddk",
  ".kkkkkk.",
];

const MINION_CRYSTAL = [
  "...kk...",
  "..kchk..",
  ".kpcwpk.",
  "kppyyppk",
  ".kppppk.",
  "..kppk..",
  "...kk...",
];

const MINION_WISP = [
  "..kkkk..",
  ".kcllck.",
  "kcwkkwck",
  "kcccccck",
  ".kbbcbk.",
  "..k..k..",
];

const HUNTER_PAL: Record<string, string> = {
  ".": "",
  "k": "#090714", // Deep outline
  "h": "#1e293b", // Dark slate hunter hat & coat
  "m": "#334155", // Mid slate cloth highlight
  "b": "#78350f", // Leather belt & boots
  "a": "#f59e0b", // Amber hatband / lantern glow
  "y": "#fde047", // Bright lantern / eyes
  "s": "#cbd5e1", // Silver capture net / metal
  "c": "#38bdf8", // Cyan net energy glint
};

// 18x17 Schatten-Jaeger (Meister-Tierfaenger mit Schlapphut, Laterne links & Fangnetz rechts)
const HUNTER_F1 = [
  "......kkkkkk......",
  ".....khhhhhhk.....",
  "....khhhhhhhhk....",
  "..kkkaaaaaaaakkk..",
  ".khhhhhhhhhhhhhhk.",
  "...khhkkkkkkhhk...",
  "...khkykhhkykhk...",
  "....khhhhhhhhk....",
  "..kkhmmbbbbmmhkk..",
  ".kmykhhmbbmhhkssk.",
  "kyaakhhmbbmhhkscsk",
  "kyyakhhmbbmhhksssk",
  ".kaakhhmmmmhhkssk.",
  "..kk.khhkkhhk.kk..",
  ".....khh..hhk.....",
  ".....kbb..bbk.....",
  ".....kkk..kkk.....",
];

const HUNTER_F2 = [
  "......kkkkkk......",
  ".....khhhhhhk.....",
  "....khhhhhhhhk....",
  "..kkkaaaaaaaakkk..",
  ".khhhhhhhhhhhhhhk.",
  "...khhkkkkkkhhk...",
  "...khkakhhkakhk...",
  "....khhhhhhhhk....",
  ".kkhhmmbbbbmmhhkk.",
  "kmyakhhmbbmhhkcssk",
  "kyyakhhmbbmhhkscsk",
  "kyaakhhmbbmhhkssck",
  ".kk.khhmmmmhhk.kk.",
  "....khhhkkhhhk....",
  ".....khh..hhk.....",
  ".....kbb..bbk.....",
  ".....kkk..kkk.....",
];

// 8x6 Spuer-Drohne / Jagd-Hund des Tierfaengers
const MINION_HOUND = [
  "..kkkk..",
  ".khhhhk.",
  "kshyyhsk",
  "khhhhhhk",
  ".kakkak.",
  "..k..k..",
];

function renderMatrix(rows: string[], pal: Record<string, string>, scale: number, whiteFlash = false): HTMLCanvasElement {
  const h = rows.length;
  const w = rows[0].length;
  const c = document.createElement("canvas");
  c.width = w * scale;
  c.height = h * scale;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  for (let y = 0; y < h; y++) {
    const row = rows[y];
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      const col = pal[ch];
      if (!col) continue;
      ctx.fillStyle = whiteFlash ? "#ffffff" : col;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  return c;
}

export type BossSpritePack = {
  bossF1: HTMLCanvasElement;
  bossF2: HTMLCanvasElement;
  bossFlash: HTMLCanvasElement;
  minion: HTMLCanvasElement;
  minionFlash: HTMLCanvasElement;
};

const spriteCache = new Map<number, BossSpritePack>();

export function getBossSprites(difficulty: BossDifficulty): BossSpritePack {
  const cached = spriteCache.get(difficulty);
  if (cached) return cached;

  let pack: BossSpritePack;
  if (difficulty === 0) {
    pack = {
      bossF1: renderMatrix(SLIME_F1, SLIME_PAL, 4),
      bossF2: renderMatrix(SLIME_F2, SLIME_PAL, 4),
      bossFlash: renderMatrix(SLIME_F1, SLIME_PAL, 4, true),
      minion: renderMatrix(MINION_SLIME, SLIME_PAL, 3),
      minionFlash: renderMatrix(MINION_SLIME, SLIME_PAL, 3, true),
    };
  } else if (difficulty === 1) {
    pack = {
      bossF1: renderMatrix(GOLEM_F1, GOLEM_PAL, 4),
      bossF2: renderMatrix(GOLEM_F2, GOLEM_PAL, 4),
      bossFlash: renderMatrix(GOLEM_F1, GOLEM_PAL, 4, true),
      minion: renderMatrix(MINION_CRYSTAL, GOLEM_PAL, 3),
      minionFlash: renderMatrix(MINION_CRYSTAL, GOLEM_PAL, 3, true),
    };
  } else if (difficulty === 2) {
    pack = {
      bossF1: renderMatrix(DRAGON_F1, DRAGON_PAL, 4),
      bossF2: renderMatrix(DRAGON_F2, DRAGON_PAL, 4),
      bossFlash: renderMatrix(DRAGON_F1, DRAGON_PAL, 4, true),
      minion: renderMatrix(MINION_WISP, DRAGON_PAL, 3),
      minionFlash: renderMatrix(MINION_WISP, DRAGON_PAL, 3, true),
    };
  } else {
    pack = {
      bossF1: renderMatrix(HUNTER_F1, HUNTER_PAL, 4),
      bossF2: renderMatrix(HUNTER_F2, HUNTER_PAL, 4),
      bossFlash: renderMatrix(HUNTER_F1, HUNTER_PAL, 4, true),
      minion: renderMatrix(MINION_HOUND, HUNTER_PAL, 3),
      minionFlash: renderMatrix(MINION_HOUND, HUNTER_PAL, 3, true),
    };
  }
  spriteCache.set(difficulty, pack);
  return pack;
}

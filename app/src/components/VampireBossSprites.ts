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
  | "star_singularity"
  | "napalm_field"
  | "alpha_pack"
  | "crimson_vortex"
  | "time_eclipse"
  | "phantom_army"
  | "shadow_storm"
  | "hyper_rail"
  | "thunder_cyclone"
  | "soul_shackle"
  | "tectonic_rift"
  | "tesla_orb"
  | "missile_barrage";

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
  {
    id: "napalm_field",
    name: "NAPALM-MINENFELD",
    pair: ["shock_mine", "flamethrower"],
    color: "#fb923c",
    desc: "Riesige Napalm-Minen explodieren in brennende Lava-Felder!",
  },
  {
    id: "alpha_pack",
    name: "ALPHA-RUDEL",
    pair: ["spirit_wolf", "turret"],
    color: "#67e8f9",
    desc: "Goldene Alpha-Wölfe & Schnellfeuer-Laser-Geschütze dominieren das Feld!",
  },
  {
    id: "crimson_vortex",
    name: "BLUT-WIRBEL",
    pair: ["axe_arc", "chakram"],
    color: "#f87171",
    desc: "Riesige Doppel-Äxte & 7-fach abprallende Blut-Chakrams!",
  },
  {
    id: "time_eclipse",
    name: "ZEIT-EKLIPSE",
    pair: ["clock_lancet", "pentagram"],
    color: "#7dd3fc",
    desc: "Pentagramm friert den Boss ein & lädt 30% schneller auf!",
  },
  {
    id: "phantom_army",
    name: "GEISTER-ARMEE",
    pair: ["shadow_clone", "spirit_wolf"],
    color: "#c084fc",
    desc: "2 leuchtende Pet-Klone mit Doppelfeuer & verstärkten Geister-Wölfen!",
  },
  {
    id: "shadow_storm",
    name: "SCHATTEN-STURM",
    pair: ["shuriken", "shadow_clone"],
    color: "#e2e8f0",
    desc: "5-fach goldene Shuriken-Salven von dir & deinen Schatten-Klonen!",
  },
  {
    id: "hyper_rail",
    name: "HYPER-RAILGUN",
    pair: ["railgun", "beam"],
    color: "#38bdf8",
    desc: "Doppelter Mega-Railgun-Strahl mit Ketten-Explosion bei Treffer!",
  },
  {
    id: "thunder_cyclone",
    name: "DONNER-ZYKLON",
    pair: ["tornado", "lightning"],
    color: "#5eead4",
    desc: "2 riesige Blitz-Tornados schießen permanent Blitze auf nahe Gegner!",
  },
  {
    id: "soul_shackle",
    name: "SEELEN-FESSEL",
    pair: ["chain_hook", "vampiric"],
    color: "#f43f5e",
    desc: "Blutrote Lebensraub-Kette fesselt bis zu 3 Gegner gleichzeitig!",
  },
  {
    id: "tectonic_rift",
    name: "TEKTONIK-RISS",
    pair: ["quake_stomp", "meteor"],
    color: "#f59e0b",
    desc: "Jedes Erdbeben lässt zusätzlich glühende Kometen einschlagen!",
  },
  {
    id: "tesla_orb",
    name: "TESLA-SPHÄRE",
    pair: ["ricochet_orb", "orbit"],
    color: "#818cf8",
    desc: "2 riesige abprallende Tesla-Kugeln mit doppelter Blitz-Reichweite!",
  },
  {
    id: "missile_barrage",
    name: "RAKETEN-SCHWARM",
    pair: ["homing_missiles", "drone"],
    color: "#f472b6",
    desc: "Deine Drohnen feuern zusätzlich zielsuchende Mini-Raketen!",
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

/** Alle Synergie-Kombos, an denen ein Upgrade beteiligt ist (inkl. Partner-ID) */
export function evolutionsForUpgrade(id: UpgradeId): { evo: EvolutionDef; partner: UpgradeId }[] {
  const out: { evo: EvolutionDef; partner: UpgradeId }[] = [];
  for (const ev of WEAPON_EVOLUTIONS) {
    if (ev.pair[0] === id) out.push({ evo: ev, partner: ev.pair[1] });
    else if (ev.pair[1] === id) out.push({ evo: ev, partner: ev.pair[0] });
  }
  return out;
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

const VACUUM_PAL: Record<string, string> = {
  ".": "",
  "k": "#090714",
  "d": "#991b1b", // Deep red body
  "r": "#ef4444", // Bright retro vacuum red
  "l": "#fca5a5", // Red highlight
  "s": "#94a3b8", // Steel hose / chrome
  "w": "#e2e8f0", // Bright chrome glint
  "g": "#334155", // Dark rubber / wheels
  "y": "#fde047", // Evil glowing eyes
  "c": "#38bdf8", // Suction spark
};

// 18x17 Giga-Staubsauger (boeser Retro-Bodenstaubsauger mit Schlauch, Saugduese & gluehenden Augen!)
const VACUUM_F1 = [
  "..........kkkkkk..",
  ".........ksswwssk.",
  "...kkkkkkks....ksk",
  "..krrllrrrk....ksk",
  ".krrrllrrrrk..kssk",
  "krrrkkykkykrkkssck",
  "krrrkkykkykrkkcswk",
  "krrrrrrrrrrrk.kssk",
  "kddrrrrrrrrddk.kk.",
  "kddrssssssrddk....",
  "kddrswwwwsrddk....",
  "kddrrrrrrrrddk....",
  ".kddddddddddk.....",
  "..kggkdddkggk.....",
  ".kgwgk...kgwgk....",
  ".kgggk...kgggk....",
  "..kkk.....kkk.....",
];

const VACUUM_F2 = [
  ".........kkkkkk...",
  "........ksswwssk..",
  "...kkkkkkks....ksk",
  "..krrllrrrk....ksk",
  ".krrrllrrrrk.kssck",
  "krrrkkykkykrkkcswk",
  "krrrkkykkykrkkssck",
  "krrrrrrrrrrrk.kkk.",
  "kddrrrrrrrrddk....",
  "kddrswwwwsrddk....",
  "kddrssssssrddk....",
  "kddrrrrrrrrddk....",
  ".kddddddddddk.....",
  "..kggkdddkggk.....",
  ".kgggk...kgggk....",
  ".kgwgk...kgwgk....",
  "..kkk.....kkk.....",
];

const DOCTOR_PAL: Record<string, string> = {
  ".": "",
  "k": "#090714",
  "w": "#f8fafc", // White lab coat
  "s": "#cbd5e1", // Coat shadow / head mirror
  "t": "#0d9488", // Teal medical scrubs
  "m": "#2dd4bf", // Bright mint syringe serum
  "g": "#5eead4", // Serum glow
  "p": "#fde68a", // Skin / face
  "r": "#ef4444", // Red cross / pill half
  "c": "#38bdf8", // Spooky cyan glasses/eyes
};

// 18x17 Dr. Pieks (Grusel-Tierarzt mit Stirnspiegel, Arztkittel & riesiger Spritze!)
const DOCTOR_F1 = [
  "......kkkkkk......",
  ".....ksswwssk.....",
  "....ksswrrwssk....",
  "....kppppppppk....",
  "....kpckppckpk....",
  "....kppppppppk....",
  ".....kppkkppk.....",
  "...kkkttttttkkk...",
  "..kwwkttmmttkwwk..",
  ".kwwwkttttttkwwwk.",
  "kwwwskttmmttkswwwk",
  "ksswkttttttttkwssk",
  ".kkk.kwwwwwwk.kkk.",
  "....kwwwkkwwwk.kmg",
  "....kwwk..kwwkkmmk",
  "....kttk..kttkss..",
  "....kkkk..kkkk....",
];

const DOCTOR_F2 = [
  "......kkkkkk......",
  ".....ksswwssk.....",
  "....ksswrrwssk....",
  "....kppppppppk....",
  "....kpcgppcgpk....",
  "....kppppppppk....",
  ".....kppkkppk.....",
  "...kkkttttttkkk...",
  ".kwwwkttmmttkwwwk.",
  "kwwwskttttttkswwwk",
  "ksswktttmmtttkwssk",
  ".kkk.kttttttk.kkk.",
  "....kwwwwwwwwk.kmg",
  "....kwwwkkwwwkkmmk",
  "....kwwk..kwwkss..",
  "....kttk..kttk....",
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

// 8x7 Staub-Fluse (Dust Bunny mit gluehenden roten Augen)
const MINION_DUST = [
  "..kkkk..",
  ".kssssk.",
  "ksrksrsk",
  "kssssssk",
  "kgssssgk",
  ".kggggk.",
  "..kkkk..",
];

// 8x6 Pillen-Drohne (zweifarbige Kapsel)
const MINION_PILL = [
  "..kkkk..",
  ".krrwwk.",
  "krrkkwwk",
  "krrrwwwk",
  ".krrwwk.",
  "..kkkk..",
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
  "f": "#94a3b8", // Bright wolf/hound fur (high contrast vs dark arena)
  "l": "#f8fafc", // White fangs & belly highlight
  "r": "#ef4444", // Red spiked hound collar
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

// 13x10 Jagdhund des Tierfaengers (helles Wolfsfell, spitze Ohren, rotes Halsband, gelbes Auge)
const MINION_HOUND = [
  "........kk.k.",
  "k......kffkk.",
  ".kk...kffyffk",
  "..k..kkfffflk",
  "..kkkkfrrffkk",
  "..kfffkrafkk.",
  "..kffllfffk..",
  "..kfk..kkfk..",
  ".kfk....kfk..",
  ".kk......kk..",
];


// === ENDLOS-BOSSE 4-7 (18x17, zweites Frame = um 1 Pixel gewippt) ===

// Gift-Krake (Endlos-Boss 4)
const KRAKEN_PAL: Record<string, string> = {".": "", "k": "#090714", "d": "#4c1d95", "p": "#7c3aed", "l": "#c4b5fd", "w": "#ffffff", "y": "#a3e635", "r": "#f43f5e", "g": "#22c55e"};
const KRAKEN_F1 = [
  "......kkkkkk......",
  "....kkpppppppkk...",
  "...kpplllllpppk...",
  "..kpplllllllpppk..",
  "..kppwwkppwwkppk..",
  "..kppwykppwykppk..",
  "..kpppkkppkkpppk..",
  "..kdpppprrpppppk..",
  "...kdpppppppppk...",
  "..kpkdppppppdkpk..",
  ".kpk.kpkppkpk.kpk.",
  ".kpk.kpk.kpk..kpk.",
  "kpk..kpk.kpk...kpk",
  "kgk..kgk.kgk...kgk",
  ".k....k...k.....k.",
  "..................",
  "..................",
];
const MINION_KRAKEN = [
  "..kkkk..",
  ".kpppplk",
  "kpwkpwpk",
  "kppppppk",
  "kpk.kpk.",
  "k...k...",
];

// Robo-Maeher (Endlos-Boss 5)
const MOWER_PAL: Record<string, string> = {".": "", "k": "#090714", "r": "#dc2626", "d": "#7f1d1d", "l": "#fca5a5", "s": "#94a3b8", "w": "#e2e8f0", "g": "#22c55e", "y": "#facc15", "b": "#1e293b"};
const MOWER_F1 = [
  "........kk........",
  ".......kyyk.......",
  "....kkkkkkkkkk....",
  "...ksswwssssswsk..",
  "...kswkyykyykwsk..",
  "...ksskkkkkkkssk..",
  "..krrrrrrrrrrrrrk.",
  ".krrllrrrrrrllrrrk",
  ".krrrrddddddrrrrrk",
  ".kdrrrrrrrrrrrrdk.",
  "..kddddddddddddk..",
  ".kbbk.kssssk.kbbk.",
  "kbssbkkwwwwkkbssbk",
  "kbssbk.kkkk.kbssbk",
  ".kbbk..gggg..kbbk.",
  "..kk..gg..gg..kk..",
  "..................",
];
const MINION_MOWER = [
  "..kkkk..",
  ".kssssk.",
  "ksykyksk",
  "kssssssk",
  ".kbkkbk.",
  "..k..k..",
];

// Eis-Yeti (Endlos-Boss 6)
const YETI_PAL: Record<string, string> = {".": "", "k": "#090714", "w": "#f8fafc", "l": "#cbd5e1", "b": "#60a5fa", "r": "#ef4444", "c": "#7dd3fc"};
const YETI_F1 = [
  ".....kkkkkkkk.....",
  "....kwwwwwwwwk....",
  "...kwwwllllwwwk...",
  "..kwwlbbbbbblwwk..",
  "..kwlbwkbbwkblwk..",
  "..kwlbbbbbbbblwk..",
  "..kwlbbrrrrbbblwk.",
  ".kwwlbbwrrwbbblwwk",
  "kwwwllbbbbbbllwwwk",
  "kwlwwwllllllwwwlwk",
  "kwlwwwwwwwwwwwwlwk",
  ".kclwwwwwwwwwwlck.",
  "..kcwwwlllllwwck..",
  "...kwwwk..kwwwk...",
  "...kcclk..klcck...",
  "....kkk....kkk....",
  "..................",
];
const MINION_YETI = [
  "..kkkk..",
  ".kwwwwk.",
  "kwlwwlwk",
  "kwwwwwwk",
  ".kccwck.",
  "..kkkk..",
];

// Kristall-Drache (Endlos-Boss 7)
const DRAGON_PAL: Record<string, string> = {".": "", "k": "#090714", "t": "#14b8a6", "d": "#0f766e", "p": "#f472b6", "l": "#99f6e4", "y": "#fde047", "w": "#ffffff", "r": "#be185d"};
const DRAGON_F1 = [
  "..kk..........kk..",
  ".kppk........kppk.",
  ".kptpk..kk..kptpk.",
  "..ktttkkttkkttk...",
  "...kttllttttttk...",
  "..kttywkttywkttk..",
  "..kttkkttttkkttk..",
  ".kpttttrrrrttttpk.",
  "kpptttttttttttttpk",
  "kpkttllllllllttkpk",
  "kk.kttllllllttk.kk",
  "...kttttttttttk...",
  "..kdtttdkkdtttdk..",
  "..kdddk....kdddk..",
  "..kwkwk....kwkwk..",
  "...kkk......kkk...",
  "..................",
];
const MINION_DRAGON = [
  "...kk...",
  "..kppk..",
  ".kpttpk.",
  "kptyytpk",
  ".kpttpk.",
  "..kkkk..",
];

// Magma-Golem (Endlos-Boss 8)
const MAGMA_PAL: Record<string, string> = {".": "", "k": "#090714", "d": "#292524", "s": "#57534e", "l": "#78716c", "o": "#f97316", "r": "#ef4444", "y": "#fde047", "w": "#ffffff"};
const MAGMA_F1 = [
  "....kk..kk..kk....",
  "...koykkoykkoyk...",
  "...krrkkrrkkrrk...",
  "..kkddddddddddkk..",
  ".kddssllssllssddk.",
  ".kdsddooyyooddsdk.",
  ".kdsdkywddwykdsdk.",
  ".kdsddooyyooddsdk.",
  "kkddddsroorsddddkk",
  "kdsdskdroordksdsdk",
  "kdsdsksroorsksdsdk",
  ".kddskdsoosdksddk.",
  "..kkskddooddkskk..",
  "....kdddssdddk....",
  "...kdddk..kdddk...",
  "...koook..koook...",
  "....kkk....kkk....",
];
const MINION_MAGMA = [
  "..k..k..",
  ".koyyok.",
  "koryyrok",
  "krwrrwrk",
  ".krrrrk.",
  "..kkkk..",
];

// Cyber-Spinne (Endlos-Boss 9)
const SPIDER_PAL: Record<string, string> = {".": "", "k": "#090714", "b": "#0f172a", "s": "#334155", "c": "#22d3ee", "m": "#e879f9", "w": "#ffffff", "d": "#1e293b"};
const SPIDER_F1 = [
  "k................k",
  ".kck...kkkk...kck.",
  "..kskkkbbbbkkksk..",
  "k..kbssbbbbssbk..k",
  ".kckbsscmmcssbkck.",
  "..ksbscmwwmcsbsk..",
  "...kbssmmmmssbk...",
  "kk.kbbccbbccbbk.kk",
  ".kckbbbbccbbbbkck.",
  "..ksbbssssssbbsk..",
  ".ksk.kbbccbbk.ksk.",
  "kck..kbsbbsbk..kck",
  "k....kck..kck....k",
  "....ksk....ksk....",
  "...kck......kck...",
  "...k..........k...",
  "..................",
];
const MINION_SPIDER = [
  "k..kk..k",
  ".kbbcbk.",
  "kbcmwcbk",
  ".kbbbbk.",
  "k.k..k.k",
  "........",
];

// Zeit-Pharao (Endlos-Boss 10)
const PHARAOH_PAL: Record<string, string> = {".": "", "k": "#090714", "g": "#f59e0b", "y": "#fde047", "b": "#1d4ed8", "c": "#38bdf8", "s": "#fef3c7", "d": "#92400e", "w": "#ffffff"};
const PHARAOH_F1 = [
  ".......kkkk.......",
  "......kgyygk......",
  "....kkkggggkkk....",
  "...kggbbggbbggk...",
  "..kggbggyyggbggk..",
  "..kgbggssssggbgk..",
  "..kgbgscwwcsgbgk..",
  "..kggbssssssbggk..",
  "..kggbgsddsgbggk..",
  "...kggbsddsbggk...",
  "..kssgggyygggssk..",
  ".kssskgbbbbgksssk.",
  ".kssskgyccygksssk.",
  "..kkk.kgbbgk.kkk..",
  "......kgssgk......",
  ".....kggkkggk.....",
  ".....kkk..kkk.....",
];
const MINION_PHARAOH = [
  "..kkkk..",
  ".kggggk.",
  "kgcyycgk",
  "kggggggk",
  ".kgkkgk.",
  "..k..k..",
];

// Kosmos-Auge (Endlos-Boss 11)
const COSMOS_PAL: Record<string, string> = {".": "", "k": "#090714", "v": "#4c1d95", "p": "#a855f7", "c": "#38bdf8", "y": "#fde047", "w": "#ffffff", "m": "#f43f5e"};
const COSMOS_F1 = [
  "......kkkkkk......",
  "....kkvvppvvkk....",
  "..kkvppwwwwppvkk..",
  ".kvppwwccccwwppvk.",
  "kvppwccmmmmccwppvk",
  "kvpwccmmyymmccwpvk",
  "kvpwcmmywwymmcmwvk",
  "kvpwccmmyymmccwpvk",
  "kvppwccmmmmccwppvk",
  ".kvppwwccccwwppvk.",
  "..kkvppwwwwppvkk..",
  "....kkvvppvvkk....",
  "..kky..kkkk..ykk..",
  ".kyk..kppppk..kyk.",
  "..k...kcccck...k..",
  ".......kkkk.......",
  "..................",
];
const MINION_COSMOS = [
  "...kk...",
  "..kyyk..",
  ".kpyypk.",
  "kpcyycpk",
  ".kppppk.",
  "..kkkk..",
];

/** Zweites Animations-Frame: alles eine Zeile tiefer (Wippen) */
const bob = (rows: string[]) => [".".repeat(rows[0].length), ...rows.slice(0, -1)];

const ENDLESS_SKINS: Record<number, { f1: string[]; minion: string[]; pal: Record<string, string> }> = {
  4: { f1: KRAKEN_F1, minion: MINION_KRAKEN, pal: KRAKEN_PAL },
  5: { f1: MOWER_F1, minion: MINION_MOWER, pal: MOWER_PAL },
  6: { f1: YETI_F1, minion: MINION_YETI, pal: YETI_PAL },
  7: { f1: DRAGON_F1, minion: MINION_DRAGON, pal: DRAGON_PAL },
  8: { f1: MAGMA_F1, minion: MINION_MAGMA, pal: MAGMA_PAL },
  9: { f1: SPIDER_F1, minion: MINION_SPIDER, pal: SPIDER_PAL },
  10: { f1: PHARAOH_F1, minion: MINION_PHARAOH, pal: PHARAOH_PAL },
  11: { f1: COSMOS_F1, minion: MINION_COSMOS, pal: COSMOS_PAL },
};

function renderMatrix(rows: string[], pal: Record<string, string>, scale: number, tintColor?: string): HTMLCanvasElement {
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
      ctx.fillStyle = tintColor ?? col;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  return c;
}

/** Endlos-Varianten: Farbfilter fuer das Boss-Sprite (Index = endlessVariant, 0 = Original) */
export const VARIANT_FILTERS = [
  "none",
  "hue-rotate(160deg) saturate(1.4)",
  "hue-rotate(300deg) saturate(1.6) brightness(1.1)",
  "invert(0.85) hue-rotate(180deg)",
] as const;

export type BossSpritePack = {
  bossF1: HTMLCanvasElement;
  bossF2: HTMLCanvasElement;
  bossFlash: HTMLCanvasElement;
  bossHurt: HTMLCanvasElement;
  minion: HTMLCanvasElement;
  minionFlash: HTMLCanvasElement;
};

const spriteCache = new Map<string, BossSpritePack>();

function applyCanvasFilter(src: HTMLCanvasElement, filter: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.filter = filter;
  ctx.drawImage(src, 0, 0);
  ctx.filter = "none";
  return c;
}

/** skin: 0-3 Kampagnen-Bosse (= BossDifficulty), 4-7 Endlos-Bosse; variant: 0-3 (vor-gefiltert gecacht) */
export function getBossSprites(skin: BossDifficulty | number, variant = 0): BossSpritePack {
  const key = `${skin}:${variant}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const difficulty = skin;
  let pack: BossSpritePack;
  if (variant > 0) {
    const base = getBossSprites(skin, 0);
    const filter = VARIANT_FILTERS[variant] ?? "none";
    pack =
      filter === "none"
        ? base
        : {
            ...base,
            bossF1: applyCanvasFilter(base.bossF1, filter),
            bossF2: applyCanvasFilter(base.bossF2, filter),
          };
    spriteCache.set(key, pack);
    return pack;
  }

  const extra = ENDLESS_SKINS[skin];
  if (extra) {
    pack = {
      bossF1: renderMatrix(extra.f1, extra.pal, 4),
      bossF2: renderMatrix(bob(extra.f1), extra.pal, 4),
      bossFlash: renderMatrix(extra.f1, extra.pal, 4, "#ffffff"),
      bossHurt: renderMatrix(extra.f1, extra.pal, 4, "#ef4444"),
      minion: renderMatrix(extra.minion, extra.pal, 3),
      minionFlash: renderMatrix(extra.minion, extra.pal, 3, "#ffffff"),
    };
  } else if (difficulty === 0) {
    pack = {
      bossF1: renderMatrix(SLIME_F1, SLIME_PAL, 4),
      bossF2: renderMatrix(SLIME_F2, SLIME_PAL, 4),
      bossFlash: renderMatrix(SLIME_F1, SLIME_PAL, 4, "#ffffff"),
      bossHurt: renderMatrix(SLIME_F1, SLIME_PAL, 4, "#ef4444"),
      minion: renderMatrix(MINION_SLIME, SLIME_PAL, 3),
      minionFlash: renderMatrix(MINION_SLIME, SLIME_PAL, 3, "#ffffff"),
    };
  } else if (difficulty === 1) {
    pack = {
      bossF1: renderMatrix(VACUUM_F1, VACUUM_PAL, 4),
      bossF2: renderMatrix(VACUUM_F2, VACUUM_PAL, 4),
      bossFlash: renderMatrix(VACUUM_F1, VACUUM_PAL, 4, "#ffffff"),
      bossHurt: renderMatrix(VACUUM_F1, VACUUM_PAL, 4, "#ef4444"),
      minion: renderMatrix(MINION_DUST, VACUUM_PAL, 3),
      minionFlash: renderMatrix(MINION_DUST, VACUUM_PAL, 3, "#ffffff"),
    };
  } else if (difficulty === 2) {
    pack = {
      bossF1: renderMatrix(DOCTOR_F1, DOCTOR_PAL, 4),
      bossF2: renderMatrix(DOCTOR_F2, DOCTOR_PAL, 4),
      bossFlash: renderMatrix(DOCTOR_F1, DOCTOR_PAL, 4, "#ffffff"),
      bossHurt: renderMatrix(DOCTOR_F1, DOCTOR_PAL, 4, "#ef4444"),
      minion: renderMatrix(MINION_PILL, DOCTOR_PAL, 3),
      minionFlash: renderMatrix(MINION_PILL, DOCTOR_PAL, 3, "#ffffff"),
    };
  } else {
    pack = {
      bossF1: renderMatrix(HUNTER_F1, HUNTER_PAL, 4),
      bossF2: renderMatrix(HUNTER_F2, HUNTER_PAL, 4),
      bossFlash: renderMatrix(HUNTER_F1, HUNTER_PAL, 4, "#ffffff"),
      bossHurt: renderMatrix(HUNTER_F1, HUNTER_PAL, 4, "#ef4444"),
      minion: renderMatrix(MINION_HOUND, HUNTER_PAL, 3),
      minionFlash: renderMatrix(MINION_HOUND, HUNTER_PAL, 3, "#ffffff"),
    };
  }
  spriteCache.set(key, pack);
  return pack;
}

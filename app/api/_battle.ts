// Echtzeit Top-Down Boss-Arena (Vampire-Survivors-Style) — gemeinsame Specs fuer Client & Server-Verifikation.

export type StatIdx = 0 | 1 | 2 | 3; // 0=STR, 1=AGI, 2=INT, 3=VIT

export type BossDifficulty = 0 | 1 | 2 | 3;

export type BossSpec = {
  difficulty: BossDifficulty;
  id: "slime" | "vacuum" | "doctor" | "hunter";
  name: string;
  desc: string;
  attacks: string;
  feeEth: string;
  baseHp: number;
  mobWaveCount: number; // Anzahl Mob-Gegner vor dem Boss-Auftritt
  baseWinXp: number;
  loseXp: number;
  minWinMs: number; // Anti-Cheat Mindestdauer fuer einen plausiblen Sieg
};

export const BOSSES: readonly BossSpec[] = [
  {
    difficulty: 0,
    id: "slime",
    name: "Wald-Schleim",
    desc: "Spalt-Schleime, Gift-Pfützen, Hüpf-Bälle & Schleim-Beben",
    attacks: "Spalt-Schleime · Gift-Pfützen · Hüpf-Bälle · Sprung-Beben",
    feeEth: "0.000005",
    baseHp: 6400,
    mobWaveCount: 30,
    baseWinXp: 100,
    loseXp: 35,
    minWinMs: 18000,
  },
  {
    difficulty: 1,
    id: "vacuum",
    name: "Giga-Staubsauger",
    desc: "Der Erzfeind jedes Haustiers: Saug-Sog, Staub-Mauer, Kabel-Laser & Staub-Flusen!",
    attacks: "Kabel-Laser · Staub-Mauer · Staub-Bälle · Saug-Sog",
    feeEth: "0.00001",
    baseHp: 10200,
    mobWaveCount: 38,
    baseWinXp: 150,
    loseXp: 55,
    minWinMs: 24000,
  },
  {
    difficulty: 2,
    id: "doctor",
    name: "Dr. Pieks",
    desc: "Grusel-Tierarzt mit Spritzen-Sturzflug, Medizin-Nebel, Pillen-Schwarm & Spritzen-Hagel!",
    attacks: "Spritzen-Sturzflug · Medizin-Nebel · Pillen-Schwarm · Spritzen-Hagel",
    feeEth: "0.00002",
    baseHp: 15200,
    mobWaveCount: 48,
    baseWinXp: 205,
    loseXp: 75,
    minWinMs: 30000,
  },
  {
    difficulty: 3,
    id: "hunter",
    name: "Schatten-Jäger",
    desc: "ALPTRAUM-BOSS: Meister-Tierfänger mit Schrotflinte, Bärenfallen, Rauchbombe, Fangnetz & bis zu 300 XP!",
    attacks: "Schrotflinte · Bärenfallen · Rauchbombe · Fangnetz · Jagd-Pfeile · Bola-Wirbel",
    feeEth: "0.00002",
    baseHp: 21500,
    mobWaveCount: 62,
    baseWinXp: 260,
    loseXp: 100,
    minWinMs: 36000,
  },
];

export type UpgradeId =
  | "multishot"
  | "firerate"
  | "orbit"
  | "lightning"
  | "nova"
  | "vampiric"
  | "boots"
  | "shield_heal"
  | "boomerang"
  | "frost_lance"
  | "meteor"
  | "whip"
  | "garlic"
  | "beam"
  | "drone"
  | "poison_flask"
  | "sawblade"
  | "homing_missiles"
  | "black_hole"
  | "holy_rain"
  | "shock_mine"
  | "flamethrower"
  | "spirit_wolf"
  | "turret"
  | "axe_arc"
  | "chakram"
  | "shadow_clone"
  | "clock_lancet"
  | "pentagram"
  | "shuriken"
  | "railgun"
  | "tornado"
  | "chain_hook"
  | "quake_stomp"
  | "ricochet_orb";

export type UpgradeDef = {
  id: UpgradeId;
  name: string;
  icon: "sword" | "bolt" | "star" | "flame" | "heart" | "shield" | "wing" | "crown";
  color: string;
  desc: string;
  maxStacks: number;
};

export const ARENA_UPGRADES: readonly UpgradeDef[] = [
  {
    id: "multishot",
    name: "Fächer-Schuss",
    icon: "sword",
    color: "#f87171",
    desc: "+1 Extra-Projektil pro Salve!",
    maxStacks: 3,
  },
  {
    id: "firerate",
    name: "Schnellfeuer",
    icon: "bolt",
    color: "#fde047",
    desc: "+28% höhere Schuss-Geschwindigkeit!",
    maxStacks: 3,
  },
  {
    id: "orbit",
    name: "Kreisende Klingen",
    icon: "star",
    color: "#38bdf8",
    desc: "Beschwört +2 rotierende Klingen um dein Pet!",
    maxStacks: 3,
  },
  {
    id: "lightning",
    name: "Ketten-Blitz",
    icon: "bolt",
    color: "#c084fc",
    desc: "Schlägt alle 2.4s automatisch in Boss & Minions ein!",
    maxStacks: 3,
  },
  {
    id: "nova",
    name: "Feuer-Nova",
    icon: "flame",
    color: "#fb923c",
    desc: "Entfesselt alle 3.4s eine Feuer-Ringwelle um dich!",
    maxStacks: 3,
  },
  {
    id: "vampiric",
    name: "Vampir-Kraft",
    icon: "crown",
    color: "#f43f5e",
    desc: "+28% Schaden & XP-Gems heilen +3 HP!",
    maxStacks: 3,
  },
  {
    id: "boots",
    name: "Turbo-Stiefel",
    icon: "wing",
    color: "#4ade80",
    desc: "+20% Lauf-Tempo & −25% Dash-Abklingzeit!",
    maxStacks: 2,
  },
  {
    id: "shield_heal",
    name: "Heil-Schub & Schild",
    icon: "shield",
    color: "#60a5fa",
    desc: "Heilt sofort +35% HP & gibt +1 Gratis-Schutzschild!",
    maxStacks: 3,
  },
  {
    id: "boomerang",
    name: "Heiliges Kreuz",
    icon: "star",
    color: "#fde047",
    desc: "Wirft rotierende Bumerang-Kreuze, die doppelt treffen!",
    maxStacks: 3,
  },
  {
    id: "whip",
    name: "Vampir-Peitsche",
    icon: "sword",
    color: "#e879f9",
    desc: "Peitscht links & rechts mit breiten Lichtbögen!",
    maxStacks: 3,
  },
  {
    id: "frost_lance",
    name: "Eis-Speer",
    icon: "bolt",
    color: "#38bdf8",
    desc: "Durchschlagender Frost-Speer verlangsamt den Boss!",
    maxStacks: 3,
  },
  {
    id: "meteor",
    name: "Kometen-Regen",
    icon: "flame",
    color: "#f97316",
    desc: "Lässt Kometen krachen & hinterlässt brennende Lava!",
    maxStacks: 3,
  },
  {
    id: "garlic",
    name: "Heilige Aura",
    icon: "heart",
    color: "#86efac",
    desc: "Pulsierende Energie-Aura verbrennt alle nahen Gegner!",
    maxStacks: 3,
  },
  {
    id: "beam",
    name: "Sonnen-Laser",
    icon: "bolt",
    color: "#2dd4bf",
    desc: "Feuert alle 2.7s einen breiten durchschlagenden Laser!",
    maxStacks: 3,
  },
  {
    id: "drone",
    name: "Kampf-Drohne",
    icon: "star",
    color: "#facc15",
    desc: "Beschwört schwebende Begleiter-Drohnen mit Auto-Feuer!",
    maxStacks: 3,
  },
  {
    id: "poison_flask",
    name: "Gift-Kolben",
    icon: "flame",
    color: "#a3e635",
    desc: "Wirft Säure-Flaschen, die riesige Gift-Wolken bilden!",
    maxStacks: 3,
  },
  {
    id: "sawblade",
    name: "Sägeblatt",
    icon: "star",
    color: "#94a3b8",
    desc: "Abprallende Metall-Sägeblätter schneiden durch alle Gegner!",
    maxStacks: 3,
  },
  {
    id: "homing_missiles",
    name: "Seelen-Raketen",
    icon: "flame",
    color: "#f472b6",
    desc: "Zielsuchende Energie-Raketen jagen automatisch Boss & Mobs!",
    maxStacks: 3,
  },
  {
    id: "black_hole",
    name: "Schatten-Strudel",
    icon: "crown",
    color: "#a855f7",
    desc: "Beschwört ein Schwarzes Loch, das Mobs ansaugt & zerquetscht!",
    maxStacks: 3,
  },
  {
    id: "holy_rain",
    name: "Sternen-Hagel",
    icon: "star",
    color: "#fde047",
    desc: "Lässt goldene Sternschnuppen direkt auf Gegner krachen!",
    maxStacks: 3,
  },
  {
    id: "shock_mine",
    name: "Schock-Mine",
    icon: "bolt",
    color: "#38bdf8",
    desc: "Legt beim Laufen Elektro-Minen, die bei Gegner-Kontakt explodieren!",
    maxStacks: 3,
  },
  {
    id: "flamethrower",
    name: "Flammenwerfer",
    icon: "flame",
    color: "#fb923c",
    desc: "Sprüht einen extrem heißen Feuerkegel in Richtung nächstes Ziel!",
    maxStacks: 3,
  },
  {
    id: "spirit_wolf",
    name: "Geister-Wölfe",
    icon: "wing",
    color: "#67e8f9",
    desc: "Beschwört Geister-Begleiter, die selbstständig Gegner anspringen!",
    maxStacks: 3,
  },
  {
    id: "turret",
    name: "Kristall-Geschütz",
    icon: "shield",
    color: "#c084fc",
    desc: "Stellt kleine Auto-Türme auf, die eigenständig auf Boss & Mobs feuern!",
    maxStacks: 3,
  },
  {
    id: "axe_arc",
    name: "Wurf-Axt",
    icon: "sword",
    color: "#f87171",
    desc: "Wirft schwere Äxte im hohen Bogen durch ganze Mob-Horden!",
    maxStacks: 3,
  },
  {
    id: "chakram",
    name: "Ketten-Chakram",
    icon: "star",
    color: "#fde047",
    desc: "Glühende Wurfscheibe prallt automatisch von Gegner zu Gegner ab!",
    maxStacks: 3,
  },
  {
    id: "shadow_clone",
    name: "Schatten-Klon",
    icon: "wing",
    color: "#c084fc",
    desc: "Ein leuchtender Geist-Klon deines Pets folgt dir & feuert mit!",
    maxStacks: 3,
  },
  {
    id: "clock_lancet",
    name: "Eis-Uhr",
    icon: "bolt",
    color: "#7dd3fc",
    desc: "Rotierender Eisstrahl friert Mobs komplett ein & bremst den Boss!",
    maxStacks: 3,
  },
  {
    id: "pentagram",
    name: "Heiliges Pentagramm",
    icon: "crown",
    color: "#f43f5e",
    desc: "Löscht alle ~15s alle Mobs & Boss-Projektile in XP-Gems aus!",
    maxStacks: 3,
  },
  {
    id: "shuriken",
    name: "Schatten-Shuriken",
    icon: "star",
    color: "#e2e8f0",
    desc: "Wirft blitzschnelle 3-fach Ninja-Sterne, die Gegner durchschlagen!",
    maxStacks: 3,
  },
  {
    id: "railgun",
    name: "Railgun-Schuss",
    icon: "bolt",
    color: "#38bdf8",
    desc: "Durchbohrt die ganze Arena mit einem ultra-starken Crit-Strahl!",
    maxStacks: 3,
  },
  {
    id: "tornado",
    name: "Wirbelsturm",
    icon: "wing",
    color: "#5eead4",
    desc: "Beschwört wandernde Tornados, die Mobs ansaugen & zerwirbeln!",
    maxStacks: 3,
  },
  {
    id: "chain_hook",
    name: "Seelen-Kette",
    icon: "sword",
    color: "#f472b6",
    desc: "Verbindet dich mit dem nächsten Gegner & jagt Schockwellen durch die Kette!",
    maxStacks: 3,
  },
  {
    id: "quake_stomp",
    name: "Erdbeben-Stampfer",
    icon: "flame",
    color: "#f59e0b",
    desc: "Löst 3 gestaffelte Erdbeben-Ringe aus, die Gegner bremsen & zerschmettern!",
    maxStacks: 3,
  },
  {
    id: "ricochet_orb",
    name: "Plasma-Kugel",
    icon: "crown",
    color: "#818cf8",
    desc: "Große abprallende Energie-Kugel zapt permanent alle nahen Gegner!",
    maxStacks: 3,
  },
];

export type ArenaFinishPayload = {
  won: boolean;
  elapsedMs: number;
  petHpLeft: number;
  bossHpLeft: number;
  levelReached: number;
  upgradesPicked: UpgradeId[];
  dmgDealt: number;
  kills: number;
  /** Endlos-Modus: erreichte Welle (1 = erster Boss noch nicht besiegt) */
  wave?: number;
};

export type ArenaSummary = {
  won: boolean;
  petHp: number;
  petMaxHp: number;
  bossHp: number;
  bossMaxHp: number;
  elapsedMs: number;
  levelReached: number;
  upgradesPicked: UpgradeId[];
  dmgDealt: number;
  kills: number;
  xp: number;
  focusStat: StatIdx;
  wave?: number;
};

// ------------------------------------------------------------------ Endlos-Modus
// Mob-Wellen ohne Ende, nach jeder Welle ein Boss. Bosse kommen reihum, nach allen 4 als staerkere Varianten zurueck.
// Jede Welle wird schwerer (Boss-HP, Mob-HP/Tempo/Schaden, Anzahl Mobs).
export const ENDLESS = {
  /** Anzahl Varianten-Runden mit eigenem Namen/Farbe (danach wiederholt sich die letzte) */
  variants: 4,
  /** Mindestdauer pro abgeschlossener Welle (Anti-Cheat fuer die Rangliste) */
  minMsPerWave: 40_000,
  /** Gebuehrenstufe fuer die XP-Belohnung (PetProgression.battleFee) */
  feeTier: 1 as BossDifficulty,
  maxXp: 300,
};

/**
 * Boss-Aussehen ("Skin") pro Welle:
 * 0-3 Kampagnen-Bosse, 4-7 Endlos-Bosse (Gift-Krake, Robo-Maeher, Eis-Yeti, Kristall-Drache),
 * 8-11 Spezial-Endlos-Bosse (Magma-Golem, Cyber-Spinne, Zeit-Pharao, Kosmos-Auge) mit eigenen Faehigkeiten & Arenen.
 */
export const SKIN_BEHAVIOR: readonly (readonly BossDifficulty[])[] = [
  [0],
  [1],
  [2],
  [3],
  [0, 2],
  [1, 3],
  [0, 3],
  [2, 3],
  [2], // 8: Magma-Golem (eigene Faehigkeiten)
  [2], // 9: Cyber-Spinne (eigene Faehigkeiten)
  [3], // 10: Zeit-Pharao (eigene Faehigkeiten)
  [3], // 11: Kosmos-Auge (eigene Faehigkeiten)
];
export const endlessSkin = (wave: number) => (wave - 1) % SKIN_BEHAVIOR.length;
/** Start-Verhalten (= Boss-Typ fuer HP, Groesse, Mobs) des Bosses der Welle */
export const endlessBoss = (wave: number): BossDifficulty => {
  const b = SKIN_BEHAVIOR[endlessSkin(wave)];
  return b[b.length - 1]; // staerkeres der beiden Vorbilder
};
/** Varianten-Runde der Welle: 0 = Original, 1.. = Variante (Farbe/Name), gedeckelt */
export const endlessVariant = (wave: number) => Math.min(ENDLESS.variants - 1, Math.floor((wave - 1) / SKIN_BEHAVIOR.length));
/** Staerke-Faktor der Welle (1.0 in Welle 1) fuer Boss-HP — waechst moderat mit Spieler-Upgrades mit */
export const endlessBossScale = (wave: number) => Math.pow(1.26, Math.max(0, wave - 1));
/** Staerke-Faktor fuer Mob-HP pro Welle (1.0 in Welle 1) */
export const endlessMobScale = (wave: number) => Math.pow(1.19, Math.max(0, wave - 1));

/** XP fuer einen Endlos-Lauf: waechst mit der erreichten Welle */
export function endlessXp(wave: number, kills: number): number {
  return Math.min(ENDLESS.maxXp, 30 + (wave - 1) * 30 + Math.min(60, Math.floor(kills / 10)));
}

/** Ranglisten-Wert: Welle zuerst, Kills als Gleichstand-Entscheid */
export const endlessScore = (wave: number, kills: number) => wave * 10_000 + Math.min(9_999, kills);
export const endlessScoreParts = (score: number) => ({ wave: Math.floor(score / 10_000), kills: score % 10_000 });

export function avgPetStat(petStats: readonly [number, number, number, number]): number {
  return (petStats[0] + petStats[1] + petStats[2] + petStats[3]) / 4;
}

export function petMaxHpFor(petStats: readonly [number, number, number, number]): number {
  return 100 + Math.min(110, Math.round(petStats[3] * 1.1));
}

export function bossMaxHpFor(difficulty: BossDifficulty, petStats: readonly [number, number, number, number]): number {
  const base = BOSSES[difficulty].baseHp;
  const avg = avgPetStat(petStats);
  const scale = difficulty === 0 ? 18 : difficulty === 1 ? 38 : difficulty === 2 ? 62 : 95;
  return base + Math.round(avg * scale);
}

export function computeArenaSummary(
  difficulty: BossDifficulty,
  petStats: readonly [number, number, number, number],
  payload: ArenaFinishPayload,
): ArenaSummary {
  const boss = BOSSES[difficulty];
  const petMaxHp = petMaxHpFor(petStats);
  const bossMaxHp = bossMaxHpFor(difficulty, petStats);
  const won = !!payload.won;
  const petHp = won ? Math.max(1, Math.min(petMaxHp, Math.round(payload.petHpLeft))) : 0;
  const bossHp = won ? 0 : Math.max(1, Math.min(bossMaxHp, Math.round(payload.bossHpLeft)));

  const hpBonus = won ? Math.round((petHp / petMaxHp) * (20 + difficulty * 8)) : 0;
  const xp = Math.min(300, won ? boss.baseWinXp + hpBonus : boss.loseXp);

  // Focus-Stat aus gewaehlten Upgrades ableiten
  const statVotes: [number, number, number, number] = [0, 0, 0, 0];
  for (const u of payload.upgradesPicked ?? []) {
    if (u === "multishot" || u === "vampiric" || u === "whip" || u === "sawblade" || u === "axe_arc" || u === "flamethrower" || u === "quake_stomp" || u === "chain_hook") statVotes[0]++;
    else if (u === "firerate" || u === "boots" || u === "boomerang" || u === "drone" || u === "homing_missiles" || u === "chakram" || u === "spirit_wolf" || u === "shadow_clone" || u === "shuriken") statVotes[1]++;
    else if (u === "lightning" || u === "nova" || u === "orbit" || u === "frost_lance" || u === "meteor" || u === "beam" || u === "poison_flask" || u === "black_hole" || u === "holy_rain" || u === "shock_mine" || u === "turret" || u === "clock_lancet" || u === "pentagram" || u === "railgun" || u === "tornado" || u === "ricochet_orb") statVotes[2]++;
    else if (u === "shield_heal" || u === "garlic") statVotes[3]++;
  }
  let focusStat: StatIdx = 0;
  for (let i = 1; i < 4; i++) {
    if (statVotes[i] > statVotes[focusStat]) focusStat = i as StatIdx;
  }

  return {
    won,
    petHp,
    petMaxHp,
    bossHp,
    bossMaxHp,
    elapsedMs: Math.max(1000, Math.round(payload.elapsedMs || 0)),
    levelReached: Math.max(1, Math.min(20, Math.round(payload.levelReached || 1))),
    upgradesPicked: Array.isArray(payload.upgradesPicked) ? payload.upgradesPicked.slice(0, 12) : [],
    dmgDealt: Math.max(0, Math.round(payload.dmgDealt || 0)),
    kills: Math.max(0, Math.round(payload.kills || 0)),
    xp,
    focusStat,
  };
}

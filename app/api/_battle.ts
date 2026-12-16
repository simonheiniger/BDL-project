// Echtzeit Top-Down Boss-Arena (Vampire-Survivors-Style) — gemeinsame Specs fuer Client & Server-Verifikation.

export type StatIdx = 0 | 1 | 2 | 3; // 0=STR, 1=AGI, 2=INT, 3=VIT

export type BossSpec = {
  difficulty: 0 | 1 | 2;
  id: "slime" | "golem" | "dragon";
  name: string;
  desc: string;
  attacks: string;
  feeEth: string;
  baseHp: number;
  baseWinXp: number;
  loseXp: number;
  minWinMs: number; // Anti-Cheat Mindestdauer fuer einen plausiblen Sieg
};

export const BOSSES: readonly BossSpec[] = [
  {
    difficulty: 0,
    id: "slime",
    name: "Wald-Schleim",
    desc: "Schleim-Sprünge, Gift-Pfützen & Mini-Schleime",
    attacks: "Gift-Pfützen · Schleim-Fächer · Mini-Schleime",
    feeEth: "0.0005",
    baseHp: 1350,
    baseWinXp: 40,
    loseXp: 12,
    minWinMs: 10000,
  },
  {
    difficulty: 1,
    id: "golem",
    name: "Kristall-Golem",
    desc: "Dreh-Laser, Kristall-Säulen, Drohnen & Magnet-Welle!",
    attacks: "Dreh-Laser · Kristall-Säulen · Drohnen · Magnet-Welle",
    feeEth: "0.001",
    baseHp: 2100,
    baseWinXp: 68,
    loseXp: 18,
    minWinMs: 13000,
  },
  {
    difficulty: 2,
    id: "dragon",
    name: "Eis-Drache",
    desc: "Frost-Spiralen, Sturzflug, Eis-Meteore & Eis-Wut!",
    attacks: "Frost-Spirale · Sturzflug · Eis-Meteore · Eis-Geister",
    feeEth: "0.002",
    baseHp: 3100,
    baseWinXp: 95,
    loseXp: 25,
    minWinMs: 16000,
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
  | "whip";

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
};

export function avgPetStat(petStats: readonly [number, number, number, number]): number {
  return (petStats[0] + petStats[1] + petStats[2] + petStats[3]) / 4;
}

export function petMaxHpFor(petStats: readonly [number, number, number, number]): number {
  return 100 + Math.min(110, Math.round(petStats[3] * 1.1));
}

export function bossMaxHpFor(difficulty: 0 | 1 | 2, petStats: readonly [number, number, number, number]): number {
  const base = BOSSES[difficulty].baseHp;
  const avg = avgPetStat(petStats);
  const scale = difficulty === 0 ? 5.5 : difficulty === 1 ? 8.5 : 12.0;
  return base + Math.round(avg * scale);
}

export function computeArenaSummary(
  difficulty: 0 | 1 | 2,
  petStats: readonly [number, number, number, number],
  payload: ArenaFinishPayload,
): ArenaSummary {
  const boss = BOSSES[difficulty];
  const petMaxHp = petMaxHpFor(petStats);
  const bossMaxHp = bossMaxHpFor(difficulty, petStats);
  const won = !!payload.won;
  const petHp = won ? Math.max(1, Math.min(petMaxHp, Math.round(payload.petHpLeft))) : 0;
  const bossHp = won ? 0 : Math.max(1, Math.min(bossMaxHp, Math.round(payload.bossHpLeft)));

  const hpBonus = won ? Math.round((petHp / petMaxHp) * (15 + difficulty * 6)) : 0;
  const xp = Math.min(120, won ? boss.baseWinXp + hpBonus : boss.loseXp);

  // Focus-Stat aus gewaehlten Upgrades ableiten
  const statVotes: [number, number, number, number] = [0, 0, 0, 0];
  for (const u of payload.upgradesPicked ?? []) {
    if (u === "multishot" || u === "vampiric" || u === "whip") statVotes[0]++;
    else if (u === "firerate" || u === "boots" || u === "boomerang") statVotes[1]++;
    else if (u === "lightning" || u === "nova" || u === "orbit" || u === "frost_lance" || u === "meteor") statVotes[2]++;
    else if (u === "shield_heal") statVotes[3]++;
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

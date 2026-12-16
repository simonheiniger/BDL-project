// Gemeinsame deterministische PvE-Taktikkampf-Engine (Frontend-Anzeige + Server-Verifikation).
// 4 Basis-Zuege + 1 Spezial-Zug (Super-Schlag ab 100% Energie):
//   0 Angriff (STR) -> schlaegt Trick (2)
//   1 Konter  (AGI) -> schlaegt Angriff (0)
//   2 Trick   (INT) -> bricht Schild (3) & zerschmettert Kristall-Ruestung
//   3 Schild  (VIT) -> blockt Konter (1) & Frost-Atem & heilt
//   4 Super   (ULT) -> ab 100% Energie: 1.9x Mega-Treffer, durchbricht jeden Zug!

export type BattleMove = 0 | 1 | 2 | 3 | 4;
export type BaseBattleMove = 0 | 1 | 2 | 3;

export const BATTLE_MOVES: {
  id: BaseBattleMove;
  emoji: string;
  label: string;
  stat: string;
  beats: BaseBattleMove;
  hint: string;
}[] = [
  { id: 0, emoji: "⚔️", label: "Angriff", stat: "STR", beats: 2, hint: "Stark gegen Trick" },
  { id: 1, emoji: "⚡", label: "Konter", stat: "AGI", beats: 0, hint: "Kontert Angriff" },
  { id: 2, emoji: "🧠", label: "Trick", stat: "INT", beats: 3, hint: "Bricht Schild & Rüstung" },
  { id: 3, emoji: "🛡️", label: "Schild", stat: "VIT", beats: 1, hint: "Blockt Konter/Atem & heilt" },
];

export type ArenaModifier = {
  id: string;
  name: string;
  desc: string;
  boostMove?: BaseBattleMove;
  allDmgBoost?: boolean;
  healBonus?: number;
};

export const ARENA_MODIFIERS: readonly ArenaModifier[] = [
  { id: "storm", name: "Gewitter-Arena", desc: "Konter (AGI) macht +25% Schaden!", boostMove: 1 },
  { id: "moon", name: "Vollmond-Nacht", desc: "Trick (INT) macht +25% Schaden!", boostMove: 2 },
  { id: "forge", name: "Glut-Arena", desc: "Angriff (STR) macht +25% Schaden!", boostMove: 0 },
  { id: "spring", name: "Heilquelle", desc: "Schild (VIT) heilt +7 HP extra!", boostMove: 3, healBonus: 7 },
  { id: "blood", name: "Blutmond", desc: "Alle Treffer machen +20% Schaden!", allDmgBoost: true },
];

export type BossSpec = {
  difficulty: 0 | 1 | 2;
  name: string;
  emoji: string;
  desc: string;
  trait: string;
  feeEth: string;
  maxHp: number;
  atk: number;
  baseWinXp: number;
  loseXp: number;
  maxRounds: number;
};

export const BOSSES: readonly BossSpec[] = [
  {
    difficulty: 0,
    name: "Wald-Schleim",
    emoji: "🟢",
    desc: "Schnelles Aufwärm-Training · heilt sich in Runde 3",
    trait: "Regeneration: Heilt sich in Runde 3 um +10 HP!",
    feeEth: "0.0005",
    maxHp: 95,
    atk: 16,
    baseWinXp: 28,
    loseXp: 8,
    maxRounds: 5,
  },
  {
    difficulty: 1,
    name: "Kristall-Golem",
    emoji: "🪨",
    desc: "Trägt Kristall-Rüstung – mit Trick (INT) zerbrechen!",
    trait: "Kristall-Rüstung: −5 Schaden bis du sie mit Trick (INT) brichst → danach +25% Schaden!",
    feeEth: "0.001",
    maxHp: 135,
    atk: 24,
    baseWinXp: 52,
    loseXp: 14,
    maxRounds: 6,
  },
  {
    difficulty: 2,
    name: "Eis-Drache",
    emoji: "🐉",
    desc: "Frost-Atem, Eis-Wut-Phase (<50% HP) & maximale XP!",
    trait: "Eis-Wut (<50% HP: +20% ATK) & Frost-Atem in Runde 4 (mit Schild/Super kontern!)",
    feeEth: "0.002",
    maxHp: 185,
    atk: 31,
    baseWinXp: 85,
    loseXp: 20,
    maxRounds: 7,
  },
];

const CUES: Record<BaseBattleMove, string[]> = {
  0: ["holt wütend zum schweren Schlag aus…", "fletscht die Zähne und stürmt vor…"],
  1: ["duckt sich blitzschnell in Lauerstellung…", "beobachtet jeden deiner Schritte genau…"],
  2: ["murmelt eine listige Falle zusammen…", "lässt seltsame Funken aufleuchten…"],
  3: ["zieht eine schimmernde Barriere hoch…", "verschanzt sich hinter seinem Panzer…"],
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(hex: string): number {
  let h = 2166136261;
  for (let i = 0; i < hex.length; i++) {
    h ^= hex.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export type PlannedRound = {
  bossMove: BaseBattleMove;
  cue: string;
  isFrostBreath?: boolean;
};

export function battleModifier(seed: string, difficulty: 0 | 1 | 2): ArenaModifier {
  const rnd = mulberry32(hashSeed(`${seed}:mod:${difficulty}`));
  return ARENA_MODIFIERS[Math.floor(rnd() * ARENA_MODIFIERS.length)];
}

/** Erzeugt deterministische Boss-Zuege + lesbare Telegrafen-Hinweise fuer jede Runde */
export function battlePlan(seed: string, difficulty: 0 | 1 | 2): PlannedRound[] {
  const boss = BOSSES[difficulty];
  const rnd = mulberry32(hashSeed(`${seed}:${difficulty}`));
  const out: PlannedRound[] = [];
  for (let i = 0; i < boss.maxRounds; i++) {
    // Eis-Drache laedt in Runde 4 (Index 3) seinen Frost-Atem auf!
    if (difficulty === 2 && i === 3) {
      out.push({
        bossMove: 1,
        isFrostBreath: true,
        cue: "ATMET TIEF EIN – FROST-ATEM KOMMT! (Schild oder Super-Schlag!)",
      });
      continue;
    }
    const r = rnd();
    let move: BaseBattleMove;
    if (difficulty === 0) move = r < 0.4 ? 0 : r < 0.65 ? 3 : r < 0.85 ? 2 : 1;
    else if (difficulty === 1) move = r < 0.35 ? 3 : r < 0.62 ? 0 : r < 0.82 ? 2 : 1;
    else move = (Math.floor(r * 4) % 4) as BaseBattleMove;
    // Beim Eis-Drachen sind 18% der normalen Hinweise Finten (Bluffs)
    const shownMove = difficulty === 2 && rnd() < 0.18 ? (((move + 1) % 4) as BaseBattleMove) : move;
    const cues = CUES[shownMove];
    out.push({ bossMove: move, cue: cues[Math.floor(rnd() * cues.length)] });
  }
  return out;
}

export type RoundLog = {
  round: number;
  playerMove: BattleMove;
  bossMove: BaseBattleMove;
  outcome: "win" | "lose" | "draw" | "ult";
  dmgToBoss: number;
  dmgToPet: number;
  healPet: number;
  bossHeal: number;
  crit: boolean;
  combo: number;
  energyAfter: number;
  armorBroken: boolean;
  enraged: boolean;
  note?: string;
  petHpAfter: number;
  bossHpAfter: number;
};

export type BattleSummary = {
  finished: boolean;
  won: boolean;
  petHp: number;
  petMaxHp: number;
  bossHp: number;
  bossMaxHp: number;
  energy: number;
  combo: number;
  armorBroken: boolean;
  enraged: boolean;
  modifier: ArenaModifier;
  xp: number;
  focusStat: BaseBattleMove;
  rounds: RoundLog[];
};

export function petMaxHpFor(petStats: readonly [number, number, number, number]): number {
  return 85 + Math.min(120, Math.round(petStats[3] * 1.4));
}

export function simulateBattle(
  seed: string,
  difficulty: 0 | 1 | 2,
  petStats: readonly [number, number, number, number],
  moves: readonly BattleMove[],
): BattleSummary {
  const boss = BOSSES[difficulty];
  const plan = battlePlan(seed, difficulty);
  const mod = battleModifier(seed, difficulty);
  const critRnd = mulberry32(hashSeed(`${seed}:crit:${difficulty}`));
  const petMaxHp = petMaxHpFor(petStats);
  let petHp = petMaxHp;
  let bossHp = boss.maxHp;
  let energy = 0;
  let combo = 0;
  let armorBroken = difficulty !== 1; // Nur Kristall-Golem startet mit Kristall-Ruestung
  let enraged = false;
  const counts: [number, number, number, number] = [0, 0, 0, 0];
  const rounds: RoundLog[] = [];

  for (let i = 0; i < Math.min(moves.length, plan.length); i++) {
    if (petHp <= 0 || bossHp <= 0) break;
    const rawMove = moves[i];
    const isUlt = rawMove === 4 && energy >= 100;
    const pm: BattleMove = isUlt ? 4 : rawMove === 4 ? 0 : rawMove;
    const bm = plan[i].bossMove;
    const isFrost = !!plan[i].isFrostBreath;

    if (pm < 4) counts[pm as BaseBattleMove]++;

    let outcome: RoundLog["outcome"];
    if (isUlt) {
      outcome = "ult";
    } else {
      const playerWins = BATTLE_MOVES[pm as BaseBattleMove].beats === bm;
      const bossWins = BATTLE_MOVES[bm].beats === pm;
      outcome = playerWins ? "win" : bossWins ? "lose" : "draw";
    }

    // Best-Stat fuer Ult, sonst passender Stat fuer den Zug
    const bestStat = Math.max(petStats[0], petStats[1], petStats[2], petStats[3]);
    const usedStat = isUlt ? bestStat : petStats[pm as BaseBattleMove];
    const statBonus = Math.round(usedStat * 0.45);
    let dmgToBoss = 18 + statBonus;
    let dmgToPet = Math.round(boss.atk * (enraged ? 1.2 : 1));
    let healPet = 0;
    let bossHeal = 0;
    let note: string | undefined;

    if (isUlt) {
      energy = 0;
      combo++;
      dmgToBoss = Math.round(dmgToBoss * 1.95);
      dmgToPet = Math.round(dmgToPet * 0.25);
      note = isFrost ? "SUPER-SCHLAG unterbricht den Frost-Atem!" : "SUPER-SCHLAG durchbricht die Verteidigung!";
    } else if (outcome === "win") {
      combo++;
      energy = Math.min(100, energy + 45);
      dmgToBoss = Math.round(dmgToBoss * 1.6);
      dmgToPet = Math.round(dmgToPet * 0.3);
    } else if (outcome === "lose") {
      combo = 0;
      energy = Math.min(100, energy + 15);
      dmgToBoss = Math.round(dmgToBoss * 0.45);
      dmgToPet = Math.round(dmgToPet * 1.35);
    } else {
      combo = 0;
      energy = Math.min(100, energy + 25);
      dmgToBoss = Math.round(dmgToBoss * 0.85);
      dmgToPet = Math.round(dmgToPet * 0.75);
    }

    // Konter-Kombo-Bonus ab 2er Serie
    if (combo >= 2) {
      const mult = combo >= 3 ? 1.3 : 1.18;
      dmgToBoss = Math.round(dmgToBoss * mult);
    }

    // Arena-Modifikator
    if (mod.allDmgBoost) {
      dmgToBoss = Math.round(dmgToBoss * 1.2);
      dmgToPet = Math.round(dmgToPet * 1.15);
    } else if (mod.boostMove !== undefined && pm === mod.boostMove) {
      dmgToBoss = Math.round(dmgToBoss * 1.25);
    }

    // Deterministische Krit-Chance (steigt mit AGI/INT)
    const critChance = 0.1 + Math.min(0.22, (petStats[1] + petStats[2]) * 0.0012);
    const crit = (outcome === "win" || outcome === "ult" || outcome === "draw") && critRnd() < critChance;
    if (crit) dmgToBoss = Math.round(dmgToBoss * 1.4);

    // Schild-Block & Heilung
    if (pm === 3) {
      healPet = (outcome === "lose" ? 5 : 12 + Math.round(petStats[3] * 0.15)) + (mod.healBonus ?? 0);
      dmgToPet = Math.max(0, dmgToPet - 7);
      if (isFrost) {
        dmgToPet = Math.round(dmgToPet * 0.35);
        note = "Frost-Atem perfekt mit Schild abgewehrt!";
      }
    } else if (isFrost && !isUlt) {
      dmgToPet = Math.round(dmgToPet * 1.45);
      note = "Vom Frost-Atem voll getroffen!";
    }

    // Boss-Spezialmechaniken
    if (difficulty === 0 && i === 2 && bossHp > 0) {
      bossHeal = 10;
      note = note ?? "Wald-Schleim regeneriert +10 HP!";
    }
    if (difficulty === 1) {
      if (!armorBroken) {
        if (pm === 2 || isUlt) {
          armorBroken = true;
          dmgToBoss = Math.round(dmgToBoss * 1.35);
          note = "KRISTALL-RÜSTUNG ZERBROCHEN! (+25% Schaden ab jetzt)";
        } else {
          dmgToBoss = Math.max(4, dmgToBoss - 5);
        }
      } else {
        dmgToBoss = Math.round(dmgToBoss * 1.25);
      }
    }

    bossHp = Math.min(boss.maxHp, Math.max(0, bossHp - dmgToBoss + bossHeal));
    petHp = Math.min(petMaxHp, Math.max(0, petHp - dmgToPet + healPet));

    // Eis-Drache Wut-Phase unter 50% HP
    if (difficulty === 2 && !enraged && bossHp > 0 && bossHp <= boss.maxHp * 0.5) {
      enraged = true;
      note = note ?? "EIS-WUT AKTIVIERT! Drache greift +20% härter an!";
    }

    rounds.push({
      round: i + 1,
      playerMove: pm,
      bossMove: bm,
      outcome,
      dmgToBoss,
      dmgToPet,
      healPet,
      bossHeal,
      crit,
      combo,
      energyAfter: energy,
      armorBroken,
      enraged,
      note,
      petHpAfter: petHp,
      bossHpAfter: bossHp,
    });
  }

  const finished = bossHp === 0 || petHp === 0 || rounds.length >= plan.length;
  const won = finished && (bossHp === 0 || (petHp > 0 && petHp / petMaxHp >= bossHp / boss.maxHp));
  const hpBonus = won ? Math.round((petHp / petMaxHp) * (12 + difficulty * 10)) : 0;
  const xp = Math.min(120, won ? boss.baseWinXp + hpBonus : boss.loseXp);

  let focusStat: BaseBattleMove = 0;
  for (let i = 1; i < 4; i++) {
    if (counts[i] > counts[focusStat]) focusStat = i as BaseBattleMove;
  }

  return {
    finished,
    won,
    petHp,
    petMaxHp,
    bossHp,
    bossMaxHp: boss.maxHp,
    energy,
    combo,
    armorBroken,
    enraged,
    modifier: mod,
    xp,
    focusStat,
    rounds,
  };
}

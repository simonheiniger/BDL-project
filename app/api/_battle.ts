// Gemeinsame deterministische PvE-Taktikkampf-Engine (Frontend-Anzeige + Server-Verifikation).
// 4 Zuege nach Stein-Schere-Papier + echten Pet-Stats:
//   0 Angriff (STR) -> schlaegt Trick (2)
//   1 Konter  (AGI) -> schlaegt Angriff (0)
//   2 Trick   (INT) -> bricht Schild (3)
//   3 Schild  (VIT) -> blockt Konter (1) & heilt leicht

export type BattleMove = 0 | 1 | 2 | 3;

export const BATTLE_MOVES: { id: BattleMove; emoji: string; label: string; stat: string; beats: BattleMove; hint: string }[] = [
  { id: 0, emoji: "⚔️", label: "Angriff", stat: "STR", beats: 2, hint: "Stark gegen Trick" },
  { id: 1, emoji: "⚡", label: "Konter", stat: "AGI", beats: 0, hint: "Kontert Angriff" },
  { id: 2, emoji: "🧠", label: "Trick", stat: "INT", beats: 3, hint: "Bricht Schild" },
  { id: 3, emoji: "🛡️", label: "Schild", stat: "VIT", beats: 1, hint: "Blockt Konter & heilt" },
];

export type BossSpec = {
  difficulty: 0 | 1 | 2;
  name: string;
  emoji: string;
  desc: string;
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
    desc: "Schnelles Aufwärm-Training · gut vorhersehbar",
    feeEth: "0.0005",
    maxHp: 90,
    atk: 16,
    baseWinXp: 28,
    loseXp: 8,
    maxRounds: 5,
  },
  {
    difficulty: 1,
    name: "Kristall-Golem",
    emoji: "🪨",
    desc: "Taktische Prüfung · nutzt oft Schild & schwere Hiebe",
    feeEth: "0.001",
    maxHp: 130,
    atk: 24,
    baseWinXp: 52,
    loseXp: 14,
    maxRounds: 6,
  },
  {
    difficulty: 2,
    name: "Eis-Drache",
    emoji: "🐉",
    desc: "Boss-Kampf · hart, aber maximale XP & Boss-Sieg fürs Ranking!",
    feeEth: "0.002",
    maxHp: 175,
    atk: 32,
    baseWinXp: 85,
    loseXp: 20,
    maxRounds: 7,
  },
];

const CUES: Record<BattleMove, string[]> = {
  0: ["holt wütend zum schweren Schlag aus…", "fletscht die Zähne und stürmt vor…"],
  1: ["duckst sich blitzschnell in Lauerstellung…", "beobachtet jeden deiner Schritte genau…"],
  2: ["murmelt eine listige Falle zusammen…", "lässt seltsame Funken aufleuchten…"],
  3: ["zieht eine schimmernde Eis-Barriere hoch…", "verschanzt sich hinter seinem Panzer…"],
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
  bossMove: BattleMove;
  cue: string;
};

/** Erzeugt deterministische Boss-Zuege + lesbare Telegrafen-Hinweise fuer jede Runde */
export function battlePlan(seed: string, difficulty: 0 | 1 | 2): PlannedRound[] {
  const boss = BOSSES[difficulty];
  const rnd = mulberry32(hashSeed(`${seed}:${difficulty}`));
  const out: PlannedRound[] = [];
  for (let i = 0; i < boss.maxRounds; i++) {
    const r = rnd();
    let move: BattleMove;
    if (difficulty === 0) move = r < 0.4 ? 0 : r < 0.65 ? 3 : r < 0.85 ? 2 : 1;
    else if (difficulty === 1) move = r < 0.3 ? 3 : r < 0.6 ? 0 : r < 0.8 ? 2 : 1;
    else move = (Math.floor(r * 4) % 4) as BattleMove;
    // Bei Boss-Stufe 2 sind 20% der Hinweise Finten (bluff) -> trotzdem meist lesbar, aber spannend!
    const shownMove = difficulty === 2 && rnd() < 0.2 ? (((move + 1) % 4) as BattleMove) : move;
    const cues = CUES[shownMove];
    out.push({ bossMove: move, cue: cues[Math.floor(rnd() * cues.length)] });
  }
  return out;
}

export type RoundLog = {
  round: number;
  playerMove: BattleMove;
  bossMove: BattleMove;
  outcome: "win" | "lose" | "draw";
  dmgToBoss: number;
  dmgToPet: number;
  healPet: number;
  petHpAfter: number;
  bossHpAfter: number;
};

export type BattleSummary = {
  won: boolean;
  petHp: number;
  petMaxHp: number;
  bossHp: number;
  bossMaxHp: number;
  xp: number;
  focusStat: BattleMove;
  rounds: RoundLog[];
};

export function simulateBattle(
  seed: string,
  difficulty: 0 | 1 | 2,
  petStats: readonly [number, number, number, number],
  moves: readonly BattleMove[],
): BattleSummary {
  const boss = BOSSES[difficulty];
  const plan = battlePlan(seed, difficulty);
  const petMaxHp = 85 + Math.min(120, Math.round(petStats[3] * 1.4));
  let petHp = petMaxHp;
  let bossHp = boss.maxHp;
  const counts: [number, number, number, number] = [0, 0, 0, 0];
  const rounds: RoundLog[] = [];

  for (let i = 0; i < Math.min(moves.length, plan.length); i++) {
    if (petHp <= 0 || bossHp <= 0) break;
    const pm = moves[i];
    const bm = plan[i].bossMove;
    counts[pm]++;

    const playerWins = BATTLE_MOVES[pm].beats === bm;
    const bossWins = BATTLE_MOVES[bm].beats === pm;
    const outcome: "win" | "lose" | "draw" = playerWins ? "win" : bossWins ? "lose" : "draw";

    const statBonus = Math.round(petStats[pm] * 0.45);
    let dmgToBoss = 18 + statBonus;
    let dmgToPet = boss.atk;
    let healPet = 0;

    if (outcome === "win") {
      dmgToBoss = Math.round(dmgToBoss * 1.6);
      dmgToPet = Math.round(dmgToPet * 0.3);
    } else if (outcome === "lose") {
      dmgToBoss = Math.round(dmgToBoss * 0.45);
      dmgToPet = Math.round(dmgToPet * 1.35);
    } else {
      dmgToBoss = Math.round(dmgToBoss * 0.85);
      dmgToPet = Math.round(dmgToPet * 0.75);
    }

    if (pm === 3) {
      healPet = outcome === "lose" ? 4 : 12 + Math.round(petStats[3] * 0.15);
      dmgToPet = Math.max(0, dmgToPet - 6);
    }

    bossHp = Math.max(0, bossHp - dmgToBoss);
    petHp = Math.min(petMaxHp, Math.max(0, petHp - dmgToPet + healPet));

    rounds.push({
      round: i + 1,
      playerMove: pm,
      bossMove: bm,
      outcome,
      dmgToBoss,
      dmgToPet,
      healPet,
      petHpAfter: petHp,
      bossHpAfter: bossHp,
    });
  }

  const won = bossHp === 0 || (petHp > 0 && rounds.length === plan.length && petHp / petMaxHp >= bossHp / boss.maxHp);
  const hpBonus = won ? Math.round((petHp / petMaxHp) * (12 + difficulty * 10)) : 0;
  const xp = Math.min(120, won ? boss.baseWinXp + hpBonus : boss.loseXp);

  let focusStat: BattleMove = 0;
  for (let i = 1; i < 4; i++) {
    if (counts[i] > counts[focusStat]) focusStat = i as BattleMove;
  }

  return { won, petHp, petMaxHp, bossHp, bossMaxHp: boss.maxHp, xp, focusStat, rounds };
}

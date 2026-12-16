// Hybrid PvE-Kampf-Engine: Taktik-Karten (Deckbuilder inkl. Item-Karten) + 3x3 Live-Ausweichen.
// Deterministisch ueber seed + difficulty + petStats + equipSlots (Frontend-Vorschau & Server-Verifikation).

export type StatIdx = 0 | 1 | 2 | 3; // 0=STR, 1=AGI, 2=INT, 3=VIT

export type CardId =
  | "strike"
  | "guard"
  | "poison"
  | "shatter"
  | "focus"
  | "snack"
  | "double"
  | "nova"
  | "eq_head"
  | "eq_face"
  | "eq_neck"
  | "eq_back"
  | "eq_body"
  | "eq_badge"
  | "eq_gear";

export type CardDef = {
  id: CardId;
  name: string;
  cost: number;
  stat: StatIdx;
  statLabel: "STR" | "AGI" | "INT" | "VIT";
  kind: "attack" | "defense" | "skill";
  icon: "sword" | "shield" | "bolt" | "brain" | "heart" | "flame" | "star" | "crown" | "slime";
  desc: string;
  equipSlot?: number; // 0..6 -> goldene Spezialkarte von angezogener Kleidung!
};

export const CARDS: Record<CardId, CardDef> = {
  strike: {
    id: "strike",
    name: "Power-Hieb",
    cost: 1,
    stat: 0,
    statLabel: "STR",
    kind: "attack",
    icon: "sword",
    desc: "Solider Treffer (skaliert mit STR)",
  },
  guard: {
    id: "guard",
    name: "Schild-Wall",
    cost: 1,
    stat: 3,
    statLabel: "VIT",
    kind: "defense",
    icon: "shield",
    desc: "Fängt Boss-Schaden im nächsten Zug ab",
  },
  poison: {
    id: "poison",
    name: "Gift-Biss",
    cost: 1,
    stat: 2,
    statLabel: "INT",
    kind: "attack",
    icon: "slime",
    desc: "Schaden + 5 Gift (tickt jede Runde!)",
  },
  shatter: {
    id: "shatter",
    name: "Panzer-Brecher",
    cost: 1,
    stat: 2,
    statLabel: "INT",
    kind: "attack",
    icon: "brain",
    desc: "Zerschlägt Boss-Block & Kristall-Rüstung",
  },
  focus: {
    id: "focus",
    name: "Blitz-Fokus",
    cost: 1,
    stat: 1,
    statLabel: "AGI",
    kind: "skill",
    icon: "bolt",
    desc: "Schneller Hieb + nächste Karte +50% DMG",
  },
  snack: {
    id: "snack",
    name: "Heil-Snack",
    cost: 1,
    stat: 3,
    statLabel: "VIT",
    kind: "skill",
    icon: "heart",
    desc: "Heilt dein Pet sofort (skaliert mit VIT)",
  },
  double: {
    id: "double",
    name: "Doppelschlag",
    cost: 2,
    stat: 0,
    statLabel: "STR",
    kind: "attack",
    icon: "sword",
    desc: "2× harter Schlag mit hoher Krit-Chance",
  },
  nova: {
    id: "nova",
    name: "Sternen-Nova",
    cost: 2,
    stat: 2,
    statLabel: "INT",
    kind: "attack",
    icon: "flame",
    desc: "Massiver Treffer, ignoriert Rüstung!",
  },
  // Goldene Ausrüstungs-Karten (je nach getragenen Slots 0..6)
  eq_head: {
    id: "eq_head",
    name: "Kopf-Zauber",
    cost: 1,
    stat: 2,
    statLabel: "INT",
    kind: "attack",
    icon: "star",
    desc: "Item-Bonus: Bricht Rüstung + 4 Gift",
    equipSlot: 0,
  },
  eq_face: {
    id: "eq_face",
    name: "Adlerauge",
    cost: 0,
    stat: 1,
    statLabel: "AGI",
    kind: "skill",
    icon: "bolt",
    desc: "Item-Bonus: +1 Energie & nächster Zug KRIT!",
    equipSlot: 1,
  },
  eq_neck: {
    id: "eq_neck",
    name: "Amulett-Segen",
    cost: 1,
    stat: 3,
    statLabel: "VIT",
    kind: "defense",
    icon: "heart",
    desc: "Item-Bonus: Heilt +10 HP & +10 Block",
    equipSlot: 2,
  },
  eq_back: {
    id: "eq_back",
    name: "Schatten-Umhang",
    cost: 1,
    stat: 1,
    statLabel: "AGI",
    kind: "defense",
    icon: "shield",
    desc: "Item-Bonus: +12 Block & leichter Ausweichen",
    equipSlot: 3,
  },
  eq_body: {
    id: "eq_body",
    name: "Kampf-Rüstung",
    cost: 1,
    stat: 3,
    statLabel: "VIT",
    kind: "defense",
    icon: "shield",
    desc: "Item-Bonus: +18 Block gegen den Boss",
    equipSlot: 4,
  },
  eq_badge: {
    id: "eq_badge",
    name: "Helden-Emblem",
    cost: 0,
    stat: 0,
    statLabel: "STR",
    kind: "skill",
    icon: "crown",
    desc: "Item-Bonus: +45% Schaden diese Runde!",
    equipSlot: 5,
  },
  eq_gear: {
    id: "eq_gear",
    name: "Meister-Waffe",
    cost: 2,
    stat: 0,
    statLabel: "STR",
    kind: "attack",
    icon: "flame",
    desc: "Item-Bonus: Mega-Treffer + Rüstungsbruch",
    equipSlot: 6,
  },
};

const EQUIP_CARD_BY_SLOT: readonly CardId[] = [
  "eq_head",
  "eq_face",
  "eq_neck",
  "eq_back",
  "eq_body",
  "eq_badge",
  "eq_gear",
];

const BASE_ATTACK_CARDS: readonly CardId[] = ["strike", "poison", "shatter", "double", "nova"];
const BASE_UTILITY_CARDS: readonly CardId[] = ["guard", "focus", "snack"];

export type ArenaModifier = {
  id: string;
  name: string;
  desc: string;
  dmgMult?: number;
  blockBonus?: number;
  poisonBonus?: number;
  healBonus?: number;
  extraEnergy?: number;
};

export const ARENA_MODIFIERS: readonly ArenaModifier[] = [
  { id: "storm", name: "Gewitter-Arena", desc: "Starte jede Runde mit 4⚡ statt 3⚡!", extraEnergy: 1 },
  { id: "forge", name: "Glut-Arena", desc: "Alle Angriffs-Karten machen +20% Schaden!", dmgMult: 1.2 },
  { id: "venom", name: "Sumpf-Nebel", desc: "Gift-Karten legen +3 Extra-Gift auf!", poisonBonus: 3 },
  { id: "spring", name: "Heilquelle", desc: "Heil-Karten heilen +6 HP extra!", healBonus: 6 },
  { id: "bastion", name: "Eisen-Bastion", desc: "Alle Block-Karten geben +5 Extra-Schild!", blockBonus: 5 },
];

export type BossSpec = {
  difficulty: 0 | 1 | 2;
  name: string;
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
    desc: "Schnelles Training · heilt sich in Runde 3",
    trait: "Schleim-Regeneration: Heilt sich in Runde 3 um +12 HP!",
    feeEth: "0.0005",
    maxHp: 105,
    atk: 18,
    baseWinXp: 28,
    loseXp: 8,
    maxRounds: 6,
  },
  {
    difficulty: 1,
    name: "Kristall-Golem",
    desc: "Kristall-Rüstung – mit Panzer-Brecher knacken!",
    trait: "Kristall-Rüstung: −5 Schaden bis du sie zerbrichst → danach +25% Schaden!",
    feeEth: "0.001",
    maxHp: 150,
    atk: 26,
    baseWinXp: 52,
    loseXp: 14,
    maxRounds: 7,
  },
  {
    difficulty: 2,
    name: "Eis-Drache",
    desc: "Frost-Atem, Eis-Wut (<50% HP) & maximale XP!",
    trait: "Eis-Wut (<50% HP: +20% ATK) & Frost-Atem in Runde 4 & 7!",
    feeEth: "0.002",
    maxHp: 205,
    atk: 34,
    baseWinXp: 85,
    loseXp: 20,
    maxRounds: 8,
  },
];

export type BossIntent = {
  kind: "attack" | "heavy" | "guard_attack" | "heal_attack" | "frost_breath";
  label: string;
  dmg: number;
  bossBlock: number;
  bossHeal: number;
  patternName: string;
};

export type DodgeWave = {
  danger: number[]; // 0..8 auf dem 3x3 Feld
  warnMs: number;
  bonusTile: number | null; // sicheres Feld mit Herz/Stern (+5 HP)
};

export type TurnInput = {
  cards: CardId[];
  dodgeScore: number; // 0..100
  bonusPicked?: boolean;
};

export type TurnLog = {
  round: number;
  playedCards: CardId[];
  intent: BossIntent;
  dmgToBoss: number;
  poisonDmg: number;
  counterDmg: number;
  dmgToPetRaw: number;
  blockedDmg: number;
  dmgToPet: number;
  healPet: number;
  bossHeal: number;
  dodgeScore: number;
  perfectDodge: boolean;
  critCount: number;
  armorBroken: boolean;
  enraged: boolean;
  note?: string;
  petHpAfter: number;
  bossHpAfter: number;
  poisonAfter: number;
  bossBlockAfter: number;
};

export type BattleSummary = {
  finished: boolean;
  won: boolean;
  petHp: number;
  petMaxHp: number;
  bossHp: number;
  bossMaxHp: number;
  poison: number;
  bossBlock: number;
  armorBroken: boolean;
  enraged: boolean;
  modifier: ArenaModifier;
  xp: number;
  focusStat: StatIdx;
  rounds: TurnLog[];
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

export function petMaxHpFor(petStats: readonly [number, number, number, number]): number {
  return 90 + Math.min(120, Math.round(petStats[3] * 1.4));
}

export function battleModifier(seed: string, difficulty: 0 | 1 | 2): ArenaModifier {
  const rnd = mulberry32(hashSeed(`${seed}:mod:${difficulty}`));
  return ARENA_MODIFIERS[Math.floor(rnd() * ARENA_MODIFIERS.length)];
}

export function equipCardsForSlots(equipSlots: readonly number[]): CardId[] {
  const out: CardId[] = [];
  for (const s of equipSlots) {
    if (s >= 0 && s < EQUIP_CARD_BY_SLOT.length) {
      const id = EQUIP_CARD_BY_SLOT[s];
      if (!out.includes(id)) out.push(id);
    }
  }
  return out;
}

/** Zieht deterministisch 4 verschiedene Karten fuer Runde `roundIdx` (0-basiert) */
export function handForRound(
  seed: string,
  difficulty: 0 | 1 | 2,
  roundIdx: number,
  equipSlots: readonly number[],
): CardId[] {
  const rnd = mulberry32(hashSeed(`${seed}:hand:${difficulty}:${roundIdx}`));
  const eqCards = equipCardsForSlots(equipSlots);
  const hand: CardId[] = [];

  // 1) Immer mindestens 1 Angriffs-Karte (beim Golem in Runde 1 bevorzugt Panzer-Brecher dabei)
  if (difficulty === 1 && roundIdx === 0) {
    hand.push("shatter");
  } else {
    hand.push(BASE_ATTACK_CARDS[Math.floor(rnd() * BASE_ATTACK_CARDS.length)]);
  }

  // 2) Immer mindestens 1 Schutz-/Utility-Karte
  hand.push(BASE_UTILITY_CARDS[Math.floor(rnd() * BASE_UTILITY_CARDS.length)]);

  // 3) Wenn das Pet Kleidung traegt: hohe Chance (oder garantiert in ungeraden Runden) auf goldene Item-Karte
  if (eqCards.length > 0 && (roundIdx % 2 === 0 || rnd() < 0.65)) {
    const pick = eqCards[Math.floor(rnd() * eqCards.length)];
    if (!hand.includes(pick)) hand.push(pick);
  }

  // 4) Rest bis 4 Karten aus dem Gesamt-Pool auffuellen
  const pool: CardId[] = [...BASE_ATTACK_CARDS, ...BASE_UTILITY_CARDS, ...eqCards];
  let guard = 0;
  while (hand.length < 4 && guard < 40) {
    guard++;
    const c = pool[Math.floor(rnd() * pool.length)];
    if (!hand.includes(c)) hand.push(c);
  }
  return hand;
}

/** Berechnet die sichtbare Boss-Absicht fuer Runde `roundIdx` (0-basiert) */
export function bossIntentForRound(
  seed: string,
  difficulty: 0 | 1 | 2,
  roundIdx: number,
  enraged: boolean,
): BossIntent {
  const boss = BOSSES[difficulty];
  const mult = enraged ? 1.2 : 1;
  const rnd = mulberry32(hashSeed(`${seed}:intent:${difficulty}:${roundIdx}`));

  // Spezielle geskriptete Boss-Momente
  if (difficulty === 2 && (roundIdx === 3 || roundIdx === 6)) {
    return {
      kind: "frost_breath",
      label: "FROST-ATEM!",
      dmg: Math.round(boss.atk * 1.45 * mult),
      bossBlock: 0,
      bossHeal: 0,
      patternName: "Eis-Sturm",
    };
  }
  if (difficulty === 0 && roundIdx === 2) {
    return {
      kind: "heal_attack",
      label: "Schleim-Regen (+12 HP)",
      dmg: Math.round(boss.atk * 0.85 * mult),
      bossBlock: 0,
      bossHeal: 12,
      patternName: "Schleim-Tropfen",
    };
  }

  const r = rnd();
  if (r < 0.36) {
    return {
      kind: "attack",
      label: difficulty === 0 ? "Schleim-Hieb" : difficulty === 1 ? "Fels-Faust" : "Eis-Kralle",
      dmg: Math.round(boss.atk * mult),
      bossBlock: 0,
      bossHeal: 0,
      patternName: difficulty === 0 ? "Reihen-Hieb" : difficulty === 1 ? "Kreuz-Beben" : "Diagonal-Kralle",
    };
  }
  if (r < 0.68) {
    return {
      kind: "heavy",
      label: difficulty === 0 ? "Sprung-Klatscher" : difficulty === 1 ? "Kristall-Hagel" : "Gletscher-Stoss",
      dmg: Math.round(boss.atk * 1.2 * mult),
      bossBlock: 0,
      bossHeal: 0,
      patternName: "Gefahren-Welle",
    };
  }
  return {
    kind: "guard_attack",
    label: difficulty === 0 ? "Schleim-Panzer" : difficulty === 1 ? "Kristall-Schild" : "Eis-Barriere",
    dmg: Math.round(boss.atk * 0.78 * mult),
    bossBlock: difficulty === 0 ? 8 : difficulty === 1 ? 14 : 16,
    bossHeal: 0,
    patternName: "Schockwelle",
  };
}

const PATTERNS_EASY: readonly number[][] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
  [1, 3, 5, 7],
];

const PATTERNS_HARD: readonly number[][] = [
  [0, 1, 2, 4, 7],
  [0, 2, 4, 6, 8],
  [1, 3, 4, 5, 7],
  [0, 1, 3, 4, 8],
  [1, 2, 4, 5, 6],
  [0, 3, 6, 7, 8],
  [0, 1, 2, 5, 8],
];

const PATTERNS_FROST: readonly number[][] = [
  [0, 1, 2, 3, 4, 5],
  [3, 4, 5, 6, 7, 8],
  [0, 1, 3, 4, 6, 7],
  [1, 2, 4, 5, 7, 8],
  [0, 2, 3, 5, 6, 8],
  [0, 1, 2, 6, 7, 8],
];

/** Erzeugt die 3x3-Ausweich-Wellen fuer die Live-Action-Phase einer Runde */
export function dodgeWavesForRound(
  seed: string,
  difficulty: 0 | 1 | 2,
  roundIdx: number,
  intent: BossIntent,
  agi: number,
  hasCloakBonus = false,
): DodgeWave[] {
  const rnd = mulberry32(hashSeed(`${seed}:dodge:${difficulty}:${roundIdx}`));
  const waveCount = intent.kind === "frost_breath" ? 4 : difficulty === 0 ? 3 : difficulty === 1 ? 3 : 4;
  const agiGrace = Math.min(150, Math.round(agi * 2.2)) + (hasCloakBonus ? 110 : 0);
  const baseWarn = intent.kind === "frost_breath" ? 720 : difficulty === 0 ? 880 : difficulty === 1 ? 790 : 720;
  const warnMs = baseWarn + agiGrace;

  const waves: DodgeWave[] = [];
  for (let w = 0; w < waveCount; w++) {
    const pool =
      intent.kind === "frost_breath"
        ? PATTERNS_FROST
        : intent.kind === "heavy" || difficulty === 2
          ? PATTERNS_HARD
          : PATTERNS_EASY;
    const danger = [...pool[Math.floor(rnd() * pool.length)]];
    const safe = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((i) => !danger.includes(i));
    // In der mittleren Welle spawnt ein goldener Bonus-Stern auf einem sicheren Feld!
    const bonusTile = w === 1 && safe.length > 0 ? safe[Math.floor(rnd() * safe.length)] : null;
    waves.push({ danger, warnMs, bonusTile });
  }
  return waves;
}

/** Berechnet den Kartenschaden / -wert eines Pets fuer Anzeige & Simulation */
export function cardPreviewValue(
  cardId: CardId,
  petStats: readonly [number, number, number, number],
  mod: ArenaModifier,
): { dmg?: number; block?: number; heal?: number; poison?: number } {
  const [str, agi, intel, vit] = petStats;
  const dm = mod.dmgMult ?? 1;
  const bb = mod.blockBonus ?? 0;
  const pb = mod.poisonBonus ?? 0;
  const hb = mod.healBonus ?? 0;

  switch (cardId) {
    case "strike":
      return { dmg: Math.round((15 + str * 0.42) * dm) };
    case "guard":
      return { block: 13 + Math.round(vit * 0.3) + bb };
    case "poison":
      return { dmg: Math.round((9 + intel * 0.25) * dm), poison: 5 + pb };
    case "shatter":
      return { dmg: Math.round((14 + intel * 0.38) * dm) };
    case "focus":
      return { dmg: Math.round((10 + agi * 0.32) * dm) };
    case "snack":
      return { heal: 14 + Math.round(vit * 0.22) + hb };
    case "double":
      return { dmg: Math.round((13 + str * 0.35) * 2 * dm) };
    case "nova":
      return { dmg: Math.round((27 + Math.max(str, agi, intel, vit) * 0.5) * dm) };
    case "eq_head":
      return { dmg: Math.round((16 + intel * 0.42) * dm), poison: 4 + pb };
    case "eq_face":
      return {};
    case "eq_neck":
      return { heal: 10 + Math.round(vit * 0.16) + hb, block: 10 + bb };
    case "eq_back":
      return { block: 12 + Math.round(agi * 0.2) + bb };
    case "eq_body":
      return { block: 18 + Math.round(vit * 0.25) + bb };
    case "eq_badge":
      return {};
    case "eq_gear":
      return { dmg: Math.round((30 + str * 0.55) * dm) };
  }
}

export function simulateHybridBattle(
  seed: string,
  difficulty: 0 | 1 | 2,
  petStats: readonly [number, number, number, number],
  equipSlots: readonly number[],
  turns: readonly TurnInput[],
): BattleSummary {
  const boss = BOSSES[difficulty];
  const mod = battleModifier(seed, difficulty);
  const critRnd = mulberry32(hashSeed(`${seed}:crit:${difficulty}`));
  const petMaxHp = petMaxHpFor(petStats);
  const [str, agi, intel, vit] = petStats;

  let petHp = petMaxHp;
  let bossHp = boss.maxHp;
  let poison = 0;
  let bossBlock = 0;
  let armorBroken = difficulty !== 1;
  let enraged = false;
  const statUse: [number, number, number, number] = [0, 0, 0, 0];
  const rounds: TurnLog[] = [];

  for (let i = 0; i < Math.min(turns.length, boss.maxRounds); i++) {
    if (petHp <= 0 || bossHp <= 0) break;
    const t = turns[i];
    const hand = handForRound(seed, difficulty, i, equipSlots);
    const intent = bossIntentForRound(seed, difficulty, i, enraged);

    let energy = 3 + (mod.extraEnergy ?? 0);
    let petBlock = 0;
    let dmgToBoss = 0;
    let healPet = 0;
    let nextBoost = 1;
    let roundBoost = 1;
    let guaranteedCrit = false;
    let critCount = 0;
    let note: string | undefined;
    const used = new Set<CardId>();
    const playedCards: CardId[] = [];

    const critChance = 0.12 + Math.min(0.25, (agi + intel) * 0.0014);

    for (const cid of t.cards) {
      if (!hand.includes(cid) || used.has(cid)) continue;
      const def = CARDS[cid];
      if (!def || def.cost > energy) continue;
      energy -= def.cost;
      used.add(cid);
      playedCards.push(cid);
      statUse[def.stat]++;

      const val = cardPreviewValue(cid, petStats, mod);
      const breaksArmor = cid === "shatter" || cid === "nova" || cid === "eq_head" || cid === "eq_gear";

      if (cid === "eq_face") {
        energy += 1;
        guaranteedCrit = true;
      }
      if (cid === "eq_badge") {
        roundBoost = 1.45;
      }
      if (val.block) petBlock += val.block;
      if (val.heal) healPet += val.heal;
      if (val.poison) poison += val.poison;

      if (val.dmg && val.dmg > 0) {
        let hit = Math.round(val.dmg * nextBoost * roundBoost);
        nextBoost = 1;

        const isCrit = guaranteedCrit || critRnd() < (cid === "double" ? critChance + 0.15 : critChance);
        guaranteedCrit = false;
        if (isCrit) {
          hit = Math.round(hit * 1.45);
          critCount++;
        }

        // Boss-Block durchbrechen oder reduzieren
        if (breaksArmor && bossBlock > 0) {
          bossBlock = 0;
          note = note ?? "Boss-Schild zerschmettert!";
        } else if (bossBlock > 0) {
          const absorbed = Math.min(bossBlock, hit);
          bossBlock -= absorbed;
          hit -= absorbed;
        }

        // Kristall-Golem Spezialmechanik
        if (difficulty === 1) {
          if (!armorBroken) {
            if (breaksArmor) {
              armorBroken = true;
              hit = Math.round(hit * 1.35);
              note = "KRISTALL-RÜSTUNG ZERBROCHEN! (+25% DMG ab jetzt)";
            } else {
              hit = Math.max(4, hit - 5);
            }
          } else {
            hit = Math.round(hit * 1.25);
          }
        }

        dmgToBoss += hit;
      }

      if (cid === "focus") {
        nextBoost = 1.5;
      }
    }

    // Gift-Schaden am Ende des Spieler-Zugs
    let poisonDmg = 0;
    if (poison > 0 && bossHp - dmgToBoss > 0) {
      poisonDmg = poison;
      poison = Math.max(0, poison - 1);
    }

    bossHp = Math.max(0, bossHp - dmgToBoss - poisonDmg);

    // Boss-Zug & Live-Ausweichen (nur wenn Boss noch lebt!)
    const dodgeScore = Math.max(0, Math.min(100, Math.round(Number(t.dodgeScore) || 0)));
    const perfectDodge = bossHp > 0 && dodgeScore >= 95;
    let counterDmg = 0;
    let dmgToPetRaw = 0;
    let blockedDmg = 0;
    let dmgToPet = 0;
    let bossHeal = 0;

    if (bossHp > 0) {
      if (t.bonusPicked) healPet += 5;

      // Ausweichen reduziert eingehenden Schaden massiv!
      const dodgeFactor = perfectDodge ? 0.15 : 1 - (dodgeScore / 100) * 0.72;
      dmgToPetRaw = Math.round(intent.dmg * dodgeFactor);
      blockedDmg = Math.min(petBlock, dmgToPetRaw);
      dmgToPet = Math.max(0, dmgToPetRaw - blockedDmg);

      if (perfectDodge) {
        counterDmg = 8 + Math.round(agi * 0.28 + str * 0.1);
        bossHp = Math.max(0, bossHp - counterDmg);
        note = note ?? `PERFEKT AUSGEWICHEN! Konter-Schlag (${counterDmg} DMG)!`;
      }

      if (bossHp > 0) {
        if (intent.bossHeal > 0) {
          bossHeal = intent.bossHeal;
          bossHp = Math.min(boss.maxHp, bossHp + bossHeal);
          note = note ?? `Wald-Schleim heilt sich um +${bossHeal} HP!`;
        }
        if (intent.bossBlock > 0) {
          bossBlock = intent.bossBlock;
        }
      }
    }

    petHp = Math.min(petMaxHp, Math.max(0, petHp + healPet - dmgToPet));

    // Eis-Drache Wut-Phase unter 50% HP
    if (difficulty === 2 && !enraged && bossHp > 0 && bossHp <= boss.maxHp * 0.5) {
      enraged = true;
      note = note ?? "EIS-WUT AKTIVIERT! Drache greift +20% härter an!";
    }

    rounds.push({
      round: i + 1,
      playedCards,
      intent,
      dmgToBoss,
      poisonDmg,
      counterDmg,
      dmgToPetRaw,
      blockedDmg,
      dmgToPet,
      healPet,
      bossHeal,
      dodgeScore,
      perfectDodge,
      critCount,
      armorBroken,
      enraged,
      note,
      petHpAfter: petHp,
      bossHpAfter: bossHp,
      poisonAfter: poison,
      bossBlockAfter: bossBlock,
    });
  }

  const finished = bossHp === 0 || petHp === 0 || rounds.length >= boss.maxRounds;
  const won = finished && (bossHp === 0 || (petHp > 0 && petHp / petMaxHp >= bossHp / boss.maxHp));
  const hpBonus = won ? Math.round((petHp / petMaxHp) * (12 + difficulty * 10)) : 0;
  const xp = Math.min(120, won ? boss.baseWinXp + hpBonus : boss.loseXp);

  let focusStat: StatIdx = 0;
  for (let i = 1; i < 4; i++) {
    if (statUse[i] > statUse[focusStat]) focusStat = i as StatIdx;
  }

  return {
    finished,
    won,
    petHp,
    petMaxHp,
    bossHp,
    bossMaxHp: boss.maxHp,
    poison,
    bossBlock,
    armorBroken,
    enraged,
    modifier: mod,
    xp,
    focusStat,
    rounds,
  };
}

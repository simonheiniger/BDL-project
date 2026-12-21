// Wochen-Challenge: jede Woche ein Minispiel mit demselben Seed fuer alle, Bestwert pro Pet zaehlt.
// Nur Spiele, die der Server nachspielt (Score kommt aus der Simulation, nicht vom Browser) -> fair fuer Preise.
// Bewusst ohne Node-Abhaengigkeiten: laeuft auf dem Server und (fuer Anzeige/Countdown) im Browser.
import type { GameKind } from "./_games.js";

const WEEK_MS = 7 * 24 * 3600 * 1000;
// Montag, 5. Januar 2026, 00:00 UTC = Woche 0 der Rotation (ISO-Wochen beginnen montags)
const EPOCH = Date.UTC(2026, 0, 5);

/** Rotation der Wochen-Spiele. Nur hinten anfuegen, sonst wechseln laufende Wochen ihr Spiel. */
export const WEEKLY_GAMES = ["snake", "tetris", "breakout", "space", "tower", "flappy"] as const satisfies readonly GameKind[];
export type WeeklyGame = (typeof WEEKLY_GAMES)[number];

/** Laufende Wochennummer seit EPOCH (0, 1, 2, ...) */
export const weekIndex = (now = Date.now()) => Math.floor((now - EPOCH) / WEEK_MS);
export const weekStart = (index: number) => EPOCH + index * WEEK_MS;
export const weekEnd = (index: number) => weekStart(index + 1);
export const weeklyGame = (index: number): WeeklyGame => WEEKLY_GAMES[((index % WEEKLY_GAMES.length) + WEEKLY_GAMES.length) % WEEKLY_GAMES.length];

/**
 * Ranglisten-Wert aus dem nachgespielten Ergebnis. Hoeher = besser.
 * Gleichstand: wer frueher in der Woche eingereicht hat, liegt vorne (siehe rankValue).
 */
export function challengeScore(kind: WeeklyGame, res: Record<string, unknown>): number {
  const n = (k: string) => Number(res[k] ?? 0) || 0;
  switch (kind) {
    case "snake":
      return n("score");
    case "tetris":
      return n("score");
    case "breakout":
      return n("score");
    case "space":
      return n("kills") * 10 + n("ufos") * 50 + n("wave") * 100;
    case "tower":
      return n("stacked") * 10 + n("perfects") * 5;
    case "flappy":
      return n("rounds");
  }
}

/** Sortierwert fuer die Rangliste: Score vorne, frueheres Einreichen als Gleichstand-Entscheid */
export function rankValue(score: number, submittedAt: number, index: number): number {
  const secLeft = Math.max(0, Math.floor((weekEnd(index) - submittedAt) / 1000)); // < 604800
  return score * 1_000_000 + secLeft;
}
export const scoreFromRank = (value: number) => Math.floor(value / 1_000_000);

/**
 * Bonus-XP fuer Platz 1, 2, 3 der Vorwoche (1200 / 900 / 600 XP).
 * Ausgezahlt in 300-XP-Paketen als BattleResult (PetProgression.claimBattle, max. 300 XP pro Call, 900 XP/Tag),
 * weil das auch das Handy (Caretaker) einloesen darf; kostet die Kampf-Gebuehr der Stufe 0 pro Paket.
 */
export const WEEKLY_REWARD_XP = [1200, 900, 600] as const;
export const WEEKLY_CHUNK_MAX_XP = 300;
export function weeklyXpChunks(totalXp: number): number[] {
  const out: number[] = [];
  let rem = Math.max(0, Math.round(totalXp));
  while (rem > 0) {
    const part = Math.min(WEEKLY_CHUNK_MAX_XP, rem);
    out.push(part);
    rem -= part;
  }
  return out;
}
export const weeklyClaimNonceKey = (chainId: number, week: number, petId: string, chunkIdx: number) =>
  chunkIdx === 0 ? `bdl-weekly:${chainId}:${week}:${petId}` : `bdl-weekly:${chainId}:${week}:${petId}:${chunkIdx}`;
export const endlessWeeklyClaimNonceKey = (chainId: number, week: number, petId: string, chunkIdx: number) =>
  `bdl-endless-weekly:${chainId}:${week}:${petId}:${chunkIdx}`;
/** Spiele, die AGI trainieren (focusStat 1), alle anderen INT (2) – wie AGI_GAMES in _games.ts */
export const WEEKLY_AGI: ReadonlySet<WeeklyGame> = new Set(["snake", "breakout", "space", "tower", "flappy"]);

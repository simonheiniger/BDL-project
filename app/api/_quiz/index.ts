// Allgemeinwissens-Quiz, mehrsprachig. Deutsch ist Leitsprache: es bestimmt IDs und Reihenfolge.
// Neue Sprache: api/_quiz/<sprache>.ts anlegen (gleiche IDs) und unten in PACKS eintragen.
// Fehlt in einer Sprache eine Frage, kommt sie auf Deutsch.
import { DE } from "./de.js";
import type { QuizLangPack, QuizText } from "./types.js";

const PACKS: Record<string, QuizLangPack> = { de: DE };

/** Alle Fragen-IDs in fester Reihenfolge (Index = Fragen-Nummer im Runden-Seed, nur hinten anfuegen!) */
export const QUIZ_IDS = Object.keys(DE.questions);

/** Index der richtigen Antwort in QuizText.options (immer die erste) */
export const QUIZ_ANSWER = 0;

const pack = (lang: string | undefined) => PACKS[lang ?? "de"] ?? DE;

export function quizText(id: string, lang?: string): QuizText {
  return pack(lang).questions[id] ?? DE.questions[id];
}

/** Kategorie aus dem ID-Praefix ("geo-01" -> "geo"), uebersetzt */
export function quizCat(id: string, lang?: string): string {
  const key = id.split("-")[0];
  return pack(lang).cats[key] ?? DE.cats[key] ?? key;
}

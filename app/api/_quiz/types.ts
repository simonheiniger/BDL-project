// Gemeinsame Typen fuer die Quiz-Sprachpakete (api/_quiz/<sprache>.ts)

export type QuizText = { q: string; options: [string, string, string, string]; why: string };

/** Ein Sprachpaket: Kategorienamen + alle Fragen, Schluessel = sprachneutrale Fragen-ID (z. B. "geo-01") */
export type QuizLangPack = { cats: Record<string, string>; questions: Record<string, QuizText> };

/** Frage kompakt schreiben: richtige Antwort zuerst */
export const T = (q: string, options: [string, string, string, string], why: string): QuizText => ({ q, options, why });

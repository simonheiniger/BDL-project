// Mehrsprachigkeit: Texte liegen in src/locales/<sprache>/<bereich>.json, im Code nur Schluessel ueber t().
// Neue Sprache: Ordner kopieren (z. B. locales/en), uebersetzen, unten in SUPPORTED + RESOURCES eintragen.
// Fehlt ein Text in einer Sprache, zeigt die App den deutschen (fallbackLng).
import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";

import deCommon from "./locales/de/common.json";
import deCompanion from "./locales/de/companion.json";
import deDuel from "./locales/de/duel.json";
import deBoss from "./locales/de/boss.json";
import deErrors from "./locales/de/errors.json";
import deCompete from "./locales/de/compete.json";

export const SUPPORTED = ["de"] as const;
export type Lang = (typeof SUPPORTED)[number];

const RESOURCES = {
  de: { common: deCommon, companion: deCompanion, duel: deDuel, boss: deBoss, errors: deErrors, compete: deCompete },
};

/** Formatierungs-Locale pro Sprache (Zahlen, Datum). Deutsch bleibt bei der Schweizer Schreibweise. */
const FORMAT_LOCALE: Record<Lang, string> = { de: "de-CH" };

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: RESOURCES,
    supportedLngs: SUPPORTED,
    fallbackLng: "de",
    nonExplicitSupportedLngs: true, // de-AT, de-DE ... -> de
    defaultNS: "common",
    interpolation: { escapeValue: false }, // React escaped selbst
    detection: { order: ["localStorage", "navigator"], lookupLocalStorage: "bdl.lang", caches: ["localStorage"] },
    returnNull: false,
  });

/** Aktuelle Sprache (eine der SUPPORTED) */
export const currentLang = (): Lang => (SUPPORTED as readonly string[]).includes(i18n.resolvedLanguage ?? "") ? (i18n.resolvedLanguage as Lang) : "de";

const locale = () => FORMAT_LOCALE[currentLang()];
export const fmtDate = (d: Date | number) => new Date(d).toLocaleDateString(locale());
export const fmtNumber = (n: number, digits?: number) =>
  n.toLocaleString(locale(), digits === undefined ? undefined : { minimumFractionDigits: digits, maximumFractionDigits: digits });

/**
 * Fehlertext einer API-Antwort: Server schickt `code` (z. B. "GAS_DAILY_LIMIT") + deutschen `error` als Rueckfall.
 * Uebersetzung liegt in locales/<sprache>/errors.json unter dem Code.
 */
export function apiErrorText(body: { code?: string; error?: string } | null | undefined, fallback: string): string {
  const text = body?.error ?? fallback;
  // Code kommt vom Server (nicht statisch bekannt) -> ungetypt nachschlagen, sonst deutscher Text
  return body?.code ? (i18n.t as (k: string, o: object) => string)(body.code, { ns: "errors", defaultValue: text }) : text;
}

export default i18n;

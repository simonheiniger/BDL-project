// Typisierte Uebersetzungsschluessel: ein Tippfehler in t("...") faellt schon beim Typecheck auf.
import type common from "./locales/de/common.json";
import type companion from "./locales/de/companion.json";
import type duel from "./locales/de/duel.json";
import type boss from "./locales/de/boss.json";
import type errors from "./locales/de/errors.json";
import type compete from "./locales/de/compete.json";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "common";
    resources: { common: typeof common; companion: typeof companion; duel: typeof duel; boss: typeof boss; errors: typeof errors; compete: typeof compete };
  }
}

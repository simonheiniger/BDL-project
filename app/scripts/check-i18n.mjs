// Prueft umgestellte Dateien auf fest einprogrammierte UI-Texte (statt t("...")).
//   npm run i18n:check
// Nach der Umstellung einer weiteren Datei: Pfad unten in MIGRATED eintragen.
// Gemeldet wird: Text zwischen JSX-Tags, title/placeholder/aria-label/alt mit Text, String-Literale mit Umlauten.
// Bewusst erlaubte Texte (Markenname, Symbole): ALLOW.
import { readFileSync } from "node:fs";

const MIGRATED = [
  "src/companion/Companion.tsx",
  "src/components/DuelPanel.tsx",
  "src/components/BattleArena.tsx",
  "src/components/VampireBossArena.tsx",
  "src/components/WeeklyChallenge.tsx",
];

const ALLOW = [/^BDL Pets?$/, /^VS$/, /^[✕⋯·→›★☆▶↻←\s\d%:./×+-]*$/, /^ETH$/, /^HP$/, /^XP$/];
// Signatur-Text fuer "Meine Punkte" ist Server-Protokoll (muss mit api/duel.ts uebereinstimmen), keine Anzeige
const IGNORE_LINE = [/myScoresMessage/, /BDL Pets – meine Duell-Punkte/, /^\s*(\/\/|\*|\/\*)/];

const allowed = (text) => ALLOW.some((re) => re.test(text.trim()));
// Treffer mit Code-Zeichen sind Vergleiche (a > b && c < d), kein JSX-Text
const looksLikeCode = (text) => /&&|\|\||[=();[\]?]|^\s*\w+\s*$/.test(text);
let problems = 0;

// Optional: einzelne Dateien pruefen (node scripts/check-i18n.mjs pfad/datei.tsx)
const FILES = process.argv.length > 2 ? process.argv.slice(2) : MIGRATED;

for (const file of FILES) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    if (IGNORE_LINE.some((re) => re.test(line))) return;
    const hits = [];
    // >Text< zwischen Tags (auch am Zeilenende vor einem Tag)
    for (const m of line.matchAll(/>([^<>{}]*[A-Za-zÄÖÜäöü]{2,}[^<>{}]*)</g)) hits.push(m[1]);
    // Zeile, die nur aus JSX-Text besteht (mehrzeiliger Text)
    const bare = /^\s*([A-ZÄÖÜa-zäöü][^<>{}=;()]* [^<>{}=;()]*[A-Za-zäöü.!?…])\s*$/.exec(line);
    if (bare && !/^\s*(return|const|let|import|export|type|if|else|case|default)\b/.test(line)) hits.push(bare[1]);
    // Attribute mit festem Text
    for (const m of line.matchAll(/\b(?:title|placeholder|aria-label|alt)="([^"]*[A-Za-zÄÖÜäöü]{2,}[^"]*)"/g)) hits.push(m[1]);
    // String-Literale mit Umlauten (deutsche Texte)
    for (const m of line.matchAll(/(["'`])([^"'`]*[äöüÄÖÜß][^"'`]*)\1/g)) hits.push(m[2]);
    for (const h of hits) {
      if (allowed(h) || looksLikeCode(h)) continue;
      problems++;
      console.log(`${file}:${i + 1}  ${h.trim().slice(0, 90)}`);
    }
  });
}

if (problems > 0) {
  console.log(`\n${problems} fest einprogrammierte Texte gefunden – bitte nach src/locales/de/*.json verschieben.`);
  process.exit(1);
}
console.log(`i18n ok: ${FILES.length} Dateien ohne fest einprogrammierte Texte.`);

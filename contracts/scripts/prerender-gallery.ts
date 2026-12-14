import { ethers } from "hardhat";
import fs from "fs";
import path from "path";

/**
 * Galerie fuer die App vorrendern: Der PetRenderer (gleicher Code wie on-chain) erzeugt jedes Bild einmal,
 * die App laedt danach nur statische Dateien statt 33 teure tokenURI-Aufrufe.
 *
 *   npx hardhat run scripts/prerender-gallery.ts     -> app/public/gallery/*.svg + manifest.json
 */
const OUT = path.join(__dirname, "../../app/public/gallery");

// Spezies-Gen (PetRenderer.speciesOf): alte 15 Arten = Untergrenze + 1500 (nie zu neuer Art umgeleitet),
// Arten 15..22 = 2000 * k, Arten 23..30 = 2000 * k + 500 (Basis Katze, (g / 100) % 20 = 0 bzw. 5 -> umgeleitet)
const ks = [0, 1, 2, 3, 4, 5, 6, 7];
const SP = [...[0, 9, 18, 27, 35, 42, 46, 51, 57, 62, 67, 75, 82, 88, 94].map((v) => v + 1500), ...ks.map((k) => 2000 * k), ...ks.map((k) => 2000 * k + 500)];
const SPECIES = ["Katze", "Fuchs", "Hase", "Bär", "Frosch", "Drache", "Giraffe", "Elefant", "Nashorn", "Krokodil", "Pinguin", "Eule", "Schildkröte", "Löwe", "Wolf", "Axolotl", "Nilpferd", "Otter", "Flamingo", "Oktopus", "Faultier", "Panda", "Igel", "Alpaka", "Papagei", "Strauss", "Hund", "Fledermaus", "Waschbär", "Schlange", "Maus"];
const mk = (pal: number, body: number, ears: number, tail: number, eyes = 0, pattern = 0, bg = 1) =>
  [pal, SP[body], SP[ears], eyes, 0, pattern, bg, SP[tail], 0, 0, 0, 0, 0, 20 | (20 << 5) | (20 << 10)].reduce(
    (a, v, i) => a | (BigInt(v) << BigInt(16 * i)),
    0n,
  );
// Fell (PetFur): Gen 8 Zeichnung, 9+10 Seed, 11 Abzeichen, 12 Fleckfarbe, 13 Farbton (20 = unveraendert)
const fur = (dna: bigint, marking: number, badge = 0, spot = 0, seed = 0x5eed) =>
  [marking, seed, seed * 7, badge, spot, 20 | (20 << 5) | (20 << 10)].reduce((a, v, i) => a | (BigInt(v & 0xffff) << BigInt(16 * (8 + i))), dna);
const PAL = [0, 2, 2, 4, 3, 81, 0, 1, 1, 3, 1, 0, 3, 0, 1, 3, 1, 4, 3, 5, 0, 0, 4, 1, 4, 0, 2, 3, 1, 2, 0];
const BG = [0, 1, 2, 3, 4, 5, 0, 1, 5, 4, 4, 2, 1, 0, 2, 4, 3, 4, 5, 4, 0, 1, 2, 1, 2, 3, 0, 4, 5, 1, 2];

type Item = { label: string; dna: bigint; level?: number; generation?: number; item?: number };
const SECTIONS: [string, Item[]][] = [
  ["Arten (reinrassig)", SPECIES.map((n, i) => ({ label: n, dna: i === 10 ? fur(mk(1, i, i, i, 0, 0, BG[i]), 0, 0, 0, 0) & ~(0xffffn << (16n * 13n)) : mk(PAL[i], i, i, i, i % 3 === 0 ? 3 : 0, 0, BG[i]) }))],
  [
    "Mischlinge (nur durch Fusion)",
    [
      { label: "Wolf + Fuchsohren + Löwenschwanz", dna: mk(1, 14, 1, 13), generation: 2 },
      { label: "Löwe + Elefantenohren + Krokodilschwanz", dna: mk(2, 13, 7, 9), generation: 2 },
      { label: "Pinguin + Eulenohren + Fuchsschwanz", dna: mk(5, 10, 11, 1), generation: 2 },
      { label: "Krokodil + Drachenhörner + Katzenschwanz", dna: mk(3, 9, 5, 0), generation: 2 },
      { label: "Bär + Froschaugen + Drachenschwanz", dna: mk(4, 3, 4, 5), generation: 2 },
      { label: "Panda + Axolotl-Kiemen + Otterschwanz", dna: mk(0, 21, 15, 17), generation: 2 },
      { label: "Igel + Flamingo-Schopf + Nilpferdschwanz", dna: mk(2, 22, 18, 16), generation: 2 },
      { label: "Waschbär + Mausohren + Papageienschwanz", dna: mk(1, 28, 30, 24), generation: 2 },
    ],
  ],
  [
    "Evolution",
    [
      { label: "Ei (Lv 1)", dna: mk(2, 1, 1, 1), level: 1 },
      { label: "Baby (Lv 3)", dna: mk(2, 1, 1, 1), level: 3 },
      { label: "Erwachsen (Lv 8)", dna: mk(2, 1, 1, 1), level: 8 },
      { label: "Held (Lv 20)", dna: mk(2, 1, 1, 1, 5, 0, 2), level: 20 },
      { label: "Mythisch (Lv 50)", dna: mk(2, 1, 1, 1, 5, 0, 2), level: 50 },
    ],
  ],
  [
    "Fellzeichnung & Abzeichen (jedes Pet einzigartig)",
    [
      { label: "Tupfen", dna: fur(mk(5, 7, 7, 7), 25, 0, 1) },
      { label: "Leopard", dna: fur(mk(0, 13, 13, 13), 40, 0, 6) },
      { label: "Kuhflecken", dna: fur(mk(1, 3, 3, 3), 50, 0, 1) },
      { label: "Zebra", dna: fur(mk(1, 0, 0, 0), 62, 0, 1) },
      { label: "Sattel", dna: fur(mk(3, 14, 14, 14), 75, 0, 5) },
      { label: "Scheckig", dna: fur(mk(2, 6, 6, 6), 85, 0, 4) },
      { label: "Sommersprossen", dna: fur(mk(2, 1, 1, 1), 95, 0, 5) },
      { label: "Socken", dna: fur(mk(4, 0, 0, 0), 0, 30) },
      { label: "Augenringe", dna: fur(mk(1, 14, 14, 14), 0, 31) },
      { label: "Blesse", dna: fur(mk(0, 3, 3, 3), 0, 32) },
      { label: "Schwanzspitze", dna: fur(mk(2, 1, 1, 1), 0, 33) },
      { label: "Ohrenspitzen", dna: fur(mk(5, 14, 14, 14), 0, 34, 1) },
      { label: "Brustlatz", dna: fur(mk(0, 13, 13, 13), 0, 35) },
    ],
  ],
  [
    "Seltene Farben, Muster & Cosmetics",
    [
      { label: "Galaxie", dna: mk(93, 5, 5, 5, 3, 0, 2) },
      { label: "Gold", dna: mk(98, 13, 13, 13, 5, 0, 5) },
      // Muster-Gen in Prozent-Bereichen (PetRenderer.look): 60 Punkte, 80 Tigerstreifen, 95 Herz
      { label: "Punkte", dna: mk(5, 2, 2, 2, 0, 60, 4) },
      { label: "Tigerstreifen", dna: mk(2, 0, 0, 0, 0, 80, 0) },
      { label: "Herz-Muster", dna: mk(4, 3, 3, 3, 4, 95, 3) },
      { label: "Zylinder", dna: mk(1, 10, 10, 10), item: 1 },
      { label: "Sonnenbrille", dna: mk(2, 1, 1, 1), item: 2 },
      { label: "Krone", dna: mk(2, 13, 13, 13), item: 3 },
      { label: "Schal", dna: mk(5, 6, 6, 6), item: 4 },
      { label: "Flügel", dna: mk(3, 7, 7, 7), item: 5 },
    ],
  ],
];

async function main() {
  const decor = await ethers.deployContract("PetDecor");
  const bodies = await ethers.deployContract("SpriteBodies", [await (await ethers.deployContract("SpriteBodies2")).getAddress()]);
  const extras = await ethers.deployContract("SpriteExtras");
  const spriteCosmetics = await ethers.deployContract("SpriteCosmetics");
  const fur = await ethers.deployContract("PetFur");
  const wear = await ethers.deployContract("PetWear");
  const r = await ethers.deployContract("PetRenderer", [await decor.getAddress(), await bodies.getAddress(), await extras.getAddress(), await spriteCosmetics.getAddress(), await fur.getAddress(), await wear.getAddress(), ethers.ZeroAddress] /* nur svg(), kein Kleiderschrank */);
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const manifest: { title: string; items: { label: string; file: string }[] }[] = [];
  let n = 0;
  for (const [title, items] of SECTIONS) {
    const entries = [];
    for (const it of items) {
      const pet = { stats: [10, 10, 10, 10], focus: [0, 0, 0, 0], level: it.level ?? 8, xp: 0, lastAction: 0, dayStart: 0, actionsToday: 0, fusionCount: 0, generation: it.generation ?? 1, equipped: 0, dna: it.dna };
      const file = `${String(++n).padStart(2, "0")}.svg`;
      fs.writeFileSync(path.join(OUT, file), await r.svg(pet, it.item ?? 0));
      entries.push({ label: it.label, file });
    }
    manifest.push({ title, items: entries });
  }
  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`${n} Bilder -> ${path.relative(process.cwd(), OUT)}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

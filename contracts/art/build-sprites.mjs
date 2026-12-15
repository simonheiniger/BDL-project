// Pixel-Art-Generator: zeichnet alle Sprites (32x32, Chibi-Stil) und schreibt sie als
// kompakte Nibble-Daten (4 Bit pro Pixel) in Solidity-Contracts.
//
//   node art/build-sprites.mjs        -> contracts/pixel/SpriteBodies.sol + SpriteExtras.sol
//                                        + art/out/preview.txt (ASCII-Vorschau)
//
// Farb-Indizes (siehe PetRenderer._style): 0 transparent, 1 Kontur, 2 Fell, 3 Fell hell, 4 Fell dunkel,
// 5 weiss, 6 rosa, 7 gelb, 8 schwarz, 9 rot, 10 gruen, 11 cyan, 12 silber, 13 braun, 14 orange
//
// Feste Anker (alle Arten gleich -> Ohren/Schwanz/Cosmetics passen bei Mischlingen pixelgenau):
//   Kopf  ~ Spalten 8..23, Zeilen 7..19      Augen 3x3 bei (11,11) und (18,11)
//   Mund  Zeilen 16..18 um Spalte 15.5        Ohren-Ebene Zeilen 0..19, Schwanz-Ebene x 20..31 / y 13..28
import { writeFileSync, mkdirSync } from "node:fs";

const CH = { ".": 0, o: 1, b: 2, l: 3, d: 4, w: 5, p: 6, y: 7, k: 8, r: 9, g: 10, c: 11, s: 12, n: 13, e: 14 };
const SPECIES = ["Katze", "Fuchs", "Hase", "Baer", "Frosch", "Drache", "Giraffe", "Elefant", "Nashorn", "Krokodil", "Pinguin", "Eule", "Schildkroete", "Loewe", "Wolf", "Axolotl", "Nilpferd", "Otter", "Flamingo", "Oktopus", "Faultier", "Panda", "Igel", "Alpaka", "Papagei", "Strauss", "Hund", "Fledermaus", "Waschbaer", "Schlange", "Maus"];

// ------------------------------------------------------------------ Zeichen-Werkzeuge

const grid = (h = 32, w = 32) => Array.from({ length: h }, () => Array(w).fill("."));
const inb = (g, x, y) => y >= 0 && y < g.length && x >= 0 && x < g[0].length;
const set = (g, x, y, c) => inb(g, x, y) && (g[y][x] = c);
const get = (g, x, y) => (inb(g, x, y) ? g[y][x] : ".");

/** Ellipse (Pixelmitten-Test); gibt die Maske zurueck */
function ellipse(g, cx, cy, rx, ry, c, cond = () => true) {
  const m = new Set();
  for (let y = 0; y < g.length; y++)
    for (let x = 0; x < g[0].length; x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1 && cond(x, y)) {
        g[y][x] = c;
        m.add(y * 64 + x);
      }
    }
  return m;
}
function rect(g, x0, y0, x1, y1, c) {
  const m = new Set();
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inb(g, x, y)) (g[y][x] = c), m.add(y * 64 + x);
  return m;
}
/** Polygon (Pixelmitten in Polygon) */
function poly(g, pts, c) {
  const m = new Set();
  for (let y = 0; y < g.length; y++)
    for (let x = 0; x < g[0].length; x++) {
      const px = x + 0.5, py = y + 0.5;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) (g[y][x] = c), m.add(y * 64 + x);
    }
  return m;
}
/** Dicker Strich: Kreise entlang einer Punktfolge, Radius r0 -> r1 */
function stroke(g, pts, r0, r1, c) {
  const m = new Set();
  const n = 40;
  for (let s = 0; s <= n; s++) {
    const t = s / n;
    const seg = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1)));
    const lt = t * (pts.length - 1) - seg;
    const [ax, ay] = pts[seg], [bx, by] = pts[seg + 1];
    const cx = ax + (bx - ax) * lt, cy = ay + (by - ay) * lt;
    const r = r0 + (r1 - r0) * t;
    for (const k of ellipse(g, cx, cy, r, r, c)) m.add(k);
  }
  return m;
}
/** Kontur: alle Nachbarn (4er) der Maske, die nicht zur Maske gehoeren, werden 'o' */
function outline(g, mask, only = () => true) {
  for (const k of mask) {
    const x = k % 64, y = Math.floor(k / 64);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (inb(g, nx, ny) && !mask.has(ny * 64 + nx) && only(nx, ny)) g[ny][nx] = "o";
    }
  }
}
/** Schattierung: Fellpixel mit Kontur rechts/unten werden dunkel */
function shade(g, mask) {
  for (const k of mask) {
    const x = k % 64, y = Math.floor(k / 64);
    if (g[y][x] !== "b") continue;
    if (get(g, x + 1, y) === "o" || get(g, x, y + 1) === "o") g[y][x] = "d";
  }
}
const mirror = (g) => {
  for (const row of g) for (let x = 0; x < 16; x++) if (row[x] !== "." && row[31 - x] === ".") row[31 - x] = row[x];
};
/** ASCII-Stempel an Position */
function stamp(g, x0, y0, rows) {
  rows.forEach((r, dy) => [...r].forEach((c, dx) => c !== " " && c !== "_" && set(g, x0 + dx, y0 + dy, c)));
}

/** Handgezeichnetes, spiegelsymmetrisches Sprite: je Zeile die linke Haelfte (16 Zeichen) */
function symmetric(half) {
  const g = grid();
  half.forEach((r, y) => {
    if (r.length !== 16) throw new Error(`symmetric: Zeile ${y} hat ${r.length} Zeichen`);
    [...r].forEach((c, x) => ((g[y][x] = c), (g[y][31 - x] = c)));
  });
  return g;
}

// ------------------------------------------------------------------ Grundkoerper (Chibi)

const HEAD = { cx: 16, cy: 13.5, rx: 8.2, ry: 6.8 };

/** Standard-Koerper: Rumpf, Fuesse, Kopf, Bauch. Optionen fuer Spezies-Varianten */
function baseBody(o = {}) {
  const g = grid();
  const h = { ...HEAD, ...(o.head ?? {}) };
  const body = o.body ?? { cx: 16, cy: 23.5, rx: 6.2, ry: 5 };
  const back = o.behind?.(g); // Fluegel, Maehne ... hinter allem
  // Rumpf
  const bm = ellipse(g, body.cx, body.cy, body.rx, body.ry, "b");
  // Fuesse
  const feetY = o.feetY ?? [27, 29];
  const fm = new Set([...rect(g, 11, feetY[0], 13, feetY[1], o.feet ?? "b"), ...rect(g, 18, feetY[0], 20, feetY[1], o.feet ?? "b")]);
  if (o.neck) for (const k of rect(g, ...o.neck, "b")) bm.add(k);
  const torso = new Set([...bm, ...fm]);
  outline(g, torso, (x, y) => !(back && back.has(y * 64 + x)) || true);
  // Bauch
  if (o.belly !== false) ellipse(g, body.cx, body.cy + 0.8, body.rx * 0.55, body.ry * 0.6, o.bellyColor ?? "l", (x, y) => g[y][x] === "b");
  o.bodyExtra?.(g, torso);
  // Kopf mit eigener Kontur ueber dem Rumpf
  const hm = ellipse(g, h.cx, h.cy, h.rx, h.ry, "b");
  outline(g, hm);
  shade(g, torso);
  shade(g, hm);
  // Glanzpunkt
  if (o.shine !== false) {
    set(g, 11, 8, "w");
    set(g, 12, 8, "w");
    set(g, 10, 9, "w");
  }
  o.face?.(g, hm);
  return g;
}

const nose = (g, c = "k") => (set(g, 15, 15, c), set(g, 16, 15, c));
const muzzle = (g, c = "l", rx = 3.2, ry = 2.2, cy = 16.3) => ellipse(g, 16, cy, rx, ry, c, (x, y) => g[y][x] === "b" || g[y][x] === "d");

// ------------------------------------------------------------------ Koerper je Spezies

const bodies = [
  // 0 Katze: Schnurrhaare, rosa Naeschen
  () =>
    baseBody({
      face: (g) => {
        nose(g, "p");
        for (const y of [15, 17]) {
          set(g, 5, y, "k"), set(g, 6, y, "k");
          set(g, 25, y, "k"), set(g, 26, y, "k");
        }
      },
    }),
  // 1 Fuchs: weisse Schnauze/Wangen, schwarze Socken
  () =>
    baseBody({
      feet: "k",
      face: (g, hm) => {
        for (const k of hm) {
          const x = k % 64, y = Math.floor(k / 64);
          const cheek = y >= 15 && (Math.abs(x - 15.5) <= 3 || y >= 17);
          if (cheek && (g[y][x] === "b" || g[y][x] === "d")) g[y][x] = "w";
        }
        nose(g);
      },
    }),
  // 2 Hase: Hasenzaehne
  () =>
    baseBody({
      face: (g) => {
        nose(g, "p");
        set(g, 15, 18, "w"), set(g, 16, 18, "w");
      },
      bellyColor: "w",
    }),
  // 3 Baer: helle Schnauze, grosse Nase
  () =>
    baseBody({
      body: { cx: 16, cy: 23.5, rx: 7, ry: 5.2 },
      face: (g) => {
        muzzle(g);
        nose(g);
        set(g, 15, 14, "k"), set(g, 16, 14, "k");
      },
    }),
  // 4 Frosch: breiter flacher Kopf, Breitmaul (eigenes Maul -> kein Mund-Gen)
  () =>
    baseBody({
      head: { cy: 14.2, rx: 9.6, ry: 5.8 },
      body: { cx: 16, cy: 23.8, rx: 7, ry: 4.6 },
      face: (g) => {
        stamp(g, 9, 16, ["k            k", " kkkkkkkkkkkk "]);
        ellipse(g, 16, 19, 6, 1.6, "l", (x, y) => g[y][x] === "b" || g[y][x] === "d");
      },
    }),
  // 5 Drache: epische hochgeschwungene Drachenfluegel, echte Drachenschnauze mit Fangzaehnen (kein Mund-Gen),
  //    goldene Bauchplatten, markante Brauen, Krallen
  () =>
    baseBody({
      head: { cy: 13.0, rx: 7.8, ry: 6.2 },
      body: { cx: 16, cy: 23.6, rx: 6.3, ry: 5.0 },
      behind: (g) => {
        const m = new Set();
        // hochgeschwungene, spitze Drachenfluegel (lassen unten rechts Platz fuer den Drachenschwanz!)
        for (const pts of [
          [[10, 19], [5, 11], [0.5, 8], [2, 13], [0.5, 16], [4, 16.5], [2.5, 19.5], [6.5, 19.5], [10, 22]],
          [[22, 19], [27, 11], [31.5, 8], [30, 13], [31.5, 16], [28, 16.5], [29.5, 19.5], [25.5, 19.5], [22, 22]],
        ])
          for (const k of poly(g, pts, "e")) m.add(k);
        // dunkle Fluegelknochen und Rippen im eigenen Schuppen-Ton ('d')
        for (const seg of [
          [[10, 19], [5, 11], [1, 8]],
          [[9, 19.5], [1.5, 15.5]],
          [[9, 21], [3.5, 19]],
          [[22, 19], [27, 11], [31, 8]],
          [[23, 19.5], [30.5, 15.5]],
          [[23, 21], [28.5, 19]],
        ])
          for (const k of stroke(g, seg, 0.75, 0.55, "d")) m.add(k);
        outline(g, m);
        // spitze Fluegelklauen oben am Gelenk
        set(g, 5, 10, "w"), set(g, 26, 10, "w");
        return m;
      },
      bellyColor: "y",
      bodyExtra: (g) => {
        for (const y of [21, 23, 25, 27]) for (let x = 13; x <= 18; x++) if (g[y][x] === "y") g[y][x] = "e";
        // scharfe weisse Drachenkrallen
        for (const x of [11, 13, 18, 20]) set(g, x, 29, "w");
      },
      face: (g) => {
        // grimmige Drachen-Brauen ueber den 3x3-Augen
        for (const [x, y] of [[10, 9], [11, 9], [12, 9], [13, 10], [21, 9], [20, 9], [19, 9], [18, 10]]) set(g, x, y, "d");
        // plastische Drachenschnauze mit Nuestern und Fangzaehnen
        const sm = ellipse(g, 16, 16.4, 5.2, 2.5, "b", (x, y) => y >= 14);
        outline(g, sm, (x, y) => y >= 16);
        for (let x = 13; x <= 18; x++) set(g, x, 15, "l");
        set(g, 13, 15, "k"), set(g, 18, 15, "k");
        // Maul-Linie mit zwei scharfen Fangzaehnen
        for (let x = 12; x <= 19; x++) set(g, x, 17, "k");
        set(g, 11, 16, "k"), set(g, 20, 16, "k");
        set(g, 13, 18, "w"), set(g, 18, 18, "w");
      },
    }),
  // 6 Giraffe: langer Hals, Flecken
  () =>
    baseBody({
      head: { cy: 12.5, rx: 7.2, ry: 6 },
      body: { cx: 16, cy: 25, rx: 5.6, ry: 3.6 },
      neck: [13, 17, 18, 23],
      feetY: [27, 30],
      bodyExtra: (g, m) => {
        for (const k of m) {
          const x = k % 64, y = Math.floor(k / 64);
          if ((g[y][x] === "b" || g[y][x] === "l") && ((x >> 1) + (y >> 1) * 3) % 4 === 0) g[y][x] = "n";
        }
      },
      face: (g) => {
        muzzle(g, "l", 3, 2, 15.8);
        set(g, 14, 15, "k"), set(g, 17, 15, "k");
        set(g, 9, 9, "n"), set(g, 10, 9, "n"), set(g, 21, 10, "n");
      },
    }),
  // 7 Elefant: Ruessel + Stosszaehne (kein Mund-Gen)
  () =>
    baseBody({
      body: { cx: 16, cy: 23.5, rx: 7.2, ry: 5.2 },
      face: (g) => {
        const tm = stroke(g, [[16, 14], [16, 19], [16.5, 22], [18.5, 23.5]], 1.6, 1.1, "b");
        outline(g, tm, (x, y) => y > 15);
        set(g, 13, 18, "w"), set(g, 12, 19, "w");
        set(g, 19, 18, "w"), set(g, 20, 19, "w");
      },
    }),
  // 8 Nashorn: helle Schnauze + Horn
  () =>
    baseBody({
      body: { cx: 16, cy: 23.5, rx: 7.2, ry: 5.2 },
      face: (g) => {
        muzzle(g, "l", 4, 2.6, 16.6);
        const hm = poly(g, [[14, 15], [16.5, 8], [18, 15]], "w");
        outline(g, hm, (x, y) => g[y][x] !== "w");
        set(g, 14, 17, "k"), set(g, 17, 17, "k");
      },
    }),
  // 9 Krokodil (Chibi wie die anderen): runder Kopf, breite vorstehende Schnauze mit zwei Nuestern-Punkten und
  //    Zickzack-Grinsen, hohe Augenhoecker + flache Rueckenschuppen oben (Ohren-Ebene, Augen sitzen darauf), heller gerippter Bauch,
  //    Rueckenschuppen an den Flanken (kein Mund-Gen)
  () =>
    baseBody({
      head: { cy: 12.8, rx: 8.2, ry: 6.2 },
      body: { cx: 16, cy: 24, rx: 6.8, ry: 4.8 },
      bodyExtra: (g) => {
        for (const y of [22, 24, 26]) for (let x = 12; x <= 19; x++) if (g[y][x] === "l") g[y][x] = "b";
        for (const [x, y] of [[10, 21], [9, 23], [10, 25]]) set(g, x, y, "d"), set(g, 31 - x, y, "d");
        for (const x of [11, 13, 18, 20]) set(g, x, 29, "w");
      },
      face: (g) => {
        // breite Schnauze, die unten ueber den Kopf hinausragt
        const sm = ellipse(g, 16, 17.2, 6.4, 3.2, "b");
        outline(g, sm, (x, y) => y >= 17);
        // Nuestern: zwei Punkte
        set(g, 14, 15, "k"), set(g, 17, 15, "k");
        // Zickzack-Grinsen mit Zaehnchen
        for (let x = 11; x <= 20; x++) set(g, x, 18, "o");
        set(g, 10, 17, "o"), set(g, 21, 17, "o");
        for (const x of [12, 14, 17, 19]) set(g, x, 19, "w");
        for (const x of [13, 18]) set(g, x, 17, "w");
      },
    }),
  // 10 Pinguin (Tux-Anklang im Chibi-Stil der anderen): Gefieder in Fellfarbe, weisse Gesichtsmaske um Augen
  //    und Schnabel, weisser Bauch, kleiner oranger Schnabel (kein Mund-Gen), Flossen, orange Fuesse
  () =>
    baseBody({
      body: { cx: 16, cy: 23.2, rx: 7, ry: 5.6 },
      feet: "e",
      feetY: [28, 29],
      bellyColor: "w",
      behind: (g) => {
        const m = poly(g, [[10.5, 19], [5.5, 24.5], [8.5, 25], [11, 22.5]], "b");
        for (const k of [...m]) {
          const x = k % 64, y = Math.floor(k / 64);
          set(g, 31 - x, y, "b"), m.add(y * 64 + 31 - x);
        }
        outline(g, m);
        return m;
      },
      bodyExtra: (g) => ellipse(g, 16, 24, 4.8, 4.6, "w", (x, y) => g[y][x] === "b" || g[y][x] === "l" || g[y][x] === "d"),
      face: (g) => {
        const fur = (x, y) => g[y][x] === "b" || g[y][x] === "d";
        ellipse(g, 12.5, 12.6, 2.7, 2.9, "w", fur);
        ellipse(g, 19.5, 12.6, 2.7, 2.9, "w", fur);
        ellipse(g, 16, 16, 4.6, 2.6, "w", fur);
        stamp(g, 14, 15, ["eeee", " ee "]);
        set(g, 14, 15, "y"), set(g, 15, 15, "y");
      },
    }),
  // 11 Eule: Gesichtsscheiben, Schnabel, Fluegel, Brustfedern (kein Mund-Gen)
  () =>
    baseBody({
      body: { cx: 16, cy: 23.6, rx: 6.8, ry: 5.2 },
      feet: "e",
      feetY: [28, 29],
      bodyExtra: (g) => {
        for (const y of [22, 24, 26]) for (const x of [13, 15, 17]) if (g[y][x] === "l") set(g, x, y, "d"), set(g, x + 1, y + 1, "d");
        for (const x of [9, 22]) for (let y = 20; y <= 25; y++) if (g[y][x] !== "o") set(g, x, y, "d");
      },
      face: (g) => {
        for (const cx of [12.5, 19.5]) ellipse(g, cx, 12.6, 3.3, 3.1, "l", (x, y) => g[y][x] === "b" || g[y][x] === "d" || g[y][x] === "w");
        stamp(g, 15, 15, ["yy", "yy", " y"]);
      },
    }),
  // 12 Schildkroete: runder Chibi-Kopf, gewoelbter Panzer hinter dem Koerper (braun mit Waben-Platten,
  //    seitlich neben Wangen und Rumpf sichtbar), gelber Bauchpanzer mit Rillen
  () =>
    baseBody({
      body: { cx: 16, cy: 24, rx: 5, ry: 4.6 },
      feetY: [27, 29],
      behind: (g) => {
        const sm = ellipse(g, 16, 22.2, 9.8, 7, "n", (x, y) => y >= 15 && y <= 28);
        outline(g, sm);
        // Waben: 2x2-Platten in versetzten Reihen, dazwischen Fugen im Panzer-Braun
        for (const k of sm) {
          const x = k % 64, y = Math.floor(k / 64);
          const row = Math.floor((y - 13) / 3);
          const col = Math.floor((x + (row % 2 ? 2 : 0)) / 4);
          const inPlate = (y - 13) % 3 !== 2 && (x + (row % 2 ? 2 : 0)) % 4 !== 3;
          if (inPlate) g[y][x] = "e";
        }
        return sm;
      },
      belly: false,
      bodyExtra: (g) => {
        ellipse(g, 16, 24.3, 3.3, 3.6, "y", (x, y) => g[y][x] === "b");
        for (const y of [23, 25]) for (let x = 12; x <= 20; x++) if (g[y][x] === "y") g[y][x] = "e";
      },
    }),
  // 13 Loewe: Maehne (hinter dem Kopf), helle Schnauze
  () =>
    baseBody({
      behind: (g) => {
        const m = new Set();
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2;
          for (const k of ellipse(g, 16 + Math.cos(a) * 8.6, 13.5 + Math.sin(a) * 7.4, 2.6, 2.6, "n")) m.add(k);
        }
        for (const k of ellipse(g, 16, 13.5, 9.5, 8.2, "n")) m.add(k);
        outline(g, m);
        return m;
      },
      face: (g) => {
        muzzle(g);
        nose(g);
      },
    }),
  // 14 Wolf: weisse Maske + Brustpelz, dunkle Nase
  () =>
    baseBody({
      feetY: [27, 30],
      bodyExtra: (g) => {
        stamp(g, 12, 19, ["wwwwwwww", " wwwwww ", "  wwww  ", "   ww   "]);
      },
      face: (g, hm) => {
        for (const k of hm) {
          const x = k % 64, y = Math.floor(k / 64);
          const brow = y === 9 && (x === 11 || x === 12 || x === 19 || x === 20);
          if ((y >= 15 || brow) && (g[y][x] === "b" || g[y][x] === "d")) g[y][x] = "w";
        }
        nose(g);
        set(g, 15, 14, "k"), set(g, 16, 14, "k");
        // grimmige Augenbrauen -> unterscheidet Wolf klar vom Fuchs
        for (const [x, y] of [[11, 9], [12, 9], [13, 10], [20, 9], [19, 9], [18, 10]]) set(g, x, y, "k");
      },
    }),
  // 15 Axolotl: breiter Kopf, Sommersprossen, rosa Baeckchen (Kiemen = Ohren-Ebene)
  () =>
    baseBody({
      head: { cy: 13.8, rx: 9.4, ry: 6.4 },
      body: { cx: 16, cy: 23.8, rx: 6.6, ry: 4.8 },
      bellyColor: "p",
      face: (g) => {
        for (const [x, y] of [[10, 15], [9, 16], [22, 15], [23, 16]]) set(g, x, y, "d");
        for (const [x, y] of [[14, 9], [17, 8], [19, 9]]) set(g, x, y, "d");
      },
    }),
  // 16 Nilpferd: riesige breite Schnauze (breiter als der Kopf) mit grossen Nasenloechern, Zaehnchen (kein Mund-Gen)
  () =>
    baseBody({
      head: { cy: 12.8, rx: 7.6, ry: 6.2 },
      body: { cx: 16, cy: 23.8, rx: 8, ry: 5.2 },
      feetY: [27, 29],
      face: (g) => {
        const mm = ellipse(g, 16, 17, 9.2, 3.6, "l", (x, y) => y >= 14);
        outline(g, mm, (x, y) => g[y][x] === "." || g[y][x] === "b" || g[y][x] === "d" || g[y][x] === "o");
        for (const k of mm) {
          const x = k % 64, y = Math.floor(k / 64);
          if (g[y][x] === "l" && (get(g, x + 1, y) === "o" || get(g, x, y + 1) === "o")) g[y][x] = "d";
        }
        for (const x of [11, 12, 19, 20]) set(g, x, 15, "k");
        for (let x = 10; x <= 21; x++) set(g, x, 18, "o");
        set(g, 9, 17, "o"), set(g, 22, 17, "o");
        set(g, 12, 19, "w"), set(g, 19, 19, "w");
      },
    }),
  // 17 Otter: schlanker Koerper, dicke helle Schnurrhaar-Polster, Schnurrhaare, haelt eine Muschel auf dem Bauch
  () =>
    baseBody({
      head: { cy: 13.4, rx: 7.8, ry: 6.6 },
      body: { cx: 16, cy: 23.8, rx: 5.6, ry: 5.2 },
      bellyColor: "l",
      bodyExtra: (g) => {
        stamp(g, 13, 21, ["_dyyd_", "dyeeyd", "_yyyy_"]);
      },
      face: (g) => {
        ellipse(g, 16, 15.6, 5.4, 3.8, "l", (x, y) => g[y][x] === "b" || g[y][x] === "d");
        for (const cx of [14.2, 17.8]) ellipse(g, cx, 16.6, 2.3, 1.7, "w", (x, y) => g[y][x] === "l");
        stamp(g, 14, 14, ["kkkk", "_kk_"]);
        for (const [x, y] of [[8, 15], [7, 16], [8, 17], [23, 15], [24, 16], [23, 17]]) set(g, x, y, "k");
      },
    }),
  // 18 Flamingo: ganz rosa (unabhaengig von der Fellfarbe), weisser Knickschnabel mit schwarzer Spitze
  //    (kein Mund-Gen), Fluegel, steht auf einem langen Bein, das andere angewinkelt
  () => {
    const g = baseBody({
      body: { cx: 16, cy: 22.4, rx: 6, ry: 4 },
      feet: "p",
      feetY: [24, 25],
      belly: false,
      shine: false,
      bodyExtra: (g) => {
        for (const s of [-1, 1]) {
          const wm = ellipse(g, 16 + s * 4.4, 22.8, 2.4, 2.8, "r", (x, y) => g[y][x] !== "o" && (s < 0 ? x <= 13 : x >= 18));
          for (const k of wm) {
            const x = k % 64, y = Math.floor(k / 64);
            if (y <= 21) g[y][x] = "p";
          }
        }
        // langes Standbein mit Knie und Fuss, angewinkeltes zweites Bein
        for (let y = 27; y <= 30; y++) set(g, 14, y, "o"), set(g, 15, y, "r"), set(g, 16, y, "o");
        set(g, 15, 28, "o");
        stamp(g, 13, 30, ["orrro"]);
        stamp(g, 17, 27, ["oro__", "_orro", "__oo_"]);
      },
      face: (g) => {
        // Knickschnabel: breit und weiss an der Wurzel, knickt nach unten ab, schwarze Spitze
        const bm = new Set();
        for (const [x0, y, row] of [[14, 15, "wwww"], [14, 16, "wwwww"], [16, 17, "wwk"], [16, 18, "wkk"], [16, 19, "kk"], [16, 20, "k"]])
          [...row].forEach((c, i) => (set(g, x0 + i, y, c), bm.add(y * 64 + x0 + i)));
        outline(g, bm, (x, y) => y >= 15);
      },
    });
    for (const row of g) for (let x = 0; x < 32; x++) if (row[x] === "b" || row[x] === "d" || row[x] === "l") row[x] = "p";
    set(g, 11, 8, "w"), set(g, 12, 8, "w"), set(g, 10, 9, "w");
    return g;
  },
  // 19 Oktopus: grosser runder Kopf, Tentakel mit Saugnaepfen statt Rumpf und Fuessen
  () =>
    baseBody({
      head: { cy: 13, rx: 9, ry: 7.4 },
      body: { cx: 16, cy: 22.4, rx: 7, ry: 3 },
      feetY: [21, 22],
      belly: false,
      bodyExtra: (g) => {
        const tm = new Set();
        for (const pts of [
          [[11, 22], [8, 25], [5, 26.5], [4, 25]],
          [[14, 23], [13, 27], [11, 29]],
          [[18, 23], [19, 27], [21, 29]],
          [[21, 22], [24, 25], [27, 26.5], [28, 25]],
        ])
          for (const k of stroke(g, pts, 1.7, 0.9, "b")) tm.add(k);
        outline(g, tm, (x, y) => g[y][x] === ".");
        shade(g, tm);
        for (const [x, y] of [[8, 25], [6, 26], [13, 26], [12, 28], [19, 26], [20, 28], [24, 25], [26, 26]]) if (g[y][x] === "b" || g[y][x] === "d") set(g, x, y, "l");
      },
    }),
  // 20 Faultier: helles Gesicht mit dunkler Augenmaske, Krallen
  () =>
    baseBody({
      body: { cx: 16, cy: 23.6, rx: 6.8, ry: 5.2 },
      bodyExtra: (g) => {
        for (const [x, y] of [[9, 24], [9, 25], [22, 24], [22, 25]]) set(g, x, y, "w");
        for (const y of [21, 23, 25]) for (const x of [12, 19]) if (g[y][x] === "b") set(g, x, y, "d");
      },
      face: (g) => {
        ellipse(g, 16, 13.8, 6.6, 5, "l", (x, y) => g[y][x] === "b" || g[y][x] === "d");
        for (const [cx, dx] of [[12, -1], [19, 1]]) ellipse(g, cx + 0.5 + dx * 0.6, 12.6, 2.6, 1.7, "n", (x, y) => g[y][x] === "l");
        nose(g);
      },
    }),
  // 21 Panda: weisser Kopf, schwarze Augenflecken, schwarze Pfoten und Schulterband
  () =>
    baseBody({
      feet: "k",
      bellyColor: "w",
      bodyExtra: (g) => {
        for (let y = 20; y <= 22; y++) for (const x of [9, 10, 11, 20, 21, 22]) if (g[y][x] === "b" || g[y][x] === "d") set(g, x, y, "k");
      },
      face: (g, hm) => {
        for (const k of hm) {
          const x = k % 64, y = Math.floor(k / 64);
          if (g[y][x] === "b") g[y][x] = "w";
          else if (g[y][x] === "d") g[y][x] = "s";
        }
        ellipse(g, 12.4, 12.6, 2.4, 2.2, "k", (x, y) => g[y][x] === "w" || g[y][x] === "s");
        ellipse(g, 20.2, 12.6, 2.4, 2.2, "k", (x, y) => g[y][x] === "w" || g[y][x] === "s");
        // Glanzpunkt des linken Auges (oben rechts im Auge) braucht schwarzen Rand, sonst verschwindet er im Weiss
        for (const [x, y] of [[13, 10], [14, 10], [14, 11]]) set(g, x, y, "k");
        nose(g);
      },
    }),
  // 22 Igel: Stacheln rund um Kopf und Koerper, Stachelkleid auf Stirn und Rumpf, helles Gesicht mit Spitzschnauze
  () =>
    baseBody({
      body: { cx: 16, cy: 23.6, rx: 7, ry: 5.2 },
      behind: (g) => {
        const m = new Set();
        const ring = (cx, cy, rx, ry, a0, a1, n, len) => {
          for (let i = 0; i <= n; i++) {
            const a = Math.PI * (a0 + (i / n) * (a1 - a0));
            const bx = cx + Math.cos(a) * rx, by = cy + Math.sin(a) * ry;
            const tx = cx + Math.cos(a) * (rx + len), ty = cy + Math.sin(a) * (ry + len);
            const nx = -Math.sin(a) * 1.8, ny = Math.cos(a) * 1.8;
            for (const k of poly(g, [[bx - nx, by - ny], [tx, ty], [bx + nx, by + ny]], i % 2 ? "n" : "d")) m.add(k);
          }
        };
        ring(16, 13.5, 7.6, 6.2, 0.85, 2.15, 16, 4.2);
        ring(16, 23.6, 6.6, 4.8, -0.2, 0.15, 3, 3);
        ring(16, 23.6, 6.6, 4.8, 0.85, 1.2, 3, 3);
        outline(g, m);
        return m;
      },
      bodyExtra: (g, m) => {
        for (const k of m) {
          const x = k % 64, y = Math.floor(k / 64);
          if ((g[y][x] === "b" || g[y][x] === "d") && (x <= 12 || x >= 19) && y <= 26) g[y][x] = (x + y) % 2 ? "n" : "d";
        }
      },
      face: (g, hm) => {
        for (const k of hm) {
          const x = k % 64, y = Math.floor(k / 64);
          const top = y < 10 || (y < 11 && Math.abs(x - 15.5) > 3);
          if (top && (g[y][x] === "b" || g[y][x] === "d" || g[y][x] === "w")) g[y][x] = (x + y) % 2 ? "n" : "d";
          else if (!top && (g[y][x] === "b" || g[y][x] === "d")) g[y][x] = "l";
        }
        ellipse(g, 16, 16.2, 2.6, 2, "w", (x, y) => g[y][x] === "l");
        set(g, 15, 15, "k"), set(g, 16, 15, "k");
      },
    }),
  // 23 Alpaka (Kuschel-Stil): Kopf in einem dicken wolligen Rahmen (helle Fellfarbe, gewellte Kontur), Gesicht in
  //    Fellfarbe, kleine Spitzohren (Ohren-Ebene), wolkiger Woll-Koerper, kurze Beine
  () => {
    const g = grid();
    const ring = (cx, cy, rx, ry, n, r, sides = false) => {
      const m = new Set(ellipse(g, cx, cy, rx, ry, "l"));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        if (sides && Math.abs(Math.sin(a)) > 0.6) continue;
        for (const k of ellipse(g, cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, r, r, "l")) m.add(k);
      }
      return m;
    };
    // Beine
    const lm = new Set([...rect(g, 11, 25, 13, 29, "b"), ...rect(g, 18, 25, 20, 29, "b")]);
    outline(g, lm);
    shade(g, lm);
    // Woll-Koerper (tief), langer Woll-Hals, Woll-Kopf
    const bm = ring(16, 24.2, 5.2, 2.8, 10, 1.8, true);
    outline(g, bm);
    const nm = rect(g, 13, 17, 18, 22, "l");
    outline(g, nm, (x, y) => !bm.has(y * 64 + x));
    for (const y of [19, 21]) set(g, 14, y, "w");
    const hm = ring(16, 12.2, 7.2, 5, 11, 2);
    outline(g, hm);
    // Gesicht in Fellfarbe, unten etwas dunkler
    ellipse(g, 16, 14.2, 5.4, 3.9, "b");
    // Woll-Locken ueber der Stirn
    for (const [cx, cy] of [[12.6, 9.6], [16, 9.2], [19.4, 9.6]]) ellipse(g, cx, cy, 1.9, 1.5, "l");
    for (const [x, y] of [[10, 7], [11, 7], [9, 8], [16, 6]]) set(g, x, y, "w");
    set(g, 15, 15, "k"), set(g, 16, 15, "k");
    return g;
  },
  // 24 Papagei: Gefieder in Fellfarbe, bunte Fluegel (rot/gelb/cyan, fix), krummer
  //    Hakenschnabel (kein Mund-Gen), graue Greiffuesse
  () =>
    baseBody({
      body: { cx: 16, cy: 23.4, rx: 6.6, ry: 5.4 },
      feet: "s",
      feetY: [28, 29],
      behind: (g) => {
        const m = new Set();
        for (const s of [1, -1]) {
          const X = (x) => (s > 0 ? x : 31 - x);
          const pts = [[X(10), 18.5], [X(5.5), 21], [X(5), 26], [X(9.5), 27.5]];
          for (const k of poly(g, pts.map(([x, y]) => [s > 0 ? x : x + 1, y]), "r")) m.add(k);
        }
        outline(g, m);
        for (const [x, y] of [[6, 22], [7, 22], [6, 23], [7, 23], [6, 24], [7, 25]]) set(g, x, y, "y"), set(g, 31 - x, y, "y");
        for (const [x, y] of [[6, 25], [7, 26], [8, 26]]) set(g, x, y, "c"), set(g, 31 - x, y, "c");
        return m;
      },
      bellyColor: "l",
      face: (g) => {
        stamp(g, 13, 13, ["_oooo_", "owwwwo", "owwwko", "_owwko", "__owo_", "___o__"]);
      },
    }),
  // 25 Strauss: kleiner hellgrauer Kopf mit Wimpern und flachem Schnabel (kein Mund-Gen), langer duenner Hals,
  //    grosser runder dunkler Federkoerper (dunkle Fellfarbe) mit weissen Federspitzen, lange rosa Beine
  () =>
    baseBody({
      head: { cy: 11.6, rx: 6.6, ry: 4.7 },
      body: { cx: 16, cy: 23.2, rx: 8.2, ry: 3.4 },
      neck: [14, 15, 17, 20],
      feet: "p",
      feetY: [26, 29],
      belly: false,
      bodyExtra: (g, torso) => {
        for (const k of torso) {
          const x = k % 64, y = Math.floor(k / 64);
          if (g[y][x] === "b") g[y][x] = y >= 20 && y <= 26 ? "d" : "s";
        }
        // weisse Federspitzen am Fluegelrand, zerzauster Saum unten
        for (const [x, y] of [[9, 22], [9, 23], [10, 24], [22, 22], [22, 23], [21, 24]]) set(g, x, y, "w");
        // duenne rosa Beine, breite Zehen
        for (let y = 26; y <= 28; y++) for (const x of [11, 13, 18, 20]) set(g, x, y, y === 26 && g[y][x] !== "." ? g[y][x] : "o");
        for (let y = 26; y <= 28; y++) for (const x of [12, 19]) set(g, x, y, "p");
        for (const x of [11, 12, 13, 18, 19, 20]) set(g, x, 29, "p");
      },
      face: (g, hm) => {
        for (const k of hm) {
          const x = k % 64, y = Math.floor(k / 64);
          if (g[y][x] === "b" || g[y][x] === "d") g[y][x] = "s";
        }
        for (const [x, y] of [[10, 10], [11, 9], [13, 9], [18, 9], [20, 9], [21, 10]]) set(g, x, y, "k");
        stamp(g, 12, 14, ["_oooooo_", "oppppppo", "_oooooo_"]);
      },
    }),
  // 26 Hund (Dobermann): dunkles Fell (dunkle Variante der Fellfarbe) mit orange-braunen Abzeichen (Punkte ueber
  //    den Augen, Schnauze, Brust, Pfoten), grosse schwarze Nase, hohe spitze Stehohren (Ohren-Ebene), Stummelschwanz
  () =>
    baseBody({
      feet: "e",
      belly: false,
      body: { cx: 16, cy: 23.6, rx: 6.4, ry: 5 },
      bodyExtra: (g, torso) => {
        for (const k of torso) {
          const x = k % 64, y = Math.floor(k / 64);
          if (g[y][x] === "b") g[y][x] = "d";
        }
        stamp(g, 13, 21, ["eeeeee", "_eeee_", "__ee__"]);
      },
      face: (g, hm) => {
        for (const k of hm) {
          const x = k % 64, y = Math.floor(k / 64);
          if (g[y][x] === "b") g[y][x] = "d";
        }
        set(g, 11, 8, "b"), set(g, 12, 8, "b"), set(g, 10, 9, "b");
        muzzle(g, "e", 3.4, 2.4, 16.2);
        ellipse(g, 16, 16.4, 3.4, 2.4, "e", (x, y) => g[y][x] === "d");
        for (const [x, y] of [[11, 9], [12, 9], [19, 9], [20, 9]]) set(g, x, y, "e");
        stamp(g, 14, 14, ["kkkk", "_kk_"]);
      },
    }),
  // 27 Fledermaus: in die Fluegel gehuellt, grosse Ohren, Fangzaehnchen (kein Mund-Gen), Fuesse krallen sich
  //    an einen Ast. Der Renderer spiegelt sie vertikal -> haengt kopfueber am Ast.
  () =>
    baseBody({
      body: { cx: 16, cy: 23, rx: 6.6, ry: 5.4 },
      feetY: [28, 29],
      feet: "d",
      bodyExtra: (g) => {
        // Fluegel-Umhang: zwei Fluegel wickeln den Koerper ein, mit Fingerfalten
        const wm = new Set();
        for (const s of [1, -1]) {
          const X = (x) => (s > 0 ? x : 31 - x);
          for (const k of poly(g, [[X(9), 18.5], [X(15.5), 20], [X(15.5), 27.5], [X(10), 28], [X(8.5), 25]].map(([x, y]) => [s > 0 ? x : x + 1, y]), "d")) wm.add(k);
        }
        outline(g, wm, (x, y) => g[y][x] !== "o" && !(x === 15 || x === 16) || y < 21);
        for (let y = 21; y <= 27; y++) set(g, 15, y, "o"), set(g, 16, y, "o");
        for (const [x, y] of [[11, 22], [12, 24], [11, 26]]) set(g, x, y, "o"), set(g, 31 - x, y, "o");
        // Ast unter den Fuessen
        const am = rect(g, 3, 30, 28, 30, "n");
        for (const x of [3, 28]) set(g, x, 30, "o");
        for (let x = 3; x <= 28; x++) set(g, x, 31, "o");
        for (const x of [8, 17, 24]) set(g, x, 30, "d");
        for (const x of [11, 13, 18, 20]) set(g, x, 29, "w");
      },
      face: (g) => {
        set(g, 15, 15, "p"), set(g, 16, 15, "p");
        for (const x of [14, 15, 16, 17]) set(g, x, 17, "k");
        set(g, 14, 18, "w"), set(g, 17, 18, "w");
      },
    }),
  // 28 Waschbaer: Augenmaske in dunkler Fellfarbe (schraeg nach aussen-unten, kein Balken), weisse Brauen,
  //    weisse Schnauze mit dunkler Nase und dunklem Nasenstreif, runde Ohren mit hellem Rand, Ringelschwanz
  () =>
    baseBody({
      bellyColor: "l",
      face: (g) => {
        const fur = (x, y) => g[y][x] === "b" || g[y][x] === "d";
        ellipse(g, 16, 16.6, 4.6, 2.8, "w", fur);
        for (const s of [1, -1]) {
          const X = (x) => (s > 0 ? x : 31 - x);
          poly(g, [[X(8.6), 11], [X(14.2), 10.6], [X(14.2), 13.6], [X(11.5), 15.2], [X(8.6), 14.6]].map(([x, y]) => [s > 0 ? x : x + 1, y]), "d");
          for (const [x, y] of [[10, 9], [11, 9], [12, 9], [13, 9]]) set(g, X(x), y, "w");
        }
        for (let y = 9; y <= 14; y++) set(g, 15, y, "d"), set(g, 16, y, "d");
        stamp(g, 14, 15, ["kkkk", "_kk_"]);
      },
    }),
  // 29 Schlange: aufgerollter Koerper (drei Windungen) ohne Fuesse, Rautenmuster, gespaltene Zunge (kein Mund-Gen)
  () => {
    const g = grid();
    for (const [cy, rx, ry] of [[27.2, 9.4, 2.6], [24.2, 8, 2.4], [21.4, 6.4, 2.2]]) {
      const m = ellipse(g, 16, cy, rx, ry, "b");
      outline(g, m);
      shade(g, m);
      for (const k of m) {
        const x = k % 64, y = Math.floor(k / 64);
        if (y === Math.round(cy - 0.5) && x % 4 === 1 && g[y][x] === "b") g[y][x] = "d", set(g, x + 1, y, "d"), set(g, x, y - 1, "d");
        if (y === Math.round(cy + 0.5) && g[y][x] === "b") g[y][x] = "l";
      }
    }
    const hm = ellipse(g, 16, 13.6, 8.4, 6.2, "b");
    outline(g, hm);
    shade(g, hm);
    set(g, 11, 8, "w"), set(g, 12, 8, "w"), set(g, 10, 9, "w");
    for (const [x, y] of [[15, 9], [16, 9], [14, 10], [17, 10], [15, 11], [16, 11]]) set(g, x, y, "d");
    set(g, 14, 15, "k"), set(g, 17, 15, "k");
    stamp(g, 15, 17, ["rr", "rr"]);
    set(g, 14, 19, "r"), set(g, 17, 19, "r");
    return g;
  },
  // 30 Maus: riesige runde Ohren (Ohren-Ebene), rosa Naeschen, Schnurrhaare, rosa Pfoten, langer duenner Schwanz
  () =>
    baseBody({
      body: { cx: 16, cy: 24, rx: 5.8, ry: 4.8 },
      feet: "p",
      feetY: [28, 29],
      face: (g) => {
        muzzle(g, "l", 3, 2, 16.2);
        set(g, 15, 15, "p"), set(g, 16, 15, "p");
        for (const [x, y] of [[7, 14], [8, 15], [7, 16], [24, 14], [23, 15], [24, 16]]) set(g, x, y, "k");
      },
    }),
];

// ------------------------------------------------------------------ Ohren (Ebene hinter dem Koerper, Zeilen 0..19)

function earsOf(sp) {
  const g = grid(20, 32);
  const both = (fn) => {
    fn(g);
    mirror(g);
  };
  if (sp === 0 || sp === 14) {
    // Katze / Wolf: spitze Dreiecksohren
    both((g) => {
      const tall = sp === 14 ? 1 : 3;
      const m = poly(g, [[8, 12], [9.5, tall], [15, 9]], "b");
      outline(g, m);
      poly(g, [[10, 10], [10.5, tall + 3], [13.5, 9]], sp === 14 ? "l" : "p");
    });
  } else if (sp === 1) {
    both((g) => {
      const m = poly(g, [[7, 12], [8.5, 0], [15, 8]], "b");
      outline(g, m);
      poly(g, [[9.5, 9], [9.5, 3], [13, 8]], "w");
      for (let y = 0; y <= 2; y++) for (let x = 7; x <= 11; x++) if (g[y][x] === "b") g[y][x] = "k";
    });
  } else if (sp === 2) {
    both((g) => {
      const m = ellipse(g, 12.5, 4.5, 2.3, 6.8, "b");
      outline(g, m);
      ellipse(g, 12.5, 4.8, 0.9, 4.8, "p");
    });
  } else if (sp === 3 || sp === 13) {
    both((g) => {
      const r = sp === 13 ? 2.4 : 3;
      const m = ellipse(g, 10, 7.5, r, r, "b");
      outline(g, m);
      ellipse(g, 10, 7.5, r * 0.45, r * 0.45, "p");
    });
  } else if (sp === 4) {
    // Frosch: Augenhuegel (Augen werden darauf gezeichnet)
    both((g) => {
      const m = ellipse(g, 12, 8.2, 3.6, 3.6, "b");
      outline(g, m);
    });
  } else if (sp === 9) {
    // Krokodil: hohe Augenhoecker (Augen werden darauf gezeichnet) mit schwerem Lid + flache Schuppen dazwischen
    both((g) => {
      const m = new Set([...ellipse(g, 11.5, 7.4, 3.1, 3, "b"), ...rect(g, 15, 7, 15, 8, "d")]);
      outline(g, m);
      for (const x of [10, 11, 12]) set(g, x, 5, "d");
    });
  } else if (sp === 5) {
    // Drache: elegante, weit nach aussen geschwungene Drachenhoerner mit hellen Spitzen (saubere Silhouette)
    both((g) => {
      const hm = stroke(g, [[11.5, 8.5], [8.5, 5], [4.5, 2], [3.5, 0.8]], 1.5, 0.55, "y");
      for (const k of hm) {
        const x = k % 64, y = Math.floor(k / 64);
        if (y === 4 || y === 6) g[y][x] = "e";
        if (y <= 2) g[y][x] = "w";
      }
      outline(g, hm);
    });
  } else if (sp === 6) {
    // Ossikone + seitliche Ohren
    both((g) => {
      const m = new Set([...rect(g, 12, 2, 12, 8, "y"), ...ellipse(g, 12.5, 2.5, 1.5, 1.5, "n")]);
      outline(g, m);
      const e = ellipse(g, 6.5, 11, 3, 1.4, "b");
      outline(g, e);
    });
  } else if (sp === 7) {
    // Elefant: riesige Schlappohren seitlich
    both((g) => {
      const m = ellipse(g, 6.5, 13.5, 5.2, 6.2, "b");
      outline(g, m);
      ellipse(g, 7, 13.5, 3.2, 4.2, "p");
    });
  } else if (sp === 8) {
    both((g) => {
      const m = poly(g, [[9, 10], [10, 4], [13, 9]], "b");
      outline(g, m);
    });
  } else if (sp === 11) {
    // Eulen-Federohren
    both((g) => {
      const m = poly(g, [[8, 10], [7, 2], [13, 8]], "d");
      outline(g, m);
    });
  } else if (sp === 15) {
    // Axolotl: drei gefiederte Kiemenwedel je Seite
    both((g) => {
      const m = new Set();
      for (const tip of [[3, 6], [1.5, 11], [3, 16]]) for (const k of stroke(g, [[8.5, 12], tip], 1.1, 0.8, "p")) m.add(k);
      outline(g, m);
      for (const [x, y] of [[4, 7], [2, 11], [4, 15]]) set(g, x, y, "r");
    });
  } else if (sp === 16 || sp === 17 || sp === 21) {
    // Nilpferd: kleine Oehrchen oben; Otter: winzige Oehrchen tief an der Kopfseite; Panda: schwarze Baerenohren
    both((g) => {
      const [x, y, r, c] = sp === 21 ? [10, 7.5, 2.8, "k"] : sp === 16 ? [10, 6.6, 1.7, "b"] : [8.6, 9.4, 1.4, "b"];
      const m = ellipse(g, x, y, r, r, c);
      outline(g, m);
      if (sp !== 21) set(g, Math.floor(x), Math.floor(y), "p");
    });
  } else if (sp === 23) {
    // Alpaka: kleine Spitzohren, die aus der Wolle schauen
    both((g) => {
      const m = poly(g, [[8, 8.5], [8.6, 2.8], [12, 6.5]], "b");
      outline(g, m);
      set(g, 9, 6, "p"), set(g, 9, 5, "p");
    });
  } else if (sp === 24) {
    // Papagei: Federschopf
    both((g) => {
      const m = new Set([...stroke(g, [[14.5, 8], [13.5, 3]], 1, 0.6, "b"), ...stroke(g, [[15.5, 8], [15.5, 1.5]], 1, 0.6, "y")]);
      outline(g, m);
    });
  } else if (sp === 25) {
    // Strauss: ein paar zerzauste Flaumhaare auf dem Kopf
    both((g) => {
      for (const [x, y] of [[13, 6], [14, 5], [15, 6]]) set(g, x, y, "o");
    });
  } else if (sp === 26) {
    // Hund (Dobermann): hohe spitze Stehohren
    both((g) => {
      const m = poly(g, [[8.5, 11], [9.5, 0.5], [13.5, 8]], "d");
      outline(g, m);
      poly(g, [[10, 9], [10.2, 3.5], [12.3, 8]], "e");
    });
  } else if (sp === 27) {
    // Fledermaus: grosse spitze Ohren
    both((g) => {
      const m = poly(g, [[7.5, 12], [6.5, 1.5], [13.5, 8]], "b");
      outline(g, m);
      poly(g, [[8.7, 10], [8, 4.5], [11.8, 8.4]], "p");
    });
  } else if (sp === 28) {
    // Waschbaer: runde Ohren mit hellem Rand
    both((g) => {
      const m = ellipse(g, 10, 7.4, 2.8, 2.8, "w");
      outline(g, m);
      ellipse(g, 10, 7.8, 1.6, 1.6, "d");
    });
  } else if (sp === 30) {
    // Maus: riesige runde Ohren
    both((g) => {
      const m = ellipse(g, 8.4, 7, 4.4, 4.4, "b");
      outline(g, m);
      ellipse(g, 8.6, 7.3, 2.7, 2.7, "p");
    });
  }
  // 10 Pinguin, 12 Schildkroete, 18 Flamingo, 19 Oktopus, 20 Faultier, 22 Igel, 29 Schlange: keine Ohren
  return g;
}

// ------------------------------------------------------------------ Schwaenze (Ebene x 20..31, y 13..28)

function tailOf(sp) {
  const g = grid(16, 12); // lokale Koordinaten: x+20, y+13
  let m = new Set();
  const tuft = (x, y, c = "n") => {
    const t = ellipse(g, x, y, 1.6, 1.6, c);
    for (const k of t) m.add(k);
  };
  if (sp === 0) m = stroke(g, [[1, 12], [6, 11], [8.5, 6], [7, 1.5]], 1.2, 1.1, "b");
  else if (sp === 1 || sp === 14) {
    const up = sp === 1;
    m = stroke(g, up ? [[1, 12], [5, 10], [8, 5]] : [[1, 9], [4, 12], [7, 14]], 2, up ? 3 : 2.4, "b");
    for (const k of m) {
      const x = k % 64, y = Math.floor(k / 64);
      if (up ? y <= 5 : y >= 13) g[y][x] = up ? "w" : "d";
    }
  } else if (sp === 2) m = ellipse(g, 2, 11.5, 2.6, 2.6, "w");
  else if (sp === 3 || sp === 20) m = ellipse(g, 1.5, 11, 2, 2, "b");
  else if (sp === 21) m = ellipse(g, 1.5, 11, 2, 2, "w");
  else if (sp === 15) {
    // Axolotl: Ruderschwanz mit hellem Flossensaum
    m = stroke(g, [[1, 12], [5, 12.5], [10, 10.5]], 2.2, 1, "b");
    for (const k of m) {
      const x = k % 64, y = Math.floor(k / 64);
      if (y <= 10 || (y <= 11 && x >= 6)) g[y][x] = "l";
    }
  } else if (sp === 17) m = stroke(g, [[1, 12], [4, 14], [8, 14.6], [11, 13.6]], 1.6, 0.7, "b"); // langer, spitz zulaufender Otterschwanz
  else if (sp === 18) {
    m = poly(g, [[0, 10], [5, 11.5], [4, 13], [0, 14]], "p");
    for (const x of [1, 3]) set(g, x, 12, "r");
  }
  else if (sp === 5) {
    // Epischer Drachenschwanz: schwingt frei unter dem rechten Fluegel heraus mit Rueckenzacken & feuriger Pfeilspitze
    m = stroke(g, [[0, 12], [4, 13.5], [8, 12], [10, 9.5]], 1.8, 0.75, "b");
    for (const [x, y] of [[3, 11], [6, 11], [8, 10]]) set(g, x, y, "y"), m.add(y * 64 + x);
    for (const k of poly(g, [[8, 9.5], [11.5, 6.5], [11.5, 11], [9, 11]], "r")) m.add(k);
    set(g, 10, 8, "e"), set(g, 10, 9, "y");
  } else if (sp === 9) {
    // Kraeftiger Krokodilschwanz mit deutlichen dreieckigen Rueckenschuppen
    m = stroke(g, [[0, 12], [5, 13], [11, 11.5]], 2.5, 0.8, "b");
    for (const [x, y] of [[2, 9], [3, 10], [5, 10], [6, 10], [8, 9], [9, 10]]) set(g, x, y, "d"), m.add(y * 64 + x);
  } else if (sp === 6 || sp === 7 || sp === 8 || sp === 16) {
    m = stroke(g, [[1, 9], [2.5, 12], [3.5, 14]], 0.6, 0.6, "b");
    tuft(3.5, 14.2, "n");
  } else if (sp === 13) {
    m = stroke(g, [[1, 11], [4, 9], [6.5, 4]], 0.7, 0.6, "b");
    tuft(7, 3, "n");
  } else if (sp === 10) m = poly(g, [[0, 12], [4, 15], [0, 15]], "d");
  else if (sp === 11) for (const [x, y] of [[2, 12], [3, 13], [2, 14]]) for (const k of stroke(g, [[0, y], [x + 2, y]], 0.8, 0.8, "d")) m.add(k);
  else if (sp === 12) m = poly(g, [[0, 11.5], [3.5, 13], [0, 14]], "b"); // kleines Spitzschwaenzchen
  else if (sp === 23) m = ellipse(g, 1.8, 10.6, 2.3, 2.1, "l"); // Alpaka: Wollpuschel
  else if (sp === 24) {
    // Papagei: lange bunte Schwanzfedern
    for (const [pts, c] of [[[[0, 11], [6, 14], [9, 15.4]], "r"], [[[0, 12.5], [5, 15.2]], "c"], [[[0, 10], [7, 11.5], [10.5, 11.2]], "y"]])
      for (const k of stroke(g, pts, 1, 0.6, c)) m.add(k);
  } else if (sp === 25) {
    // Strauss: weisser Federbusch
    for (const [cx, cy] of [[1.5, 8], [3.5, 6.5], [4, 9]]) for (const k of ellipse(g, cx, cy, 1.8, 1.6, "w")) m.add(k);
  } else if (sp === 26) m = stroke(g, [[0.5, 11], [2.5, 8.5]], 1.1, 0.9, "d"); // Dobermann: Stummelschwanz
  else if (sp === 27) m = poly(g, [[0, 11], [3, 13], [0, 14]], "d"); // Fledermaus: kleines Schwanzsegel
  else if (sp === 28) {
    // Waschbaer: buschiger Ringelschwanz
    m = stroke(g, [[1, 12], [5, 10], [8, 5], [8.5, 2]], 2, 1.6, "b");
    for (const k of m) {
      const x = k % 64, y = Math.floor(k / 64);
      if (y % 3 === 0) g[y][x] = "k";
    }
  } else if (sp === 29) {
    // Schlange: Schwanz kommt rechts aus der untersten Windung, steigt hoch und endet in einer Klapper
    m = stroke(g, [[3, 13], [7, 11.5], [9, 8.5], [9.5, 6.5]], 1.4, 0.9, "b");
    for (const [x, y] of [[6, 11], [8, 9]]) set(g, x, y, "d");
    for (const cy of [5.4, 3.6, 1.8]) for (const k of ellipse(g, 9.6, cy, 1.6, 1.05, "y")) m.add(k);
    for (const y of [4, 2]) for (let x = 8; x <= 11; x++) if (g[y][x] === "y") g[y][x] = "n";
  }
  else if (sp === 30) m = stroke(g, [[0, 13], [4, 14.6], [8, 13.6], [9.5, 10], [7.5, 8]], 0.55, 0.5, "p"); // Maus: langer duenner Schwanz
  outline(g, m);
  return g;
}

// ------------------------------------------------------------------ Extras: Eierschale, Cosmetics, Aura

function shellSprite() {
  const g = grid(14, 32); // y 18..31
  const m = ellipse(g, 16, 5, 8.6, 8, "w", (x, y) => {
    const zig = 2 + ((x % 4 < 2 ? x % 2 : 1 - (x % 2)) * 2);
    return y >= zig;
  });
  for (const k of m) {
    const x = k % 64, y = Math.floor(k / 64);
    if (((x * 7 + y * 5) % 11) < 2) g[y][x] = "b";
  }
  outline(g, m);
  return g;
}

// Accessoires: Index = Item-ID in Cosmetics (Reihenfolge im Deploy-Skript). Seltenheit: C Common, R Rare, E Epic, L Legendary
const COSMETICS = [
  "", "Zylinder C", "Sonnenbrille C", "Krone E", "Schal C", "Fluegel L",
  "Schleife C", "Baseballcap C", "Stirnband C", "Fliege C", "Halsband C", "Ohrblume C", "Partyhut C", "Wollmuetze C", "Nerdbrille C",
  "Piratenhut R", "Kopfhoerer R", "Monokel R", "Cowboyhut R", "Zauberhut R", "Bandana R", "Herzbrille R", "Matrosenmuetze R", "Kochmuetze R", "Goldkette R",
  "Wikingerhelm E", "Ritterhelm E", "Umhang E", "Astronautenhelm E", "Teufelshoerner E",
  "Heiligenschein L", "Drachenfluegel L", "Diamantkrone L",
  // 33.. Koerper & Ruecken (Kleidung 33-38, 40, 59-61: PetWear faerbt den Koerper, hier nur das Shop-Bild)
  "T-Shirt C", "Hoodie C", "Latzhose R", "Fussballtrikot R", "Weihnachtspulli R", "Lederjacke E", "Tutu R", "Ritterruestung E",
  "Krawatte C", "Medaille R", "Sheriffstern R", "Rettungsring C",
  "Rucksack C", "Gitarre R", "Bienenfluegel R", "Schwert E", "Jetpack L",
  // 50..61 Erweiterungs-Paket (4 Anstecker, 5 Ruecken/Ausruestung, 3 Kleidung)
  "Herz-Brosche C", "Gold-Kompass R", "Blitz-Abzeichen E", "Diamant-Orden L",
  "Bogen & Koecher R", "Skateboard R", "Zauberstab E", "Schmetterlingsfluegel E", "Phoenix-Fluegel L",
  "Ninja-Anzug R", "Zauberer-Robe E", "Astronauten-Anzug L",
];
/** Hinter dem Koerper gezeichnet (vor den Ohren) */
const BACK_ITEMS = [5, 27, 31, 45, 46, 47, 48, 49, 54, 55, 56, 57, 58];
/** Kleidung: Renderer faerbt mit PetWear den Koerper; das Sprite hier ist nur das Shop-Bild */
const WEAR_ITEMS = [33, 34, 35, 36, 37, 38, 40, 59, 60, 61];
/** Verdecken die Augen -> kein Blinzeln */
const EYE_ITEMS = [2, 21];

const allMask = (g) => {
  const m = new Set();
  for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++) if (g[y][x] !== ".") m.add(y * 64 + x);
  return m;
};
/** Ring (Rand einer Ellipse) ohne Kontur */
function ring(g, cx, cy, rx, ry, w, c) {
  for (let y = 0; y < g.length; y++)
    for (let x = 0; x < g[0].length; x++) {
      const d = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry);
      if (d <= 1 && d >= 1 - w) g[y][x] = c;
    }
}
/** Rahmen eines Rechtecks ohne Ecken (Brillengestell) */
function frame(g, x0, y0, x1, y1, c) {
  for (let x = x0 + 1; x < x1; x++) set(g, x, y0, c), set(g, x, y1, c);
  for (let y = y0 + 1; y < y1; y++) set(g, x0, y, c), set(g, x1, y, c);
}

function cosmetic(id) {
  const g = grid();
  let m = new Set();
  let noOutline = false;
  if (id === 1) {
    m = new Set([...rect(g, 8, 6, 23, 7, "k"), ...rect(g, 11, 0, 20, 5, "k")]);
    for (let x = 11; x <= 20; x++) g[5][x] = "r";
    g[1][12] = "s", g[2][12] = "s";
  } else if (id === 2) {
    m = new Set([...rect(g, 10, 11, 14, 13, "k"), ...rect(g, 17, 11, 21, 13, "k"), ...rect(g, 15, 11, 16, 11, "k")]);
    set(g, 11, 11, "w"), set(g, 18, 11, "w");
  } else if (id === 3) {
    m = new Set([...rect(g, 10, 4, 21, 6, "y")]);
    for (const x of [10, 13, 18, 21]) for (const k of rect(g, x, 2, x, 3, "y")) m.add(k);
    for (const k of rect(g, 15, 1, 16, 3, "y")) m.add(k);
    set(g, 15, 5, "r"), set(g, 16, 5, "r"), set(g, 12, 5, "c"), set(g, 19, 5, "c");
  } else if (id === 4) {
    m = new Set([...rect(g, 9, 20, 22, 21, "r"), ...rect(g, 18, 22, 19, 25, "r")]);
    for (const x of [10, 13, 16, 19, 22]) set(g, x, 20, "w");
    set(g, 18, 24, "w"), set(g, 19, 24, "w");
  } else if (id === 5) {
    m = poly(g, [[10, 19], [2, 13], [3, 17], [1, 19], [4, 21], [3, 24], [10, 24]], "w");
    for (const k of m) {
      const x = k % 64, y = Math.floor(k / 64);
      if ((x + y) % 3 === 0) g[y][x] = "s";
    }
    mirror(g);
    m = allMask(g);
  } else if (id === 6) {
    // Schleife rechts auf dem Kopf
    stamp(g, 18, 3, ["pp...pp", "ppp.ppp", "pppppp", "ppp.ppp", "pp...pp"]);
    stamp(g, 18, 3, ["", "", "___r"]);
    set(g, 19, 4, "w");
    m = allMask(g);
  } else if (id === 7) {
    // Baseballcap, Schirm nach links
    m = ellipse(g, 16, 8.2, 7.6, 5, "r", (x, y) => y < 8);
    for (const k of rect(g, 3, 7, 12, 8, "r")) m.add(k);
    for (let x = 3; x <= 12; x++) set(g, x, 8, "e");
    set(g, 15, 3, "w"), set(g, 16, 3, "w");
    for (let y = 4; y <= 7; y++) set(g, 16, y, "e");
  } else if (id === 8) {
    // Stirnband mit Streifen und Knoten
    m = rect(g, 8, 8, 23, 9, "r");
    for (let x = 8; x <= 23; x++) if (x % 4 === 0) set(g, x, 8, "w"), set(g, x, 9, "w");
    for (const [x, y] of [[24, 9], [25, 10], [24, 11], [25, 12]]) set(g, x, y, "r"), m.add(y * 64 + x);
  } else if (id === 9) {
    // Fliege am Hals
    stamp(g, 12, 19, ["rr....rr", "rrr..rrr", "rrrkkrrr", "rrr..rrr", "rr....rr"]);
    set(g, 13, 20, "w");
    m = allMask(g);
  } else if (id === 10) {
    // Halsband mit Marke
    m = rect(g, 9, 20, 22, 21, "c");
    for (const k of rect(g, 15, 22, 16, 23, "y")) m.add(k);
    for (let x = 9; x <= 22; x += 3) set(g, x, 20, "s");
  } else if (id === 11) {
    // Blume am linken Ohr
    stamp(g, 5, 2, [".p.p.", "ppypp", ".pyp.", "ppypp", ".p.p."]);
    stamp(g, 9, 6, ["gg", ".gg"]);
    m = allMask(g);
  } else if (id === 12) {
    // Partyhut mit Bommel
    m = poly(g, [[11, 9], [16, 0.5], [21, 9]], "c");
    for (const k of m) {
      const x = k % 64, y = Math.floor(k / 64);
      if ((x + y) % 4 === 0) g[y][x] = "p";
      if (y === 8) g[y][x] = "y";
    }
    for (const k of rect(g, 15, 0, 16, 1, "y")) m.add(k);
  } else if (id === 13) {
    // Wollmuetze mit Bommel
    m = ellipse(g, 16, 8.5, 8.2, 6, "g", (x, y) => y <= 8);
    for (const k of rect(g, 8, 7, 23, 9, "w")) m.add(k);
    for (let x = 9; x <= 23; x += 2) set(g, x, 8, "s");
    for (const k of ellipse(g, 16, 2, 2.2, 2, "w")) m.add(k);
    for (let y = 4; y <= 6; y++) for (let x = 9; x <= 23; x++) if (get(g, x, y) === "g" && x % 3 === 0) g[y][x] = "c";
  } else if (id === 14) {
    // Nerdbrille: Gestell um die Augen, Augen bleiben sichtbar
    frame(g, 10, 10, 14, 14, "k");
    frame(g, 17, 10, 21, 14, "k");
    set(g, 15, 11, "k"), set(g, 16, 11, "k"), set(g, 9, 11, "k"), set(g, 22, 11, "k");
    noOutline = true;
  } else if (id === 15) {
    // Piratenhut mit Totenkopf
    m = poly(g, [[5, 9], [9, 3], [16, 0.5], [23, 3], [27, 9], [16, 7]], "k");
    for (let x = 5; x <= 27; x++) if (get(g, x, 8) === "k" || get(g, x, 7) === "k") { if (get(g, x, 8) === "k") g[8][x] = "y"; }
    stamp(g, 15, 2, ["ww", "kk", "ww"]);
    set(g, 14, 3, "w"), set(g, 17, 3, "w");
  } else if (id === 16) {
    // Kopfhoerer
    m = stroke(g, [[7, 13], [8, 6], [12, 2], [16, 1.5], [20, 2], [24, 6], [25, 13]], 0.9, 0.9, "s");
    for (const k of rect(g, 5, 11, 8, 16, "r")) m.add(k);
    for (const k of rect(g, 23, 11, 26, 16, "r")) m.add(k);
    set(g, 6, 12, "w"), set(g, 24, 12, "w");
  } else if (id === 17) {
    // Monokel rechts mit Kette
    frame(g, 17, 10, 21, 14, "y");
    for (const [x, y] of [[21, 15], [22, 16], [22, 17], [23, 18], [23, 19], [22, 20]]) set(g, x, y, "y");
    noOutline = true;
  } else if (id === 18) {
    // Cowboyhut
    m = ellipse(g, 16, 7.6, 12.5, 1.9, "n");
    for (const k of rect(g, 11, 1, 20, 6, "n")) m.add(k);
    for (const k of rect(g, 10, 2, 21, 6, "n")) m.add(k);
    set(g, 15, 1, "."), set(g, 16, 1, "."), m.delete(1 * 64 + 15), m.delete(1 * 64 + 16);
    for (let x = 10; x <= 21; x++) set(g, x, 5, "k");
    set(g, 13, 5, "y");
  } else if (id === 19) {
    // Zauberhut mit Sternen
    m = ellipse(g, 16, 7.8, 11.5, 1.7, "c");
    for (const k of poly(g, [[10, 7], [13, 3], [17, 0], [21, 0.5], [18, 2.5], [22, 7]], "c")) m.add(k);
    for (const [x, y] of [[14, 5], [18, 3], [19, 6], [11, 8], [21, 8]]) set(g, x, y, "y");
  } else if (id === 20) {
    // Bandana mit Punkten und Knoten
    m = ellipse(g, 16, 9, 8.4, 4, "r", (x, y) => y <= 8);
    for (const k of m) {
      const x = k % 64, y = Math.floor(k / 64);
      if ((x * 3 + y * 2) % 5 === 0) g[y][x] = "w";
    }
    for (const [x, y] of [[24, 8], [25, 9], [26, 10], [24, 10], [25, 11]]) set(g, x, y, "r"), m.add(y * 64 + x);
  } else if (id === 21) {
    // Herzbrille (verdeckt die Augen)
    const heart = ["pp.pp", "ppppp", "ppppp", ".ppp.", "..p.."];
    stamp(g, 10, 10, heart);
    stamp(g, 17, 10, heart);
    set(g, 15, 11, "k"), set(g, 16, 11, "k");
    set(g, 11, 11, "w"), set(g, 18, 11, "w");
    m = allMask(g);
  } else if (id === 22) {
    // Matrosenmuetze
    m = ellipse(g, 16, 6.5, 7.5, 3.3, "w");
    for (const k of rect(g, 9, 7, 22, 8, "c")) m.add(k);
    for (const [x, y] of [[22, 9], [23, 10], [21, 10], [22, 11]]) set(g, x, y, "c"), m.add(y * 64 + x);
    set(g, 15, 3, "r"), set(g, 16, 3, "r");
  } else if (id === 23) {
    // Kochmuetze
    m = new Set([
      ...ellipse(g, 11.5, 3.5, 4, 3.5, "w"),
      ...ellipse(g, 20.5, 3.5, 4, 3.5, "w"),
      ...ellipse(g, 16, 2.5, 4.5, 3, "w"),
      ...rect(g, 10, 5, 21, 8, "w"),
    ]);
    for (let y = 6; y <= 8; y++) for (let x = 10; x <= 21; x += 3) set(g, x, y, "s");
  } else if (id === 24) {
    // Goldkette mit Rubin
    m = stroke(g, [[9.5, 20.5], [12, 21.5], [14, 22.5], [18, 22.5], [20, 21.5], [22.5, 20.5]], 0.6, 0.6, "y");
    for (const k of rect(g, 15, 23, 16, 24, "y")) m.add(k);
    set(g, 15, 23, "r"), set(g, 16, 23, "r");
  } else if (id === 25) {
    // Wikingerhelm mit Hoernern
    m = ellipse(g, 16, 8.5, 8.3, 5.5, "s", (x, y) => y <= 8);
    for (let x = 8; x <= 24; x++) if (get(g, x, 8) === "s") g[8][x] = "n";
    for (const k of rect(g, 15, 3, 16, 8, "y")) m.add(k);
    for (const k of stroke(g, [[8.5, 7], [6, 5], [4.5, 1.5]], 1.3, 0.5, "w")) m.add(k);
    for (const k of stroke(g, [[23.5, 7], [26, 5], [27.5, 1.5]], 1.3, 0.5, "w")) m.add(k);
  } else if (id === 26) {
    // Ritterhelm: Gesicht bleibt frei, Federbusch oben
    m = ellipse(g, 16, 11, 9.5, 9, "s", (x, y) => !(x >= 10 && x <= 21 && y >= 10 && y <= 17) && y <= 19);
    for (let y = 10; y <= 17; y++) set(g, 9, y, "k"), set(g, 22, y, "k");
    for (const k of stroke(g, [[16, 3], [18, 0.8], [23, 0.8]], 1.2, 0.6, "r")) m.add(k);
    for (let x = 12; x <= 19; x += 2) set(g, x, 4, "w");
  } else if (id === 27) {
    // Umhang (hinter dem Koerper)
    m = poly(g, [[7, 17], [25, 17], [30, 31], [2, 31]], "r");
    for (const k of m) {
      const x = k % 64, y = Math.floor(k / 64);
      if (x <= 4 || x >= 27) g[y][x] = "p";
    }
    for (const k of rect(g, 9, 18, 22, 19, "y")) m.add(k);
  } else if (id === 28) {
    // Astronautenhelm: Glaskugel um den Kopf
    ring(g, 16, 12, 12.5, 12, 0.09, "s");
    for (const [x, y] of [[8, 4], [7, 5], [6, 7], [10, 3]]) set(g, x, y, "w");
    rect(g, 7, 21, 24, 22, "s");
    set(g, 16, 21, "r"), set(g, 15, 21, "c");
    noOutline = true;
  } else if (id === 29) {
    // Teufelshoerner
    m = new Set([...poly(g, [[8.5, 8], [9.5, 1], [13, 7]], "r"), ...poly(g, [[23.5, 8], [22.5, 1], [19, 7]], "r")]);
    set(g, 9, 3, "e"), set(g, 22, 3, "e");
  } else if (id === 30) {
    // Heiligenschein
    ring(g, 16, 2.2, 7.5, 2.2, 0.45, "y");
    set(g, 12, 1, "w"), set(g, 19, 1, "w");
    noOutline = true;
  } else if (id === 31) {
    // Drachenfluegel (hinter dem Koerper)
    m = poly(g, [[10, 18], [5, 9], [0.5, 7], [2, 12], [0, 15], [3, 16], [1, 20], [5, 21], [3, 25], [10, 24]], "g");
    for (const k of stroke(g, [[10, 18], [5, 9], [0.5, 7]], 0.5, 0.5, "k")) m.add(k);
    for (const k of stroke(g, [[9, 20], [2, 16]], 0.5, 0.5, "k")) m.add(k);
    for (const k of stroke(g, [[9, 22], [3, 24]], 0.5, 0.5, "k")) m.add(k);
    mirror(g);
    m = allMask(g);
  } else if (id === 32) {
    // Diamantkrone
    m = rect(g, 9, 4, 22, 6, "s");
    for (const x of [9, 12, 19, 22]) for (const k of rect(g, x, 1, x, 3, "s")) m.add(k);
    for (const k of rect(g, 15, 0, 16, 3, "s")) m.add(k);
    for (const x of [9, 12, 19, 22]) set(g, x, 1, "c");
    set(g, 15, 0, "c"), set(g, 16, 0, "c");
    set(g, 12, 5, "c"), set(g, 15, 5, "p"), set(g, 16, 5, "p"), set(g, 19, 5, "c");
    set(g, 10, 4, "w"), set(g, 17, 4, "w");
  } else if (WEAR_ITEMS.includes(id)) {
    // Shop-Bild: Oberteil mit Aermeln (bzw. Latzhose) in der Stofffarbe
    const col = { 33: "r", 34: "g", 35: "c", 36: "w", 37: "r", 38: "k", 40: "s", 59: "k", 60: "p", 61: "w" }[id];
    if (id === 35) {
      m = new Set([...rect(g, 10, 23, 21, 28, col), ...rect(g, 12, 20, 19, 22, col)]);
      for (const y of [17, 18, 19]) for (const k of rect(g, 12, y, 12, y, col)) m.add(k), set(g, 19, y, col), m.add(y * 64 + 19);
      set(g, 12, 20, "y"), set(g, 19, 20, "y");
      for (let y = 26; y <= 28; y++) set(g, 15, y, "k"), set(g, 16, y, ".");
    } else {
      m = new Set([...rect(g, 10, 19, 21, 27, col), ...rect(g, 7, 19, 9, 22, col), ...rect(g, 22, 19, 24, 22, col)]);
      for (let x = 13; x <= 18; x++) set(g, x, 19, "."), m.delete(19 * 64 + x); // Halsausschnitt
      if (id === 33) for (const [x, y] of [[15, 22], [16, 22], [15, 23], [16, 23]]) set(g, x, y, "w");
      if (id === 34) for (let x = 12; x <= 19; x++) set(g, x, 25, "d");
      if (id === 36) for (const k of m) if ((k % 64) % 3 === 0) g[Math.floor(k / 64)][k % 64] = "c";
      if (id === 37) for (let x = 7; x <= 24; x++) set(g, x, x % 2 ? 22 : 23, "g"), x % 3 === 1 && set(g, x, 25, "w");
      if (id === 38) for (let y = 20; y <= 27; y++) set(g, 15, y, "w"), set(g, 16, y, "w"), set(g, 14, y, "s"), set(g, 17, y, "s");
      if (id === 40) for (let y = 20; y <= 26; y++) set(g, 15, y, "y"), set(g, 16, y, "y");
      if (id === 59) {
        for (let x = 10; x <= 21; x++) set(g, x, 24, "r");
        set(g, 15, 25, "r"), set(g, 16, 26, "r");
      }
      if (id === 60) {
        for (const [x, y] of [[12, 21], [19, 22], [14, 24], [18, 25]]) set(g, x, y, "y");
        for (let x = 10; x <= 21; x++) set(g, x, 27, "y");
      }
      if (id === 61) {
        for (let x = 14; x <= 17; x++) for (let y = 21; y <= 23; y++) set(g, x, y, "c");
        for (let x = 10; x <= 21; x++) set(g, x, 25, "r");
      }
    }
  } else if (id === 39) {
    // Tutu: Rueschenrock um die Huefte
    m = ellipse(g, 16, 25.5, 9, 1.8, "p");
    for (const k of m) {
      const x = k % 64, y = Math.floor(k / 64);
      if ((x + y) % 2 === 0) g[y][x] = "w";
    }
  } else if (id === 41) {
    // Krawatte
    m = new Set([...rect(g, 15, 20, 16, 21, "r"), ...poly(g, [[14.5, 22], [17.5, 22], [18, 26], [16, 28], [14, 26]], "r")]);
    for (const [x, y] of [[15, 23], [16, 25]]) set(g, x, y, "y");
  } else if (id === 42) {
    // Medaille an Band
    m = new Set([...stroke(g, [[12, 20], [15.5, 24]], 0.6, 0.6, "c"), ...stroke(g, [[20, 20], [16.5, 24]], 0.6, 0.6, "r")]);
    for (const k of ellipse(g, 16, 25.5, 2, 2, "y")) m.add(k);
    set(g, 16, 25, "e"), set(g, 15, 25, "w");
  } else if (id === 43) {
    // Sheriffstern auf der Brust
    stamp(g, 11, 21, ["..y..", "yyyyy", ".yey.", "yy.yy"]);
    m = allMask(g);
  } else if (id === 44) {
    // Rettungsring um den Bauch
    ring(g, 16, 24.5, 9.5, 3, 0.45, "r");
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (g[y][x] === "r" && Math.floor((x + 1) / 3) % 2 === 0) g[y][x] = "w";
    m = allMask(g);
  } else if (id === 45) {
    // Rucksack (hinter dem Koerper): schaut seitlich und oben heraus
    m = new Set([...rect(g, 6, 15, 25, 27, "n"), ...rect(g, 9, 13, 22, 14, "n")]);
    for (let x = 6; x <= 25; x++) set(g, x, 18, "e");
    set(g, 7, 20, "y"), set(g, 24, 20, "y");
  } else if (id === 46) {
    // Gitarre schraeg auf dem Ruecken: Korpus links unten, Kopf rechts oben
    m = stroke(g, [[9, 22], [26, 4]], 0.7, 0.7, "n");
    for (const k of ellipse(g, 6.5, 24, 4, 4.5, "e")) m.add(k);
    for (const k of ellipse(g, 6.5, 24, 1.3, 1.3, "k")) m.add(k);
    for (const k of rect(g, 25, 2, 28, 5, "n")) m.add(k);
    set(g, 26, 2, "s"), set(g, 28, 4, "s");
  } else if (id === 47) {
    // Bienenfluegel: zwei kleine, gestreifte Fluegelpaare
    m = new Set([...ellipse(g, 6, 15, 4.5, 3, "c"), ...ellipse(g, 6.5, 20.5, 3.5, 2.2, "c")]);
    for (const k of m) {
      const x = k % 64, y = Math.floor(k / 64);
      if ((x + y) % 3 === 0) g[y][x] = "w";
    }
    mirror(g);
    m = allMask(g);
  } else if (id === 48) {
    // Schwert auf dem Ruecken: Griff ueber der rechten Schulter, Klinge links unten
    m = stroke(g, [[5, 29], [22, 9]], 0.8, 0.8, "s");
    for (const k of stroke(g, [[20, 9], [25, 13]], 0.7, 0.7, "y")) m.add(k);
    for (const k of stroke(g, [[23, 8], [27, 3]], 0.7, 0.7, "n")) m.add(k);
    set(g, 27, 2, "y");
  } else if (id === 49) {
    // Jetpack: zwei Tanks neben dem Koerper, Flammen darunter
    m = new Set([...rect(g, 4, 15, 8, 26, "s"), ...rect(g, 23, 15, 27, 26, "s")]);
    for (const x of [4, 23]) for (let k = 0; k <= 4; k++) set(g, x + k, 15, "r");
    for (const cx of [6, 25]) {
      for (const k of poly(g, [[cx - 2.5, 27], [cx + 2.5, 27], [cx, 31.5]], "e")) m.add(k);
      set(g, cx, 28, "y"), set(g, cx, 29, "y");
    }
  } else if (id === 50) {
    // Herz-Brosche auf der Brust
    stamp(g, 13, 21, [".rr.rr", "rwrrrr", "rrrrrr", ".rrrr.", "..rr.."]);
    m = allMask(g);
  } else if (id === 51) {
    // Gold-Kompass auf der Brust
    m = ellipse(g, 16, 23.5, 2.6, 2.6, "y");
    for (const k of ellipse(g, 16, 23.5, 1.6, 1.6, "w")) m.add(k);
    set(g, 16, 22, "r"), set(g, 16, 23, "r"), set(g, 16, 24, "c"), set(g, 16, 25, "c");
  } else if (id === 52) {
    // Blitz-Abzeichen auf der Brust
    stamp(g, 13, 20, ["..yyy", ".yyw.", "yyyyy", "..yy.", ".yy..", "y...."]);
    m = allMask(g);
  } else if (id === 53) {
    // Diamant-Orden an blauem Band
    m = new Set([...stroke(g, [[12, 20], [15.5, 23]], 0.6, 0.6, "c"), ...stroke(g, [[20, 20], [16.5, 23]], 0.6, 0.6, "c")]);
    for (const k of poly(g, [[16, 22], [19, 25], [16, 28.5], [13, 25]], "c")) m.add(k);
    set(g, 15, 24, "w"), set(g, 16, 24, "w"), set(g, 16, 25, "y");
  } else if (id === 54) {
    // Bogen & Koecher (hinter dem Koerper)
    m = new Set([
      ...stroke(g, [[22, 8], [26, 16], [22, 26]], 0.8, 0.8, "n"),
      ...stroke(g, [[22, 8], [22, 26]], 0.4, 0.4, "w"),
      ...rect(g, 6, 14, 9, 25, "n"),
    ]);
    for (const [x, y] of [[6, 12], [8, 11], [7, 13]]) set(g, x, y, "r");
    set(g, 7, 12, "w"), set(g, 9, 12, "w");
  } else if (id === 55) {
    // Skateboard schraeg am Ruecken
    m = stroke(g, [[6, 27], [26, 6]], 1.8, 1.8, "c");
    for (const k of stroke(g, [[8, 25], [24, 8]], 0.7, 0.7, "y")) m.add(k);
    for (const [cx, cy] of [[10, 24], [22, 10]]) for (const k of ellipse(g, cx, cy, 1.4, 1.4, "r")) m.add(k);
  } else if (id === 56) {
    // Zauberstab auf dem Ruecken mit leuchtendem Stern-Kristall
    m = stroke(g, [[6, 29], [25, 7]], 0.7, 0.7, "n");
    for (const k of ellipse(g, 26, 6, 2.6, 2.6, "y")) m.add(k);
    set(g, 26, 6, "w"), set(g, 26, 3, "y"), set(g, 29, 6, "y"), set(g, 23, 6, "c");
  } else if (id === 57) {
    // Schmetterlingsfluegel (hinter dem Koerper, gespiegelt)
    m = new Set([...ellipse(g, 6, 14, 5, 4.2, "p"), ...ellipse(g, 7, 21.5, 4, 3.2, "c")]);
    for (const [x, y] of [[5, 13], [6, 14], [7, 21]]) set(g, x, y, "y");
    set(g, 4, 12, "w"), set(g, 6, 22, "w");
    mirror(g);
    m = allMask(g);
  } else if (id === 58) {
    // Phoenix-Fluegel: feurige Gold-Rot-Fluegel (gespiegelt)
    m = new Set([
      ...poly(g, [[11, 16], [2, 9], [1, 16], [4, 22], [11, 22]], "r"),
      ...poly(g, [[10, 17], [4, 12], [3, 17], [6, 21]], "e"),
      ...poly(g, [[9, 18], [6, 15], [6, 19]], "y"),
    ]);
    set(g, 3, 11, "y"), set(g, 2, 14, "y");
    mirror(g);
    m = allMask(g);
  }
  if (!noOutline) outline(g, m);
  return g;
}

/** Ganzes Ei (ungeschluepftes Pet): gepunktet, wackelt im Renderer */
function eggSprite() {
  const g = grid();
  const m = ellipse(g, 16, 17.5, 8.5, 11, "w");
  for (const k of m) {
    const x = k % 64, y = Math.floor(k / 64);
    if ((x * 5 + y * 3) % 13 === 0) g[y][x] = "c";
    else if ((x * 3 + y * 7) % 17 === 0) g[y][x] = "p";
  }
  for (const [x, y] of [[12, 10], [12, 11], [11, 12]]) set(g, x, y, "s");
  outline(g, m);
  return g;
}

/** Geister-Schweif (32x8 ab Zeile 24): ersetzt beim verhungerten Pet Beine und Bauchunterteil, laeuft in einen
 *  zur Seite schwingenden Schweif aus */
function ghostTail() {
  return [
    "........obbbbbbbbbbbbbbo........",
    "........obbbbbbbbbbbbbbo........",
    ".........obbbbbbbbbbbbbo........",
    ".........obbbbbbbbbbbbbbo.......",
    "..........obbbbbbbbbbbbbbbo.....",
    "...........ooobbbbbbbbbbbbbo....",
    "..............oooooobbbbbbo.....",
    "....................oooooo......",
  ].map((r) => [...r]);
}
function aura() {
  const g = grid();
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    if (i % 2) set(g, Math.round(16 + Math.cos(a) * 14), Math.round(16.5 + Math.sin(a) * 13.5), "y");
  }
  return g;
}

// Nur beim direkten Aufruf schreiben; als Modul importiert (z. B. fuer Varianten-Entwuerfe) nur die Zeichen-Werkzeuge
export { CH, SPECIES, grid, set, get, ellipse, rect, poly, stroke, outline, shade, mirror, stamp, symmetric, baseBody, nose, muzzle, bodies, earsOf, tailOf };
if (import.meta.url === `file://${process.argv[1]}`) {
// ------------------------------------------------------------------ Kodierung + Solidity

function pack(g) {
  const flat = g.flat().map((c) => {
    if (!(c in CH)) throw new Error(`unbekanntes Zeichen ${c}`);
    return CH[c];
  });
  if (flat.length % 2) flat.push(0);
  let hex = "";
  for (let i = 0; i < flat.length; i += 2) hex += ((flat[i] << 4) | flat[i + 1]).toString(16).padStart(2, "0");
  return hex;
}

const chain = (name, items, size, from = 0, rest = `""`) =>
  `    /// @dev ${size}\n    function ${name}(uint256 i) external ${rest === `""` ? "pure" : "view"} returns (bytes memory) {\n` +
  items.map((h, i) => `        if (i == ${i + from}) return hex"${h}";`).join("\n") +
  `\n        return ${rest};\n    }\n`;
// Arten ab SPLIT liegen in SpriteBodies2 (24-KB-Limit pro Contract); SpriteBodies leitet dorthin weiter
const SPLIT = 23;

const bodyHex = bodies.map((f) => pack(f()));
const earHex = SPECIES.map((_, i) => pack(earsOf(i)));
const tailHex = SPECIES.map((_, i) => pack(tailOf(i)));

const header = `// SPDX-License-Identifier: MIT
// AUTOMATISCH ERZEUGT von contracts/art/build-sprites.mjs – nicht von Hand bearbeiten.
pragma solidity ^0.8.24;
`;

const OUT = new URL("../contracts/pixel/", import.meta.url);
mkdirSync(OUT, { recursive: true });
writeFileSync(
  new URL("SpriteBodies.sol", OUT),
  header +
    `
import {SpriteBodies2} from "./SpriteBodies2.sol";

/// @title SpriteBodies – Pixel-Art der ${SPECIES.length} Arten (4 Bit pro Pixel, Zeile fuer Zeile)
/// @notice Index = Spezies (${SPECIES.map((s, i) => `${i} ${s}`).join(", ")}). Arten ab ${SPLIT} liegen in SpriteBodies2.
contract SpriteBodies {
    SpriteBodies2 public immutable more;

    constructor(SpriteBodies2 more_) {
        more = more_;
    }

${chain("body", bodyHex.slice(0, SPLIT), "32x32", 0, "more.body(i)")}
${chain("ears", earHex.slice(0, SPLIT), "32x20, Zeilen 0..19, hinter dem Koerper", 0, "more.ears(i)")}
${chain("tail", tailHex.slice(0, SPLIT), "12x16 ab (20,13), hinter dem Koerper", 0, "more.tail(i)")}}
`,
);
writeFileSync(
  new URL("SpriteBodies2.sol", OUT),
  header +
    `
/// @title SpriteBodies2 – Pixel-Art der Arten ab ${SPLIT} (${SPECIES.slice(SPLIT).map((s, i) => `${i + SPLIT} ${s}`).join(", ")})
contract SpriteBodies2 {
${chain("body", bodyHex.slice(SPLIT), "32x32", SPLIT)}
${chain("ears", earHex.slice(SPLIT), "32x20, Zeilen 0..19, hinter dem Koerper", SPLIT)}
${chain("tail", tailHex.slice(SPLIT), "12x16 ab (20,13), hinter dem Koerper", SPLIT)}}
`,
);
writeFileSync(
  new URL("SpriteExtras.sol", OUT),
  header +
    `
/// @title SpriteExtras – Eierschale, ganzes Ei, Aura, Geister-Schweif
contract SpriteExtras {
    /// @dev 32x14 ab Zeile 18
    function shell() external pure returns (bytes memory) {
        return hex"${pack(shellSprite())}";
    }

    /// @dev 32x32 ungeschluepftes Ei
    function egg() external pure returns (bytes memory) {
        return hex"${pack(eggSprite())}";
    }

    /// @dev 32x8 ab Zeile 24: Geister-Schweif statt Beinen (verhungertes Pet)
    function ghostTail() external pure returns (bytes memory) {
        return hex"${pack(ghostTail())}";
    }

    /// @dev 32x32 Ring fuer legendaere Pets
    function aura() external pure returns (bytes memory) {
        return hex"${pack(aura())}";
    }
}
`,
);
const bitmask = (ids) => "0x" + ids.reduce((a, i) => a | (1n << BigInt(i)), 0n).toString(16);
writeFileSync(
  new URL("SpriteCosmetics.sol", OUT),
  header +
    `
/// @title SpriteCosmetics – Pixel-Art aller ${COSMETICS.length - 1} Accessoires (Index = Item-ID in Cosmetics)
/// @notice ${COSMETICS.slice(1).map((n, i) => `${i + 1} ${n}`).join(", ")}
contract SpriteCosmetics {
    uint256 private constant BACK = ${bitmask(BACK_ITEMS)};
    uint256 private constant EYES = ${bitmask(EYE_ITEMS)};

    /// @notice Hinter dem Koerper zeichnen (Fluegel, Umhang)
    function isBack(uint256 i) external pure returns (bool) {
        return i < 256 && (BACK >> i) & 1 == 1;
    }

    /// @notice Verdeckt die Augen (kein Blinzeln)
    function coversEyes(uint256 i) external pure returns (bool) {
        return i < 256 && (EYES >> i) & 1 == 1;
    }

${chain("cosmetic", COSMETICS.map((_, i) => (i === 0 ? "" : pack(cosmetic(i)))), "32x32")}}
`,
);

// ASCII-Vorschau (Koerper + Ohren + Schwanz zusammengesetzt)
mkdirSync(new URL("./out/", import.meta.url), { recursive: true });
const preview = SPECIES.map((name, i) => {
  const c = grid();
  const ears = earsOf(i), tail = tailOf(i), body = bodies[i]();
  ears.forEach((r, y) => r.forEach((ch, x) => ch !== "." && (c[y][x] = ch)));
  tail.forEach((r, y) => r.forEach((ch, x) => ch !== "." && (c[y + 13][x + 20] = ch)));
  body.forEach((r, y) => r.forEach((ch, x) => ch !== "." && (c[y][x] = ch)));
  return `${name}\n` + c.map((r) => r.join("")).join("\n");
}).join("\n\n");
const catWith = (id) => {
  const c = grid();
  const layer = (g, ox = 0, oy = 0) => g.forEach((r, y) => r.forEach((ch, x) => ch !== "." && (c[y + oy][x + ox] = ch)));
  if (BACK_ITEMS.includes(id)) layer(cosmetic(id));
  layer(earsOf(0)), layer(tailOf(0), 20, 13), layer(bodies[0]());
  if (!BACK_ITEMS.includes(id)) layer(cosmetic(id));
  return `${COSMETICS[id]}\n` + c.map((r) => r.join("")).join("\n");
};
const itemPreview = COSMETICS.map((_, i) => i).slice(1).map(catWith).join("\n\n");
writeFileSync(new URL("./out/preview.txt", import.meta.url), preview + "\n\n" + itemPreview + "\n\nEi\n" + eggSprite().map((r) => r.join("")).join("\n"));
console.log(`Sprites: ${SPECIES.length} Arten, Bytes Koerper ${bodyHex.join("").length / 2}, Ohren ${earHex.join("").length / 2}, Schwaenze ${tailHex.join("").length / 2}`);
}

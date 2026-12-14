import { useState } from "react";
import type React from "react";
import { ITEM_EMOJI, RARITY, SLOTS, slotItem } from "../contracts";
import { useShopItems, type Item, type PetView } from "../hooks";
import { ItemSprite } from "./Loot";
import { ImageViewer } from "./common";

// ================================================================ DNA-Farben & Seltenheits-Boni (1:1 wie PetRenderer / PetFur)

type DnaColors = {
  main: string;
  light: string;
  dark: string;
  /** Nominelle Fleckfarbe laut Gen (fuer Fleckfarbe-Swatch) */
  spotRaw: string;
  /** Kontrastgesicherte Fleckfarbe auf dem Hauptfell (wie PetFur.style() Z. 77-79) */
  spot: string;
};

const BASE_PALETTES: Record<string, [string, string, string]> = {
  Karamell: ["#e0a46e", "#fbe6cf", "#94592c"],
  Schiefer: ["#a9b0c8", "#eceff8", "#5b6180"],
  Pfirsich: ["#ffad85", "#ffe3d3", "#c8664a"],
  Minze: ["#7fe0c0", "#dcfff3", "#2f9c7c"],
  Lavendel: ["#b9a3ff", "#efe9ff", "#6e55c9"],
  Himmel: ["#86c5ff", "#e4f3ff", "#3f82cc"],
  Lagune: ["#4fd1c5", "#c9fff9", "#2c6e8f"],
  Lava: ["#ff6b4a", "#ffd2b8", "#9e2a1c"],
  Galaxie: ["#6a4cff", "#c7b8ff", "#24185e"],
  Gold: ["#f6c344", "#fff4c9", "#a87b00"],
};

const PALETTE_ORDER = [
  "Karamell",
  "Schiefer",
  "Pfirsich",
  "Minze",
  "Lavendel",
  "Himmel",
  "Lagune",
  "Lava",
  "Galaxie",
  "Gold",
] as const;

const SPOT_HEX: Record<string, string> = {
  Schwarz: "#2a2230",
  Weiss: "#fff8ee",
  Weiß: "#fff8ee",
  Creme: "#f3dfb6",
  Zimt: "#c27c3e",
  Schoko: "#6b3f26",
  Grau: "#8a8f9c",
  Rost: "#b5452b",
};

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, n));
}

function shiftHex(hex: string, d: [number, number, number]): string {
  const v = parseInt(hex.slice(1), 16);
  const r = clampByte(((v >> 16) & 0xff) + d[0]);
  const g = clampByte(((v >> 8) & 0xff) + d[1]);
  const b = clampByte((v & 0xff) + d[2]);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function lumaHex(hex: string): number {
  const v = parseInt(hex.slice(1), 16);
  const r = (v >> 16) & 0xff;
  const g = (v >> 8) & 0xff;
  const b = v & 0xff;
  return Math.floor((2 * r + 5 * g + b) / 8);
}

/** Exakte Fell- und Fleckfarben dieses Pets (inkl. Gen-13-Farbtonverschiebung & Kontrastschutz aus PetFur.sol) */
function extractPetColors(view: PetView): DnaColors {
  const colorName = String(view.attrs.Farbe ?? "Schiefer");
  const spotName = String(view.attrs.Fleckfarbe ?? "Fellton");
  const dna = view.pet.dna;

  let palIdx = PALETTE_ORDER.indexOf(colorName as (typeof PALETTE_ORDER)[number]);
  if (palIdx < 0 && dna > 0n) {
    const r = Number(dna & 0xffffn) % 100;
    palIdx = r < 80 ? r % 6 : r < 92 ? 6 + (r % 2) : r < 98 ? 8 : 9;
  }
  const base = BASE_PALETTES[PALETTE_ORDER[palIdx] ?? colorName] ?? BASE_PALETTES.Schiefer;

  let shift: [number, number, number] = [0, 0, 0];
  if (dna > 0n && palIdx >= 0 && palIdx < 8) {
    const g13 = Number((dna >> BigInt(16 * 13)) & 0xffffn);
    shift = [(g13 % 41) - 20, ((g13 >> 5) % 41) - 20, ((g13 >> 10) % 41) - 20];
  }

  const main = shiftHex(base[0], shift);
  const light = shiftHex(base[1], shift);
  const dark = shiftHex(base[2], shift);
  const spotRaw = SPOT_HEX[spotName] ?? dark;
  const spot = Math.abs(lumaHex(spotRaw) - lumaHex(main)) < 48 ? dark : spotRaw;

  return { main, light, dark, spotRaw, spot };
}

/** Seltenheits-Punkte einzelner Gene laut PetRenderer.look() -> seltene Gene im Steckbrief hervorheben */
function traitRarityBonus(key: string, val: string, view: PetView): { pts: number; tag?: string } {
  const species = String(view.attrs.Spezies ?? "");
  if (key === "Spezies") {
    if (val === "Drache") return { pts: 3, tag: "MYTHISCH" };
    if (val === "Giraffe" || val === "Nashorn" || val === "Krokodil") return { pts: 2, tag: "SELTEN" };
    if (val === "Frosch" || val === "Elefant" || val === "Löwe" || val === "Wolf") return { pts: 1, tag: "UNCOMMON" };
  }
  if (key === "Rasse" && val === "Mischling") return { pts: 2, tag: "FUSION" };
  if ((key === "Ohren" || key === "Schwanz") && species && val && val !== "–" && val !== species) {
    return { pts: 1, tag: "MIX" };
  }
  if (key === "Farbe") {
    if (val === "Gold") return { pts: 6, tag: "LEGENDÄR" };
    if (val === "Galaxie") return { pts: 4, tag: "EPISCH" };
    if (val === "Lagune" || val === "Lava") return { pts: 2, tag: "SELTEN" };
  }
  if (key === "Augen") {
    if (val === "Sternenaugen") return { pts: 2, tag: "SELTEN" };
    if (val === "Herzaugen") return { pts: 1, tag: "SPECIAL" };
  }
  if (key === "Muster" && val === "Herz") return { pts: 1, tag: "SPECIAL" };
  if (key === "Hintergrund" && val === "Schnee") return { pts: 2, tag: "SELTEN" };
  return { pts: 0 };
}

// ================================================================ Pixel-Art Mini-Sprite Renderer (crispEdges SVG)

export function AsciiPixelSvg({
  rows,
  palette,
  size = 32,
}: {
  rows: readonly string[];
  palette: Record<string, string>;
  size?: number;
}) {
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const rects: React.ReactNode[] = [];
  for (let y = 0; y < h; y++) {
    const row = rows[y];
    let x = 0;
    while (x < w) {
      const ch = row[x] ?? ".";
      const fill = ch === "." ? undefined : palette[ch];
      if (!fill) {
        x++;
        continue;
      }
      let run = 1;
      while (x + run < w && (row[x + run] ?? ".") === ch) run++;
      rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={run} height={1} fill={fill} />);
      x += run;
    }
  }
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className="dossier-px-svg"
      aria-hidden="true"
    >
      {rects}
    </svg>
  );
}

const SPECIES_SPRITES: Record<string, readonly string[]> = {
  Katze: [
    "............",
    "..##....##..",
    ".#ML#..#LM#.",
    ".#MM####MM#.",
    ".#MMMMMMMM#.",
    ".#M#MMMM#M#.",
    ".#MPM##MPM#.",
    "..#MLLLLM#..",
    "...######...",
    "............",
  ],
  Fuchs: [
    "............",
    ".##......##.",
    ".#M#....#M#.",
    ".#ML####LM#.",
    ".#MMMMMMMM#.",
    ".#W#MMMM#W#.",
    ".#WWMMMMWW#.",
    "..#WW##WW#..",
    "...######...",
    "............",
  ],
  Hase: [
    "..##....##..",
    ".#ML#..#LM#.",
    ".#ML#..#LM#.",
    "..#M####M#..",
    ".#MMMMMMMM#.",
    ".#M#MMMM#M#.",
    ".#MPLLLLPM#.",
    "..#MMMMMM#..",
    "...######...",
    "............",
  ],
  Bär: [
    "............",
    ".###....###.",
    "#MDL####LDM#",
    "#MMMMMMMMMM#",
    ".#MMMMMMMM#.",
    ".#M#MMMM#M#.",
    ".#MMLLLLMM#.",
    "..#ML##LM#..",
    "...######...",
    "............",
  ],
  Frosch: [
    "............",
    "..###..###..",
    ".#MW#..#WM#.",
    ".#WE####EW#.",
    "#MMMMMMMMMM#",
    "#PMMMMMMMMP#",
    "#M########M#",
    ".#LLLLLLLL#.",
    "..########..",
    "............",
  ],
  Drache: [
    ".GG......GG.",
    ".#G#....#G#.",
    "..#G####G#..",
    "##DMMMMMMD##",
    "#D#M#MM#M#D#",
    ".##MMMMMM##.",
    "..#MDMMDM#..",
    "..#GGGGGG#..",
    "...######...",
    "............",
  ],
  Giraffe: [
    "..GG....GG..",
    "..##....##..",
    ".##M####M##.",
    "#LMDMMMMDML#",
    ".#M#MMMM#M#.",
    ".#MMMMMMMM#.",
    "..#LLLLLL#..",
    "..#L#LL#L#..",
    "...######...",
    "............",
  ],
  Elefant: [
    "............",
    "..########..",
    ".##MMMMMM##.",
    "#DMMMMMMMMD#",
    "#DM#MMMM#MD#",
    "#DLMMMMMMLD#",
    ".###MMMM###.",
    "....#MM#....",
    "....####....",
    "............",
  ],
  Nashorn: [
    ".....GG.....",
    ".##.#WG#.##.",
    "#DM##WW##MD#",
    ".#MMMMMMMM#.",
    ".#M#MMMM#M#.",
    ".#MMMMMMMM#.",
    "..#LLLLLL#..",
    "...######...",
    "............",
    "............",
  ],
  Krokodil: [
    "..###..###..",
    ".#MMM##MMM#.",
    ".#MMMMMMMM#.",
    ".#M#MMMM#M#.",
    ".#MMMMMMMM#.",
    "#MMM#MM#MMM#",
    "#MMWMMMMWMM#",
    "#M########M#",
    ".#W#W##W#W#.",
    "..########..",
  ],
  Pinguin: [
    "............",
    "...######...",
    "..#MMMMMM#..",
    ".#MWWMMWWM#.",
    ".#W#WWWW#W#.",
    ".#WWWWWWWW#.",
    ".#MWWGGWWM#.",
    "..#MWOOWM#..",
    "...######...",
    "............",
  ],
  Eule: [
    "............",
    ".##......##.",
    ".#DM####MD#.",
    ".#MWWMMWWM#.",
    ".#MW#MM#WM#.",
    ".#MMGGGGMM#.",
    ".#MLLLLLLM#.",
    "..#ML##LM#..",
    "...######...",
    "............",
  ],
  Schildkröte: [
    "............",
    "....####....",
    "...#MMMM#...",
    "..#M#MM#M#..",
    ".##########.",
    "#DLDLDLDLDL#",
    "#LDLDLDLDLD#",
    ".##########.",
    "..##....##..",
    "............",
  ],
  Löwe: [
    "............",
    "..########..",
    ".#DDDDDDDD#.",
    "#DDMMMMMMDD#",
    "#DM#MMMM#MD#",
    "#DMMLLLLMMD#",
    "#DDML##LMDD#",
    ".#DDDDDDDD#.",
    "..########..",
    "............",
  ],
  Wolf: [
    "............",
    ".##......##.",
    ".#D#....#D#.",
    ".#DM####MD#.",
    ".#MLMMMMLM#.",
    ".#M#MMMM#M#.",
    ".#MLLLLLLM#.",
    "..#LL##LL#..",
    "...######...",
    "............",
  ],
  Axolotl: [
    "............",
    "P..######..P",
    ".P#MMMMMM#P.",
    "PP#M#MM#M#PP",
    ".P#MMMMMM#P.",
    "P.#MMMMMM#.P",
    "..#MM##MM#..",
    "...######...",
    "............",
    "............",
  ],
  Nilpferd: [
    "............",
    "..##....##..",
    ".#MP####PM#.",
    ".#M#MMMM#M#.",
    "#LLLLLLLLLL#",
    "#LEELLLLEEL#",
    "#LLLLLLLLLL#",
    "#L########L#",
    ".#LWLLLLWL#.",
    "..########..",
  ],
  Otter: [
    "............",
    "............",
    ".##.####.##.",
    ".#M#MMMM#M#.",
    ".#M#MMMM#M#.",
    "E#MLLLLLLM#E",
    ".#LWW##WWL#.",
    "E#LWWLLWWL#E",
    "..#LLLLLL#..",
    "...######...",
  ],
  Flamingo: [
    "............",
    "...######...",
    "..#PPPPPP#..",
    ".#PWPPPPPP#.",
    ".#P#PPPP#P#.",
    ".#PPPWWWPP#.",
    ".#PPPWWWW#..",
    "..#PPPWEE#..",
    "...####EE#..",
    ".......##...",
  ],
  Oktopus: [
    "...######...",
    "..#MMMMMM#..",
    ".#MLMMMMMM#.",
    ".#M#MMMM#M#.",
    ".#MMMMMMMM#.",
    "..#MMMMMM#..",
    ".#M#M##M#M#.",
    "#M#.M#.#M#M#",
    ".#..#...#.#.",
    "............",
  ],
  Faultier: [
    "............",
    "...######...",
    "..#MMMMMM#..",
    ".#MLLLLLLM#.",
    ".#DD#LL#DD#.",
    ".#MDLLLLDM#.",
    ".#MLL##LLM#.",
    "..#LLLLLL#..",
    "...######...",
    "............",
  ],
  Panda: [
    "............",
    ".##......##.",
    "#EE#....#EE#",
    "#EE######EE#",
    ".#WWWWWWWW#.",
    ".#EWWWWWWE#.",
    ".#EEWWWWEE#.",
    "..#WW##WW#..",
    "...######...",
    "............",
  ],
  Igel: [
    "#.#.#..#.#.#",
    ".#D#D##D#D#.",
    "#DDDDDDDDDD#",
    "D#DLLLLLLD#D",
    "#D#L#LL#L#D#",
    "D#LLLLLLLL#D",
    "#D#LLWWLL#D#",
    "D.#LLEELL#.D",
    "...#LLLL#...",
    "....####....",
  ],
  Alpaka: [
    ".##......##.",
    ".#P#LLLL#P#.",
    "#LLLLLLLLLL#",
    "#LLLMMMMLLL#",
    "#LM#MMMM#ML#",
    "#LMMMMMMMML#",
    "#LMMM##MMML#",
    ".#LMMMMMML#.",
    "..#LLLLLL#..",
    "...######...",
  ],
  Papagei: [
    ".....##.....",
    "....#GG#....",
    "...#MMMM#...",
    "..#MMMMMM#..",
    ".#M#MMMM#M#.",
    ".#MMWWWWMM#.",
    ".#MMWWW#MM#.",
    "..#MMMWMM#..",
    "...#MMMM#...",
    "....####....",
  ],
  Strauss: [
    "....#..#....",
    "...#P##P#...",
    "..#PPPPPP#..",
    ".#P#PPPP#P#.",
    ".#PPPPPPPP#.",
    ".#GGGGGGGG#.",
    "..#OOOOOO#..",
    "...#PPPP#...",
    "..#MMMMMM#..",
    "...######...",
  ],
  Hund: [
    "#D#......#D#",
    "#OD#....#DO#",
    "#ODD####DDO#",
    ".#DDDDDDDD#.",
    ".#DOODDOOD#.",
    ".#D#DDDD#D#.",
    ".#DOOOOOOD#.",
    "..#OO##OO#..",
    "...#OOOO#...",
    "....####....",
  ],
  Fledermaus: [
    "#..........#",
    "#P#......#P#",
    "#PM#....#MP#",
    "#MM######MM#",
    ".#MMMMMMMM#.",
    ".#M#MMMM#M#.",
    ".#MMMMMMMM#.",
    "..#M####M#..",
    "...#W##W#...",
    "....####....",
  ],
  "Waschbär": [
    "............",
    ".##......##.",
    "#WD#....#DW#",
    "#WM######MW#",
    ".#WWMMMMWW#.",
    "#EEWEEEEWEE#",
    ".#MMMMMMMM#.",
    ".#MWW##WWM#.",
    "..#WWWWWW#..",
    "...######...",
  ],
  Schlange: [
    "............",
    "...######...",
    "..#MMMMMM#..",
    ".#MMDMMDMM#.",
    ".#M#MMMM#M#.",
    ".#MMMMMMMM#.",
    ".#MM#MM#MM#.",
    "..#MMCCMM#..",
    "...##CC##...",
    "....C..C....",
  ],
  Maus: [
    ".###....###.",
    "#PPM#..#MPP#",
    "#PPM####MPP#",
    ".##MMMMMM##.",
    ".#M#MMMM#M#.",
    ".#MMMMMMMM#.",
    ".#MLLPPLLM#.",
    "..#LLLLLL#..",
    "...######...",
    "............",
  ],
};

function basePixelPalette(c: DnaColors): Record<string, string> {
  return {
    "#": "#181224",
    M: c.main,
    L: c.light,
    D: c.dark,
    S: c.spot,
    R: c.spotRaw,
    W: "#fff8ee",
    P: "#ff8fb1",
    G: "#ffc93c",
    O: "#f28c28",
    C: "#e23d4f",
    B: "#5fd8ff",
    E: "#181224",
    X: "#443c6e",
    Y: "#292347",
  };
}

/** Exakte 3x3 Pixel-Augen aus PetRenderer.sol (EYES-Konstante) mit dunklem Kontrastrand fuer helle Felle */
const EYE_PATTERNS: Record<string, [readonly string[], readonly string[]]> = {
  Kulleraugen: [
    ["EEW", "EEE", "EEE"],
    ["EEW", "EEE", "EEE"],
  ],
  Schläfrig: [
    ["...", "EEE", "..."],
    ["...", "EEE", "..."],
  ],
  Zwinkernd: [
    ["EEW", "EEE", "EEE"],
    [".E.", "E.E", "..."],
  ],
  Funkelnd: [
    ["EBW", "BBB", "EBE"],
    ["EBW", "BBB", "EBE"],
  ],
  Herzaugen: [
    ["PEP", "PPP", "EPE"],
    ["PEP", "PPP", "EPE"],
  ],
  Sternenaugen: [
    ["EGE", "GWG", "GEG"],
    ["EGE", "GWG", "GEG"],
  ],
};

function renderEyesSprite(val: string, c: DnaColors) {
  const [left, right] = EYE_PATTERNS[val] ?? EYE_PATTERNS.Kulleraugen;
  const grid: string[][] = Array.from({ length: 9 }, (_, y) =>
    Array.from({ length: 13 }, (_, x) => {
      if (y === 0 || y === 8 || x === 0 || x === 12) return "#";
      if (y === 1) return "L";
      return "M";
    }),
  );
  for (let dy = 0; dy < 3; dy++) {
    for (let dx = 0; dx < 3; dx++) {
      if (left[dy][dx] !== ".") grid[3 + dy][2 + dx] = left[dy][dx];
      if (right[dy][dx] !== ".") grid[3 + dy][8 + dx] = right[dy][dx];
    }
  }
  grid[6][1] = "P";
  grid[6][11] = "P";
  return <AsciiPixelSvg rows={grid.map((r) => r.join(""))} palette={basePixelPalette(c)} />;
}

/** Exakte Pixel-Münder aus PetRenderer.sol (_mouth) */
function renderMouthSprite(val: string, c: DnaColors) {
  const rowsByKind: Record<string, readonly string[]> = {
    Lächeln: [
      "############",
      "#LLLLLLLLLL#",
      "#MMMMMMMMMM#",
      "#PMMMMMMMMP#",
      "#MMM#MM#MMM#",
      "#MMMM##MMMM#",
      "#MMMMMMMMMM#",
      "############",
    ],
    Katzenmund: [
      "############",
      "#LLLLLLLLLL#",
      "#MMMMMMMMMM#",
      "#PMMMMMMMMP#",
      "#MM#M##M#MM#",
      "#MMM#MM#MMM#",
      "#MMMMMMMMMM#",
      "############",
    ],
    Staunend: [
      "############",
      "#LLLLLLLLLL#",
      "#MMMMMMMMMM#",
      "#PMM.##.MMP#",
      "#MMM#PP#MMM#",
      "#MMMM##MMMM#",
      "#MMMMMMMMMM#",
      "############",
    ],
    Zunge: [
      "############",
      "#LLLLLLLLLL#",
      "#MMMMMMMMMM#",
      "#PMMMMMMMMP#",
      "#MMM####MMM#",
      "#MMM#PP#MMM#",
      "#MMMM##MMMM#",
      "############",
    ],
  };
  const rows = rowsByKind[val] ?? rowsByKind.Lächeln;
  return <AsciiPixelSvg rows={rows.map((r) => r.replace(/\./g, "M"))} palette={basePixelPalette(c)} />;
}

/** Mini-Landschaft analog PetDecor.background() */
function renderBgSprite(val: string) {
  const scenes: Record<string, { rows: readonly string[]; pal: Record<string, string> }> = {
    Sonnenuntergang: {
      pal: { "#": "#181224", S: "#ffb48a", G: "#c97b5a", U: "#ffe7a0", H: "#ff9468" },
      rows: [
        "############",
        "#SSSSSSUUUS#",
        "#SSSSSUUUUS#",
        "#SSSSSSUUUS#",
        "#SSSSSSSSSS#",
        "#HHHHHHHHHH#",
        "#SSSSSSSSSS#",
        "#GGGGGGGGGG#",
        "#GGGGGGGGGG#",
        "############",
      ],
    },
    Minzwiese: {
      pal: { "#": "#181224", S: "#c8f2dc", G: "#6cc47a", T: "#4fa35e", W: "#ffffff" },
      rows: [
        "############",
        "#SSSSSSSSSS#",
        "#SSWWSSSSSS#",
        "#SWWWWSSSSS#",
        "#SSSSSSSSSS#",
        "#SSSSSSSSST#",
        "#STSSSSSTST#",
        "#GGGGGGGGGG#",
        "#GGGGGGGGGG#",
        "############",
      ],
    },
    Sternennacht: {
      pal: { "#": "#181224", S: "#1d2150", G: "#3a3f7a", W: "#ffffff", M: "#fff6c7" },
      rows: [
        "############",
        "#SWSSSSMMSS#",
        "#SSSSSSMMSS#",
        "#SSSSWSSMMM#",
        "#SSSSSSSSSS#",
        "#SSWSSSSWSS#",
        "#SSSSSSSSSS#",
        "#GGGGGGGGGG#",
        "#GGGGGGGGGG#",
        "############",
      ],
    },
    Zuckerwatte: {
      pal: { "#": "#181224", S: "#ffd6ec", G: "#e6b3e6", W: "#ffffff" },
      rows: [
        "############",
        "#SSSSSSSSSS#",
        "#SSWWSSSSSS#",
        "#SWWWWSSWWS#",
        "#SSSSSSWWWW#",
        "#SSSSSSSSSS#",
        "#SSSSSSSSSS#",
        "#GGGGGGGGGG#",
        "#GGGGGGGGGG#",
        "############",
      ],
    },
    Ozean: {
      pal: { "#": "#181224", S: "#9fdcff", G: "#3f8fd0", W: "#e6f7ff" },
      rows: [
        "############",
        "#SSSSSSSSSS#",
        "#SSSSSSSWWS#",
        "#SSWSSSSWWS#",
        "#SSSSSSSSSS#",
        "#SSSSWSSSSS#",
        "#SGSSGSGGSG#",
        "#GGGGGGGGGG#",
        "#GGGGGGGGGG#",
        "############",
      ],
    },
    Creme: {
      pal: { "#": "#181224", S: "#fff1d6", G: "#e6c99a", P: "#ff8fb1", B: "#86c5ff", Y: "#ffc93c", M: "#7fe0c0" },
      rows: [
        "############",
        "#SSSSSSSSSS#",
        "#SSPSSSSBSS#",
        "#SSSSSSSSSS#",
        "#SSSSYSSSSS#",
        "#SSSSSSSMSS#",
        "#SSSSSSSSSS#",
        "#GGGGGGGGGG#",
        "#GGGGGGGGGG#",
        "############",
      ],
    },
    Schnee: {
      pal: { "#": "#181224", S: "#b9cde6", G: "#f4f8ff", T: "#2f6b4f", B: "#6b4a2b", W: "#ffffff" },
      rows: [
        "############",
        "#SSWSSSSWSS#",
        "#SSSSSWSSSS#",
        "#SSWSSSSSSW#",
        "#SSWTWSSWSS#",
        "#SSTTTWSSSS#",
        "#STTTTTSSWW#",
        "#GGGBGGGGGG#",
        "#GGGGGGGGGG#",
        "############",
      ],
    },
  };
  const sc = scenes[val] ?? scenes.Sonnenuntergang;
  // Zeilen sicher auf 12 Zeichen begrenzen
  return <AsciiPixelSvg rows={sc.rows.map((r) => r.slice(0, 12))} palette={sc.pal} />;
}

/** 3-Ton-Pixel-Palette fuer "Farbe" */
function renderPaletteSprite(c: DnaColors, val: string) {
  const sparkle = val === "Gold" || val === "Galaxie";
  const rows = [
    "............",
    ".##########.",
    ".#LLLMMDDD#.",
    ".#WLLMMDDD#.",
    ".#LLLMMDDD#.",
    ".#LLLMMDDD#.",
    ".#LLLMMDDD#.",
    ".#LLLMMDDD#.",
    ".##########.",
    "............",
  ];
  const pal = basePixelPalette(c);
  if (sparkle) pal.W = "#ffffff";
  return <AsciiPixelSvg rows={rows} palette={pal} />;
}

/** Kontrast-Swatch fuer "Fleckfarbe" (nominelle Fleckfarbe R auf Hauptfell M) */
function renderSpotColorSprite(c: DnaColors) {
  const rows = [
    "............",
    ".#######....",
    ".#WMMMM#....",
    ".#MMMM######",
    ".#MMMM#RRRR#",
    ".#MMMM#RRRR#",
    ".######RRRR#",
    "......#RRRR#",
    "......######",
    "............",
  ];
  return <AsciiPixelSvg rows={rows} palette={basePixelPalette(c)} />;
}

/** Muster-Swatch (Keins, Bauch, Punkte, Tigerstreifen, Herz) */
function renderPatternSprite(val: string, c: DnaColors) {
  if (val === "Keins" || val === "–") {
    return (
      <AsciiPixelSvg
        rows={[
          "............",
          ".##..##..##.",
          ".#Y..YY..Y#.",
          "............",
          ".#Y..XX..Y#.",
          ".#Y..XX..Y#.",
          "............",
          ".#Y..YY..Y#.",
          ".##..##..##.",
          "............",
        ]}
        palette={basePixelPalette(c)}
      />
    );
  }
  const map: Record<string, readonly string[]> = {
    Bauch: [
      ".##########.",
      ".#MMMMMMMM#.",
      ".#MMLLLLMM#.",
      ".#MLLLLLLM#.",
      ".#MLLLLLLM#.",
      ".#MLLLLLLM#.",
      ".#MMLLLLMM#.",
      ".##########.",
    ],
    Punkte: [
      ".##########.",
      ".#MDMMMMDM#.",
      ".#MMMMDMMM#.",
      ".#MMDMMMMM#.",
      ".#MMMMMMDM#.",
      ".#MDMMMDMM#.",
      ".#MMMMMMMM#.",
      ".##########.",
    ],
    Tigerstreifen: [
      ".##########.",
      ".#DMMDMMDM#.",
      ".#MDMMDMMD#.",
      ".#MMDMMDMM#.",
      ".#DMMDMMDM#.",
      ".#MDMMDMMD#.",
      ".#MMDMMDMM#.",
      ".##########.",
    ],
    Herz: [
      ".##########.",
      ".#MMMMMMMM#.",
      ".#MMPMMPMM#.",
      ".#MPPPPPPM#.",
      ".#MMPPPPMM#.",
      ".#MMMPPMMM#.",
      ".#MMMMMMMM#.",
      ".##########.",
    ],
  };
  return <AsciiPixelSvg rows={map[val] ?? map.Bauch} palette={basePixelPalette(c)} />;
}

/** Fellzeichnungs-Swatch (Keine, Tupfen, Leopard, Kuhflecken, Zebra, Sattel, Scheckig, Sommersprossen) */
function renderMarkingSprite(val: string, c: DnaColors) {
  if (val === "Keine" || val === "Keins" || val === "–") return renderPatternSprite("Keins", c);
  const map: Record<string, readonly string[]> = {
    Tupfen: [
      ".##########.",
      ".#MSMMMMSM#.",
      ".#MMMMSSMM#.",
      ".#MSSMMMMM#.",
      ".#MMMMMMSM#.",
      ".#MSMMSSMM#.",
      ".#MMMMMMMM#.",
      ".##########.",
    ],
    Leopard: [
      ".##########.",
      ".#MSSMMMMM#.",
      ".#SDSMMSSM#.",
      ".#MSSMSDSM#.",
      ".#MMMMMSSM#.",
      ".#MSSMMMMM#.",
      ".#MSDSMMMM#.",
      ".##########.",
    ],
    Kuhflecken: [
      ".##########.",
      ".#SSSMMMMM#.",
      ".#SSSSMMSM#.",
      ".#MSSMMSSS#.",
      ".#MMMMSSSS#.",
      ".#SSMMSMMM#.",
      ".#SSSMMMMM#.",
      ".##########.",
    ],
    Zebra: [
      ".##########.",
      ".#SSMMSSMM#.",
      ".#MSSMMSSM#.",
      ".#MMSSMMSS#.",
      ".#SSMMSSMM#.",
      ".#MSSMMSSM#.",
      ".#MMSSMMSS#.",
      ".##########.",
    ],
    Sattel: [
      ".##########.",
      ".#MSSSSSSM#.",
      ".#MMMMMMMM#.",
      ".#MMSSSSMM#.",
      ".#MSSSSSSM#.",
      ".#MMSSSSMM#.",
      ".#MMMMMMMM#.",
      ".##########.",
    ],
    Scheckig: [
      ".##########.",
      ".#SSMMMMSS#.",
      ".#SSMMMMSS#.",
      ".#MMSSSSMM#.",
      ".#MMSSSSMM#.",
      ".#SSMMMMSS#.",
      ".#SSMMMMSS#.",
      ".##########.",
    ],
    Sommersprossen: [
      ".##########.",
      ".#MMMMMMMM#.",
      ".#MMMMMMMM#.",
      ".#SMSMMSMS#.",
      ".#MSMMMMMS#.",
      ".#MMMMMMMM#.",
      ".#MMMMMMMM#.",
      ".##########.",
    ],
  };
  return <AsciiPixelSvg rows={map[val] ?? map.Tupfen} palette={basePixelPalette(c)} />;
}

/** Abzeichen-Swatch (Keins, Socken, Augenringe, Blesse, Schwanzspitze, Ohrenspitzen, Brustlatz) */
function renderBadgeSprite(val: string, c: DnaColors) {
  if (val === "Keins" || val === "–") return renderPatternSprite("Keins", c);
  const map: Record<string, readonly string[]> = {
    Socken: [
      ".##########.",
      ".#MMM##MMM#.",
      ".#MMM##MMM#.",
      ".#MMM##MMM#.",
      ".#WWW##WWW#.",
      ".#WWW##WWW#.",
      ".##########.",
    ],
    Augenringe: [
      ".##########.",
      ".#MMMMMMMM#.",
      ".#LLLMMLLL#.",
      ".#LELMMLEL#.",
      ".#LLLMMLLL#.",
      ".#MMMMMMMM#.",
      ".##########.",
    ],
    Blesse: [
      ".##########.",
      ".#MMMWWMMM#.",
      ".#MMMWWMMM#.",
      ".#MMMWWMMM#.",
      ".#ME#WW#EM#.",
      ".#MMMMMMMM#.",
      ".##########.",
    ],
    Schwanzspitze: [
      "......####..",
      ".....#WWWW#.",
      "....#WWWWW#.",
      "....#MMMMM#.",
      "...#MMMMM#..",
      "..#MMMMM#...",
      "..######....",
    ],
    Ohrenspitzen: [
      ".###....###.",
      "#SSS#..#SSS#",
      "#SMM####MMS#",
      "#MMMMMMMMMM#",
      ".#MMMMMMMM#.",
      "..########..",
    ],
    Brustlatz: [
      ".##########.",
      ".#MMMMMMMM#.",
      ".#MWWWWWWM#.",
      ".#MWWWWWWM#.",
      ".#MMWWWWMM#.",
      ".#MMMMMMMM#.",
      ".##########.",
    ],
  };
  return <AsciiPixelSvg rows={map[val] ?? map.Brustlatz} palette={basePixelPalette(c)} />;
}

/** Pixel-Icon fuer Ohren, Schwanz & Rasse */
function renderAnatomyPartSprite(kind: "Ohren" | "Schwanz" | "Rasse", val: string, c: DnaColors, isMix: boolean) {
  const pal = basePixelPalette(c);
  if (isMix) pal.G = "#ffc83d";
  if (kind === "Ohren") {
    return (
      <AsciiPixelSvg
        rows={[
          isMix ? ".....GG....." : "............",
          ".###....###.",
          "#MLM#..#MLM#",
          "#MLM#..#MLM#",
          "#MMM####MMM#",
          ".#MMMMMMMM#.",
          "..########..",
          "............",
        ]}
        palette={pal}
      />
    );
  }
  if (kind === "Schwanz") {
    return (
      <AsciiPixelSvg
        rows={[
          isMix ? ".GG........." : "............",
          "......####..",
          ".....#MLLM#.",
          "....#MLLMM#.",
          "....#MMMM#..",
          "..##MMMM#...",
          ".#MMMMM#....",
          "..#####.....",
        ]}
        palette={pal}
      />
    );
  }
  // Rasse: Reinrassig (Wappen) vs. Mischling (Fusions-DNA-Helix)
  if (val === "Mischling") {
    return (
      <AsciiPixelSvg
        rows={[
          "..BB....PP..",
          "...BB..PP...",
          "...#GGGG#...",
          "....PPPP....",
          "...PP..BB...",
          "..PP....BB..",
          "...#GGGG#...",
          "..BB....PP..",
        ]}
        palette={{ ...pal, B: "#4cc9f0", P: "#c77dff", G: "#ffc83d" }}
      />
    );
  }
  return (
    <AsciiPixelSvg
      rows={[
        "..########..",
        ".#GGGGGGGG#.",
        ".#GWGGGGWG#.",
        ".#GMMMMMMG#.",
        "..#GMMMMG#..",
        "...#GGGG#...",
        "....####....",
      ]}
      palette={pal}
    />
  );
}

/** Monochrome Pixel-Silhouetten fuer leere RPG-Ausruestungs-Slots */
export const EMPTY_SLOT_SPRITES: readonly (readonly string[])[] = [
  // 0 Kopf (Zylinder/Hut)
  [
    "...######...",
    "...#XXXX#...",
    "...#XXXX#...",
    "...#YYYY#...",
    ".##########.",
    ".#XXXXXXXX#.",
    "..########..",
  ],
  // 1 Gesicht (Brille)
  [
    "............",
    ".####..####.",
    "#XYYX##XYYX#",
    "#XYYX..XYYX#",
    ".####..####.",
    "............",
  ],
  // 2 Hals (Schal)
  [
    "..########..",
    ".#XXXXXXXX#.",
    "..########..",
    ".....#XX#...",
    ".....#XX#...",
    ".....####...",
  ],
  // 3 Ruecken (Fluegel)
  [
    ".###....###.",
    "#XXX#..#XXX#",
    "#XXXX##XXXX#",
    ".#XXXXXXXX#.",
    "..###..###..",
  ],
  // 4 Kleidung (Shirt)
  [
    ".###....###.",
    "#XXX####XXX#",
    "#XXXXXXXXXX#",
    ".##XXXXXX##.",
    "..#XXXXXX#..",
    "..########..",
  ],
  // 5 Anstecker (Stern/Orden)
  [
    "....####....",
    "...#XXXX#...",
    "..#XXYYXX#..",
    "...#XXXX#...",
    "...#X##X#...",
    "...##..##...",
  ],
  // 6 Ausruestung (Rucksack/Schwert)
  [
    "...######...",
    "..#XXXXXX#..",
    ".#XX####XX#.",
    ".#XX#YY#XX#.",
    ".#XXXXXXXX#.",
    "..########..",
  ],
];

function renderTraitIcon(key: string, val: string, view: PetView, colors: DnaColors) {
  const species = String(view.attrs.Spezies ?? "");
  switch (key) {
    case "Spezies":
      return <AsciiPixelSvg rows={SPECIES_SPRITES[val] ?? SPECIES_SPRITES.Katze} palette={basePixelPalette(colors)} />;
    case "Rasse":
      return renderAnatomyPartSprite("Rasse", val, colors, val === "Mischling");
    case "Ohren": {
      const isMix = !!species && val !== "–" && val !== species;
      const earColors = isMix ? colors : colors;
      return renderAnatomyPartSprite("Ohren", val, earColors, isMix);
    }
    case "Schwanz": {
      const isMix = !!species && val !== "–" && val !== species;
      return renderAnatomyPartSprite("Schwanz", val, colors, isMix);
    }
    case "Augen":
      return renderEyesSprite(val, colors);
    case "Mund":
      return renderMouthSprite(val, colors);
    case "Farbe":
      return renderPaletteSprite(colors, val);
    case "Fleckfarbe":
      return renderSpotColorSprite(colors);
    case "Muster":
      return renderPatternSprite(val, colors);
    case "Fellzeichnung":
      return renderMarkingSprite(val, colors);
    case "Abzeichen":
      return renderBadgeSprite(val, colors);
    case "Hintergrund":
      return renderBgSprite(val);
    default:
      return null;
  }
}

/** Kleine 9x9 Pixel-Icons fuer Ueberschriften (ersetzt unscharfe System-Emojis durch echte Pixel-Art) */
const HEADER_ICONS = {
  dna: {
    pal: { B: "#4cc9f0", P: "#ff7597", W: "#fff8ee" },
    rows: [
      ".BB...PP.",
      "..BB.PP..",
      "...BWP...",
      "..PP.BB..",
      ".PP...BB.",
      "..PP.BB..",
      "...PWB...",
      "..BB.PP..",
      ".BB...PP.",
    ],
  },
  paw: {
    pal: { G: "#f6c177", D: "#94592c" },
    rows: [
      ".GG...GG.",
      ".GG...GG.",
      "GG.....GG",
      "GG.GGG.GG",
      "..GGGGG..",
      ".GGGGGGG.",
      ".GGGDGGG.",
      "..GGGGG..",
      ".........",
    ],
  },
  palette: {
    pal: { G: "#f6c177", R: "#ff7597", B: "#4cc9f0", M: "#78e08f", D: "#181224" },
    rows: [
      "..GGGGG..",
      ".GGRGGBG.",
      "GGGGGGGGG",
      "GGMGGGGGG",
      "GGGGGGDDG",
      ".GGGGDD..",
      "..GGGGG..",
      ".........",
    ],
  },
  gear: {
    pal: { O: "#f6c177", R: "#c98d3c", W: "#fff8ee", D: "#181224" },
    rows: [
      "..OOOOO..",
      ".OO...OO.",
      "OOOOOOOOO",
      "ORRRRRRRO",
      "ORRWWRRRO",
      "OOOOOOOOO",
      "ORRRRRRRO",
      ".OOOOOOO.",
    ],
  },
  frame: {
    pal: { B: "#7fd4e6", S: "#ffc93c", M: "#78e08f", D: "#181224" },
    rows: [
      "BBBBBBBBB",
      "BDDDDDDDB",
      "BDDSDDDDB",
      "BDDDDMDDB",
      "BDDMMMDDB",
      "BDMMMMMDB",
      "BBBBBBBBB",
    ],
  },
} as const;

function HeaderPixelIcon({ kind, size = 15 }: { kind: keyof typeof HEADER_ICONS; size?: number }) {
  const ic = HEADER_ICONS[kind];
  return <AsciiPixelSvg rows={ic.rows} palette={ic.pal} size={size} />;
}

// ================================================================ Steckbrief-Gruppen & RPG-Komponenten

const ANATOMY_KEYS = ["Spezies", "Rasse", "Ohren", "Schwanz", "Augen", "Mund"] as const;
const COAT_KEYS = ["Farbe", "Fleckfarbe", "Muster", "Fellzeichnung", "Abzeichen", "Hintergrund"] as const;

function isNoneValue(val: string): boolean {
  return val === "Keins" || val === "Keine" || val === "–" || val === "";
}

function tierColorOf(view: PetView): string {
  if (view.egg) return "#f6c177";
  if (view.dead) return "#8a86a6";
  const r = String(view.attrs.Seltenheit ?? "Common");
  return RARITY.find((x) => x.name.toLowerCase() === r.toLowerCase())?.color ?? "#a5a0c4";
}

function findEquippedItem(view: PetView, items: Item[] | undefined, slotIdx: number, attrVal: string): Item | null {
  if (isNoneValue(attrVal)) return null;
  if (!items) return null;
  const id = slotItem(view.pet.equipped, view.worn, slotIdx);
  const source = slotIdx >= 4 ? 2 : 1;
  return (
    items.find((it) => it.slot === slotIdx && it.name === attrVal) ??
    (id > 0 ? items.find((it) => it.source === source && it.id === id) ?? null : null)
  );
}

/**
 * Pixel-Art-Eigenschaften-Grid (Anatomie, Fell & Welt, 7 RPG-Ausruestungs-Slots).
 * Wird direkt in `<SteckbriefCard>` und ueber `<Traits>` verwendet.
 */
export function Traits({ view }: { view: PetView }) {
  const { data: items } = useShopItems();

  if (view.egg) {
    return (
      <div className="dossier-mystery">
        <div className="dossier-mystery-art" aria-hidden="true">
          🥚
        </div>
        <div className="stack-sm">
          <div className="pixel-font small" style={{ color: "var(--accent)" }}>
            ??? DNA NOCH VERSIEGELT ???
          </div>
          <p className="xs muted mb-0">
            Spezies, Fellzeichnung, Augen, Hintergrund und Seltenheit werden erst beim Ausbrüten on-chain ausgewürfelt.
          </p>
          <div className="dossier-mystery-slots" aria-hidden="true">
            {["SPEZIES", "FARBE", "AUGEN", "MUSTER", "SZENE"].map((label) => (
              <span key={label} className="dossier-mystery-chip">
                {label}: ???
              </span>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (view.dead) {
    return (
      <div className="dossier-mystery dead">
        <div className="dossier-mystery-art" aria-hidden="true">
          🪦
        </div>
        <div className="stack-sm">
          <div className="pixel-font small" style={{ color: "var(--danger)" }}>
            STATUS: VERHUNGERT
          </div>
          {view.attrs.Spezies && (
            <div className="small">
              War ein Pet der Art <strong>{String(view.attrs.Spezies)}</strong>
            </div>
          )}
          <p className="xs muted mb-0">
            Seine Farben und Eigenschaften sind mit ihm verblasst – nur die Erinnerung an eure gemeinsame Zeit bleibt.
            Du kannst es wiederbeleben – oder unten in Frieden freilassen. Dann ist es für immer fort, und sein
            Rucksack mit ihm.
          </p>
        </div>
      </div>
    );
  }

  const colors = extractPetColors(view);

  const equippedSlots = SLOTS.map((slot, si) => {
    const rawVal = String(view.attrs[slot.name] ?? "Keins");
    const active = !isNoneValue(rawVal);
    const item = findEquippedItem(view, items, si, rawVal);
    return { slot, si, rawVal, active, item };
  });
  const equippedCount = equippedSlots.filter((s) => s.active).length;

  const renderGroupTile = (key: string) => {
    const val = String(view.attrs[key] ?? "–");
    const none = isNoneValue(val);
    const bonus = traitRarityBonus(key, val, view);
    return (
      <div
        key={key}
        className={`dossier-tile ${none ? "is-none" : ""} ${bonus.pts >= 3 ? "is-epic" : bonus.pts > 0 ? "is-rare" : ""}`}
      >
        <div className="dossier-icon-well">{renderTraitIcon(key, val, view, colors)}</div>
        <div className="dossier-tile-body">
          <div className="dossier-tile-top">
            <span className="dossier-label">{key}</span>
            {bonus.tag && (
              <span className={`dossier-bonus-tag ${bonus.pts >= 3 ? "epic" : ""}`} title={`+${bonus.pts} Seltenheits-Punkte`}>
                ✦ {bonus.tag}
              </span>
            )}
          </div>
          <strong className="dossier-val">{none ? "– Keine –" : val}</strong>
        </div>
      </div>
    );
  };

  return (
    <div className="dossier-sections">
      {/* Gruppe 1: Abstammung, Anatomie & Ausdruck */}
      <div className="dossier-group">
        <div className="dossier-group-head">
          <span className="dossier-group-title">
            <HeaderPixelIcon kind="paw" size={14} /> ANATOMIE &amp; AUSDRUCK
          </span>
          <span className="dossier-group-rule" aria-hidden="true" />
          <span className="dossier-group-sub">6 GENE</span>
        </div>
        <div className="dossier-grid">{ANATOMY_KEYS.map(renderGroupTile)}</div>
      </div>

      {/* Gruppe 2: Fell, Zeichnung & Hintergrund */}
      <div className="dossier-group">
        <div className="dossier-group-head">
          <span className="dossier-group-title">
            <HeaderPixelIcon kind="palette" size={14} /> FELL, MUSTER &amp; SZENE
          </span>
          <span className="dossier-group-rule" aria-hidden="true" />
          {view.attrs["Fell-ID"] ? (
            <span className="dossier-group-sub">FELL-ID {String(view.attrs["Fell-ID"])}</span>
          ) : (
            <span className="dossier-group-sub">6 GENE</span>
          )}
        </div>
        <div className="dossier-grid">{COAT_KEYS.map(renderGroupTile)}</div>
      </div>

      {/* Gruppe 3: 7 RPG-Ausruestungs-Slots */}
      <div className="dossier-group">
        <div className="dossier-group-head">
          <span className="dossier-group-title">
            <HeaderPixelIcon kind="gear" size={14} /> ANGELEGTE AUSRÜSTUNG
          </span>
          <span className="dossier-group-rule" aria-hidden="true" />
          <span className={`dossier-equip-count ${equippedCount > 0 ? "has-gear" : ""}`}>
            {equippedCount} / {SLOTS.length} <span className="dossier-equip-word">ANGELEGT</span>
          </span>
        </div>
        <div className="dossier-equip-grid">
          {equippedSlots.map(({ slot, si, rawVal, active, item }) => {
            const rar = item ? (RARITY[item.rarity] ?? RARITY[0]) : RARITY[0];
            return (
              <div
                key={slot.name}
                className={`dossier-slot ${active ? "equipped" : "empty"} ${item ? `rarity-${item.rarity}` : ""}`}
                style={active ? ({ "--slot-rar": rar.color } as React.CSSProperties) : undefined}
              >
                <span className="dossier-slot-type">{slot.name}</span>
                <div className="dossier-slot-well">
                  {active ? (
                    item ? (
                      <ItemSprite item={item} size={36} />
                    ) : (
                      <span style={{ fontSize: "1.35rem", lineHeight: 1 }}>{ITEM_EMOJI[rawVal] ?? slot.emoji}</span>
                    )
                  ) : (
                    <AsciiPixelSvg
                      rows={EMPTY_SLOT_SPRITES[si] ?? EMPTY_SLOT_SPRITES[0]}
                      palette={{ "#": "#1b1630", X: "#463e70", Y: "#2d274b" }}
                      size={28}
                    />
                  )}
                </div>
                <strong className="dossier-slot-name" title={active ? rawVal : "Kein Item angelegt"}>
                  {active ? rawVal : "Leer"}
                </strong>
                {active && item && (
                  <span className="dossier-slot-rar" style={{ color: rar.color }}>
                    {rar.name}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Komplette Retro-Pixel-Steckbrief-Karte auf der Pet-Detailseite (inkl. ID-Kopfzeile, Seltenheits-Akzent & Originalbild-Button).
 */
export function SteckbriefCard({ view }: { view: PetView }) {
  const [zoom, setZoom] = useState(false);
  const tierColor = tierColorOf(view);
  const rarityLabel = view.egg ? "Mystery-Ei" : view.dead ? "Verhungert" : String(view.attrs.Seltenheit ?? "Common");
  const stageLabel = view.egg ? "Ungeschlüpft" : String(view.attrs.Stufe ?? "–");
  const fusions = Number(view.pet.fusionCount);

  return (
    <section className="card dossier-card" style={{ "--dossier-tier": tierColor } as React.CSSProperties}>
      <div className="dossier-head">
        <div className="dossier-identity">
          <div className="dossier-avatar">
            <img src={view.image} alt={view.name} />
          </div>
          <div className="dossier-title-block">
            <div className="dossier-kicker">ON-CHAIN PIXEL-PASS · TOKEN #{view.id.toString()}</div>
            <h3 className="dossier-heading">
              <HeaderPixelIcon kind="dna" size={16} /> EIGENSCHAFTEN (STECKBRIEF)
            </h3>
            <div className="dossier-pills">
              <span className="dossier-pill tier">{rarityLabel}</span>
              {!view.dead && <span className="dossier-pill">Stufe: {stageLabel}</span>}
              {!view.egg && !view.dead && <span className="dossier-pill">Gen {Number(view.pet.generation)}</span>}
              {!view.egg && !view.dead && fusions > 0 && (
                <span className="dossier-pill mono-pill">{fusions}× Fusion</span>
              )}
            </div>
          </div>
        </div>

        <button className="btn dossier-img-btn small" onClick={() => setZoom(true)}>
          <HeaderPixelIcon kind="frame" size={14} /> Originalbild öffnen
        </button>
        {zoom && <ImageViewer src={view.image} alt={view.name} onClose={() => setZoom(false)} />}
      </div>

      <Traits view={view} />
    </section>
  );
}

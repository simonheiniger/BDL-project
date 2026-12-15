import { AsciiPixelSvg } from "./Steckbrief";

export type PixelIconName =
  | "sword"
  | "trophy"
  | "star"
  | "bolt"
  | "shield"
  | "brain"
  | "flame"
  | "crown"
  | "target"
  | "duel"
  | "scroll"
  | "lock"
  | "slime"
  | "golem"
  | "dragon"
  | "medal1"
  | "medal2"
  | "medal3";

const SPRITES: Record<PixelIconName, { pal: Record<string, string>; rows: readonly string[] }> = {
  sword: {
    pal: { "#": "#141020", S: "#dbeafe", M: "#94a3b8", G: "#ffc83d", B: "#a16207" },
    rows: [
      "........##",
      ".......#S#",
      "......#SM#",
      ".....#SM#.",
      "....#SM#..",
      ".##.#M#...",
      ".#G#G#....",
      "..#B#.....",
      ".#B##.....",
      ".##.......",
    ],
  },
  trophy: {
    pal: { "#": "#141020", G: "#ffc83d", Y: "#fff3b0", D: "#b45309" },
    rows: [
      "..######..",
      "##GYYYYG##",
      "#G#GYYG#G#",
      "#G#GDDG#G#",
      ".##GDDG##.",
      "...#GG#...",
      "....##....",
      "...#GG#...",
      "..#GGGG#..",
      "..######..",
    ],
  },
  star: {
    pal: { "#": "#141020", G: "#ffc83d", Y: "#fff6c7" },
    rows: [
      "....##....",
      "...#YY#...",
      "###GYYG###",
      "#GYYYYYYG#",
      ".#GYYYYG#.",
      "..#GGGG#..",
      ".#GG##GG#.",
      ".#G#..#G#.",
      ".##....##.",
      "..........",
    ],
  },
  bolt: {
    pal: { "#": "#141020", Y: "#ffe066", G: "#f59e0b" },
    rows: [
      "....####..",
      "...#YYY#..",
      "..#YYG#...",
      ".#YYYY###.",
      ".####YYG#.",
      "....#YG#..",
      "...#YG#...",
      "..#YG#....",
      "..#G#.....",
      "..##......",
    ],
  },
  shield: {
    pal: { "#": "#141020", C: "#4cc9f0", L: "#b8f2ff", D: "#1d4ed8" },
    rows: [
      ".########.",
      "#CLLLLLLC#",
      "#CLCCCCLC#",
      "#CLCDDDLC#",
      "#CLCDDDLC#",
      ".#CCDDCC#.",
      ".#CCDDCC#.",
      "..#CCCC#..",
      "...#CC#...",
      "....##....",
    ],
  },
  brain: {
    pal: { "#": "#141020", P: "#f472b6", L: "#fbcfe8", D: "#be185d" },
    rows: [
      "..######..",
      ".#PLLLLP#.",
      "#PLP##PLP#",
      "#PP####PP#",
      "#PDD##DDP#",
      "#PLP##PLP#",
      ".#PDDDDP#.",
      "..######..",
      "..........",
      "..........",
    ],
  },
  flame: {
    pal: { "#": "#141020", R: "#ff5c77", O: "#fb923c", Y: "#fde047" },
    rows: [
      "....##....",
      "...#RR#...",
      "..#ROOR#..",
      ".#ROYYOR#.",
      ".#ROYYOR#.",
      "#ROYYYYOR#",
      "#ROYYYYOR#",
      ".#ROYYOR#.",
      "..#RRRR#..",
      "...####...",
    ],
  },
  crown: {
    pal: { "#": "#141020", G: "#ffc83d", Y: "#fff3b0", R: "#ff5c77", C: "#4cc9f0" },
    rows: [
      "..........",
      "#...##...#",
      "##.#YY#.##",
      "#G##GG##G#",
      "#GYGYYGYG#",
      "#GRGCKGRG#",
      "#GGGGGGGG#",
      "##########",
      "..........",
      "..........",
    ],
  },
  target: {
    pal: { "#": "#141020", R: "#ff5c77", W: "#f8fafc" },
    rows: [
      "..######..",
      ".#RRRRRR#.",
      "#RWWWWWW#.",
      "#RW#RR#WR#",
      "#RWRWW#WR#",
      "#RW#RR#WR#",
      "#RWWWWWW#.",
      ".#RRRRRR#.",
      "..######..",
      "..........",
    ],
  },
  duel: {
    pal: { "#": "#141020", C: "#4cc9f0", R: "#ff5c77", W: "#ffffff", Y: "#ffe066" },
    rows: [
      "............",
      "............",
      ".##......##.",
      "#CC#.Y..#RR#",
      "#CW#YYY.#WR#",
      "#CC#.Y..#RR#",
      "#CC#....#RR#",
      ".#.#....#.#.",
      ".#.#....#.#.",
      "............",
      "............",
      "............",
    ],
  },
  scroll: {
    pal: { "#": "#141020", P: "#f3e5ab", D: "#c2a25d", T: "#475569" },
    rows: [
      ".########.",
      "#PPPPPDD#.",
      "#PTTTTPD#.",
      "#PPPPPPD#.",
      "#PTTTTPD#.",
      "#PPPPPPD#.",
      "#PTTPPPD#.",
      "#DDDDDDD#.",
      ".########.",
      "..........",
    ],
  },
  lock: {
    pal: { "#": "#141020", S: "#cbd5e1", G: "#ffc83d", D: "#b45309" },
    rows: [
      "..######..",
      ".#SS##SS#.",
      ".#S#..#S#.",
      "##########",
      "#GGGGGGGG#",
      "#GGG##GGG#",
      "#GGG##GGG#",
      "#DDDDDDDD#",
      "##########",
      "..........",
    ],
  },
  slime: {
    pal: { "#": "#141020", G: "#4ade80", L: "#bbf7d0", D: "#15803d", W: "#ffffff" },
    rows: [
      "..........",
      "...####...",
      "..#GLLG#..",
      ".#GLLLLG#.",
      "#GG#GG#GG#",
      "#G#WGG#WG#",
      "#GGGGGGGG#",
      "#GDDDDDDG#",
      ".########.",
      "..........",
    ],
  },
  golem: {
    pal: { "#": "#141020", S: "#94a3b8", L: "#cbd5e1", D: "#475569", C: "#38bdf8" },
    rows: [
      "..######..",
      ".#SLLLLS#.",
      "#SS#CC#SS#",
      "#SSSSSSSS#",
      "##SDDDDS##",
      "#S#SSSS#S#",
      "#S#SDDS#S#",
      ".##S##S##.",
      "..##..##..",
      "..........",
    ],
  },
  dragon: {
    pal: { "#": "#141020", C: "#38bdf8", L: "#bae6fd", D: "#1d4ed8", Y: "#fde047" },
    rows: [
      "#........#",
      "##.####.##",
      "#C#CLLC#C#",
      ".#C#YY#C#.",
      ".#CCCCCC#.",
      "#DCCCCCC#.",
      "#DDCCCCDD#",
      ".##DDDD##.",
      "..#C##C#..",
      "..##..##..",
    ],
  },
  medal1: {
    pal: { "#": "#141020", R: "#ef4444", G: "#ffc83d", Y: "#fff3b0" },
    rows: [
      ".##....##.",
      ".#R#..#R#.",
      "..#R##R#..",
      "..######..",
      ".#GYYYYG#.",
      ".#GY##YG#.",
      ".#GY##YG#.",
      ".#GGGGGG#.",
      "..######..",
      "..........",
    ],
  },
  medal2: {
    pal: { "#": "#141020", B: "#3b82f6", S: "#cbd5e1", W: "#f8fafc" },
    rows: [
      ".##....##.",
      ".#B#..#B#.",
      "..#B##B#..",
      "..######..",
      ".#SWWWWS#.",
      ".#SW##WS#.",
      ".#SW##WS#.",
      ".#SSSSSS#.",
      "..######..",
      "..........",
    ],
  },
  medal3: {
    pal: { "#": "#141020", G: "#22c55e", B: "#d97706", L: "#fcd34d" },
    rows: [
      ".##....##.",
      ".#G#..#G#.",
      "..#G##G#..",
      "..######..",
      ".#BLLLLB#.",
      ".#BL##LB#.",
      ".#BL##LB#.",
      ".#BBBBBB#.",
      "..######..",
      "..........",
    ],
  },
};

export function PixelIcon({ name, size = 16 }: { name: PixelIconName; size?: number }) {
  const s = SPRITES[name];
  return (
    <span className="px-ico" style={{ width: size, height: size }}>
      <AsciiPixelSvg rows={s.rows} palette={s.pal} size={size} />
    </span>
  );
}

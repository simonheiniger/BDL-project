import type React from "react";

/**
 * Exakte 4-Farben-Filament-Palette aus hardware/lib.scad:
 *   1 Stein/Sockel  #8c9097  (L=Highlight, S=Basis, s=Schatten)
 *   2 Waende        #eadfc4  (H=Highlight, W=Basis, w=Schatten)
 *   3 Dach          #a5432f  (T=Highlight, R=Basis, r=Schatten)
 *   4 Akzente       #33415f  (B=Highlight, N=Basis, n=Schatten)
 */
const HOUSE_PAL: Record<string, string> = {
  "#": "#181425",
  L: "#b2b7bf",
  S: "#8c9097",
  s: "#656a72",
  H: "#f7f0de",
  W: "#eadfc4",
  w: "#cfc09d",
  T: "#c45a44",
  R: "#a5432f",
  r: "#7a2e1e",
  B: "#4f6591",
  N: "#33415f",
  n: "#202a40",
};

const HOUSE_ROWS: readonly (readonly string[])[] = [
  // Stufe 1: Huette (steiles Satteldach, Giebelfenster, Rundbogentuer, 1 Sockel-Punkt)
  [
    "........................",
    "...........##...........",
    "..........#TR#..........",
    ".........#TTRR#.........",
    "........#TTTRRR#........",
    ".......#TTT##RRR#.......",
    "......#TTT#BN#RRR#......",
    ".....#TTTT#Nn#RRRR#.....",
    "....#TTTTT####RRRRR#....",
    "...#TTTTTTRRRRRRRRRr#...",
    "..##rrrrrr####rrrrrr##..",
    "....#HWWWWWWWWWWww#.....",
    "....#HWWWWWWWWWWww#.....",
    "....#HWWW######Www#.....",
    "....#HWW#BBNNNN#ww#.....",
    "....#HWW#BNNNNn#ww#.....",
    "....#HWW#BNNNNn#ww#.....",
    "....#HWW#BNNNNn#ww#.....",
    "....#HWW#BNNNNn#ww#.....",
    "..###LLL########LLL###..",
    ".#LLSSSSSSSSSSSSSSSSss#.",
    ".#LSSSSSSSS##SSSSSSSSs#.",
    ".#sssssssss##sssssssss#.",
    "..####################..",
  ],
  // Stufe 2: Bauernhaus (breites Satteldach, Kamin rechts, Heubodenfenster, 2 Seitenfenster, 2 Sockel-Punkte)
  [
    "........................",
    "........................",
    "...........##....###....",
    "..........#TR#..#LSs#...",
    ".........#TTRR#.#LSs#...",
    "........#TTTRRR##LSs#...",
    "......##TTT##RRR#LSs#...",
    ".....#TTTT#BN#RRR#ss#...",
    "....#TTTTT#Nn#RRRR##....",
    "...#TTTTTT####RRRRRR#...",
    "..#TTTTTTTRRRRRRRRRRr#..",
    ".##rrrrrrr####rrrrrrr##.",
    "..#HWWWWWWWWWWWWWWWWww#.",
    "..#H#BN#WW####WW#BN#ww#.",
    "..#H#Nn#W#BNNN#W#Nn#ww#.",
    "..#H####W#BNNn#W####ww#.",
    "..#HWWWWw#BNNn#WWWWWww#.",
    "..#HWWWWw#BNNn#WWWWWww#.",
    "..#HWWWWw#BNNn#WWWWWww#.",
    ".##LLLLLL######LLLLLL##.",
    "#LLSSSSSSSSSSSSSSSSSSss#",
    "#LSSSSSS##SSSS##SSSSSSs#",
    "#sssssss##ssss##sssssss#",
    ".######################.",
  ],
  // Stufe 3: Cottage (Walmdach, Kamin links, Vordach mit 2 marineblauen Pfosten, 3 Sockel-Punkte)
  [
    "........................",
    "........................",
    "......###...............",
    ".....#LSs#..............",
    ".....#LSs#..............",
    ".....#LSs##########.....",
    "....##LSs#TTTTRRRR##....",
    "...#TT#ss#TTTTTRRRRR#...",
    "..#TTTTTTRRRRRRRRRRRr#..",
    ".#TTTTTTTRRRRRRRRRRRRr#.",
    ".##rrrrrr######rrrrrr##.",
    "..#HWWWWWWWWWWWWWWWWww#.",
    "..#H#BN#WWWWWWWW#BN#ww#.",
    "..#H#Nn##TTTRRR##Nn#ww#.",
    "..#H#####rrrrrr#####ww#.",
    "..#HWWWW#N#BN#N#WWWWww#.",
    "..#HWWWW#N#Nn#N#WWWWww#.",
    "..#HWWWW#N#Nn#N#WWWWww#.",
    "..#HWWWW#N#Nn#N#WWWWww#.",
    ".##LLLLL########LLLLL##.",
    "#LLSSSSSSSSSSSSSSSSSSss#",
    "#LSSSS##SSS##SSS##SSSSs#",
    "#sssss##sss##sss##sssss#",
    ".######################.",
  ],
  // Stufe 4: Herrenhaus (2 Stockwerke, Walmdach + Kamin links, hoher Rundturm rechts mit Kegeldach, Freitreppe, 4 Punkte)
  [
    "..................##....",
    ".................#TR#...",
    "................#TTRR#..",
    "...............#TTTRRR#.",
    "....###.......#TTTTRRRR#",
    "...#LSs#......##rrrrrr##",
    "..##LSs######..#HWWWww#.",
    ".#TT#ss#TTRRR#.#HW#B#w#.",
    "#TTTTTTTRRRRRR##HW#N#w#.",
    "#rrrrrrrrrrrrrr#HW###w#.",
    ".#HWWWWWWWWWWww#HWWWww#.",
    ".#H#B#W#B#W#B#w#HWWWww#.",
    ".#H#N#W#N#W#N#w#HW#B#w#.",
    ".#H###W###W###w#HW#N#w#.",
    ".#HWWWWWWWWWWww#HW###w#.",
    ".#H#BN####W#BN##HWWWww#.",
    ".#H#Nn#BN#W#Nn##HWWWww#.",
    ".#H####Nn######HWWWWww#.",
    ".#HWWW#Nn#WWWww#HWWWww#.",
    "##LLLLLLLLLLLLLLLLLLLL##",
    "#LSSSSSS##S##S##S##SSSs#",
    "#LSSSSSS##S##S##S##SSSs#",
    "#ssssssssssssssssssssss#",
    ".######################.",
  ],
  // Stufe 5: Villa (extra breit: 34x24 — breites EG, schmaleres OG, Portikus mit 4 Saeulen, Terrassengelaender, 5 Punkte)
  [
    "..................................",
    "..................................",
    "..................................",
    "..................................",
    "........##################........",
    "......##TTTTTTTTRRRRRRRR##........",
    ".....#rrrrrrrrrrrrrrrrrrrr#.......",
    "......#HWWWWWWWWWWWWWWWWww#.......",
    "......#H#BN#WWW#BN#WWW#BN#w#......",
    "......#H#Nn#WWW#Nn#WWW#Nn#w#......",
    "......#H####WWW####WWW####w#......",
    "..#####NNNNWWWWWWWWWWWWNNNN#####..",
    ".#HWWWW###TTTTTTRRRRRR###WWWWww#..",
    ".#HWWWWWW#rrrrrrrrrrrr#WWWWWWww#..",
    ".#H#BN#WW#H#W#H##H#W#H#WW#BN#ww#..",
    ".#H#Nn#WW#H#W#H#B#H#W#H#WW#Nn#ww#..",
    ".#H####WW#H#W#H#N#H#W#H#WW####ww#..",
    ".#HWWWWWW#H#W#H#N#H#W#H#WWWWWww#..",
    ".#HWWWWWW#H#W#H#N#H#W#H#WWWWWww#..",
    "##LLLLLLLLLLLLLLLLLLLLLLLLLLLLLL##",
    "#LLSSSSSSSSSSSSSSSSSSSSSSSSSSSSss#",
    "#LSSSS##SSSS##SSSS##SSSS##SSSS##s#",
    "#sssss##ssss##ssss##ssss##ssss##s#",
    ".################################.",
  ],
];

export function HouseSprite({ tier, size = 48 }: { tier: number; size?: number }) {
  const idx = Math.max(0, Math.min(HOUSE_ROWS.length - 1, tier));
  const rows = HOUSE_ROWS[idx];
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const dispW = Math.round(size * (w / h));
  const rects: React.ReactNode[] = [];
  for (let y = 0; y < h; y++) {
    const row = rows[y];
    let x = 0;
    while (x < w) {
      const ch = row[x] ?? ".";
      const fill = ch === "." ? undefined : HOUSE_PAL[ch];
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
    <span className="px-ico house-px-ico" style={{ width: dispW, height: size }}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width={dispW}
        height={size}
        shapeRendering="crispEdges"
        className="dossier-px-svg"
        aria-hidden="true"
      >
        {rects}
      </svg>
    </span>
  );
}

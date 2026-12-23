/* ============================================================================
 * BOSS-SIGNATUREN — jeder der 12 Bosse hat eine eigene Arena-Regel + ein eigenes
 * Angriffsmuster, das kein anderer Boss besitzt (keine Kombi alter Fächer/Ringe).
 *
 *  #  Arena-Regel (laeuft zyklisch/passiv)     Eigenes Muster (ersetzt ein Standard-Muster)
 *  0  Zellteilung (Zwilling)                   Klebe-Kleckse (Slow-Pfuetzen)
 *  1  Staubbeutel platzt -> Staub-Sicht        Kabel-Peitsche (Stromkabel zur Steckdose)
 *  2  Narkose-Stacks -> Steuerung invertiert   Pillen-Roulette (gruen heilt, rot explodiert)
 *  3  Nachtjagd (Dunkelheit + Laservisier)     Koeder-Leckerli (falsche XP-Gems = Falle)
 *  4  Gezeiten (Wasser steigt, Tentakel)       Tentakel-Griff (festhalten, freiruetteln)
 *  5  Hecken-Labyrinth (feste Waende)          Oelspur-Zuendschnur
 *  6  Kaelte-Meter (nur am Lagerfeuer warm)    Eissaeulen-Kaefig (schrumpft)
 *  7  Spiegel-Kristalle (Strahl wird gelenkt)  Kristall-Doppelgaenger (gespiegeltes Pet)
 *  8  Versinkender Boden (Lava-Platten)        Lava-Echo (Eruptionen auf deiner alten Spur)
 *  9  Firewall-Raster (Zellen schalten)        Hologramm-Spinnen (nur eine ist echt)
 * 10  Zeit-Rueckspulen (zurueck um 3 s)        Hieroglyphen-Raetsel (nur 1 Rune sicher)
 * 11  Schwerkraft-Kippen (Drift + Kurven)      Starr-Blick (bewegen = Schaden)
 * ========================================================================== */
import { sfx } from "../sfx";

export type SigBulletStyle = "slime" | "dust" | "spark" | "arrow" | "jelly" | "icicle" | "crystal" | "cyber_web" | "star_orb";

export type SigBullet = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  dmg: number;
  fromBoss: true;
  style: SigBulletStyle;
  color: string;
  life: number;
  bounces?: number;
};

/** Teilmenge des Arena-States, die die Signaturen lesen/schreiben */
export type SigGame = {
  px: number;
  py: number;
  bx: number;
  by: number;
  bR: number;
  bHp: number;
  bMaxHp: number;
  enraged: boolean;
  elapsedMs: number;
  dashLeft: number;
  skin: number;
  bAttackCd: number;
  bChargeWarn: number;
  bChargeLeft: number;
  bChargeTotal: number;
  bChargeCombo: number;
  bChargeTx: number;
  bChargeTy: number;
  shake: number;
  screenFlash: number;
  screenFlashCol: string;
  pHp: number;
  pMaxHp: number;
  bullets: { x: number; y: number; vx: number; vy: number; r: number; fromBoss: boolean; life: number; dmg: number }[];
};

export type SigHost = {
  W: number;
  H: number;
  WALL: number;
  g: SigGame;
  s: SigState;
  baseDmg: () => number;
  damagePet: (n: number) => void;
  healPet: (n: number) => void;
  damageBoss: (n: number, color: string, x: number, y: number) => void;
  addFloat: (x: number, y: number, text: string, color: string, big?: boolean) => void;
  particles: (x: number, y: number, color: string, count: number, speed?: number, size?: number) => void;
  nova: (x: number, y: number, maxR: number, color: string, life: number) => void;
  shoot: (b: SigBullet) => void;
  t: (key: string) => string;
  bossSprite: () => HTMLCanvasElement | null;
  drawPet: (ctx: CanvasRenderingContext2D, x: number, y: number, size: number) => void;
};

type Pt = { x: number; y: number };
type Timed = Pt & { life: number; maxLife: number };

export type SigState = {
  skin: number;
  cd: number;
  /** Laufzeit der aktiven Arena-Regel (0 = inaktiv) */
  mech: number;
  mechTotal: number;
  // --- Spieler-Modifikatoren (werden von der Arena angewendet) ---
  moveMult: number;
  invert: number;
  rootLeft: number;
  driftX: number;
  driftY: number;
  inputX: number;
  inputY: number;
  // --- Gemeinsame Spur (Lava-Echo, Zeit-Rueckspulen) ---
  hist: (Pt & { t: number })[];
  histCd: number;
  // 0 Schleim
  twin: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    hop: number;
    hopCd: number;
    shotCd: number;
    merging: number;
    hp: number;
    maxHp: number;
    hitFlash: number;
  } | null;
  goo: (Pt & { r: number; life: number; maxLife: number })[];
  globs: { sx: number; sy: number; tx: number; ty: number; t: number; dur: number }[];
  // 1 Staubsauger
  bag: number;
  dustLeft: number;
  cable: { sx: number; sy: number; life: number; maxLife: number } | null;
  // 2 Dr. Pieks
  narc: number;
  narcDecay: number;
  pills: (Pt & { good: boolean; land: number; fuse: number; maxFuse: number })[];
  // 3 Jaeger
  aimT: number;
  aimLock: number;
  aimX: number;
  aimY: number;
  revealT: number;
  baits: (Pt & { life: number; phase: number })[];
  // 4 Krake
  tide: number;
  tidePops: (Pt & { warn: number; active: number })[];
  tidePopCd: number;
  grab: { tx: number; ty: number; tipX: number; tipY: number; dirX: number; dirY: number; len: number; state: "out" | "hold" | "back"; mash: number; tick: number; hold: number } | null;
  lastMx: number;
  lastMy: number;
  // 5 Maeher
  hedges: { x: number; y: number; w: number; h: number; grow: number; life: number }[];
  oil: (Pt & { burn: number; life: number })[];
  oilDrop: number;
  sparkIdx: number;
  sparkT: number;
  // 6 Yeti
  fireX: number;
  fireY: number;
  fireTx: number;
  fireTy: number;
  fireMoveCd: number;
  frost: number;
  cage: { cx: number; cy: number; r: number; grow: number; close: number; pillars: { a: number; hp: number }[] } | null;
  // 7 Drache
  crystals: Pt[];
  beam: { pts: Pt[]; warn: number; active: number } | null;
  clone: { life: number; spikeCd: number } | null;
  spikes: Timed[];
  // 8 Golem
  tiles: { crack: number; lava: boolean }[];
  restoreAcc: number;
  echo: number;
  echoCd: number;
  erupts: (Pt & { warn: number; active: number })[];
  // 9 Spinne
  cells: { c: number; r: number; warn: number; active: number }[];
  holos: { ox: number; oy: number; alive: boolean; shotCd: number }[];
  holoLeft: number;
  holoAnchorX: number;
  holoAnchorY: number;
  fakeShots: { x: number; y: number; vx: number; vy: number; life: number }[];
  // 10 Pharao
  rewindT: number;
  pits: Pt[];
  runes: (Pt & { lit: number })[];
  runeSeq: number[];
  runeT: number;
  runeSafe: number;
  runeBlast: number;
  // 11 Kosmos
  gravAng: number;
  gravTarget: number;
  gravSwitchCd: number;
  gaze: number;
  gazeWarn: number;
  gazeTick: number;
};

const GRID_C = 8;
const GRID_R = 4;
const FW_C = 10;
const FW_R = 5;

export function createSig(skin: number): SigState {
  return {
    skin,
    cd: 4,
    mech: 0,
    mechTotal: 1,
    moveMult: 1,
    invert: 0,
    rootLeft: 0,
    driftX: 0,
    driftY: 0,
    inputX: 0,
    inputY: 0,
    hist: [],
    histCd: 0,
    twin: null,
    goo: [],
    globs: [],
    bag: 0,
    dustLeft: 0,
    cable: null,
    narc: 0,
    narcDecay: 0,
    pills: [],
    aimT: 0,
    aimLock: 0,
    aimX: 0,
    aimY: 0,
    revealT: 0,
    baits: [],
    tide: 0,
    tidePops: [],
    tidePopCd: 0,
    grab: null,
    lastMx: 0,
    lastMy: 0,
    hedges: [],
    oil: [],
    oilDrop: 0,
    sparkIdx: -1,
    sparkT: 0,
    fireX: 340,
    fireY: 180,
    fireTx: 340,
    fireTy: 180,
    fireMoveCd: 6,
    frost: 0,
    cage: null,
    crystals: [],
    beam: null,
    clone: null,
    spikes: [],
    tiles: Array.from({ length: GRID_C * GRID_R }, () => ({ crack: 0, lava: false })),
    restoreAcc: 0,
    echo: 0,
    echoCd: 0,
    erupts: [],
    cells: [],
    holos: [],
    holoLeft: 0,
    holoAnchorX: 0,
    holoAnchorY: 0,
    fakeShots: [],
    rewindT: 0,
    pits: [],
    runes: [],
    runeSeq: [],
    runeT: 0,
    runeSafe: -1,
    runeBlast: 0,
    gravAng: Math.PI / 2,
    gravTarget: Math.PI / 2,
    gravSwitchCd: 3,
    gaze: 0,
    gazeWarn: 0,
    gazeTick: 0,
  };
}

/** Beim Erscheinen eines (neuen) Bosses alles zuruecksetzen */
export function resetSig(h: SigHost): void {
  const fresh = createSig(h.g.skin);
  Object.assign(h.s, fresh);
  const s = h.s;
  s.cd = h.g.skin === 3 || h.g.skin === 10 ? 6 : 4.5;
  if (h.g.skin === 7) {
    // 3 feste Spiegel-Kristalle im mittleren Arena-Bereich
    for (let i = 0; i < 3; i++) {
      s.crystals.push({ x: h.W * (0.3 + i * 0.2) + (Math.random() - 0.5) * 40, y: h.H * (i === 1 ? 0.28 : 0.7) + (Math.random() - 0.5) * 30 });
    }
  }
  if (h.g.skin === 6) {
    s.fireX = s.fireTx = h.W * 0.5;
    s.fireY = s.fireTy = h.H * 0.5;
  }
}

/** Alle Spieler-Modifikatoren neutral (ausserhalb der Boss-Phase) */
export function clearSigMods(s: SigState): void {
  s.moveMult = 1;
  s.invert = 0;
  s.rootLeft = 0;
  s.driftX = 0;
  s.driftY = 0;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);

function segDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

/** Strahl von (x,y) in Richtung (dx,dy) bis zur Arena-Wand */
function rayToWall(h: SigHost, x: number, y: number, dx: number, dy: number): Pt {
  const minX = h.WALL;
  const maxX = h.W - h.WALL;
  const minY = h.WALL;
  const maxY = h.H - h.WALL;
  let t = 2000;
  if (dx > 0) t = Math.min(t, (maxX - x) / dx);
  if (dx < 0) t = Math.min(t, (minX - x) / dx);
  if (dy > 0) t = Math.min(t, (maxY - y) / dy);
  if (dy < 0) t = Math.min(t, (minY - y) / dy);
  return { x: x + dx * t, y: y + dy * t };
}

function clampIn(h: SigHost, x: number, y: number, m = 30): Pt {
  return { x: Math.max(h.WALL + m, Math.min(h.W - h.WALL - m, x)), y: Math.max(h.WALL + m, Math.min(h.H - h.WALL - m, y)) };
}

function tileRect(h: SigHost, i: number) {
  const tw = (h.W - h.WALL * 2) / GRID_C;
  const th = (h.H - h.WALL * 2) / GRID_R;
  const c = i % GRID_C;
  const r = Math.floor(i / GRID_C);
  return { x: h.WALL + c * tw, y: h.WALL + r * th, w: tw, h: th };
}

function cellRect(h: SigHost, c: number, r: number) {
  const cw = (h.W - h.WALL * 2) / FW_C;
  const ch = (h.H - h.WALL * 2) / FW_R;
  return { x: h.WALL + c * cw, y: h.WALL + r * ch, w: cw, h: ch };
}

function waterY(h: SigHost): number {
  return h.H - h.WALL - h.s.tide * (h.H - h.WALL * 2) * 0.55;
}

function holoPos(h: SigHost, o: { ox: number; oy: number }): Pt {
  return clampIn(h, o.ox + (h.g.bx - h.s.holoAnchorX), o.oy + (h.g.by - h.s.holoAnchorY), 34);
}

function playerBulletsHit(h: SigHost, x: number, y: number, r: number, onHit: (dmg: number) => void) {
  for (const b of h.g.bullets) {
    if (b.fromBoss || b.life <= 0) continue;
    if (dist(b.x, b.y, x, y) < r + b.r) {
      b.life = 0;
      onHit(b.dmg);
    }
  }
}

/** Schaden am Schleim-Klon (leitet auch an den Boss weiter, loest Hit-Flash aus und kann den Klon vorzeitig platzen lassen) */
export function hitSigTwin(h: SigHost, dmg: number, hitX?: number, hitY?: number): boolean {
  const tw = h.s.twin;
  if (!tw || dmg <= 0) return false;
  tw.hp -= dmg;
  tw.hitFlash = 0.14;
  const x = hitX ?? tw.x;
  const y = hitY ?? tw.y;
  h.particles(x, y, "#86efac", 5, 80, 2.5);
  h.damageBoss(dmg, "#86efac", x, y);
  if (tw.hp <= 0) {
    h.nova(tw.x, tw.y, 70, "#4ade80", 0.35);
    h.particles(tw.x, tw.y, "#86efac", 18, 130, 3.5);
    sfx.slimePop();
    h.s.twin = null;
    h.s.cd = h.g.enraged ? 8 : 10.5;
  }
  return true;
}

/* ---------------------------------------------------------------------------
 * HOOKS AUS DER ARENA
 * ------------------------------------------------------------------------- */

/** Pet wurde wirklich getroffen (nicht vom Schild geblockt) */
export function sigOnPetHit(h: SigHost): void {
  const s = h.s;
  if (h.g.skin !== 2 || s.invert > 0) return;
  s.narc++;
  s.narcDecay = 6;
  if (s.narc >= 3) {
    s.narc = 0;
    s.invert = h.g.enraged ? 3.0 : 2.5;
    h.addFloat(h.g.px, h.g.py - 40, h.t("sig.narcosis"), "#c084fc", true);
    h.g.screenFlash = 0.25;
    h.g.screenFlashCol = "#a855f7";
    sfx.medGas();
  }
}

/** Boss hat Schaden genommen */
export function sigOnBossDamaged(h: SigHost, dmg: number): void {
  const s = h.s;
  if (h.g.skin === 1 && s.dustLeft <= 0) {
    s.bag = Math.max(0, s.bag - (dmg / h.g.bMaxHp) * 5.5);
  } else if (h.g.skin === 8) {
    s.restoreAcc += dmg;
    const step = h.g.bMaxHp * 0.07;
    while (s.restoreAcc >= step) {
      s.restoreAcc -= step;
      const lava = s.tiles.map((t, i) => (t.lava ? i : -1)).filter((i) => i >= 0);
      if (lava.length === 0) break;
      const i = lava[Math.floor(Math.random() * lava.length)];
      s.tiles[i].lava = false;
      const r = tileRect(h, i);
      h.particles(r.x + r.w / 2, r.y + r.h / 2, "#94a3b8", 10, 70, 3);
      h.addFloat(r.x + r.w / 2, r.y + r.h / 2, h.t("sig.floorCools"), "#cbd5e1");
    }
  }
}

/**
 * Ersetzt pro Boss genau ein generisches Standard-Muster durch die Signatur-Attacke.
 * Liefert true, wenn das Muster uebernommen wurde.
 */
export function sigPattern(h: SigHost, p: number): boolean {
  const g = h.g;
  const s = h.s;
  const rage = g.enraged;
  const dmg = h.baseDmg();
  switch (g.skin) {
    case 0: {
      if (p !== 2) return false;
      // KLEBE-KLECKSE: 3-4 Schleim-Kleckse fliegen im Bogen und werden zu klebrigen Slow-Pfuetzen
      const n = rage ? 4 : 3;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const rr = i === 0 ? 0 : rnd(50, 110);
        const tp = clampIn(h, g.px + Math.cos(a) * rr, g.py + Math.sin(a) * rr);
        s.globs.push({ sx: g.bx, sy: g.by, tx: tp.x, ty: tp.y, t: 0, dur: 0.75 + i * 0.12 });
      }
      h.addFloat(g.bx, g.by - g.bR - 14, h.t("sig.stickyGoo"), "#a3e635", true);
      sfx.slimePop();
      return true;
    }
    case 1: {
      if (p !== 2) return false;
      // KABEL-PEITSCHE: Boss steckt sich an der naechsten Wand ein & rast los — das Stromkabel fegt durch die Arena
      const walls = [
        { x: h.WALL, y: g.by, d: g.bx },
        { x: h.W - h.WALL, y: g.by, d: h.W - g.bx },
        { x: g.bx, y: h.WALL, d: g.by },
        { x: g.bx, y: h.H - h.WALL, d: h.H - g.by },
      ].sort((a, b) => a.d - b.d);
      s.cable = { sx: walls[0].x, sy: walls[0].y, life: rage ? 6.2 : 5.2, maxLife: rage ? 6.2 : 5.2 };
      const tp = clampIn(h, g.px + (g.px - g.bx) * 0.6, g.py + (g.py - g.by) * 0.6, 50);
      g.bChargeWarn = 0.7;
      g.bChargeLeft = 0.55;
      g.bChargeTotal = 0.55;
      g.bChargeCombo = 0;
      g.bChargeTx = tp.x;
      g.bChargeTy = tp.y;
      h.addFloat(g.bx, g.by - g.bR - 14, h.t("sig.cableWhip"), "#facc15", true);
      sfx.electricBeam();
      return true;
    }
    case 2: {
      if (p !== 1) return false;
      // PILLEN-ROULETTE: gruene Pillen heilen, rote explodieren nach Countdown (oder bei Beruehrung)
      const n = rage ? 6 : 5;
      const good = rage ? 1 : 2;
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n + Math.random() * 0.5;
        const rr = rnd(55, 140);
        const tp = clampIn(h, g.px + Math.cos(a) * rr, g.py + Math.sin(a) * rr);
        const fuse = 2.5 + Math.random() * 0.5;
        s.pills.push({ x: tp.x, y: tp.y, good: i < good, land: 0.5, fuse, maxFuse: fuse });
      }
      h.addFloat(g.bx, g.by - g.bR - 14, h.t("sig.pillRoulette"), "#f472b6", true);
      sfx.pillSwarm();
      return true;
    }
    case 3: {
      if (p !== 5) return false;
      // KOEDER-LECKERLI: falsche XP-Kristalle, die beim Einsammeln als Falle zuschnappen
      const n = rage ? 7 : 5;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const tp = clampIn(h, g.px + Math.cos(a) * rnd(45, 170), g.py + Math.sin(a) * rnd(45, 170), 26);
        s.baits.push({ x: tp.x, y: tp.y, life: 14, phase: Math.random() * 6 });
      }
      h.addFloat(g.bx, g.by - g.bR - 14, h.t("sig.baits"), "#fbbf24", true);
      sfx.coin();
      return true;
    }
    case 4: {
      if (p !== 2 || s.grab) return false;
      // TENTAKEL-GRIFF: Tentakel schnellt auf das Pet zu und packt es
      const a = Math.atan2(g.py - g.by, g.px - g.bx);
      s.grab = {
        tx: g.px,
        ty: g.py,
        tipX: g.bx,
        tipY: g.by,
        dirX: Math.cos(a),
        dirY: Math.sin(a),
        len: 0,
        state: "out",
        mash: 0,
        tick: 0,
        hold: 0,
      };
      h.addFloat(g.bx, g.by - g.bR - 14, h.t("sig.tentacleGrab"), "#a855f7", true);
      sfx.netSnap();
      return true;
    }
    case 5: {
      if (p !== 3) return false;
      // OELSPUR-ZUENDSCHNUR: Maeher verliert Oel, dann laeuft ein Funke die Spur entlang
      s.oilDrop = rage ? 4.0 : 3.4;
      s.oil.length = 0;
      s.sparkIdx = -1;
      s.sparkT = 1.3;
      const tp = clampIn(h, g.px, g.py, 40);
      g.bChargeWarn = 0.35;
      g.bChargeLeft = 0.9;
      g.bChargeTotal = 0.9;
      g.bChargeCombo = 0;
      g.bChargeTx = tp.x;
      g.bChargeTy = tp.y;
      h.addFloat(g.bx, g.by - g.bR - 14, h.t("sig.oilFuse"), "#facc15", true);
      sfx.dustShot();
      return true;
    }
    case 6: {
      if (p !== 1 || s.cage) return false;
      // EISSAEULEN-KAEFIG: Ring aus Saeulen waechst ums Pet und zieht sich zusammen
      const n = 9;
      const gap = Math.floor(Math.random() * n);
      const pillars: { a: number; hp: number }[] = [];
      for (let i = 0; i < n; i++) {
        if (i === gap) continue;
        pillars.push({ a: (Math.PI * 2 * i) / n, hp: 46 });
      }
      const c = clampIn(h, g.px, g.py, 40);
      s.cage = { cx: c.x, cy: c.y, r: 74, grow: 0.85, close: rage ? 1.6 : 1.9, pillars };
      h.addFloat(g.bx, g.by - g.bR - 14, h.t("sig.iceCage"), "#7dd3fc", true);
      sfx.spring();
      return true;
    }
    case 7: {
      if (p !== 1 || s.clone) return false;
      // KRISTALL-DOPPELGAENGER: gespiegelte Kristall-Kopie des Pets mit Splitter-Spur
      s.clone = { life: rage ? 7 : 6, spikeCd: 0.4 };
      h.addFloat(g.bx, g.by - g.bR - 14, h.t("sig.crystalClone"), "#f472b6", true);
      sfx.teleport();
      return true;
    }
    case 8: {
      if (p !== 2) return false;
      // LAVA-ECHO: Eruptionen folgen dem Weg, den das Pet vor 1.5 s gelaufen ist
      s.echo = rage ? 3.8 : 3.2;
      s.echoCd = 0;
      h.addFloat(g.bx, g.by - g.bR - 14, h.t("sig.lavaEcho"), "#f97316", true);
      sfx.slimeSlam();
      return true;
    }
    case 9: {
      if (p !== 3 || s.holoLeft > 0) return false;
      // HOLOGRAMM-SPINNEN: Boss teleportiert, 3 Hologramme spiegeln jede Bewegung — nur eine ist echt
      const spots = [
        { x: h.W * 0.22, y: h.H * 0.26 },
        { x: h.W * 0.78, y: h.H * 0.26 },
        { x: h.W * 0.22, y: h.H * 0.74 },
        { x: h.W * 0.78, y: h.H * 0.74 },
      ].sort(() => Math.random() - 0.5);
      h.particles(g.bx, g.by, "#22d3ee", 14, 120, 3);
      g.bx = spots[0].x;
      g.by = spots[0].y;
      s.holoAnchorX = g.bx;
      s.holoAnchorY = g.by;
      s.holos = spots.slice(1).map((sp) => ({ ox: sp.x, oy: sp.y, alive: true, shotCd: rnd(0.5, 1.0) }));
      s.holoLeft = rage ? 7 : 6;
      h.addFloat(h.W / 2, h.H * 0.2, h.t("sig.holograms"), "#22d3ee", true);
      sfx.teleport();
      return true;
    }
    case 10: {
      if (p !== 3 || s.runes.length) return false;
      // HIEROGLYPHEN-RAETSEL: 3 Runen leuchten nacheinander auf — nur auf der letzten ist man sicher
      const runes: (Pt & { lit: number })[] = [];
      let tries = 0;
      while (runes.length < 5 && tries++ < 200) {
        const c = clampIn(h, rnd(0, h.W), rnd(0, h.H), 46);
        if (runes.every((r) => dist(r.x, r.y, c.x, c.y) > 105)) runes.push({ ...c, lit: 0 });
      }
      const near = runes.map((r, i) => ({ i, d: dist(r.x, r.y, g.px, g.py) })).filter((r) => r.d < 270);
      const safe = near.length ? near[Math.floor(Math.random() * near.length)].i : runes.reduce((b, r, i) => (dist(r.x, r.y, g.px, g.py) < dist(runes[b].x, runes[b].y, g.px, g.py) ? i : b), 0);
      const others = runes.map((_, i) => i).filter((i) => i !== safe).sort(() => Math.random() - 0.5);
      s.runes = runes;
      s.runeSeq = [others[0], others[1], safe];
      s.runeSafe = safe;
      s.runeT = 0;
      s.runeBlast = 0;
      h.addFloat(g.bx, g.by - g.bR - 14, h.t("sig.hieroglyphs"), "#fde047", true);
      sfx.ecgWarn();
      return true;
    }
    case 11: {
      if (p !== 2 || s.gaze > 0 || s.gazeWarn > 0) return false;
      // STARR-BLICK: Auge oeffnet sich — wer sich bewegt, nimmt Schaden
      s.gazeWarn = 1.0;
      s.gaze = 0;
      h.addFloat(h.W / 2, h.H * 0.24, h.t("sig.gazeWarn"), "#f0abfc", true);
      sfx.spotlight();
      void dmg;
      return true;
    }
  }
  return false;
}

/* ---------------------------------------------------------------------------
 * UPDATE (nur in der Boss-Phase aufrufen)
 * ------------------------------------------------------------------------- */
export function sigUpdate(h: SigHost, dt: number): void {
  const g = h.g;
  const s = h.s;
  if (s.skin !== g.skin) resetSig(h);
  const rage = g.enraged;
  const dmg = h.baseDmg();

  s.moveMult = 1;
  s.driftX = 0;
  s.driftY = 0;
  s.invert = Math.max(0, s.invert - dt);
  s.rootLeft = Math.max(0, s.rootLeft - dt);
  s.cd -= dt;

  // Pet-Spur (ca. 4 s) fuer Lava-Echo & Zeit-Rueckspulen
  s.histCd -= dt;
  if (s.histCd <= 0) {
    s.histCd = 0.05;
    s.hist.push({ x: g.px, y: g.py, t: g.elapsedMs });
    if (s.hist.length > 90) s.hist.shift();
  }
  const pastPos = (sec: number): Pt => {
    const target = g.elapsedMs - sec * 1000;
    for (let i = s.hist.length - 1; i >= 0; i--) if (s.hist[i].t <= target) return s.hist[i];
    return s.hist[0] ?? { x: g.px, y: g.py };
  };

  switch (g.skin) {
    /* ===================== 0 WALD-SCHLEIM ===================== */
    case 0: {
      if (s.cd <= 0 && !s.twin) {
        const twinHp = Math.max(80, Math.round(g.bMaxHp * 0.18));
        s.twin = {
          x: g.bx,
          y: g.by,
          vx: 0,
          vy: 0,
          hop: 0,
          hopCd: 0.3,
          shotCd: 1.2,
          merging: 0,
          hp: twinHp,
          maxHp: twinHp,
          hitFlash: 0,
        };
        s.mech = s.mechTotal = rage ? 7.5 : 6.5;
        h.nova(g.bx, g.by, 90, "#4ade80", 0.4);
        h.particles(g.bx, g.by, "#4ade80", 18, 140, 4);
        h.addFloat(g.bx, g.by - g.bR - 14, h.t("sig.mitosis"), "#4ade80", true);
        sfx.slimeSlam();
      }
      const tw = s.twin;
      if (tw) {
        s.mech -= dt;
        tw.hitFlash = Math.max(0, tw.hitFlash - dt);
        if (tw.merging > 0) {
          // Zurueck zum Boss flutschen & mit Schockwelle verschmelzen
          tw.merging -= dt;
          tw.x += (g.bx - tw.x) * Math.min(1, dt * 5);
          tw.y += (g.by - tw.y) * Math.min(1, dt * 5);
          playerBulletsHit(h, tw.x, tw.y, 28, (d) => hitSigTwin(h, d, tw.x, tw.y));
          if (s.twin && tw.merging <= 0) {
            h.nova(g.bx, g.by, 140, "#22c55e", 0.45);
            if (dist(g.px, g.py, g.bx, g.by) < 130) h.damagePet(dmg + 6);
            g.shake = 0.35;
            sfx.slimeSlam();
            s.twin = null;
            s.cd = rage ? 8 : 10.5;
          }
        } else {
          tw.hopCd -= dt;
          if (tw.hop > 0) {
            tw.hop -= dt;
            tw.x += tw.vx * dt;
            tw.y += tw.vy * dt;
            if (tw.hop <= 0) {
              h.particles(tw.x, tw.y + 14, "#86efac", 6, 60, 3);
              s.goo.push({ x: tw.x, y: tw.y + 6, r: 22, life: 3.2, maxLife: 3.2 });
            }
          } else if (tw.hopCd <= 0) {
            const a = Math.atan2(g.py - tw.y, g.px - tw.x) + rnd(-0.4, 0.4);
            const sp = rage ? 230 : 190;
            tw.vx = Math.cos(a) * sp;
            tw.vy = Math.sin(a) * sp;
            tw.hop = 0.5;
            tw.hopCd = rage ? 0.75 : 0.95;
          }
          const c = clampIn(h, tw.x, tw.y, 24);
          tw.x = c.x;
          tw.y = c.y;
          tw.shotCd -= dt;
          if (tw.shotCd <= 0) {
            tw.shotCd = rage ? 1.0 : 1.35;
            const a = Math.atan2(g.py - tw.y, g.px - tw.x);
            for (const off of [-0.25, 0, 0.25]) {
              h.shoot({ x: tw.x, y: tw.y, vx: Math.cos(a + off) * 165, vy: Math.sin(a + off) * 165, r: 7, dmg: dmg - 2, fromBoss: true, style: "slime", color: "#86efac", life: 2.6 });
            }
          }
          if (dist(g.px, g.py, tw.x, tw.y) < 26) h.damagePet(dmg);
          playerBulletsHit(h, tw.x, tw.y, 28, (d) => hitSigTwin(h, d, tw.x, tw.y));
          if (s.twin && s.mech <= 0) {
            tw.merging = 0.6;
            h.addFloat(tw.x, tw.y - 30, h.t("sig.merge"), "#22c55e", true);
          }
        }
      }
      // Kleckse im Flug -> landen als klebrige Pfuetze
      for (let i = s.globs.length - 1; i >= 0; i--) {
        const gl = s.globs[i];
        gl.t += dt;
        if (gl.t >= gl.dur) {
          s.goo.push({ x: gl.tx, y: gl.ty, r: 40, life: 6, maxLife: 6 });
          h.particles(gl.tx, gl.ty, "#a3e635", 10, 90, 3);
          sfx.slimePuddle();
          s.globs.splice(i, 1);
        }
      }
      for (let i = s.goo.length - 1; i >= 0; i--) {
        const go = s.goo[i];
        go.life -= dt;
        if (go.life <= 0) {
          s.goo.splice(i, 1);
          continue;
        }
        if (dist(g.px, g.py, go.x, go.y) < go.r) s.moveMult = Math.min(s.moveMult, 0.42);
      }
      break;
    }
    /* ===================== 1 GIGA-STAUBSAUGER ===================== */
    case 1: {
      if (s.dustLeft > 0) {
        s.dustLeft -= dt;
        if (Math.random() < dt * 6) {
          const a = Math.random() * Math.PI * 2;
          h.shoot({ x: g.bx, y: g.by, vx: Math.cos(a) * 95, vy: Math.sin(a) * 95, r: 7, dmg: dmg - 4, fromBoss: true, style: "dust", color: "#94a3b8", life: 3.2 });
        }
      } else {
        s.bag = Math.min(1, s.bag + dt * (rage ? 0.1 : 0.075));
        if (s.bag >= 1) {
          s.bag = 0;
          s.dustLeft = s.mechTotal = rage ? 5 : 4.2;
          g.shake = 0.5;
          g.screenFlash = 0.35;
          g.screenFlashCol = "#94a3b8";
          h.nova(g.bx, g.by, 260, "#cbd5e1", 0.55);
          h.particles(g.bx, g.by, "#cbd5e1", 30, 220, 4);
          h.addFloat(g.bx, g.by - g.bR - 18, h.t("sig.bagBurst"), "#e2e8f0", true);
          sfx.smokeBomb();
        }
      }
      const cb = s.cable;
      if (cb) {
        cb.life -= dt;
        if (cb.life <= 0) s.cable = null;
        else if (segDist(g.px, g.py, cb.sx, cb.sy, g.bx, g.by) < 10) h.damagePet(dmg + 2);
      }
      break;
    }
    /* ===================== 2 DR. PIEKS ===================== */
    case 2: {
      if (s.narc > 0) {
        s.narcDecay -= dt;
        if (s.narcDecay <= 0) {
          s.narc--;
          s.narcDecay = 6;
        }
      }
      for (let i = s.pills.length - 1; i >= 0; i--) {
        const pl = s.pills[i];
        if (pl.land > 0) {
          pl.land -= dt;
          continue;
        }
        pl.fuse -= dt;
        const touch = dist(g.px, g.py, pl.x, pl.y) < 20;
        if (pl.good && touch) {
          h.healPet(Math.round(g.pMaxHp * 0.08));
          h.particles(pl.x, pl.y, "#4ade80", 12, 90, 3);
          sfx.coin();
          s.pills.splice(i, 1);
          continue;
        }
        if (!pl.good && (touch || pl.fuse <= 0)) {
          h.nova(pl.x, pl.y, 52, "#ef4444", 0.35);
          h.particles(pl.x, pl.y, "#f87171", 12, 130, 3);
          if (dist(g.px, g.py, pl.x, pl.y) < 50) h.damagePet(dmg + 6);
          sfx.chop();
          s.pills.splice(i, 1);
          continue;
        }
        if (pl.good && pl.fuse <= 0) {
          h.particles(pl.x, pl.y, "#86efac", 5, 40, 2);
          s.pills.splice(i, 1);
        }
      }
      break;
    }
    /* ===================== 3 SCHATTEN-JAEGER ===================== */
    case 3: {
      if (s.cd <= 0 && s.mech <= 0) {
        s.mech = s.mechTotal = rage ? 7 : 6;
        s.aimT = 1.0;
        s.aimLock = 0;
        h.addFloat(h.W / 2, h.H * 0.22, h.t("sig.nightHunt"), "#ef4444", true);
        sfx.spotlight();
      }
      if (s.mech > 0) {
        s.mech -= dt;
        g.bAttackCd = Math.max(g.bAttackCd, 0.6);
        s.revealT = Math.max(0, s.revealT - dt);
        if (s.aimLock > 0) {
          s.aimLock -= dt;
          if (s.aimLock <= 0) {
            const a = Math.atan2(s.aimY - g.by, s.aimX - g.bx);
            h.shoot({ x: g.bx, y: g.by, vx: Math.cos(a) * 560, vy: Math.sin(a) * 560, r: 7, dmg: dmg + 8, fromBoss: true, style: "arrow", color: "#ef4444", life: 1.6 });
            s.revealT = 0.35;
            s.aimT = rage ? 1.0 : 1.35;
            sfx.shotgun();
          }
        } else {
          s.aimT -= dt;
          s.aimX += (g.px - s.aimX) * Math.min(1, dt * 7);
          s.aimY += (g.py - s.aimY) * Math.min(1, dt * 7);
          if (s.aimT <= 0) s.aimLock = 0.28;
        }
        if (s.mech <= 0) s.cd = rage ? 9 : 12;
      } else {
        s.aimX = g.px;
        s.aimY = g.py;
      }
      for (let i = s.baits.length - 1; i >= 0; i--) {
        const bt = s.baits[i];
        bt.life -= dt;
        bt.phase += dt * 3;
        if (bt.life <= 0) {
          s.baits.splice(i, 1);
          continue;
        }
        if (dist(g.px, g.py, bt.x, bt.y) < 16) {
          h.damagePet(dmg + 4);
          s.rootLeft = Math.max(s.rootLeft, 0.9);
          h.particles(bt.x, bt.y, "#9ca3af", 12, 110, 3);
          h.addFloat(bt.x, bt.y - 20, h.t("sig.snap"), "#f87171", true);
          sfx.bearTrap();
          s.baits.splice(i, 1);
        }
      }
      break;
    }
    /* ===================== 4 GIFT-KRAKE ===================== */
    case 4: {
      if (s.cd <= 0 && s.mech <= 0) {
        s.mech = s.mechTotal = rage ? 11 : 10;
        h.addFloat(h.W / 2, h.H * 0.22, h.t("sig.tide"), "#38bdf8", true);
        sfx.slimePuddle();
      }
      if (s.mech > 0) {
        s.mech -= dt;
        const el = s.mechTotal - s.mech;
        // 3 s steigen, halten, letzte 3 s fallen
        s.tide = el < 3 ? el / 3 : s.mech < 3 ? s.mech / 3 : 1;
        if (s.mech <= 0) {
          s.tide = 0;
          s.cd = rage ? 7 : 9;
        }
        s.tidePopCd -= dt;
        const wy = waterY(h);
        if (s.tidePopCd <= 0 && s.tide > 0.3) {
          s.tidePopCd = rage ? 0.6 : 0.85;
          const x = Math.max(h.WALL + 30, Math.min(h.W - h.WALL - 30, g.px + rnd(-90, 90)));
          const y = Math.max(wy + 14, Math.min(h.H - h.WALL - 20, g.py + rnd(-50, 50)));
          if (y > wy) s.tidePops.push({ x, y, warn: 0.5, active: 0.35 });
        }
      }
      if (s.tide > 0 && g.py > waterY(h)) s.moveMult = Math.min(s.moveMult, 0.6);
      for (let i = s.tidePops.length - 1; i >= 0; i--) {
        const tp = s.tidePops[i];
        if (tp.warn > 0) {
          tp.warn -= dt;
          if (tp.warn <= 0) h.particles(tp.x, tp.y, "#a855f7", 8, 90, 3);
        } else {
          tp.active -= dt;
          if (dist(g.px, g.py, tp.x, tp.y) < 26) h.damagePet(dmg);
          if (tp.active <= 0) s.tidePops.splice(i, 1);
        }
      }
      const gr = s.grab;
      if (gr) {
        if (gr.state === "out") {
          gr.len += dt * 480;
          gr.tipX = g.bx + gr.dirX * gr.len;
          gr.tipY = g.by + gr.dirY * gr.len;
          if (dist(gr.tipX, gr.tipY, g.px, g.py) < 22 && g.dashLeft <= 0) {
            gr.state = "hold";
            gr.mash = 0;
            gr.hold = 3.0;
            gr.tick = 0.4;
            h.addFloat(g.px, g.py - 34, h.t("sig.shake"), "#f0abfc", true);
            sfx.netSnap();
          } else if (gr.len > 420 || gr.tipX < h.WALL || gr.tipX > h.W - h.WALL || gr.tipY < h.WALL || gr.tipY > h.H - h.WALL) {
            gr.state = "back";
          }
        } else if (gr.state === "hold") {
          gr.hold -= dt;
          s.rootLeft = Math.max(s.rootLeft, 0.1);
          // Pet langsam Richtung Krake ziehen
          const a = Math.atan2(g.by - g.py, g.bx - g.px);
          g.px += Math.cos(a) * 45 * dt;
          g.py += Math.sin(a) * 45 * dt;
          gr.tipX = g.px;
          gr.tipY = g.py;
          gr.len = dist(g.bx, g.by, g.px, g.py);
          gr.dirX = (g.px - g.bx) / (gr.len || 1);
          gr.dirY = (g.py - g.by) / (gr.len || 1);
          gr.tick -= dt;
          if (gr.tick <= 0) {
            gr.tick = 0.55;
            h.damagePet(Math.round(dmg * 0.45));
          }
          // Freiruetteln: jede Richtungsumkehr zaehlt
          const mx = Math.sign(Math.round(s.inputX * 2));
          const my = Math.sign(Math.round(s.inputY * 2));
          if ((mx !== 0 && mx === -s.lastMx) || (my !== 0 && my === -s.lastMy)) gr.mash++;
          if (mx !== 0) s.lastMx = mx;
          if (my !== 0) s.lastMy = my;
          if (gr.mash >= 6 || gr.hold <= 0) {
            gr.state = "back";
            s.rootLeft = 0;
            h.particles(g.px, g.py, "#c084fc", 14, 120, 3);
            h.addFloat(g.px, g.py - 30, h.t("sig.free"), "#4ade80", true);
          }
        } else {
          gr.len -= dt * 620;
          gr.tipX = g.bx + gr.dirX * Math.max(0, gr.len);
          gr.tipY = g.by + gr.dirY * Math.max(0, gr.len);
          if (gr.len <= 0) s.grab = null;
        }
      }
      break;
    }
    /* ===================== 5 ROBO-MAEHER ===================== */
    case 5: {
      if (s.cd <= 0) {
        s.cd = rage ? 9 : 12;
        const n = rage ? 4 : 3;
        let tries = 0;
        let made = 0;
        while (made < n && tries++ < 60) {
          const horiz = Math.random() < 0.5;
          const w = horiz ? rnd(90, 140) : 18;
          const hh = horiz ? 18 : rnd(80, 120);
          const x = rnd(h.WALL + 30, h.W - h.WALL - 30 - w);
          const y = rnd(h.WALL + 30, h.H - h.WALL - 30 - hh);
          const cx = x + w / 2;
          const cy = y + hh / 2;
          if (dist(cx, cy, g.px, g.py) < 80 || dist(cx, cy, g.bx, g.by) < 80) continue;
          if (s.hedges.some((o) => x < o.x + o.w + 20 && x + w + 20 > o.x && y < o.y + o.h + 20 && y + hh + 20 > o.y)) continue;
          s.hedges.push({ x, y, w, h: hh, grow: 0.7, life: rage ? 13 : 11 });
          made++;
        }
        if (made) h.addFloat(h.W / 2, h.H * 0.22, h.t("sig.hedges"), "#4ade80", true);
      }
      for (let i = s.hedges.length - 1; i >= 0; i--) {
        const hd = s.hedges[i];
        hd.life -= dt;
        hd.grow = Math.max(0, hd.grow - dt);
        // Maeher faehrt Hecken um
        const nx = Math.max(hd.x, Math.min(hd.x + hd.w, g.bx));
        const ny = Math.max(hd.y, Math.min(hd.y + hd.h, g.by));
        if (hd.life <= 0 || (hd.grow <= 0 && dist(nx, ny, g.bx, g.by) < g.bR)) {
          for (let k = 0; k < 10; k++) h.particles(hd.x + Math.random() * hd.w, hd.y + Math.random() * hd.h, "#22c55e", 1, 90, 3);
          if (hd.life > 0) sfx.chop();
          s.hedges.splice(i, 1);
          continue;
        }
        if (hd.grow > 0) continue;
        // Hecken blockieren alle Geschosse
        for (const b of g.bullets) {
          if (b.life > 0 && b.x > hd.x - b.r && b.x < hd.x + hd.w + b.r && b.y > hd.y - b.r && b.y < hd.y + hd.h + b.r) {
            b.life = 0;
            h.particles(b.x, b.y, "#4ade80", 2, 50, 2);
          }
        }
      }
      if (s.oilDrop > 0) {
        s.oilDrop -= dt;
        const last = s.oil[s.oil.length - 1];
        if (!last || dist(last.x, last.y, g.bx, g.by) > 16) s.oil.push({ x: g.bx, y: g.by, burn: 0, life: 9 });
      }
      if (s.oil.length) {
        s.sparkT -= dt;
        if (s.sparkT <= 0 && s.sparkIdx < s.oil.length - 1) {
          s.sparkT = rage ? 0.035 : 0.05;
          s.sparkIdx++;
          s.oil[s.sparkIdx].burn = 1.7;
        }
        for (let i = s.oil.length - 1; i >= 0; i--) {
          const o = s.oil[i];
          o.life -= dt;
          if (o.burn > 0) {
            o.burn -= dt;
            if (dist(g.px, g.py, o.x, o.y) < 16) h.damagePet(dmg);
            if (o.burn <= 0) o.life = 0;
          }
        }
        if (s.oil.every((o) => o.life <= 0) && s.oilDrop <= 0) {
          s.oil.length = 0;
          s.sparkIdx = -1;
        }
      }
      break;
    }
    /* ===================== 6 EIS-YETI ===================== */
    case 6: {
      s.fireMoveCd -= dt;
      if (s.fireMoveCd <= 0) {
        s.fireMoveCd = rage ? 5 : 7;
        const c = clampIn(h, rnd(0, h.W), rnd(0, h.H), 70);
        s.fireTx = c.x;
        s.fireTy = c.y;
        h.addFloat(c.x, c.y - 30, h.t("sig.fireMoves"), "#fb923c");
      }
      s.fireX += (s.fireTx - s.fireX) * Math.min(1, dt * 0.9);
      s.fireY += (s.fireTy - s.fireY) * Math.min(1, dt * 0.9);
      const warm = dist(g.px, g.py, s.fireX, s.fireY) < 72;
      s.frost = Math.max(0, Math.min(1, s.frost + (warm ? -0.45 : rage ? 0.13 : 0.1) * dt));
      if (s.frost >= 1) {
        s.frost = 0;
        s.rootLeft = 1.2;
        h.damagePet(Math.round(dmg * 0.7));
        h.particles(g.px, g.py, "#bae6fd", 16, 100, 3);
        h.addFloat(g.px, g.py - 34, h.t("sig.frozen"), "#7dd3fc", true);
        sfx.chop();
      }
      const cg = s.cage;
      if (cg) {
        if (cg.grow > 0) cg.grow -= dt;
        else {
          cg.close -= dt;
          cg.r = Math.max(16, cg.r - dt * 34);
          for (const pl of cg.pillars) {
            const x = cg.cx + Math.cos(pl.a) * cg.r;
            const y = cg.cy + Math.sin(pl.a) * cg.r;
            playerBulletsHit(h, x, y, 11, (d) => {
              pl.hp -= d;
              h.particles(x, y, "#e0f2fe", 3, 60, 2);
            });
          }
          for (let i = cg.pillars.length - 1; i >= 0; i--) {
            if (cg.pillars[i].hp <= 0) {
              const pl = cg.pillars[i];
              h.particles(cg.cx + Math.cos(pl.a) * cg.r, cg.cy + Math.sin(pl.a) * cg.r, "#7dd3fc", 10, 110, 3);
              cg.pillars.splice(i, 1);
            }
          }
          if (cg.close <= 0) {
            if (dist(g.px, g.py, cg.cx, cg.cy) < cg.r + 8) {
              h.damagePet(dmg + 10);
              s.rootLeft = Math.max(s.rootLeft, 0.8);
              h.addFloat(g.px, g.py - 34, h.t("sig.crushed"), "#7dd3fc", true);
            }
            for (const pl of cg.pillars) {
              const x = cg.cx + Math.cos(pl.a) * cg.r;
              const y = cg.cy + Math.sin(pl.a) * cg.r;
              h.particles(x, y, "#e0f2fe", 8, 120, 3);
            }
            h.nova(cg.cx, cg.cy, 60, "#bae6fd", 0.35);
            sfx.chop();
            s.cage = null;
          }
        }
      }
      break;
    }
    /* ===================== 7 KRISTALL-DRACHE ===================== */
    case 7: {
      if (s.cd <= 0 && !s.beam && s.crystals.length) {
        s.cd = rage ? 5.2 : 6.8;
        // Strahl: Boss -> Kristall -> (Wut: zweiter Kristall ->) Richtung Pet bis zur Wand
        const order = [...s.crystals].sort(() => Math.random() - 0.5);
        const pts: Pt[] = [{ x: g.bx, y: g.by }, order[0]];
        if (rage && order[1]) pts.push(order[1]);
        const last = pts[pts.length - 1];
        const a = Math.atan2(g.py - last.y, g.px - last.x);
        pts.push(rayToWall(h, last.x, last.y, Math.cos(a), Math.sin(a)));
        s.beam = { pts, warn: 0.95, active: 0.5 };
        h.addFloat(g.bx, g.by - g.bR - 14, h.t("sig.mirrorBeam"), "#f9a8d4", true);
        sfx.electricBeam();
      }
      const bm = s.beam;
      if (bm) {
        if (bm.warn > 0) {
          bm.warn -= dt;
          if (bm.warn <= 0) {
            g.shake = 0.2;
            for (const c of s.crystals) h.particles(c.x, c.y, "#f9a8d4", 6, 90, 3);
          }
        } else {
          bm.active -= dt;
          for (let i = 0; i < bm.pts.length - 1; i++) {
            if (segDist(g.px, g.py, bm.pts[i].x, bm.pts[i].y, bm.pts[i + 1].x, bm.pts[i + 1].y) < 13) h.damagePet(dmg + 8);
          }
          if (bm.active <= 0) s.beam = null;
        }
      }
      const cl = s.clone;
      if (cl) {
        cl.life -= dt;
        const cx = h.W - g.px;
        const cy = g.py;
        cl.spikeCd -= dt;
        if (cl.spikeCd <= 0) {
          cl.spikeCd = rage ? 0.2 : 0.26;
          s.spikes.push({ x: cx, y: cy, life: 1.6, maxLife: 1.6 });
        }
        if (dist(g.px, g.py, cx, cy) < 24) h.damagePet(dmg + 4);
        if (cl.life <= 0) {
          h.particles(cx, cy, "#f472b6", 16, 130, 3);
          s.clone = null;
        }
      }
      for (let i = s.spikes.length - 1; i >= 0; i--) {
        const sp = s.spikes[i];
        sp.life -= dt;
        if (sp.life <= 0) s.spikes.splice(i, 1);
        else if (sp.life < sp.maxLife - 0.3 && dist(g.px, g.py, sp.x, sp.y) < 13) h.damagePet(dmg);
      }
      break;
    }
    /* ===================== 8 MAGMA-GOLEM ===================== */
    case 8: {
      if (s.cd <= 0) {
        s.cd = rage ? 4.5 : 6;
        const lavaCount = s.tiles.filter((t) => t.lava || t.crack > 0).length;
        const n = Math.min(rage ? 4 : 3, 12 - lavaCount);
        const pi = (() => {
          const tw = (h.W - h.WALL * 2) / GRID_C;
          const th = (h.H - h.WALL * 2) / GRID_R;
          const c = Math.max(0, Math.min(GRID_C - 1, Math.floor((g.px - h.WALL) / tw)));
          const r = Math.max(0, Math.min(GRID_R - 1, Math.floor((g.py - h.WALL) / th)));
          return r * GRID_C + c;
        })();
        const free = s.tiles.map((t, i) => (!t.lava && t.crack <= 0 ? i : -1)).filter((i) => i >= 0).sort(() => Math.random() - 0.5);
        if (Math.random() < 0.55 && free.includes(pi)) free.unshift(pi);
        const picked = [...new Set(free)].slice(0, Math.max(0, n));
        for (const i of picked) s.tiles[i].crack = 1.4;
        if (picked.length) {
          h.addFloat(h.W / 2, h.H * 0.22, h.t("sig.floorSinks"), "#fb923c", true);
          g.shake = 0.25;
          sfx.slimeSlam();
        }
      }
      const tw = (h.W - h.WALL * 2) / GRID_C;
      const th = (h.H - h.WALL * 2) / GRID_R;
      const pc = Math.floor((g.px - h.WALL) / tw);
      const pr = Math.floor((g.py - h.WALL) / th);
      s.tiles.forEach((t, i) => {
        if (t.crack > 0) {
          t.crack -= dt;
          if (t.crack <= 0) {
            t.lava = true;
            const r = tileRect(h, i);
            h.particles(r.x + r.w / 2, r.y + r.h / 2, "#f97316", 12, 110, 3);
          }
        }
      });
      if (pc >= 0 && pc < GRID_C && pr >= 0 && pr < GRID_R && s.tiles[pr * GRID_C + pc].lava && g.dashLeft <= 0) {
        h.damagePet(Math.round(dmg * 0.55));
      }
      if (s.echo > 0) {
        s.echo -= dt;
        s.echoCd -= dt;
        if (s.echoCd <= 0) {
          s.echoCd = rage ? 0.13 : 0.17;
          const pp = pastPos(1.5);
          s.erupts.push({ x: pp.x, y: pp.y, warn: 0.45, active: 0.3 });
        }
      }
      for (let i = s.erupts.length - 1; i >= 0; i--) {
        const e = s.erupts[i];
        if (e.warn > 0) {
          e.warn -= dt;
          if (e.warn <= 0) h.particles(e.x, e.y, "#fb923c", 6, 120, 3);
        } else {
          e.active -= dt;
          if (dist(g.px, g.py, e.x, e.y) < 26) h.damagePet(dmg + 2);
          if (e.active <= 0) s.erupts.splice(i, 1);
        }
      }
      break;
    }
    /* ===================== 9 CYBER-SPINNE ===================== */
    case 9: {
      if (s.cd <= 0 && s.cells.length === 0) {
        s.cd = rage ? 6 : 8;
        const kind = Math.floor(Math.random() * 3);
        if (kind === 0) {
          // Schachbrett in 2 Takten
          for (let r = 0; r < FW_R; r++)
            for (let c = 0; c < FW_C; c++) {
              const ph = (r + c) % 2;
              s.cells.push({ c, r, warn: 0.85 + ph * 1.5, active: 0.65 });
            }
        } else if (kind === 1) {
          // Lauflicht-Spalten mit einer sicheren Zeile
          const safeRow = Math.floor(Math.random() * FW_R);
          const ltr = Math.random() < 0.5;
          for (let c = 0; c < FW_C; c++)
            for (let r = 0; r < FW_R; r++) {
              if (r === safeRow) continue;
              const order = ltr ? c : FW_C - 1 - c;
              s.cells.push({ c, r, warn: 0.75 + order * 0.16, active: 0.4 });
            }
        } else {
          // Rahmen schliesst sich nach innen (Mitte am Ende sicher)
          for (let r = 0; r < FW_R; r++)
            for (let c = 0; c < FW_C; c++) {
              const ring = Math.min(c, r, FW_C - 1 - c, FW_R - 1 - r);
              if (ring >= 2) continue;
              s.cells.push({ c, r, warn: 0.8 + ring * 0.7, active: 0.6 });
            }
        }
        h.addFloat(h.W / 2, h.H * 0.22, h.t("sig.firewall"), "#22d3ee", true);
        sfx.ecgWarn();
      }
      const ccw = (h.W - h.WALL * 2) / FW_C;
      const cch = (h.H - h.WALL * 2) / FW_R;
      const pcc = Math.floor((g.px - h.WALL) / ccw);
      const pcr = Math.floor((g.py - h.WALL) / cch);
      for (let i = s.cells.length - 1; i >= 0; i--) {
        const ce = s.cells[i];
        if (ce.warn > 0) ce.warn -= dt;
        else {
          ce.active -= dt;
          if (ce.c === pcc && ce.r === pcr) h.damagePet(dmg + 2);
          if (ce.active <= 0) s.cells.splice(i, 1);
        }
      }
      if (s.holoLeft > 0) {
        s.holoLeft -= dt;
        for (const ho of s.holos) {
          if (!ho.alive) continue;
          const hp = holoPos(h, ho);
          ho.shotCd -= dt;
          if (ho.shotCd <= 0) {
            ho.shotCd = rage ? 0.8 : 1.05;
            const a = Math.atan2(g.py - hp.y, g.px - hp.x);
            s.fakeShots.push({ x: hp.x, y: hp.y, vx: Math.cos(a) * 190, vy: Math.sin(a) * 190, life: 2.4 });
          }
          playerBulletsHit(h, hp.x, hp.y, 22, () => {
            ho.alive = false;
            h.particles(hp.x, hp.y, "#22d3ee", 16, 130, 3);
            sfx.tap();
          });
        }
        // Der echte Boss schiesst im selben Takt echte Netz-Kugeln
        if (Math.random() < dt * (rage ? 1.25 : 0.95)) {
          const a = Math.atan2(g.py - g.by, g.px - g.bx);
          h.shoot({ x: g.bx, y: g.by, vx: Math.cos(a) * 190, vy: Math.sin(a) * 190, r: 7, dmg: dmg, fromBoss: true, style: "cyber_web", color: "#22d3ee", life: 2.4 });
        }
        if (s.holoLeft <= 0) {
          for (const ho of s.holos) if (ho.alive) {
            const hp = holoPos(h, ho);
            h.particles(hp.x, hp.y, "#67e8f9", 10, 90, 2);
          }
          s.holos = [];
        }
      }
      for (let i = s.fakeShots.length - 1; i >= 0; i--) {
        const f = s.fakeShots[i];
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.life -= dt;
        if (f.life <= 0 || f.x < h.WALL || f.x > h.W - h.WALL || f.y < h.WALL || f.y > h.H - h.WALL || dist(f.x, f.y, g.px, g.py) < 14) s.fakeShots.splice(i, 1);
      }
      break;
    }
    /* ===================== 10 ZEIT-PHARAO ===================== */
    case 10: {
      if (s.cd <= 0 && s.rewindT <= 0) {
        s.rewindT = 4;
        // Sand-Fallen genau dort, wo das Pet gerade ist (= wohin es zurueckgespult wird!) + zufaellige
        s.pits = [{ x: g.px, y: g.py }];
        for (let i = 0; i < (rage ? 5 : 4); i++) s.pits.push(clampIn(h, rnd(0, h.W), rnd(0, h.H), 40));
        h.addFloat(g.px, g.py - 36, h.t("sig.timeAnchor"), "#fde047", true);
        sfx.ecgWarn();
      }
      if (s.rewindT > 0) {
        s.rewindT -= dt;
        if (s.rewindT <= 0) {
          const pp = pastPos(3);
          h.particles(g.px, g.py, "#fde047", 12, 100, 3);
          g.px = pp.x;
          g.py = pp.y;
          h.particles(g.px, g.py, "#fde047", 16, 120, 3);
          g.screenFlash = 0.3;
          g.screenFlashCol = "#fde047";
          h.addFloat(g.px, g.py - 34, h.t("sig.rewind"), "#fde047", true);
          for (const pt of s.pits) {
            h.nova(pt.x, pt.y, 46, "#d97706", 0.35);
            if (dist(g.px, g.py, pt.x, pt.y) < 42) h.damagePet(dmg + 8);
          }
          s.pits = [];
          sfx.teleport();
          s.cd = rage ? 9 : 12;
        }
      }
      if (s.runes.length) {
        s.runeT += dt;
        const step = 0.6;
        s.runes.forEach((r) => (r.lit = Math.max(0, r.lit - dt)));
        const idx = Math.floor(s.runeT / step);
        if (idx < s.runeSeq.length && s.runeT - idx * step < dt * 1.5) {
          s.runes[s.runeSeq[idx]].lit = step * 0.9;
          sfx.tap();
        }
        const blastAt = step * s.runeSeq.length + 1.7;
        if (s.runeT >= blastAt && s.runeBlast === 0) {
          s.runeBlast = 0.5;
          const safe = s.runes[s.runeSafe];
          g.shake = 0.45;
          g.screenFlash = 0.35;
          g.screenFlashCol = "#d97706";
          if (dist(g.px, g.py, safe.x, safe.y) > 34) h.damagePet(dmg + 6);
          sfx.slimeSlam();
        }
        if (s.runeBlast > 0) {
          s.runeBlast -= dt;
          if (s.runeBlast <= 0) {
            s.runes = [];
            s.runeSeq = [];
            s.runeBlast = 0;
          }
        }
      }
      break;
    }
    /* ===================== 11 KOSMOS-AUGE ===================== */
    case 11: {
      s.gravSwitchCd -= dt;
      if (s.gravSwitchCd <= 0) {
        s.gravSwitchCd = rage ? 4.5 : 6;
        s.gravTarget = s.gravAng + (Math.random() < 0.5 ? 1 : -1) * rnd(Math.PI * 0.5, Math.PI);
        h.addFloat(h.W / 2, h.H * 0.18, h.t("sig.gravityShift"), "#c084fc", true);
        sfx.vacuumSuck();
      }
      s.gravAng += (s.gravTarget - s.gravAng) * Math.min(1, dt * 1.6);
      const gazing = s.gaze > 0 || s.gazeWarn > 0;
      if (!gazing) {
        const gs = rage ? 68 : 55;
        s.driftX = Math.cos(s.gravAng) * gs;
        s.driftY = Math.sin(s.gravAng) * gs;
        // Boss-Geschosse kruemmen sich mit der Schwerkraft
        for (const b of g.bullets) {
          if (!b.fromBoss) continue;
          b.vx += Math.cos(s.gravAng) * 55 * dt;
          b.vy += Math.sin(s.gravAng) * 55 * dt;
        }
      }
      if (s.gazeWarn > 0) {
        s.gazeWarn -= dt;
        if (s.gazeWarn <= 0) {
          s.gaze = rage ? 2.2 : 1.8;
          s.gazeTick = 0;
          h.addFloat(h.W / 2, h.H * 0.24, h.t("sig.gazeOpen"), "#f0abfc", true);
          sfx.spotlight();
        }
      } else if (s.gaze > 0) {
        s.gaze -= dt;
        g.bAttackCd = Math.max(g.bAttackCd, 0.5);
        s.gazeTick -= dt;
        const moving = Math.hypot(s.inputX, s.inputY) > 0.15 || g.dashLeft > 0;
        if (moving && s.gazeTick <= 0) {
          s.gazeTick = 0.4;
          h.damagePet(Math.round(dmg * 0.6));
          h.particles(g.px, g.py, "#f0abfc", 6, 80, 2);
        }
      }
      break;
    }
  }
}

/** Kollision Pet <-> feste Signatur-Hindernisse (Hecken, Eissaeulen); nach der Pet-Bewegung aufrufen */
export function sigCollide(h: SigHost): void {
  const g = h.g;
  const s = h.s;
  if (g.dashLeft > 0) return;
  const R = 12;
  for (const hd of s.hedges) {
    if (hd.grow > 0) continue;
    const nx = Math.max(hd.x, Math.min(hd.x + hd.w, g.px));
    const ny = Math.max(hd.y, Math.min(hd.y + hd.h, g.py));
    const d = dist(nx, ny, g.px, g.py);
    if (d < R) {
      if (d < 0.01) {
        // Pet steckt mitten drin -> zur naechsten Kante schieben
        const l = g.px - hd.x;
        const r = hd.x + hd.w - g.px;
        const t = g.py - hd.y;
        const b = hd.y + hd.h - g.py;
        const m = Math.min(l, r, t, b);
        if (m === l) g.px = hd.x - R;
        else if (m === r) g.px = hd.x + hd.w + R;
        else if (m === t) g.py = hd.y - R;
        else g.py = hd.y + hd.h + R;
      } else {
        g.px = nx + ((g.px - nx) / d) * R;
        g.py = ny + ((g.py - ny) / d) * R;
      }
    }
  }
  const cg = s.cage;
  if (cg && cg.grow <= 0) {
    for (const pl of cg.pillars) {
      const x = cg.cx + Math.cos(pl.a) * cg.r;
      const y = cg.cy + Math.sin(pl.a) * cg.r;
      const d = dist(x, y, g.px, g.py);
      if (d < R + 10 && d > 0.01) {
        g.px = x + ((g.px - x) / d) * (R + 10);
        g.py = y + ((g.py - y) / d) * (R + 10);
      }
    }
  }
}

/* ---------------------------------------------------------------------------
 * ZEICHNEN
 * ------------------------------------------------------------------------- */

/* ---------------------------------------------------------------------------
 * 16-BIT PIXEL-ART HELPER & SPRITES FUER BOSS-SIGNATUR-ANGRIFFE
 * ------------------------------------------------------------------------- */

const PX_O = "#090714";

function renderSigSprite(rows: readonly string[], pal: Record<string, string>, scale = 2): HTMLCanvasElement {
  const h = rows.length;
  const w = rows[0].length;
  const c = document.createElement("canvas");
  c.width = w * scale;
  c.height = h * scale;
  const g = c.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  for (let y = 0; y < h; y++) {
    const row = rows[y];
    for (let x = 0; x < w; x++) {
      const col = pal[row[x]];
      if (!col) continue;
      g.fillStyle = col;
      g.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  return c;
}

function drawPx(ctx: CanvasRenderingContext2D, col: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = col;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function drawPxRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  col: string,
  dots = 20,
  size = 2,
  phase = 0,
  frac = 1,
) {
  ctx.fillStyle = col;
  const count = Math.max(1, Math.round(dots * Math.max(0, Math.min(1, frac))));
  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + (Math.PI * 2 * i) / dots + phase;
    ctx.fillRect(Math.round(cx + Math.cos(a) * r - size / 2), Math.round(cy + Math.sin(a) * r - size / 2), size, size);
  }
}

type SigSpritePack = {
  glob: HTMLCanvasElement;
  gooPuddle1: HTMLCanvasElement;
  gooPuddle2: HTMLCanvasElement;
  outlet: HTMLCanvasElement;
  pillGood: HTMLCanvasElement;
  pillBad: HTMLCanvasElement;
  baitGem: HTMLCanvasElement;
  baitGemRed: HTMLCanvasElement;
  campfire1: HTMLCanvasElement;
  campfire2: HTMLCanvasElement;
  spike: HTMLCanvasElement;
  mirrorCrystal: HTMLCanvasElement;
  fakeOrb: HTMLCanvasElement;
  hieroglyphs: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
  hieroglyphsLit: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
};

let sigSpritesCache: SigSpritePack | null = null;

function getSigSprites(): SigSpritePack {
  if (sigSpritesCache) return sigSpritesCache;

  const glob = renderSigSprite(
    [
      "....kkkk....",
      "..kkllllkk..",
      ".kllhhllllk.",
      ".klhhllllgk.",
      "klllllllgggk",
      "kllllggggggk",
      "klllggggggdk",
      "kggggggggddk",
      ".kggggggddk.",
      ".kddgggdddk.",
      "..kkddddkk..",
      "....kkkk....",
    ],
    { ".": "", k: PX_O, d: "#14532d", g: "#22c55e", l: "#86efac", h: "#f7fee7" },
    2,
  );

  const gooPal = { ".": "", k: PX_O, d: "#14532d", m: "#3f6212", g: "#65a30d", l: "#a3e635", h: "#ecfccb" };
  const gooPuddle1 = renderSigSprite(
    [
      "......kkkkkkkkkk......",
      "....kkddddddddddkk....",
      "..kkddmmmmmmmmmmddkk..",
      ".kddmmggggggggggmmddk.",
      ".kdmmglllggggggggmmdk.",
      "kdmgglhhllgggglgggmmdk",
      "kdmggllllgggggllggmmdk",
      "kdmgggggggggggggggmmdk",
      "kdmmgggggglggggggmmddk",
      ".kdmmggggllgggggmmddk.",
      ".kddmmmgggggggmmmmddk.",
      "..kkddmmmmmmmmmmddkk..",
      "....kkddddddddddkk....",
      "......kkkkkkkkkk......",
    ],
    gooPal,
    2,
  );
  const gooPuddle2 = renderSigSprite(
    [
      "......kkkkkkkkkk......",
      "....kkddddddddddkk....",
      "..kkddmmmmmmmmmmddkk..",
      ".kddmmggggggggggmmddk.",
      ".kdmmgllgggggglggmmdk.",
      "kdmgglhhllgggghlggmmdk",
      "kdmggllllgggggllggmmdk",
      "kdmgggggggggggggggmmdk",
      "kdmmgggggggggggggmmddk",
      ".kdmmggggglgggggmmddk.",
      ".kddmmmgggggggmmmmddk.",
      "..kkddmmmmmmmmmmddkk..",
      "....kkddddddddddkk....",
      "......kkkkkkkkkk......",
    ],
    gooPal,
    2,
  );

  const outlet = renderSigSprite(
    [
      "kkkkkkkkkk",
      "kwwwwwwwwk",
      "kwsssssswk",
      "kwsdkkdswk",
      "kwsdkkdswk",
      "kwsdkkdswk",
      "kwsssssswk",
      "kwssyysswk",
      "kddddddddk",
      "kkkkkkkkkk",
    ],
    { ".": "", k: PX_O, w: "#f1f5f9", s: "#cbd5e1", d: "#475569", y: "#facc15" },
    2,
  );

  const pillRows = [
    "..kkkkkkkk..",
    ".kwwwhggggk.",
    "kwwwwkggllgk",
    "kwwwwkgggggk",
    "ksssskddddgk",
    ".kssskddddk.",
    "..kkkkkkkk..",
  ];
  const pillGood = renderSigSprite(
    pillRows,
    { ".": "", k: PX_O, w: "#f8fafc", h: "#ffffff", s: "#cbd5e1", g: "#22c55e", l: "#86efac", d: "#15803d" },
    2,
  );
  const pillBad = renderSigSprite(
    pillRows,
    { ".": "", k: PX_O, w: "#f8fafc", h: "#ffffff", s: "#cbd5e1", g: "#ef4444", l: "#fca5a5", d: "#991b1b" },
    2,
  );

  const baitRows = [
    "...kk...",
    "..kllk..",
    ".klwwlk.",
    "klwggwlk",
    "kggggggk",
    "kdggggdk",
    ".kddddk.",
    "..kddk..",
    "...kk...",
  ];
  const baitGem = renderSigSprite(
    baitRows,
    { ".": "", k: PX_O, w: "#ffffff", l: "#bae6fd", g: "#38bdf8", d: "#0369a1" },
    2,
  );
  const baitGemRed = renderSigSprite(
    baitRows,
    { ".": "", k: PX_O, w: "#f87171", l: "#bae6fd", g: "#38bdf8", d: "#0369a1" },
    2,
  );

  const firePal = {
    ".": "",
    k: PX_O,
    r: "#ef4444",
    o: "#f97316",
    y: "#facc15",
    w: "#fef9c3",
    b: "#78350f",
    l: "#b45309",
    d: "#451a03",
  };
  const campfire1 = renderSigSprite(
    [
      ".....kk.....",
      "....koyk....",
      "...koryok...",
      "..kooyyook..",
      "..koywwyok..",
      ".korywwyrok.",
      ".koorwwrook.",
      "kbbkoorokbbk",
      "kllbbkkbbllk",
      "kddbbbbbbddk",
      ".kkkkkkkkkk.",
    ],
    firePal,
    2,
  );
  const campfire2 = renderSigSprite(
    [
      "......kk....",
      "....k.koyk..",
      "...koyryok..",
      "..koryyyok..",
      "..koywwyok..",
      ".kooywwyook.",
      ".korywwyrok.",
      "kbbkoorokbbk",
      "kllbbkkbbllk",
      "kddbbbbbbddk",
      ".kkkkkkkkkk.",
    ],
    firePal,
    2,
  );

  const spike = renderSigSprite(
    [
      "...kk...",
      "...kwk..",
      "..kwpk..",
      "..kpppk.",
      ".kwppdk.",
      ".kppddk.",
      "kwppdddk",
      "kppddddk",
      "kkkkkkkk",
    ],
    { ".": "", k: PX_O, w: "#ffffff", p: "#f472b6", d: "#be185d" },
    2,
  );

  const mirrorCrystal = renderSigSprite(
    [
      "....kk....",
      "...kwwk...",
      "..kwppwk..",
      ".kwpppppk.",
      ".kwppppdk.",
      "kwpppppddk",
      "kppppppddk",
      "kdpppppddk",
      ".kdpppddk.",
      ".kddppddk.",
      "..kddddk..",
      "...kddk...",
      "....kk....",
    ],
    { ".": "", k: PX_O, w: "#fdf2f8", p: "#f472b6", d: "#be185d" },
    2,
  );

  const fakeOrb = renderSigSprite(
    [
      "...kk...",
      "..kcck..",
      ".kcwwck.",
      "kcwccwck",
      "kcwccwck",
      ".kcwwck.",
      "..kcck..",
      "...kk...",
    ],
    { ".": "", k: PX_O, c: "#22d3ee", w: "#ecfeff" },
    2,
  );

  const hEye = [
    "...kkkkkk...",
    ".kkggggggkk.",
    "kggkwwwwkggk",
    "kgkwgkkwgkgk",
    "kggkwwwwkggk",
    ".kkggggggkk.",
    "...kk..kk...",
    "....k...k...",
  ];
  const hAnkh = [
    "...kkkk...",
    "..kggggk..",
    "..kgkkgk..",
    "..kggggk..",
    "kkkggggkkk",
    "kggggggggk",
    "kkkggggkkk",
    "...kggk...",
    "...kggk...",
    "...kkkk...",
  ];
  const hWave = [
    ".kk..kk..kk.",
    "kggkkggkkggk",
    "k..kk..kk..k",
    ".kk..kk..kk.",
    "kggkkggkkggk",
    "k..kk..kk..k",
    ".kk..kk..kk.",
    "kggkkggkkggk",
  ];
  const hPalDim = { ".": "", k: PX_O, g: "#fcd34d", w: "#fef3c7" };
  const hPalLit = { ".": "", k: PX_O, g: "#ffffff", w: "#fde047" };

  sigSpritesCache = {
    glob,
    gooPuddle1,
    gooPuddle2,
    outlet,
    pillGood,
    pillBad,
    baitGem,
    baitGemRed,
    campfire1,
    campfire2,
    spike,
    mirrorCrystal,
    fakeOrb,
    hieroglyphs: [
      renderSigSprite(hEye, hPalDim, 2),
      renderSigSprite(hAnkh, hPalDim, 2),
      renderSigSprite(hWave, hPalDim, 2),
    ],
    hieroglyphsLit: [
      renderSigSprite(hEye, hPalLit, 2),
      renderSigSprite(hAnkh, hPalLit, 2),
      renderSigSprite(hWave, hPalLit, 2),
    ],
  };
  return sigSpritesCache;
}

/** Boden-Ebene (unter Pet, Minions & Boss) */
export function drawSigFloor(ctx: CanvasRenderingContext2D, h: SigHost): void {
  const g = h.g;
  const s = h.s;
  const tm = g.elapsedMs / 1000;
  const pxSpr = getSigSprites();
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  switch (g.skin) {
    case 0: {
      for (const go of s.goo) {
        const a = Math.min(1, go.life / 0.6) * 0.85;
        ctx.globalAlpha = a;
        const pSpr = Math.floor(tm * 3 + go.x) % 2 === 0 ? pxSpr.gooPuddle1 : pxSpr.gooPuddle2;
        const dw = Math.round(go.r * 2.15);
        const dh = Math.round(go.r * 1.38);
        ctx.drawImage(pSpr, Math.round(go.x - dw / 2), Math.round(go.y - dh / 2), dw, dh);
      }
      ctx.globalAlpha = 1;
      for (const gl of s.globs) {
        const k = gl.t / gl.dur;
        ctx.globalAlpha = 0.35 + k * 0.55;
        drawPxRing(ctx, gl.tx, gl.ty, 40 * (0.4 + k * 0.6), "#a3e635", 16, 3, tm * 2);
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 1: {
      const cb = s.cable;
      if (cb) {
        // 16-Bit Pixel-Steckdose
        ctx.drawImage(pxSpr.outlet, Math.round(cb.sx - pxSpr.outlet.width / 2), Math.round(cb.sy - pxSpr.outlet.height / 2));
      }
      break;
    }
    case 2: {
      for (const pl of s.pills) {
        if (pl.land > 0) {
          const sw = Math.max(4, Math.round(16 * (1 - pl.land)));
          ctx.globalAlpha = 0.55;
          drawPx(ctx, PX_O, pl.x - sw / 2, pl.y + 4, sw, 4);
          ctx.globalAlpha = 1;
          continue;
        }
        const col = pl.good ? "#22c55e" : "#ef4444";
        // Pixeliger Countdown-Ring
        drawPxRing(ctx, pl.x, pl.y, pl.good ? 20 : 48, col, pl.good ? 14 : 24, 3, 0, pl.fuse / pl.maxFuse);
        if (!pl.good) {
          ctx.globalAlpha = 0.14 + 0.08 * Math.sin(tm * 14);
          drawPx(ctx, "#ef4444", pl.x - 36, pl.y - 36, 72, 72);
          ctx.globalAlpha = 1;
        }
        const spr = pl.good ? pxSpr.pillGood : pxSpr.pillBad;
        ctx.drawImage(spr, Math.round(pl.x - spr.width / 2), Math.round(pl.y - spr.height / 2));
        // Pixel-Symbol ueber der Kapsel (+ oder !)
        if (pl.good) {
          drawPx(ctx, PX_O, pl.x - 4, pl.y - 18, 8, 8);
          drawPx(ctx, "#4ade80", pl.x - 1, pl.y - 17, 2, 6);
          drawPx(ctx, "#4ade80", pl.x - 3, pl.y - 15, 6, 2);
        } else {
          drawPx(ctx, PX_O, pl.x - 2, pl.y - 19, 4, 9);
          drawPx(ctx, "#fde047", pl.x - 1, pl.y - 18, 2, 4);
          drawPx(ctx, "#fde047", pl.x - 1, pl.y - 12, 2, 2);
        }
      }
      break;
    }
    case 3: {
      for (const bt of s.baits) {
        const bob = Math.round(Math.sin(bt.phase) * 2);
        const blink = Math.sin(bt.phase * 1.7) > 0.55;
        const spr = blink ? pxSpr.baitGemRed : pxSpr.baitGem;
        ctx.drawImage(spr, Math.round(bt.x - spr.width / 2), Math.round(bt.y + bob - spr.height / 2));
      }
      break;
    }
    case 4: {
      if (s.tide > 0) {
        const wy = Math.round(waterY(h));
        // 16-Bit gestufte Gezeiten-Welle
        for (let x = h.WALL; x < h.W - h.WALL; x += 8) {
          const y = wy + Math.round(Math.sin(x * 0.05 + tm * 3) * 4);
          const w = Math.min(8, h.W - h.WALL - x);
          ctx.globalAlpha = 0.45;
          drawPx(ctx, "#0e7490", x, y, w, h.H - h.WALL - y);
          ctx.globalAlpha = 0.85;
          drawPx(ctx, "#a5f3fc", x, y, w, 3);
          if ((Math.floor(x / 8) + Math.floor(tm * 4)) % 3 === 0) {
            drawPx(ctx, "#ecfeff", x + 2, y + 6, 4, 2);
          }
        }
        ctx.globalAlpha = 1;
      }
      for (const tp of s.tidePops) {
        if (tp.warn > 0) {
          for (let k = 0; k < 4; k++) {
            const bx = tp.x + Math.sin(tm * 9 + k * 2) * 10;
            const by = tp.y + Math.cos(tm * 7 + k) * 6;
            const sz = 2 + (k % 2) * 2;
            drawPx(ctx, PX_O, bx - 1, by - 1, sz + 2, sz + 2);
            drawPx(ctx, "#cffafe", bx, by, sz, sz);
          }
        }
      }
      break;
    }
    case 5: {
      for (const o of s.oil) {
        if (o.life <= 0) continue;
        ctx.globalAlpha = 0.82;
        drawPx(ctx, PX_O, o.x - 13, o.y - 2, 26, 12);
        drawPx(ctx, "#1c1917", o.x - 11, o.y - 4, 22, 16);
        drawPx(ctx, "#292524", o.x - 9, o.y - 2, 18, 12);
        drawPx(ctx, "#7c3aed", o.x - 6, o.y + 1, 6, 2);
        drawPx(ctx, "#22d3ee", o.x + 2, o.y + 4, 4, 2);
        ctx.globalAlpha = 1;
      }
      break;
    }
    case 6: {
      // Wandernder Lagerfeuer-Waermekreis (16-Bit Pixel-Lagerfeuer + gepunkteter Waermering)
      ctx.globalAlpha = 0.16;
      drawPxRing(ctx, s.fireX, s.fireY, 46, "#fb923c", 20, 6, -tm * 0.4);
      ctx.globalAlpha = 0.8;
      drawPxRing(ctx, s.fireX, s.fireY, 72, "#fdba74", 28, 3, tm * 0.5);
      ctx.globalAlpha = 1;
      const fspr = Math.floor(tm * 8) % 2 === 0 ? pxSpr.campfire1 : pxSpr.campfire2;
      ctx.drawImage(fspr, Math.round(s.fireX - fspr.width / 2), Math.round(s.fireY - fspr.height / 2 - 2));
      break;
    }
    case 7: {
      for (const sp of s.spikes) {
        const a = Math.min(1, sp.life / 0.4);
        const arm = sp.life < sp.maxLife - 0.3;
        ctx.globalAlpha = a * (arm ? 0.98 : 0.42);
        ctx.drawImage(pxSpr.spike, Math.round(sp.x - pxSpr.spike.width / 2), Math.round(sp.y - pxSpr.spike.height + 5));
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 8: {
      s.tiles.forEach((t, i) => {
        if (!t.lava && t.crack <= 0) return;
        const r = tileRect(h, i);
        if (t.lava) {
          drawPx(ctx, PX_O, r.x + 1, r.y + 1, r.w - 2, r.h - 2);
          drawPx(ctx, "#7c2d12", r.x + 3, r.y + 3, r.w - 6, r.h - 6);
          ctx.globalAlpha = 0.72 + 0.2 * Math.sin(tm * 4 + i);
          drawPx(ctx, "#f97316", r.x + 6, r.y + 6, r.w - 12, r.h - 12);
          drawPx(ctx, "#fde047", r.x + 10, r.y + 10, r.w - 20, 4);
          for (let k = 0; k < 3; k++) {
            drawPx(
              ctx,
              "#fef08a",
              r.x + ((i * 17 + k * 23) % (r.w - 12)) + 6,
              r.y + ((i * 11 + k * 29 + Math.floor(tm * 6) * 2) % (r.h - 12)) + 6,
              4,
              4,
            );
          }
          ctx.globalAlpha = 1;
        } else {
          const k = 1 - t.crack / 1.4;
          const col = `rgba(251,146,60,${0.45 + k * 0.55})`;
          drawPx(ctx, col, r.x + 3, r.y + 3, r.w - 6, 2);
          drawPx(ctx, col, r.x + 3, r.y + r.h - 5, r.w - 6, 2);
          drawPx(ctx, col, r.x + 3, r.y + 3, 2, r.h - 6);
          drawPx(ctx, col, r.x + r.w - 5, r.y + 3, 2, r.h - 6);
          // Treppenfoermiger Pixel-Riss
          const cx = r.x + r.w * 0.5;
          const cy = r.y + r.h * 0.52;
          drawPx(ctx, "#fb923c", cx - 12, cy - 8, 8, 2);
          drawPx(ctx, "#fb923c", cx - 6, cy - 6, 6, 2);
          drawPx(ctx, "#fde047", cx - 2, cy - 4, 6, 4);
          drawPx(ctx, "#fb923c", cx + 4, cy - 6, 8, 2);
          drawPx(ctx, "#fb923c", cx - 2, cy, 4, 10);
        }
      });
      for (const e of s.erupts) {
        if (e.warn > 0) {
          drawPxRing(ctx, e.x, e.y, 26 * (1 - e.warn / 0.45) + 4, "#fb923c", 14, 3, tm * 3);
        }
      }
      break;
    }
    case 9: {
      for (const ce of s.cells) {
        const r = cellRect(h, ce.c, ce.r);
        if (ce.warn > 0) {
          if (ce.warn > 1.0) continue;
          const col = `rgba(34,211,238,${0.4 + 0.45 * Math.abs(Math.sin(tm * 16))})`;
          drawPx(ctx, col, r.x + 3, r.y + 3, r.w - 6, 2);
          drawPx(ctx, col, r.x + 3, r.y + r.h - 5, r.w - 6, 2);
          drawPx(ctx, col, r.x + 3, r.y + 3, 2, r.h - 6);
          drawPx(ctx, col, r.x + r.w - 5, r.y + 3, 2, r.h - 6);
        } else {
          drawPx(ctx, PX_O, r.x + 1, r.y + 1, r.w - 2, r.h - 2);
          drawPx(ctx, "rgba(34,211,238,0.58)", r.x + 3, r.y + 3, r.w - 6, r.h - 6);
          ctx.fillStyle = "rgba(236,254,255,0.45)";
          for (let y = r.y + 5; y < r.y + r.h - 4; y += 6) ctx.fillRect(Math.round(r.x + 4), Math.round(y), Math.round(r.w - 8), 2);
        }
      }
      break;
    }
    case 10: {
      for (const pt of s.pits) {
        const k = 1 - Math.max(0, s.rewindT) / 4;
        ctx.globalAlpha = 0.3 + k * 0.45;
        drawPxRing(ctx, pt.x, pt.y, 40, "#b45309", 20, 5, tm * 1.4);
        ctx.globalAlpha = 1;
        drawPxRing(ctx, pt.x, pt.y, Math.max(6, 40 * k), "#fde047", 16, 3, -tm * 2.5);
      }
      s.runes.forEach((r, i) => {
        const safeShown = s.runeBlast > 0 && i === s.runeSafe;
        const lit = r.lit > 0 || safeShown;
        // 16-Bit achteckige Stein-Runenplatte
        drawPx(ctx, PX_O, r.x - 28, r.y - 22, 56, 44);
        drawPx(ctx, PX_O, r.x - 22, r.y - 28, 44, 56);
        drawPx(ctx, lit ? "#ca8a04" : "#78350f", r.x - 26, r.y - 20, 52, 40);
        drawPx(ctx, lit ? "#ca8a04" : "#78350f", r.x - 20, r.y - 26, 40, 52);
        drawPx(ctx, lit ? "#eab308" : "#451a03", r.x - 22, r.y - 18, 44, 36);
        drawPx(ctx, lit ? "#eab308" : "#451a03", r.x - 18, r.y - 22, 36, 44);
        const hSpr = (lit ? pxSpr.hieroglyphsLit : pxSpr.hieroglyphs)[i % 3];
        ctx.drawImage(hSpr, Math.round(r.x - hSpr.width / 2), Math.round(r.y - hSpr.height / 2));
      });
      if (s.runeBlast > 0) {
        const safe = s.runes[s.runeSafe];
        ctx.save();
        ctx.globalAlpha = Math.min(0.62, s.runeBlast * 1.4);
        ctx.fillStyle = "#d97706";
        ctx.beginPath();
        ctx.rect(0, 0, h.W, h.H);
        if (safe) ctx.rect(safe.x - 32, safe.y - 32, 64, 64);
        ctx.fill("evenodd");
        ctx.restore();
      }
      break;
    }
  }
  ctx.restore();
}

/** Objekt-Ebene (ueber dem Boss, unter Pet-Projektilen) */
export function drawSigMid(ctx: CanvasRenderingContext2D, h: SigHost): void {
  const g = h.g;
  const s = h.s;
  const tm = g.elapsedMs / 1000;
  const spr = h.bossSprite();
  const pxSpr = getSigSprites();
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  switch (g.skin) {
    case 0: {
      const tw = s.twin;
      if (tw && spr) {
        const lift = tw.hop > 0 ? Math.sin((1 - tw.hop / 0.5) * Math.PI) * 16 : 0;
        drawPx(ctx, "rgba(0,0,0,0.4)", tw.x - 16, tw.y + 18, 32, 6);
        ctx.save();
        ctx.translate(Math.round(tw.x), Math.round(tw.y - lift));
        const sq = tw.hop > 0 ? 1 : 1 + Math.sin(tm * 10) * 0.06;
        ctx.scale(0.68 * sq, 0.68 / sq);
        ctx.globalAlpha = tw.hitFlash > 0 ? 1 : 0.92;
        if (tw.hitFlash > 0) ctx.filter = "brightness(2.4)";
        ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
        ctx.filter = "none";
        ctx.restore();
        // Mini-HP-Balken ueber dem Klon
        if (tw.maxHp > 0) {
          const pct = Math.max(0, Math.min(1, tw.hp / tw.maxHp));
          const by = Math.round(tw.y - lift - 28);
          drawPx(ctx, PX_O, tw.x - 18, by, 36, 5);
          drawPx(ctx, "#14532d", tw.x - 17, by + 1, 34, 3);
          drawPx(ctx, "#4ade80", tw.x - 17, by + 1, Math.round(34 * pct), 3);
        }
        if (tw.merging > 0) {
          drawPxRing(ctx, g.bx, g.by, 130, "#22c55e", 28, 3, tm);
        }
      }
      for (const gl of s.globs) {
        const k = gl.t / gl.dur;
        const x = gl.sx + (gl.tx - gl.sx) * k;
        const y = gl.sy + (gl.ty - gl.sy) * k - Math.sin(k * Math.PI) * 60;
        const sc = 0.85 + Math.sin(k * Math.PI) * 0.28;
        ctx.save();
        ctx.translate(Math.round(x), Math.round(y));
        ctx.scale(sc, sc);
        ctx.drawImage(pxSpr.glob, Math.round(-pxSpr.glob.width / 2), Math.round(-pxSpr.glob.height / 2));
        ctx.restore();
      }
      break;
    }
    case 1: {
      const cb = s.cable;
      if (cb) {
        const mx = (cb.sx + g.bx) / 2 + Math.sin(tm * 6) * 14;
        const my = (cb.sy + g.by) / 2 + Math.cos(tm * 5) * 14;
        // 16-Bit gepixeltes Stromkabel
        const steps = 22;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = (1 - u) * (1 - u) * cb.sx + 2 * (1 - u) * u * mx + u * u * g.bx;
          const y = (1 - u) * (1 - u) * cb.sy + 2 * (1 - u) * u * my + u * u * g.by;
          drawPx(ctx, PX_O, x - 3, y - 3, 6, 6);
          drawPx(ctx, "#facc15", x - 2, y - 2, 4, 4);
        }
        // Strom-Funken laufen das Kabel entlang
        for (let k = 0; k < 4; k++) {
          const u = (tm * 1.6 + k / 4) % 1;
          const x = (1 - u) * (1 - u) * cb.sx + 2 * (1 - u) * u * mx + u * u * g.bx;
          const y = (1 - u) * (1 - u) * cb.sy + 2 * (1 - u) * u * my + u * u * g.by;
          drawPx(ctx, "#ffffff", x - 2, y - 2, 4, 4);
        }
      }
      // Staubbeutel ueber dem Boss
      if (s.dustLeft <= 0) {
        const bx = g.bx;
        const by = g.by - g.bR - 26;
        const full = s.bag;
        drawPx(ctx, PX_O, bx - 14, by - 11, 28, 22);
        drawPx(ctx, "#44403c", bx - 12, by - 9, 24, 18);
        const fh = Math.round(18 * full);
        drawPx(ctx, full > 0.75 && Math.floor(tm * 10) % 2 === 0 ? "#ef4444" : "#a8a29e", bx - 12, by + 9 - fh, 24, fh);
        drawPx(ctx, "#d6d3d1", bx - 10, by + 9 - fh, 4, Math.min(4, fh));
        drawPx(ctx, PX_O, bx - 5, by - 14, 10, 4);
        drawPx(ctx, "#e7e5e4", bx - 3, by - 13, 6, 2);
      }
      break;
    }
    case 2: {
      // Narkose-Spritzen-Anzeige ueber dem Pet
      for (let k = 0; k < s.narc; k++) {
        drawPx(ctx, PX_O, g.px - 11 + k * 8, g.py - 35, 7, 7);
        drawPx(ctx, "#c084fc", g.px - 10 + k * 8, g.py - 34, 5, 5);
        drawPx(ctx, "#f5d0fe", g.px - 10 + k * 8, g.py - 34, 2, 2);
      }
      if (s.invert > 0) {
        const hx = Math.round(g.px);
        const hy = Math.round(g.py - 32);
        // 16-Bit Verwirrtheits-Kreise ueber dem Kopf (klassischer RPG-Schwindel-Halo!)
        for (let ring = 0; ring < 2; ring++) {
          const rx = ring === 0 ? 18 : 11;
          const ry = ring === 0 ? 6 : 3.5;
          const dots = ring === 0 ? 16 : 10;
          const dir = ring === 0 ? 1 : -1.5;
          for (let i = 0; i < dots; i++) {
            const a = (Math.PI * 2 * i) / dots + tm * 4.5 * dir;
            const px = hx + Math.cos(a) * rx;
            const py = hy - ring * 5 + Math.sin(a) * ry;
            const col = (i + Math.floor(tm * 8)) % 2 === 0 ? "#e879f9" : "#fde047";
            drawPx(ctx, PX_O, px - 2, py - 2, 4, 4);
            drawPx(ctx, col, px - 1, py - 1, 2, 2);
          }
        }
        // 3 kreisende 16-Bit Schwindel-Sterne
        for (let k = 0; k < 3; k++) {
          const a = tm * 6.5 + (Math.PI * 2 * k) / 3;
          const sx = Math.round(hx + Math.cos(a) * 18);
          const sy = Math.round(hy + Math.sin(a) * 6);
          drawPx(ctx, PX_O, sx - 3, sy - 1, 7, 3);
          drawPx(ctx, PX_O, sx - 1, sy - 3, 3, 7);
          drawPx(ctx, "#fde047", sx - 2, sy, 5, 1);
          drawPx(ctx, "#fde047", sx, sy - 2, 1, 5);
          drawPx(ctx, "#ffffff", sx, sy, 1, 1);
        }
        // Restzeit-Balken + ⇄ Symbol ueber dem Halo
        const maxInv = g.enraged ? 3.0 : 2.5;
        const pct = Math.max(0, Math.min(1, s.invert / maxInv));
        drawPx(ctx, PX_O, hx - 14, hy - 14, 28, 4);
        drawPx(ctx, "#4c1d95", hx - 13, hy - 13, 26, 2);
        drawPx(ctx, "#e879f9", hx - 13, hy - 13, Math.round(26 * pct), 2);
        ctx.fillStyle = "#fde047";
        ctx.font = "bold 10px monospace";
        ctx.textAlign = "center";
        ctx.fillText("⇄", hx, hy - 17 + Math.round(Math.sin(tm * 14) * 1.5));
      }
      break;
    }
    case 4: {
      for (const tp of s.tidePops) {
        if (tp.warn > 0) continue;
        const k = Math.min(1, (0.35 - tp.active) / 0.12 + 0.3);
        // 16-Bit segmentierter Pixel-Tentakel aus dem Wasser
        const segs = 7;
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const tx = tp.x + Math.sin(u * Math.PI) * 9 - u * 4;
          const ty = tp.y + 8 - u * 38 * k;
          const sz = Math.max(4, Math.round(10 - u * 4));
          drawPx(ctx, PX_O, tx - sz / 2 - 2, ty - sz / 2 - 2, sz + 4, sz + 4);
          drawPx(ctx, i % 2 === 0 ? "#7e22ce" : "#9333ea", tx - sz / 2, ty - sz / 2, sz, sz);
          if (i % 2 === 1) drawPx(ctx, "#e9d5ff", tx - 1, ty - 1, 3, 3);
        }
      }
      const gr = s.grab;
      if (gr) {
        const nx = -gr.dirY;
        const ny = gr.dirX;
        const wob = Math.sin(tm * 14) * 10;
        const cx = (g.bx + gr.tipX) / 2 + nx * wob;
        const cy = (g.by + gr.tipY) / 2 + ny * wob;
        const segs = 14;
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const x = (1 - u) * (1 - u) * g.bx + 2 * (1 - u) * u * cx + u * u * gr.tipX;
          const y = (1 - u) * (1 - u) * g.by + 2 * (1 - u) * u * cy + u * u * gr.tipY;
          const sz = Math.max(6, Math.round(11 - u * 4));
          drawPx(ctx, PX_O, x - sz / 2 - 2, y - sz / 2 - 2, sz + 4, sz + 4);
          drawPx(ctx, i % 2 === 0 ? "#6b21a8" : "#9333ea", x - sz / 2, y - sz / 2, sz, sz);
          if (i > 0 && i < segs && i % 2 === 0) drawPx(ctx, "#f3e8ff", x - 1, y - 1, 3, 3);
        }
        if (gr.state === "hold") {
          drawPx(ctx, PX_O, g.px - 18, g.py - 40, 36, 6);
          drawPx(ctx, "#4ade80", g.px - 17, g.py - 39, 34 * Math.min(1, gr.mash / 6), 4);
          ctx.fillStyle = "#fff";
          ctx.font = "bold 9px monospace";
          ctx.textAlign = "center";
          ctx.fillText("◄ ►", g.px, g.py - 44 + Math.sin(tm * 20) * 1.5);
        }
      }
      break;
    }
    case 5: {
      for (const hd of s.hedges) {
        const k = hd.grow > 0 ? 1 - hd.grow / 0.7 : 1;
        const vis = { x: hd.x, y: hd.y + hd.h * (1 - k), w: hd.w, h: hd.h * k };
        ctx.globalAlpha = hd.grow > 0 ? 0.6 : 1;
        drawPx(ctx, PX_O, vis.x - 2, vis.y - 2, vis.w + 4, vis.h + 4);
        drawPx(ctx, "#14532d", vis.x, vis.y, vis.w, vis.h);
        drawPx(ctx, "#166534", vis.x + 2, vis.y + 2, Math.max(0, vis.w - 4), Math.max(0, vis.h - 4));
        ctx.fillStyle = "#22c55e";
        for (let x = vis.x; x < vis.x + vis.w - 3; x += 6) {
          for (let y = vis.y; y < vis.y + vis.h - 3; y += 6) {
            if ((Math.round(x) + Math.round(y)) % 12 === 0) ctx.fillRect(Math.round(x + 1), Math.round(y + 1), 4, 4);
          }
        }
        drawPx(ctx, "#f9a8d4", vis.x + vis.w * 0.3, vis.y + 3, 3, 3);
        drawPx(ctx, "#fde047", vis.x + vis.w * 0.7, vis.y + vis.h - 6, 3, 3);
        ctx.globalAlpha = 1;
      }
      for (const o of s.oil) {
        if (o.burn <= 0) continue;
        const fh = Math.round(10 + Math.sin(tm * 20 + o.x) * 4);
        drawPx(ctx, PX_O, o.x - 8, o.y - fh + 4, 16, fh + 4);
        drawPx(ctx, "#ea580c", o.x - 6, o.y - fh + 6, 12, fh);
        drawPx(ctx, "#facc15", o.x - 4, o.y - fh * 0.65 + 6, 8, fh * 0.65);
        drawPx(ctx, "#fef9c3", o.x - 2, o.y - fh * 0.35 + 6, 4, fh * 0.35);
      }
      if (s.sparkIdx >= 0 && s.sparkIdx < s.oil.length) {
        const sp = s.oil[s.sparkIdx];
        drawPx(ctx, PX_O, sp.x - 4, sp.y - 4, 8, 8);
        drawPx(ctx, "#fef08a", sp.x - 3, sp.y - 3, 6, 6);
        drawPx(ctx, "#ffffff", sp.x - 1, sp.y - 1, 2, 2);
      }
      break;
    }
    case 6: {
      const cg = s.cage;
      if (cg) {
        const k = cg.grow > 0 ? 1 - cg.grow / 0.85 : 1;
        for (const pl of cg.pillars) {
          const x = cg.cx + Math.cos(pl.a) * cg.r;
          const y = cg.cy + Math.sin(pl.a) * cg.r;
          const ph = Math.round(26 * k);
          // 16-Bit Eiskristall-Saeule mit spitzer Krone & Glanz
          drawPx(ctx, PX_O, x - 9, y + 8 - ph, 18, ph + 2);
          drawPx(ctx, PX_O, x - 5, y + 4 - ph, 10, 4);
          drawPx(ctx, "#0284c7", x - 7, y + 8 - ph, 14, ph);
          drawPx(ctx, pl.hp < 46 ? "#e0f2fe" : "#7dd3fc", x - 7, y + 8 - ph, 10, ph - 2);
          drawPx(ctx, "#ffffff", x - 5, y + 6 - ph, 4, Math.max(2, ph - 4));
        }
        if (cg.grow <= 0) {
          drawPxRing(ctx, cg.cx, cg.cy, cg.r, "rgba(125,211,252,0.55)", 24, 2, tm * 0.5);
        }
      }
      // Frost-Meter unter dem Pet
      if (s.frost > 0.02) {
        drawPx(ctx, PX_O, g.px - 16, g.py + 26, 32, 5);
        drawPx(ctx, s.frost > 0.75 ? "#e0f2fe" : "#38bdf8", g.px - 15, g.py + 27, 30 * s.frost, 3);
      }
      if (s.rootLeft > 0) {
        ctx.globalAlpha = 0.62;
        drawPx(ctx, "#7dd3fc", g.px - 16, g.py - 18, 32, 34);
        ctx.globalAlpha = 1;
        drawPx(ctx, "#f0f9ff", g.px - 16, g.py - 18, 32, 2);
        drawPx(ctx, "#f0f9ff", g.px - 16, g.py + 14, 32, 2);
        drawPx(ctx, "#f0f9ff", g.px - 16, g.py - 18, 2, 34);
        drawPx(ctx, "#f0f9ff", g.px + 14, g.py - 18, 2, 34);
        drawPx(ctx, "#ffffff", g.px - 12, g.py - 14, 6, 4);
      }
      break;
    }
    case 7: {
      for (const c of s.crystals) {
        const pulse = 1 + Math.sin(tm * 4 + c.x) * 0.06;
        ctx.save();
        ctx.translate(Math.round(c.x), Math.round(c.y));
        ctx.scale(pulse, pulse);
        ctx.drawImage(
          pxSpr.mirrorCrystal,
          Math.round(-pxSpr.mirrorCrystal.width / 2),
          Math.round(-pxSpr.mirrorCrystal.height / 2),
        );
        ctx.restore();
      }
      const bm = s.beam;
      if (bm) {
        for (let i = 0; i < bm.pts.length - 1; i++) {
          const p0 = bm.pts[i];
          const p1 = bm.pts[i + 1];
          const dx = p1.x - p0.x;
          const dy = p1.y - p0.y;
          const dist = Math.hypot(dx, dy) || 1;
          const steps = Math.max(4, Math.floor(dist / (bm.warn > 0 ? 12 : 6)));
          for (let k = 0; k <= steps; k++) {
            const u = k / steps;
            const x = p0.x + dx * u;
            const y = p0.y + dy * u;
            if (bm.warn > 0) {
              if ((k + Math.floor(tm * 12)) % 2 === 0) {
                drawPx(ctx, "#f9a8d4", x - 2, y - 2, 4, 4);
              }
            } else {
              drawPx(ctx, "rgba(236,72,153,0.62)", x - 9, y - 9, 18, 18);
              drawPx(ctx, "#fdf2f8", x - 3, y - 3, 6, 6);
            }
          }
        }
      }
      if (s.clone) {
        const cx = h.W - g.px;
        const cy = g.py;
        ctx.save();
        ctx.globalAlpha = 0.75 + Math.sin(tm * 12) * 0.1;
        ctx.translate(Math.round(cx), Math.round(cy));
        ctx.scale(-1, 1);
        h.drawPet(ctx, -20, -20, 40);
        ctx.globalCompositeOperation = "source-atop";
        ctx.fillStyle = "rgba(244,114,182,0.55)";
        ctx.fillRect(-22, -22, 44, 44);
        ctx.restore();
        for (let y = h.WALL; y < h.H - h.WALL; y += 8) {
          drawPx(ctx, "rgba(244,114,182,0.45)", h.W / 2 - 1, y, 2, 4);
        }
      }
      break;
    }
    case 8: {
      for (const e of s.erupts) {
        if (e.warn > 0) continue;
        const k = e.active / 0.3;
        const gh = Math.round(46 * k);
        drawPx(ctx, PX_O, e.x - 12, e.y - gh - 2, 24, gh + 10);
        drawPx(ctx, "#dc2626", e.x - 10, e.y - gh, 20, gh + 6);
        drawPx(ctx, "#f97316", e.x - 7, e.y - gh + 2, 14, gh + 4);
        drawPx(ctx, "#fde047", e.x - 3, e.y - Math.round(gh * 0.8), 6, Math.round(gh * 0.8) + 4);
        drawPx(ctx, "#fef9c3", e.x - 8, e.y - gh - 6, 4, 4);
        drawPx(ctx, "#fef9c3", e.x + 5, e.y - gh - 4, 4, 4);
      }
      break;
    }
    case 9: {
      if (spr) {
        for (const ho of s.holos) {
          if (!ho.alive) continue;
          const hp = holoPos(h, ho);
          ctx.save();
          const glitch = Math.sin(tm * 23 + ho.ox) > 0.86;
          ctx.globalAlpha = glitch ? 0.45 : 0.92;
          ctx.translate(Math.round(hp.x + (glitch ? 3 : 0)), Math.round(hp.y));
          ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
          ctx.restore();
        }
      }
      for (const f of s.fakeShots) {
        ctx.globalAlpha = 0.65 + Math.sin(tm * 30 + f.x) * 0.3;
        ctx.drawImage(pxSpr.fakeOrb, Math.round(f.x - pxSpr.fakeOrb.width / 2), Math.round(f.y - pxSpr.fakeOrb.height / 2));
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 10: {
      if (s.rewindT > 0) {
        const pp = (() => {
          const target = g.elapsedMs - 3000;
          for (let i = s.hist.length - 1; i >= 0; i--) if (s.hist[i].t <= target) return s.hist[i];
          return s.hist[0] ?? { x: g.px, y: g.py };
        })();
        ctx.save();
        ctx.globalAlpha = 0.45 + Math.sin(tm * 10) * 0.15;
        ctx.translate(Math.round(pp.x), Math.round(pp.y));
        h.drawPet(ctx, -20, -20, 40);
        ctx.globalCompositeOperation = "source-atop";
        ctx.fillStyle = "rgba(253,224,71,0.6)";
        ctx.fillRect(-22, -22, 44, 44);
        ctx.restore();
        const dx = pp.x - g.px;
        const dy = pp.y - g.py;
        const steps = Math.max(4, Math.floor(Math.hypot(dx, dy) / 10));
        for (let i = 1; i < steps; i++) {
          drawPx(ctx, "rgba(253,224,71,0.6)", g.px + (dx * i) / steps - 1, g.py + (dy * i) / steps - 1, 3, 3);
        }
        ctx.fillStyle = "#fde047";
        ctx.font = "bold 12px monospace";
        ctx.textAlign = "center";
        ctx.fillText(`${Math.ceil(s.rewindT)}`, pp.x, pp.y - 26);
      }
      break;
    }
  }
  ctx.restore();
}

/** Bildschirm-Ebene (Dunkelheit, Staub, Starr-Blick, Schwerkraft-Pfeil) — vor den Schadenszahlen */
export function drawSigOverlay(ctx: CanvasRenderingContext2D, h: SigHost): void {
  const g = h.g;
  const s = h.s;
  const tm = g.elapsedMs / 1000;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  const vision = (alpha: number, r: number, col: string) => {
    const grad = ctx.createRadialGradient(g.px, g.py, r * 0.55, g.px, g.py, r);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, col.replace("A", String(alpha)));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(g.px, g.py, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = col.replace("A", String(alpha));
    ctx.beginPath();
    ctx.rect(0, 0, h.W, h.H);
    ctx.arc(g.px, g.py, r - 0.5, 0, Math.PI * 2, true);
    ctx.fill("evenodd");
  };
  if (g.skin === 1 && s.dustLeft > 0) {
    const fade = Math.min(1, s.dustLeft / 0.6, (s.mechTotal - s.dustLeft) / 0.6);
    vision(0.9 * fade, 118, "rgba(87,83,78,A)");
    ctx.fillStyle = "rgba(214,211,209,0.25)";
    for (let k = 0; k < 40; k++) ctx.fillRect(Math.round((k * 97 + tm * 60) % h.W), Math.round((k * 53 + tm * 25 * (k % 3)) % h.H), 3, 3);
  }
  if (g.skin === 3 && s.mech > 0) {
    const fade = Math.min(1, (s.mechTotal - s.mech) / 0.5, s.mech / 0.5);
    vision(0.93 * fade, 112, "rgba(3,2,10,A)");
    if (s.revealT > 0) {
      const rg = ctx.createRadialGradient(g.bx, g.by, 2, g.bx, g.by, 46);
      rg.addColorStop(0, `rgba(254,240,138,${s.revealT * 2})`);
      rg.addColorStop(1, "rgba(254,240,138,0)");
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(g.bx, g.by, 46, 0, Math.PI * 2);
      ctx.fill();
    }
    // 16-Bit Pixel-Laser-Zielstrahl + Fadenkreuz
    const locked = s.aimLock > 0;
    const dx = s.aimX - g.bx;
    const dy = s.aimY - g.by;
    const steps = Math.max(4, Math.floor(Math.hypot(dx, dy) / 8));
    const lcol = locked ? "rgba(248,113,113,0.95)" : "rgba(239,68,68,0.4)";
    for (let i = 1; i < steps; i++) {
      if (!locked && i % 2 === 1) continue;
      drawPx(ctx, lcol, g.bx + (dx * i) / steps - 1, g.by + (dy * i) / steps - 1, locked ? 3 : 2, locked ? 3 : 2);
    }
    const sz = locked ? 8 : 6;
    drawPx(ctx, PX_O, s.aimX - sz, s.aimY - 2, sz * 2, 4);
    drawPx(ctx, PX_O, s.aimX - 2, s.aimY - sz, 4, sz * 2);
    drawPx(ctx, locked ? "#fca5a5" : "#ef4444", s.aimX - sz + 1, s.aimY - 1, sz * 2 - 2, 2);
    drawPx(ctx, locked ? "#fca5a5" : "#ef4444", s.aimX - 1, s.aimY - sz + 1, 2, sz * 2 - 2);
  }
  if (g.skin === 6 && s.frost > 0.3) {
    const a = (s.frost - 0.3) * 0.7;
    const fg = ctx.createRadialGradient(h.W / 2, h.H / 2, h.H * 0.35, h.W / 2, h.H / 2, h.W * 0.62);
    fg.addColorStop(0, "rgba(186,230,253,0)");
    fg.addColorStop(1, `rgba(186,230,253,${a})`);
    ctx.fillStyle = fg;
    ctx.fillRect(0, 0, h.W, h.H);
  }
  if (g.skin === 2 && s.invert > 0) {
    const pulse = 0.12 + 0.07 * Math.sin(tm * 8);
    ctx.fillStyle = `rgba(168,85,247,${pulse})`;
    ctx.fillRect(0, 0, h.W, h.H);
    // Pulsierender 16-Bit Lila-Rand um den Bildschirm als klares Verwirrtheits-Signal
    const bw = 6;
    const borderCol = Math.floor(tm * 8) % 2 === 0 ? "rgba(232,121,249,0.75)" : "rgba(253,224,71,0.7)";
    drawPx(ctx, borderCol, 0, 0, h.W, bw);
    drawPx(ctx, borderCol, 0, h.H - bw, h.W, bw);
    drawPx(ctx, borderCol, 0, 0, bw, h.H);
    drawPx(ctx, borderCol, h.W - bw, 0, bw, h.H);
  }
  if (g.skin === 11) {
    // 16-Bit Schwerkraft-Kompass oben in der Mitte
    if (s.gaze <= 0 && s.gazeWarn <= 0) {
      const cx = Math.round(h.W / 2);
      const cy = Math.round(h.WALL + 16);
      drawPx(ctx, PX_O, cx - 13, cy - 13, 26, 26);
      drawPx(ctx, "#2e1065", cx - 11, cy - 11, 22, 22);
      drawPx(ctx, "#6d28d9", cx - 9, cy - 9, 18, 18);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(s.gravAng);
      drawPx(ctx, "#f5d0fe", -7, -2, 10, 4);
      drawPx(ctx, "#ffffff", 1, -5, 3, 10);
      drawPx(ctx, "#ffffff", 4, -3, 3, 6);
      drawPx(ctx, "#ffffff", 7, -1, 2, 2);
      ctx.restore();
      for (let k = 0; k < 14; k++) {
        const x = (k * 53 + tm * 40 * Math.cos(s.gravAng) * 3 + 2000) % h.W;
        const y = (k * 31 + tm * 40 * Math.sin(s.gravAng) * 3 + 2000) % h.H;
        drawPx(ctx, "rgba(233,213,255,0.28)", x, y, 4, 2);
      }
    }
    if (s.gaze > 0 || s.gazeWarn > 0) {
      const open = s.gaze > 0 ? 1 : 1 - s.gazeWarn;
      if (s.gaze > 0) {
        ctx.fillStyle = "rgba(76,5,25,0.22)";
        ctx.fillRect(0, 0, h.W, h.H);
      }
      // 16-Bit gestuftes Kosmos-Auge oben in der Mitte
      const ex = Math.round(h.W / 2);
      const ey = Math.round(h.WALL + 30);
      const ry = Math.max(4, Math.round(4 + 14 * open));
      drawPx(ctx, PX_O, ex - 42, ey - Math.round(ry * 0.45), 84, Math.round(ry * 0.9));
      drawPx(ctx, PX_O, ex - 34, ey - Math.round(ry * 0.78), 68, Math.round(ry * 1.56));
      drawPx(ctx, PX_O, ex - 22, ey - ry, 44, ry * 2);
      drawPx(ctx, "#e9d5ff", ex - 38, ey - Math.round(ry * 0.35), 76, Math.round(ry * 0.7));
      drawPx(ctx, "#fdf4ff", ex - 30, ey - Math.round(ry * 0.65), 60, Math.round(ry * 1.3));
      drawPx(ctx, "#ffffff", ex - 18, ey - ry + 3, 36, Math.max(2, ry * 2 - 6));
      if (open > 0.3) {
        const a = Math.atan2(g.py - ey, g.px - ex);
        const ix = Math.round(ex + Math.cos(a) * 14);
        const iy = Math.round(ey + Math.sin(a) * 4);
        const ir = Math.max(4, Math.round(9 * open));
        const irisCol = s.gaze > 0 && s.gazeTick > 0.25 ? "#ef4444" : "#9333ea";
        drawPx(ctx, PX_O, ix - ir - 2, iy - ir - 2, (ir + 2) * 2, (ir + 2) * 2);
        drawPx(ctx, irisCol, ix - ir, iy - ir, ir * 2, ir * 2);
        drawPx(ctx, "#f5d0fe", ix - ir + 2, iy - ir + 2, 4, 4);
        const pr = Math.max(2, Math.round(4 * open));
        drawPx(ctx, PX_O, ix - Math.max(1, Math.round(pr * 0.6)), iy - pr, Math.max(2, Math.round(pr * 1.2)), pr * 2);
      }
    }
  }
  ctx.restore();
}

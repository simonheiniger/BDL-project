/* ============================================================================
 * BOSS-EIGENE MOBS — jeder der 12 Bosse hat einen exklusiven Mob-Typ mit eigener KI
 * und eigener Pixel-Optik (statt nur umgefaerbter Standard-Mobs).
 *
 *  0 Schleim-Klumpen  ziehen sich an & verschmelzen zu groesseren Klumpen
 *  1 Staubflusen      fliehen vor dem Pet & puffen Staub-Ringe
 *  2 OP-Schwester     wirft Spritzen im Bogen (Einschlag-Kreis)
 *  3 Fallensteller    legt Baerenfallen auf seinem Zickzack-Weg
 *  4 Blutegel         saugt sich am Pet fest (Dash schuettelt ihn ab)
 *  5 Gartenzwerg      steht still & schiesst, huepft weg wenn getroffen
 *  6 Rutsch-Pinguin   rutscht auf dem Bauch wie eine Billardkugel
 *  7 Kristall-Geode   zerplatzt beim Tod in gefaehrliche Splitter
 *  8 Glut-Wicht       waechst & explodiert, wenn man ihn nicht rechtzeitig toetet
 *  9 Laser-Drohne     spannt Laser zur naechsten Drohne
 * 10 Mumie            steht wieder auf — ausser man trampelt ihren Bandagen-Haufen platt
 * 11 Sternen-Strudel  zieht das Pet zu sich heran
 * ========================================================================== */
import { sfx } from "../sfx";

export type MobKind =
  | "merger"
  | "fluff"
  | "nurse"
  | "trapper"
  | "leech"
  | "gnome"
  | "penguin"
  | "geode"
  | "ember"
  | "linker"
  | "mummy"
  | "gravwell";

export const MOB_KIND_BY_SKIN: readonly MobKind[] = [
  "merger",
  "fluff",
  "nurse",
  "trapper",
  "leech",
  "gnome",
  "penguin",
  "geode",
  "ember",
  "linker",
  "mummy",
  "gravwell",
];

/** Teilmenge des Arena-Minions; ka-kd = freie Zustandswerte des jeweiligen Mob-Typs */
export type MobLike = {
  id: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  r: number;
  speed: number;
  color: string;
  hitFlash: number;
  elite?: boolean;
  kind?: MobKind;
  ka?: number;
  kb?: number;
  kc?: number;
  kd?: number;
  /** true = Tod ohne Beute/Kill (verschmolzen oder selbst explodiert) */
  noLoot?: boolean;
};

export type MobZone = {
  x: number;
  y: number;
  r: number;
  warnLeft: number;
  warnTotal: number;
  activeLeft: number;
  kind: "trap" | "med_gas";
  dmg: number;
};

export type MobBullet = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  dmg: number;
  fromBoss: true;
  style: "dust" | "syringe" | "grass_blade" | "crystal" | "star_orb";
  color: string;
  life: number;
};

export type MobHost = {
  W: number;
  H: number;
  WALL: number;
  g: { px: number; py: number; elapsedMs: number; dashLeft: number; minions: MobLike[] };
  damagePet: (n: number) => void;
  slowPet: (sec: number) => void;
  shoot: (b: MobBullet) => void;
  zone: (z: MobZone) => void;
  particles: (x: number, y: number, color: string, count: number, speed?: number, size?: number) => void;
  nova: (x: number, y: number, maxR: number, color: string, life: number) => void;
  addFloat: (x: number, y: number, text: string, color: string, big?: boolean) => void;
  t: (key: string) => string;
};

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Wuerfelt beim Spawn, ob der Mob der boss-eigene Typ wird, und passt Werte an */
export function initUniqueMob(m: MobLike, skin: number): void {
  const elite = !!m.elite;
  if (Math.random() > (elite ? 0.35 : 0.45)) return;
  const kind = MOB_KIND_BY_SKIN[skin];
  if (!kind) return;
  m.kind = kind;
  m.ka = 0;
  m.kb = rnd(0.5, 2);
  m.kc = 0;
  m.kd = 0;
  switch (kind) {
    case "merger":
      m.r = elite ? 15 : 11;
      m.speed *= 0.8;
      break;
    case "fluff":
      m.hp = m.maxHp = Math.round(m.maxHp * 0.7);
      m.speed *= 1.15;
      break;
    case "leech":
      m.speed *= 1.25;
      m.hp = m.maxHp = Math.round(m.maxHp * 0.8);
      break;
    case "gnome":
      m.ka = m.x;
      m.kb = m.y;
      m.kc = 1.2;
      break;
    case "penguin": {
      m.r = elite ? 15 : 11;
      m.ka = 0;
      m.kb = 0;
      m.kc = 0.5;
      break;
    }
    case "geode":
      m.hp = m.maxHp = Math.round(m.maxHp * 1.35);
      m.speed *= 0.7;
      m.r = elite ? 17 : 13;
      break;
    case "ember":
      m.kd = m.hp;
      break;
    case "linker":
      m.ka = Math.random() < 0.5 ? 1 : -1;
      break;
    case "mummy":
      m.speed *= 0.75;
      break;
    case "gravwell":
      m.speed *= 0.6;
      m.hp = m.maxHp = Math.round(m.maxHp * 1.15);
      break;
  }
}

/** Kein Standard-Kontaktschaden (Blutegel saugt selbst, Mumien-Haufen ist harmlos) */
export function mobNoContact(m: MobLike): boolean {
  return (m.kind === "leech" && (m.ka ?? 0) > 0) || (m.kind === "mummy" && (m.ka ?? 0) > 0);
}

function segDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

/** Laser-Drohnen-Paare: jede Drohne verbindet sich mit der naechsten Drohne mit hoeherer id */
export function linkerPairs(minions: MobLike[]): [MobLike, MobLike][] {
  const ls = minions.filter((m) => m.kind === "linker" && m.hp > 0);
  const pairs: [MobLike, MobLike][] = [];
  for (const a of ls) {
    let best: MobLike | null = null;
    let bd = 260;
    for (const b of ls) {
      if (b.id <= a.id) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    if (best) pairs.push([a, best]);
  }
  return pairs;
}

/** Bewegung & Faehigkeit des boss-eigenen Mobs (ersetzt die Standard-KI) */
export function updateUniqueMob(h: MobHost, m: MobLike, dt: number, spd: number, sepX: number, sepY: number): void {
  const g = h.g;
  const dx = g.px - m.x;
  const dy = g.py - m.y;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d;
  const uy = dy / d;
  const chase = (mult: number) => {
    m.x += (ux * spd * mult + sepX * 95) * dt;
    m.y += (uy * spd * mult + sepY * 95) * dt;
  };
  const clampIn = (pad = 16) => {
    m.x = Math.max(h.WALL + pad, Math.min(h.W - h.WALL - pad, m.x));
    m.y = Math.max(h.WALL + pad, Math.min(h.H - h.WALL - pad, m.y));
  };
  const inArena = m.x > h.WALL && m.x < h.W - h.WALL && m.y > h.WALL && m.y < h.H - h.WALL;

  switch (m.kind) {
    case "merger": {
      // Naechsten Klumpen suchen & zusammenfliessen
      let other: MobLike | null = null;
      let od = 150;
      for (const o of g.minions) {
        if (o === m || o.kind !== "merger" || o.hp <= 0 || o.noLoot) continue;
        const dd = Math.hypot(o.x - m.x, o.y - m.y);
        if (dd < od) {
          od = dd;
          other = o;
        }
      }
      if (other && m.r < 24) {
        m.x += ((other.x - m.x) / (od || 1)) * spd * 1.1 * dt;
        m.y += ((other.y - m.y) / (od || 1)) * spd * 1.1 * dt;
        if (od < m.r + other.r + 18 && m.id < other.id) {
          m.hp += other.hp;
          m.maxHp += other.maxHp;
          m.r = Math.min(24, m.r + 4);
          m.speed *= 0.88;
          other.hp = -1;
          other.noLoot = true;
          h.particles(m.x, m.y, "#86efac", 12, 90, 3);
          h.nova(m.x, m.y, 40, "#4ade80", 0.3);
          sfx.slimePop();
        }
      } else chase(1);
      break;
    }
    case "fluff": {
      if (d < 130) chase(-1.2);
      else if (d > 175) chase(0.9);
      else {
        m.x += ((-uy) * spd * 0.7 + sepX * 95) * dt;
        m.y += (ux * spd * 0.7 + sepY * 95) * dt;
      }
      m.kb = (m.kb ?? 2) - dt;
      if (m.kb <= 0 && d < 230 && inArena) {
        m.kb = 3.2;
        for (let k = 0; k < 4; k++) {
          const a = (Math.PI * 2 * k) / 4 + Math.random() * 0.4;
          h.shoot({ x: m.x, y: m.y, vx: Math.cos(a) * 95, vy: Math.sin(a) * 95, r: 6, dmg: 12, fromBoss: true, style: "dust", color: "#cbd5e1", life: 2.0 });
        }
        h.particles(m.x, m.y, "#e2e8f0", 8, 70, 3);
        sfx.dustShot();
      }
      break;
    }
    case "nurse": {
      if (d < 135) chase(-0.9);
      else if (d > 175) chase(0.85);
      else {
        m.x += ((-uy) * spd * 0.6 + sepX * 95) * dt;
        m.y += (ux * spd * 0.6 + sepY * 95) * dt;
      }
      m.kb = (m.kb ?? 2) - dt;
      if (m.kb <= 0 && inArena) {
        m.kb = 3.4;
        h.zone({ x: g.px, y: g.py, r: 28, warnLeft: 0.85, warnTotal: 0.85, activeLeft: 1.2, kind: "med_gas", dmg: 12 });
        h.shoot({ x: m.x, y: m.y, vx: ux * 150, vy: uy * 150, r: 5, dmg: 10, fromBoss: true, style: "syringe", color: "#e2e8f0", life: Math.min(1.4, d / 150) });
        sfx.syringeThrow();
      }
      break;
    }
    case "trapper": {
      const zig = Math.sin(g.elapsedMs * 0.004 + m.id) * 1.1;
      const a = Math.atan2(dy, dx) + zig;
      const mult = d < 90 ? -0.6 : 1;
      m.x += (Math.cos(a) * spd * mult + sepX * 95) * dt;
      m.y += (Math.sin(a) * spd * mult + sepY * 95) * dt;
      m.kb = (m.kb ?? 2.5) - dt;
      if (m.kb <= 0 && inArena) {
        m.kb = 4.2;
        h.zone({ x: m.x, y: m.y, r: 13, warnLeft: 0.45, warnTotal: 0.45, activeLeft: 5, kind: "trap", dmg: 16 });
      }
      break;
    }
    case "leech": {
      m.kc = Math.max(0, (m.kc ?? 0) - dt);
      if ((m.ka ?? 0) > 0) {
        // Festgesaugt: klebt am Pet, saugt & bremst
        if (g.dashLeft > 0) {
          m.ka = 0;
          m.kc = 1.4;
          m.x -= Math.cos(m.kb ?? 0) * 30;
          m.y -= Math.sin(m.kb ?? 0) * 30;
          h.particles(m.x, m.y, "#a855f7", 8, 90, 3);
          break;
        }
        m.x = g.px + Math.cos(m.kb ?? 0) * 14;
        m.y = g.py + Math.sin(m.kb ?? 0) * 12;
        h.slowPet(0.15);
        m.kd = (m.kd ?? 0) - dt;
        if (m.kd <= 0) {
          m.kd = 0.75;
          h.damagePet(6);
          m.hp = Math.min(m.maxHp, m.hp + 4);
        }
      } else if ((m.kc ?? 0) > 0) {
        // Abgeschuettelt: kurz benommen
      } else {
        chase(1);
        if (d < m.r + 14) {
          m.ka = 1;
          m.kb = Math.atan2(m.y - g.py, m.x - g.px);
          m.kd = 0.4;
          h.addFloat(g.px, g.py - 30, h.t("mob.leech"), "#c084fc", true);
          sfx.netSnap();
        }
      }
      break;
    }
    case "gnome": {
      if (m.hitFlash > 0.06 && (m.kd ?? 0) <= 0) {
        // Getroffen -> zu neuem Platz huepfen
        m.kd = 1;
        m.ka = rnd(h.WALL + 40, h.W - h.WALL - 40);
        m.kb = rnd(h.WALL + 40, h.H - h.WALL - 40);
      }
      const tx = m.ka ?? m.x;
      const ty = m.kb ?? m.y;
      const td = Math.hypot(tx - m.x, ty - m.y);
      if (td > 6) {
        const sp = (m.kd ?? 0) > 0 ? spd * 3.2 : spd;
        m.x += ((tx - m.x) / td) * sp * dt;
        m.y += ((ty - m.y) / td) * sp * dt;
        m.kc = 0.9;
      } else {
        m.kd = 0;
        m.kc = (m.kc ?? 1) - dt;
        if (m.kc <= 0 && inArena) {
          m.kc = 1.7;
          for (const off of [-0.22, 0, 0.22]) {
            const a = Math.atan2(dy, dx) + off;
            h.shoot({ x: m.x, y: m.y, vx: Math.cos(a) * 170, vy: Math.sin(a) * 170, r: 5.5, dmg: 12, fromBoss: true, style: "grass_blade", color: "#4ade80", life: 2.2 });
          }
          // Gelegentlich weiterziehen
          if (Math.random() < 0.3) {
            m.ka = Math.max(h.WALL + 40, Math.min(h.W - h.WALL - 40, g.px + rnd(-170, 170)));
            m.kb = Math.max(h.WALL + 40, Math.min(h.H - h.WALL - 40, g.py + rnd(-110, 110)));
          }
        }
      }
      break;
    }
    case "penguin": {
      m.kc = (m.kc ?? 0) - dt;
      if (!inArena) {
        chase(1.2);
        break;
      }
      if ((m.ka ?? 0) === 0 && (m.kb ?? 0) === 0) {
        if (m.kc <= 0) {
          const sp = spd * 2.8;
          m.ka = ux * sp;
          m.kb = uy * sp;
        }
        break;
      }
      m.x += (m.ka ?? 0) * dt;
      m.y += (m.kb ?? 0) * dt;
      let bounced = false;
      if (m.x < h.WALL + m.r || m.x > h.W - h.WALL - m.r) {
        m.ka = -(m.ka ?? 0);
        bounced = true;
      }
      if (m.y < h.WALL + m.r || m.y > h.H - h.WALL - m.r) {
        m.kb = -(m.kb ?? 0);
        bounced = true;
      }
      clampIn(m.r);
      if (bounced) {
        h.particles(m.x, m.y, "#e0f2fe", 5, 60, 2);
        m.kd = (m.kd ?? 0) + 1;
        // Nach 3 Banden kurz stoppen & neu zielen
        if ((m.kd ?? 0) >= 3) {
          m.kd = 0;
          m.ka = 0;
          m.kb = 0;
          m.kc = 0.7;
        }
      }
      break;
    }
    case "geode":
      chase(1);
      break;
    case "ember": {
      chase(1);
      // Treffer kuehlen ihn ab
      if (m.hp < (m.kd ?? m.hp)) m.kc = Math.max(0, (m.kc ?? 0) - 0.12);
      m.kd = m.hp;
      m.kc = Math.min(1, (m.kc ?? 0) + dt / 7);
      if ((m.kc ?? 0) >= 1) {
        h.nova(m.x, m.y, 75, "#f97316", 0.4);
        h.particles(m.x, m.y, "#fb923c", 20, 160, 4);
        if (d < 75) h.damagePet(22);
        h.addFloat(m.x, m.y - 20, h.t("float.boom"), "#fb923c", true);
        sfx.slimeSlam();
        m.hp = -1;
        m.noLoot = true;
      }
      break;
    }
    case "linker": {
      const dir = m.ka ?? 1;
      if (d > 165) chase(1);
      else if (d < 115) chase(-0.8);
      else {
        m.x += ((-uy) * dir * spd * 1.1 + sepX * 95) * dt;
        m.y += (ux * dir * spd * 1.1 + sepY * 95) * dt;
      }
      break;
    }
    case "mummy": {
      if ((m.ka ?? 0) > 0) {
        // Bandagen-Haufen: unverwundbar, steht nach Ablauf wieder auf — ausser das Pet trampelt darueber
        m.ka = (m.ka ?? 0) - dt;
        m.hp = Math.max(m.hp, m.maxHp * 0.6);
        if (d < m.r + 14) {
          m.ka = 0;
          m.hp = -1;
          m.kd = 2;
          h.particles(m.x, m.y, "#fef3c7", 14, 100, 3);
          sfx.chop();
        } else if ((m.ka ?? 0) <= 0) {
          m.ka = 0;
          h.particles(m.x, m.y, "#fde047", 10, 90, 3);
          h.addFloat(m.x, m.y - 20, h.t("mob.mummyRise"), "#fde047");
          sfx.teleport();
        }
        break;
      }
      chase(1);
      break;
    }
    case "gravwell": {
      if (d > 120) chase(1);
      else {
        m.x += sepX * 95 * dt;
        m.y += sepY * 95 * dt;
      }
      if (d < 160 && g.dashLeft <= 0 && inArena) {
        const pull = 46 * (1 - d / 160);
        g.px -= ux * pull * dt;
        g.py -= uy * pull * dt;
      }
      m.kb = (m.kb ?? 2) - dt;
      if (m.kb <= 0 && inArena) {
        m.kb = 3;
        h.shoot({ x: m.x, y: m.y, vx: ux * 120, vy: uy * 120, r: 6, dmg: 12, fromBoss: true, style: "star_orb", color: "#e879f9", life: 2.6 });
      }
      break;
    }
  }
}

/** Laser-Drohnen-Strahlen schaden dem Pet (einmal pro Frame aufrufen) */
export function updateMobLinks(h: MobHost): void {
  if (h.g.dashLeft > 0) return;
  for (const [a, b] of linkerPairs(h.g.minions)) {
    if (segDist(h.g.px, h.g.py, a.x, a.y, b.x, b.y) < 7) {
      h.damagePet(12);
      return;
    }
  }
}

/**
 * Vor dem Tod aufrufen. true = Mob bleibt am Leben (Mumie wird zum Haufen).
 * Sonst werden Todes-Effekte ausgeloest (z.B. Geoden-Splitter).
 */
export function uniqueMobDeath(h: MobHost, m: MobLike): boolean {
  if (m.kind === "mummy" && (m.kd ?? 0) === 0) {
    m.kd = 1;
    m.ka = 2.6;
    m.hp = m.maxHp * 0.6;
    h.particles(m.x, m.y, "#fef3c7", 10, 70, 3);
    return true;
  }
  if (m.kind === "geode" && !m.noLoot) {
    const n = m.elite ? 8 : 6;
    for (let k = 0; k < n; k++) {
      const a = (Math.PI * 2 * k) / n + Math.random() * 0.3;
      h.shoot({ x: m.x, y: m.y, vx: Math.cos(a) * 140, vy: Math.sin(a) * 140, r: 5.5, dmg: 13, fromBoss: true, style: "crystal", color: "#f9a8d4", life: 1.6 });
    }
    h.nova(m.x, m.y, 40, "#f472b6", 0.3);
  }
  return false;
}

/* ---------------------------------------------------------------------------
 * ZEICHNEN — 16-Bit Pixel-Art Sprites (vor-gerendert auf Offscreen-Canvas,
 * passend zum Gothic-16-Bit-Stil der Bosse in VampireBossSprites.ts)
 * ------------------------------------------------------------------------- */

const O = "#090714";

function renderMobSprite(
  rows: readonly string[],
  pal: Record<string, string>,
  scale = 2,
  tint?: string,
): HTMLCanvasElement {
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
      g.fillStyle = tint ?? col;
      g.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  return c;
}

type MobFrameSet = {
  f1: HTMLCanvasElement;
  f2: HTMLCanvasElement;
  flash: HTMLCanvasElement;
  alt1?: HTMLCanvasElement;
  alt2?: HTMLCanvasElement;
  altFlash?: HTMLCanvasElement;
  alt3?: HTMLCanvasElement;
};

// 0: Schleim-Klumpen (12x10, 16-Bit Glanz-Schleim wie Boss 0)
const MERGER_PAL: Record<string, string> = {
  ".": "",
  k: O,
  d: "#14532d",
  g: "#16a34a",
  l: "#4ade80",
  h: "#dcfce7",
  r: "#ef4444",
  w: "#ffffff",
};
const MERGER_F1 = [
  "...kkkkkk...",
  "..kggllggk..",
  ".kgllhhllgk.",
  ".kglhllllgk.",
  "kglkklggkklk",
  "kglkrlggkrlk",
  "kggllggggggk",
  "kdggggggggdk",
  ".kdddggdddk.",
  "..kkkkkkkk..",
];
const MERGER_F2 = [
  "............",
  "..kkkkkkkk..",
  ".kggllhhggk.",
  "kggllllllggk",
  "kglkklggkklk",
  "kglkrlggkrlk",
  "kggggggggggk",
  "kddggggggddk",
  ".kddddddddk.",
  "..kkkkkkkk..",
];

// 1: Staubfluse (12x11, zottelige 16-Bit Staubkugel mit gluehenden Augen)
const FLUFF_PAL: Record<string, string> = {
  ".": "",
  k: O,
  d: "#334155",
  m: "#64748b",
  s: "#94a3b8",
  l: "#cbd5e1",
  w: "#f1f5f9",
  r: "#ef4444",
  y: "#fde047",
};
const FLUFF_F1 = [
  "..k..kk..k..",
  ".kskkllkksk.",
  ".kssllllssk.",
  "kssllwwllssk",
  "ksmkkrkkrksk",
  "ksmkrykryksk",
  "ksmssmmssmsk",
  "kddmssssmddk",
  ".kddmmmmddk.",
  ".kdk.kk.kdk.",
  "..k......k..",
];
const FLUFF_F2 = [
  ".k...kk...k.",
  "..kkllllkk..",
  ".kssllllssk.",
  "kssllwwllssk",
  "ksmkkrkkrksk",
  "ksmkrykryksk",
  "ksmssmmssmsk",
  "kddmssssmddk",
  ".kddmmmmddk.",
  "..kk.kk.kk..",
  "............",
];

// 2: OP-Schwester (14x14, 16-Bit Grusel-Schwester mit Haube, rotem Kreuz & Spritze)
const NURSE_PAL: Record<string, string> = {
  ".": "",
  k: O,
  w: "#f8fafc",
  s: "#cbd5e1",
  t: "#0d9488",
  m: "#2dd4bf",
  c: "#38bdf8",
  p: "#fde68a",
  o: "#d97706",
  r: "#ef4444",
};
const NURSE_F1 = [
  "...kkkkkkkk...",
  "..kwwwrrwwwk..",
  "..kwwrrrrwwk..",
  "..kssssssssk..",
  "...kppppppk...",
  "...kpckkcpk...",
  "...kppppppk...",
  "..kkttttttkk..",
  ".kwwkwwwwkwwk.",
  ".kwwkwrrwkwwkc",
  ".ksskwrrwkccck",
  "..kkwwwwwwkkk.",
  "...ksskkssk...",
  "...kkk..kkk...",
];
const NURSE_F2 = [
  "..............",
  "...kkkkkkkk...",
  "..kwwwrrwwwk..",
  "..kwwrrrrwwk..",
  "..kssssssssk..",
  "...kppppppk...",
  "...kpckkcpk...",
  "..kkttttttkk..",
  ".kwwkwwwwkwwkc",
  ".kwwkwrrwkccck",
  ".ksskwrrwkwwk.",
  "..kkwwwwwwkk..",
  "...kss..ssk...",
  "...kkk..kkk...",
];

// 3: Fallensteller (14x14, Kapuzen-Jaeger mit gluehenden Augen & Baerenfalle)
const TRAPPER_PAL: Record<string, string> = {
  ".": "",
  k: O,
  h: "#1e293b",
  d: "#451a03",
  b: "#78350f",
  l: "#b45309",
  a: "#f59e0b",
  r: "#ef4444",
  s: "#94a3b8",
  w: "#e2e8f0",
};
const TRAPPER_F1 = [
  "....kkkkkk....",
  "...kbbllbbk...",
  "..kbbbbbbbbk..",
  "..kbbhhhhbbk..",
  "..kbhrhhrhbk..",
  "..kbbhhhhbbk..",
  ".kkddddddddkk.",
  ".kbbllbbllbbk.",
  "kbbkllbbllkssk",
  "kddkbaaaabkskw",
  ".kkdbbbbbdkssk",
  "...kddkkddk...",
  "...kbb..bbk...",
  "...kkk..kkk...",
];
const TRAPPER_F2 = [
  "..............",
  "....kkkkkk....",
  "...kbbllbbk...",
  "..kbbbbbbbbk..",
  "..kbbhhhhbbk..",
  "..kbhrhhrhbk..",
  ".kkddddddddkk.",
  ".kbbllbbllbbk.",
  "kbbkllbbllkskw",
  "kddkbaaaabkssk",
  ".kkdbbbbbdkkk.",
  "...kdd..ddk...",
  "...kbb..bbk...",
  "...kkk..kkk...",
];

// 4: Blutegel (14x9, segmentierter Vampir-Egel + festgesaugte blutrote Variante)
const LEECH_PAL: Record<string, string> = {
  ".": "",
  k: O,
  d: "#581c87",
  p: "#9333ea",
  l: "#d8b4fe",
  m: "#e879f9",
  r: "#f43f5e",
  w: "#ffffff",
};
const LEECH_ATT_PAL: Record<string, string> = {
  ...LEECH_PAL,
  d: "#881337",
  p: "#e11d48",
  l: "#fda4af",
  m: "#fb7185",
};
const LEECH_F1 = [
  "....kkkkkk....",
  "..kkppllppkk..",
  ".kppllmmlpppk.",
  "kddppkppkppkrk",
  "kddppkppkppwrw",
  ".kddppppppkrk.",
  "..kkddddddkk..",
  "....kkkkkk....",
  "..............",
];
const LEECH_F2 = [
  "..............",
  "...kkkkkkkk...",
  ".kkppllmmppkk.",
  "kppllppppppkrk",
  "kddppkppkppwrw",
  "kddppkppkppkrk",
  ".kkddddddddkk.",
  "...kkkkkkkk...",
  "..............",
];

// 5: Gartenzwerg (12x15, klassischer 16-Bit RPG-Zwerg mit Zipfelmuetze & Bart)
const GNOME_PAL: Record<string, string> = {
  ".": "",
  k: O,
  r: "#dc2626",
  l: "#f87171",
  d: "#991b1b",
  p: "#fde68a",
  n: "#fb7185",
  w: "#f8fafc",
  s: "#cbd5e1",
  b: "#2563eb",
  c: "#60a5fa",
  y: "#facc15",
  t: "#78350f",
};
const GNOME_F1 = [
  ".....kk.....",
  "....krlk....",
  "...krrlk....",
  "...krrrlk...",
  "..krrrrrrk..",
  ".kddrrrrddk.",
  "..kppppppk..",
  "..kpkppkpk..",
  ".kwwpnnppwk.",
  ".kwwwwwwwwk.",
  ".kbbwyywbbk.",
  ".kbbcbbcbbk.",
  "..kbbbbbbk..",
  "..kttkkttk..",
  "..kkk..kkk..",
];
const GNOME_F2 = [
  "....kk......",
  "...krlk.....",
  "...krrlk....",
  "..krrrrlk...",
  "..krrrrrrk..",
  ".kddrrrrddk.",
  "..kppppppk..",
  "..kpkppkpk..",
  ".kwwpnnppwk.",
  ".kwwwwwwwwk.",
  ".kbbwyywbbk.",
  ".kbbcbbcbbk.",
  "..kbbkkbbk..",
  ".kttk..kttk.",
  ".kkk....kkk.",
];

// 6: Rutsch-Pinguin (stehend 12x13 + Bauchrutsch 15x9)
const PENGUIN_PAL: Record<string, string> = {
  ".": "",
  k: O,
  n: "#0f172a",
  b: "#1e293b",
  s: "#475569",
  c: "#7dd3fc",
  w: "#f8fafc",
  l: "#e2e8f0",
  o: "#f59e0b",
  y: "#fde047",
};
const PENGUIN_STAND_F1 = [
  "...kkkkkk...",
  "..kbbssbbk..",
  ".kbbbbbbbbk.",
  ".kbbwkwbbwk.",
  ".kbbbbbboyyk",
  ".kbbwwwwbok.",
  "kbsbwwwwbbsk",
  "kbsbwwwwbbsk",
  "kbbbwllwbbbk",
  ".kbbwwwwbbk.",
  "..kbbbbbbk..",
  "..kookkook..",
  "..kkk..kkk..",
];
const PENGUIN_STAND_F2 = [
  "............",
  "...kkkkkk...",
  "..kbbssbbk..",
  ".kbbbbbbbbk.",
  ".kbbwkwbbwk.",
  ".kbbbbbboyyk",
  "kbsbwwwwbok.",
  "kbsbwwwwbbsk",
  "kbbbwllwbbbk",
  ".kbbwwwwbbk.",
  "..kbbbbbbk..",
  ".kook..kook.",
  ".kkk....kkk.",
];
const PENGUIN_SLIDE_F1 = [
  ".....kkkkkkkk..",
  "...kkbbssssbbk.",
  "..kbbbbbbbbbbwk",
  "ckbbbbbbbbbbkoy",
  ".kbsbwwwwwwwkoy",
  "ckbbbwwwwwwwkk.",
  "..kbbwllllwwk..",
  "...kkkkkkkkk...",
  "...............",
];
const PENGUIN_SLIDE_F2 = [
  ".....kkkkkkkk..",
  "...kkbbssssbbk.",
  "ckbbbbbbbbbbbwk",
  "..kbbbbbbbbbkoy",
  "ckbsbwwwwwwwkoy",
  "..kbbwwwwwwwkk.",
  "...kbwllllwwk..",
  "....kkkkkkkk...",
  "...............",
];

// 7: Kristall-Geode (13x13, 3 Schadensstufen mit wachsenden leuchtenden Rissen)
const GEODE_PAL: Record<string, string> = {
  ".": "",
  k: O,
  d: "#292524",
  s: "#57534e",
  l: "#78716c",
  r: "#be185d",
  p: "#f472b6",
  m: "#fbcfe8",
  w: "#ffffff",
};
const GEODE_S1 = [
  "....kkkkk....",
  "..kksslllkk..",
  ".kssllssllsk.",
  ".kslssprsslk.",
  "ksssppmpssssk",
  "kdsrppwmprsdk",
  "kdsrrppprssdk",
  "kddsssrsssddk",
  "kdddsssssdddk",
  ".kddddssdddk.",
  ".kkddddddddk.",
  "..kkddddddkk.",
  "....kkkkkk...",
];
const GEODE_S2 = [
  "....kkkkk....",
  "..kksslllkk..",
  ".kssllpmllsk.",
  ".kslssprpmslk",
  "ksssppmprsssk",
  "kdsrppwmprsdk",
  "kdsrrpppmpsdk",
  "kddssprsssddk",
  "kdddsppssdddk",
  ".kddddpddddk.",
  ".kkddddddddk.",
  "..kkddddddkk.",
  "....kkkkkk...",
];
const GEODE_S3 = [
  "....kkkkk....",
  "..kksspmmkk..",
  ".kssmpprmlsk.",
  ".ksmppprpmslk",
  "ksspppmpprssk",
  "kdspppwmppsdk",
  "kdpmppppmppdk",
  "kddpmpppmpddk",
  "kdddmpppmdddk",
  ".kdddmpmdddk.",
  ".kkddddddddk.",
  "..kkddddddkk.",
  "....kkkkkk...",
];

// 8: Glut-Wicht (12x13, flackernder 16-Bit Feuer-Geist + kritische Weissglut-Stufe)
const EMBER_PAL: Record<string, string> = {
  ".": "",
  k: O,
  d: "#9a3412",
  r: "#ef4444",
  o: "#f97316",
  y: "#facc15",
  l: "#fef08a",
  w: "#ffffff",
};
const EMBER_HOT_PAL: Record<string, string> = {
  ...EMBER_PAL,
  d: "#ea580c",
  r: "#facc15",
  o: "#fef08a",
  y: "#ffffff",
  l: "#ffffff",
};
const EMBER_F1 = [
  ".....kk.....",
  "....koyk....",
  "...koryyk...",
  "..kooroyok..",
  ".koorlyyook.",
  ".korkwkwwrk.",
  "koorlwklwrok",
  "koorryyyrook",
  "kddoorrooddk",
  ".kddooooodk.",
  ".kkddddddkk.",
  "..kkkkkkkk..",
  "............",
];
const EMBER_F2 = [
  "....kk......",
  "...koyk.k...",
  "..koryykok..",
  "..kooroyok..",
  ".koorlyyook.",
  ".korkwkwwrk.",
  "koorlwklwrok",
  "koorryyyrook",
  "kddoorrooddk",
  ".kddooooodk.",
  "..kddddddk..",
  "...kkkkkk...",
  "............",
];

// 9: Laser-Drohne (14x11, 16-Bit Cyber-Drohne mit rotierenden Rotoren & Cyan-Kern)
const LINKER_PAL: Record<string, string> = {
  ".": "",
  k: O,
  d: "#0f172a",
  s: "#475569",
  l: "#94a3b8",
  t: "#0e7490",
  c: "#22d3ee",
  w: "#ecfeff",
  m: "#e879f9",
};
const LINKER_F1 = [
  "kkkk......kkkk",
  "kllk......kllk",
  "..kk..kk..kk..",
  "..kskkttkksk..",
  ".kddttccttddk.",
  "kddttcwwcttddk",
  "kddttccccmtddk",
  ".kddttttttddk.",
  "..kkddttddkk..",
  "....kkcckk....",
  "......kk......",
];
const LINKER_F2 = [
  ".kk........kk.",
  ".ksk......ksk.",
  "..kk..kk..kk..",
  "..kskkttkksk..",
  ".kddttccttddk.",
  "kddttcwwcttddk",
  "kddttmcccctddk",
  ".kddttttttddk.",
  "..kkddttddkk..",
  "....kkwwkk....",
  "......kk......",
];

// 10: Mumie (13x14 laufend + 14x7 Bandagen-Haufen)
const MUMMY_PAL: Record<string, string> = {
  ".": "",
  k: O,
  d: "#78716c",
  s: "#a8a29e",
  l: "#e7e5e4",
  w: "#fafaf9",
  b: "#1c1917",
  y: "#fde047",
  o: "#f59e0b",
};
const MUMMY_F1 = [
  "...kkkkkk....",
  "..kllwwllk...",
  ".klssllsslk..",
  ".klbbyybbk...",
  ".klbbbbbbk...",
  "..kssllssk...",
  ".kkllwwllkkkk",
  "kllssllssllwk",
  "kssllwwllsskk",
  ".kkssllssk...",
  "..kllssllk...",
  "..ksskkllk...",
  "..kll..ssk...",
  "..kkk..kkk...",
];
const MUMMY_F2 = [
  ".............",
  "...kkkkkk....",
  "..kllwwllk...",
  ".klssllsslk..",
  ".klbbyybbk...",
  "..kssllssk...",
  ".kkllwwllkkk.",
  "kllssllssllwk",
  "kssllwwllsskk",
  ".kkssllssk...",
  "..kllssllk...",
  "..kll..ssk...",
  "..kss..llk...",
  "..kkk..kkk...",
];
const MUMMY_PILE_F1 = [
  "....kkkkkk....",
  "..kkllwwllkk..",
  ".kllssllssllk.",
  "kssllbbbbllssk",
  "kllssllssllssk",
  "kddssssssssddk",
  ".kkkkkkkkkkkk.",
];
const MUMMY_PILE_F2 = [
  "....kkkkkk....",
  "..kkllwwllkk..",
  ".kllssllssllk.",
  "kssllbyybllssk",
  "kllssllssllssk",
  "kddssssssssddk",
  ".kkkkkkkkkkkk.",
];

// 11: Sternen-Strudel (13x13, rotierende 16-Bit Kosmos-Spirale mit Singularitaet)
const GRAV_PAL: Record<string, string> = {
  ".": "",
  k: O,
  i: "#4f46e5",
  p: "#9333ea",
  m: "#e879f9",
  c: "#38bdf8",
  y: "#fde047",
  w: "#ffffff",
};
const GRAV_F1 = [
  "....kkkkk....",
  "..kkmmppik...",
  ".kmmppiiick..",
  ".kmpkkppkkpk.",
  "kmpkppppkkmpk",
  "kipkpkkkpkmik",
  "kiikpkWkkpiik".replace("W", "w"),
  "kimkpkkkpkiik",
  "kmpkkppppkmpk",
  ".kpkkppkkpmk.",
  ".kciiiippmmk.",
  "..kippmmkk...",
  "....kkkkk....",
];
const GRAV_F2 = [
  "...kk...kk...",
  "..kcyk.kmpk..",
  ".kciipppmmpk.",
  ".kipkkppkkik.",
  "kmpkppkkppmpk",
  "kppkpkkkpkmik",
  "kppkpkYkkpppk".replace("Y", "y"),
  "kimkpkkkpkppk",
  "kmpkppkkppmpk",
  ".kikkppkkpik.",
  ".kpmmppiick..",
  "..kpmk.kyck..",
  "...kk...kk...",
];

const mobSpriteCache = new Map<MobKind, MobFrameSet>();

function getMobSprites(kind: MobKind): MobFrameSet {
  const hit = mobSpriteCache.get(kind);
  if (hit) return hit;

  let set: MobFrameSet;
  switch (kind) {
    case "merger":
      set = {
        f1: renderMobSprite(MERGER_F1, MERGER_PAL, 2),
        f2: renderMobSprite(MERGER_F2, MERGER_PAL, 2),
        flash: renderMobSprite(MERGER_F1, MERGER_PAL, 2, "#ffffff"),
      };
      break;
    case "fluff":
      set = {
        f1: renderMobSprite(FLUFF_F1, FLUFF_PAL, 2),
        f2: renderMobSprite(FLUFF_F2, FLUFF_PAL, 2),
        flash: renderMobSprite(FLUFF_F1, FLUFF_PAL, 2, "#ffffff"),
      };
      break;
    case "nurse":
      set = {
        f1: renderMobSprite(NURSE_F1, NURSE_PAL, 2),
        f2: renderMobSprite(NURSE_F2, NURSE_PAL, 2),
        flash: renderMobSprite(NURSE_F1, NURSE_PAL, 2, "#ffffff"),
      };
      break;
    case "trapper":
      set = {
        f1: renderMobSprite(TRAPPER_F1, TRAPPER_PAL, 2),
        f2: renderMobSprite(TRAPPER_F2, TRAPPER_PAL, 2),
        flash: renderMobSprite(TRAPPER_F1, TRAPPER_PAL, 2, "#ffffff"),
      };
      break;
    case "leech":
      set = {
        f1: renderMobSprite(LEECH_F1, LEECH_PAL, 2),
        f2: renderMobSprite(LEECH_F2, LEECH_PAL, 2),
        flash: renderMobSprite(LEECH_F1, LEECH_PAL, 2, "#ffffff"),
        alt1: renderMobSprite(LEECH_F1, LEECH_ATT_PAL, 2),
        alt2: renderMobSprite(LEECH_F2, LEECH_ATT_PAL, 2),
      };
      break;
    case "gnome":
      set = {
        f1: renderMobSprite(GNOME_F1, GNOME_PAL, 2),
        f2: renderMobSprite(GNOME_F2, GNOME_PAL, 2),
        flash: renderMobSprite(GNOME_F1, GNOME_PAL, 2, "#ffffff"),
      };
      break;
    case "penguin":
      set = {
        f1: renderMobSprite(PENGUIN_STAND_F1, PENGUIN_PAL, 2),
        f2: renderMobSprite(PENGUIN_STAND_F2, PENGUIN_PAL, 2),
        flash: renderMobSprite(PENGUIN_STAND_F1, PENGUIN_PAL, 2, "#ffffff"),
        alt1: renderMobSprite(PENGUIN_SLIDE_F1, PENGUIN_PAL, 2),
        alt2: renderMobSprite(PENGUIN_SLIDE_F2, PENGUIN_PAL, 2),
        altFlash: renderMobSprite(PENGUIN_SLIDE_F1, PENGUIN_PAL, 2, "#ffffff"),
      };
      break;
    case "geode":
      set = {
        f1: renderMobSprite(GEODE_S1, GEODE_PAL, 2),
        f2: renderMobSprite(GEODE_S2, GEODE_PAL, 2),
        alt3: renderMobSprite(GEODE_S3, GEODE_PAL, 2),
        flash: renderMobSprite(GEODE_S1, GEODE_PAL, 2, "#ffffff"),
      };
      break;
    case "ember":
      set = {
        f1: renderMobSprite(EMBER_F1, EMBER_PAL, 2),
        f2: renderMobSprite(EMBER_F2, EMBER_PAL, 2),
        flash: renderMobSprite(EMBER_F1, EMBER_PAL, 2, "#ffffff"),
        alt1: renderMobSprite(EMBER_F1, EMBER_HOT_PAL, 2),
        alt2: renderMobSprite(EMBER_F2, EMBER_HOT_PAL, 2),
      };
      break;
    case "linker":
      set = {
        f1: renderMobSprite(LINKER_F1, LINKER_PAL, 2),
        f2: renderMobSprite(LINKER_F2, LINKER_PAL, 2),
        flash: renderMobSprite(LINKER_F1, LINKER_PAL, 2, "#ffffff"),
      };
      break;
    case "mummy":
      set = {
        f1: renderMobSprite(MUMMY_F1, MUMMY_PAL, 2),
        f2: renderMobSprite(MUMMY_F2, MUMMY_PAL, 2),
        flash: renderMobSprite(MUMMY_F1, MUMMY_PAL, 2, "#ffffff"),
        alt1: renderMobSprite(MUMMY_PILE_F1, MUMMY_PAL, 2),
        alt2: renderMobSprite(MUMMY_PILE_F2, MUMMY_PAL, 2),
      };
      break;
    case "gravwell":
      set = {
        f1: renderMobSprite(GRAV_F1, GRAV_PAL, 2),
        f2: renderMobSprite(GRAV_F2, GRAV_PAL, 2),
        flash: renderMobSprite(GRAV_F1, GRAV_PAL, 2, "#ffffff"),
      };
      break;
  }
  mobSpriteCache.set(kind, set);
  return set;
}

function px(ctx: CanvasRenderingContext2D, col: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = col;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}

/** Pixeliger 16-Bit Laser-Strahl zwischen Drohnen (vor den Mobs zeichnen) */
export function drawMobLinks(ctx: CanvasRenderingContext2D, minions: MobLike[], tm: number): void {
  const pairs = linkerPairs(minions);
  if (!pairs.length) return;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  const tick = Math.floor(tm * 18);
  for (const [a, b] of pairs) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const steps = Math.max(4, Math.floor(dist / 6));
    const nx = -dy / dist;
    const ny = dx / dist;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const jit = i === 0 || i === steps ? 0 : (((i + tick) % 3) - 1) * 1.5;
      const x = Math.round(a.x + dx * u + nx * jit);
      const y = Math.round(a.y + dy * u + ny * jit);
      px(ctx, "rgba(14,116,144,0.55)", x - 3, y - 3, 6, 6);
      px(ctx, (i + tick) % 2 === 0 ? "#ecfeff" : "#22d3ee", x - 1, y - 1, 2, 2);
    }
  }
  ctx.restore();
}

/** Eigene 16-Bit Pixel-Optik des Mobs (ersetzt das Standard-Mob-Sprite) */
export function drawUniqueMob(ctx: CanvasRenderingContext2D, m: MobLike, tm: number, petX: number, petY: number): void {
  if (!m.kind) return;
  const set = getMobSprites(m.kind);
  const flash = m.hitFlash > 0;
  const s = m.elite ? 1.3 : 1;
  const face = petX < m.x ? -1 : 1;
  const f2 = Math.floor(tm * 5 + m.id) % 2 === 1;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(Math.round(m.x), Math.round(m.y));

  switch (m.kind) {
    case "merger": {
      const sc = (m.r / 11) * 1.05;
      const sq = 1 + Math.sin(tm * 8 + m.id) * 0.07;
      ctx.scale(sc * sq, sc / sq);
      const spr = flash ? set.flash : f2 ? set.f2 : set.f1;
      ctx.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2));
      break;
    }
    case "fluff": {
      const bobY = Math.round(Math.sin(tm * 7 + m.id) * 2);
      ctx.translate(0, bobY);
      ctx.scale(s * face, s);
      const spr = flash ? set.flash : f2 ? set.f2 : set.f1;
      ctx.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2));
      break;
    }
    case "nurse":
    case "trapper": {
      ctx.scale(s * face, s);
      const spr = flash ? set.flash : f2 ? set.f2 : set.f1;
      ctx.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2));
      break;
    }
    case "leech": {
      const att = (m.ka ?? 0) > 0;
      const pulse = att ? 1 + Math.sin(tm * 14) * 0.12 : 1;
      ctx.rotate(Math.sin(tm * 7 + m.id) * 0.22);
      ctx.scale(s * pulse * face, s * pulse);
      const spr = flash
        ? set.flash
        : att
          ? f2
            ? (set.alt2 ?? set.f2)
            : (set.alt1 ?? set.f1)
          : f2
            ? set.f2
            : set.f1;
      ctx.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2));
      break;
    }
    case "gnome": {
      const hop = (m.kd ?? 0) > 0 ? Math.round(-Math.abs(Math.sin(tm * 18)) * 7) : 0;
      ctx.translate(0, hop);
      ctx.scale(s * face, s);
      const spr = flash ? set.flash : f2 ? set.f2 : set.f1;
      ctx.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2) - 2);
      break;
    }
    case "penguin": {
      const vx = m.ka ?? 0;
      const vy = m.kb ?? 0;
      const sliding = vx !== 0 || vy !== 0;
      if (sliding) {
        const ang = Math.atan2(vy, vx);
        ctx.rotate(ang);
        ctx.scale(s, s);
        const spr = flash ? (set.altFlash ?? set.flash) : f2 ? (set.alt2 ?? set.f2) : (set.alt1 ?? set.f1);
        ctx.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2));
      } else {
        ctx.scale(s * face, s);
        const spr = flash ? set.flash : f2 ? set.f2 : set.f1;
        ctx.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2));
      }
      break;
    }
    case "geode": {
      const crack = 1 - m.hp / m.maxHp;
      const sc = (m.r / 13) * 1.1;
      ctx.scale(sc, sc);
      const spr = flash ? set.flash : crack > 0.62 ? (set.alt3 ?? set.f2) : crack > 0.3 ? set.f2 : set.f1;
      ctx.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2));
      break;
    }
    case "ember": {
      const k = m.kc ?? 0;
      const sc = (0.9 + k * 0.72) * s;
      const shake = k > 0.75 ? Math.round((Math.random() - 0.5) * 4) : 0;
      ctx.translate(shake, 0);
      // 16-Bit Pixel-Hitze-Funken bei hoher Ladung
      if (k > 0.35) {
        const rr = Math.round(14 * sc);
        for (let i = 0; i < 4; i++) {
          const a = tm * 6 + (i * Math.PI) / 2;
          px(ctx, k > 0.75 ? "#fef08a" : "#fb923c", Math.cos(a) * rr - 1, Math.sin(a) * rr - 1, 2, 2);
        }
      }
      ctx.save();
      ctx.scale(sc, sc);
      const hot = k > 0.72 && Math.floor(tm * 16) % 2 === 0;
      const spr = flash
        ? set.flash
        : hot
          ? f2
            ? (set.alt2 ?? set.f2)
            : (set.alt1 ?? set.f1)
          : f2
            ? set.f2
            : set.f1;
      ctx.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2));
      ctx.restore();
      // 16-Bit Pixel-Zuendschnur-Balken
      const barY = Math.round(-15 * sc - 5);
      px(ctx, O, -11, barY, 22, 5);
      px(ctx, "#1c1917", -10, barY + 1, 20, 3);
      px(ctx, k > 0.75 ? "#ef4444" : "#f97316", -10, barY + 1, Math.round(20 * k), 3);
      px(ctx, "#fde047", -10 + Math.max(0, Math.round(20 * k) - 2), barY + 1, 2, 2);
      break;
    }
    case "linker": {
      const bobY = Math.round(Math.sin(tm * 8 + m.id) * 2);
      ctx.translate(0, bobY);
      ctx.scale(s, s);
      const fastF2 = Math.floor(tm * 20 + m.id) % 2 === 1;
      const spr = flash ? set.flash : fastF2 ? set.f2 : set.f1;
      ctx.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2));
      break;
    }
    case "mummy": {
      if ((m.ka ?? 0) > 0) {
        const blink = Math.floor(tm * (5 + (2.6 - (m.ka ?? 0)) * 5)) % 2 === 1;
        const spr = blink ? (set.alt2 ?? set.alt1!) : set.alt1!;
        ctx.scale(s, s);
        ctx.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2) + 4);
        break;
      }
      ctx.scale(s * face, s);
      const spr = flash ? set.flash : f2 ? set.f2 : set.f1;
      ctx.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2));
      break;
    }
    case "gravwell": {
      ctx.scale(s, s);
      const spr = flash ? set.flash : f2 ? set.f2 : set.f1;
      ctx.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2));
      // Zug-Radius nur pixelig gestrichelt andeuten, wenn das Pet in Reichweite ist
      if (Math.hypot(petX - m.x, petY - m.y) < 200) {
        ctx.scale(1 / s, 1 / s);
        const dots = 24;
        for (let i = 0; i < dots; i++) {
          const a = (Math.PI * 2 * i) / dots + tm * 0.6;
          px(ctx, "rgba(192,132,252,0.35)", Math.cos(a) * 160 - 1, Math.sin(a) * 160 - 1, 2, 2);
        }
      }
      break;
    }
  }
  ctx.restore();
}

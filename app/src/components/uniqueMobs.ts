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
  if (Math.random() > (elite ? 0.4 : 0.55)) return;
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
        m.kb = 2.6;
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI * 2 * k) / 6 + Math.random() * 0.4;
          h.shoot({ x: m.x, y: m.y, vx: Math.cos(a) * 95, vy: Math.sin(a) * 95, r: 6, dmg: 12, fromBoss: true, style: "dust", color: "#cbd5e1", life: 2.2 });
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
        m.kb = 2.5;
        h.zone({ x: g.px, y: g.py, r: 30, warnLeft: 0.85, warnTotal: 0.85, activeLeft: 1.3, kind: "med_gas", dmg: 12 });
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
      m.kb = (m.kb ?? 2) - dt;
      if (m.kb <= 0 && inArena) {
        m.kb = 2.4;
        h.zone({ x: m.x, y: m.y, r: 16, warnLeft: 0.4, warnTotal: 0.4, activeLeft: 7, kind: "trap", dmg: 16 });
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
 * ZEICHNEN
 * ------------------------------------------------------------------------- */

const O = "#090714";

function px(ctx: CanvasRenderingContext2D, col: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = col;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}

function eyes(ctx: CanvasRenderingContext2D, x: number, y: number, gap: number, col = "#fff") {
  px(ctx, col, x - gap - 1.5, y - 1.5, 3, 3);
  px(ctx, col, x + gap - 1.5, y - 1.5, 3, 3);
  px(ctx, O, x - gap - 0.5, y - 0.5, 1.5, 1.5);
  px(ctx, O, x + gap - 0.5, y - 0.5, 1.5, 1.5);
}

/** Laser zwischen Drohnen (vor den Mobs zeichnen) */
export function drawMobLinks(ctx: CanvasRenderingContext2D, minions: MobLike[], tm: number): void {
  const pairs = linkerPairs(minions);
  if (!pairs.length) return;
  ctx.save();
  ctx.lineCap = "round";
  for (const [a, b] of pairs) {
    ctx.strokeStyle = "rgba(34,211,238,0.35)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.strokeStyle = Math.sin(tm * 30) > 0 ? "#ecfeff" : "#67e8f9";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}

/** Eigene Pixel-Optik des Mobs (ersetzt das Standard-Mob-Sprite) */
export function drawUniqueMob(ctx: CanvasRenderingContext2D, m: MobLike, tm: number, petX: number, petY: number): void {
  const flash = m.hitFlash > 0;
  const s = m.elite ? 1.3 : 1;
  const face = petX < m.x ? -1 : 1;
  ctx.save();
  ctx.translate(m.x, m.y);
  switch (m.kind) {
    case "merger": {
      const r = m.r;
      const w = 1 + Math.sin(tm * 8 + m.id) * 0.08;
      ctx.scale(w, 1 / w);
      ctx.fillStyle = O;
      ctx.beginPath();
      ctx.ellipse(0, 2, r + 2, r * 0.8 + 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = flash ? "#fff" : "#22c55e";
      ctx.beginPath();
      ctx.ellipse(0, 2, r, r * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
      px(ctx, "#86efac", -r * 0.5, -r * 0.35, r * 0.4, 3);
      eyes(ctx, 0, 0, r * 0.35);
      break;
    }
    case "fluff": {
      const r = 10 * s;
      ctx.fillStyle = O;
      for (let k = 0; k < 10; k++) {
        const a = (Math.PI * 2 * k) / 10 + tm * 2;
        ctx.fillRect(Math.cos(a) * r - 2, Math.sin(a) * r - 2, 4, 4);
      }
      ctx.fillStyle = flash ? "#fff" : "#94a3b8";
      ctx.beginPath();
      ctx.arc(0, 0, r - 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#cbd5e1";
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI * 2 * k) / 6 - tm * 3;
        ctx.fillRect(Math.cos(a) * (r - 4) - 1, Math.sin(a) * (r - 4) - 1, 2, 2);
      }
      eyes(ctx, 0, -1, 3.5);
      break;
    }
    case "nurse": {
      ctx.scale(s * face, s);
      px(ctx, O, -7, -14, 14, 28);
      px(ctx, flash ? "#fff" : "#f1f5f9", -6, -4, 12, 16);
      px(ctx, "#fcd5b5", -5, -12, 10, 8);
      px(ctx, "#f8fafc", -6, -15, 12, 4);
      px(ctx, "#ef4444", -1, -15, 2, 4);
      px(ctx, "#ef4444", -2, -14, 4, 2);
      px(ctx, "#ef4444", -1, 1, 2, 6);
      px(ctx, "#ef4444", -3, 3, 6, 2);
      px(ctx, O, -3, -9, 2, 2);
      px(ctx, O, 2, -9, 2, 2);
      // Spritze in der Hand
      px(ctx, "#e2e8f0", 6, -2, 8, 3);
      px(ctx, "#38bdf8", 7, -1, 5, 1);
      break;
    }
    case "trapper": {
      ctx.scale(s * face, s);
      px(ctx, O, -8, -13, 16, 26);
      px(ctx, flash ? "#fff" : "#78350f", -7, -12, 14, 12);
      px(ctx, "#a16207", -7, 0, 14, 12);
      px(ctx, "#1c1917", -5, -9, 10, 5);
      px(ctx, "#ef4444", -3, -8, 2, 2);
      px(ctx, "#ef4444", 2, -8, 2, 2);
      // Baerenfalle am Guertel
      px(ctx, "#9ca3af", 4, 2, 7, 2);
      px(ctx, "#9ca3af", 4, 2, 1, 5);
      px(ctx, "#9ca3af", 10, 2, 1, 5);
      break;
    }
    case "leech": {
      const att = (m.ka ?? 0) > 0;
      const pulse = att ? 1 + Math.sin(tm * 14) * 0.15 : 1;
      ctx.rotate(Math.sin(tm * 6 + m.id) * 0.3);
      ctx.scale(pulse * s, s);
      for (let k = 0; k < 4; k++) {
        const x = -9 + k * 5;
        const yy = Math.sin(tm * 10 + k) * 1.5;
        px(ctx, "#f0abfc", x - 1, yy - 5, 7, 10);
        px(ctx, flash ? "#fff" : att ? "#e11d48" : "#a21caf", x, yy - 4, 5, 8);
      }
      px(ctx, "#f9a8d4", 9, -2, 3, 4);
      px(ctx, "#a855f7", -8, -3, 12, 1);
      break;
    }
    case "gnome": {
      ctx.scale(s * face, s);
      const hop = (m.kd ?? 0) > 0 ? -Math.abs(Math.sin(tm * 18)) * 6 : 0;
      ctx.translate(0, hop);
      px(ctx, O, -7, -18, 14, 32);
      px(ctx, flash ? "#fff" : "#dc2626", -6, -17, 12, 3);
      px(ctx, flash ? "#fff" : "#dc2626", -4, -20, 8, 3);
      px(ctx, flash ? "#fff" : "#dc2626", -2, -23, 4, 3);
      px(ctx, "#fcd5b5", -5, -14, 10, 6);
      px(ctx, "#f8fafc", -6, -9, 12, 8);
      px(ctx, "#2563eb", -6, -1, 12, 10);
      px(ctx, "#92400e", -6, 9, 5, 4);
      px(ctx, "#92400e", 1, 9, 5, 4);
      px(ctx, O, -3, -12, 2, 2);
      px(ctx, O, 2, -12, 2, 2);
      px(ctx, "#f87171", -1, -10, 2, 2);
      break;
    }
    case "penguin": {
      const vx = m.ka ?? 0;
      const vy = m.kb ?? 0;
      const sliding = vx !== 0 || vy !== 0;
      if (sliding) ctx.rotate(Math.atan2(vy, vx));
      ctx.scale(s, s);
      if (sliding) {
        // Bauchrutsch-Pose
        px(ctx, O, -13, -7, 26, 14);
        px(ctx, flash ? "#fff" : "#1e293b", -12, -6, 24, 12);
        px(ctx, "#f8fafc", -9, -2, 18, 7);
        px(ctx, "#f59e0b", 12, -1, 4, 3);
        px(ctx, "#fff", 7, -4, 2, 2);
      } else {
        ctx.scale(face, 1);
        px(ctx, O, -8, -13, 16, 26);
        px(ctx, flash ? "#fff" : "#1e293b", -7, -12, 14, 24);
        px(ctx, "#f8fafc", -4, -6, 9, 15);
        px(ctx, "#f59e0b", 5, -7, 4, 3);
        px(ctx, "#fff", 1, -9, 2, 2);
        px(ctx, "#f59e0b", -5, 11, 4, 2);
        px(ctx, "#f59e0b", 1, 11, 4, 2);
      }
      break;
    }
    case "geode": {
      const r = m.r;
      const crack = 1 - m.hp / m.maxHp;
      ctx.fillStyle = O;
      ctx.beginPath();
      ctx.moveTo(-r - 2, 2);
      ctx.lineTo(-r * 0.5, -r - 2);
      ctx.lineTo(r * 0.6, -r - 1);
      ctx.lineTo(r + 2, r * 0.2);
      ctx.lineTo(r * 0.3, r + 2);
      ctx.lineTo(-r * 0.7, r);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = flash ? "#fff" : "#57534e";
      ctx.beginPath();
      ctx.moveTo(-r, 2);
      ctx.lineTo(-r * 0.5, -r);
      ctx.lineTo(r * 0.6, -r + 1);
      ctx.lineTo(r, r * 0.2);
      ctx.lineTo(r * 0.3, r);
      ctx.lineTo(-r * 0.7, r - 2);
      ctx.closePath();
      ctx.fill();
      // Leuchtende Kristall-Risse (mehr Risse bei weniger HP)
      ctx.strokeStyle = "#f9a8d4";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.4, -r * 0.6);
      ctx.lineTo(0, 0);
      ctx.lineTo(r * 0.5, r * 0.5);
      if (crack > 0.35) {
        ctx.moveTo(0, 0);
        ctx.lineTo(r * 0.6, -r * 0.4);
      }
      if (crack > 0.65) {
        ctx.moveTo(0, 0);
        ctx.lineTo(-r * 0.6, r * 0.5);
      }
      ctx.stroke();
      px(ctx, "#f472b6", -2, -2, 4, 4);
      break;
    }
    case "ember": {
      const k = m.kc ?? 0;
      const r = (9 + k * 9) * s;
      const shake = k > 0.75 ? (Math.random() - 0.5) * 3 : 0;
      ctx.translate(shake, 0);
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, r + 10);
      glow.addColorStop(0, `rgba(253,224,71,${0.35 + k * 0.4})`);
      glow.addColorStop(1, "rgba(249,115,22,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, r + 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = O;
      ctx.beginPath();
      ctx.arc(0, 0, r + 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = flash ? "#fff" : k > 0.75 && Math.sin(tm * 25) > 0 ? "#fef08a" : "#ea580c";
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      px(ctx, "#fde047", -r * 0.4, -r * 0.5, r * 0.4, 3);
      eyes(ctx, 0, 0, r * 0.35, "#fef9c3");
      // Zuendschnur-Anzeige
      px(ctx, O, -10, -r - 8, 20, 4);
      px(ctx, k > 0.75 ? "#ef4444" : "#fb923c", -9, -r - 7, 18 * k, 2);
      break;
    }
    case "linker": {
      ctx.scale(s, s);
      const spin = tm * 30;
      px(ctx, O, -10, -4, 20, 8);
      px(ctx, flash ? "#fff" : "#0e7490", -9, -3, 18, 6);
      px(ctx, "#22d3ee", -3, -2, 6, 4);
      px(ctx, "#ecfeff", -1, -1, 2, 2);
      for (const sx of [-10, 10]) {
        const w = Math.abs(Math.cos(spin)) * 7 + 1;
        px(ctx, "#94a3b8", sx - w / 2, -7, w, 2);
      }
      break;
    }
    case "mummy": {
      if ((m.ka ?? 0) > 0) {
        // Bandagen-Haufen mit Countdown-Glimmen
        px(ctx, O, -11, 2, 22, 9);
        px(ctx, "#e7e5e4", -10, 3, 20, 7);
        px(ctx, "#a8a29e", -8, 5, 16, 1);
        px(ctx, "#a8a29e", -6, 8, 12, 1);
        const blink = Math.sin(tm * (8 + (2.6 - (m.ka ?? 0)) * 6)) > 0;
        if (blink) {
          px(ctx, "#fde047", -4, 4, 2, 2);
          px(ctx, "#fde047", 2, 4, 2, 2);
        }
        break;
      }
      ctx.scale(s * face, s);
      const sway = Math.sin(tm * 4 + m.id) * 1.5;
      px(ctx, O, -8, -14, 16, 28);
      px(ctx, flash ? "#fff" : "#e7e5e4", -7, -13, 14, 26);
      for (let y = -11; y < 12; y += 4) px(ctx, "#a8a29e", -7, y, 14, 1);
      px(ctx, "#1c1917", -5, -9, 10, 3);
      px(ctx, "#fde047", -4, -9, 2, 2);
      px(ctx, "#fde047", 2, -9, 2, 2);
      // Ausgestreckte Arme
      px(ctx, "#e7e5e4", 6, -4 + sway, 8, 3);
      px(ctx, "#e7e5e4", 6, 1 - sway, 8, 3);
      break;
    }
    case "gravwell": {
      const r = 12 * s;
      ctx.rotate(tm * 3);
      for (let k = 0; k < 3; k++) {
        ctx.strokeStyle = k === 0 ? "#e879f9" : k === 1 ? "#a855f7" : "#6366f1";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, r - k * 3.5, k * 2.1, k * 2.1 + Math.PI * 1.3);
        ctx.stroke();
      }
      ctx.fillStyle = flash ? "#fff" : "#090714";
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      px(ctx, "#fef9c3", -1, -1, 2, 2);
      ctx.rotate(-tm * 3);
      // Zug-Radius nur andeuten, wenn das Pet in Reichweite ist
      if (Math.hypot(petX - m.x, petY - m.y) < 200) {
        ctx.strokeStyle = "rgba(192,132,252,0.22)";
        ctx.setLineDash([3, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, 160, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      break;
    }
  }
  ctx.restore();
}

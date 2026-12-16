import { useEffect, useRef, useState } from "react";
import { PixelIcon } from "./PixelIcons";
import { sfx } from "../sfx";
import {
  ARENA_UPGRADES,
  BOSSES,
  type ArenaFinishPayload,
  type UpgradeDef,
  type UpgradeId,
} from "../../api/_battle";

const W = 540;
const H = 340;
const WALL = 18;

type Bullet = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  dmg: number;
  fromBoss: boolean;
  color: string;
  life: number;
};

type Minion = {
  id: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  r: number;
  speed: number;
  color: string;
  shootCd: number;
  hitFlash: number;
};

type HazardZone = {
  x: number;
  y: number;
  r: number;
  warnLeft: number;
  warnTotal: number;
  activeLeft: number;
  kind: "puddle" | "pillar" | "ice";
  dmg: number;
  exploded?: boolean;
};

type LaserBeam = {
  angle: number;
  rotSpeed: number;
  warnLeft: number;
  activeLeft: number;
  double: boolean;
};

type Gem = {
  x: number;
  y: number;
  val: number;
  kind: "xp" | "gold" | "heart";
};

type FloatText = {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
};

type LightningFx = {
  points: { x: number; y: number }[];
  life: number;
};

type NovaFx = {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  life: number;
};

type DashGhost = { x: number; y: number; life: number };

type HudSnapshot = {
  petHp: number;
  petMaxHp: number;
  shields: number;
  bossHp: number;
  bossMaxHp: number;
  enraged: boolean;
  level: number;
  xp: number;
  xpNext: number;
  ultPct: number;
  dashReadyPct: number;
  elapsedSec: number;
  upgrades: Partial<Record<UpgradeId, number>>;
};

export function VampireBossArena({
  difficulty,
  petName,
  petImage,
  petStats,
  petMaxHp,
  bossMaxHp,
  equipCount,
  onFinish,
}: {
  difficulty: 0 | 1 | 2;
  petName: string;
  petImage?: string;
  petStats: [number, number, number, number];
  petMaxHp: number;
  bossMaxHp: number;
  equipCount: number;
  onFinish: (payload: ArenaFinishPayload) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const petImgRef = useRef<HTMLImageElement | null>(null);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const [levelChoices, setLevelChoices] = useState<UpgradeDef[] | null>(null);
  const [hud, setHud] = useState<HudSnapshot>({
    petHp: petMaxHp,
    petMaxHp,
    shields: equipCount >= 3 ? 1 : 0,
    bossHp: bossMaxHp,
    bossMaxHp,
    enraged: false,
    level: 1,
    xp: 0,
    xpNext: 45,
    ultPct: 0,
    dashReadyPct: 100,
    elapsedSec: 0,
    upgrades: {},
  });

  // Mutable live game state inside ref for crisp 60fps without React lag
  const gRef = useRef<{
    paused: boolean;
    ended: boolean;
    elapsedMs: number;
    // Player
    px: number;
    py: number;
    pHp: number;
    pMaxHp: number;
    shields: number;
    invuln: number;
    dashLeft: number;
    dashCd: number;
    dashMaxCd: number;
    dashDx: number;
    dashDy: number;
    ult: number;
    fireCd: number;
    orbitAngle: number;
    lightningCd: number;
    novaCd: number;
    // Upgrades & Arena Level
    level: number;
    xp: number;
    xpNext: number;
    upgrades: Partial<Record<UpgradeId, number>>;
    upgradesPicked: UpgradeId[];
    // Boss
    bx: number;
    by: number;
    bVx: number;
    bVy: number;
    bHp: number;
    bMaxHp: number;
    bR: number;
    enraged: boolean;
    bHitFlash: number;
    bAttackCd: number;
    bPatternIdx: number;
    bChargeWarn: number;
    bChargeLeft: number;
    bChargeTx: number;
    bChargeTy: number;
    // Entities
    bullets: Bullet[];
    minions: Minion[];
    zones: HazardZone[];
    lasers: LaserBeam[];
    gems: Gem[];
    floats: FloatText[];
    lightnings: LightningFx[];
    novas: NovaFx[];
    ghosts: DashGhost[];
    // Counters
    dmgDealt: number;
    kills: number;
    nextId: number;
    shake: number;
    // Input
    keys: Set<string>;
    pointerActive: boolean;
    pointerX: number;
    pointerY: number;
    wantDash: boolean;
    wantUlt: boolean;
  } | null>(null);

  // Pet-Sprite laden
  useEffect(() => {
    if (!petImage) {
      petImgRef.current = null;
      return;
    }
    const img = new Image();
    img.src = petImage;
    img.onload = () => {
      petImgRef.current = img;
    };
  }, [petImage]);

  const boss = BOSSES[difficulty];

  // Spiel initialisieren & 60fps Loop starten
  useEffect(() => {
    const [str, agi, intel] = petStats;
    const baseDashCd = Math.max(1.3, 2.5 - agi * 0.008);

    const g = {
      paused: false,
      ended: false,
      elapsedMs: 0,
      px: W * 0.25,
      py: H * 0.5,
      pHp: petMaxHp,
      pMaxHp: petMaxHp,
      shields: equipCount >= 3 ? 1 : 0,
      invuln: 0.8,
      dashLeft: 0,
      dashCd: 0,
      dashMaxCd: baseDashCd,
      dashDx: 1,
      dashDy: 0,
      ult: 20,
      fireCd: 0.25,
      orbitAngle: 0,
      lightningCd: 2.2,
      novaCd: 3.0,
      level: 1,
      xp: 0,
      xpNext: 45,
      upgrades: {} as Partial<Record<UpgradeId, number>>,
      upgradesPicked: [] as UpgradeId[],
      bx: W * 0.74,
      by: H * 0.5,
      bVx: 0,
      bVy: 0,
      bHp: bossMaxHp,
      bMaxHp: bossMaxHp,
      bR: difficulty === 0 ? 28 : difficulty === 1 ? 31 : 34,
      enraged: false,
      bHitFlash: 0,
      bAttackCd: 1.4,
      bPatternIdx: 0,
      bChargeWarn: 0,
      bChargeLeft: 0,
      bChargeTx: 0,
      bChargeTy: 0,
      bullets: [] as Bullet[],
      minions: [] as Minion[],
      zones: [] as HazardZone[],
      lasers: [] as LaserBeam[],
      gems: [] as Gem[],
      floats: [] as FloatText[],
      lightnings: [] as LightningFx[],
      novas: [] as NovaFx[],
      ghosts: [] as DashGhost[],
      dmgDealt: 0,
      kills: 0,
      nextId: 1,
      shake: 0,
      keys: new Set<string>(),
      pointerActive: false,
      pointerX: W * 0.25,
      pointerY: H * 0.5,
      wantDash: false,
      wantUlt: false,
    };
    gRef.current = g;

    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d", " "].includes(k)) {
        e.preventDefault();
      }
      g.keys.add(k);
      if (k === " ") g.wantDash = true;
      if (k === "e" || k === "q" || k === "shift") g.wantUlt = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      g.keys.delete(e.key.toLowerCase());
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    function addFloat(x: number, y: number, text: string, color: string) {
      g.floats.push({ x, y, text, color, life: 0.65 });
    }

    function damageBoss(amount: number, color = "#fde047") {
      if (g.ended || g.bHp <= 0) return;
      const dmg = Math.max(1, Math.round(amount));
      g.bHp = Math.max(0, g.bHp - dmg);
      g.dmgDealt += dmg;
      g.bHitFlash = 0.09;
      g.ult = Math.min(100, g.ult + Math.min(2.8, dmg * 0.045));
      if (Math.random() < 0.55) {
        addFloat(g.bx + (Math.random() - 0.5) * 28, g.by - g.bR, `-${dmg}`, color);
      }
      // Drop XP gems periodically when boss loses HP!
      if (Math.random() < 0.22) {
        const ang = Math.random() * Math.PI * 2;
        g.gems.push({
          x: Math.max(WALL + 14, Math.min(W - WALL - 14, g.bx + Math.cos(ang) * (g.bR + 18))),
          y: Math.max(WALL + 14, Math.min(H - WALL - 14, g.by + Math.sin(ang) * (g.bR + 18))),
          val: 10,
          kind: "xp",
        });
      }
      if (!g.enraged && g.bHp > 0 && g.bHp <= g.bMaxHp * 0.5) {
        g.enraged = true;
        g.shake = 0.35;
        sfx.miss();
        addFloat(g.bx, g.by - g.bR - 14, "WUT-PHASE!", "#f87171");
        g.novas.push({ x: g.bx, y: g.by, r: 10, maxR: 130, color: "#ef4444", life: 0.4 });
      }
      if (g.bHp <= 0 && !g.ended) {
        g.ended = true;
        sfx.win();
        onFinishRef.current({
          won: true,
          elapsedMs: Math.round(g.elapsedMs),
          petHpLeft: Math.round(g.pHp),
          bossHpLeft: 0,
          levelReached: g.level,
          upgradesPicked: [...g.upgradesPicked],
          dmgDealt: g.dmgDealt,
          kills: g.kills,
        });
      }
    }

    function damagePet(amount: number) {
      if (g.ended || g.invuln > 0 || g.dashLeft > 0) return;
      if (g.shields > 0) {
        g.shields--;
        g.invuln = 0.65;
        g.shake = 0.18;
        sfx.tap();
        addFloat(g.px, g.py - 20, "SCHILD!", "#38bdf8");
        return;
      }
      const dmg = Math.max(4, Math.round(amount));
      g.pHp = Math.max(0, g.pHp - dmg);
      g.invuln = 0.6;
      g.shake = 0.25;
      sfx.miss();
      addFloat(g.px, g.py - 20, `-${dmg}`, "#f87171");
      if (g.pHp <= 0 && !g.ended) {
        g.ended = true;
        onFinishRef.current({
          won: false,
          elapsedMs: Math.round(g.elapsedMs),
          petHpLeft: 0,
          bossHpLeft: Math.round(g.bHp),
          levelReached: g.level,
          upgradesPicked: [...g.upgradesPicked],
          dmgDealt: g.dmgDealt,
          kills: g.kills,
        });
      }
    }

    function triggerLevelUp() {
      g.level++;
      g.xp -= g.xpNext;
      g.xpNext = Math.round(g.xpNext * 1.45 + 15);
      const pool = ARENA_UPGRADES.filter((u) => (g.upgrades[u.id] ?? 0) < u.maxStacks);
      if (pool.length === 0) return;
      // 3 zufaellige Upgrades ziehen
      const shuffled = [...pool].sort(() => Math.random() - 0.5);
      g.paused = true;
      sfx.win();
      setLevelChoices(shuffled.slice(0, 3));
    }

    function spawnMinion(x: number, y: number) {
      if (g.minions.length >= 6) return;
      const hp = 32 + difficulty * 18 + Math.round(str * 0.25);
      g.minions.push({
        id: g.nextId++,
        x: Math.max(WALL + 16, Math.min(W - WALL - 16, x)),
        y: Math.max(WALL + 16, Math.min(H - WALL - 16, y)),
        hp,
        maxHp: hp,
        r: 12,
        speed: difficulty === 0 ? 54 : difficulty === 1 ? 46 : 66,
        color: difficulty === 0 ? "#4ade80" : difficulty === 1 ? "#c084fc" : "#38bdf8",
        shootCd: difficulty === 1 ? 1.8 : 99,
        hitFlash: 0,
      });
    }

    function fireBossPattern() {
      const p = g.bPatternIdx++ % 3;
      const angToPet = Math.atan2(g.py - g.by, g.px - g.bx);
      const rage = g.enraged;
      const baseDmg = difficulty === 0 ? 14 : difficulty === 1 ? 19 : 24;

      if (difficulty === 0) {
        // WALD-SCHLEIM
        if (p === 0) {
          // Schleim-Faecher
          const count = rage ? 9 : 6;
          const spread = rage ? 1.6 : 1.1;
          for (let i = 0; i < count; i++) {
            const a = angToPet - spread / 2 + (spread * i) / (count - 1);
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * (rage ? 155 : 130),
              vy: Math.sin(a) * (rage ? 155 : 130),
              r: 6,
              dmg: baseDmg,
              fromBoss: true,
              color: "#4ade80",
              life: 3.5,
            });
          }
          sfx.chop();
        } else if (p === 1) {
          // Gift-Pfuetzen unter Spieler
          const n = rage ? 3 : 2;
          for (let i = 0; i < n; i++) {
            const ox = i === 0 ? 0 : (Math.random() - 0.5) * 140;
            const oy = i === 0 ? 0 : (Math.random() - 0.5) * 110;
            g.zones.push({
              x: Math.max(WALL + 36, Math.min(W - WALL - 36, g.px + ox)),
              y: Math.max(WALL + 36, Math.min(H - WALL - 36, g.py + oy)),
              r: 36,
              warnLeft: 0.78,
              warnTotal: 0.78,
              activeLeft: 3.2,
              kind: "puddle",
              dmg: 12,
            });
          }
          sfx.tap();
        } else {
          // Mini-Schleime spawnen + Ring
          spawnMinion(g.bx - 35, g.by - 25);
          spawnMinion(g.bx - 35, g.by + 25);
          if (rage) {
            for (let i = 0; i < 10; i++) {
              const a = (Math.PI * 2 * i) / 10;
              g.bullets.push({
                x: g.bx,
                y: g.by,
                vx: Math.cos(a) * 115,
                vy: Math.sin(a) * 115,
                r: 5,
                dmg: baseDmg,
                fromBoss: true,
                color: "#86efac",
                life: 3.5,
              });
            }
          }
        }
        g.bAttackCd = rage ? 1.55 : 2.1;
      } else if (difficulty === 1) {
        // KRISTALL-GOLEM
        if (p === 0) {
          // Rotierender Kristall-Laser!
          g.lasers.push({
            angle: angToPet - 0.55,
            rotSpeed: (Math.random() < 0.5 ? 1 : -1) * (rage ? 0.78 : 0.62),
            warnLeft: 0.85,
            activeLeft: 2.3,
            double: rage,
          });
          sfx.tap();
        } else if (p === 1) {
          // Kristall-Saeulen-Bombardement
          const n = rage ? 6 : 4;
          for (let i = 0; i < n; i++) {
            const tx = i === 0 ? g.px : WALL + 40 + Math.random() * (W - WALL * 2 - 80);
            const ty = i === 0 ? g.py : WALL + 40 + Math.random() * (H - WALL * 2 - 80);
            g.zones.push({
              x: tx,
              y: ty,
              r: 32,
              warnLeft: 0.82,
              warnTotal: 0.82,
              activeLeft: 0.35,
              kind: "pillar",
              dmg: baseDmg + 4,
            });
          }
          sfx.chop();
        } else {
          // Kristall-Drohnen + Splitter-Salve
          spawnMinion(g.bx, g.by - 45);
          spawnMinion(g.bx, g.by + 45);
          const cnt = rage ? 12 : 8;
          for (let i = 0; i < cnt; i++) {
            const a = angToPet + (Math.PI * 2 * i) / cnt;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * 145,
              vy: Math.sin(a) * 145,
              r: 6,
              dmg: baseDmg,
              fromBoss: true,
              color: "#c084fc",
              life: 3.4,
            });
          }
        }
        g.bAttackCd = rage ? 1.7 : 2.25;
      } else {
        // EIS-DRACHE
        if (p === 0) {
          // Sturzflug-Charge direkt durch die Arena!
          g.bChargeWarn = 0.7;
          g.bChargeLeft = 0.55;
          g.bChargeTx = Math.max(WALL + 40, Math.min(W - WALL - 40, g.px));
          g.bChargeTy = Math.max(WALL + 40, Math.min(H - WALL - 40, g.py));
          sfx.tap();
        } else if (p === 1) {
          // Eis-Sturm-Zonen + Frost-Faecher
          const n = rage ? 5 : 3;
          for (let i = 0; i < n; i++) {
            const tx = i === 0 ? g.px : WALL + 45 + Math.random() * (W - WALL * 2 - 90);
            const ty = i === 0 ? g.py : WALL + 45 + Math.random() * (H - WALL * 2 - 90);
            g.zones.push({
              x: tx,
              y: ty,
              r: 40,
              warnLeft: 0.72,
              warnTotal: 0.72,
              activeLeft: 0.4,
              kind: "ice",
              dmg: baseDmg + 5,
            });
          }
          const cnt = rage ? 11 : 7;
          for (let i = 0; i < cnt; i++) {
            const a = angToPet - 1.1 + (2.2 * i) / (cnt - 1);
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * (rage ? 185 : 160),
              vy: Math.sin(a) * (rage ? 185 : 160),
              r: 6,
              dmg: baseDmg,
              fromBoss: true,
              color: "#38bdf8",
              life: 3.2,
            });
          }
          sfx.chop();
        } else {
          // Frost-Spirale + Eis-Geister
          spawnMinion(g.bx - 30, g.by - 40);
          spawnMinion(g.bx - 30, g.by + 40);
          const cnt = rage ? 16 : 12;
          for (let i = 0; i < cnt; i++) {
            const a = (Math.PI * 2 * i) / cnt + g.elapsedMs * 0.001;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * 150,
              vy: Math.sin(a) * 150,
              r: 6,
              dmg: baseDmg,
              fromBoss: true,
              color: "#7dd3fc",
              life: 3.4,
            });
          }
        }
        g.bAttackCd = rage ? 1.45 : 1.95;
      }
    }

    let lastTime = performance.now();
    let hudTimer = 0;
    let rafId = 0;

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (!g.paused && !g.ended) {
        g.elapsedMs += dt * 1000;
        g.invuln = Math.max(0, g.invuln - dt);
        g.bHitFlash = Math.max(0, g.bHitFlash - dt);
        g.shake = Math.max(0, g.shake - dt);
        g.dashCd = Math.max(0, g.dashCd - dt);
        g.ult = Math.min(100, g.ult + dt * (2.6 + intel * 0.03));

        const bootsLv = g.upgrades.boots ?? 0;
        const moveSpeed = (145 + Math.min(50, agi * 0.65)) * (1 + bootsLv * 0.2);
        const effDashMaxCd = g.dashMaxCd * Math.pow(0.75, bootsLv);

        // 1) Spieler-Bewegung (WASD/Pfeile oder Touch/Maus)
        let mx = 0;
        let my = 0;
        if (g.keys.has("arrowleft") || g.keys.has("a")) mx -= 1;
        if (g.keys.has("arrowright") || g.keys.has("d")) mx += 1;
        if (g.keys.has("arrowup") || g.keys.has("w")) my -= 1;
        if (g.keys.has("arrowdown") || g.keys.has("s")) my += 1;

        if (mx === 0 && my === 0 && g.pointerActive) {
          const dx = g.pointerX - g.px;
          const dy = g.pointerY - g.py;
          const dist = Math.hypot(dx, dy);
          if (dist > 6) {
            mx = dx / dist;
            my = dy / dist;
          }
        } else if (mx !== 0 || my !== 0) {
          const len = Math.hypot(mx, my);
          mx /= len;
          my /= len;
        }

        if (mx !== 0 || my !== 0) {
          g.dashDx = mx;
          g.dashDy = my;
        }

        // Dash ausloesen
        if (g.wantDash) {
          g.wantDash = false;
          if (g.dashCd <= 0 && g.dashLeft <= 0) {
            g.dashLeft = 0.22;
            g.dashCd = effDashMaxCd;
            sfx.tap();
          }
        }

        // Super-ULT ausloesen (loescht alle Boss-Geschosse + fetter Schockwellen-Schaden!)
        if (g.wantUlt) {
          g.wantUlt = false;
          if (g.ult >= 100) {
            g.ult = 0;
            g.shake = 0.4;
            sfx.win();
            g.bullets = g.bullets.filter((b) => !b.fromBoss);
            const ultDmg = Math.round((85 + str * 1.1 + intel * 0.9) * (1 + (g.upgrades.vampiric ?? 0) * 0.28));
            damageBoss(ultDmg, "#fde047");
            for (const m of g.minions) m.hp -= ultDmg;
            g.novas.push({ x: g.px, y: g.py, r: 16, maxR: 260, color: "#fde047", life: 0.48 });
            addFloat(g.px, g.py - 28, "SUPER-ULT!", "#fde047");
          }
        }

        if (g.dashLeft > 0) {
          g.dashLeft -= dt;
          g.px += g.dashDx * moveSpeed * 2.75 * dt;
          g.py += g.dashDy * moveSpeed * 2.75 * dt;
          g.ghosts.push({ x: g.px, y: g.py, life: 0.2 });
        } else {
          g.px += mx * moveSpeed * dt;
          g.py += my * moveSpeed * dt;
        }
        g.px = Math.max(WALL + 14, Math.min(W - WALL - 14, g.px));
        g.py = Math.max(WALL + 14, Math.min(H - WALL - 14, g.py));

        // 2) Auto-Fire auf naechstes Ziel (Minion oder Boss)
        const rateLv = g.upgrades.firerate ?? 0;
        const multiLv = g.upgrades.multishot ?? 0;
        const vampLv = g.upgrades.vampiric ?? 0;
        const equipRateBonus = equipCount >= 1 ? 1.1 : 1;
        const equipDmgBonus = equipCount >= 5 ? 1.15 : 1;
        const fireInterval = Math.max(0.14, (0.46 - Math.min(0.12, intel * 0.0012)) / (Math.pow(1.28, rateLv) * equipRateBonus));
        const shotDmg = (14 + str * 0.22) * (1 + vampLv * 0.28) * equipDmgBonus;

        g.fireCd -= dt;
        if (g.fireCd <= 0) {
          g.fireCd = fireInterval;
          // Naechstes Ziel finden
          let tx = g.bx;
          let ty = g.by;
          let bestD = Math.hypot(g.bx - g.px, g.by - g.py);
          for (const m of g.minions) {
            const d = Math.hypot(m.x - g.px, m.y - g.py);
            if (d < bestD * 0.85) {
              bestD = d;
              tx = m.x;
              ty = m.y;
            }
          }
          const baseAng = Math.atan2(ty - g.py, tx - g.px);
          const count = 1 + multiLv;
          const spread = 0.16;
          for (let i = 0; i < count; i++) {
            const a = baseAng + (i - (count - 1) / 2) * spread;
            g.bullets.push({
              x: g.px + Math.cos(a) * 14,
              y: g.py + Math.sin(a) * 14,
              vx: Math.cos(a) * 320,
              vy: Math.sin(a) * 320,
              r: 4.5,
              dmg: shotDmg,
              fromBoss: false,
              color: "#fde047",
              life: 1.6,
            });
          }
        }

        // 3) Vampire-Survivors Passiv-Waffen!
        // 3a) Kreisende Klingen (Orbit)
        const orbitLv = g.upgrades.orbit ?? 0;
        if (orbitLv > 0) {
          g.orbitAngle += dt * (3.4 + orbitLv * 0.45);
          const bladeCount = orbitLv * 2;
          const orbitR = 44;
          const bladeDmg = (12 + str * 0.16) * (1 + vampLv * 0.28);
          for (let i = 0; i < bladeCount; i++) {
            const a = g.orbitAngle + (Math.PI * 2 * i) / bladeCount;
            const ox = g.px + Math.cos(a) * orbitR;
            const oy = g.py + Math.sin(a) * orbitR;
            if (Math.hypot(ox - g.bx, oy - g.by) < g.bR + 10 && Math.random() < dt * 7) {
              damageBoss(bladeDmg, "#38bdf8");
            }
            for (const m of g.minions) {
              if (Math.hypot(ox - m.x, oy - m.y) < m.r + 10) {
                m.hp -= bladeDmg * dt * 8;
                m.hitFlash = 0.08;
              }
            }
          }
        }

        // 3b) Ketten-Blitz (Lightning)
        const lightLv = g.upgrades.lightning ?? 0;
        if (lightLv > 0) {
          g.lightningCd -= dt;
          if (g.lightningCd <= 0) {
            g.lightningCd = Math.max(1.2, 2.4 - lightLv * 0.35);
            const lDmg = (26 + intel * 0.35) * (1 + (lightLv - 1) * 0.45) * (1 + vampLv * 0.28);
            const pts = [{ x: g.px, y: g.py }, { x: g.bx, y: g.by }];
            damageBoss(lDmg, "#c084fc");
            for (const m of g.minions.slice(0, lightLv + 1)) {
              m.hp -= lDmg;
              m.hitFlash = 0.12;
              pts.push({ x: m.x, y: m.y });
            }
            g.lightnings.push({ points: pts, life: 0.24 });
            sfx.coin();
          }
        }

        // 3c) Feuer-Nova (Nova)
        const novaLv = g.upgrades.nova ?? 0;
        if (novaLv > 0) {
          g.novaCd -= dt;
          if (g.novaCd <= 0) {
            g.novaCd = Math.max(1.8, 3.4 - novaLv * 0.4);
            const maxR = 95 + novaLv * 25;
            const nDmg = (28 + str * 0.25 + intel * 0.25) * (1 + (novaLv - 1) * 0.4) * (1 + vampLv * 0.28);
            g.novas.push({ x: g.px, y: g.py, r: 12, maxR, color: "#fb923c", life: 0.35 });
            if (Math.hypot(g.bx - g.px, g.by - g.py) < maxR + g.bR) {
              damageBoss(nDmg, "#fb923c");
            }
            for (const m of g.minions) {
              if (Math.hypot(m.x - g.px, m.y - g.py) < maxR + m.r) {
                m.hp -= nDmg;
                m.hitFlash = 0.12;
              }
            }
            sfx.punch();
          }
        }

        // 4) Boss-Bewegung & Angriffe
        if (g.bChargeWarn > 0) {
          g.bChargeWarn -= dt;
        } else if (g.bChargeLeft > 0) {
          g.bChargeLeft -= dt;
          const dx = g.bChargeTx - g.bx;
          const dy = g.bChargeTy - g.by;
          const dist = Math.hypot(dx, dy) || 1;
          g.bx += (dx / dist) * 380 * dt;
          g.by += (dy / dist) * 380 * dt;
        } else {
          // Langsam Richtung Spieler driften / kreisen
          const dx = g.px - g.bx;
          const dy = g.py - g.by;
          const dist = Math.hypot(dx, dy) || 1;
          const bossSpd = (difficulty === 0 ? 48 : difficulty === 1 ? 36 : 56) * (g.enraged ? 1.28 : 1);
          if (dist > 95) {
            g.bx += (dx / dist) * bossSpd * dt;
            g.by += (dy / dist) * bossSpd * dt;
          } else {
            g.bx += (-dy / dist) * bossSpd * 0.8 * dt;
            g.by += (dx / dist) * bossSpd * 0.8 * dt;
          }
          g.bAttackCd -= dt;
          if (g.bAttackCd <= 0) fireBossPattern();
        }
        g.bx = Math.max(WALL + g.bR, Math.min(W - WALL - g.bR, g.bx));
        g.by = Math.max(WALL + g.bR, Math.min(H - WALL - g.bR, g.by));

        // Boss-Kontakt-Schaden
        if (Math.hypot(g.px - g.bx, g.py - g.by) < g.bR + 12) {
          damagePet(16 + difficulty * 5);
        }

        // 5) Minions updaten
        for (let i = g.minions.length - 1; i >= 0; i--) {
          const m = g.minions[i];
          m.hitFlash = Math.max(0, m.hitFlash - dt);
          const dx = g.px - m.x;
          const dy = g.py - m.y;
          const d = Math.hypot(dx, dy) || 1;
          m.x += (dx / d) * m.speed * dt;
          m.y += (dy / d) * m.speed * dt;
          if (d < m.r + 12) damagePet(10 + difficulty * 3);

          // Kristall-Drohnen schiessen
          if (difficulty === 1) {
            m.shootCd -= dt;
            if (m.shootCd <= 0) {
              m.shootCd = 2.4;
              g.bullets.push({
                x: m.x,
                y: m.y,
                vx: (dx / d) * 130,
                vy: (dy / d) * 130,
                r: 4.5,
                dmg: 14,
                fromBoss: true,
                color: "#e879f9",
                life: 2.8,
              });
            }
          }

          if (m.hp <= 0) {
            g.kills++;
            g.gems.push({ x: m.x, y: m.y, val: 18, kind: Math.random() < 0.2 ? "heart" : "gold" });
            g.minions.splice(i, 1);
          }
        }

        // 6) Projektile updaten
        for (let i = g.bullets.length - 1; i >= 0; i--) {
          const b = g.bullets[i];
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.life -= dt;
          if (b.life <= 0 || b.x < WALL || b.x > W - WALL || b.y < WALL || b.y > H - WALL) {
            g.bullets.splice(i, 1);
            continue;
          }
          if (b.fromBoss) {
            if (Math.hypot(b.x - g.px, b.y - g.py) < b.r + 11) {
              damagePet(b.dmg);
              g.bullets.splice(i, 1);
            }
          } else {
            if (Math.hypot(b.x - g.bx, b.y - g.by) < b.r + g.bR) {
              damageBoss(b.dmg);
              g.bullets.splice(i, 1);
              continue;
            }
            let hitM = false;
            for (const m of g.minions) {
              if (Math.hypot(b.x - m.x, b.y - m.y) < b.r + m.r) {
                m.hp -= b.dmg;
                m.hitFlash = 0.08;
                hitM = true;
                break;
              }
            }
            if (hitM) g.bullets.splice(i, 1);
          }
        }

        // 7) Gefahren-Zonen (Pfuetzen / Kristall-Saeulen / Eis-Zonen)
        for (let i = g.zones.length - 1; i >= 0; i--) {
          const z = g.zones[i];
          if (z.warnLeft > 0) {
            z.warnLeft -= dt;
          } else {
            if (!z.exploded && z.kind !== "puddle") {
              z.exploded = true;
              g.shake = Math.max(g.shake, 0.14);
              if (Math.hypot(g.px - z.x, g.py - z.y) < z.r + 6) damagePet(z.dmg);
            }
            if (z.kind === "puddle" && Math.hypot(g.px - z.x, g.py - z.y) < z.r + 4) {
              damagePet(z.dmg);
            }
            z.activeLeft -= dt;
            if (z.activeLeft <= 0) g.zones.splice(i, 1);
          }
        }

        // 8) Rotierende Kristall-Laser
        for (let i = g.lasers.length - 1; i >= 0; i--) {
          const l = g.lasers[i];
          if (l.warnLeft > 0) {
            l.warnLeft -= dt;
          } else {
            l.angle += l.rotSpeed * dt;
            l.activeLeft -= dt;
            // Abstand Spieler zur Laser-Linie pruefen
            const checkBeam = (ang: number) => {
              const dx = g.px - g.bx;
              const dy = g.py - g.by;
              const proj = dx * Math.cos(ang) + dy * Math.sin(ang);
              if (proj > 0) {
                const perp = Math.abs(-dx * Math.sin(ang) + dy * Math.cos(ang));
                if (perp < 13) damagePet(20);
              }
            };
            checkBeam(l.angle);
            if (l.double) checkBeam(l.angle + Math.PI);
            if (l.activeLeft <= 0) g.lasers.splice(i, 1);
          }
        }

        // 9) Magnetische XP-Gems & Herzen einsammeln
        for (let i = g.gems.length - 1; i >= 0; i--) {
          const gem = g.gems[i];
          const dx = g.px - gem.x;
          const dy = g.py - gem.y;
          const d = Math.hypot(dx, dy) || 1;
          if (d < 85) {
            gem.x += (dx / d) * 230 * dt;
            gem.y += (dy / d) * 230 * dt;
          }
          if (d < 18) {
            if (gem.kind === "heart") {
              const heal = Math.round(g.pMaxHp * 0.16);
              g.pHp = Math.min(g.pMaxHp, g.pHp + heal);
              addFloat(g.px, g.py - 20, `+${heal} HP`, "#4ade80");
            } else {
              g.xp += gem.val;
              g.ult = Math.min(100, g.ult + 4);
              if ((g.upgrades.vampiric ?? 0) > 0) {
                g.pHp = Math.min(g.pMaxHp, g.pHp + 3 * (g.upgrades.vampiric ?? 0));
              }
            }
            sfx.coin();
            g.gems.splice(i, 1);
            if (g.xp >= g.xpNext) {
              triggerLevelUp();
              break;
            }
          }
        }

        // 10) Effekte updaten
        for (let i = g.floats.length - 1; i >= 0; i--) {
          g.floats[i].y -= 28 * dt;
          g.floats[i].life -= dt;
          if (g.floats[i].life <= 0) g.floats.splice(i, 1);
        }
        for (let i = g.lightnings.length - 1; i >= 0; i--) {
          g.lightnings[i].life -= dt;
          if (g.lightnings[i].life <= 0) g.lightnings.splice(i, 1);
        }
        for (let i = g.novas.length - 1; i >= 0; i--) {
          const n = g.novas[i];
          n.r += ((n.maxR - n.r) * 10 + 180) * dt;
          n.life -= dt;
          if (n.life <= 0) g.novas.splice(i, 1);
        }
        for (let i = g.ghosts.length - 1; i >= 0; i--) {
          g.ghosts[i].life -= dt;
          if (g.ghosts[i].life <= 0) g.ghosts.splice(i, 1);
        }

        // HUD 12x/Sek aktualisieren
        hudTimer += dt;
        if (hudTimer >= 0.08) {
          hudTimer = 0;
          setHud({
            petHp: Math.round(g.pHp),
            petMaxHp: g.pMaxHp,
            shields: g.shields,
            bossHp: Math.round(g.bHp),
            bossMaxHp: g.bMaxHp,
            enraged: g.enraged,
            level: g.level,
            xp: g.xp,
            xpNext: g.xpNext,
            ultPct: Math.round(g.ult),
            dashReadyPct: Math.min(100, Math.round((1 - g.dashCd / effDashMaxCd) * 100)),
            elapsedSec: Math.floor(g.elapsedMs / 1000),
            upgrades: { ...g.upgrades },
          });
        }
      }

      // === RENDER CANVAS ===
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.save();
        if (g.shake > 0) {
          ctx.translate((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7);
        }

        // Dungeon-Boden (Boss-themed)
        const bg1 = difficulty === 0 ? "#102118" : difficulty === 1 ? "#19112b" : "#0d1a2b";
        const bg2 = difficulty === 0 ? "#152b20" : difficulty === 1 ? "#22173b" : "#12243b";
        const borderCol = difficulty === 0 ? "#2e5c42" : difficulty === 1 ? "#5a3d8f" : "#2f6b96";
        ctx.fillStyle = bg1;
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = bg2;
        for (let ty = WALL; ty < H - WALL; ty += 28) {
          for (let tx = WALL; tx < W - WALL; tx += 28) {
            if (((tx + ty) / 28) % 2 === 0) ctx.fillRect(tx, ty, 26, 26);
          }
        }
        ctx.strokeStyle = borderCol;
        ctx.lineWidth = 4;
        ctx.strokeRect(WALL - 2, WALL - 2, W - (WALL - 2) * 2, H - (WALL - 2) * 2);

        // Gefahren-Zonen
        for (const z of g.zones) {
          ctx.beginPath();
          ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
          if (z.warnLeft > 0) {
            const p = 1 - z.warnLeft / z.warnTotal;
            ctx.fillStyle = z.kind === "puddle" ? "rgba(74,222,128,0.16)" : z.kind === "pillar" ? "rgba(192,132,252,0.18)" : "rgba(56,189,248,0.2)";
            ctx.fill();
            ctx.strokeStyle = "#f87171";
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(z.x, z.y, z.r * p, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(239,68,68,0.28)";
            ctx.fill();
          } else {
            ctx.fillStyle =
              z.kind === "puddle"
                ? "rgba(34,197,94,0.45)"
                : z.kind === "pillar"
                  ? "rgba(192,132,252,0.75)"
                  : "rgba(56,189,248,0.75)";
            ctx.fill();
          }
        }

        // Sturzflug-Flugbahn-Warnung (Eis-Drache)
        if (g.bChargeWarn > 0) {
          ctx.strokeStyle = "rgba(248,113,113,0.85)";
          ctx.lineWidth = 18;
          ctx.setLineDash([8, 6]);
          ctx.beginPath();
          ctx.moveTo(g.bx, g.by);
          ctx.lineTo(g.bChargeTx, g.bChargeTy);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Kristall-Laser
        for (const l of g.lasers) {
          const drawBeam = (ang: number) => {
            const ex = g.bx + Math.cos(ang) * 600;
            const ey = g.by + Math.sin(ang) * 600;
            ctx.beginPath();
            ctx.moveTo(g.bx, g.by);
            ctx.lineTo(ex, ey);
            if (l.warnLeft > 0) {
              ctx.strokeStyle = "rgba(248,113,113,0.7)";
              ctx.lineWidth = 3;
              ctx.setLineDash([6, 6]);
              ctx.stroke();
              ctx.setLineDash([]);
            } else {
              ctx.strokeStyle = "rgba(192,132,252,0.5)";
              ctx.lineWidth = 16;
              ctx.stroke();
              ctx.strokeStyle = "#f5d0fe";
              ctx.lineWidth = 5;
              ctx.stroke();
            }
          };
          drawBeam(l.angle);
          if (l.double) drawBeam(l.angle + Math.PI);
        }

        // XP-Gems & Herzen
        for (const gem of g.gems) {
          ctx.fillStyle = gem.kind === "heart" ? "#f43f5e" : gem.kind === "gold" ? "#fde047" : "#38bdf8";
          ctx.fillRect(gem.x - 4, gem.y - 4, 8, 8);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(gem.x - 2, gem.y - 2, 2, 2);
        }

        // Dash-Geister
        for (const gh of g.ghosts) {
          ctx.fillStyle = `rgba(56,189,248,${gh.life * 2.2})`;
          ctx.fillRect(gh.x - 12, gh.y - 12, 24, 24);
        }

        // Minions
        for (const m of g.minions) {
          ctx.fillStyle = m.hitFlash > 0 ? "#ffffff" : m.color;
          ctx.fillRect(m.x - m.r, m.y - m.r, m.r * 2, m.r * 2);
          ctx.fillStyle = "#090714";
          ctx.fillRect(m.x - 5, m.y - 3, 3, 3);
          ctx.fillRect(m.x + 2, m.y - 3, 3, 3);
        }

        // Boss (grosse Pixel-Art-Figur)
        const bob = Math.sin(g.elapsedMs * 0.006) * 3;
        const bx = g.bx;
        const by = g.by + bob;
        if (g.enraged) {
          ctx.beginPath();
          ctx.arc(bx, by, g.bR + 9, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(239,68,68,0.75)";
          ctx.lineWidth = 3;
          ctx.stroke();
        }
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.beginPath();
        ctx.ellipse(g.bx, g.by + g.bR, g.bR * 0.9, 8, 0, 0, Math.PI * 2);
        ctx.fill();

        const mainCol =
          g.bHitFlash > 0 ? "#ffffff" : difficulty === 0 ? "#22c55e" : difficulty === 1 ? "#9333ea" : "#0ea5e9";
        const hiCol =
          g.bHitFlash > 0 ? "#ffffff" : difficulty === 0 ? "#86efac" : difficulty === 1 ? "#e9d5ff" : "#bae6fd";
        ctx.fillStyle = mainCol;
        ctx.fillRect(bx - g.bR, by - g.bR + 4, g.bR * 2, g.bR * 1.8);
        ctx.fillStyle = hiCol;
        ctx.fillRect(bx - g.bR + 6, by - g.bR + 8, g.bR * 0.7, 8);
        if (difficulty === 2) {
          // Drachen-Fluegel & Hoerner
          ctx.fillStyle = g.bHitFlash > 0 ? "#ffffff" : "#0284c7";
          ctx.fillRect(bx - g.bR - 12, by - 10, 12, 22);
          ctx.fillRect(bx + g.bR, by - 10, 12, 22);
          ctx.fillStyle = "#e0f2fe";
          ctx.fillRect(bx - 16, by - g.bR - 6, 6, 10);
          ctx.fillRect(bx + 10, by - g.bR - 6, 6, 10);
        } else if (difficulty === 1) {
          // Golem-Kristallkrone
          ctx.fillStyle = "#e879f9";
          ctx.fillRect(bx - 6, by - g.bR - 6, 12, 10);
        }
        // Boese Augen
        ctx.fillStyle = g.enraged ? "#fde047" : "#090714";
        ctx.fillRect(bx - 12, by - 4, 7, 7);
        ctx.fillRect(bx + 5, by - 4, 7, 7);
        if (g.enraged) {
          ctx.fillStyle = "#ef4444";
          ctx.fillRect(bx - 10, by - 2, 3, 3);
          ctx.fillRect(bx + 7, by - 2, 3, 3);
        }

        // Kreisende Klingen um Pet
        const orbitLv = g.upgrades.orbit ?? 0;
        if (orbitLv > 0) {
          const bladeCount = orbitLv * 2;
          for (let i = 0; i < bladeCount; i++) {
            const a = g.orbitAngle + (Math.PI * 2 * i) / bladeCount;
            const ox = g.px + Math.cos(a) * 44;
            const oy = g.py + Math.sin(a) * 44;
            ctx.fillStyle = "#38bdf8";
            ctx.fillRect(ox - 5, oy - 5, 10, 10);
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(ox - 2, oy - 2, 4, 4);
          }
        }

        // Spieler-Pet
        ctx.fillStyle = "rgba(0,0,0,0.4)";
        ctx.beginPath();
        ctx.ellipse(g.px, g.py + 15, 13, 5, 0, 0, Math.PI * 2);
        ctx.fill();

        if (g.invuln <= 0 || Math.floor(g.invuln * 16) % 2 === 0) {
          if (petImgRef.current) {
            ctx.drawImage(petImgRef.current, g.px - 16, g.py - 16, 32, 32);
          } else {
            ctx.fillStyle = "#fde047";
            ctx.fillRect(g.px - 12, g.py - 12, 24, 24);
          }
        }
        if (g.shields > 0) {
          ctx.beginPath();
          ctx.arc(g.px, g.py, 20, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(56,189,248,0.85)";
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        // Projektile
        for (const b of g.bullets) {
          ctx.fillStyle = b.color;
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(b.x - 1.5, b.y - 1.5, 3, 3);
        }

        // Novas
        for (const n of g.novas) {
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
          ctx.strokeStyle = n.color;
          ctx.lineWidth = 4;
          ctx.stroke();
        }

        // Ketten-Blitze
        for (const l of g.lightnings) {
          ctx.strokeStyle = "#e9d5ff";
          ctx.lineWidth = 3;
          ctx.beginPath();
          l.points.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
          ctx.stroke();
        }

        // Schwebende Schadenszahlen
        ctx.font = "bold 11px monospace";
        ctx.textAlign = "center";
        for (const f of g.floats) {
          ctx.fillStyle = "#090714";
          ctx.fillText(f.text, f.x + 1, f.y + 1);
          ctx.fillStyle = f.color;
          ctx.fillText(f.text, f.x, f.y);
        }

        ctx.restore();
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [difficulty, petStats, petMaxHp, bossMaxHp, equipCount]);

  function pickUpgrade(u: UpgradeDef) {
    const g = gRef.current;
    if (!g) return;
    g.upgrades[u.id] = (g.upgrades[u.id] ?? 0) + 1;
    g.upgradesPicked.push(u.id);
    if (u.id === "shield_heal") {
      g.pHp = Math.min(g.pMaxHp, g.pHp + Math.round(g.pMaxHp * 0.35));
      g.shields += 1;
    }
    sfx.coin();
    setLevelChoices(null);
    g.paused = false;
  }

  function updatePointer(clientX: number, clientY: number, active: boolean) {
    const g = gRef.current;
    const canvas = canvasRef.current;
    if (!g || !canvas) return;
    g.pointerActive = active;
    if (!active) return;
    const rect = canvas.getBoundingClientRect();
    g.pointerX = ((clientX - rect.left) / rect.width) * W;
    g.pointerY = ((clientY - rect.top) / rect.height) * H;
  }

  const petPct = Math.max(0, Math.round((hud.petHp / hud.petMaxHp) * 100));
  const bossPct = Math.max(0, Math.round((hud.bossHp / hud.bossMaxHp) * 100));
  const xpPct = Math.min(100, Math.round((hud.xp / hud.xpNext) * 100));

  return (
    <div className="va-wrap stack">
      {/* TOP HUD */}
      <div className="va-hud">
        <div className="va-bar-col">
          <div className="va-bar-label">
            <strong>{petName}</strong>
            <span>
              {hud.petHp}/{hud.petMaxHp} HP {hud.shields > 0 ? `· 🛡×${hud.shields}` : ""}
            </span>
          </div>
          <div className="rpg-hp-bar">
            <div className="rpg-hp-fill pet-fill" style={{ width: `${petPct}%` }} />
          </div>
        </div>

        <div className="va-center-lv">
          <span className="pill">LV {hud.level}</span>
          <span className="muted" style={{ fontSize: 11 }}>
            {hud.elapsedSec}s
          </span>
        </div>

        <div className="va-bar-col">
          <div className="va-bar-label">
            <strong>
              {boss.name} {hud.enraged ? "🔥" : ""}
            </strong>
            <span>
              {hud.bossHp}/{hud.bossMaxHp}
            </span>
          </div>
          <div className="rpg-hp-bar">
            <div className="rpg-hp-fill boss-fill" style={{ width: `${bossPct}%` }} />
          </div>
        </div>
      </div>

      {/* VAMPIRE-SURVIVORS ARENA-XP-BALKEN */}
      <div className="va-xp-bar" title="Sammle blaue/goldene Gems für Level-Up-Upgrades!">
        <div className="va-xp-fill" style={{ width: `${xpPct}%` }} />
        <span className="va-xp-text">
          ARENA-XP (LV {hud.level}) · {hud.xp}/{hud.xpNext}
        </span>
      </div>

      {/* CANVAS + LEVEL-UP OVERLAY */}
      <div className="va-canvas-shell">
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          className="va-canvas"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            updatePointer(e.clientX, e.clientY, true);
          }}
          onPointerMove={(e) => {
            if (e.buttons > 0 || e.pointerType === "touch") updatePointer(e.clientX, e.clientY, true);
          }}
          onPointerUp={() => updatePointer(0, 0, false)}
          onPointerCancel={() => updatePointer(0, 0, false)}
        />

        {levelChoices && (
          <div className="va-upgrade-overlay">
            <div className="va-upgrade-title">
              <PixelIcon name="star" size={20} /> LEVEL UP! WÄHLE 1 UPGRADE:
            </div>
            <div className="va-upgrade-grid">
              {levelChoices.map((u) => {
                const lv = (hud.upgrades[u.id] ?? 0) + 1;
                return (
                  <button
                    key={u.id}
                    type="button"
                    className="va-upgrade-card"
                    style={{ borderColor: u.color }}
                    onClick={() => pickUpgrade(u)}
                  >
                    <div className="va-uc-top">
                      <PixelIcon name={u.icon} size={24} />
                      <span className="va-uc-lv">LV {lv}</span>
                    </div>
                    <strong className="va-uc-name">{u.name}</strong>
                    <span className="va-uc-desc">{u.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* ACTION BUTTONS (DASH + SUPER-ULT) */}
      <div className="va-controls">
        <button
          type="button"
          className={`va-action-btn dash ${hud.dashReadyPct >= 100 ? "ready" : ""}`}
          disabled={hud.dashReadyPct < 100 || !!levelChoices}
          onPointerDown={() => {
            if (gRef.current) gRef.current.wantDash = true;
          }}
        >
          <PixelIcon name="wing" size={18} />
          <span>{hud.dashReadyPct >= 100 ? "DASH! (Leertaste)" : `Dash ${hud.dashReadyPct}%`}</span>
        </button>

        <button
          type="button"
          className={`va-action-btn ult ${hud.ultPct >= 100 ? "ready" : ""}`}
          disabled={hud.ultPct < 100 || !!levelChoices}
          onPointerDown={() => {
            if (gRef.current) gRef.current.wantUlt = true;
          }}
        >
          <PixelIcon name="flame" size={18} />
          <span>{hud.ultPct >= 100 ? "SUPER-ULT! (E)" : `ULT ${hud.ultPct}%`}</span>
        </button>
      </div>

      {/* AKTIVE UPGRADES */}
      {Object.keys(hud.upgrades).length > 0 && (
        <div className="va-active-upgrades">
          {ARENA_UPGRADES.filter((u) => (hud.upgrades[u.id] ?? 0) > 0).map((u) => (
            <span key={u.id} className="va-up-chip" style={{ borderColor: u.color }}>
              <PixelIcon name={u.icon} size={12} /> {u.name} ×{hud.upgrades[u.id]}
            </span>
          ))}
        </div>
      )}

      <div className="muted" style={{ fontSize: 11, textAlign: "center" }}>
        Steuerung: Finger/Maus in der Arena ziehen oder WASD/Pfeile · <strong>Leertaste</strong> = Dash (durch Laser!) ·{" "}
        <strong>E</strong> = Super-ULT
      </div>
    </div>
  );
}

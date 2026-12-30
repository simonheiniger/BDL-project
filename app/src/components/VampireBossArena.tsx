import { useCallback, useEffect, useRef, useState } from "react";
import { Trans } from "react-i18next";
import i18n from "../i18n";
import { PixelIcon } from "./PixelIcons";
import {
  isSfxMuted,
  setArenaMusicState,
  sfx,
  startArenaMusic,
  stopArenaMusic,
  toggleSfxMuted,
} from "../sfx";
import { isNative, setLandscapeMode } from "../native";
import {
  ARENA_UPGRADES,
  BOSSES,
  bossMaxHpFor,
  endlessBoss,
  endlessBossScale,
  endlessSkin,
  endlessMobScale,
  endlessVariant,
  type ArenaFinishPayload,
  type BossDifficulty,
  type UpgradeDef,
  type UpgradeId,
} from "../../api/_battle";
import {
  WEAPON_EVOLUTIONS,
  activeEvolutionsFor,
  evolutionUnlockedBy,
  evolutionsForUpgrade,
  getBossSprites,
} from "./VampireBossSprites";
import {
  clearSigMods,
  createSig,
  drawSigFloor,
  drawSigMid,
  drawSigOverlay,
  hitSigTwin,
  resetSig,
  sigCollide,
  sigOnBossDamaged,
  sigOnPetHit,
  sigPattern,
  sigUpdate,
  type SigHost,
} from "./bossSignatures";
import {
  drawMobLinks,
  drawUniqueMob,
  initUniqueMob,
  mobNoContact,
  uniqueMobDeath,
  updateMobLinks,
  updateUniqueMob,
  type MobHost,
  type MobKind,
} from "./uniqueMobs";

const UPGRADE_BY_ID = Object.fromEntries(ARENA_UPGRADES.map((u) => [u.id, u])) as Record<UpgradeId, UpgradeDef>;

type BearTrapSprites = {
  mobOpen: HTMLCanvasElement;
  mobShut: HTMLCanvasElement;
  bossOpen: HTMLCanvasElement;
  bossShut: HTMLCanvasElement;
};
let bearTrapSpritesCache: BearTrapSprites | null = null;

function getBearTrapSprites(): BearTrapSprites {
  if (bearTrapSpritesCache) return bearTrapSpritesCache;
  const build = (rows: readonly string[], pal: Record<string, string>, scale = 2) => {
    const c = document.createElement("canvas");
    c.width = rows[0].length * scale;
    c.height = rows.length * scale;
    const g = c.getContext("2d")!;
    g.imageSmoothingEnabled = false;
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < rows[y].length; x++) {
        const col = pal[rows[y][x]];
        if (!col) continue;
        g.fillStyle = col;
        g.fillRect(x * scale, y * scale, scale, scale);
      }
    }
    return c;
  };
  // 16x11 offene 16-Bit Baerenfalle (gebogene Stahl-Kiefer, spitze Zaehne, seitliche Federn, Druckplatte)
  const OPEN_ROWS = [
    "....kkkkkkkk....",
    "..kksswskswskk..",
    ".ksswk.k..kwssk.",
    "kks..k.kk.k..skk",
    "kkdk..krrk..kdkk",
    "kddkk.krpk.kkddk",
    "kkdk..krrk..kdkk",
    "kks..k.kk.k..skk",
    ".ksswk.k..kwssk.",
    "..kksswskswskk..",
    "....kkkkkkkk....",
  ];
  // 16x9 zugeschnappte Baerenfalle (Kiefer ineinander verzahnt)
  const SHUT_ROWS = [
    "................",
    "..kkkkkkkkkkkk..",
    ".ksswkwsswkwssk.",
    "kddksswkkwsskddk",
    "kddkrpkkkkprkddk",
    "kddksswkkwsskddk",
    ".ksswkwsswkwssk.",
    "..kkkkkkkkkkkk..",
    "................",
  ];
  const mobPal = {
    ".": "",
    k: "#090714",
    d: "#334155",
    s: "#64748b",
    w: "#e2e8f0",
    r: "#b45309",
    p: "#ef4444",
  };
  const bossPal = {
    ".": "",
    k: "#090714",
    d: "#92400e",
    s: "#475569",
    w: "#fde047",
    r: "#dc2626",
    p: "#fef08a",
  };
  bearTrapSpritesCache = {
    mobOpen: build(OPEN_ROWS, mobPal, 2),
    mobShut: build(SHUT_ROWS, mobPal, 2),
    bossOpen: build(OPEN_ROWS, bossPal, 2),
    bossShut: build(SHUT_ROWS, bossPal, 2),
  };
  return bearTrapSpritesCache;
}

const W = 680;
const H = 360;
const WALL = 22;

// Pet-SVG ist 400x400; die Zeichengroessen im Spiel beziehen sich auf den Pet-Kasten 44..356 (312 breit).
const PET_SVG = 400;
const PET_BOX_MIN = 44;
const PET_BOX = 312;

/** Zeichnet das Pet so, dass der Kasten 44..356 bei (x, y, size) landet; Ueberstand (Hut, Helm, Schwanz) ragt darueber hinaus. */
function drawPet(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, size: number) {
  const k = size / PET_BOX;
  ctx.drawImage(img, x - PET_BOX_MIN * k, y - PET_BOX_MIN * k, PET_SVG * k, PET_SVG * k);
}

/**
 * Entfernt per DOMParser zuverlaessig den gesamten Karten-Hintergrund (Himmel, Boden, Sonne, Sterne)
 * aus dem on-chain PetRenderer-SVG und beschneidet die viewBox eng aufs Pet -> 100% transparent & unverzerrt!
 */
function stripPetBackground(dataUri: string): string {
  try {
    let raw = dataUri;
    if (dataUri.startsWith("data:image/svg+xml;base64,")) {
      raw = atob(dataUri.slice("data:image/svg+xml;base64,".length));
    } else if (dataUri.startsWith("data:image/svg+xml;charset=utf-8,")) {
      raw = decodeURIComponent(dataUri.slice("data:image/svg+xml;charset=utf-8,".length));
    } else {
      return dataUri;
    }

    const doc = new DOMParser().parseFromString(raw, "image/svg+xml");
    const svg = doc.querySelector("svg");
    if (!svg) return dataUri;

    const rootG = svg.querySelector('g[transform*="scale(12.5)"]') ?? svg.querySelector("g");
    if (!rootG) return dataUri;

    // 1) Alle Geschwister von rootG (ausser <style>) entfernen -> loescht decor.frame(l.tier) (violetter Rahmen!) & Sparkles!
    for (const child of Array.from(svg.children)) {
      if (child !== rootG && child.tagName.toLowerCase() !== "style") {
        child.remove();
      }
    }

    // 2) Innerhalb von rootG NUR den Hintergrund vor dem Bodenschatten (y="29") entfernen — das Pet-<g> bleibt 100% intakt!
    const children = Array.from(rootG.children);
    const shadowIdx = children.findIndex(
      (el) => el.tagName.toLowerCase() === "rect" && el.getAttribute("y") === "29" && el.getAttribute("x") === "9",
    );
    if (shadowIdx >= 0) {
      for (let i = 0; i <= shadowIdx; i++) children[i].remove();
    } else {
      const petGroupIdx = children.findIndex((el) => el.tagName.toLowerCase() === "g" && !!el.querySelector("animateTransform"));
      if (petGroupIdx > 0) {
        for (let i = 0; i < petGroupIdx; i++) children[i].remove();
      }
    }

    // Volle 400x400-Flaeche behalten (enger Zuschnitt kappte hohe Huete wie den Astronautenhelm und den Schwanz)
    // + explizite width/height (verhindert 300x150 Browser-Fallback -> kein Verzerren!)
    svg.setAttribute("viewBox", `0 0 ${PET_SVG} ${PET_SVG}`);
    svg.setAttribute("width", String(PET_SVG));
    svg.setAttribute("height", String(PET_SVG));
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    const out = new XMLSerializer().serializeToString(svg);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(out)}`;
  } catch {
    return dataUri;
  }
}

type Bullet = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ax?: number;
  ay?: number;
  r: number;
  dmg: number;
  fromBoss: boolean;
  style:
    | "dagger"
    | "plasma"
    | "boomerang"
    | "frost_lance"
    | "sawblade"
    | "missile"
    | "axe"
    | "chakram"
    | "flame"
    | "slime"
    | "crystal"
    | "icicle"
    | "dust"
    | "spark"
    | "syringe"
    | "pill"
    | "arrow"
    | "bola"
    | "pellet"
    | "bone"
    | "jelly"
    | "grass_blade"
    | "magma_rock"
    | "cyber_web"
    | "scarab"
    | "star_orb"
    | "shuriken"
    | "snowball";
  pierce?: boolean;
  slowsBoss?: boolean;
  bounces?: number;
  homing?: number;
  splitOnExpire?: boolean;
  ricochets?: number;
  hitIds?: number[];
  color: string;
  life: number;
};

type RunModId = "normal" | "bloodmoon" | "glasscannon" | "turbodash" | "treasure";

/** Texte: locales/<sprache>/boss.json unter runMods.<id> */
const RUN_MODS: Record<RunModId, { color: string }> = {
  normal: { color: "#94a3b8" },
  bloodmoon: { color: "#f43f5e" },
  glasscannon: { color: "#fb923c" },
  turbodash: { color: "#38bdf8" },
  treasure: { color: "#fde047" },
};

/** Texte der Boss-Arena (auch im Spiel-Loop ausserhalb von React nutzbar) */
const tb = (key: string, opts?: Record<string, unknown>) =>
  (i18n.t as (k: string, o: object) => string)(key, { ns: "boss", ...opts });

type ArenaEventObj =
  | { kind: "magnet_chest"; x: number; y: number; life: number }
  | { kind: "elite_chest"; x: number; y: number; life: number }
  | { kind: "power_shrine"; x: number; y: number; r: number; life: number; maxLife: number }
  | { kind: "heal_shrine"; x: number; y: number; r: number; life: number; maxLife: number; tickCd: number }
  | { kind: "barrel"; x: number; y: number; hp: number; maxHp: number; hitFlash: number };

type PlayerMine = {
  x: number;
  y: number;
  r: number;
  dmg: number;
  life: number;
  napalm: boolean;
};

type PlayerTurret = {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  fireCd: number;
  alpha: boolean;
};

type SpiritWolf = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  biteCd: number;
  life: number;
  alpha: boolean;
};

type PlayerLava = {
  x: number;
  y: number;
  r: number;
  life: number;
  maxLife: number;
  dps: number;
  kind: "fire" | "frost" | "poison" | "vortex";
};

type PlayerBeamFx = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  color: string;
  life: number;
  maxLife: number;
};

type WhipFx = {
  x: number;
  y: number;
  dir: number; // 1 rechts, -1 links
  len: number;
  color: string;
  life: number;
  maxLife: number;
};

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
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
  freezeLeft?: number;
  elite?: boolean;
  behavior?:
    | "chase"
    | "dasher"
    | "bomber"
    | "orbiter"
    | "splitter"
    | "hopper"
    | "sniper"
    | "shielded"
    | "teleporter"
    | "trail"
    | "healer";
  dashCd?: number;
  dashLeft?: number;
  dashVx?: number;
  dashVy?: number;
  orbitDir?: number;
  hopCd?: number;
  hopLeft?: number;
  hopVx?: number;
  hopVy?: number;
  hopH?: number;
  aimLeft?: number;
  aimX?: number;
  aimY?: number;
  shieldAng?: number;
  tpWarn?: number;
  tpX?: number;
  tpY?: number;
  trailCd?: number;
  auraCd?: number;
  auraFx?: number;
  /** Boss-eigener Mob-Typ (uniqueMobs.ts) + freie Zustandswerte */
  kind?: MobKind;
  ka?: number;
  kb?: number;
  kc?: number;
  kd?: number;
  noLoot?: boolean;
};

type HazardZone = {
  x: number;
  y: number;
  r: number;
  warnLeft: number;
  warnTotal: number;
  activeLeft: number;
  kind: "puddle" | "dust_pillar" | "med_gas" | "net" | "trap" | "spider_web" | "ice_patch" | "time_bubble";
  dmg: number;
  exploded?: boolean;
};

type BossLine = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  warnLeft: number;
  warnTotal: number;
  activeLeft: number;
  width: number;
  kind: "silk_wire" | "tentacle" | "lava_crack" | "scalpel" | "iris_beam";
  color: string;
  dmg: number;
};

type LaserBeam = {
  angle: number;
  rotSpeed: number;
  warnLeft: number;
  activeLeft: number;
  double: boolean;
  kind: "electric" | "spotlight";
};

type SmokeCloud = {
  x: number;
  y: number;
  r: number;
  life: number;
  maxLife: number;
  seed: number;
};

type Gem = {
  x: number;
  y: number;
  val: number;
  kind: "xp" | "gold" | "heart";
  phase: number;
};

type FloatText = {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  big?: boolean;
};

type LightningFx = {
  segments: { x1: number; y1: number; x2: number; y2: number }[];
  hits: { x: number; y: number }[];
  life: number;
};

type NovaFx = {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  life: number;
  maxLife: number;
};

type DashGhost = { x: number; y: number; facingLeft: boolean; life: number };

type HudSnapshot = {
  phase: "mobs" | "boss_intro" | "boss" | "boss_dying" | "room_warp";
  mobsKilled: number;
  mobsTotal: number;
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
  kills: number;
  upgrades: Partial<Record<UpgradeId, number>>;
  runMod: RunModId;
  wave: number;
};

function makeJaggedBolt(x1: number, y1: number, x2: number, y2: number): { x1: number; y1: number; x2: number; y2: number }[] {
  const segs: { x1: number; y1: number; x2: number; y2: number }[] = [];
  const steps = 6;
  let px = x1;
  let py = y1;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const nx = x1 + (x2 - x1) * t + (i < steps ? (Math.random() - 0.5) * 18 : 0);
    const ny = y1 + (y2 - y1) * t + (i < steps ? (Math.random() - 0.5) * 14 : 0);
    segs.push({ x1: px, y1: py, x2: nx, y2: ny });
    px = nx;
    py = ny;
  }
  return segs;
}

export function VampireBossArena({
  difficulty,
  petName,
  petImage,
  petStats,
  petMaxHp,
  bossMaxHp,
  equipCount,
  onFinish,
  onCancel,
  endless = false,
}: {
  difficulty: BossDifficulty;
  petName: string;
  petImage?: string;
  petStats: [number, number, number, number];
  petMaxHp: number;
  bossMaxHp: number;
  equipCount: number;
  onFinish: (payload: ArenaFinishPayload) => void;
  onCancel?: () => void;
  /** Endlos-Modus: Mob-Wellen ohne Ende, Bosse reihum und immer staerker, Ende erst beim Tod */
  endless?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const petImgRef = useRef<HTMLImageElement | null>(null);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const isMobile =
    isNative ||
    (typeof window !== "undefined" &&
      (window.matchMedia?.("(pointer: coarse)").matches || window.innerWidth <= 920));

  const [isPortrait, setIsPortrait] = useState(
    () => typeof window !== "undefined" && window.innerHeight > window.innerWidth,
  );
  const [countdown, setCountdown] = useState<"3" | "2" | "1" | "FIGHT!" | null>("3");
  const [bossIntroBanner, setBossIntroBanner] = useState(false);
  const [manualPaused, setManualPaused] = useState(false);
  const [comboBookOpen, setComboBookOpen] = useState(false);
  const [muted, setMuted] = useState(isSfxMuted);
  // X braucht einen zweiten Tap innerhalb von 3 s -> kein versehentliches Verlassen neben dem Ton-Knopf
  const [confirmExit, setConfirmExit] = useState(false);
  useEffect(() => {
    if (!confirmExit) return;
    const t = setTimeout(() => setConfirmExit(false), 3000);
    return () => clearTimeout(t);
  }, [confirmExit]);
  const [joyState, setJoyState] = useState<{
    active: boolean;
    baseX: number;
    baseY: number;
    knobX: number;
    knobY: number;
  }>({ active: false, baseX: 0, baseY: 0, knobX: 0, knobY: 0 });
  const joyPointerIdRef = useRef<number | null>(null);
  const joyCenterRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const joyVecRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const joyKnobRef = useRef<HTMLDivElement | null>(null);

  const resetJoy = useCallback(() => {
    joyPointerIdRef.current = null;
    joyVecRef.current = { x: 0, y: 0 };
    if (gRef.current) gRef.current.pointerActive = false;
    setJoyState((prev) => (prev.active ? { active: false, baseX: 0, baseY: 0, knobX: 0, knobY: 0 } : prev));
  }, []);

  // Aktueller Boss (im Endlos-Modus wechselt er pro Welle; Spiel-Loop meldet Wechsel ueber setCurDiff)
  const startDifficulty = difficulty;
  const [curDiff, setCurDiff] = useState<BossDifficulty>(difficulty);
  const [curVariant, setCurVariant] = useState(0);
  const [curSkin, setCurSkin] = useState<number>(difficulty);
  const boss = BOSSES[curDiff];
  const bossName =
    (curVariant > 0 ? tb(`endless.variants.${curVariant}`) : "") + tb(`bosses.${curSkin}.name`, { defaultValue: boss.name });
  const upName = (id: string, fallback: string) => tb(`upgrades.${id}.name`, { defaultValue: fallback });

  // Landscape-Vollbild auf Handy aktivieren + Orientierung ueberwachen
  useEffect(() => {
    const onResize = () => setIsPortrait(window.innerHeight > window.innerWidth);
    window.addEventListener("resize", onResize);
    if (isMobile) {
      setLandscapeMode(true);
      document.body.style.overflow = "hidden";
    } else {
      wrapRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    return () => {
      window.removeEventListener("resize", onResize);
      if (isMobile) {
        setLandscapeMode(false);
        document.body.style.overflow = "";
      }
    };
  }, [isMobile]);

  // 3, 2, 1, FIGHT! Countdown beim Kampfstart (genug Zeit zum Handy-Drehen!)
  useEffect(() => {
    sfx.tap();
    const t1 = window.setTimeout(() => {
      sfx.tap();
      setCountdown("2");
    }, 900);
    const t2 = window.setTimeout(() => {
      sfx.tap();
      setCountdown("1");
    }, 1800);
    const t3 = window.setTimeout(() => {
      sfx.win();
      setCountdown("FIGHT!");
      if (gRef.current) gRef.current.countdownActive = false;
      startArenaMusic(difficulty, "mobs");
    }, 2700);
    const t4 = window.setTimeout(() => {
      setCountdown(null);
    }, 3300);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
      stopArenaMusic();
    };
  }, [difficulty]);

  const [levelChoices, setLevelChoices] = useState<UpgradeDef[] | null>(null);
  const openComboBook = useCallback(() => {
    setComboBookOpen(true);
    if (gRef.current) gRef.current.paused = true;
  }, []);
  const closeComboBook = useCallback(() => {
    setComboBookOpen(false);
    if (gRef.current && !manualPaused && !levelChoices) {
      gRef.current.paused = false;
    }
  }, [manualPaused, levelChoices]);
  const [rerollsLeft, setRerollsLeft] = useState(2);
  const [endOverlay, setEndOverlay] = useState<ArenaFinishPayload | null>(null);

  const togglePause = useCallback(() => {
    const g = gRef.current;
    if (!g || g.ended || g.countdownActive) return;
    setLevelChoices((lc) => {
      if (lc) return lc; // waehrend Level-Up-Auswahl nicht manuell entpausieren
      setManualPaused((prev) => {
        const next = !prev;
        g.paused = next;
        if (next) {
          g.keys.clear();
          resetJoy();
        }
        return next;
      });
      return lc;
    });
  }, [resetJoy]);
  const togglePauseRef = useRef(togglePause);
  togglePauseRef.current = togglePause;

  // Joystick sicher zuruecksetzen bei Level-Up, Kampfende, Fenster-Blur oder globalem Pointer-Ende
  useEffect(() => {
    if (levelChoices || endOverlay) resetJoy();
  }, [levelChoices, endOverlay, resetJoy]);

  // Nach dem Drehen liegt der Joystick an der falschen Stelle oder ausserhalb des Bildes
  useEffect(() => {
    resetJoy();
  }, [isPortrait, resetJoy]);

  useEffect(() => {
    const onGlobalPointerEnd = (e: PointerEvent) => {
      if (joyPointerIdRef.current !== null && e.pointerId === joyPointerIdRef.current) {
        resetJoy();
      }
    };
    const onVisibility = () => {
      if (document.hidden) resetJoy();
    };
    window.addEventListener("pointerup", onGlobalPointerEnd);
    window.addEventListener("pointercancel", onGlobalPointerEnd);
    window.addEventListener("blur", resetJoy);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pointerup", onGlobalPointerEnd);
      window.removeEventListener("pointercancel", onGlobalPointerEnd);
      window.removeEventListener("blur", resetJoy);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [resetJoy]);
  const [runMod] = useState<RunModId>(() => {
    const pool: RunModId[] = ["normal", "bloodmoon", "glasscannon", "turbodash", "treasure"];
    return pool[Math.floor(Math.random() * pool.length)];
  });
  const [hud, setHud] = useState<HudSnapshot>({
    phase: "mobs",
    mobsKilled: 0,
    mobsTotal: boss.mobWaveCount,
    petHp: petMaxHp,
    petMaxHp,
    shields: equipCount >= 3 ? 1 : 0,
    bossHp: bossMaxHp,
    bossMaxHp,
    enraged: false,
    level: 1,
    xp: 0,
    xpNext: 95,
    ultPct: 0,
    dashReadyPct: 100,
    elapsedSec: 0,
    kills: 0,
    upgrades: {},
    runMod,
    wave: 1,
  });

  const gRef = useRef<{
    paused: boolean;
    countdownActive: boolean;
    ended: boolean;
    phase: "mobs" | "boss_intro" | "boss" | "boss_dying" | "room_warp";
    mobsSpawned: number;
    mobsKilled: number;
    mobsTotal: number;
    mobSpawnCd: number;
    bossIntroLeft: number;
    transitionLeft: number;
    transitionTotal: number;
    deathBurstCd: number;
    warpSwapped: boolean;
    elapsedMs: number;
    px: number;
    py: number;
    pvx: number;
    pvy: number;
    facingLeft: boolean;
    walkPhase: number;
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
    boomerangCd: number;
    whipCd: number;
    frostCd: number;
    meteorCd: number;
    beamCd: number;
    droneCd: number;
    poisonCd: number;
    sawCd: number;
    missileCd: number;
    holeCd: number;
    rainCd: number;
    mineCd: number;
    flameCd: number;
    wolfCd: number;
    turretCd: number;
    axeCd: number;
    chakramCd: number;
    cloneFireCd: number;
    clockCd: number;
    clockAngle: number;
    pentagramCd: number;
    pentagramFx: number;
    shurikenCd: number;
    railgunCd: number;
    tornadoCd: number;
    chainCd: number;
    quakeCd: number;
    orbCd: number;
    garlicTickCd: number;
    droneAngle: number;
    shieldRegenCd: number;
    bossSlowLeft: number;
    petSlowLeft: number;
    level: number;
    xp: number;
    xpNext: number;
    upgrades: Partial<Record<UpgradeId, number>>;
    upgradesPicked: UpgradeId[];
    bx: number;
    by: number;
    bHp: number;
    bMaxHp: number;
    bR: number;
    enraged: boolean;
    bHitFlash: number;
    bAttackCd: number;
    bPatternIdx: number;
    bLastPattern: number;
    bChargeWarn: number;
    bChargeLeft: number;
    bChargeTotal: number;
    bChargeCombo: number;
    bChargeTx: number;
    bChargeTy: number;
    bTpLeft: number;
    bTpMoved: boolean;
    bTpFromX: number;
    bTpFromY: number;
    bTpToX: number;
    bTpToY: number;
    bShotgunWarn: number;
    bShotgunAng: number;
    bShotgunBursts: number;
    bShotgunBurstCd: number;
    bShotgunVisual: number;
    bShotgunRecoil: number;
    magnetPullLeft: number;
    globalMagnetLeft: number;
    bossMagnetFired: boolean;
    pendingBossClear: boolean;
    bHopCd: number;
    bHopLeft: number;
    bHopVx: number;
    bHopVy: number;
    bHopH: number;
    bLaneVx: number;
    bLaneVy: number;
    bOrbitAng: number;
    bShieldLeft: number;
    bSpecialCd: number;
    bTimeFreezeLeft: number;
    bStealthLeft: number;
    shrineBuffActive: boolean;
    eventSpawnCd: number;
    eliteChestsDropped: number;
    waveEventTriggered: number;
    arenaEvents: ArenaEventObj[];
    mines: PlayerMine[];
    turrets: PlayerTurret[];
    wolves: SpiritWolf[];
    tornadoes: { x: number; y: number; vx: number; vy: number; r: number; life: number; maxLife: number; thunder: boolean; zapCd: number }[];
    plasmaOrbs: { x: number; y: number; vx: number; vy: number; r: number; life: number; maxLife: number; tesla: boolean; zapCd: number }[];
    cloneTrail: { x: number; y: number; facingLeft: boolean }[];
    bullets: Bullet[];
    particles: Particle[];
    minions: Minion[];
    zones: HazardZone[];
    bossLines: BossLine[];
    lasers: LaserBeam[];
    gems: Gem[];
    floats: FloatText[];
    lightnings: LightningFx[];
    novas: NovaFx[];
    ghosts: DashGhost[];
    teleportTrails: { x1: number; y1: number; x2: number; y2: number; life: number; maxLife: number }[];
    smokeClouds: SmokeCloud[];
    lavas: PlayerLava[];
    whips: WhipFx[];
    pBeams: PlayerBeamFx[];
    dmgDealt: number;
    kills: number;
    nextId: number;
    shake: number;
    screenFlash: number;
    screenFlashCol: string;
    ambient: { x: number; y: number; vx: number; vy: number; s: number }[];
    keys: Set<string>;
    pointerActive: boolean;
    pointerX: number;
    pointerY: number;
    wantDash: boolean;
    wantUlt: boolean;
  } | null>(null);

  // Transparentes Pet-Sprite ohne Hintergrund laden!
  useEffect(() => {
    if (!petImage) {
      petImgRef.current = null;
      return;
    }
    const img = new Image();
    img.src = stripPetBackground(petImage);
    img.onload = () => {
      petImgRef.current = img;
    };
  }, [petImage]);

  useEffect(() => {
    const [str, agi, intel] = petStats;
    // Im Endlos-Modus wechselt der Boss pro Welle -> alle Boss-Muster lesen diese Variable
    let difficulty: BossDifficulty = startDifficulty;
    const baseDashCd = Math.max(1.3, 2.5 - agi * 0.008);

    const g = {
      paused: false,
      countdownActive: true,
      ended: false,
      phase: "mobs" as "mobs" | "boss_intro" | "boss" | "boss_dying" | "room_warp",
      wave: 1,
      variant: 0,
      skin: startDifficulty as number,
      mobsSpawned: 0,
      mobsKilled: 0,
      mobsTotal: BOSSES[startDifficulty].mobWaveCount,
      mobSpawnCd: 0.4,
      bossIntroLeft: 0,
      transitionLeft: 0,
      transitionTotal: 1,
      deathBurstCd: 0,
      warpSwapped: false,
      elapsedMs: 0,
      px: W * 0.25,
      py: H * 0.5,
      pvx: 0,
      pvy: 0,
      facingLeft: false,
      walkPhase: 0,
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
      boomerangCd: 1.5,
      whipCd: 1.4,
      frostCd: 1.8,
      meteorCd: 2.8,
      beamCd: 2.4,
      droneCd: 0.65,
      poisonCd: 2.3,
      sawCd: 1.8,
      missileCd: 1.6,
      holeCd: 3.4,
      rainCd: 2.1,
      mineCd: 1.5,
      flameCd: 0.35,
      wolfCd: 2.2,
      turretCd: 3.4,
      axeCd: 1.6,
      chakramCd: 1.9,
      cloneFireCd: 0.45,
      clockCd: 1.5,
      clockAngle: 0,
      pentagramCd: 11,
      pentagramFx: 0,
      shurikenCd: 0.7,
      railgunCd: 2.2,
      tornadoCd: 2.8,
      chainCd: 1.3,
      quakeCd: 2.6,
      orbCd: 3.0,
      garlicTickCd: 0.35,
      droneAngle: 0,
      shieldRegenCd: 12,
      bossSlowLeft: 0,
      petSlowLeft: 0,
      level: 1,
      xp: 0,
      xpNext: 95,
      upgrades: {} as Partial<Record<UpgradeId, number>>,
      upgradesPicked: [] as UpgradeId[],
      bx: W * 0.75,
      by: H * 0.5,
      bHp: bossMaxHp,
      bMaxHp: bossMaxHp,
      bR: difficulty === 0 ? 30 : difficulty === 1 ? 33 : 36,
      enraged: false,
      bHitFlash: 0,
      bAttackCd: 1.4,
      bPatternIdx: 0,
      bLastPattern: -1,
      bChargeWarn: 0,
      bChargeLeft: 0,
      bChargeTotal: 0.45,
      bChargeCombo: 0,
      bChargeTx: 0,
      bChargeTy: 0,
      bTpLeft: 0,
      bTpMoved: false,
      bTpFromX: 0,
      bTpFromY: 0,
      bTpToX: 0,
      bTpToY: 0,
      bShotgunWarn: 0,
      bShotgunAng: 0,
      bShotgunBursts: 0,
      bShotgunBurstCd: 0,
      bShotgunVisual: 0,
      bShotgunRecoil: 0,
      magnetPullLeft: 0,
      globalMagnetLeft: 0,
      bossMagnetFired: false,
      pendingBossClear: false,
      bHopCd: 0.9,
      bHopLeft: 0,
      bHopVx: 0,
      bHopVy: 0,
      bHopH: 0,
      bLaneVx: -195,
      bLaneVy: 65,
      bOrbitAng: 0,
      bShieldLeft: 0,
      bSpecialCd: 3.4,
      bTimeFreezeLeft: 0,
      bStealthLeft: 0,
      shrineBuffActive: false,
      eventSpawnCd: runMod === "treasure" ? 13 : 20,
      eliteChestsDropped: 0,
      waveEventTriggered: 0,
      arenaEvents: [] as ArenaEventObj[],
      mines: [] as PlayerMine[],
      turrets: [] as PlayerTurret[],
      wolves: [] as SpiritWolf[],
      tornadoes: [] as { x: number; y: number; vx: number; vy: number; r: number; life: number; maxLife: number; thunder: boolean; zapCd: number }[],
      plasmaOrbs: [] as { x: number; y: number; vx: number; vy: number; r: number; life: number; maxLife: number; tesla: boolean; zapCd: number }[],
      cloneTrail: [] as { x: number; y: number; facingLeft: boolean }[],
      bullets: [] as Bullet[],
      particles: [] as Particle[],
      minions: [] as Minion[],
      zones: [] as HazardZone[],
      bossLines: [] as BossLine[],
      lasers: [] as LaserBeam[],
      gems: [] as Gem[],
      floats: [] as FloatText[],
      lightnings: [] as LightningFx[],
      novas: [] as NovaFx[],
      ghosts: [] as DashGhost[],
      teleportTrails: [] as { x1: number; y1: number; x2: number; y2: number; life: number; maxLife: number }[],
      smokeClouds: [] as SmokeCloud[],
      lavas: [] as PlayerLava[],
      whips: [] as WhipFx[],
      pBeams: [] as PlayerBeamFx[],
      dmgDealt: 0,
      kills: 0,
      nextId: 1,
      shake: 0,
      screenFlash: 0,
      screenFlashCol: "#ffffff",
      ambient: Array.from({ length: 22 }, () => ({
        x: WALL + Math.random() * (W - WALL * 2),
        y: WALL + Math.random() * (H - WALL * 2),
        vx: (Math.random() - 0.5) * 14,
        vy: difficulty === 2 ? 16 + Math.random() * 18 : -8 - Math.random() * 12,
        s: 2 + Math.floor(Math.random() * 2),
      })),
      keys: new Set<string>(),
      pointerActive: false,
      pointerX: W * 0.25,
      pointerY: H * 0.5,
      wantDash: false,
      wantUlt: false,
      // Boss-Signaturen: eigene Arena-Regel + eigenes Muster pro Boss (siehe bossSignatures.ts)
      sig: createSig(startDifficulty),
    };
    gRef.current = g;

    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "p" || k === "escape") {
        e.preventDefault();
        togglePauseRef.current();
        return;
      }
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

    function spawnParticles(x: number, y: number, color: string, count: number, speed = 85, size = 3) {
      for (let i = 0; i < count; i++) {
        if (g.particles.length > 140) break;
        const a = Math.random() * Math.PI * 2;
        const sp = speed * (0.35 + Math.random() * 0.85);
        const life = 0.22 + Math.random() * 0.28;
        g.particles.push({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          size: size + (Math.random() < 0.35 ? 1 : 0),
          color,
          life,
          maxLife: life,
        });
      }
    }

    function addFloat(x: number, y: number, text: string, color: string, big = false) {
      if (!big && g.floats.length > 42) return;
      g.floats.push({ x, y, text, color, life: big ? 0.9 : 0.6, big });
    }

    function damageBoss(amount: number, color = "#fde047", hitX = g.bx, hitY = g.by) {
      if (g.ended || g.phase !== "boss" || g.bHp <= 0) return;
      const modMult = (runMod === "glasscannon" ? 1.35 : 1) * (g.shrineBuffActive ? 1.3 : 1) * (g.bShieldLeft > 0 ? 0.45 : 1);
      const dmg = Math.max(1, Math.round(amount * modMult));
      g.bHp = Math.max(0, g.bHp - dmg);
      g.dmgDealt += dmg;
      g.bHitFlash = 0.08;
      sigOnBossDamaged(sigHost, dmg);
      g.ult = Math.min(100, g.ult + Math.min(2.8, dmg * 0.045));
      spawnParticles(hitX, hitY, color, 4, 95, 2.5);
      if (Math.random() < 0.6) {
        addFloat(g.bx + (Math.random() - 0.5) * 30, g.by - g.bR - 4, `${dmg}`, color);
      }
      if (Math.random() < 0.24) {
        const ang = Math.random() * Math.PI * 2;
        g.gems.push({
          x: Math.max(WALL + 14, Math.min(W - WALL - 14, g.bx + Math.cos(ang) * (g.bR + 20))),
          y: Math.max(WALL + 14, Math.min(H - WALL - 14, g.by + Math.sin(ang) * (g.bR + 20))),
          val: 12,
          kind: "xp",
          phase: Math.random() * 6,
        });
      }
      if (!g.enraged && g.bHp > 0 && g.bHp <= g.bMaxHp * 0.5) {
        g.enraged = true;
        g.shake = 0.42;
        g.screenFlash = 0.35;
        g.screenFlashCol = "#ef4444";
        sfx.miss();
        addFloat(g.bx, g.by - g.bR - 16, tb("float.rage"), "#f87171", true);
        spawnParticles(g.bx, g.by, "#ef4444", 26, 175, 4);
        g.novas.push({ x: g.bx, y: g.by, r: 10, maxR: 165, color: "#ef4444", life: 0.48, maxLife: 0.48 });
      }
      if (g.bHp <= 0 && !g.ended && endless) {
        g.phase = "boss_dying";
        g.transitionTotal = 2.4; // 1.5s ruhiges Aufloesen + Magnet-Sog fuer alle Gems & Truhen vor Raumwechsel
        g.transitionLeft = 2.4;
        g.bossMagnetFired = false;
        g.pendingBossClear = true; // Arrays erst am Anfang des naechsten Frames leeren (verhindert Absturz/Freeze in laufenden Schleifen!)
        g.deathBurstCd = 0.05;
        g.bChargeWarn = 0;
        g.bChargeLeft = 0;
        g.bChargeCombo = 0;
        g.bTpLeft = 0;
        g.bShotgunWarn = 0;
        g.bShotgunBursts = 0;
        g.bShotgunVisual = 0;
        for (const b of g.bullets) {
          b.life = 0;
        }
        g.invuln = Math.max(g.invuln, 4.2);
        g.shake = 0;
        g.screenFlash = 0;
        sfx.win();
        addFloat(g.bx, g.by - g.bR - 18, tb("endless.bossDefeated"), "#fde047", true);
        return;
      }
      if (g.bHp <= 0 && !g.ended) {
        g.ended = true;
        spawnParticles(g.bx, g.by, "#fde047", 32, 190, 4);
        sfx.win();
        setEndOverlay({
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

    /** Endlos: naechste Welle mit dem naechsten (staerkeren) Boss, Upgrades bleiben, +25 % Leben */
    function nextWave() {
      // Verbliebene Gems im alten Raum vor dem Raumwechsel automatisch einsammeln
      for (const gem of g.gems) {
        if (gem.kind === "heart") {
          g.pHp = Math.min(g.pMaxHp, g.pHp + Math.round(g.pMaxHp * 0.14));
        } else {
          g.xp += gem.val;
        }
      }
      g.gems.length = 0;

      g.wave++;
      difficulty = endlessBoss(g.wave);
      g.skin = endlessSkin(g.wave);
      g.variant = endlessVariant(g.wave);
      const hp = Math.round(bossMaxHpFor(difficulty, petStats) * endlessBossScale(g.wave));
      g.bHp = hp;
      g.bMaxHp = hp;
      g.bR = g.skin >= 4 ? 34 : difficulty === 0 ? 30 : difficulty === 1 ? 33 : 36;
      g.bx = W * 0.75;
      g.by = H * 0.5;
      g.px = W * 0.28;
      g.py = H * 0.5;
      g.enraged = false;
      g.bHitFlash = 0;
      g.bAttackCd = 1.4;
      g.bPatternIdx = 0;
      g.bLastPattern = -1;
      g.bChargeWarn = 0;
      g.bChargeLeft = 0;
      g.bChargeCombo = 0;
      g.bTpLeft = 0;
      g.bShotgunWarn = 0;
      g.bShotgunBursts = 0;
      g.bShotgunVisual = 0;
      g.bHopCd = 0.9;
      g.bHopLeft = 0;
      g.bHopH = 0;
      g.bLaneVx = -195;
      g.bLaneVy = 65;
      g.bOrbitAng = 0;
      g.bShieldLeft = 0;
      g.bSpecialCd = 3.2;
      g.bTimeFreezeLeft = 0;
      g.bStealthLeft = 0;
      g.mobsSpawned = 0;
      g.mobsKilled = 0;
      g.mobsTotal = Math.round(BOSSES[difficulty].mobWaveCount * Math.min(1.8, 0.7 + g.wave * 0.08));
      g.mobSpawnCd = 1.6;
      g.waveEventTriggered = 0;
      g.zones.length = 0;
      g.bossLines.length = 0;
      g.lasers.length = 0;
      g.bullets.length = 0;
      g.lavas.length = 0;
      g.mines.length = 0;
      g.arenaEvents.length = 0;
      g.ghosts.length = 0;
      g.pHp = Math.min(g.pMaxHp, g.pHp + g.pMaxHp * 0.35);
      addFloat(g.px, g.py - 34, tb("endless.waveUp", { wave: g.wave }), "#fde047", true);
      setCurDiff(difficulty);
      setCurSkin(g.skin);
      setCurVariant(g.variant);
      if (g.xp >= g.xpNext) triggerLevelUp();
    }

    function damagePet(amount: number) {
      if (g.ended || g.invuln > 0 || g.dashLeft > 0 || g.phase === "boss_dying" || g.phase === "room_warp") return;
      if (g.shields > 0) {
        g.shields--;
        g.invuln = 0.65;
        g.shake = 0.18;
        sfx.tap();
        spawnParticles(g.px, g.py, "#38bdf8", 12, 110, 3);
        addFloat(g.px, g.py - 22, tb("float.shield"), "#38bdf8", true);
        return;
      }
      if (g.phase === "boss") sigOnPetHit(sigHost);
      const waveDmg = endless ? 1 + (g.wave - 1) * 0.1 : 1;
      const dmg = Math.max(4, Math.round(amount * (runMod === "glasscannon" ? 1.35 : 1) * waveDmg));
      g.pHp = Math.max(0, g.pHp - dmg);
      g.invuln = 0.6;
      g.shake = 0.26;
      sfx.miss();
      spawnParticles(g.px, g.py, "#f87171", 10, 100, 3);
      addFloat(g.px, g.py - 22, `-${dmg}`, "#f87171", true);
      if (g.pHp <= 0 && !g.ended) {
        g.ended = true;
        g.screenFlash = 0.45;
        g.screenFlashCol = "#ef4444";
        setEndOverlay({
          won: false,
          elapsedMs: Math.round(g.elapsedMs),
          petHpLeft: 0,
          bossHpLeft: Math.round(g.bHp),
          levelReached: g.level,
          upgradesPicked: [...g.upgradesPicked],
          dmgDealt: g.dmgDealt,
          kills: g.kills,
          ...(endless ? { wave: g.wave } : {}),
        });
      }
    }

    function triggerLevelUp() {
      g.level++;
      g.xp -= g.xpNext;
      g.xpNext = Math.round(g.xpNext * 1.45 + 32);
      const pool = ARENA_UPGRADES.filter((u) => (g.upgrades[u.id] ?? 0) < u.maxStacks);
      if (pool.length === 0) return;
      const shuffled = [...pool].sort(() => Math.random() - 0.5);
      g.paused = true;
      sfx.win();
      setLevelChoices(shuffled.slice(0, 3));
    }

    function defaultMinionBehavior(elite: boolean): Minion["behavior"] {
      // Jeder der 12 Bosse hat seine eigenen, unverwechselbaren Mob-Typen (auch in der Kampagne!)
      const r = Math.random();
      if (g.skin === 0) return elite ? "splitter" : r < 0.72 ? "hopper" : "chase";
      if (g.skin === 1) return r < 0.65 ? "orbiter" : "trail";
      if (g.skin === 2) return r < 0.42 ? "healer" : "dasher";
      if (g.skin === 3) return r < 0.48 ? "sniper" : "dasher";
      if (g.skin === 4) return elite ? "splitter" : r < 0.55 ? "trail" : "bomber";
      if (g.skin === 5) return r < 0.65 ? "shielded" : "dasher";
      if (g.skin === 6) return r < 0.55 ? "hopper" : "trail";
      if (g.skin === 7) return r < 0.52 ? "sniper" : "orbiter";
      if (g.skin === 8) return r < 0.55 ? "shielded" : "bomber";
      if (g.skin === 9) return r < 0.65 ? "teleporter" : "dasher";
      if (g.skin === 10) return r < 0.45 ? "healer" : "teleporter";
      if (g.skin === 11) return r < 0.55 ? "teleporter" : "sniper";
      return "chase";
    }

    function spawnMinion(
      x: number,
      y: number,
      elite = false,
      fromOutside = false,
      ignoreCap = false,
      behaviorOverride?: Minion["behavior"],
    ) {
      const cap =
        g.phase === "mobs"
          ? endless
            ? Math.min(18, 10 + Math.floor((g.wave - 1) * 1.2))
            : 10
          : endless
            ? Math.min(13, 9 + Math.floor((g.wave - 1) * 0.6))
            : 9;
      if (!ignoreCap && g.minions.length >= cap) return;
      const mobScale = endless ? endlessMobScale(g.wave) : 1;
      const mobSpdScale = endless ? 1 + Math.min(0.45, (g.wave - 1) * 0.055) : 1;
      const baseHp = Math.round((42 + difficulty * 24 + Math.round(str * 0.32)) * mobScale);
      const hp = elite ? Math.round(baseHp * 2.25) : baseHp;
      const behavior = behaviorOverride ?? defaultMinionBehavior(elite);
      const skinColor =
        g.skin === 4
          ? "#a3e635"
          : g.skin === 5
            ? "#ef4444"
            : g.skin === 6
              ? "#7dd3fc"
              : g.skin === 7
                ? "#f472b6"
                : g.skin === 8
                  ? "#f97316"
                  : g.skin === 9
                    ? "#22d3ee"
                    : g.skin === 10
                      ? "#fde047"
                      : g.skin === 11
                        ? "#c084fc"
                        : difficulty === 0
                          ? "#4ade80"
                          : difficulty === 1
                            ? "#c084fc"
                            : difficulty === 2
                              ? "#38bdf8"
                              : "#ef4444";
      g.minions.push({
        id: g.nextId++,
        x: fromOutside ? x : Math.max(WALL + 16, Math.min(W - WALL - 16, x)),
        y: fromOutside ? y : Math.max(WALL + 16, Math.min(H - WALL - 16, y)),
        hp,
        maxHp: hp,
        r: elite ? 16 : 12,
        speed:
          (difficulty === 0 ? 54 : difficulty === 1 ? 48 : difficulty === 2 ? 66 : 72) *
          (behavior === "dasher"
            ? 1.08
            : behavior === "bomber"
              ? 1.12
              : behavior === "shielded"
                ? 0.78
                : behavior === "sniper"
                  ? 0.85
                  : behavior === "healer"
                    ? 0.82
                    : 1) *
          (elite ? 0.92 : 1) *
          mobSpdScale,
        color: elite ? "#fde047" : skinColor,
        shootCd:
          behavior === "orbiter"
            ? 1.75
            : behavior === "sniper"
              ? 2.2 + Math.random() * 0.8
              : difficulty === 1 || difficulty === 3 || elite
                ? 2.1
                : 99,
        hitFlash: 0,
        elite,
        behavior,
        dashCd: behavior === "dasher" ? 1.4 + Math.random() * 1.1 : 99,
        dashLeft: 0,
        orbitDir: Math.random() < 0.5 ? 1 : -1,
        hopCd: behavior === "hopper" ? 0.5 + Math.random() * 0.7 : 99,
        hopLeft: 0,
        hopH: 0,
        shieldAng: 0,
        tpWarn: 0,
        trailCd: behavior === "trail" ? 0.9 + Math.random() * 0.5 : 99,
        auraCd: behavior === "healer" ? 1.8 + Math.random() * 1.0 : 99,
        auraFx: 0,
      });
      // Boss-eigener Mob-Typ (eigene KI & Optik) fuer einen Teil der Welle
      if (!behaviorOverride) initUniqueMob(g.minions[g.minions.length - 1], g.skin);
    }

    /** Liefert das aktuelle Hauptziel fuer Spieler-Waffen (Boss in Phase 2, naechster Mob in Phase 1) */
    function primaryTarget(): { x: number; y: number } {
      if (g.phase === "boss") return { x: g.bx, y: g.by };
      let best: { x: number; y: number } | null = null;
      let bestD = Infinity;
      for (const m of g.minions) {
        const d = Math.hypot(m.x - g.px, m.y - g.py);
        if (d < bestD) {
          bestD = d;
          best = { x: m.x, y: m.y };
        }
      }
      return best ?? { x: W * 0.72, y: H * 0.5 };
    }

    function leadPoint(sec: number): { x: number; y: number } {
      const mult = runMod === "turbodash" ? 1.35 : 1;
      return {
        x: Math.max(WALL + 36, Math.min(W - WALL - 36, g.px + g.pvx * sec * mult)),
        y: Math.max(WALL + 36, Math.min(H - WALL - 36, g.py + g.pvy * sec * mult)),
      };
    }

    function pickBossPattern(count: number): number {
      const dist = Math.hypot(g.px - g.bx, g.py - g.by);
      const weights: number[] = [];
      for (let i = 0; i < count; i++) {
        if (i === g.bLastPattern) {
          weights.push(0);
          continue;
        }
        let w = 1;
        // Distanz-Gefuehl fuer taktischere Boss-KI!
        if (difficulty === 3) {
          if (dist < 175 && (i === 1 || i === 0)) w = 2.1; // Nah: Schrotflinte / Rauchbombe
          else if (dist > 250 && (i === 2 || i === 3 || i === 4)) w = 1.9; // Fern: Pfeile / Scheinwerfer / Baerenfallen
        } else if (difficulty === 1 && dist < 170 && i === 3) {
          w = 1.8; // Staubsauger nah: Saug-Sog
        } else if (difficulty === 2 && dist > 230 && i === 0) {
          w = 1.8; // Dr. Pieks fern: Impfflug
        }
        weights.push(w);
      }
      const total = weights.reduce((a, b) => a + b, 0);
      let r = Math.random() * total;
      for (let i = 0; i < count; i++) {
        r -= weights[i];
        if (r <= 0) {
          g.bLastPattern = i;
          return i;
        }
      }
      g.bLastPattern = (g.bLastPattern + 1) % count;
      return g.bLastPattern;
    }

    function fireBossPattern() {
      // Jeder Boss (0-3 Kampagne, 4-11 Endlos) hat sein eigenes festes Angriffsset (kein difficulty-Wechsel mehr!)
      const patternCount = g.skin >= 4 ? 4 : difficulty === 3 ? 6 : 4;
      const p = pickBossPattern(patternCount);
      g.bPatternIdx++;
      // Signatur-Attacke des Bosses ersetzt eines seiner Standard-Muster
      if (sigPattern(sigHost, p)) {
        g.bAttackCd = (g.enraged ? 1.5 : 1.95) * (endless ? Math.max(0.76, 1 - (g.wave - 1) * 0.028) : 1);
        return;
      }
      const lead = leadPoint(0.32);
      const angToPet = Math.atan2(g.py - g.by, g.px - g.bx);
      const angLead = Math.atan2(lead.y - g.by, lead.x - g.bx);
      const rage = g.enraged;
      const baseDmg = difficulty === 0 ? 20 : difficulty === 1 ? 28 : difficulty === 2 ? 34 : 40;
      const waveCdMult = endless ? Math.max(0.76, 1 - (g.wave - 1) * 0.028) : 1;

      // === ENDLOS-BOSSE 4-7 MIT EINZIGARTIGEN FAEHIGKEITEN ===
      if (g.skin === 4) {
        // 4: GIFT-KRAKE — Echte Tentakel-Peitschen, Tinten-Wolke, Saeure-Geysir & Quallen-Brut
        if (p === 0) {
          const arms = rage ? 4 : 3;
          for (let arm = 0; arm < arms; arm++) {
            const a = angLead - 0.65 + (1.3 * arm) / Math.max(1, arms - 1);
            const len = 340;
            g.bossLines.push({
              x1: g.bx,
              y1: g.by,
              x2: Math.max(WALL, Math.min(W - WALL, g.bx + Math.cos(a) * len)),
              y2: Math.max(WALL, Math.min(H - WALL, g.by + Math.sin(a) * len)),
              warnLeft: 0.65,
              warnTotal: 0.65,
              activeLeft: 0.55,
              width: 14,
              kind: "tentacle",
              color: "#a3e635",
              dmg: baseDmg,
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.tentacleWhip"), "#a3e635", true);
          sfx.slimePop();
        } else if (p === 1) {
          g.smokeClouds.push({ x: g.bx, y: g.by, r: 95, life: 4.5, maxLife: 4.5, seed: Math.random() * 100 });
          g.smokeClouds.push({ x: g.px, y: g.py, r: 78, life: 4.0, maxLife: 4.0, seed: Math.random() * 100 });
          for (let i = 0; i < (rage ? 4 : 3); i++) {
            const a = (Math.PI * 2 * i) / (rage ? 4 : 3) + Math.random() * 0.5;
            const zx = Math.max(WALL + 44, Math.min(W - WALL - 44, lead.x + Math.cos(a) * 68));
            const zy = Math.max(WALL + 44, Math.min(H - WALL - 44, lead.y + Math.sin(a) * 58));
            g.zones.push({ x: zx, y: zy, r: 40, warnLeft: 0.85, warnTotal: 0.85, activeLeft: 4.2, kind: "puddle", dmg: baseDmg });
          }
          g.bChargeWarn = 0.48;
          g.bChargeLeft = 0.42;
          g.bChargeTotal = 0.42;
          g.bChargeTx = lead.x;
          g.bChargeTy = lead.y;
          addFloat(g.bx, g.by - g.bR - 14, tb("float.inkCloud"), "#c084fc", true);
          sfx.smokeBomb();
        } else if (p === 2) {
          const cnt = rage ? 6 : 4;
          for (let i = 0; i < cnt; i++) {
            const a = angToPet - 0.9 + (1.8 * i) / Math.max(1, cnt - 1);
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * (rage ? 175 : 150),
              vy: Math.sin(a) * (rage ? 175 : 150),
              r: 11,
              dmg: baseDmg + 3,
              fromBoss: true,
              style: "jelly",
              splitOnExpire: true,
              color: "#22c55e",
              life: 0.95,
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.acidGeyser"), "#4ade80", true);
          sfx.slimePuddle();
        } else {
          for (let i = 0; i < (rage ? 4 : 3); i++) {
            const a = (Math.PI * 2 * i) / (rage ? 4 : 3);
            spawnMinion(g.bx + Math.cos(a) * 48, g.by + Math.sin(a) * 48, i === 0 && rage, false, true, "bomber");
          }
          const ring = rage ? 14 : 10;
          for (let i = 0; i < ring; i++) {
            const a = (Math.PI * 2 * i) / ring;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * 165,
              vy: Math.sin(a) * 165,
              r: 6.5,
              dmg: baseDmg - 2,
              fromBoss: true,
              style: "jelly",
              color: "#a855f7",
              life: 3.0,
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.jellySwarm"), "#c084fc", true);
          sfx.slimePop();
        }
        g.bAttackCd = (rage ? 1.55 : 2.0) * waveCdMult;
        return;
      }

      if (g.skin === 5) {
        // 5: ROBO-MAEHER — Klingen-Sturm, Turbo-Maeher, Saug-Schredder & Rasen-Salve
        if (p === 0) {
          const cnt = rage ? 8 : 6;
          for (let i = 0; i < cnt; i++) {
            const a = (Math.PI * 2 * i) / cnt + angToPet;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * (rage ? 205 : 175),
              vy: Math.sin(a) * (rage ? 205 : 175),
              r: 8.5,
              dmg: baseDmg + 2,
              fromBoss: true,
              style: "sawblade",
              bounces: 3,
              color: "#e2e8f0",
              life: 4.2,
            });
          }
          g.novas.push({ x: g.bx, y: g.by, r: 10, maxR: 135, color: "#ef4444", life: 0.4, maxLife: 0.4 });
          addFloat(g.bx, g.by - g.bR - 14, tb("float.bladeStorm"), "#f87171", true);
          sfx.bolaSpin();
        } else if (p === 1) {
          g.bChargeWarn = 0.42;
          g.bChargeLeft = 0.44;
          g.bChargeTotal = 0.44;
          g.bChargeCombo = rage ? 2 : 1;
          g.bChargeTx = lead.x;
          g.bChargeTy = lead.y;
          for (let i = 0; i < 8; i++) {
            const a = angToPet + Math.PI + (Math.random() - 0.5) * 1.4;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * (130 + Math.random() * 65),
              vy: Math.sin(a) * (130 + Math.random() * 65),
              r: 6,
              dmg: baseDmg - 4,
              fromBoss: true,
              style: "grass_blade",
              color: "#4ade80",
              life: 2.3,
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.mowerCharge"), "#fde047", true);
          sfx.ecgWarn();
        } else if (p === 2) {
          g.magnetPullLeft = rage ? 2.0 : 1.65;
          for (let i = 0; i < 2; i++) {
            g.lasers.push({
              angle: angToPet + (Math.PI * i) / 2,
              rotSpeed: (i === 0 ? 1 : -1) * (rage ? 0.58 : 0.42),
              warnLeft: 0.9,
              activeLeft: 2.1,
              double: true,
              kind: "electric",
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.shredderPull"), "#facc15", true);
          sfx.vacuumSuck();
        } else {
          const cnt = rage ? 9 : 7;
          for (let i = 0; i < cnt; i++) {
            const a = angLead - 0.65 + (1.3 * i) / Math.max(1, cnt - 1);
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * 235,
              vy: Math.sin(a) * 235,
              r: 6.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "grass_blade",
              color: i % 2 === 0 ? "#ef4444" : "#facc15",
              life: 2.6,
            });
          }
          spawnMinion(g.bx - 42, g.by, false, false, true, "dasher");
          spawnMinion(g.bx + 42, g.by, false, false, true, "dasher");
          addFloat(g.bx, g.by - g.bR - 14, tb("float.grassBarrage"), "#4ade80", true);
          sfx.shotgun();
        }
        g.bAttackCd = (rage ? 1.48 : 1.92) * waveCdMult;
        return;
      }

      if (g.skin === 6) {
        // 6: EIS-YETI — Rollender Riesen-Schneeball + Glatteis, Eiszapfen-Welle, Blizzard & Frost-Rudel
        if (p === 0) {
          // 2-3 riesige rollende Schneebaelle, die beim Rollen wachsen & an der Wand zerspringen!
          const balls = rage ? 3 : 2;
          for (let i = 0; i < balls; i++) {
            const a = angLead + (i - (balls - 1) / 2) * 0.42;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * 145,
              vy: Math.sin(a) * 145,
              r: 10,
              dmg: baseDmg + 4,
              fromBoss: true,
              style: "snowball",
              color: "#e0f2fe",
              life: 4.5,
            });
          }
          // Rutschige Glatteis-Platten am Boden statt Baerenfallen!
          const zCnt = rage ? 4 : 3;
          for (let i = 0; i < zCnt; i++) {
            const a = (Math.PI * 2 * i) / zCnt + Math.random() * 0.4;
            const zx = Math.max(WALL + 46, Math.min(W - WALL - 46, lead.x + Math.cos(a) * 82));
            const zy = Math.max(WALL + 46, Math.min(H - WALL - 46, lead.y + Math.sin(a) * 66));
            g.zones.push({ x: zx, y: zy, r: 44, warnLeft: 0.45, warnTotal: 0.45, activeLeft: 5.5, kind: "ice_patch", dmg: 0 });
          }
          g.shake = 0.28;
          addFloat(g.bx, g.by - g.bR - 14, tb("float.avalanche"), "#7dd3fc", true);
          sfx.slimeSlam();
        } else if (p === 1) {
          const cnt = rage ? 11 : 8;
          for (let waveIdx = 0; waveIdx < 2; waveIdx++) {
            const spd = waveIdx === 0 ? 185 : 240;
            for (let i = 0; i < cnt; i++) {
              const a = angLead - 0.95 + (1.9 * i) / Math.max(1, cnt - 1) + waveIdx * 0.09;
              g.bullets.push({
                x: g.bx,
                y: g.by,
                vx: Math.cos(a) * spd,
                vy: Math.sin(a) * spd,
                r: 6.5,
                dmg: baseDmg,
                fromBoss: true,
                style: "icicle",
                color: waveIdx === 0 ? "#bae6fd" : "#38bdf8",
                life: 2.8,
              });
            }
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.icicleFan"), "#38bdf8", true);
          sfx.arrowShot();
        } else if (p === 2) {
          const cnt = rage ? 20 : 15;
          for (let i = 0; i < cnt; i++) {
            const a = (Math.PI * 2 * i) / cnt + g.elapsedMs * 0.0028;
            const spd = 125 + (i % 3) * 35;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * spd,
              vy: Math.sin(a) * spd,
              r: 6.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "icicle",
              color: "#7dd3fc",
              life: 3.5,
            });
          }
          g.novas.push({ x: g.bx, y: g.by, r: 12, maxR: 175, color: "#7dd3fc", life: 0.45, maxLife: 0.45 });
          addFloat(g.bx, g.by - g.bR - 14, tb("float.blizzard"), "#e0f2fe", true);
          sfx.medGas();
        } else {
          for (let i = 0; i < (rage ? 4 : 3); i++) {
            const a = (Math.PI * 2 * i) / (rage ? 4 : 3);
            spawnMinion(g.bx + Math.cos(a) * 50, g.by + Math.sin(a) * 50, i === 0 && rage, false, true, "dasher");
          }
          for (let i = 0; i < 4; i++) {
            const a = angToPet - 0.6 + (1.2 * i) / 3;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * 145,
              vy: Math.sin(a) * 145,
              r: 6.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "icicle",
              homing: 1.35,
              color: "#60a5fa",
              life: 3.1,
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.frostPack"), "#60a5fa", true);
          sfx.teleport();
        }
        g.bAttackCd = (rage ? 1.48 : 1.92) * waveCdMult;
        return;
      }

      if (g.skin === 7) {
        // 7: KRISTALL-DRACHE — Prisma-Strahl, Kristall-Atem, Drachen-Sturzflug & Splitter-Schwarm
        if (p === 0) {
          const beams = rage ? 3 : 2;
          for (let i = 0; i < beams; i++) {
            g.lasers.push({
              angle: angToPet + (Math.PI * i) / beams,
              rotSpeed: (i % 2 === 0 ? 1 : -1) * (rage ? 0.56 : 0.42),
              warnLeft: 0.9,
              activeLeft: 2.3,
              double: true,
              kind: "spotlight",
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.prismBeams"), "#f472b6", true);
          sfx.spotlight();
        } else if (p === 1) {
          const cnt = rage ? 16 : 12;
          for (let i = 0; i < cnt; i++) {
            const a = angLead + (Math.random() - 0.5) * 0.85;
            const spd = 160 + Math.random() * 105;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * spd,
              vy: Math.sin(a) * spd,
              r: 6.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "crystal",
              bounces: 1,
              color: i % 2 === 0 ? "#2dd4bf" : "#f472b6",
              life: 3.2,
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.crystalBreath"), "#2dd4bf", true);
          sfx.syringeThrow();
        } else if (p === 2) {
          g.bChargeWarn = 0.42;
          g.bChargeLeft = 0.44;
          g.bChargeTotal = 0.44;
          g.bChargeTx = lead.x;
          g.bChargeTy = lead.y;
          for (let i = 0; i < (rage ? 5 : 4); i++) {
            const frac = (i + 1) / (rage ? 6 : 5);
            const zx = g.bx + (lead.x - g.bx) * frac + (Math.random() - 0.5) * 50;
            const zy = g.by + (lead.y - g.by) * frac + (Math.random() - 0.5) * 50;
            g.zones.push({
              x: Math.max(WALL + 42, Math.min(W - WALL - 42, zx)),
              y: Math.max(WALL + 42, Math.min(H - WALL - 42, zy)),
              r: 38,
              warnLeft: 0.75 + i * 0.1,
              warnTotal: 0.75 + i * 0.1,
              activeLeft: 2.8,
              kind: "med_gas",
              dmg: baseDmg + 3,
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.dragonDive"), "#fde047", true);
          sfx.ecgWarn();
        } else {
          for (let i = 0; i < 2; i++) {
            spawnMinion(g.bx + (i === 0 ? -44 : 44), g.by, rage && i === 0, false, true, "orbiter");
          }
          const ring = rage ? 16 : 12;
          for (let i = 0; i < ring; i++) {
            const a = (Math.PI * 2 * i) / ring + angToPet;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * 190,
              vy: Math.sin(a) * 190,
              r: 7,
              dmg: baseDmg,
              fromBoss: true,
              style: "crystal",
              color: i % 2 === 0 ? "#99f6e4" : "#f472b6",
              life: 3.1,
            });
          }
          g.novas.push({ x: g.bx, y: g.by, r: 10, maxR: 155, color: "#2dd4bf", life: 0.42, maxLife: 0.42 });
          addFloat(g.bx, g.by - g.bR - 14, tb("float.shardSwarm"), "#99f6e4", true);
          sfx.bolaSpin();
        }
        g.bAttackCd = (rage ? 1.45 : 1.88) * waveCdMult;
        return;
      }

      // === SPEZIAL-ENDLOS-BOSSE 8-11 MIT EINZIGARTIGEN FAEHIGKEITEN ===
      if (g.skin === 8) {
        // 8: MAGMA-GOLEM — Gezackte Vulkan-Lava-Risse, Lava-Kreuz, Vulkan-Beben & Feuer-Imps
        if (p === 0) {
          const cracks = rage ? 4 : 3;
          for (let i = 0; i < cracks; i++) {
            const a = angLead + (i - (cracks - 1) / 2) * 0.55;
            g.bossLines.push({
              x1: g.bx,
              y1: g.by,
              x2: Math.max(WALL, Math.min(W - WALL, g.bx + Math.cos(a) * 420)),
              y2: Math.max(WALL, Math.min(H - WALL, g.by + Math.sin(a) * 420)),
              warnLeft: 0.78,
              warnTotal: 0.78,
              activeLeft: 0.7,
              width: 16,
              kind: "lava_crack",
              color: "#f97316",
              dmg: baseDmg + 4,
            });
          }
          g.shake = 0.28;
          addFloat(g.bx, g.by - g.bR - 14, tb("float.meteorHail"), "#f97316", true);
          sfx.slimeSlam();
        } else if (p === 1) {
          const baseAng = g.elapsedMs * 0.002 + g.bPatternIdx * 0.45;
          const layers = rage ? 5 : 4;
          for (let arm = 0; arm < 4; arm++) {
            const a = baseAng + (arm * Math.PI) / 2;
            for (let k = 0; k < layers; k++) {
              const spd = 125 + k * 34;
              g.bullets.push({
                x: g.bx,
                y: g.by,
                vx: Math.cos(a + k * 0.06) * spd,
                vy: Math.sin(a + k * 0.06) * spd,
                r: 7,
                dmg: baseDmg,
                fromBoss: true,
                style: "magma_rock",
                color: k % 2 === 0 ? "#f97316" : "#fde047",
                life: 3.4,
              });
            }
          }
          g.novas.push({ x: g.bx, y: g.by, r: 10, maxR: 130, color: "#f97316", life: 0.4, maxLife: 0.4 });
          addFloat(g.bx, g.by - g.bR - 14, tb("float.lavaCross"), "#fde047", true);
          sfx.shot();
        } else if (p === 2) {
          const ringCnt = rage ? 16 : 13;
          const gapIdx = Math.floor(Math.random() * ringCnt);
          for (let ring = 0; ring < 2; ring++) {
            const spd = ring === 0 ? 135 : 195;
            for (let i = 0; i < ringCnt; i++) {
              if (i === gapIdx || i === (gapIdx + 1) % ringCnt) continue;
              const a = (Math.PI * 2 * i) / ringCnt + ring * 0.14;
              g.bullets.push({
                x: g.bx,
                y: g.by,
                vx: Math.cos(a) * spd,
                vy: Math.sin(a) * spd,
                r: 7.5,
                dmg: baseDmg + 2,
                fromBoss: true,
                style: "magma_rock",
                color: ring === 0 ? "#ef4444" : "#fb923c",
                life: 3.6,
              });
            }
          }
          g.shake = 0.35;
          g.novas.push({ x: g.bx, y: g.by, r: 12, maxR: 175, color: "#ef4444", life: 0.45, maxLife: 0.45 });
          addFloat(g.bx, g.by - g.bR - 14, tb("float.magmaSlam"), "#ef4444", true);
          sfx.slimeSlam();
        } else {
          const cnt = rage ? 4 : 3;
          for (let i = 0; i < cnt; i++) {
            const a = (Math.PI * 2 * i) / cnt + Math.random() * 0.5;
            spawnMinion(g.bx + Math.cos(a) * 52, g.by + Math.sin(a) * 52, i === 0 && rage, false, true, "bomber");
          }
          for (const off of [-0.2, 0, 0.2]) {
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(angLead + off) * 215,
              vy: Math.sin(angLead + off) * 215,
              r: 7.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "magma_rock",
              color: "#fde047",
              life: 2.8,
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.fireImps"), "#fb923c", true);
          sfx.miss();
        }
        g.bAttackCd = rage ? 1.5 : 1.95;
        return;
      }

      if (g.skin === 9) {
        // 9: CYBER-SPINNE — Gespannte Spinnen-Faeden, Echte Radiale Spinnennetze, Mini-Spinnen & EMP-Spirale
        if (p === 0) {
          const wires = rage ? 4 : 3;
          for (let i = 0; i < wires; i++) {
            const horiz = i % 2 === 0;
            const x1 = horiz ? WALL + 8 : WALL + 70 + Math.random() * (W - WALL * 2 - 140);
            const y1 = horiz ? WALL + 50 + Math.random() * (H - WALL * 2 - 100) : WALL + 8;
            const x2 = horiz ? W - WALL - 8 : WALL + 70 + Math.random() * (W - WALL * 2 - 140);
            const y2 = horiz ? WALL + 50 + Math.random() * (H - WALL * 2 - 100) : H - WALL - 8;
            g.bossLines.push({
              x1,
              y1,
              x2,
              y2,
              warnLeft: 0.72,
              warnTotal: 0.72,
              activeLeft: 1.8,
              width: 8,
              kind: "silk_wire",
              color: "#22d3ee",
              dmg: baseDmg - 2,
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.laserWeb"), "#22d3ee", true);
          sfx.electricBeam();
        } else if (p === 1) {
          g.bChargeWarn = 0.44;
          g.bChargeLeft = 0.4;
          g.bChargeTotal = 0.4;
          g.bChargeTx = lead.x;
          g.bChargeTy = lead.y;
          for (let i = 0; i < (rage ? 4 : 3); i++) {
            const a = (Math.PI * 2 * i) / (rage ? 4 : 3) + Math.random() * 0.6;
            const nx = Math.max(WALL + 48, Math.min(W - WALL - 48, g.px + Math.cos(a) * 72));
            const ny = Math.max(WALL + 48, Math.min(H - WALL - 48, g.py + Math.sin(a) * 62));
            g.zones.push({ x: nx, y: ny, r: 46, warnLeft: 0.55, warnTotal: 0.55, activeLeft: 6.2, kind: "spider_web", dmg: 0 });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.webLeap"), "#e879f9", true);
          sfx.netSnap();
        } else if (p === 2) {
          const cnt = rage ? 7 : 5;
          for (let i = 0; i < cnt; i++) {
            const a = angToPet - 0.9 + (1.8 * i) / Math.max(1, cnt - 1);
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * 145,
              vy: Math.sin(a) * 145,
              r: 6.5,
              dmg: baseDmg - 2,
              fromBoss: true,
              style: "cyber_web",
              homing: 1.45,
              color: "#22d3ee",
              life: 3.1,
            });
          }
          for (let i = 0; i < 3; i++) {
            spawnMinion(g.bx + (i - 1) * 38, g.by + 28, false, false, true, "teleporter");
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.droneSwarm"), "#38bdf8", true);
          sfx.teleport();
        } else {
          const cnt = rage ? 16 : 12;
          for (let i = 0; i < cnt; i++) {
            const a1 = (Math.PI * 2 * i) / cnt + g.elapsedMs * 0.003;
            const a2 = (Math.PI * 2 * i) / cnt - g.elapsedMs * 0.003 + 0.2;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a1) * 185,
              vy: Math.sin(a1) * 185,
              r: 6.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "cyber_web",
              color: "#e879f9",
              life: 3.4,
            });
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a2) * 135,
              vy: Math.sin(a2) * 135,
              r: 6,
              dmg: baseDmg - 2,
              fromBoss: true,
              style: "cyber_web",
              color: "#22d3ee",
              life: 3.6,
            });
          }
          g.novas.push({ x: g.bx, y: g.by, r: 10, maxR: 155, color: "#e879f9", life: 0.42, maxLife: 0.42 });
          addFloat(g.bx, g.by - g.bR - 14, tb("float.empSpiral"), "#e879f9", true);
          sfx.bolaSpin();
        }
        g.bAttackCd = rage ? 1.48 : 1.9;
        return;
      }

      if (g.skin === 10) {
        // 10: ZEIT-PHARAO — Goldene Uhrzeiger (Stunden- & Minutenzeiger), Sandsturm, Zeit-Kuppeln & Skarabaeen
        if (p === 0) {
          // Stundenzeiger (langsam) & Minutenzeiger (schnell)!
          g.lasers.push({
            angle: angToPet + 0.5,
            rotSpeed: rage ? 0.28 : 0.2,
            warnLeft: 0.85,
            activeLeft: 2.6,
            double: false,
            kind: "spotlight",
          });
          g.lasers.push({
            angle: angToPet - 0.5,
            rotSpeed: rage ? 0.75 : 0.58,
            warnLeft: 0.85,
            activeLeft: 2.6,
            double: false,
            kind: "spotlight",
          });
          for (let i = 0; i < 8; i++) {
            const a = (Math.PI * 2 * i) / 8 + angToPet;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * 175,
              vy: Math.sin(a) * 175,
              r: 6.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "scarab",
              color: "#fde047",
              life: 3.1,
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.sunObelisk"), "#fde047", true);
          sfx.spotlight();
        } else if (p === 1) {
          g.magnetPullLeft = rage ? 1.9 : 1.5;
          const cnt = rage ? 16 : 12;
          for (let i = 0; i < cnt; i++) {
            const a = (Math.PI * 2 * i) / cnt + g.elapsedMs * 0.002;
            const spd = 125 + (i % 3) * 32;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * spd,
              vy: Math.sin(a) * spd,
              r: 6.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "scarab",
              color: "#f59e0b",
              life: 3.5,
            });
          }
          g.novas.push({ x: g.bx, y: g.by, r: 16, maxR: 165, color: "#f59e0b", life: 0.45, maxLife: 0.45 });
          addFloat(g.bx, g.by - g.bR - 14, tb("float.sandVortex"), "#f59e0b", true);
          sfx.vacuumSuck();
        } else if (p === 2) {
          // Goldene Zeitlupe-Kuppeln statt Baerenfallen!
          const bubbles = rage ? 4 : 3;
          for (let i = 0; i < bubbles; i++) {
            const a = (Math.PI * 2 * i) / bubbles + Math.random() * 0.5;
            const tx = Math.max(WALL + 52, Math.min(W - WALL - 52, lead.x + Math.cos(a) * 82));
            const ty = Math.max(WALL + 52, Math.min(H - WALL - 52, lead.y + Math.sin(a) * 66));
            g.zones.push({ x: tx, y: ty, r: 48, warnLeft: 0.55, warnTotal: 0.55, activeLeft: 6.0, kind: "time_bubble", dmg: 0 });
          }
          for (const off of [-0.16, 0, 0.16]) {
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(angLead + off) * 250,
              vy: Math.sin(angLead + off) * 250,
              r: 6.5,
              dmg: baseDmg + 2,
              fromBoss: true,
              style: "scarab",
              color: "#fde047",
              life: 2.6,
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.timeTrap"), "#fde047", true);
          sfx.bearTrap();
        } else {
          g.bTpLeft = 0.55;
          g.bTpMoved = false;
          g.bTpToX = g.bx > W / 2 ? WALL + 78 : W - WALL - 78;
          g.bTpToY = WALL + 68 + Math.random() * (H - WALL * 2 - 136);
          const cnt = rage ? 4 : 3;
          for (let i = 0; i < cnt; i++) {
            const a = (Math.PI * 2 * i) / cnt;
            spawnMinion(g.bx + Math.cos(a) * 48, g.by + Math.sin(a) * 48, i === 0 && rage, false, true, "dasher");
          }
          for (let i = -2; i <= 2; i++) {
            const a = angToPet + i * 0.22;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * 110,
              vy: Math.sin(a) * 110,
              ax: Math.cos(a) * 120,
              ay: Math.sin(a) * 120,
              r: 6.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "scarab",
              color: "#38bdf8",
              life: 2.9,
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.scarabFlood"), "#38bdf8", true);
          sfx.teleport();
        }
        g.bAttackCd = rage ? 1.45 : 1.88;
        return;
      }

      if (g.skin === 11) {
        // 11: KOSMOS-AUGE — Supernova-Spirale, Sternen-Regen, Gravitations-Riss & Astral-Blinzeln
        if (p === 0) {
          const arms = 3;
          const layers = rage ? 6 : 5;
          const base = g.elapsedMs * 0.0025;
          const cols = ["#a855f7", "#38bdf8", "#fde047"];
          for (let arm = 0; arm < arms; arm++) {
            for (let k = 0; k < layers; k++) {
              const a = base + (Math.PI * 2 * arm) / arms + k * 0.22;
              const spd = 115 + k * 28;
              g.bullets.push({
                x: g.bx,
                y: g.by,
                vx: Math.cos(a) * spd,
                vy: Math.sin(a) * spd,
                r: 7,
                dmg: baseDmg + 2,
                fromBoss: true,
                style: "star_orb",
                color: cols[(arm + k) % cols.length],
                life: 3.7,
              });
            }
          }
          g.novas.push({ x: g.bx, y: g.by, r: 12, maxR: 170, color: "#a855f7", life: 0.45, maxLife: 0.45 });
          addFloat(g.bx, g.by - g.bR - 14, tb("float.cosmosSpiral"), "#c084fc", true);
          sfx.bolaSpin();
        } else if (p === 1) {
          // Riesiger Supernova-Iris-Blick quer ueber die ganze Arena!
          const beams = rage ? 2 : 1;
          for (let i = 0; i < beams; i++) {
            const a = angLead + (i === 0 ? 0 : 0.28);
            g.bossLines.push({
              x1: g.bx,
              y1: g.by,
              x2: g.bx + Math.cos(a) * 760,
              y2: g.by + Math.sin(a) * 760,
              warnLeft: 0.78,
              warnTotal: 0.78,
              activeLeft: 0.65,
              width: 24,
              kind: "iris_beam",
              color: "#c084fc",
              dmg: baseDmg + 6,
            });
          }
          for (const off of [-0.18, 0, 0.18]) {
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(angLead + off) * 230,
              vy: Math.sin(angLead + off) * 230,
              r: 6.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "star_orb",
              color: "#fde047",
              life: 2.8,
            });
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.starFall"), "#fde047", true);
          sfx.syringeThrow();
        } else if (p === 2) {
          g.magnetPullLeft = rage ? 2.1 : 1.75;
          const cnt = rage ? 10 : 8;
          for (let i = 0; i < cnt; i++) {
            const a = (Math.PI * 2 * i) / cnt + angToPet;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * 165,
              vy: Math.sin(a) * 165,
              r: 7,
              dmg: baseDmg,
              fromBoss: true,
              style: "star_orb",
              bounces: 2,
              color: "#c084fc",
              life: 4.0,
            });
          }
          g.novas.push({ x: g.bx, y: g.by, r: 16, maxR: 180, color: "#38bdf8", life: 0.48, maxLife: 0.48 });
          addFloat(g.bx, g.by - g.bR - 14, tb("float.gravityRift"), "#38bdf8", true);
          sfx.vacuumSuck();
        } else {
          g.bTpLeft = 0.5;
          g.bTpMoved = false;
          g.bTpToX = g.px > W / 2 ? WALL + 74 : W - WALL - 74;
          g.bTpToY = g.py > H / 2 ? WALL + 68 : H - WALL - 68;
          for (let i = -2; i <= 2; i++) {
            const a = angToPet + i * 0.2;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * 225,
              vy: Math.sin(a) * 225,
              r: 6.5,
              dmg: baseDmg + 2,
              fromBoss: true,
              style: "star_orb",
              color: "#38bdf8",
              life: 2.9,
            });
          }
          for (let i = 0; i < 2; i++) {
            spawnMinion(g.bx + (i === 0 ? -44 : 44), g.by, false, false, true, "orbiter");
          }
          addFloat(g.bx, g.by - g.bR - 14, tb("float.astralBlink"), "#a855f7", true);
          sfx.teleport();
        }
        g.bAttackCd = rage ? 1.42 : 1.85;
        return;
      }

      if (difficulty === 0) {
        // 1. BOSS: WALD-SCHLEIM — Spalt-Schleim, Gift-Pfuetzen-Spur, Abprall-Schleime & Schleim-Sprung!
        if (p === 0) {
          // Spalt-Schleimkugeln: grosse gruene Kugeln, die nach 0.95s in je 6 Gift-Tropfen zerplatzen!
          const count = rage ? 6 : 4;
          const spread = 1.15;
          for (let i = 0; i < count; i++) {
            const a = angToPet - spread / 2 + (spread * i) / Math.max(1, count - 1);
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * (rage ? 165 : 140),
              vy: Math.sin(a) * (rage ? 165 : 140),
              r: 11.5,
              dmg: baseDmg + 4,
              fromBoss: true,
              style: "slime",
              color: "#22c55e",
              life: 0.95,
              splitOnExpire: true,
            });
          }
          sfx.slimePop();
        } else if (p === 1) {
          // Gift-Pfuetzen-Spur direkt Richtung Pet (blubbernde Saeure-Flaechen)
          const n = rage ? 6 : 5;
          for (let i = 0; i < n; i++) {
            const frac = (i + 1) / n;
            const px = g.bx + (g.px - g.bx) * frac + (Math.random() - 0.5) * 44;
            const py = g.by + (g.py - g.by) * frac + (Math.random() - 0.5) * 44;
            g.zones.push({
              x: Math.max(WALL + 36, Math.min(W - WALL - 36, px)),
              y: Math.max(WALL + 36, Math.min(H - WALL - 36, py)),
              r: 40,
              warnLeft: 0.55 + i * 0.07,
              warnTotal: 0.55 + i * 0.07,
              activeLeft: 4.8,
              kind: "puddle",
              dmg: 18,
            });
          }
          sfx.slimePuddle();
        } else if (p === 2) {
          // Schleim-Teilung (Mini-Schleime) + schnelle abprallende Huepf-Schleimbaelle!
          spawnMinion(g.bx - 35, g.by - 28);
          spawnMinion(g.bx - 35, g.by + 28);
          if (rage) spawnMinion(g.bx + 35, g.by);
          const cnt = rage ? 11 : 8;
          for (let i = 0; i < cnt; i++) {
            const a = angToPet + (Math.PI * 2 * i) / cnt;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * (rage ? 190 : 168),
              vy: Math.sin(a) * (rage ? 190 : 168),
              r: 7.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "slime",
              color: "#86efac",
              life: 4.8,
              bounces: 3,
            });
          }
          sfx.slimePop();
        } else {
          // Mega-Schleim-Sprung-Beben (zielt leicht voraus & landet mit Gift-Pfuetze + Schockwelle!)
          const lp = leadPoint(0.42);
          g.bChargeWarn = 0.54;
          g.bChargeLeft = 0.42;
          g.bChargeTotal = 0.42;
          g.bChargeCombo = 0;
          g.bChargeTx = lp.x;
          g.bChargeTy = lp.y;
          g.novas.push({ x: g.bx, y: g.by, r: 12, maxR: 120, color: "#4ade80", life: 0.38, maxLife: 0.38 });
          sfx.slimeSlam();
        }
        g.bAttackCd = rage ? 1.55 : 2.05;
      } else if (difficulty === 1) {
        // 2. BOSS: GIGA-STAUBSAUGER — Kabel-Laser, Staub-Mauer, Staubflusen-Baelle & Saug-Sog!
        if (p === 0) {
          g.lasers.push({
            angle: angToPet - 0.52,
            rotSpeed: (Math.random() < 0.5 ? 1 : -1) * (rage ? 1.12 : 0.86),
            warnLeft: 0.66,
            activeLeft: 2.7,
            double: rage,
            kind: "electric",
          });
          addFloat(g.bx, g.by - 34, tb("float.cableCurrent"), "#facc15", true);
          sfx.electricBeam();
        } else if (p === 1) {
          // Staub-Mauer (aufwirbelnde Staubwolken-Saeulen durch die Spieler-Position!)
          const n = rage ? 8 : 6;
          const horiz = Math.random() < 0.5;
          for (let i = 0; i < n; i++) {
            const offset = (i - Math.floor(n / 2)) * 52;
            const tx = horiz ? g.px + offset : g.px;
            const ty = horiz ? g.py : g.py + offset;
            if (tx < WALL + 24 || tx > W - WALL - 24 || ty < WALL + 24 || ty > H - WALL - 24) continue;
            g.zones.push({
              x: tx,
              y: ty,
              r: 34,
              warnLeft: 0.6,
              warnTotal: 0.6,
              activeLeft: 0.52,
              kind: "dust_pillar",
              dmg: baseDmg + 6,
            });
          }
          addFloat(g.bx, g.by - 34, tb("float.dustWall"), "#cbd5e1", true);
          sfx.dustShot();
        } else if (p === 2) {
          // Staub-Drohnen + schnelle abprallende Staubflusen-Baelle!
          spawnMinion(g.bx, g.by - 45);
          spawnMinion(g.bx, g.by + 45);
          const cnt = rage ? 13 : 9;
          for (let i = 0; i < cnt; i++) {
            const a = angToPet - 1.05 + (2.1 * i) / (cnt - 1);
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * (rage ? 235 : 208),
              vy: Math.sin(a) * (rage ? 235 : 208),
              r: 7.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "dust",
              color: "#94a3b8",
              life: 4.8,
              bounces: 3,
            });
          }
          sfx.dustShot();
        } else {
          // Saug-Sog-Welle: zieht das Pet stark Richtung Staubsauger & feuert schnelle Strom-Funken (+ Laser in Wut-Phase!)
          g.magnetPullLeft = rage ? 1.35 : 1.05;
          if (rage) {
            g.lasers.push({
              angle: angToPet + 0.9,
              rotSpeed: (Math.random() < 0.5 ? 1 : -1) * 0.82,
              warnLeft: 0.65,
              activeLeft: 2.0,
              double: false,
              kind: "electric",
            });
          }
          g.novas.push({ x: g.bx, y: g.by, r: 14, maxR: 165, color: "#94a3b8", life: 0.45, maxLife: 0.45 });
          addFloat(g.bx, g.by - 32, tb("float.suction"), "#fde047", true);
          const cnt = rage ? 11 : 8;
          for (let i = 0; i < cnt; i++) {
            const a = angToPet - 0.68 + (1.36 * i) / (cnt - 1);
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * (rage ? 260 : 225),
              vy: Math.sin(a) * (rage ? 260 : 225),
              r: 7,
              dmg: baseDmg + 4,
              fromBoss: true,
              style: "spark",
              color: "#facc15",
              life: 3.4,
            });
          }
          sfx.vacuumSuck();
        }
        g.bAttackCd = rage ? 1.65 : 2.15;
      } else if (difficulty === 2) {
        // 3. BOSS: DR. PIEKS — Spritzen-Sturzflug, Spritzen-Salve, Pillen-Schwarm & Spritzen-Hagel + Medizin-Nebel!
        if (p === 0) {
          // Spritzen-Sturzflug (in Wut-Phase: Doppel-Sturzflug Zickzack-Kombo!)
          const lp = leadPoint(0.38);
          g.bChargeWarn = 0.52;
          g.bChargeLeft = 0.5;
          g.bChargeTotal = 0.5;
          g.bChargeCombo = rage ? 1 : 0;
          g.bChargeTx = lp.x;
          g.bChargeTy = lp.y;
          addFloat(g.bx, g.by - 34, rage ? tb("float.vaccineFlightDouble") : tb("float.vaccineFlight"), "#2dd4bf", true);
          sfx.ecgWarn();
        } else if (p === 1) {
          // Spritzen-Salve: dichter schneller Kegel aus echten Spritzen!
          const cnt = rage ? 22 : 15;
          for (let i = 0; i < cnt; i++) {
            const a = angToPet - 0.62 + (1.24 * i) / (cnt - 1) + (Math.random() - 0.5) * 0.08;
            const spd = (rage ? 195 : 168) + (i % 3) * 38;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * spd,
              vy: Math.sin(a) * spd,
              r: 6.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "syringe",
              color: i % 2 === 0 ? "#2dd4bf" : "#f43f5e",
              life: 3.0,
            });
          }
          sfx.syringeThrow();
        } else if (p === 2) {
          // Zielsuchender Pillen-Schwarm (rot-weisse Kapseln) + Klinik-Minions!
          spawnMinion(g.bx - 30, g.by - 40);
          spawnMinion(g.bx - 30, g.by + 40);
          const cnt = rage ? 8 : 6;
          for (let i = 0; i < cnt; i++) {
            const a = (Math.PI * 2 * i) / cnt;
            g.bullets.push({
              x: g.bx + Math.cos(a) * 20,
              y: g.by + Math.sin(a) * 20,
              vx: Math.cos(a) * (rage ? 165 : 148),
              vy: Math.sin(a) * (rage ? 165 : 148),
              r: 7.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "pill",
              color: "#ef4444",
              life: 2.9,
              homing: rage ? 2.6 : 2.1,
            });
          }
          addFloat(g.bx, g.by - 32, tb("float.pillSwarm"), "#5eead4", true);
          sfx.pillSwarm();
        } else {
          // Spritzen-Hagel: diagonaler Spritzen-Sturm ueber die ganze Arena + Narkose-Medizin-Nebel!
          const cnt = rage ? 20 : 14;
          for (let i = 0; i < cnt; i++) {
            const fromTop = i % 2 === 0;
            const sx = fromTop ? WALL + 30 + Math.random() * (W - WALL * 2 - 40) : W - WALL - 12;
            const sy = fromTop ? WALL + 12 : WALL + 30 + Math.random() * (H - WALL * 2 - 40);
            g.bullets.push({
              x: sx,
              y: sy,
              vx: -(rage ? 245 : 205),
              vy: rage ? 155 : 132,
              r: 6.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "syringe",
              color: "#2dd4bf",
              life: 3.4,
            });
          }
          for (let i = 0; i < (rage ? 6 : 4); i++) {
            g.zones.push({
              x: i === 0 ? g.px : WALL + 45 + Math.random() * (W - WALL * 2 - 90),
              y: i === 0 ? g.py : WALL + 45 + Math.random() * (H - WALL * 2 - 90),
              r: 46,
              warnLeft: 0.62,
              warnTotal: 0.62,
              activeLeft: 2.6,
              kind: "med_gas",
              dmg: baseDmg + 5,
            });
          }
          addFloat(g.bx, g.by - 32, tb("float.syringeHail"), "#2dd4bf", true);
          sfx.syringeThrow();
        }
        g.bAttackCd = rage ? 1.5 : 1.98;
      } else {
        // 4. BOSS: SCHATTEN-JAEGER (ALPTRAUM-MEISTER-TIERFAENGER!) — 6 harte Muster inkl. Schrotflinte & Baerenfallen!
        if (p === 0) {
          // 1) Rauchbomben-Sprung -> blitzschneller Hinterhalt-Sprint!
          const tx = g.px > W / 2 ? WALL + 70 : W - WALL - 70;
          const ty = WALL + 60 + Math.random() * (H - WALL * 2 - 120);
          g.bTpLeft = 0.54;
          g.bTpMoved = false;
          g.bTpFromX = g.bx;
          g.bTpFromY = g.by;
          g.bTpToX = tx;
          g.bTpToY = ty;
          g.teleportTrails.push({ x1: g.bx, y1: g.by, x2: tx, y2: ty, life: 0.85, maxLife: 0.85 });
          g.smokeClouds.push({ x: g.bx, y: g.by, r: 60, life: 1.85, maxLife: 1.85, seed: Math.random() * 10 });
          g.novas.push({ x: g.bx, y: g.by, r: 10, maxR: 66, color: "#cbd5e1", life: 0.34, maxLife: 0.34 });
          spawnParticles(g.bx, g.by, "#94a3b8", 18, 125, 4.5);
          spawnParticles(g.bx, g.by, "#475569", 12, 95, 5);
          spawnParticles(g.bx, g.by, "#fbbf24", 8, 120, 2.5);
          addFloat(g.bx, g.by - 36, tb("float.smokeBomb"), "#e2e8f0", true);
          sfx.smokeBomb();
        } else if (p === 1) {
          // 2) SCHROTFLINTE (Shotgun-Salve): kurzer roter Ziel-Kegel -> 2 (Wut: 3) wuchtige Schrot-Wellen!
          g.bShotgunWarn = rage ? 0.5 : 0.6;
          g.bShotgunAng = angToPet;
          g.bShotgunBursts = rage ? 3 : 2;
          g.bShotgunBurstCd = 0;
          g.bShotgunVisual = 0.6;
          addFloat(g.bx, g.by - 36, tb("float.shotgun"), "#fb923c", true);
          sfx.reload();
        } else if (p === 2) {
          // 3) Jagdhunde + dichte zielsuchende Jagd-Pfeile!
          spawnMinion(g.bx - 30, g.by - 35);
          spawnMinion(g.bx - 30, g.by + 35);
          if (rage) spawnMinion(g.bx + 30, g.by);
          const cnt = rage ? 12 : 8;
          for (let i = 0; i < cnt; i++) {
            const a = angToPet - 1.2 + (2.4 * i) / (cnt - 1);
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a) * (rage ? 225 : 192),
              vy: Math.sin(a) * (rage ? 225 : 192),
              r: 6.5,
              dmg: baseDmg,
              fromBoss: true,
              style: "arrow",
              color: "#f59e0b",
              life: 3.0,
              homing: rage ? 2.1 : 1.55,
            });
          }
          sfx.arrowShot();
        } else if (p === 3) {
          // 4) Suchscheinwerfer-Kreuz + enge Fangnetz-Falle um das Pet!
          g.lasers.push({
            angle: angToPet - 0.32,
            rotSpeed: (Math.random() < 0.5 ? 1 : -1) * (rage ? 1.25 : 0.96),
            warnLeft: 0.62,
            activeLeft: 2.5,
            double: true,
            kind: "spotlight",
          });
          const ringN = rage ? 8 : 6;
          for (let i = 0; i < ringN; i++) {
            const a = (Math.PI * 2 * i) / ringN + 0.3;
            const zx = Math.max(WALL + 36, Math.min(W - WALL - 36, g.px + Math.cos(a) * 64));
            const zy = Math.max(WALL + 36, Math.min(H - WALL - 36, g.py + Math.sin(a) * 64));
            g.zones.push({
              x: zx,
              y: zy,
              r: 36,
              warnLeft: 0.66,
              warnTotal: 0.66,
              activeLeft: 0.95,
              kind: "net",
              dmg: baseDmg + 6,
            });
          }
          addFloat(g.px, g.py - 30, tb("float.net"), "#38bdf8", true);
          sfx.spotlight();
        } else if (p === 4) {
          // 5) BAERENFALLEN-FELD + SNIPER-PFEILE! Legt 5-7 scharfe Baerenfallen um das Pet!
          const traps = rage ? 7 : 5;
          for (let i = 0; i < traps; i++) {
            const a = (Math.PI * 2 * i) / traps + Math.random() * 0.45;
            const dist = 54 + Math.random() * 68;
            const tx = Math.max(WALL + 32, Math.min(W - WALL - 32, g.px + Math.cos(a) * dist));
            const ty = Math.max(WALL + 32, Math.min(H - WALL - 32, g.py + Math.sin(a) * dist));
            g.zones.push({
              x: tx,
              y: ty,
              r: 22,
              warnLeft: 0.5,
              warnTotal: 0.5,
              activeLeft: 5.5,
              kind: "trap",
              dmg: baseDmg + 10,
            });
          }
          // 3 ultraschnelle vorauszielende Sniper-Pfeile gleichzeitig
          for (const off of [-0.14, 0, 0.14]) {
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(angLead + off) * (rage ? 295 : 255),
              vy: Math.sin(angLead + off) * (rage ? 295 : 255),
              r: 6.5,
              dmg: baseDmg + 4,
              fromBoss: true,
              style: "arrow",
              color: "#ef4444",
              life: 2.6,
            });
          }
          addFloat(g.px, g.py - 32, tb("float.bearTraps"), "#f87171", true);
          sfx.bearTrap();
        } else {
          // 6) Dichter gegenlaeufiger Bola-Wirbel (rotierende Doppel-Kugeln am Seil!)
          const cnt = rage ? 18 : 13;
          for (let i = 0; i < cnt; i++) {
            const a1 = (Math.PI * 2 * i) / cnt + g.elapsedMs * 0.0024;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a1) * (rage ? 240 : 215),
              vy: Math.sin(a1) * (rage ? 240 : 215),
              r: 7,
              dmg: baseDmg,
              fromBoss: true,
              style: "bola",
              color: "#f59e0b",
              life: 3.5,
            });
            const a2 = (Math.PI * 2 * i) / cnt - g.elapsedMs * 0.0024 + 0.16;
            g.bullets.push({
              x: g.bx,
              y: g.by,
              vx: Math.cos(a2) * (rage ? 175 : 155),
              vy: Math.sin(a2) * (rage ? 175 : 155),
              r: 6,
              dmg: baseDmg - 2,
              fromBoss: true,
              style: "bola",
              color: "#cbd5e1",
              life: 3.7,
            });
          }
          g.novas.push({ x: g.bx, y: g.by, r: 12, maxR: 145, color: "#f59e0b", life: 0.42, maxLife: 0.42 });
          sfx.bolaSpin();
        }
        g.bAttackCd = rage ? 1.48 : 1.92;
      }
    }

    let lastTime = performance.now();
    let hudTimer = 0;
    let rafId = 0;

    // Performance-Caches: statische Arena-Hintergruende & Vignette nur 1x rendern statt 60x/s!
    const arenaBgCache = new Map<string, HTMLCanvasElement>();
    const vignetteCanvas = document.createElement("canvas");
    vignetteCanvas.width = W;
    vignetteCanvas.height = H;
    {
      const vctx = vignetteCanvas.getContext("2d")!;
      const vig = vctx.createRadialGradient(W / 2, H / 2, H * 0.38, W / 2, H / 2, W * 0.65);
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(5,3,12,0.45)");
      vctx.fillStyle = vig;
      vctx.fillRect(0, 0, W, H);
    }

    // Canvas-Groesse nur bei echtem Resize neu messen (kein getBoundingClientRect() bei 60 FPS!)
    let canvasResizeDirty = true;
    const mobHost: MobHost = {
      W,
      H,
      WALL,
      g,
      damagePet,
      slowPet: (sec) => {
        g.petSlowLeft = Math.max(g.petSlowLeft, sec);
      },
      shoot: (b) => {
        g.bullets.push(b);
      },
      zone: (z) => {
        // Boden-Gefahren deckeln, damit die Arena bei vielen Mobs uebersichtlich bleibt
        if (z.kind === "trap") {
          let traps = 0;
          let oldestIdx = -1;
          for (let i = 0; i < g.zones.length; i++) {
            if (g.zones[i].kind === "trap") {
              traps++;
              if (oldestIdx < 0) oldestIdx = i;
            }
          }
          if (traps >= 6 && oldestIdx >= 0) g.zones.splice(oldestIdx, 1);
        } else if (z.kind === "med_gas") {
          const gases = g.zones.filter((x) => x.kind === "med_gas").length;
          if (gases >= 5) return;
        }
        g.zones.push(z);
      },
      particles: spawnParticles,
      nova: (x, y, maxR, color, life) => {
        g.novas.push({ x, y, r: 8, maxR, color, life, maxLife: life });
      },
      addFloat,
      t: tb,
    };

    const sigHost: SigHost = {
      W,
      H,
      WALL,
      g,
      s: g.sig,
      baseDmg: () => (difficulty === 0 ? 20 : difficulty === 1 ? 28 : difficulty === 2 ? 34 : 40),
      damagePet,
      healPet: (n) => {
        g.pHp = Math.min(g.pMaxHp, g.pHp + n);
        addFloat(g.px, g.py - 22, `+${n}`, "#4ade80", true);
      },
      damageBoss: (n, color, x, y) => damageBoss(n, color, x, y),
      addFloat,
      particles: spawnParticles,
      nova: (x, y, maxR, color, life) => {
        g.novas.push({ x, y, r: 10, maxR, color, life, maxLife: life });
      },
      shoot: (b) => {
        g.bullets.push(b);
      },
      t: tb,
      bossSprite: () => getBossSprites(g.skin, g.variant).bossF1,
      drawPet: (ctx, x, y, size) => {
        if (petImgRef.current) drawPet(ctx, petImgRef.current, x, y, size);
      },
    };

    const markCanvasResize = () => {
      canvasResizeDirty = true;
    };
    window.addEventListener("resize", markCanvasResize);
    window.addEventListener("orientationchange", markCanvasResize);
    const canvasRo =
      typeof ResizeObserver !== "undefined" && canvasRef.current
        ? new ResizeObserver(markCanvasResize)
        : null;
    if (canvasRo && canvasRef.current) canvasRo.observe(canvasRef.current);

    let loopAlive = true;
    const loop = (now: number) => {
      try {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (!g.paused && !g.countdownActive && !g.ended) {
        if (g.pendingBossClear) {
          g.pendingBossClear = false;
          g.zones.length = 0;
          g.bossLines.length = 0;
          g.lasers.length = 0;
          g.smokeClouds.length = 0;
          g.lavas.length = 0;
          g.mines.length = 0;
          g.novas.length = 0;
          g.lightnings.length = 0;
          g.pBeams.length = 0;
          g.whips.length = 0;
          g.ghosts.length = 0;
          g.wolves.length = 0;
          g.turrets.length = 0;
          g.tornadoes.length = 0;
          g.plasmaOrbs.length = 0;
          g.bullets.length = 0;
          for (const m of g.minions) {
            spawnParticles(m.x, m.y, m.color, 4, 45, 2.0);
            g.gems.push({ x: m.x, y: m.y, val: m.elite ? 24 : 14, kind: m.elite ? "gold" : "xp", phase: Math.random() * 6 });
          }
          g.minions.length = 0;
        }
        // Gems-Obergrenze (verhindert Lag in hohen Endlos-Wellen): ueberschuessige XP-Gems zusammenfassen
        if (g.gems.length > 110) {
          let merged = 0;
          for (let i = g.gems.length - 1; i >= 0 && g.gems.length > 85; i--) {
            if (g.gems[i].kind === "xp") {
              merged += g.gems[i].val;
              g.gems.splice(i, 1);
            }
          }
          if (merged > 0) {
            const target = g.gems.find((x) => x.kind === "gold" || x.kind === "xp");
            if (target) target.val += merged;
            else g.gems.push({ x: g.bx, y: g.by, val: merged, kind: "gold", phase: 0 });
          }
        }
        g.elapsedMs += dt * 1000;
        g.invuln = Math.max(0, g.invuln - dt);
        g.bHitFlash = Math.max(0, g.bHitFlash - dt);
        g.shake = Math.max(0, g.shake - dt);
        g.screenFlash = Math.max(0, g.screenFlash - dt);
        g.dashCd = Math.max(0, g.dashCd - dt);
        g.petSlowLeft = Math.max(0, g.petSlowLeft - dt);
        if (g.phase !== "boss") clearSigMods(g.sig);
        g.globalMagnetLeft = Math.max(0, g.globalMagnetLeft - dt);

        // Dynamische Arena-Events (Magnet-Truhe, Kraft-Schrein, Explosive Faesser!)
        if (g.phase !== "boss_dying" && g.phase !== "room_warp") {
          g.eventSpawnCd -= dt;
        }
        if (g.eventSpawnCd <= 0 && g.arenaEvents.length < 2 && g.phase !== "boss_dying" && g.phase !== "room_warp") {
          g.eventSpawnCd = runMod === "treasure" ? 18 : 26;
          const roll = Math.random();
          const ex = WALL + 75 + Math.random() * (W - WALL * 2 - 150);
          const ey = WALL + 55 + Math.random() * (H - WALL * 2 - 110);
          if (roll < 0.25) {
            g.arenaEvents.push({ kind: "magnet_chest", x: ex, y: ey, life: 11 });
            addFloat(ex, ey - 18, tb("float.magnetChest"), "#fde047");
          } else if (roll < 0.5) {
            g.arenaEvents.push({ kind: "power_shrine", x: ex, y: ey, r: 36, life: 5.5, maxLife: 5.5 });
            addFloat(ex, ey - 22, tb("float.powerShrine"), "#38bdf8");
          } else if (roll < 0.76 || (g.pHp < g.pMaxHp * 0.55 && roll < 0.85)) {
            g.arenaEvents.push({ kind: "heal_shrine", x: ex, y: ey, r: 36, life: 5.5, maxLife: 5.5, tickCd: 0.15 });
            addFloat(ex, ey - 22, tb("float.healCircle"), "#ffffff");
          } else {
            g.arenaEvents.push({ kind: "barrel", x: ex, y: ey, hp: 36, maxHp: 36, hitFlash: 0 });
            const bx2 = Math.max(WALL + 60, Math.min(W - WALL - 60, ex + (Math.random() < 0.5 ? 90 : -90)));
            g.arenaEvents.push({ kind: "barrel", x: bx2, y: ey, hp: 36, maxHp: 36, hitFlash: 0 });
            addFloat(ex, ey - 18, tb("float.explosiveBarrels"), "#fb923c");
          }
          sfx.coin();
        }

        // Arena-Events updaten
        g.shrineBuffActive = false;
        for (let i = g.arenaEvents.length - 1; i >= 0; i--) {
          const ev = g.arenaEvents[i];
          if (ev.kind === "magnet_chest") {
            ev.life -= dt;
            if (g.phase === "boss_dying" && g.globalMagnetLeft > 0) {
              const cdx = g.px - ev.x;
              const cdy = g.py - ev.y;
              const cd = Math.hypot(cdx, cdy) || 1;
              ev.x += (cdx / cd) * 520 * dt;
              ev.y += (cdy / cd) * 520 * dt;
            }
            if (Math.hypot(g.px - ev.x, g.py - ev.y) < 26) {
              g.globalMagnetLeft = 1.6;
              const heal = Math.round(g.pMaxHp * 0.08);
              g.pHp = Math.min(g.pMaxHp, g.pHp + heal);
              g.novas.push({ x: ev.x, y: ev.y, r: 10, maxR: 130, color: "#fde047", life: 0.42, maxLife: 0.42 });
              spawnParticles(ev.x, ev.y, "#fde047", 18, 140, 3.5);
              addFloat(ev.x, ev.y - 20, tb("float.magnetHeal", { hp: heal }), "#fde047", true);
              sfx.win();
              g.arenaEvents.splice(i, 1);
              continue;
            }
            if (ev.life <= 0) g.arenaEvents.splice(i, 1);
          } else if (ev.kind === "elite_chest") {
            ev.life -= dt;
            if (g.phase === "boss_dying" && g.globalMagnetLeft > 0) {
              const cdx = g.px - ev.x;
              const cdy = g.py - ev.y;
              const cd = Math.hypot(cdx, cdy) || 1;
              ev.x += (cdx / cd) * 520 * dt;
              ev.y += (cdy / cd) * 520 * dt;
            }
            if (Math.hypot(g.px - ev.x, g.py - ev.y) < 26) {
              // Elite-Schatztruhe: levelt sofort ein zufaelliges Upgrade gratis um +1 hoch!
              const owned = ARENA_UPGRADES.filter((u) => {
                const lv = g.upgrades[u.id] ?? 0;
                return lv > 0 && lv < u.maxStacks;
              });
              const pool = owned.length > 0 ? owned : ARENA_UPGRADES.filter((u) => (g.upgrades[u.id] ?? 0) < u.maxStacks);
              if (pool.length > 0) {
                const picked = pool[Math.floor(Math.random() * pool.length)];
                g.upgrades[picked.id] = (g.upgrades[picked.id] ?? 0) + 1;
                g.upgradesPicked.push(picked.id);
                addFloat(ev.x, ev.y - 24, tb("float.chestUpgrade", { name: upName(picked.id, picked.name).toUpperCase() }), "#fde047", true);
              } else {
                const heal = Math.round(g.pMaxHp * 0.35);
                g.pHp = Math.min(g.pMaxHp, g.pHp + heal);
                addFloat(ev.x, ev.y - 24, tb("float.chestHeal", { hp: heal }), "#4ade80", true);
              }
              g.novas.push({ x: ev.x, y: ev.y, r: 10, maxR: 135, color: "#c084fc", life: 0.45, maxLife: 0.45 });
              spawnParticles(ev.x, ev.y, "#fde047", 20, 155, 3.8);
              spawnParticles(ev.x, ev.y, "#c084fc", 14, 125, 3);
              sfx.win();
              g.arenaEvents.splice(i, 1);
              continue;
            }
            if (ev.life <= 0) g.arenaEvents.splice(i, 1);
          } else if (ev.kind === "power_shrine") {
            ev.life -= dt;
            if (Math.hypot(g.px - ev.x, g.py - ev.y) < ev.r + 6) {
              g.shrineBuffActive = true;
            }
            if (ev.life <= 0) g.arenaEvents.splice(i, 1);
          } else if (ev.kind === "heal_shrine") {
            ev.life -= dt;
            ev.tickCd = Math.max(0, ev.tickCd - dt);
            if (Math.hypot(g.px - ev.x, g.py - ev.y) < ev.r + 6 && ev.tickCd <= 0) {
              ev.tickCd = 0.6;
              if (g.pHp < g.pMaxHp) {
                const heal = Math.max(4, Math.round(g.pMaxHp * 0.05));
                g.pHp = Math.min(g.pMaxHp, g.pHp + heal);
                spawnParticles(g.px, g.py - 4, "#4ade80", 5, 55, 2.2);
                spawnParticles(g.px, g.py - 4, "#ffffff", 3, 45, 2);
                addFloat(g.px, g.py - 20, tb("float.heal", { hp: heal }), "#4ade80");
              }
            }
            if (ev.life <= 0) g.arenaEvents.splice(i, 1);
          } else {
            ev.hitFlash = Math.max(0, ev.hitFlash - dt);
            if (ev.hp <= 0) {
              const bDmg = Math.round(115 + str * 0.8 + intel * 0.6);
              g.shake = Math.max(g.shake, 0.35);
              g.novas.push({ x: ev.x, y: ev.y, r: 14, maxR: 130, color: "#f97316", life: 0.44, maxLife: 0.44 });
              spawnParticles(ev.x, ev.y, "#f97316", 24, 175, 4);
              spawnParticles(ev.x, ev.y, "#fde047", 14, 145, 3);
              addFloat(ev.x, ev.y - 20, tb("float.boom"), "#fb923c", true);
              sfx.shotgun();
              if (g.phase === "boss" && Math.hypot(g.bx - ev.x, g.by - ev.y) < 130 + g.bR) {
                damageBoss(bDmg, "#fb923c", ev.x, ev.y);
              }
              for (const m of g.minions) {
                if (Math.hypot(m.x - ev.x, m.y - ev.y) < 130 + m.r) {
                  m.hp -= bDmg * 1.3;
                  m.hitFlash = 0.14;
                }
              }
              g.arenaEvents.splice(i, 1);
            }
          }
        }

        // Phase 1: Mob-Welle spawnen bis alle Mobs besiegt sind -> danach Boss-Auftritt!
        if (g.phase === "mobs") {
          if (g.mobsSpawned < g.mobsTotal) {
            g.mobSpawnCd -= dt;
            const liveCap = endless ? Math.min(14, 7 + Math.floor((g.wave - 1) * 0.9)) : 8;
            if (g.mobSpawnCd <= 0 && g.minions.length < liveCap) {
              g.mobSpawnCd = endless
                ? Math.max(0.44, 1.05 - g.wave * 0.045)
                : Math.max(0.55, 1.05 - difficulty * 0.12);
              const batch = Math.min(endless && g.wave >= 4 ? 3 : 2, g.mobsTotal - g.mobsSpawned);
              for (let k = 0; k < batch; k++) {
                const side = Math.floor(Math.random() * 4);
                const off = 22;
                let sx = W + off;
                let sy = H / 2;
                if (side === 0) { sx = WALL + 24 + Math.random() * (W - WALL * 2 - 48); sy = -off; }
                else if (side === 1) { sx = WALL + 24 + Math.random() * (W - WALL * 2 - 48); sy = H + off; }
                else if (side === 2) { sx = -off; sy = WALL + 24 + Math.random() * (H - WALL * 2 - 48); }
                else { sx = W + off; sy = WALL + 24 + Math.random() * (H - WALL * 2 - 48); }
                g.mobsSpawned++;
                const baseElite = endless ? Math.max(3, 5 - Math.floor((g.wave - 1) / 3)) : 5;
                const eliteMod = runMod === "treasure" ? Math.max(2, baseElite - 2) : baseElite;
                const isElite = g.mobsSpawned % eliteMod === 0;
                spawnMinion(sx, sy, isElite, true);
              }
              // Abwechslungsreiche Mob-Wellen-Formationen (boss-spezifisch im Endlos-Modus!)
              if (g.waveEventTriggered === 0 && g.mobsSpawned >= Math.floor(g.mobsTotal * 0.35)) {
                g.waveEventTriggered = 1;
                if (endless && (g.skin === 1 || g.skin === 5)) {
                  // Zangen-Angriff von links und rechts
                  addFloat(W / 2, H * 0.25, tb("float.wavePincer"), "#38bdf8", true);
                  for (let r = 0; r < 4; r++) {
                    const ry = WALL + 55 + r * ((H - WALL * 2 - 110) / 3);
                    spawnMinion(WALL + 20, ry, r === 1, false, true, "dasher");
                    spawnMinion(W - WALL - 20, ry, r === 2, false, true, "dasher");
                  }
                  sfx.ecgWarn();
                } else if (endless && (g.skin === 2 || g.skin === 9 || g.skin === 10)) {
                  // Sturm-Welle von oben und unten
                  addFloat(W / 2, H * 0.25, tb("float.waveDashers"), "#22d3ee", true);
                  for (let c = 0; c < 4; c++) {
                    const cx = WALL + 95 + c * ((W - WALL * 2 - 190) / 3);
                    spawnMinion(cx, WALL + 20, c === 1, false, true, "dasher");
                    spawnMinion(cx, H - WALL - 20, c === 2, false, true, "dasher");
                  }
                  sfx.teleport();
                } else if (endless && g.skin === 8) {
                  // Bomber-Schwarm + Lava-Warnzonen
                  addFloat(W / 2, H * 0.25, tb("float.waveBombers"), "#f97316", true);
                  for (let r = 0; r < 6; r++) {
                    const a = (Math.PI * 2 * r) / 6;
                    const rx = Math.max(WALL + 22, Math.min(W - WALL - 22, g.px + Math.cos(a) * 145));
                    const ry = Math.max(WALL + 22, Math.min(H - WALL - 22, g.py + Math.sin(a) * 110));
                    spawnMinion(rx, ry, r === 0, false, true, "bomber");
                  }
                  for (let z = 0; z < 3; z++) {
                    g.zones.push({
                      x: WALL + 90 + Math.random() * (W - WALL * 2 - 180),
                      y: WALL + 60 + Math.random() * (H - WALL * 2 - 120),
                      r: 38,
                      warnLeft: 0.95,
                      warnTotal: 0.95,
                      activeLeft: 3.0,
                      kind: "puddle",
                      dmg: 18,
                    });
                  }
                  sfx.slimeSlam();
                } else if (endless && (g.skin === 7 || g.skin === 11)) {
                  // Sternen-Ring aus allen 4 Ecken (Orbiter)
                  addFloat(W / 2, H * 0.25, tb("float.waveOrbiters"), "#c084fc", true);
                  const pts = [
                    [WALL + 28, WALL + 28],
                    [W - WALL - 28, WALL + 28],
                    [WALL + 28, H - WALL - 28],
                    [W - WALL - 28, H - WALL - 28],
                  ];
                  for (let idx = 0; idx < pts.length; idx++) {
                    const [cx, cy] = pts[idx];
                    spawnMinion(cx, cy, idx % 2 === 0, false, true, "orbiter");
                    spawnMinion(cx + (cx < W / 2 ? 26 : -26), cy, false, false, true, "orbiter");
                  }
                  sfx.teleport();
                } else if (endless && (g.skin === 4 || g.skin === 6)) {
                  // Gefahren-Zone + Splitter/Stuermer
                  addFloat(W / 2, H * 0.25, tb("float.waveHazards"), "#a3e635", true);
                  for (let z = 0; z < 3; z++) {
                    g.zones.push({
                      x: WALL + 80 + z * ((W - WALL * 2 - 160) / 2),
                      y: H * (z === 1 ? 0.32 : 0.68),
                      r: 40,
                      warnLeft: 0.9,
                      warnTotal: 0.9,
                      activeLeft: 3.6,
                      kind: g.skin === 4 ? "puddle" : "trap",
                      dmg: 18,
                    });
                  }
                  spawnMinion(WALL + 30, H * 0.5, true, false, true, g.skin === 4 ? "splitter" : "dasher");
                  spawnMinion(W - WALL - 30, H * 0.5, true, false, true, g.skin === 4 ? "splitter" : "dasher");
                  sfx.ecgWarn();
                } else {
                  addFloat(g.px, g.py - 32, tb("float.surrounded"), "#f87171", true);
                  g.novas.push({ x: g.px, y: g.py, r: 24, maxR: 155, color: "#ef4444", life: 0.45, maxLife: 0.45 });
                  for (let r = 0; r < 8; r++) {
                    const a = (Math.PI * 2 * r) / 8;
                    const rx = Math.max(WALL + 20, Math.min(W - WALL - 20, g.px + Math.cos(a) * 145));
                    const ry = Math.max(WALL + 20, Math.min(H - WALL - 20, g.py + Math.sin(a) * 115));
                    spawnMinion(rx, ry, false, false, true);
                    spawnParticles(rx, ry, "#f87171", 6, 70, 2.4);
                  }
                  sfx.ecgWarn();
                }
              } else if (g.waveEventTriggered === 1 && g.mobsSpawned >= Math.floor(g.mobsTotal * 0.7)) {
                g.waveEventTriggered = 2;
                addFloat(W / 2, H * 0.25, tb("float.eliteLeader"), "#fde047", true);
                if (endless && g.skin >= 8) {
                  spawnMinion(WALL + 30, H * 0.35, true, false, true);
                  spawnMinion(W - WALL - 30, H * 0.65, true, false, true);
                  spawnMinion(W * 0.5, WALL + 24, false, false, true);
                } else {
                  spawnMinion(W - WALL - 30, H * 0.5, true, false, true);
                  spawnMinion(W - WALL - 30, H * 0.35, false, false, true);
                  spawnMinion(W - WALL - 30, H * 0.65, false, false, true);
                }
                sfx.miss();
              }
            }
          } else if (g.minions.length === 0) {
            // Alle Mobs besiegt -> dramatische Boss-Ankuendigung!
            g.phase = "boss_intro";
            g.bossIntroLeft = 1.45;
            g.shake = 0.45;
            g.screenFlash = 0.35;
            g.screenFlashCol = "#ef4444";
            sfx.miss();
            setBossIntroBanner(true);
          }
        } else if (g.phase === "boss_intro") {
          g.bossIntroLeft -= dt;
          if (g.bossIntroLeft <= 0) {
            g.phase = "boss";
            resetSig(sigHost);
            g.bx = g.px > W / 2 ? WALL + 68 : W - WALL - 68;
            g.by = H * 0.5;
            g.bAttackCd = 1.1;
            g.mobSpawnCd = 2.2;
            g.novas.push({ x: g.bx, y: g.by, r: 12, maxR: 150, color: "#ef4444", life: 0.45, maxLife: 0.45 });
            spawnParticles(g.bx, g.by, "#fde047", 22, 160, 4);
            setBossIntroBanner(false);
          }
        } else if (g.phase === "boss") {
          sigUpdate(sigHost, dt);
          // Moderater Mob-Nachschub waehrend des Bosskampfs zum Weiter-Leveln
          g.mobSpawnCd -= dt;
          if (g.mobSpawnCd <= 0 && g.minions.length < 6) {
            g.mobSpawnCd = g.enraged ? 4.2 : 5.2;
            const batch = 2;
            for (let k = 0; k < batch; k++) {
              if (g.minions.length >= 7) break;
              const side = Math.floor(Math.random() * 4);
              const off = 22;
              let sx = W + off;
              let sy = H / 2;
              if (side === 0) { sx = WALL + 24 + Math.random() * (W - WALL * 2 - 48); sy = -off; }
              else if (side === 1) { sx = WALL + 24 + Math.random() * (W - WALL * 2 - 48); sy = H + off; }
              else if (side === 2) { sx = -off; sy = WALL + 24 + Math.random() * (H - WALL * 2 - 48); }
              else { sx = W + off; sy = WALL + 24 + Math.random() * (H - WALL * 2 - 48); }
              g.mobsSpawned++;
              const isElite = g.mobsSpawned % 6 === 0;
              spawnMinion(sx, sy, isElite, true);
            }
          }
        } else if (g.phase === "boss_dying") {
          g.transitionLeft -= dt;
          g.deathBurstCd -= dt;
          const elapsed = Math.max(0, g.transitionTotal - g.transitionLeft);
          const dissolveProg = Math.min(1, elapsed / 1.5); // 0..1 in den ersten 1.5s, danach Loot-Magnet vor Raumwechsel
          if (!g.bossMagnetFired && elapsed >= 0.45) {
            g.bossMagnetFired = true;
            const hasLoot =
              g.gems.length > 0 || g.arenaEvents.some((ev) => ev.kind === "elite_chest" || ev.kind === "magnet_chest");
            g.globalMagnetLeft = Math.max(g.globalMagnetLeft, 2.6);
            if (hasLoot) {
              g.novas.push({ x: g.px, y: g.py, r: 10, maxR: 165, color: "#fde047", life: 0.5, maxLife: 0.5 });
              spawnParticles(g.px, g.py, "#fde047", 14, 120, 3);
              addFloat(g.px, g.py - 28, tb("endless.lootMagnet"), "#fde047", true);
            }
          }
          const lootRemaining =
            g.gems.length > 0 || g.arenaEvents.some((ev) => ev.kind === "elite_chest" || ev.kind === "magnet_chest");
          if (g.bossMagnetFired && lootRemaining) {
            g.globalMagnetLeft = Math.max(g.globalMagnetLeft, 0.35);
            g.invuln = Math.max(g.invuln, 1.5);
          }
          if (dissolveProg < 1 && g.deathBurstCd <= 0) {
            g.deathBurstCd = 0.07;
            // Sanft aufsteigende Licht-Partikel entlang der Aufloesungskante (von unten nach oben)
            const edgeY = g.by + g.bR - dissolveProg * g.bR * 2.1;
            const cols = ["#fde047", "#ffffff", "#bae6fd", "#e9d5ff"];
            for (let k = 0; k < 2; k++) {
              g.particles.push({
                x: g.bx + (Math.random() - 0.5) * g.bR * 1.6,
                y: edgeY + (Math.random() - 0.5) * 8,
                vx: (Math.random() - 0.5) * 18,
                vy: -22 - Math.random() * 34,
                size: 2.2 + Math.random() * 2.0,
                color: cols[Math.floor(Math.random() * cols.length)],
                life: 0.75 + Math.random() * 0.45,
                maxLife: 1.2,
              });
            }
          }
          if (g.transitionLeft <= 0 && (!lootRemaining || g.transitionLeft <= -2.2)) {
            // Erst wenn der Magnet alle Gems & Truhen eingesammelt hat, sanft in den naechsten Raum ueberblenden
            g.phase = "room_warp";
            g.transitionTotal = 1.4;
            g.transitionLeft = 1.4;
            g.warpSwapped = false;
            sfx.teleport();
            addFloat(g.px, g.py - 32, tb("endless.teleport"), "#bae6fd", true);
          }
        } else if (g.phase === "room_warp") {
          g.transitionLeft -= dt;
          const prog = 1 - Math.max(0, g.transitionLeft / Math.max(0.01, g.transitionTotal));
          if (Math.random() < dt * 18) {
            g.particles.push({
              x: g.px + (Math.random() - 0.5) * 28,
              y: g.py + 10 + (Math.random() - 0.5) * 12,
              vx: (Math.random() - 0.5) * 16,
              vy: -32 - Math.random() * 38,
              size: 2 + Math.random() * 1.8,
              color: Math.random() < 0.5 ? "#7dd3fc" : "#e9d5ff",
              life: 0.55,
              maxLife: 0.55,
            });
          }
          if (prog >= 0.5 && !g.warpSwapped) {
            g.warpSwapped = true;
            nextWave();
          }
          if (g.transitionLeft <= 0) {
            g.phase = "mobs";
            g.invuln = Math.max(g.invuln, 0.8);
          }
        }
        for (const a of g.ambient) {
          a.x += a.vx * dt;
          a.y += a.vy * dt;
          if (a.x < WALL) a.x = W - WALL;
          if (a.x > W - WALL) a.x = WALL;
          if (a.y < WALL) a.y = H - WALL;
          if (a.y > H - WALL) a.y = WALL;
        }
        g.ult = Math.min(100, g.ult + dt * (2.6 + intel * 0.03) * (g.shrineBuffActive ? 2.0 : 1));

        const bootsLv = g.upgrades.boots ?? 0;
        const slowMult = g.petSlowLeft > 0 ? 0.62 : 1;
        const moveSpeed = (148 + Math.min(52, agi * 0.65)) * (1 + bootsLv * 0.2) * slowMult * g.sig.moveMult;
        const effDashMaxCd = g.dashMaxCd * Math.pow(0.75, bootsLv) * (runMod === "turbodash" ? 0.55 : 1);

        let mx = 0;
        let my = 0;
        if (g.keys.has("arrowleft") || g.keys.has("a")) mx -= 1;
        if (g.keys.has("arrowright") || g.keys.has("d")) mx += 1;
        if (g.keys.has("arrowup") || g.keys.has("w")) my -= 1;
        if (g.keys.has("arrowdown") || g.keys.has("s")) my += 1;

        if (mx === 0 && my === 0 && (joyVecRef.current.x !== 0 || joyVecRef.current.y !== 0)) {
          mx = joyVecRef.current.x;
          my = joyVecRef.current.y;
        } else if (mx === 0 && my === 0 && g.pointerActive) {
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

        // Boss-Signaturen: Eingabe merken (Freiruetteln / Starr-Blick), Narkose invertiert, Griff/Eis haelt fest
        g.sig.inputX = mx;
        g.sig.inputY = my;
        if (g.sig.invert > 0) {
          mx = -mx;
          my = -my;
        }
        if (g.sig.rootLeft > 0) {
          mx = 0;
          my = 0;
          g.wantDash = false;
        }
        if (g.phase === "room_warp") {
          mx = 0;
          my = 0;
          g.wantDash = false;
          g.wantUlt = false;
          g.dashLeft = 0;
        }
        if (g.phase === "boss_dying" || g.phase === "room_warp") {
          // Waehrend des ruhigen Boss-Aufloesens & Raumwechsels keine neuen Waffen/Schuesse ausloesen (Laufen bleibt bei boss_dying frei!)
          g.fireCd = 0.25;
          g.lightningCd = Math.max(g.lightningCd, 0.25);
          g.novaCd = Math.max(g.novaCd, 0.25);
          g.boomerangCd = Math.max(g.boomerangCd, 0.25);
          g.whipCd = Math.max(g.whipCd, 0.25);
          g.frostCd = Math.max(g.frostCd, 0.25);
          g.meteorCd = Math.max(g.meteorCd, 0.25);
          g.garlicTickCd = Math.max(g.garlicTickCd, 0.25);
          g.beamCd = Math.max(g.beamCd, 0.25);
          g.droneCd = Math.max(g.droneCd, 0.25);
          g.poisonCd = Math.max(g.poisonCd, 0.25);
          g.sawCd = Math.max(g.sawCd, 0.25);
          g.missileCd = Math.max(g.missileCd, 0.25);
          g.holeCd = Math.max(g.holeCd, 0.25);
          g.rainCd = Math.max(g.rainCd, 0.25);
          g.mineCd = Math.max(g.mineCd, 0.25);
          g.flameCd = Math.max(g.flameCd, 0.25);
          g.wolfCd = Math.max(g.wolfCd, 0.25);
          g.turretCd = Math.max(g.turretCd, 0.25);
          g.axeCd = Math.max(g.axeCd, 0.25);
          g.chakramCd = Math.max(g.chakramCd, 0.25);
          g.cloneFireCd = Math.max(g.cloneFireCd, 0.25);
          g.clockCd = Math.max(g.clockCd, 0.25);
          g.pentagramCd = Math.max(g.pentagramCd, 0.25);
          g.shurikenCd = Math.max(g.shurikenCd, 0.25);
          g.railgunCd = Math.max(g.railgunCd, 0.25);
          g.tornadoCd = Math.max(g.tornadoCd, 0.25);
          g.chainCd = Math.max(g.chainCd, 0.25);
          g.quakeCd = Math.max(g.quakeCd, 0.25);
          g.orbCd = Math.max(g.orbCd, 0.25);
        }
        if (mx !== 0 || my !== 0) {
          g.dashDx = mx;
          g.dashDy = my;
          g.walkPhase += dt * 14;
          if (Math.abs(mx) > 0.15) g.facingLeft = mx < 0;
        }

        if (g.wantDash) {
          g.wantDash = false;
          if (g.dashCd <= 0 && g.dashLeft <= 0) {
            g.dashLeft = 0.22;
            g.dashCd = effDashMaxCd;
            spawnParticles(g.px, g.py + 8, "#38bdf8", 8, 70, 3);
            sfx.tap();
            // EVOLUTION: PHANTOM-DASH (Turbo-Stiefel + Heil-Schub & Schild) -> Explosions-Welle beim Dash!
            if ((g.upgrades.boots ?? 0) > 0 && (g.upgrades.shield_heal ?? 0) > 0) {
              const pDmg = Math.round(58 + str * 0.45 + intel * 0.45);
              g.novas.push({ x: g.px, y: g.py, r: 10, maxR: 120, color: "#38bdf8", life: 0.34, maxLife: 0.34 });
              spawnParticles(g.px, g.py, "#38bdf8", 16, 155, 3);
              if (Math.hypot(g.bx - g.px, g.by - g.py) < 120 + g.bR) damageBoss(pDmg, "#38bdf8");
              if (g.phase === "boss" && g.sig.twin && Math.hypot(g.sig.twin.x - g.px, g.sig.twin.y - g.py) < 120 + 28) {
                hitSigTwin(sigHost, pDmg, g.sig.twin.x, g.sig.twin.y);
              }
              for (const m of g.minions) {
                if (Math.hypot(m.x - g.px, m.y - g.py) < 120 + m.r) {
                  m.hp -= pDmg;
                  m.hitFlash = 0.1;
                }
              }
            }
          }
        }

        // PHANTOM-DASH passiv: regeneriert alle 12s ein Schutzschild!
        if ((g.upgrades.boots ?? 0) > 0 && (g.upgrades.shield_heal ?? 0) > 0) {
          g.shieldRegenCd -= dt;
          if (g.shieldRegenCd <= 0) {
            g.shieldRegenCd = 12;
            if (g.shields < 3) {
              g.shields++;
              addFloat(g.px, g.py - 22, tb("float.plusShield"), "#38bdf8");
            }
          }
        }

        if (g.wantUlt) {
          g.wantUlt = false;
          if (g.ult >= 100) {
            g.ult = 0;
            g.shake = 0.45;
            g.screenFlash = 0.32;
            g.screenFlashCol = "#fde047";
            sfx.win();
            for (const b of g.bullets) {
              if (b.fromBoss) spawnParticles(b.x, b.y, "#fde047", 2, 60, 2);
            }
            g.bullets = g.bullets.filter((b) => !b.fromBoss);
            const ultDmg = Math.round((85 + str * 1.1 + intel * 0.9) * (1 + (g.upgrades.vampiric ?? 0) * 0.28));
            damageBoss(ultDmg, "#fde047");
            for (const m of g.minions) m.hp -= ultDmg;
            g.novas.push({ x: g.px, y: g.py, r: 16, maxR: 280, color: "#fde047", life: 0.5, maxLife: 0.5 });
            spawnParticles(g.px, g.py, "#fde047", 24, 180, 3.5);
            addFloat(g.px, g.py - 30, tb("float.superUlt"), "#fde047", true);
          }
        }

        if (g.dashLeft > 0) {
          g.dashLeft -= dt;
          g.pvx = g.dashDx * moveSpeed * 2.75;
          g.pvy = g.dashDy * moveSpeed * 2.75;
          g.px += g.pvx * dt;
          g.py += g.pvy * dt;
          g.ghosts.push({ x: g.px, y: g.py, facingLeft: g.facingLeft, life: 0.2 });
        } else {
          g.pvx = mx * moveSpeed;
          g.pvy = my * moveSpeed;
          g.px += g.pvx * dt;
          g.py += g.pvy * dt;
        }
        if (g.phase === "boss") {
          g.px += g.sig.driftX * dt;
          g.py += g.sig.driftY * dt;
          sigCollide(sigHost);
        }
        g.px = Math.max(WALL + 14, Math.min(W - WALL - 14, g.px));
        g.py = Math.max(WALL + 14, Math.min(H - WALL - 14, g.py));
        g.cloneTrail.unshift({ x: g.px, y: g.py, facingLeft: g.facingLeft });
        if (g.cloneTrail.length > 30) g.cloneTrail.pop();
        g.pentagramFx = Math.max(0, g.pentagramFx - dt);

        // Auto-Fire (Magische Dolche oder EVOLUTION: MASCHINEN-SALVE!)
        const rateLv = g.upgrades.firerate ?? 0;
        const multiLv = g.upgrades.multishot ?? 0;
        const vampLv = g.upgrades.vampiric ?? 0;
        const hasBarrage = multiLv > 0 && rateLv > 0;
        const equipRateBonus = equipCount >= 1 ? 1.1 : 1;
        const equipDmgBonus = equipCount >= 5 ? 1.15 : 1;
        const baseInterval = Math.max(0.11, (0.45 - Math.min(0.12, intel * 0.0012)) / (Math.pow(1.3, rateLv) * equipRateBonus));
        const fireInterval = hasBarrage ? baseInterval * 0.8 : baseInterval;
        const shotDmg = (14 + str * 0.22) * (1 + vampLv * 0.28) * equipDmgBonus * (hasBarrage ? 1.15 : 1);

        g.fireCd -= dt;
        if (g.fireCd <= 0 && (g.phase === "boss" || g.minions.length > 0)) {
          g.fireCd = fireInterval;
          const pt = primaryTarget();
          let tx = pt.x;
          let ty = pt.y;
          let bestD = Math.hypot(tx - g.px, ty - g.py);
          for (const m of g.minions) {
            const d = Math.hypot(m.x - g.px, m.y - g.py);
            if (d < bestD * (g.phase === "boss" ? 0.85 : 1)) {
              bestD = d;
              tx = m.x;
              ty = m.y;
            }
          }
          if (g.phase === "boss" && g.sig.twin) {
            const d = Math.hypot(g.sig.twin.x - g.px, g.sig.twin.y - g.py);
            if (d < bestD) {
              bestD = d;
              tx = g.sig.twin.x;
              ty = g.sig.twin.y;
            }
          }
          const baseAng = Math.atan2(ty - g.py, tx - g.px);
          const count = hasBarrage ? Math.min(6, 3 + multiLv) : 1 + multiLv;
          const spread = hasBarrage ? 0.14 : 0.16;
          for (let i = 0; i < count; i++) {
            const a = baseAng + (i - (count - 1) / 2) * spread;
            g.bullets.push({
              x: g.px + Math.cos(a) * 14,
              y: g.py + Math.sin(a) * 14,
              vx: Math.cos(a) * (hasBarrage ? 390 : 340),
              vy: Math.sin(a) * (hasBarrage ? 390 : 340),
              r: hasBarrage ? 6 : 5,
              dmg: shotDmg,
              fromBoss: false,
              style: hasBarrage ? "plasma" : "dagger",
              pierce: hasBarrage,
              color: hasBarrage ? "#fde047" : vampLv > 0 ? "#fb7185" : "#fde047",
              life: 1.6,
            });
          }
        }

        // Kreisende Klingen (oder EVOLUTION: INFERNO-RING mit brennenden Sensen!)
        const orbitLv = g.upgrades.orbit ?? 0;
        const novaLv = g.upgrades.nova ?? 0;
        const hasInferno = orbitLv > 0 && novaLv > 0;
        if (orbitLv > 0) {
          g.orbitAngle += dt * (3.6 + orbitLv * 0.55 + (hasInferno ? 0.8 : 0));
          const bladeCount = orbitLv * 2 + (hasInferno ? 1 : 0);
          const orbitR = hasInferno ? 56 : 46;
          const bladeDmg = (13 + str * 0.18) * (1 + vampLv * 0.28) * (hasInferno ? 1.55 : 1);
          for (let i = 0; i < bladeCount; i++) {
            const a = g.orbitAngle + (Math.PI * 2 * i) / bladeCount;
            const ox = g.px + Math.cos(a) * orbitR;
            const oy = g.py + Math.sin(a) * orbitR;
            if (hasInferno && Math.random() < dt * 10) {
              spawnParticles(ox, oy, "#fb923c", 1, 35, 2.5);
            }
            if (Math.hypot(ox - g.bx, oy - g.by) < g.bR + (hasInferno ? 16 : 12) && Math.random() < dt * 7.5) {
              damageBoss(bladeDmg, hasInferno ? "#fb923c" : "#38bdf8", ox, oy);
            }
            if (g.phase === "boss" && g.sig.twin && Math.hypot(ox - g.sig.twin.x, oy - g.sig.twin.y) < 28 + (hasInferno ? 16 : 12) && Math.random() < dt * 7.5) {
              hitSigTwin(sigHost, bladeDmg, ox, oy);
            }
            for (const m of g.minions) {
              if (Math.hypot(ox - m.x, oy - m.y) < m.r + (hasInferno ? 16 : 12)) {
                m.hp -= bladeDmg * dt * 9;
                m.hitFlash = 0.08;
              }
            }
          }
        }

        // Ketten-Blitz (oder EVOLUTION: BLUT-GEWITTER mit 3 roten Blitzen + Lebensraub!)
        const lightLv = g.upgrades.lightning ?? 0;
        const hasBloodStorm = lightLv > 0 && vampLv > 0;
        if (lightLv > 0) {
          g.lightningCd -= dt;
          if (g.lightningCd <= 0 && (g.phase === "boss" || g.minions.length > 0)) {
            g.lightningCd = Math.max(0.85, (1.95 - lightLv * 0.3) * (hasBloodStorm ? 0.82 : 1));
            const lDmg = (42 + intel * 0.5) * (1 + (lightLv - 1) * 0.45) * (1 + vampLv * 0.28) * (hasBloodStorm ? 1.35 : 1);
            const pt = primaryTarget();
            const segs = makeJaggedBolt(pt.x, WALL, pt.x, pt.y);
            if (hasBloodStorm) {
              segs.push(...makeJaggedBolt(pt.x - 22, WALL, pt.x - 6, pt.y));
              segs.push(...makeJaggedBolt(pt.x + 22, WALL, pt.x + 6, pt.y));
              g.pHp = Math.min(g.pMaxHp, g.pHp + 6);
              addFloat(g.px, g.py - 20, tb("float.heal", { hp: 6 }), "#f43f5e");
            }
            const hits = [{ x: pt.x, y: pt.y }];
            if (g.phase === "boss") damageBoss(lDmg, hasBloodStorm ? "#f43f5e" : "#e879f9", g.bx, g.by);
            let lastX = pt.x;
            let lastY = pt.y;
            for (const m of g.minions.slice(0, lightLv + (hasBloodStorm ? 3 : 2))) {
              m.hp -= lDmg;
              m.hitFlash = 0.12;
              segs.push(...makeJaggedBolt(lastX, lastY, m.x, m.y));
              hits.push({ x: m.x, y: m.y });
              spawnParticles(m.x, m.y, hasBloodStorm ? "#f43f5e" : "#e879f9", 6, 90, 2.5);
              lastX = m.x;
              lastY = m.y;
            }
            g.lightnings.push({ segments: segs, hits, life: 0.3 });
            sfx.coin();
          }
        }

        // Feuer-Nova
        if (novaLv > 0) {
          g.novaCd -= dt;
          if (g.novaCd <= 0) {
            g.novaCd = Math.max(1.3, 2.35 - novaLv * 0.3);
            const maxR = 115 + novaLv * 28 + (hasInferno ? 30 : 0);
            const nDmg = (48 + str * 0.38 + intel * 0.38) * (1 + (novaLv - 1) * 0.45) * (1 + vampLv * 0.28) * (hasInferno ? 1.35 : 1);
            g.novas.push({ x: g.px, y: g.py, r: 12, maxR, color: hasInferno ? "#ef4444" : "#fb923c", life: 0.4, maxLife: 0.4 });
            spawnParticles(g.px, g.py, "#fb923c", 16, 165, 3.5);
            if (Math.hypot(g.bx - g.px, g.by - g.py) < maxR + g.bR) {
              damageBoss(nDmg, "#fb923c");
            }
            for (const m of g.minions) {
              const md = Math.hypot(m.x - g.px, m.y - g.py);
              if (md < maxR + m.r) {
                m.hp -= nDmg;
                m.hitFlash = 0.12;
                if (md > 1) {
                  m.x += ((m.x - g.px) / md) * 18;
                  m.y += ((m.y - g.py) / md) * 18;
                }
              }
            }
            sfx.punch();
          }
        }

        // === 4 NEUE VAMPIRE-SURVIVORS SPIELER-WAFFEN ===
        const boomLv = g.upgrades.boomerang ?? 0;
        const whipLv = g.upgrades.whip ?? 0;
        const frostLv = g.upgrades.frost_lance ?? 0;
        const meteorLv = g.upgrades.meteor ?? 0;
        const hasHolyStorm = boomLv > 0 && whipLv > 0;
        const hasCataclysm = meteorLv > 0 && frostLv > 0;
        g.bossSlowLeft = Math.max(0, g.bossSlowLeft - dt);

        // 3d) Heiliges Kreuz / Bumerang (fliegt raus & kurvt durch alles zurueck!)
        if (boomLv > 0) {
          g.boomerangCd -= dt;
          if (g.boomerangCd <= 0) {
            g.boomerangCd = Math.max(0.95, 1.85 - boomLv * 0.22);
            const cnt = hasHolyStorm ? boomLv + 1 : boomLv;
            const pt = primaryTarget();
            const angToBoss = Math.atan2(pt.y - g.py, pt.x - g.px);
            const bDmg = (32 + str * 0.34 + agi * 0.24) * (1 + (boomLv - 1) * 0.32) * (1 + vampLv * 0.28) * (hasHolyStorm ? 1.4 : 1);
            for (let i = 0; i < cnt; i++) {
              const a = angToBoss + (i - (cnt - 1) / 2) * 0.32;
              const sp = 290;
              g.bullets.push({
                x: g.px,
                y: g.py,
                vx: Math.cos(a) * sp,
                vy: Math.sin(a) * sp,
                ax: -Math.cos(a) * 340,
                ay: -Math.sin(a) * 340,
                r: hasHolyStorm ? 11 : 9,
                dmg: bDmg,
                fromBoss: false,
                style: "boomerang",
                pierce: true,
                color: hasHolyStorm ? "#fde047" : "#38bdf8",
                life: 2.1,
              });
            }
            sfx.tap();
          }
        }

        // 3e) Vampir-Peitsche (breite horizontale Lichtboegen!)
        if (whipLv > 0) {
          g.whipCd -= dt;
          if (g.whipCd <= 0) {
            g.whipCd = Math.max(0.75, 1.25 - whipLv * 0.14);
            const len = (hasHolyStorm ? 160 : 120) + whipLv * 20;
            const wDmg = (42 + str * 0.5) * (1 + (whipLv - 1) * 0.38) * (1 + vampLv * 0.28) * (hasHolyStorm ? 1.4 : 1);
            const dirs = whipLv >= 2 || hasHolyStorm ? [1, -1] : [g.facingLeft ? -1 : 1];
            const wCol = hasHolyStorm ? "#fde047" : "#e879f9";
            for (const dir of dirs) {
              g.whips.push({ x: g.px, y: g.py, dir, len, color: wCol, life: 0.24, maxLife: 0.24 });
              // Treffer im Peitschen-Korridor (grosszuegige Breite + leichter Rueckstoss auf Mobs)
              const inWhip = (tx: number, ty: number, tr: number) => {
                const dx = (tx - g.px) * dir;
                return dx >= -14 && dx <= len + tr && Math.abs(ty - g.py) <= 36 + tr;
              };
              if (inWhip(g.bx, g.by, g.bR)) damageBoss(wDmg, wCol, g.bx, g.by);
              if (g.sig.twin && inWhip(g.sig.twin.x, g.sig.twin.y, 28)) hitSigTwin(sigHost, wDmg, g.sig.twin.x, g.sig.twin.y);
              for (const m of g.minions) {
                if (inWhip(m.x, m.y, m.r)) {
                  m.hp -= wDmg;
                  m.hitFlash = 0.12;
                  m.x += dir * 14;
                  spawnParticles(m.x, m.y, wCol, 5, 85, 2.5);
                }
              }
            }
            sfx.chop();
          }
        }

        // 3f) Eis-Speer (durchschlagend + verlangsamt Boss!)
        if (frostLv > 0) {
          g.frostCd -= dt;
          if (g.frostCd <= 0) {
            g.frostCd = Math.max(0.85, 1.7 - frostLv * 0.24);
            const pt = primaryTarget();
            const a = Math.atan2(pt.y - g.py, pt.x - g.px);
            const fDmg = (38 + intel * 0.45) * (1 + (frostLv - 1) * 0.4) * (1 + vampLv * 0.28) * (hasCataclysm ? 1.35 : 1);
            const cnt = hasCataclysm ? 3 : frostLv >= 3 ? 2 : 1;
            for (let i = 0; i < cnt; i++) {
              const aa = a + (i - (cnt - 1) / 2) * 0.18;
              g.bullets.push({
                x: g.px,
                y: g.py,
                vx: Math.cos(aa) * 370,
                vy: Math.sin(aa) * 370,
                r: 7,
                dmg: fDmg,
                fromBoss: false,
                style: "frost_lance",
                pierce: true,
                slowsBoss: true,
                color: "#38bdf8",
                life: 1.7,
              });
            }
            sfx.tap();
          }
        }

        // 3g) Kometen-Regen (kracht vom Himmel & hinterlaesst brennende Lava-Zonen!)
        if (meteorLv > 0) {
          g.meteorCd -= dt;
          if (g.meteorCd <= 0) {
            g.meteorCd = Math.max(1.45, 2.65 - meteorLv * 0.3);
            const cnt = hasCataclysm ? meteorLv + 1 : meteorLv;
            const pt = primaryTarget();
            const mDmg = (52 + intel * 0.48 + str * 0.3) * (1 + (meteorLv - 1) * 0.35) * (1 + vampLv * 0.28) * (hasCataclysm ? 1.35 : 1);
            for (let i = 0; i < cnt; i++) {
              const tx = i === 0 ? pt.x : Math.max(WALL + 40, Math.min(W - WALL - 40, pt.x + (Math.random() - 0.5) * 140));
              const ty = i === 0 ? pt.y : Math.max(WALL + 40, Math.min(H - WALL - 40, pt.y + (Math.random() - 0.5) * 110));
              const isFrost = hasCataclysm && i % 2 === 1;
              const col = isFrost ? "#38bdf8" : "#f97316";
              g.novas.push({ x: tx, y: ty, r: 8, maxR: 68, color: col, life: 0.35, maxLife: 0.35 });
              spawnParticles(tx, ty, col, 14, 130, 3.5);
              if (Math.hypot(g.bx - tx, g.by - ty) < 68 + g.bR) {
                damageBoss(mDmg, col, tx, ty);
                if (isFrost) g.bossSlowLeft = Math.max(g.bossSlowLeft, 2.2);
              }
              for (const m of g.minions) {
                if (Math.hypot(m.x - tx, m.y - ty) < 68 + m.r) m.hp -= mDmg;
              }
              g.lavas.push({ x: tx, y: ty, r: 42, life: 3.6, maxLife: 3.6, dps: 28 + meteorLv * 10, kind: isFrost ? "frost" : "fire" });
            }
            g.shake = Math.max(g.shake, 0.16);
            sfx.punch();
          }
        }

        // === 4 WEITERE VAMPIRE-SURVIVORS WAFFEN + EVOLUTIONEN ===
        const garlicLv = g.upgrades.garlic ?? 0;
        const beamLv = g.upgrades.beam ?? 0;
        const droneLv = g.upgrades.drone ?? 0;
        const poisonLv = g.upgrades.poison_flask ?? 0;
        const hasSoulEater = garlicLv > 0 && vampLv > 0;
        const hasSkyCannon = beamLv > 0 && lightLv > 0;
        const hasSwarmFleet = droneLv > 0 && multiLv > 0;
        const hasPlagueInferno = poisonLv > 0 && novaLv > 0;

        // 3h) Heilige Aura / SEELEN-FRESSER (dauerhafte Aura um dein Pet!)
        if (garlicLv > 0) {
          g.garlicTickCd -= dt;
          if (g.garlicTickCd <= 0) {
            g.garlicTickCd = hasSoulEater ? 0.28 : 0.38;
            const auraR = (hasSoulEater ? 92 : 64) + garlicLv * 14;
            const gDmg = (10 + str * 0.12 + intel * 0.12) * garlicLv * (hasSoulEater ? 1.5 : 1);
            let stole = false;
            if (Math.hypot(g.bx - g.px, g.by - g.py) < auraR + g.bR) {
              damageBoss(gDmg, hasSoulEater ? "#f43f5e" : "#86efac", g.bx, g.by);
              stole = true;
            }
            if (g.phase === "boss" && g.sig.twin && Math.hypot(g.sig.twin.x - g.px, g.sig.twin.y - g.py) < auraR + 28) {
              hitSigTwin(sigHost, gDmg, g.sig.twin.x, g.sig.twin.y);
              stole = true;
            }
            for (const m of g.minions) {
              const d = Math.hypot(m.x - g.px, m.y - g.py);
              if (d < auraR + m.r) {
                m.hp -= gDmg * 1.4;
                m.hitFlash = 0.08;
                // Leichter Rueckstoss wie bei Garlic!
                if (d > 1) {
                  m.x += ((m.x - g.px) / d) * 10;
                  m.y += ((m.y - g.py) / d) * 10;
                }
                stole = true;
              }
            }
            if (hasSoulEater && stole) {
              g.pHp = Math.min(g.pMaxHp, g.pHp + 2);
            }
          }
        }

        // 3i) Sonnen-Laser / HIMMELS-KANONE (breiter durchschlagender Laser!)
        if (beamLv > 0) {
          g.beamCd -= dt;
          if (g.beamCd <= 0) {
            g.beamCd = Math.max(1.5, 2.7 - beamLv * 0.3);
            const pt = primaryTarget();
            const ang = Math.atan2(pt.y - g.py, pt.x - g.px);
            const bDmg = (38 + intel * 0.42) * (1 + (beamLv - 1) * 0.35) * (1 + vampLv * 0.28) * (hasSkyCannon ? 1.45 : 1);
            const angles = hasSkyCannon ? [ang - 0.1, ang + 0.1] : [ang];
            const col = hasSkyCannon ? "#fde047" : "#2dd4bf";
            for (const a of angles) {
              const ex = g.px + Math.cos(a) * 600;
              const ey = g.py + Math.sin(a) * 600;
              g.pBeams.push({ x1: g.px, y1: g.py, x2: ex, y2: ey, width: hasSkyCannon ? 18 : 12, color: col, life: 0.28, maxLife: 0.28 });
              const hitLine = (tx: number, ty: number, tr: number) => {
                const dx = tx - g.px;
                const dy = ty - g.py;
                const proj = dx * Math.cos(a) + dy * Math.sin(a);
                if (proj < 0) return false;
                const perp = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a));
                return perp <= (hasSkyCannon ? 14 : 10) + tr;
              };
              if (hitLine(g.bx, g.by, g.bR)) damageBoss(bDmg, col, g.bx, g.by);
              for (const m of g.minions) {
                if (hitLine(m.x, m.y, m.r)) {
                  m.hp -= bDmg;
                  m.hitFlash = 0.12;
                }
              }
            }
            sfx.coin();
          }
        }

        // 3j) Kampf-Drohne / SCHWARM-FLOTTE (schwebende Begleiter mit Auto-Feuer!)
        if (droneLv > 0) {
          g.droneAngle += dt * 1.9;
          g.droneCd -= dt;
          if (g.droneCd <= 0) {
            g.droneCd = hasSwarmFleet ? 0.36 : Math.max(0.45, 0.72 - droneLv * 0.08);
            const dCount = hasSwarmFleet ? 4 : droneLv;
            const dDmg = (11 + agi * 0.16 + str * 0.1) * (1 + vampLv * 0.28);
            const pt = primaryTarget();
            for (let i = 0; i < dCount; i++) {
              const a = g.droneAngle + (Math.PI * 2 * i) / dCount;
              const dx = g.px + Math.cos(a) * 34;
              const dy = g.py + Math.sin(a) * 34;
              const aim = Math.atan2(pt.y - dy, pt.x - dx);
              const shots = hasSwarmFleet ? [-0.14, 0.14] : [0];
              for (const off of shots) {
                g.bullets.push({
                  x: dx,
                  y: dy,
                  vx: Math.cos(aim + off) * 330,
                  vy: Math.sin(aim + off) * 330,
                  r: 4,
                  dmg: dDmg,
                  fromBoss: false,
                  style: hasSwarmFleet ? "plasma" : "dagger",
                  color: "#facc15",
                  life: 1.4,
                });
              }
              // KOMBI: RAKETEN-SCHWARM (Seelen-Raketen + Kampf-Drohne) -> Drohnen feuern zusaetzlich Ziel-Raketen!
              if ((g.upgrades.homing_missiles ?? 0) > 0 && Math.random() < 0.45) {
                g.bullets.push({
                  x: dx,
                  y: dy,
                  vx: Math.cos(aim) * 210,
                  vy: Math.sin(aim) * 210,
                  r: 5,
                  dmg: dDmg * 1.45,
                  fromBoss: false,
                  style: "missile",
                  homing: 3.4,
                  color: "#f472b6",
                  life: 2.2,
                });
              }
            }
          }
        }

        // 3k) Gift-Kolben / SEUCHEN-INFERNO (wirft Saeure-Wolken auf Boss & Minions!)
        if (poisonLv > 0) {
          g.poisonCd -= dt;
          if (g.poisonCd <= 0) {
            g.poisonCd = Math.max(1.5, 2.5 - poisonLv * 0.25);
            const cnt = hasPlagueInferno ? poisonLv + 1 : poisonLv;
            const pt = primaryTarget();
            for (let i = 0; i < cnt; i++) {
              const tx = Math.max(WALL + 40, Math.min(W - WALL - 40, pt.x + (Math.random() - 0.5) * 110));
              const ty = Math.max(WALL + 40, Math.min(H - WALL - 40, pt.y + (Math.random() - 0.5) * 90));
              const rad = hasPlagueInferno ? 56 : 42;
              g.lavas.push({
                x: tx,
                y: ty,
                r: rad,
                life: 4.0,
                maxLife: 4.0,
                dps: (24 + intel * 0.24) * (hasPlagueInferno ? 1.5 : 1),
                kind: "poison",
              });
              spawnParticles(tx, ty, "#a3e635", 10, 95, 3);
              if (hasPlagueInferno) {
                g.novas.push({ x: tx, y: ty, r: 8, maxR: rad + 20, color: "#a3e635", life: 0.35, maxLife: 0.35 });
              }
            }
            sfx.chop();
          }
        }

        // === 4 NEUE SPIELER-WAFFEN + 2 EVOLUTIONEN ===
        const sawLv = g.upgrades.sawblade ?? 0;
        const missileLv = g.upgrades.homing_missiles ?? 0;
        const holeLv = g.upgrades.black_hole ?? 0;
        const rainLv = g.upgrades.holy_rain ?? 0;
        const hasTurboSaw = sawLv > 0 && bootsLv > 0;
        const hasStarSingularity = holeLv > 0 && rainLv > 0;

        // 3l) Saegeblatt / TURBO-KREISSAEGE (abprallende, durchschlagende Metall-Saegeblaetter!)
        if (sawLv > 0) {
          g.sawCd -= dt;
          if (g.sawCd <= 0) {
            g.sawCd = hasTurboSaw ? 1.35 : Math.max(1.5, 2.35 - sawLv * 0.25);
            const cnt = hasTurboSaw ? sawLv + 1 : sawLv;
            const sDmg = (24 + str * 0.26 + agi * 0.14) * (1 + vampLv * 0.28) * (hasTurboSaw ? 1.3 : 1);
            const pt = primaryTarget();
            const baseAng = Math.atan2(pt.y - g.py, pt.x - g.px);
            for (let i = 0; i < cnt; i++) {
              const a = baseAng + (i - (cnt - 1) / 2) * 0.42;
              const spd = hasTurboSaw ? 320 : 255;
              g.bullets.push({
                x: g.px,
                y: g.py,
                vx: Math.cos(a) * spd,
                vy: Math.sin(a) * spd,
                r: hasTurboSaw ? 12 : 10,
                dmg: sDmg,
                fromBoss: false,
                style: "sawblade",
                pierce: true,
                bounces: hasTurboSaw ? 6 : 4,
                color: hasTurboSaw ? "#38bdf8" : "#cbd5e1",
                life: hasTurboSaw ? 4.2 : 3.2,
              });
            }
            sfx.rotate();
          }
        }

        // 3m) Seelen-Raketen (zielsuchende Energie-Raketen jagen automatisch Boss & Mobs!)
        if (missileLv > 0) {
          g.missileCd -= dt;
          if (g.missileCd <= 0) {
            g.missileCd = Math.max(1.05, 1.85 - missileLv * 0.22);
            const cnt = missileLv + 1;
            const mDmg = (26 + intel * 0.26 + agi * 0.14) * (1 + vampLv * 0.28);
            for (let i = 0; i < cnt; i++) {
              const a = -Math.PI / 2 + (i - (cnt - 1) / 2) * 0.65;
              g.bullets.push({
                x: g.px,
                y: g.py,
                vx: Math.cos(a) * 245,
                vy: Math.sin(a) * 245,
                r: 6.5,
                dmg: mDmg,
                fromBoss: false,
                style: "missile",
                homing: 5.2,
                color: "#f472b6",
                life: 2.8,
              });
            }
            sfx.tap();
          }
        }

        // 3n) Schatten-Strudel / STERNEN-SINGULARITAET (Schwarzes Loch saugt Mobs an & zerquetscht sie!)
        if (holeLv > 0) {
          g.holeCd -= dt;
          if (g.holeCd <= 0) {
            g.holeCd = Math.max(2.9, 4.3 - holeLv * 0.35);
            const pt = primaryTarget();
            const rad = hasStarSingularity ? 68 : 48 + holeLv * 6;
            const hx = Math.max(WALL + 48, Math.min(W - WALL - 48, pt.x));
            const hy = Math.max(WALL + 48, Math.min(H - WALL - 48, pt.y));
            g.lavas.push({
              x: hx,
              y: hy,
              r: rad,
              life: 3.6,
              maxLife: 3.6,
              dps: (32 + intel * 0.3) * (1 + vampLv * 0.28) * (hasStarSingularity ? 1.45 : 1),
              kind: "vortex",
            });
            g.novas.push({ x: hx, y: hy, r: 8, maxR: rad + 18, color: "#a855f7", life: 0.38, maxLife: 0.38 });
            sfx.teleport();
          }
        }

        // 3o) Sternen-Hagel / STERNEN-SINGULARITAET (goldene Sternschnuppen krachen vom Himmel!)
        if (rainLv > 0) {
          g.rainCd -= dt;
          if (g.rainCd <= 0) {
            g.rainCd = Math.max(1.45, 2.35 - rainLv * 0.22);
            const cnt = hasStarSingularity ? rainLv + 4 : rainLv + 2;
            const rDmg = (34 + intel * 0.34 + str * 0.14) * (1 + vampLv * 0.28);
            const activeHole = g.lavas.find((l) => l.kind === "vortex");
            for (let i = 0; i < cnt; i++) {
              let sx: number;
              let sy: number;
              if (hasStarSingularity && activeHole && i < 2) {
                sx = activeHole.x + (Math.random() - 0.5) * 32;
                sy = activeHole.y + (Math.random() - 0.5) * 32;
              } else if (g.minions.length > 0 && (g.phase !== "boss" || i % 2 === 1)) {
                const m = g.minions[Math.floor(Math.random() * g.minions.length)];
                sx = m.x;
                sy = m.y;
              } else if (g.phase === "boss") {
                sx = g.bx + (Math.random() - 0.5) * 30;
                sy = g.by + (Math.random() - 0.5) * 30;
              } else {
                sx = WALL + 50 + Math.random() * (W - WALL * 2 - 100);
                sy = WALL + 50 + Math.random() * (H - WALL * 2 - 100);
              }
              g.novas.push({ x: sx, y: sy, r: 6, maxR: 48, color: "#fde047", life: 0.32, maxLife: 0.32 });
              spawnParticles(sx, sy, "#fde047", 10, 110, 3);
              if (g.phase === "boss" && Math.hypot(g.bx - sx, g.by - sy) < 48 + g.bR) {
                damageBoss(rDmg, "#fde047", g.bx, g.by);
              }
              for (const m of g.minions) {
                if (Math.hypot(m.x - sx, m.y - sy) < 48 + m.r) {
                  m.hp -= rDmg;
                  m.hitFlash = 0.12;
                }
              }
            }
            sfx.coin();
          }
        }

        // === 6 NEUE SPIELER-WAFFEN + 3 EVOLUTIONEN ===
        const mineLv = g.upgrades.shock_mine ?? 0;
        const flameLv = g.upgrades.flamethrower ?? 0;
        const wolfLv = g.upgrades.spirit_wolf ?? 0;
        const turretLv = g.upgrades.turret ?? 0;
        const axeLv = g.upgrades.axe_arc ?? 0;
        const chakramLv = g.upgrades.chakram ?? 0;
        const hasNapalm = mineLv > 0 && flameLv > 0;
        const hasAlphaPack = wolfLv > 0 && turretLv > 0;
        const hasCrimsonVortex = axeLv > 0 && chakramLv > 0;

        // 3p) Schock-Mine / NAPALM-MINENFELD
        if (mineLv > 0) {
          g.mineCd -= dt;
          if (g.mineCd <= 0 && g.mines.length < (hasNapalm ? 8 : 5 + mineLv)) {
            g.mineCd = Math.max(1.1, 2.2 - mineLv * 0.25);
            g.mines.push({
              x: g.px,
              y: g.py,
              r: hasNapalm ? 24 : 18,
              dmg: (36 + intel * 0.34 + str * 0.16) * (1 + (mineLv - 1) * 0.35) * (1 + vampLv * 0.28) * (hasNapalm ? 1.4 : 1),
              life: 11,
              napalm: hasNapalm,
            });
            sfx.tap();
          }
        }
        for (let i = g.mines.length - 1; i >= 0; i--) {
          const mn = g.mines[i];
          if (!mn) continue;
          mn.life -= dt;
          let trigger = false;
          if (g.phase === "boss" && Math.hypot(g.bx - mn.x, g.by - mn.y) < mn.r + g.bR) trigger = true;
          if (!trigger) {
            for (const m of g.minions) {
              if (Math.hypot(m.x - mn.x, m.y - mn.y) < mn.r + m.r + 6) { trigger = true; break; }
            }
          }
          if (trigger) {
            const expR = mn.napalm ? 96 : 72;
            const col = mn.napalm ? "#fb923c" : "#38bdf8";
            g.novas.push({ x: mn.x, y: mn.y, r: 8, maxR: expR, color: col, life: 0.36, maxLife: 0.36 });
            spawnParticles(mn.x, mn.y, col, 16, 150, 3.5);
            if (g.phase === "boss" && Math.hypot(g.bx - mn.x, g.by - mn.y) < expR + g.bR) {
              damageBoss(mn.dmg, col, mn.x, mn.y);
            }
            for (const m of g.minions) {
              if (Math.hypot(m.x - mn.x, m.y - mn.y) < expR + m.r) {
                m.hp -= mn.dmg * 1.25;
                m.hitFlash = 0.12;
              }
            }
            if (mn.napalm) {
              g.lavas.push({ x: mn.x, y: mn.y, r: 42, life: 3.4, maxLife: 3.4, dps: 26 + flameLv * 8, kind: "fire" });
            }
            sfx.punch();
            g.mines.splice(i, 1);
            continue;
          }
          if (mn.life <= 0) g.mines.splice(i, 1);
        }

        // 3q) Flammenwerfer / NAPALM-MINENFELD
        if (flameLv > 0) {
          g.flameCd -= dt;
          if (g.flameCd <= 0 && (g.phase === "boss" || g.minions.length > 0)) {
            g.flameCd = hasNapalm ? 0.13 : Math.max(0.14, 0.24 - flameLv * 0.03);
            const pt = primaryTarget();
            const baseA = Math.atan2(pt.y - g.py, pt.x - g.px);
            const cnt = hasNapalm ? 3 : flameLv >= 2 ? 2 : 1;
            const fDmg = (11 + str * 0.14 + intel * 0.12) * (1 + (flameLv - 1) * 0.3) * (1 + vampLv * 0.28) * (hasNapalm ? 1.3 : 1);
            for (let k = 0; k < cnt; k++) {
              const a = baseA + (Math.random() - 0.5) * 0.38;
              const spd = 250 + Math.random() * 55;
              g.bullets.push({
                x: g.px + Math.cos(a) * 14,
                y: g.py + Math.sin(a) * 14,
                vx: Math.cos(a) * spd,
                vy: Math.sin(a) * spd,
                r: hasNapalm ? 9 : 7.5,
                dmg: fDmg,
                fromBoss: false,
                style: "flame",
                pierce: true,
                color: hasNapalm ? "#ef4444" : "#fb923c",
                life: 0.42,
              });
            }
          }
        }

        // 3r) Geister-Woelfe / ALPHA-RUDEL
        if (wolfLv > 0) {
          const maxWolves = hasAlphaPack ? wolfLv + 2 : wolfLv;
          g.wolfCd -= dt;
          if (g.wolfCd <= 0 && g.wolves.length < maxWolves) {
            g.wolfCd = 1.6;
            g.wolves.push({ x: g.px, y: g.py, vx: 0, vy: 0, biteCd: 0, life: 16, alpha: hasAlphaPack });
          }
          const wDmg = (22 + agi * 0.22 + str * 0.16) * (1 + (wolfLv - 1) * 0.3) * (1 + vampLv * 0.28) * (hasAlphaPack ? 1.4 : 1);
          for (let i = g.wolves.length - 1; i >= 0; i--) {
            const w = g.wolves[i];
            if (!w) continue;
            w.life -= dt;
            w.biteCd = Math.max(0, w.biteCd - dt);
            let tx = g.phase === "boss" ? g.bx : g.px;
            let ty = g.phase === "boss" ? g.by : g.py;
            let targetMinion: Minion | null = null;
            let bestD = g.phase === "boss" ? Math.hypot(g.bx - w.x, g.by - w.y) : Infinity;
            for (const m of g.minions) {
              const d = Math.hypot(m.x - w.x, m.y - w.y);
              if (d < bestD) { bestD = d; tx = m.x; ty = m.y; targetMinion = m; }
            }
            const dx = tx - w.x;
            const dy = ty - w.y;
            const d = Math.hypot(dx, dy) || 1;
            const spd = w.alpha ? 275 : 230;
            w.vx = (dx / d) * spd;
            w.vy = (dy / d) * spd;
            w.x += w.vx * dt;
            w.y += w.vy * dt;
            if (w.biteCd <= 0) {
              if (targetMinion && d < targetMinion.r + 16) {
                targetMinion.hp -= wDmg * 1.3;
                targetMinion.hitFlash = 0.12;
                spawnParticles(targetMinion.x, targetMinion.y, w.alpha ? "#fde047" : "#67e8f9", 6, 95, 2.5);
                w.biteCd = 0.42;
              } else if (g.phase === "boss" && Math.hypot(g.bx - w.x, g.by - w.y) < g.bR + 18) {
                damageBoss(wDmg, w.alpha ? "#fde047" : "#67e8f9", w.x, w.y);
                w.biteCd = 0.46;
              }
            }
            if (w.life <= 0) g.wolves.splice(i, 1);
          }
        }

        // 3s) Kristall-Geschuetz / ALPHA-RUDEL
        if (turretLv > 0) {
          g.turretCd -= dt;
          const maxTurrets = hasAlphaPack ? turretLv + 2 : turretLv + 1;
          if (g.turretCd <= 0 && g.turrets.length < maxTurrets) {
            g.turretCd = Math.max(2.8, 4.8 - turretLv * 0.5);
            g.turrets.push({ x: g.px, y: g.py, life: 11, maxLife: 11, fireCd: 0.25, alpha: hasAlphaPack });
            sfx.rotate();
          }
          const tDmg = (15 + intel * 0.2 + str * 0.1) * (1 + (turretLv - 1) * 0.28) * (1 + vampLv * 0.28) * (hasAlphaPack ? 1.35 : 1);
          for (let i = g.turrets.length - 1; i >= 0; i--) {
            const tr = g.turrets[i];
            tr.life -= dt;
            tr.fireCd -= dt;
            if (tr.fireCd <= 0 && (g.phase === "boss" || g.minions.length > 0)) {
              tr.fireCd = tr.alpha ? 0.34 : 0.48;
              let tx = g.phase === "boss" ? g.bx : W / 2;
              let ty = g.phase === "boss" ? g.by : H / 2;
              let bestD = g.phase === "boss" ? Math.hypot(g.bx - tr.x, g.by - tr.y) : Infinity;
              for (const m of g.minions) {
                const d = Math.hypot(m.x - tr.x, m.y - tr.y);
                if (d < bestD) { bestD = d; tx = m.x; ty = m.y; }
              }
              const aim = Math.atan2(ty - tr.y, tx - tr.x);
              const shots = tr.alpha ? [-0.1, 0.1] : [0];
              for (const off of shots) {
                g.bullets.push({
                  x: tr.x,
                  y: tr.y,
                  vx: Math.cos(aim + off) * 360,
                  vy: Math.sin(aim + off) * 360,
                  r: 4.5,
                  dmg: tDmg,
                  fromBoss: false,
                  style: tr.alpha ? "plasma" : "dagger",
                  color: tr.alpha ? "#67e8f9" : "#c084fc",
                  life: 1.5,
                });
              }
            }
            if (tr.life <= 0) g.turrets.splice(i, 1);
          }
        }

        // 3t) Wurf-Axt (hoher Schwerkraft-Bogen!) / BLUT-WIRBEL
        if (axeLv > 0) {
          g.axeCd -= dt;
          if (g.axeCd <= 0) {
            g.axeCd = Math.max(1.0, 1.85 - axeLv * 0.22);
            const cnt = hasCrimsonVortex ? axeLv + 2 : axeLv + 1;
            const aDmg = (30 + str * 0.32) * (1 + (axeLv - 1) * 0.35) * (1 + vampLv * 0.28) * (hasCrimsonVortex ? 1.4 : 1);
            for (let i = 0; i < cnt; i++) {
              const dir = i % 2 === 0 ? 1 : -1;
              const spreadX = (65 + Math.floor(i / 2) * 48) * dir;
              g.bullets.push({
                x: g.px,
                y: g.py - 8,
                vx: spreadX,
                vy: -265 - (i % 2) * 28,
                ay: 520,
                r: hasCrimsonVortex ? 12 : 9.5,
                dmg: aDmg,
                fromBoss: false,
                style: "axe",
                pierce: true,
                color: hasCrimsonVortex ? "#f43f5e" : "#f87171",
                life: 2.2,
              });
            }
            sfx.chop();
          }
        }

        // 3u) Ketten-Chakram (Ricochet von Gegner zu Gegner!) / BLUT-WIRBEL
        if (chakramLv > 0) {
          g.chakramCd -= dt;
          if (g.chakramCd <= 0 && (g.phase === "boss" || g.minions.length > 0)) {
            g.chakramCd = Math.max(1.2, 2.2 - chakramLv * 0.25);
            const pt = primaryTarget();
            const ang = Math.atan2(pt.y - g.py, pt.x - g.px);
            const cDmg = (24 + agi * 0.24 + str * 0.16) * (1 + (chakramLv - 1) * 0.32) * (1 + vampLv * 0.28) * (hasCrimsonVortex ? 1.35 : 1);
            const cnt = hasCrimsonVortex ? 2 : 1;
            for (let i = 0; i < cnt; i++) {
              const a = ang + (i === 0 ? 0 : 0.25);
              g.bullets.push({
                x: g.px,
                y: g.py,
                vx: Math.cos(a) * 340,
                vy: Math.sin(a) * 340,
                r: hasCrimsonVortex ? 10 : 8,
                dmg: cDmg,
                fromBoss: false,
                style: "chakram",
                ricochets: hasCrimsonVortex ? 7 : 3 + chakramLv,
                hitIds: [],
                color: hasCrimsonVortex ? "#f43f5e" : "#fde047",
                life: 3.2,
              });
            }
            sfx.rotate();
          }
        }

        // 3v) Schatten-Klon / GEISTER-ARMEE (zeitversetzter Pet-Klon feuert mit!)
        const cloneLv = g.upgrades.shadow_clone ?? 0;
        const clockLv = g.upgrades.clock_lancet ?? 0;
        const pentLv = g.upgrades.pentagram ?? 0;
        const hasPhantomArmy = cloneLv > 0 && wolfLv > 0;
        const hasTimeEclipse = clockLv > 0 && pentLv > 0;

        if (cloneLv > 0) {
          g.cloneFireCd -= dt;
          if (g.cloneFireCd <= 0 && (g.phase === "boss" || g.minions.length > 0)) {
            g.cloneFireCd = hasPhantomArmy ? 0.34 : Math.max(0.36, 0.62 - cloneLv * 0.08);
            const slots = hasPhantomArmy ? [12, 24] : [14];
            const pt = primaryTarget();
            const cDmg = (14 + agi * 0.18 + str * 0.14) * (1 + (cloneLv - 1) * 0.3) * (1 + vampLv * 0.28) * (hasPhantomArmy ? 1.35 : 1);
            for (const idx of slots) {
              const pos = g.cloneTrail[Math.min(idx, g.cloneTrail.length - 1)] ?? { x: g.px - 22, y: g.py, facingLeft: g.facingLeft };
              const aim = Math.atan2(pt.y - pos.y, pt.x - pos.x);
              const shots = hasPhantomArmy ? [-0.12, 0.12] : [0];
              for (const off of shots) {
                g.bullets.push({
                  x: pos.x,
                  y: pos.y,
                  vx: Math.cos(aim + off) * 355,
                  vy: Math.sin(aim + off) * 355,
                  r: 5,
                  dmg: cDmg,
                  fromBoss: false,
                  style: hasPhantomArmy ? "plasma" : "dagger",
                  color: "#c084fc",
                  life: 1.5,
                });
              }
            }
          }
        }

        // 3w) Eis-Uhr (Clock Lancet: drehender Eisstrahl friert Mobs komplett ein!)
        if (clockLv > 0) {
          g.clockCd -= dt;
          if (g.clockCd <= 0) {
            g.clockCd = Math.max(0.85, 1.65 - clockLv * 0.22);
            g.clockAngle += Math.PI / 6; // 30-Grad-Uhrzeiger-Takt!
            const angles = hasTimeEclipse ? [g.clockAngle, g.clockAngle + Math.PI] : [g.clockAngle];
            const freezeDur = 2.4 + clockLv * 0.45;
            for (const a of angles) {
              const ex = g.px + Math.cos(a) * 520;
              const ey = g.py + Math.sin(a) * 520;
              g.pBeams.push({ x1: g.px, y1: g.py, x2: ex, y2: ey, width: 9, color: "#7dd3fc", life: 0.24, maxLife: 0.24 });
              const hitRay = (tx: number, ty: number, tr: number) => {
                const dx = tx - g.px;
                const dy = ty - g.py;
                const proj = dx * Math.cos(a) + dy * Math.sin(a);
                if (proj < 0) return false;
                return Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) <= 12 + tr;
              };
              for (const m of g.minions) {
                if (hitRay(m.x, m.y, m.r)) {
                  m.freezeLeft = Math.max(m.freezeLeft ?? 0, freezeDur);
                  m.hp -= 12 + intel * 0.14;
                  spawnParticles(m.x, m.y, "#bae6fd", 6, 75, 2.5);
                }
              }
              if (g.phase === "boss" && hitRay(g.bx, g.by, g.bR)) {
                g.bossSlowLeft = Math.max(g.bossSlowLeft, 2.8);
                damageBoss(18 + intel * 0.2, "#7dd3fc", g.bx, g.by);
              }
            }
            sfx.tap();
          }
        }

        // 3x) Heiliges Pentagramm / ZEIT-EKLIPSE (loescht Mobs & Projektile in XP-Gems!)
        if (pentLv > 0) {
          g.pentagramCd -= dt;
          if (g.pentagramCd <= 0) {
            const baseCd = Math.max(9.5, 15.5 - pentLv * 2.2);
            g.pentagramCd = hasTimeEclipse ? baseCd * 0.7 : baseCd;
            g.pentagramFx = 0.85;
            g.shake = Math.max(g.shake, 0.35);
            g.screenFlash = 0.28;
            g.screenFlashCol = hasTimeEclipse ? "#7dd3fc" : "#f43f5e";
            sfx.win();
            // Alle feindlichen Projektile in XP-Partikel aufloesen!
            for (const b of g.bullets) {
              if (b.fromBoss) spawnParticles(b.x, b.y, "#f43f5e", 2, 55, 2);
            }
            g.bullets = g.bullets.filter((b) => !b.fromBoss);
            const pDmg = (95 + intel * 0.9 + str * 0.4) * (1 + (pentLv - 1) * 0.35) * (hasTimeEclipse ? 1.35 : 1);
            if (g.phase === "boss") {
              damageBoss(pDmg, hasTimeEclipse ? "#7dd3fc" : "#f43f5e", g.bx, g.by);
              if (hasTimeEclipse) g.bossSlowLeft = Math.max(g.bossSlowLeft, 4.0);
            }
            for (const m of g.minions) {
              if (!m.elite) m.hp = 0;
              else m.hp -= pDmg * 1.4;
            }
            addFloat(g.px, g.py - 32, hasTimeEclipse ? tb("float.timeEclipse") : tb("float.pentagram"), hasTimeEclipse ? "#7dd3fc" : "#f43f5e", true);
          }
        }

        // === 6 NEUE EINZIGARTIGE SPIELER-WAFFEN + 6 NEUE KOMBIS ===
        const shurikenLv = g.upgrades.shuriken ?? 0;
        const railgunLv = g.upgrades.railgun ?? 0;
        const tornadoLv = g.upgrades.tornado ?? 0;
        const chainLv = g.upgrades.chain_hook ?? 0;
        const quakeLv = g.upgrades.quake_stomp ?? 0;
        const orbLv = g.upgrades.ricochet_orb ?? 0;
        const hasShadowStorm = shurikenLv > 0 && cloneLv > 0;
        const hasHyperRail = railgunLv > 0 && (g.upgrades.beam ?? 0) > 0;
        const hasThunderCyclone = tornadoLv > 0 && (g.upgrades.lightning ?? 0) > 0;
        const hasSoulShackle = chainLv > 0 && vampLv > 0;
        const hasTectonicRift = quakeLv > 0 && (g.upgrades.meteor ?? 0) > 0;
        const hasTeslaOrb = orbLv > 0 && (g.upgrades.orbit ?? 0) > 0;

        // 3y) Schatten-Shuriken / SCHATTEN-STURM (blitzschnelle durchschlagende Ninja-Stern-Salven!)
        if (shurikenLv > 0) {
          g.shurikenCd -= dt;
          if (g.shurikenCd <= 0 && (g.phase === "boss" || g.minions.length > 0)) {
            g.shurikenCd = hasShadowStorm ? 0.42 : Math.max(0.48, 0.85 - shurikenLv * 0.12);
            const pt = primaryTarget();
            const baseA = Math.atan2(pt.y - g.py, pt.x - g.px);
            const count = hasShadowStorm ? 5 : 2 + shurikenLv;
            const sDmg = (16 + agi * 0.22 + str * 0.12) * (1 + (shurikenLv - 1) * 0.28) * (1 + vampLv * 0.28) * (hasShadowStorm ? 1.3 : 1);
            const origins = hasShadowStorm
              ? [
                  { x: g.px, y: g.py },
                  g.cloneTrail[Math.min(14, g.cloneTrail.length - 1)] ?? { x: g.px - 22, y: g.py },
                ]
              : [{ x: g.px, y: g.py }];
            for (const o of origins) {
              for (let k = 0; k < count; k++) {
                const spread = (k - (count - 1) / 2) * 0.19;
                const a = baseA + spread;
                g.bullets.push({
                  x: o.x,
                  y: o.y,
                  vx: Math.cos(a) * 390,
                  vy: Math.sin(a) * 390,
                  r: hasShadowStorm ? 7.5 : 6.5,
                  dmg: sDmg,
                  fromBoss: false,
                  style: "shuriken",
                  pierce: true,
                  color: hasShadowStorm ? "#fde047" : "#e2e8f0",
                  life: 1.25,
                });
              }
            }
            sfx.tap();
          }
        }

        // 3z) Railgun-Schuss / HYPER-RAILGUN (ultra-starker durchschlagender Crit-Strahl quer durch die Arena!)
        if (railgunLv > 0) {
          g.railgunCd -= dt;
          if (g.railgunCd <= 0 && (g.phase === "boss" || g.minions.length > 0)) {
            g.railgunCd = hasHyperRail ? 1.85 : Math.max(2.0, 3.1 - railgunLv * 0.35);
            const pt = primaryTarget();
            const baseA = Math.atan2(pt.y - g.py, pt.x - g.px);
            const rDmg = (72 + intel * 0.6 + str * 0.35) * (1 + (railgunLv - 1) * 0.38) * (1 + vampLv * 0.28) * (hasHyperRail ? 1.45 : 1);
            const angles = hasHyperRail ? [baseA - 0.08, baseA + 0.08] : [baseA];
            const col = hasHyperRail ? "#fde047" : "#38bdf8";
            for (const a of angles) {
              const x2 = g.px + Math.cos(a) * 760;
              const y2 = g.py + Math.sin(a) * 760;
              g.pBeams.push({ x1: g.px, y1: g.py, x2, y2, width: hasHyperRail ? 12 : 8, color: col, life: 0.3, maxLife: 0.3 });
              const hitRail = (tx: number, ty: number, tr: number) => {
                const dx = tx - g.px;
                const dy = ty - g.py;
                const proj = dx * Math.cos(a) + dy * Math.sin(a);
                if (proj < 0) return false;
                return Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) <= (hasHyperRail ? 16 : 12) + tr;
              };
              if (g.phase === "boss" && hitRail(g.bx, g.by, g.bR)) {
                damageBoss(rDmg, col, g.bx, g.by);
                if (hasHyperRail) {
                  g.novas.push({ x: g.bx, y: g.by, r: 8, maxR: 85, color: "#fde047", life: 0.3, maxLife: 0.3 });
                }
              }
              for (const m of g.minions) {
                if (hitRail(m.x, m.y, m.r)) {
                  m.hp -= rDmg * 1.25;
                  m.hitFlash = 0.14;
                  spawnParticles(m.x, m.y, col, 6, 110, 2.5);
                }
              }
            }
            g.shake = Math.max(g.shake, 0.16);
            sfx.shot();
          }
        }

        // 3za) Wirbelsturm / DONNER-ZYKLON (wandernde Tornados, die Mobs ansaugen & zerwirbeln!)
        if (tornadoLv > 0) {
          g.tornadoCd -= dt;
          const maxT = hasThunderCyclone ? 2 : Math.min(2, tornadoLv);
          if (g.tornadoCd <= 0 && g.tornadoes.length < maxT) {
            g.tornadoCd = Math.max(2.6, 4.2 - tornadoLv * 0.45);
            const pt = primaryTarget();
            const a = Math.atan2(pt.y - g.py, pt.x - g.px);
            g.tornadoes.push({
              x: g.px + Math.cos(a) * 28,
              y: g.py + Math.sin(a) * 28,
              vx: Math.cos(a) * 105,
              vy: Math.sin(a) * 105,
              r: hasThunderCyclone ? 38 : 28 + tornadoLv * 3,
              life: 6.5,
              maxLife: 6.5,
              thunder: hasThunderCyclone,
              zapCd: 0.4,
            });
          }
        }
        for (let i = g.tornadoes.length - 1; i >= 0; i--) {
          const tn = g.tornadoes[i];
          if (!tn) continue;
          tn.life -= dt;
          tn.x += tn.vx * dt;
          tn.y += tn.vy * dt;
          if (tn.x < WALL + tn.r || tn.x > W - WALL - tn.r) tn.vx *= -1;
          if (tn.y < WALL + tn.r || tn.y > H - WALL - tn.r) tn.vy *= -1;
          const tDps = (36 + intel * 0.35 + agi * 0.15) * (1 + Math.max(0, tornadoLv - 1) * 0.3) * (1 + vampLv * 0.28) * (tn.thunder ? 1.35 : 1);
          if (g.phase === "boss" && Math.hypot(g.bx - tn.x, g.by - tn.y) < tn.r + g.bR && Math.random() < dt * 4) {
            damageBoss(tDps * 0.28, tn.thunder ? "#fde047" : "#5eead4", tn.x, tn.y);
          }
          for (const m of g.minions) {
            const md = Math.hypot(m.x - tn.x, m.y - tn.y);
            if (md < tn.r * 2.1 && md > 4) {
              m.x += ((tn.x - m.x) / md) * 115 * dt;
              m.y += ((tn.y - m.y) / md) * 115 * dt;
            }
            if (md < tn.r + m.r) m.hp -= tDps * dt;
          }
          if (tn.thunder) {
            tn.zapCd -= dt;
            if (tn.zapCd <= 0) {
              tn.zapCd = 0.65;
              const target =
                g.phase === "boss" && Math.hypot(g.bx - tn.x, g.by - tn.y) < 170
                  ? { x: g.bx, y: g.by, boss: true, m: null as Minion | null }
                  : (() => {
                      const m = g.minions.find((x) => Math.hypot(x.x - tn.x, x.y - tn.y) < 160);
                      return m ? { x: m.x, y: m.y, boss: false, m } : null;
                    })();
              if (target) {
                g.lightnings.push({
                  segments: makeJaggedBolt(tn.x, tn.y, target.x, target.y),
                  hits: [{ x: target.x, y: target.y }],
                  life: 0.22,
                });
                if (target.boss) damageBoss(tDps * 0.55, "#fde047", target.x, target.y);
                else if (target.m) target.m.hp -= tDps * 0.7;
              }
            }
          }
          if (tn.life <= 0) g.tornadoes.splice(i, 1);
        }

        // 3zb) Seelen-Kette / SEELEN-FESSEL (verbindet Pet mit naechsten Gegnern & jagt Schockwellen durch die Kette!)
        if (chainLv > 0) {
          g.chainCd -= dt;
          if (g.chainCd <= 0 && (g.phase === "boss" || g.minions.length > 0)) {
            g.chainCd = hasSoulShackle ? 0.72 : Math.max(0.85, 1.35 - chainLv * 0.16);
            const maxLinks = hasSoulShackle ? 3 : Math.min(2, chainLv);
            const cDmg = (26 + str * 0.22 + intel * 0.2) * (1 + (chainLv - 1) * 0.3) * (1 + vampLv * 0.28) * (hasSoulShackle ? 1.35 : 1);
            const targets: { x: number; y: number; boss: boolean; m: Minion | null; d: number }[] = [];
            if (g.phase === "boss") {
              targets.push({ x: g.bx, y: g.by, boss: true, m: null, d: Math.hypot(g.bx - g.px, g.by - g.py) });
            }
            for (const m of g.minions) {
              targets.push({ x: m.x, y: m.y, boss: false, m, d: Math.hypot(m.x - g.px, m.y - g.py) });
            }
            targets.sort((a, b) => a.d - b.d);
            const col = hasSoulShackle ? "#f43f5e" : "#f472b6";
            for (const tg of targets.slice(0, maxLinks)) {
              if (tg.d > 250) continue;
              g.pBeams.push({ x1: g.px, y1: g.py, x2: tg.x, y2: tg.y, width: hasSoulShackle ? 5.5 : 4, color: col, life: 0.24, maxLife: 0.24 });
              if (tg.boss) damageBoss(cDmg, col, tg.x, tg.y);
              else if (tg.m) {
                tg.m.hp -= cDmg * 1.25;
                tg.m.hitFlash = 0.12;
              }
              if (hasSoulShackle) g.pHp = Math.min(g.pMaxHp, g.pHp + 2);
            }
          }
        }

        // 3zc) Erdbeben-Stampfer / TEKTONIK-RISS (3 gestaffelte Erdbeben-Ringe, die Gegner bremsen!)
        if (quakeLv > 0) {
          g.quakeCd -= dt;
          if (g.quakeCd <= 0 && (g.phase === "boss" || g.minions.length > 0)) {
            g.quakeCd = hasTectonicRift ? 2.4 : Math.max(2.6, 3.8 - quakeLv * 0.4);
            const qR = 115 + quakeLv * 18;
            const qDmg = (34 + str * 0.35 + petStats[3] * 0.2) * (1 + (quakeLv - 1) * 0.32) * (1 + vampLv * 0.28) * (hasTectonicRift ? 1.35 : 1);
            g.novas.push({ x: g.px, y: g.py, r: 10, maxR: qR, color: "#f59e0b", life: 0.42, maxLife: 0.42 });
            g.novas.push({ x: g.px, y: g.py, r: 6, maxR: qR * 0.65, color: "#fde047", life: 0.32, maxLife: 0.32 });
            if (g.phase === "boss" && Math.hypot(g.bx - g.px, g.by - g.py) < qR + g.bR) {
              damageBoss(qDmg, "#f59e0b", g.bx, g.by);
              g.bossSlowLeft = Math.max(g.bossSlowLeft, 1.2);
            }
            for (const m of g.minions) {
              if (Math.hypot(m.x - g.px, m.y - g.py) < qR + m.r) {
                m.hp -= qDmg * 1.3;
                m.hitFlash = 0.14;
                m.freezeLeft = Math.max(m.freezeLeft ?? 0, 0.55);
              }
            }
            if (hasTectonicRift) {
              const pt = primaryTarget();
              g.lavas.push({ x: pt.x, y: pt.y, r: 44, life: 3.2, maxLife: 3.2, dps: 32 + intel * 0.3, kind: "fire" });
              spawnParticles(pt.x, pt.y, "#f97316", 12, 130, 3);
            }
            g.shake = Math.max(g.shake, 0.2);
            sfx.slimeSlam();
          }
        }

        // 3zd) Plasma-Kugel / TESLA-SPHAERE (grosse abprallende Energie-Kugel zapt permanent nahe Gegner!)
        if (orbLv > 0) {
          g.orbCd -= dt;
          const maxOrbs = hasTeslaOrb ? 2 : 1;
          if (g.orbCd <= 0 && g.plasmaOrbs.length < maxOrbs) {
            g.orbCd = Math.max(2.6, 4.4 - orbLv * 0.5);
            const pt = primaryTarget();
            const a = Math.atan2(pt.y - g.py, pt.x - g.px);
            g.plasmaOrbs.push({
              x: g.px,
              y: g.py,
              vx: Math.cos(a) * 145,
              vy: Math.sin(a) * 145,
              r: hasTeslaOrb ? 20 : 15 + orbLv * 2,
              life: 7.5,
              maxLife: 7.5,
              tesla: hasTeslaOrb,
              zapCd: 0.25,
            });
          }
        }
        for (let i = g.plasmaOrbs.length - 1; i >= 0; i--) {
          const orb = g.plasmaOrbs[i];
          if (!orb) continue;
          orb.life -= dt;
          orb.x += orb.vx * dt;
          orb.y += orb.vy * dt;
          if (orb.x < WALL + orb.r || orb.x > W - WALL - orb.r) orb.vx *= -1;
          if (orb.y < WALL + orb.r || orb.y > H - WALL - orb.r) orb.vy *= -1;
          orb.zapCd -= dt;
          if (orb.zapCd <= 0) {
            orb.zapCd = orb.tesla ? 0.32 : 0.46;
            const zapR = orb.tesla ? 135 : 88 + orbLv * 12;
            const oDmg = (22 + intel * 0.26) * (1 + Math.max(0, orbLv - 1) * 0.3) * (1 + vampLv * 0.28) * (orb.tesla ? 1.4 : 1);
            if (g.phase === "boss" && Math.hypot(g.bx - orb.x, g.by - orb.y) < zapR + g.bR) {
              g.lightnings.push({ segments: makeJaggedBolt(orb.x, orb.y, g.bx, g.by), hits: [{ x: g.bx, y: g.by }], life: 0.16 });
              damageBoss(oDmg, "#818cf8", g.bx, g.by);
            }
            let zaps = 0;
            for (const m of g.minions) {
              if (zaps >= (orb.tesla ? 4 : 2)) break;
              if (Math.hypot(m.x - orb.x, m.y - orb.y) < zapR + m.r) {
                g.lightnings.push({ segments: makeJaggedBolt(orb.x, orb.y, m.x, m.y), hits: [{ x: m.x, y: m.y }], life: 0.16 });
                m.hp -= oDmg * 1.2;
                m.hitFlash = 0.1;
                zaps++;
              }
            }
          }
          if (orb.life <= 0) g.plasmaOrbs.splice(i, 1);
        }

        // Brennende Lava-, Frost-, Gift- & Schwarzes-Loch-Zonen updaten
        for (let i = g.lavas.length - 1; i >= 0; i--) {
          const lv = g.lavas[i];
          if (!lv) continue;
          lv.life -= dt;
          if (g.phase === "boss" && Math.hypot(g.bx - lv.x, g.by - lv.y) < lv.r + g.bR && Math.random() < dt * 4) {
            const col = lv.kind === "frost" ? "#38bdf8" : lv.kind === "poison" ? "#a3e635" : lv.kind === "vortex" ? "#c084fc" : "#fb923c";
            damageBoss(lv.dps * 0.25, col, g.bx, g.by);
            if (lv.kind === "frost") g.bossSlowLeft = Math.max(g.bossSlowLeft, 1.0);
          }
          for (const m of g.minions) {
            const md = Math.hypot(m.x - lv.x, m.y - lv.y);
            if (lv.kind === "vortex" && md < lv.r * 1.9 && md > 6) {
              // Schwarzes Loch zieht nahe Mobs stark ins Zentrum!
              m.x += ((lv.x - m.x) / md) * 125 * dt;
              m.y += ((lv.y - m.y) / md) * 125 * dt;
            }
            if (md < lv.r + m.r) m.hp -= lv.dps * dt;
          }
          if (lv.life <= 0) g.lavas.splice(i, 1);
        }
        for (let i = g.whips.length - 1; i >= 0; i--) {
          g.whips[i].life -= dt;
          if (g.whips[i].life <= 0) g.whips.splice(i, 1);
        }
        for (let i = g.pBeams.length - 1; i >= 0; i--) {
          g.pBeams[i].life -= dt;
          if (g.pBeams[i].life <= 0) g.pBeams.splice(i, 1);
        }

        // Boss-Bewegung & Kontakt-Schaden (NUR in Phase 2 "boss"!)
        if (g.phase === "boss") {
          // Kristall-Golem Magnet-Sog zieht das Pet kurz Richtung Boss!
          if (g.magnetPullLeft > 0) {
            g.magnetPullLeft -= dt;
            const mdx = g.bx - g.px;
            const mdy = g.by - g.py;
            const md = Math.hypot(mdx, mdy) || 1;
            if (md > g.bR + 28) {
              g.px = Math.max(WALL + 16, Math.min(W - WALL - 16, g.px + (mdx / md) * 116 * dt));
              g.py = Math.max(WALL + 16, Math.min(H - WALL - 16, g.py + (mdy / md) * 116 * dt));
            }
          }

          // Schatten-Jaeger Schrotflinten-Warnung & gestaffelte Schrot-Salven!
          g.bShotgunVisual = Math.max(0, g.bShotgunVisual - dt);
          g.bShotgunRecoil = Math.max(0, g.bShotgunRecoil - dt);
          if (g.bShotgunWarn > 0) {
            g.bShotgunWarn -= dt;
            g.bShotgunVisual = Math.max(g.bShotgunVisual, 0.25);
            // Ziel-Kegel folgt dem Pet leicht bis kurz vor dem Schuss
            if (g.bShotgunWarn > 0.14) {
              g.bShotgunAng = Math.atan2(g.py - g.by, g.px - g.bx);
            }
          } else if (g.bShotgunBursts > 0) {
            g.bShotgunVisual = Math.max(g.bShotgunVisual, 0.35);
            g.bShotgunBurstCd -= dt;
            if (g.bShotgunBurstCd <= 0) {
              g.bShotgunBursts--;
              g.bShotgunBurstCd = g.enraged ? 0.36 : 0.44;
              const lp = leadPoint(0.22);
              const aim = Math.atan2(lp.y - g.by, lp.x - g.bx);
              g.bShotgunAng = aim;
              g.bShotgunRecoil = 0.15;
              g.bShotgunVisual = 0.55;
              const muzzleX = g.bx + Math.cos(aim) * 34;
              const muzzleY = g.by + Math.sin(aim) * 34;
              const pellets = g.enraged ? 11 : 9;
              const cone = 0.72;
              for (let k = 0; k < pellets; k++) {
                const a = aim - cone / 2 + (cone * k) / (pellets - 1) + (Math.random() - 0.5) * 0.06;
                const spd = (g.enraged ? 275 : 245) + (k % 3) * 26;
                g.bullets.push({
                  x: muzzleX,
                  y: muzzleY,
                  vx: Math.cos(a) * spd,
                  vy: Math.sin(a) * spd,
                  r: 5.5,
                  dmg: 38,
                  fromBoss: true,
                  style: "pellet",
                  color: "#fb923c",
                  life: 1.9,
                });
              }
              g.shake = Math.max(g.shake, 0.22);
              spawnParticles(muzzleX, muzzleY, "#fde047", 14, 190, 3.5);
              spawnParticles(muzzleX, muzzleY, "#f97316", 10, 145, 3);
              sfx.shotgun();
            }
          }

          if (g.bTpLeft > 0) {
            g.bTpLeft -= dt;
            if (!g.bTpMoved && g.bTpLeft <= 0.24) {
              g.bTpMoved = true;
              g.bx = g.bTpToX;
              g.by = g.bTpToY;
              // Zweite dichte Rauchwolke beim Auftauchen aus dem Hinterhalt!
              g.smokeClouds.push({ x: g.bx, y: g.by, r: 62, life: 1.75, maxLife: 1.75, seed: Math.random() * 10 });
              g.novas.push({ x: g.bx, y: g.by, r: 10, maxR: 72, color: "#94a3b8", life: 0.36, maxLife: 0.36 });
              spawnParticles(g.bx, g.by, "#cbd5e1", 18, 135, 4.5);
              spawnParticles(g.bx, g.by, "#475569", 12, 100, 5);
              spawnParticles(g.bx, g.by, "#f59e0b", 8, 120, 2.5);
              sfx.smokeBomb();
              g.bChargeWarn = 0.56;
              g.bChargeLeft = 0.48;
              g.bChargeTotal = 0.48;
              g.bChargeTx = Math.max(WALL + 40, Math.min(W - WALL - 40, g.px));
              g.bChargeTy = Math.max(WALL + 40, Math.min(H - WALL - 40, g.py));
            }
          } else if (g.bChargeWarn > 0) {
            g.bChargeWarn -= dt;
          } else if (g.bChargeLeft > 0) {
            g.bChargeLeft -= dt;
            const dx = g.bChargeTx - g.bx;
            const dy = g.bChargeTy - g.by;
            const dist = Math.hypot(dx, dy) || 1;
            const chargeSpd = difficulty === 3 ? 470 : difficulty === 2 ? 430 : 410;
            g.bx += (dx / dist) * chargeSpd * dt;
            g.by += (dy / dist) * chargeSpd * dt;
            const chargeCol = difficulty === 0 ? "#4ade80" : difficulty === 2 ? "#2dd4bf" : "#f59e0b";
            spawnParticles(g.bx, g.by, chargeCol, 1, 55, 3);
            // Dr. Pieks hinterlaesst Narkose-Medizin-Wolken beim Spritzen-Sturzflug!
            if (difficulty === 2 && Math.random() < dt * 4.5) {
              g.zones.push({
                x: g.bx,
                y: g.by,
                r: 36,
                warnLeft: 0.48,
                warnTotal: 0.48,
                activeLeft: 1.8,
                kind: "med_gas",
                dmg: 22,
              });
            }
            // Wald-Schleim landet mit Gift-Pfuetze & gruener Schockwelle!
            if (difficulty === 0 && g.bChargeLeft <= 0) {
              g.novas.push({ x: g.bx, y: g.by, r: 10, maxR: 115, color: "#4ade80", life: 0.4, maxLife: 0.4 });
              g.zones.push({
                x: g.bx,
                y: g.by,
                r: 44,
                warnLeft: 0.15,
                warnTotal: 0.15,
                activeLeft: 3.8,
                kind: "puddle",
                dmg: 14,
              });
              sfx.slimeSlam();
            }
            // Wut-Phase-Kombos am Ende des Sprints (Dr. Pieks Zickzack-Doppel-Sturzflug & Schatten-Jaeger Hinterhalt-Schrotflinte!)
            if (g.bChargeLeft <= 0) {
              if (difficulty === 2 && g.bChargeCombo > 0) {
                g.bChargeCombo--;
                const lp = leadPoint(0.35);
                g.bChargeWarn = 0.34;
                g.bChargeLeft = 0.44;
                g.bChargeTotal = 0.44;
                g.bChargeTx = lp.x;
                g.bChargeTy = lp.y;
                sfx.ecgWarn();
              } else if (difficulty === 3 && g.enraged) {
                const lp = leadPoint(0.22);
                g.bShotgunWarn = 0.36;
                g.bShotgunAng = Math.atan2(lp.y - g.by, lp.x - g.bx);
                g.bShotgunBursts = 1;
                g.bShotgunBurstCd = 0;
                g.bShotgunVisual = 0.5;
                sfx.reload();
              }
            }
          } else {
            const dx = g.px - g.bx;
            const dy = g.py - g.by;
            const dist = Math.hypot(dx, dy) || 1;
            const bossSpd =
              (difficulty === 0 ? 58 : difficulty === 1 ? 46 : difficulty === 2 ? 68 : 76) *
              (g.enraged ? 1.32 : 1) *
              (endless ? 1 + Math.min(0.28, (g.wave - 1) * 0.03) : 1) *
              (runMod === "bloodmoon" ? 1.14 : 1) *
              (g.bossSlowLeft > 0 ? 0.55 : 1);

            g.bShieldLeft = Math.max(0, g.bShieldLeft - dt);
            g.bStealthLeft = Math.max(0, g.bStealthLeft - dt);
            g.bSpecialCd -= dt;
            if (g.bTimeFreezeLeft > 0) {
              g.bTimeFreezeLeft = Math.max(0, g.bTimeFreezeLeft - dt);
              if (g.bTimeFreezeLeft <= 0) {
                // Zeit laeuft weiter: alle eingefrorenen Boss-Projektile schnellen ploetzlich auf das Pet zu!
                for (const b of g.bullets) {
                  if (!b.fromBoss) continue;
                  const snapA = Math.atan2(g.py - b.y, g.px - b.x) + (Math.random() - 0.5) * 0.14;
                  const spd = Math.max(155, Math.hypot(b.vx, b.vy) * 1.15);
                  b.vx = Math.cos(snapA) * spd;
                  b.vy = Math.sin(snapA) * spd;
                }
                g.novas.push({ x: g.bx, y: g.by, r: 14, maxR: 170, color: "#fde047", life: 0.38, maxLife: 0.38 });
                sfx.shot();
              }
            }

            // === EINZIGARTIGE BEWEGUNGS- & ARENA-MECHANIK FUER JEDEN DER 12 BOSSE ===
            if (g.skin === 0) {
              // 0: WALD-SCHLEIM — rhythmisches Huepfen in Boegen mit Lande-Schockwelle!
              if (g.bHopLeft > 0) {
                g.bHopLeft = Math.max(0, g.bHopLeft - dt);
                const hp = 1 - g.bHopLeft / 0.52;
                g.bHopH = Math.sin(hp * Math.PI) * 26;
                g.bx += g.bHopVx * dt;
                g.by += g.bHopVy * dt;
                if (g.bHopLeft <= 0) {
                  g.bHopH = 0;
                  g.novas.push({ x: g.bx, y: g.by, r: 8, maxR: 82, color: "#4ade80", life: 0.3, maxLife: 0.3 });
                  spawnParticles(g.bx, g.by + 10, "#4ade80", 8, 95, 2.6);
                  if (Math.hypot(g.px - g.bx, g.py - g.by) < 76) damagePet(14);
                }
              } else {
                g.bHopH = 0;
                g.bHopCd -= dt;
                if (g.bHopCd <= 0) {
                  g.bHopCd = g.enraged ? 0.65 : 0.95;
                  g.bHopLeft = 0.52;
                  const jSpd = bossSpd * 2.15;
                  g.bHopVx = (dx / dist) * jSpd;
                  g.bHopVy = (dy / dist) * jSpd;
                }
              }
            } else if (g.skin === 1) {
              // 1: GIGA-STAUBSAUGER — schwerfaelliges Gleiten + periodischer Rueckstoss-Windstoss!
              g.bx += (dx / dist) * bossSpd * 0.72 * dt;
              g.by += (dy / dist) * bossSpd * 0.72 * dt;
              if (g.bSpecialCd <= 0) {
                g.bSpecialCd = 5.2;
                // Kurzer Blas-Stoss drueckt das Pet weg & erzeugt Staub-Ringe
                const pushA = Math.atan2(g.py - g.by, g.px - g.bx);
                g.px = Math.max(WALL + 20, Math.min(W - WALL - 20, g.px + Math.cos(pushA) * 34));
                g.py = Math.max(WALL + 20, Math.min(H - WALL - 20, g.py + Math.sin(pushA) * 34));
                g.novas.push({ x: g.bx, y: g.by, r: 12, maxR: 155, color: "#cbd5e1", life: 0.42, maxLife: 0.42 });
              }
            } else if (g.skin === 2) {
              // 2: DR. PIEKS — hektischer Chirurg im scharfen Zickzack auf mittlerer Distanz!
              const zig = Math.sin(g.elapsedMs * 0.0065) >= 0 ? 1 : -1;
              const desired = 165;
              const rad = dist > desired + 20 ? 0.85 : dist < desired - 25 ? -0.75 : 0;
              g.bx += ((dx / dist) * rad * bossSpd + (-dy / dist) * zig * bossSpd * 1.15) * dt;
              g.by += ((dy / dist) * rad * bossSpd + (dx / dist) * zig * bossSpd * 1.15) * dt;
            } else if (g.skin === 3) {
              // 3: SCHATTEN-JAEGER — Schleich-Flankierer mit Schatten-Tarnung auf Distanz!
              const desired = 210;
              const rad = dist > desired + 25 ? 0.9 : dist < desired - 30 ? -0.85 : 0;
              g.bx += ((dx / dist) * rad * bossSpd + (-dy / dist) * bossSpd * 1.05) * dt;
              g.by += ((dy / dist) * rad * bossSpd + (dx / dist) * bossSpd * 1.05) * dt;
              if (g.bSpecialCd <= 0) {
                g.bSpecialCd = 6.2;
                g.bStealthLeft = 2.0;
                spawnParticles(g.bx, g.by, "#64748b", 14, 110, 3);
                addFloat(g.bx, g.by - g.bR - 14, tb("float.stealth"), "#94a3b8", true);
              }
            } else if (g.skin === 4) {
              // 4: GIFT-KRAKE — verankert sich im Zentrum der Arena & dreht Tentakel-Wellen!
              const cx = W * 0.5 + Math.cos(g.elapsedMs * 0.0012) * 55;
              const cy = H * 0.5 + Math.sin(g.elapsedMs * 0.0016) * 32;
              g.bx += (cx - g.bx) * Math.min(1, dt * 2.2);
              g.by += (cy - g.by) * Math.min(1, dt * 2.2);
            } else if (g.skin === 5) {
              // 5: ROBO-MAEHER — faehrt schnelle gerade Rasenmaeher-Bahnen von Wand zu Wand mit Funken!
              const laneMult = (g.enraged ? 1.25 : 1) * (g.bossSlowLeft > 0 ? 0.6 : 1);
              g.bx += g.bLaneVx * laneMult * dt;
              g.by += g.bLaneVy * laneMult * dt;
              if (g.bx <= WALL + g.bR + 2) {
                g.bx = WALL + g.bR + 2;
                g.bLaneVx = Math.abs(g.bLaneVx);
                g.bLaneVy = (g.py > g.by ? 1 : -1) * (55 + Math.random() * 55);
                spawnParticles(g.bx - g.bR, g.by, "#fde047", 8, 120, 2.5);
              } else if (g.bx >= W - WALL - g.bR - 2) {
                g.bx = W - WALL - g.bR - 2;
                g.bLaneVx = -Math.abs(g.bLaneVx);
                g.bLaneVy = (g.py > g.by ? 1 : -1) * (55 + Math.random() * 55);
                spawnParticles(g.bx + g.bR, g.by, "#fde047", 8, 120, 2.5);
              }
              if (g.by <= WALL + g.bR + 2) {
                g.by = WALL + g.bR + 2;
                g.bLaneVy = Math.abs(g.bLaneVy);
                spawnParticles(g.bx, g.by - g.bR, "#fde047", 6, 110, 2.5);
              } else if (g.by >= H - WALL - g.bR - 2) {
                g.by = H - WALL - g.bR - 2;
                g.bLaneVy = -Math.abs(g.bLaneVy);
                spawnParticles(g.bx, g.by + g.bR, "#fde047", 6, 110, 2.5);
              }
            } else if (g.skin === 6) {
              // 6: EIS-YETI — stampft schwer & schickt periodisch eine volle Eis-Lawinen-Wand mit Luecke!
              g.bx += (dx / dist) * bossSpd * 0.78 * dt;
              g.by += (dy / dist) * bossSpd * 0.78 * dt;
              if (g.bSpecialCd <= 0) {
                g.bSpecialCd = g.enraged ? 5.0 : 6.4;
                const fromLeft = g.bx < W * 0.5;
                const gapRow = 1 + Math.floor(Math.random() * 5); // sichtbare sichere Luecke!
                for (let row = 0; row < 7; row++) {
                  if (row === gapRow || row === gapRow + 1) continue;
                  const ry = WALL + 28 + row * ((H - WALL * 2 - 56) / 6);
                  g.bullets.push({
                    x: fromLeft ? WALL + 10 : W - WALL - 10,
                    y: ry,
                    vx: fromLeft ? 150 : -150,
                    vy: 0,
                    r: 8.5,
                    dmg: 18,
                    fromBoss: true,
                    style: "icicle",
                    color: "#7dd3fc",
                    life: 5.0,
                  });
                }
                addFloat(W / 2, H * 0.22, tb("float.avalancheWall"), "#7dd3fc", true);
                sfx.slimeSlam();
              }
            } else if (g.skin === 7) {
              // 7: KRISTALL-DRACHE — kreist majestetisch am aeusseren Arena-Rand statt direkt zu folgen!
              g.bOrbitAng += dt * (g.enraged ? 1.15 : 0.85);
              const tx = W * 0.5 + Math.cos(g.bOrbitAng) * (W * 0.36);
              const ty = H * 0.5 + Math.sin(g.bOrbitAng) * (H * 0.35);
              g.bx += (tx - g.bx) * Math.min(1, dt * 3.0);
              g.by += (ty - g.by) * Math.min(1, dt * 3.0);
            } else if (g.skin === 8) {
              // 8: MAGMA-GOLEM — schwerer Titan mit Magma-Schild & Feuer-Ringwelle (mit 2 Luecken)!
              g.bx += (dx / dist) * bossSpd * 0.62 * dt;
              g.by += (dy / dist) * bossSpd * 0.62 * dt;
              if (g.bSpecialCd <= 0) {
                g.bSpecialCd = g.enraged ? 5.6 : 7.0;
                g.bShieldLeft = 2.1;
                const gap1 = Math.random() * Math.PI * 2;
                const gap2 = gap1 + Math.PI;
                for (let k = 0; k < 18; k++) {
                  const a = (Math.PI * 2 * k) / 18;
                  const d1 = Math.abs(Math.atan2(Math.sin(a - gap1), Math.cos(a - gap1)));
                  const d2 = Math.abs(Math.atan2(Math.sin(a - gap2), Math.cos(a - gap2)));
                  if (d1 < 0.38 || d2 < 0.38) continue;
                  g.bullets.push({
                    x: g.bx,
                    y: g.by,
                    vx: Math.cos(a) * 145,
                    vy: Math.sin(a) * 145,
                    r: 7,
                    dmg: 18,
                    fromBoss: true,
                    style: "magma_rock",
                    color: "#f97316",
                    life: 3.4,
                  });
                }
                g.novas.push({ x: g.bx, y: g.by, r: 12, maxR: 130, color: "#f97316", life: 0.4, maxLife: 0.4 });
                addFloat(g.bx, g.by - g.bR - 14, tb("float.magmaShield"), "#fb923c", true);
              }
            } else if (g.skin === 9) {
              // 9: CYBER-SPINNE — springt blitzschnell von Wand zu Wand & spannt Laser-Stolperdraht!
              g.bx += (dx / dist) * bossSpd * 0.45 * dt;
              g.by += (dy / dist) * bossSpd * 0.45 * dt;
              if (g.bSpecialCd <= 0) {
                g.bSpecialCd = g.enraged ? 3.2 : 4.2;
                const edges = [
                  { x: WALL + g.bR + 8, y: WALL + 45 + Math.random() * (H - WALL * 2 - 90) },
                  { x: W - WALL - g.bR - 8, y: WALL + 45 + Math.random() * (H - WALL * 2 - 90) },
                  { x: WALL + 60 + Math.random() * (W - WALL * 2 - 120), y: WALL + g.bR + 8 },
                  { x: WALL + 60 + Math.random() * (W - WALL * 2 - 120), y: H - WALL - g.bR - 8 },
                ];
                const pick = edges[Math.floor(Math.random() * edges.length)];
                g.bChargeWarn = 0.25;
                g.bChargeLeft = 0.32;
                g.bChargeTotal = 0.32;
                g.bChargeTx = pick.x;
                g.bChargeTy = pick.y;
                g.lasers.push({
                  angle: Math.atan2(g.py - pick.y, g.px - pick.x),
                  rotSpeed: 0,
                  warnLeft: 0.72,
                  activeLeft: 0.75,
                  double: false,
                  kind: "electric",
                });
                addFloat(g.bx, g.by - g.bR - 14, tb("float.wallJump"), "#22d3ee", true);
              }
            } else if (g.skin === 10) {
              // 10: ZEIT-PHARAO — schwebt ruhig & friert alle Boss-Projektile per ZEIT-STOPP in der Luft ein!
              const desired = 185;
              const rad = dist > desired + 25 ? 0.7 : dist < desired - 25 ? -0.6 : 0;
              g.bx += ((dx / dist) * rad * bossSpd + (-dy / dist) * bossSpd * 0.65) * dt;
              g.by += ((dy / dist) * rad * bossSpd + (dx / dist) * bossSpd * 0.65) * dt;
              if (g.bSpecialCd <= 0 && g.bullets.some((b) => b.fromBoss)) {
                g.bSpecialCd = g.enraged ? 5.2 : 6.6;
                g.bTimeFreezeLeft = 0.95;
                addFloat(g.bx, g.by - g.bR - 16, tb("float.timeStop"), "#fde047", true);
                sfx.ecgWarn();
              }
            } else if (g.skin === 11) {
              // 11: KOSMOS-AUGE — teleportiert rhythmisch zwischen Ecken & Zentrum + 3 Sternen-Satelliten!
              g.bOrbitAng += dt * 1.9;
              if (g.bSpecialCd <= 0) {
                g.bSpecialCd = g.enraged ? 3.1 : 4.0;
                const spots = [
                  { x: W * 0.2, y: H * 0.24 },
                  { x: W * 0.8, y: H * 0.24 },
                  { x: W * 0.2, y: H * 0.76 },
                  { x: W * 0.8, y: H * 0.76 },
                  { x: W * 0.5, y: H * 0.5 },
                ];
                const spot = spots[Math.floor(Math.random() * spots.length)];
                spawnParticles(g.bx, g.by, "#c084fc", 12, 110, 3);
                g.bx = spot.x;
                g.by = spot.y;
                spawnParticles(g.bx, g.by, "#e9d5ff", 14, 120, 3);
                // 3 Satelliten-Sterne feuern gleichzeitig auf das Pet!
                for (let s = 0; s < 3; s++) {
                  const sa = g.bOrbitAng + (Math.PI * 2 * s) / 3;
                  const sx = g.bx + Math.cos(sa) * (g.bR + 24);
                  const sy = g.by + Math.sin(sa) * (g.bR + 24);
                  const aim = Math.atan2(g.py - sy, g.px - sx);
                  g.bullets.push({
                    x: sx,
                    y: sy,
                    vx: Math.cos(aim) * 185,
                    vy: Math.sin(aim) * 185,
                    r: 5.5,
                    dmg: 16,
                    fromBoss: true,
                    style: "star_orb",
                    color: "#e879f9",
                    life: 2.8,
                  });
                }
              }
            } else {
              if (dist > 95) {
                g.bx += (dx / dist) * bossSpd * dt;
                g.by += (dy / dist) * bossSpd * dt;
              } else {
                g.bx += (-dy / dist) * bossSpd * 0.8 * dt;
                g.by += (dx / dist) * bossSpd * 0.8 * dt;
              }
            }
            if (g.bShotgunWarn <= 0 && g.bShotgunBursts <= 0) {
              g.bAttackCd -= dt * (g.lasers.length > 0 ? 0.45 : 1);
              if (g.bAttackCd <= 0) fireBossPattern();
            }
          }
          g.bx = Math.max(WALL + g.bR, Math.min(W - WALL - g.bR, g.bx));
          g.by = Math.max(WALL + g.bR, Math.min(H - WALL - g.bR, g.by));

          if (Math.hypot(g.px - g.bx, g.py - g.by) < g.bR + 12) {
            damagePet(16 + difficulty * 5);
          }
        }

        // Minions (mit gegenseitiger Abstossung, damit Hunde/Mobs sich wie ein Rudel auffaechern)
        for (let i = g.minions.length - 1; i >= 0; i--) {
          const m = g.minions[i];
          m.hitFlash = Math.max(0, m.hitFlash - dt);
          if (m.freezeLeft && m.freezeLeft > 0) {
            m.freezeLeft = Math.max(0, m.freezeLeft - dt);
          }
          const isFrozen = (m.freezeLeft ?? 0) > 0;
          const dx = g.px - m.x;
          const dy = g.py - m.y;
          const d = Math.hypot(dx, dy) || 1;
          if (!isFrozen) {
            let sepX = 0;
            let sepY = 0;
            for (let j = 0; j < g.minions.length; j++) {
              if (j === i) continue;
              const o = g.minions[j];
              const rx = m.x - o.x;
              const ry = m.y - o.y;
              const rd = Math.hypot(rx, ry);
              const minSep = m.r + o.r + 14;
              if (rd < minSep) {
                const push = (minSep - rd) / minSep;
                if (rd > 0.01) {
                  sepX += (rx / rd) * push;
                  sepY += (ry / rd) * push;
                } else {
                  const a = (m.id * 2.399) % (Math.PI * 2);
                  sepX += Math.cos(a);
                  sepY += Math.sin(a);
                }
              }
            }
            const mobSpd = m.speed * (runMod === "bloodmoon" ? 1.14 : 1);
            if (m.auraFx && m.auraFx > 0) m.auraFx = Math.max(0, m.auraFx - dt);
            if (m.kind) {
              updateUniqueMob(mobHost, m, dt, mobSpd, sepX, sepY);
            } else if (m.behavior === "hopper") {
              // Huepf-Mob: springt in sichtbaren Boegen statt gleichmaessig zu laufen!
              if ((m.hopLeft ?? 0) > 0) {
                m.hopLeft = Math.max(0, (m.hopLeft ?? 0) - dt);
                const prog = 1 - m.hopLeft / 0.44;
                m.hopH = Math.sin(prog * Math.PI) * 20;
                m.x += ((m.hopVx ?? 0) + sepX * 35) * dt;
                m.y += ((m.hopVy ?? 0) + sepY * 35) * dt;
                if (m.hopLeft <= 0) {
                  m.hopH = 0;
                  spawnParticles(m.x, m.y + 4, m.color, 5, 65, 2.2);
                  if (d < 46) damagePet(8 + difficulty * 2);
                }
              } else {
                m.hopH = 0;
                m.hopCd = (m.hopCd ?? 1.1) - dt;
                if (m.hopCd <= 0) {
                  m.hopCd = 0.85 + Math.random() * 0.45;
                  m.hopLeft = 0.44;
                  const jumpSpd = mobSpd * 2.35;
                  m.hopVx = (dx / d) * jumpSpd + (Math.random() - 0.5) * 30;
                  m.hopVy = (dy / d) * jumpSpd + (Math.random() - 0.5) * 30;
                }
              }
            } else if (m.behavior === "sniper") {
              // Scharfschuetze: haelt Abstand, zielt mit sichtbarem Laserstrahl & feuert schnellen Schuss!
              if ((m.aimLeft ?? 0) > 0) {
                m.aimLeft = Math.max(0, (m.aimLeft ?? 0) - dt);
                if (m.aimLeft > 0.22) {
                  m.aimX = g.px;
                  m.aimY = g.py;
                }
                if (m.aimLeft <= 0 && m.aimX !== undefined && m.aimY !== undefined) {
                  const sAng = Math.atan2(m.aimY - m.y, m.aimX - m.x);
                  g.bullets.push({
                    x: m.x,
                    y: m.y,
                    vx: Math.cos(sAng) * 270,
                    vy: Math.sin(sAng) * 270,
                    r: 5,
                    dmg: 16,
                    fromBoss: true,
                    style: g.skin === 7 ? "crystal" : g.skin === 11 ? "star_orb" : "arrow",
                    color: g.skin === 7 ? "#f472b6" : g.skin === 11 ? "#c084fc" : "#f43f5e",
                    life: 2.2,
                  });
                  spawnParticles(m.x, m.y, "#f43f5e", 5, 70, 2);
                  m.shootCd = 2.4 + Math.random() * 0.7;
                }
              } else {
                const desired = 195;
                if (d < desired - 25) {
                  m.x += (-(dx / d) * mobSpd * 0.9 + sepX * 95) * dt;
                  m.y += (-(dy / d) * mobSpd * 0.9 + sepY * 95) * dt;
                } else if (d > desired + 35) {
                  m.x += ((dx / d) * mobSpd + sepX * 95) * dt;
                  m.y += ((dy / d) * mobSpd + sepY * 95) * dt;
                } else {
                  const dir = m.orbitDir ?? 1;
                  m.x += ((-dy / d) * dir * mobSpd * 0.75 + sepX * 95) * dt;
                  m.y += ((dx / d) * dir * mobSpd * 0.75 + sepY * 95) * dt;
                }
                m.shootCd -= dt;
                if (m.shootCd <= 0 && m.x > WALL + 8 && m.x < W - WALL - 8 && m.y > WALL + 8 && m.y < H - WALL - 8) {
                  m.aimLeft = 0.72;
                  m.aimX = g.px;
                  m.aimY = g.py;
                }
              }
            } else if (m.behavior === "shielded") {
              // Schild-Rammbock: traegt Front-Schild Richtung Pet (blockt Frontal-Treffer!) & rammt langsam vorwaerts
              m.shieldAng = Math.atan2(dy, dx);
              m.x += ((dx / d) * mobSpd + sepX * 80) * dt;
              m.y += ((dy / d) * mobSpd + sepY * 80) * dt;
            } else if (m.behavior === "teleporter") {
              // Phasen-Blinzler: zeigt Ziel-Portalring, teleportiert dorthin & feuert 3er-Salve!
              if ((m.tpWarn ?? 0) > 0) {
                m.tpWarn = Math.max(0, (m.tpWarn ?? 0) - dt);
                if (m.tpWarn <= 0 && m.tpX !== undefined && m.tpY !== undefined) {
                  spawnParticles(m.x, m.y, m.color, 6, 70, 2);
                  m.x = m.tpX;
                  m.y = m.tpY;
                  spawnParticles(m.x, m.y, "#e9d5ff", 8, 90, 2.4);
                  const bAng = Math.atan2(g.py - m.y, g.px - m.x);
                  for (let k = -1; k <= 1; k++) {
                    const a = bAng + k * 0.34;
                    g.bullets.push({
                      x: m.x,
                      y: m.y,
                      vx: Math.cos(a) * 145,
                      vy: Math.sin(a) * 145,
                      r: 4.5,
                      dmg: 12,
                      fromBoss: true,
                      style: g.skin === 9 ? "cyber_web" : g.skin === 10 ? "scarab" : "star_orb",
                      color: m.color,
                      life: 1.9,
                    });
                  }
                  m.dashCd = 3.2 + Math.random() * 1.1;
                }
              } else {
                m.dashCd = (m.dashCd ?? 2.4) - dt;
                m.x += ((dx / d) * mobSpd * 0.72 + sepX * 85) * dt;
                m.y += ((dy / d) * mobSpd * 0.72 + sepY * 85) * dt;
                if (m.dashCd <= 0 && m.x > WALL && m.x < W - WALL && m.y > WALL && m.y < H - WALL) {
                  const ang = Math.random() * Math.PI * 2;
                  const distTp = 95 + Math.random() * 55;
                  m.tpX = Math.max(WALL + 24, Math.min(W - WALL - 24, g.px + Math.cos(ang) * distTp));
                  m.tpY = Math.max(WALL + 24, Math.min(H - WALL - 24, g.py + Math.sin(ang) * distTp));
                  m.tpWarn = 0.65;
                }
              }
            } else if (m.behavior === "trail") {
              // Spuren-Leger: schlaengelt sich in Wellenlinien & hinterlaesst Gift-/Frost-/Staub-Pfuetzen!
              const sway = Math.sin(g.elapsedMs * 0.0055 + m.id) * 0.85;
              const baseA = Math.atan2(dy, dx) + sway;
              m.x += (Math.cos(baseA) * mobSpd + sepX * 85) * dt;
              m.y += (Math.sin(baseA) * mobSpd + sepY * 85) * dt;
              m.trailCd = (m.trailCd ?? 1.4) - dt;
              if (m.trailCd <= 0 && g.zones.length < 14 && m.x > WALL + 16 && m.x < W - WALL - 16 && m.y > WALL + 16 && m.y < H - WALL - 16) {
                m.trailCd = 1.85 + Math.random() * 0.5;
                g.zones.push({
                  x: m.x,
                  y: m.y,
                  r: 20,
                  warnLeft: 0.25,
                  warnTotal: 0.25,
                  activeLeft: 2.3,
                  kind: g.skin === 1 ? "dust_pillar" : g.skin === 6 ? "med_gas" : "puddle",
                  dmg: 10,
                });
              }
            } else if (m.behavior === "healer") {
              // Priester/Sanitaeter: bleibt etwas auf Distanz & heilt periodisch alle nahen Mobs mit Leucht-Ring!
              if (d < 130) {
                m.x += (-(dx / d) * mobSpd * 0.8 + sepX * 95) * dt;
                m.y += (-(dy / d) * mobSpd * 0.8 + sepY * 95) * dt;
              } else {
                const dir = m.orbitDir ?? 1;
                m.x += ((dx / d) * mobSpd * 0.55 + (-dy / d) * dir * mobSpd * 0.65 + sepX * 95) * dt;
                m.y += ((dy / d) * mobSpd * 0.55 + (dx / d) * dir * mobSpd * 0.65 + sepY * 95) * dt;
              }
              m.auraCd = (m.auraCd ?? 3.0) - dt;
              if (m.auraCd <= 0 && m.x > WALL && m.x < W - WALL && m.y > WALL && m.y < H - WALL) {
                m.auraCd = 3.4;
                m.auraFx = 0.55;
                for (const other of g.minions) {
                  if (other.id !== m.id && Math.hypot(other.x - m.x, other.y - m.y) < 120) {
                    other.hp = Math.min(other.maxHp, other.hp + Math.round(other.maxHp * 0.16));
                    spawnParticles(other.x, other.y, "#4ade80", 3, 55, 2);
                  }
                }
              }
            } else if (m.behavior === "dasher") {
              if ((m.dashLeft ?? 0) > 0) {
                m.dashLeft = Math.max(0, (m.dashLeft ?? 0) - dt);
                m.x += ((m.dashVx ?? 0) + sepX * 40) * dt;
                m.y += ((m.dashVy ?? 0) + sepY * 40) * dt;
                if (Math.random() < 0.35) spawnParticles(m.x, m.y, m.color, 1, 30, 2);
              } else {
                m.dashCd = (m.dashCd ?? 2.2) - dt;
                if (m.dashCd <= 0 && d < 245 && d > 45) {
                  m.dashCd = 2.4 + Math.random() * 0.8;
                  m.dashLeft = 0.34;
                  m.dashVx = (dx / d) * mobSpd * 2.55;
                  m.dashVy = (dy / d) * mobSpd * 2.55;
                  spawnParticles(m.x, m.y, "#fde047", 5, 65, 2.2);
                } else {
                  m.x += ((dx / d) * mobSpd + sepX * 95) * dt;
                  m.y += ((dy / d) * mobSpd + sepY * 95) * dt;
                }
              }
            } else if (m.behavior === "orbiter") {
              const dir = m.orbitDir ?? 1;
              if (d > 145) {
                m.x += ((dx / d) * mobSpd + sepX * 95) * dt;
                m.y += ((dy / d) * mobSpd + sepY * 95) * dt;
              } else if (d < 95) {
                m.x += (-(dx / d) * mobSpd * 0.7 + (-dy / d) * dir * mobSpd * 0.85 + sepX * 95) * dt;
                m.y += (-(dy / d) * mobSpd * 0.7 + (dx / d) * dir * mobSpd * 0.85 + sepY * 95) * dt;
              } else {
                m.x += ((-dy / d) * dir * mobSpd * 1.15 + sepX * 95) * dt;
                m.y += ((dx / d) * dir * mobSpd * 1.15 + sepY * 95) * dt;
              }
            } else {
              m.x += ((dx / d) * mobSpd + sepX * 95) * dt;
              m.y += ((dy / d) * mobSpd + sepY * 95) * dt;
            }
          }
          if (d < m.r + 12 && !isFrozen && !mobNoContact(m)) damagePet(10 + difficulty * 3);

          const inArena = m.x > WALL && m.x < W - WALL && m.y > WALL && m.y < H - WALL;
          if (
            !isFrozen &&
            !m.kind &&
            m.behavior !== "sniper" &&
            m.behavior !== "teleporter" &&
            m.behavior !== "hopper" &&
            m.behavior !== "healer" &&
            (m.behavior === "orbiter" || difficulty === 1 || difficulty === 3 || m.elite) &&
            inArena
          ) {
            m.shootCd -= dt;
            if (m.shootCd <= 0) {
              m.shootCd = difficulty === 3 ? (m.elite ? 1.85 : 2.25) : 2.4;
              const mobStyles: readonly Bullet["style"][] = [
                "slime",
                "dust",
                "pill",
                "bone",
                "jelly",
                "grass_blade",
                "icicle",
                "crystal",
                "magma_rock",
                "cyber_web",
                "scarab",
                "star_orb",
              ];
              const mStyle: Bullet["style"] = mobStyles[g.skin] ?? "slime";
              g.bullets.push({
                x: m.x,
                y: m.y,
                vx: (dx / d) * (g.skin === 3 ? 145 : 130),
                vy: (dy / d) * (g.skin === 3 ? 145 : 130),
                r: g.skin === 3 ? 6 : 5.5,
                dmg: 14,
                fromBoss: true,
                style: mStyle,
                color: m.elite ? "#ff2a55" : m.color,
                life: 2.8,
              });
            }
          }

          if (m.hp <= 0 && m.kind && uniqueMobDeath(mobHost, m)) continue;
          if (m.hp <= 0) {
            g.kills++;
            if (g.phase === "mobs") g.mobsKilled++;
            const gx = Math.max(WALL + 14, Math.min(W - WALL - 14, m.x));
            const gy = Math.max(WALL + 14, Math.min(H - WALL - 14, m.y));
            spawnParticles(gx, gy, m.color, m.elite ? 16 : 10, 100, 3);
            if (m.behavior === "bomber") {
              // Explosiver Bomber: zerplatzt in 4 diagonale Feuer-Splitter!
              g.novas.push({ x: gx, y: gy, r: 6, maxR: 48, color: m.color, life: 0.28, maxLife: 0.28 });
              for (let k = 0; k < 4; k++) {
                const a = Math.PI / 4 + (Math.PI / 2) * k;
                g.bullets.push({
                  x: gx,
                  y: gy,
                  vx: Math.cos(a) * 125,
                  vy: Math.sin(a) * 125,
                  r: 5.5,
                  dmg: 14,
                  fromBoss: true,
                  style: g.skin === 4 ? "jelly" : g.skin === 8 ? "magma_rock" : "flame",
                  color: m.color,
                  life: 1.5,
                });
              }
            } else if (m.behavior === "splitter" && m.elite) {
              // Elite-Splitter teilt sich in 2 flinke Mini-Mobs
              spawnMinion(gx - 16, gy, false, false, true, "chase");
              spawnMinion(gx + 16, gy, false, false, true, "chase");
            }
            if (m.noLoot) {
              g.minions.splice(i, 1);
              continue;
            }
            g.gems.push({ x: gx, y: gy, val: m.elite ? 28 : 18, kind: m.elite ? "gold" : "xp", phase: Math.random() * 6 });
            if (m.elite || Math.random() < 0.16) {
              g.gems.push({ x: gx + 8, y: gy - 6, val: 0, kind: "heart", phase: Math.random() * 6 });
            }
            // Goldene Elite-Mobs droppen selten (15%, max 2 pro Run) eine Elite-Schatztruhe (+1 Gratis-Upgrade!)
            if (m.elite && g.eliteChestsDropped < 2 && Math.random() < (runMod === "treasure" ? 0.25 : 0.15)) {
              g.eliteChestsDropped++;
              g.arenaEvents.push({ kind: "elite_chest", x: gx, y: gy, life: 14 });
              addFloat(gx, gy - 18, tb("float.eliteChest"), "#c084fc", true);
            }
            g.minions.splice(i, 1);
          }
        }

        updateMobLinks(mobHost);

        // Projektile
        for (let i = g.bullets.length - 1; i >= 0; i--) {
          const b = g.bullets[i];
          if (!b) continue;
          // Zeit-Pharao ZEIT-STOPP: alle Boss-Projektile schweben eingefroren in der Luft!
          if (b.fromBoss && g.bTimeFreezeLeft > 0) {
            continue;
          }
          // Eis-Yeti Schneeball: waechst beim Rollen & zerspringt an der Wand in Eiszapfen!
          if (b.style === "snowball") {
            b.r = Math.min(24, b.r + dt * 5.2);
            if (b.x <= WALL + b.r || b.x >= W - WALL - b.r || b.y <= WALL + b.r || b.y >= H - WALL - b.r) {
              spawnParticles(b.x, b.y, "#e0f2fe", 12, 120, 3);
              for (let k = 0; k < 6; k++) {
                const a = (Math.PI * 2 * k) / 6;
                g.bullets.push({
                  x: Math.max(WALL + 14, Math.min(W - WALL - 14, b.x)),
                  y: Math.max(WALL + 14, Math.min(H - WALL - 14, b.y)),
                  vx: Math.cos(a) * 160,
                  vy: Math.sin(a) * 160,
                  r: 6,
                  dmg: 14,
                  fromBoss: true,
                  style: "icicle",
                  color: "#7dd3fc",
                  life: 2.0,
                });
              }
              g.bullets.splice(i, 1);
              continue;
            }
          }
          if (b.ax) b.vx += b.ax * dt;
          if (b.ay) b.vy += b.ay * dt;
          // Zielsuchende Boss- & Spieler-Projektile (Eis-Geister, Fledermaeuse & Seelen-Raketen)
          if (b.homing) {
            let tx = g.px;
            let ty = g.py;
            let hasTarget = b.fromBoss;
            if (!b.fromBoss) {
              let bestD = Infinity;
              for (const m of g.minions) {
                const d = Math.hypot(m.x - b.x, m.y - b.y);
                if (d < bestD) { bestD = d; tx = m.x; ty = m.y; hasTarget = true; }
              }
              if (g.phase === "boss") {
                const db = Math.hypot(g.bx - b.x, g.by - b.y);
                if (db < bestD * 1.15) { tx = g.bx; ty = g.by; hasTarget = true; }
              }
            }
            if (hasTarget) {
              const desired = Math.atan2(ty - b.y, tx - b.x);
              const cur = Math.atan2(b.vy, b.vx);
              const spd = Math.hypot(b.vx, b.vy) || 120;
              let diff = desired - cur;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              const next = cur + Math.max(-b.homing * dt, Math.min(b.homing * dt, diff));
              b.vx = Math.cos(next) * spd;
              b.vy = Math.sin(next) * spd;
            }
          }
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.life -= dt;
          // Wand-Abpraller (Huepf-Schleime & Kristall-Splitter)
          if (b.bounces && b.bounces > 0) {
            let bounced = false;
            if (b.x < WALL + b.r) { b.x = WALL + b.r; b.vx = Math.abs(b.vx); bounced = true; }
            else if (b.x > W - WALL - b.r) { b.x = W - WALL - b.r; b.vx = -Math.abs(b.vx); bounced = true; }
            if (b.y < WALL + b.r) { b.y = WALL + b.r; b.vy = Math.abs(b.vy); bounced = true; }
            else if (b.y > H - WALL - b.r) { b.y = H - WALL - b.r; b.vy = -Math.abs(b.vy); bounced = true; }
            if (bounced) {
              b.bounces--;
              spawnParticles(b.x, b.y, b.color, 4, 65, 2);
            }
          }
          const outOfBounds = b.ay
            ? b.x < -30 || b.x > W + 30 || b.y > H + 30
            : !b.ax && (b.x < WALL || b.x > W - WALL || b.y < WALL || b.y > H - WALL);
          if (b.life <= 0 || outOfBounds) {
            // Spalt-Schleimkugeln zerplatzen in 5 kleine Gift-Tropfen (+ kleine Pfuetze in Wut-Phase!)
            if (b.splitOnExpire && b.life <= 0) {
              spawnParticles(b.x, b.y, "#4ade80", 10, 95, 3);
              if (g.enraged) {
                g.zones.push({ x: b.x, y: b.y, r: 28, warnLeft: 0.12, warnTotal: 0.12, activeLeft: 3.0, kind: "puddle", dmg: 14 });
              }
              for (let k = 0; k < 5; k++) {
                const a = (Math.PI * 2 * k) / 5 + Math.random() * 0.3;
                g.bullets.push({
                  x: b.x,
                  y: b.y,
                  vx: Math.cos(a) * 140,
                  vy: Math.sin(a) * 140,
                  r: 5.5,
                  dmg: Math.max(10, b.dmg - 4),
                  fromBoss: true,
                  style: "slime",
                  color: "#86efac",
                  life: 2.2,
                });
              }
            }
            g.bullets.splice(i, 1);
            continue;
          }
          if (b.fromBoss) {
            if (Math.hypot(b.x - g.px, b.y - g.py) < b.r + 10) {
              damagePet(b.dmg);
              g.bullets.splice(i, 1);
            }
          } else {
            if (g.phase === "boss" && Math.hypot(b.x - g.bx, b.y - g.by) < b.r + g.bR) {
              if (!b.pierce || Math.random() < dt * 10) {
                damageBoss(b.dmg, b.color, b.x, b.y);
                if (b.slowsBoss) g.bossSlowLeft = Math.max(g.bossSlowLeft, 2.0);
              }
              if (!b.pierce) {
                g.bullets.splice(i, 1);
                continue;
              }
            }
            // Explosive Faesser koennen durch Spieler-Schuesse gesprengt werden!
            for (const ev of g.arenaEvents) {
              if (ev.kind === "barrel" && Math.hypot(b.x - ev.x, b.y - ev.y) < b.r + 16) {
                ev.hp -= b.dmg;
                ev.hitFlash = 0.1;
                spawnParticles(ev.x, ev.y, "#fb923c", 4, 80, 2.5);
                if (!b.pierce) {
                  g.bullets.splice(i, 1);
                  break;
                }
              }
            }
            if (!g.bullets[i]) continue;
            let hitM = false;
            for (const m of g.minions) {
              if (b.hitIds && b.hitIds.includes(m.id)) continue;
              if (Math.hypot(b.x - m.x, b.y - m.y) < b.r + m.r) {
                let effDmg = b.dmg;
                if (m.behavior === "shielded" && m.shieldAng !== undefined) {
                  // Front-Schild blockt 55% des Projektil-Schadens von vorne!
                  const hitAng = Math.atan2(b.y - m.y, b.x - m.x);
                  const diffA = Math.abs(Math.atan2(Math.sin(hitAng - m.shieldAng), Math.cos(hitAng - m.shieldAng)));
                  if (diffA < 1.05) {
                    effDmg = Math.max(1, Math.round(b.dmg * 0.45));
                    spawnParticles(b.x, b.y, "#38bdf8", 4, 95, 2);
                  }
                }
                m.hp -= effDmg;
                m.hitFlash = 0.08;
                spawnParticles(b.x, b.y, b.color, 3, 70, 2);
                hitM = true;
                if (b.ricochets && b.ricochets > 0) {
                  b.ricochets--;
                  if (!b.hitIds) b.hitIds = [];
                  b.hitIds.push(m.id);
                  // Naechstes anderes Ziel fuer Ricochet suchen!
                  let nx = g.phase === "boss" ? g.bx : b.x + b.vx;
                  let ny = g.phase === "boss" ? g.by : b.y + b.vy;
                  let bestD = g.phase === "boss" ? Math.hypot(g.bx - b.x, g.by - b.y) : Infinity;
                  for (const o of g.minions) {
                    if (b.hitIds.includes(o.id)) continue;
                    const d = Math.hypot(o.x - b.x, o.y - b.y);
                    if (d < bestD) { bestD = d; nx = o.x; ny = o.y; }
                  }
                  const na = Math.atan2(ny - b.y, nx - b.x);
                  const spd = Math.hypot(b.vx, b.vy) || 320;
                  b.vx = Math.cos(na) * spd;
                  b.vy = Math.sin(na) * spd;
                  hitM = false;
                  break;
                }
                if (!b.pierce) break;
              }
            }
            if (hitM && !b.pierce) g.bullets.splice(i, 1);
          }
        }

        // Gefahren-Zonen
        for (let i = g.zones.length - 1; i >= 0; i--) {
          const z = g.zones[i];
          if (z.warnLeft > 0) {
            z.warnLeft -= dt;
          } else {
            if (!z.exploded && z.kind !== "puddle" && z.kind !== "trap") {
              z.exploded = true;
              g.shake = Math.max(g.shake, 0.16);
              const popCol =
                z.kind === "dust_pillar"
                  ? "#cbd5e1"
                  : z.kind === "med_gas"
                    ? "#2dd4bf"
                    : "#38bdf8";
              spawnParticles(z.x, z.y, popCol, 14, 120, 3.5);
              if (z.kind === "net") sfx.netSnap();
              else if (z.kind === "med_gas") sfx.medGas();
              if (Math.hypot(g.px - z.x, g.py - z.y) < z.r + 5) {
                damagePet(z.dmg);
                if (z.kind === "net") {
                  g.petSlowLeft = Math.max(g.petSlowLeft, 1.05);
                  addFloat(g.px, g.py - 28, tb("float.caught"), "#38bdf8");
                } else if (z.kind === "med_gas") {
                  g.petSlowLeft = Math.max(g.petSlowLeft, 0.85);
                  addFloat(g.px, g.py - 28, tb("float.narcosis"), "#2dd4bf");
                }
              }
            }
            if (z.kind === "trap" && !z.exploded && Math.hypot(g.px - z.x, g.py - z.y) < z.r + 4) {
              z.exploded = true;
              z.activeLeft = 0.25;
              g.shake = Math.max(g.shake, 0.24);
              spawnParticles(z.x, z.y, "#f87171", 16, 130, 3.5);
              sfx.bearTrap();
              damagePet(z.dmg);
              g.petSlowLeft = Math.max(g.petSlowLeft, 1.15);
              addFloat(g.px, g.py - 28, tb("float.snapped"), "#f87171", true);
            }
            if ((z.kind === "puddle" || z.kind === "med_gas") && Math.hypot(g.px - z.x, g.py - z.y) < z.r + 3) {
              damagePet(z.dmg);
              if (z.kind === "med_gas") g.petSlowLeft = Math.max(g.petSlowLeft, 0.5);
            }
            if (z.kind === "spider_web" && Math.hypot(g.px - z.x, g.py - z.y) < z.r + 2) {
              g.petSlowLeft = Math.max(g.petSlowLeft, 0.45);
              if (g.skin === 9 && g.phase === "boss" && g.bChargeLeft <= 0 && g.bChargeWarn <= 0) {
                g.bChargeWarn = 0.22;
                g.bChargeLeft = 0.34;
                g.bChargeTotal = 0.34;
                g.bChargeTx = g.px;
                g.bChargeTy = g.py;
              }
            }
            if (z.kind === "ice_patch" && Math.hypot(g.px - z.x, g.py - z.y) < z.r + 2) {
              g.petSlowLeft = Math.max(g.petSlowLeft, 0.35);
            }
            if (z.kind === "time_bubble" && Math.hypot(g.px - z.x, g.py - z.y) < z.r + 2) {
              g.petSlowLeft = Math.max(g.petSlowLeft, 0.45);
            }
            z.activeLeft -= dt;
            if (z.activeLeft <= 0) g.zones.splice(i, 1);
          }
        }

        // Boss-Linien-Angriffe (Spinnen-Faeden, Tentakel-Peitschen, Lava-Risse, Skalpell-Schnitte, Iris-Strahl)
        for (let i = g.bossLines.length - 1; i >= 0; i--) {
          const ln = g.bossLines[i];
          if (!ln) continue;
          if (ln.warnLeft > 0) {
            ln.warnLeft -= dt;
          } else {
            ln.activeLeft -= dt;
            const ldx = ln.x2 - ln.x1;
            const ldy = ln.y2 - ln.y1;
            const l2 = ldx * ldx + ldy * ldy || 1;
            const tProj = Math.max(0, Math.min(1, ((g.px - ln.x1) * ldx + (g.py - ln.y1) * ldy) / l2));
            const cx = ln.x1 + ldx * tProj;
            const cy = ln.y1 + ldy * tProj;
            if (Math.hypot(g.px - cx, g.py - cy) < ln.width * 0.5 + 11) {
              damagePet(ln.dmg);
              if (ln.kind === "silk_wire") g.petSlowLeft = Math.max(g.petSlowLeft, 0.6);
            }
            if (ln.activeLeft <= 0) g.bossLines.splice(i, 1);
          }
        }

        // Kristall-Laser
        for (let i = g.lasers.length - 1; i >= 0; i--) {
          const l = g.lasers[i];
          if (l.warnLeft > 0) {
            l.warnLeft -= dt;
          } else {
            l.angle += l.rotSpeed * dt;
            l.activeLeft -= dt;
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

        // Magnetische Gems
        for (let i = g.gems.length - 1; i >= 0; i--) {
          const gem = g.gems[i];
          gem.phase += dt * 5;
          const dx = g.px - gem.x;
          const dy = g.py - gem.y;
          const d = Math.hypot(dx, dy) || 1;
          if (d < 95 || g.globalMagnetLeft > 0) {
            const pull = g.phase === "boss_dying" ? 640 : g.globalMagnetLeft > 0 ? 480 : 250;
            gem.x += (dx / d) * pull * dt;
            gem.y += (dy / d) * pull * dt;
          }
          if (d < 18) {
            if (gem.kind === "heart") {
              const heal = Math.round(g.pMaxHp * 0.16);
              g.pHp = Math.min(g.pMaxHp, g.pHp + heal);
              spawnParticles(g.px, g.py, "#f43f5e", 8, 70, 2.5);
              addFloat(g.px, g.py - 20, tb("float.heal", { hp: heal }), "#4ade80");
            } else {
              g.xp += Math.round(gem.val * (runMod === "bloodmoon" ? 1.5 : 1));
              g.ult = Math.min(100, g.ult + 4);
              spawnParticles(gem.x, gem.y, gem.kind === "gold" ? "#fde047" : "#38bdf8", 4, 60, 2);
              if ((g.upgrades.vampiric ?? 0) > 0) {
                g.pHp = Math.min(g.pMaxHp, g.pHp + 2 * (g.upgrades.vampiric ?? 0));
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

        // Partikel & Effekte
        for (let i = g.particles.length - 1; i >= 0; i--) {
          const p = g.particles[i];
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= 0.94;
          p.vy *= 0.94;
          p.life -= dt;
          if (p.life <= 0) g.particles.splice(i, 1);
        }
        for (let i = g.floats.length - 1; i >= 0; i--) {
          g.floats[i].y -= 32 * dt;
          g.floats[i].life -= dt;
          if (g.floats[i].life <= 0) g.floats.splice(i, 1);
        }
        for (let i = g.lightnings.length - 1; i >= 0; i--) {
          g.lightnings[i].life -= dt;
          if (g.lightnings[i].life <= 0) g.lightnings.splice(i, 1);
        }
        for (let i = g.novas.length - 1; i >= 0; i--) {
          const n = g.novas[i];
          n.r += ((n.maxR - n.r) * 10 + 190) * dt;
          n.life -= dt;
          if (n.life <= 0) g.novas.splice(i, 1);
        }
        for (let i = g.ghosts.length - 1; i >= 0; i--) {
          g.ghosts[i].life -= dt;
          if (g.ghosts[i].life <= 0) g.ghosts.splice(i, 1);
        }
        for (let i = g.teleportTrails.length - 1; i >= 0; i--) {
          g.teleportTrails[i].life -= dt;
          if (g.teleportTrails[i].life <= 0) g.teleportTrails.splice(i, 1);
        }
        for (let i = g.smokeClouds.length - 1; i >= 0; i--) {
          g.smokeClouds[i].life -= dt;
          if (g.smokeClouds[i].life <= 0) g.smokeClouds.splice(i, 1);
        }

        hudTimer += dt;
        if (hudTimer >= 0.16) {
          hudTimer = 0;
          setHud({
            phase: g.phase,
            mobsKilled: g.mobsKilled,
            mobsTotal: g.mobsTotal,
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
            kills: g.kills,
            upgrades: { ...g.upgrades },
            runMod,
            wave: g.wave,
          });
        }
      }

      // === RENDER GOTHIC VAMPIRE-SURVIVORS ARENA ===
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        // Native Bildschirm-Aufloesung mit strikt einheitlichem 680:360 Seitenverhaeltnis (nur bei Resize messen!)
        if (canvasResizeDirty || canvas.width < W) {
          const rect = canvas.getBoundingClientRect();
          if (rect.width > 20 && rect.height > 20) {
            canvasResizeDirty = false;
            const dpr = Math.min(isMobile ? 1.5 : 2, window.devicePixelRatio || 1);
            const maxW = isMobile ? 1360 : 1920;
            const maxH = isMobile ? 720 : 1080;
            const scale = Math.max(1, Math.min(maxW / W, maxH / H, (rect.width * dpr) / W, (rect.height * dpr) / H));
            const tw = Math.round(W * scale);
            const th = Math.round(H * scale);
            if (Math.abs(canvas.width - tw) > 2 || Math.abs(canvas.height - th) > 2) {
              canvas.width = tw;
              canvas.height = th;
            }
          }
        }
        const sx = canvas.width / W;
        const sy = canvas.height / H;
        ctx.setTransform(sx, 0, 0, sy, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.save();
        if (g.shake > 0) {
          ctx.translate((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7);
        }

        // 1) Einzigartige, boss-spezifische Kampf-Arena (pro Skin in Offscreen-Canvas gecacht!)
        const bgKey = `${g.skin}:${difficulty}`;
        let bgCanvas = arenaBgCache.get(bgKey);
        if (!bgCanvas) {
          bgCanvas = document.createElement("canvas");
          bgCanvas.width = W;
          bgCanvas.height = H;
          const bgCtx = bgCanvas.getContext("2d")!;
          bgCtx.imageSmoothingEnabled = false;
          ((ctx: CanvasRenderingContext2D) => {
        const flicker = 0;
        const corners: readonly [number, number][] = [
          [WALL + 10, WALL + 10],
          [W - WALL - 10, WALL + 10],
          [WALL + 10, H - WALL - 10],
          [W - WALL - 10, H - WALL - 10],
        ];

        if (g.skin === 4) {
          // === ENDLOS-ARENA 4: TIEFSEE-GIFTGROTTE (GIFT-KRAKE) ===
          ctx.fillStyle = "#110820";
          ctx.fillRect(0, 0, W, H);
          const tile = 32;
          for (let ty = WALL; ty < H - WALL; ty += tile) {
            for (let tx = WALL; tx < W - WALL; tx += tile) {
              const gx = (tx / tile) | 0;
              const gy = (ty / tile) | 0;
              const h = (gx * 23 + gy * 41) % 15;
              ctx.fillStyle = h < 5 ? "#190d2e" : h < 11 ? "#140a25" : "#1f1038";
              ctx.fillRect(tx, ty, tile, tile);
              if (h === 3 || h === 12) {
                ctx.strokeStyle = "rgba(163, 230, 53, 0.2)";
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.arc(tx + 16, ty + 16, 6, 0, Math.PI * 2);
                ctx.stroke();
              }
            }
          }
          ctx.strokeStyle = "rgba(163, 230, 53, 0.18)";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(W / 2, H / 2, 78, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = "#2e1065";
          ctx.lineWidth = WALL;
          ctx.strokeRect(WALL / 2, WALL / 2, W - WALL, H - WALL);
          ctx.strokeStyle = "#a3e635";
          ctx.lineWidth = 2;
          ctx.strokeRect(WALL, WALL, W - WALL * 2, H - WALL * 2);
          for (const [tx, ty] of corners) {
            const grad = ctx.createRadialGradient(tx, ty, 2, tx, ty, 62 + flicker);
            grad.addColorStop(0, "rgba(163, 230, 53, 0.4)");
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(tx, ty, 62 + flicker, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#a3e635";
            ctx.beginPath();
            ctx.arc(tx, ty, 5, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (g.skin === 5) {
          // === ENDLOS-ARENA 5: GARTEN-RASEN & HECKEN (ROBO-MAEHER) ===
          ctx.fillStyle = "#0e2214";
          ctx.fillRect(0, 0, W, H);
          const stripeW = 36;
          for (let tx = WALL, idx = 0; tx < W - WALL; tx += stripeW, idx++) {
            ctx.fillStyle = idx % 2 === 0 ? "#16351f" : "#1c4227";
            ctx.fillRect(tx, WALL, Math.min(stripeW, W - WALL - tx), H - WALL * 2);
          }
          ctx.strokeStyle = "rgba(250, 204, 21, 0.2)";
          ctx.lineWidth = 2;
          ctx.setLineDash([10, 8]);
          ctx.strokeRect(WALL + 46, WALL + 34, W - (WALL + 46) * 2, H - (WALL + 34) * 2);
          ctx.setLineDash([]);
          ctx.strokeStyle = "#1f3a25";
          ctx.lineWidth = WALL;
          ctx.strokeRect(WALL / 2, WALL / 2, W - WALL, H - WALL);
          ctx.strokeStyle = "#475569";
          ctx.lineWidth = 3;
          ctx.strokeRect(WALL, WALL, W - WALL * 2, H - WALL * 2);
          for (const [tx, ty] of corners) {
            const grad = ctx.createRadialGradient(tx, ty, 2, tx, ty, 58 + flicker);
            grad.addColorStop(0, "rgba(250, 204, 21, 0.4)");
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(tx, ty, 58 + flicker, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#ef4444";
            ctx.fillRect(tx - 4, ty - 4, 8, 8);
          }
        } else if (g.skin === 6) {
          // === ENDLOS-ARENA 6: GLETSCHER-EISHOEHLE (EIS-YETI) ===
          const iceBg = ctx.createRadialGradient(W / 2, H / 2, 24, W / 2, H / 2, W * 0.6);
          iceBg.addColorStop(0, "#1c4b74");
          iceBg.addColorStop(0.55, "#113252");
          iceBg.addColorStop(1, "#081c30");
          ctx.fillStyle = iceBg;
          ctx.fillRect(0, 0, W, H);
          const tile = 36;
          for (let ty = WALL; ty < H - WALL; ty += tile) {
            for (let tx = WALL; tx < W - WALL; tx += tile) {
              const gx = (tx / tile) | 0;
              const gy = (ty / tile) | 0;
              const h = (gx * 19 + gy * 37) % 11;
              ctx.fillStyle =
                h < 3 ? "rgba(186, 230, 253, 0.08)" : h < 7 ? "rgba(56, 189, 248, 0.06)" : "rgba(12, 36, 62, 0.18)";
              ctx.fillRect(tx + 1, ty + 1, tile - 2, tile - 2);
            }
          }
          // Diagonale Spiegel-Eis-Lichtstreifen ueber den gefrorenen See
          ctx.save();
          ctx.fillStyle = "rgba(224, 242, 254, 0.08)";
          for (let s = 0; s < 4; s++) {
            const sx = 90 + s * 155;
            ctx.beginPath();
            ctx.moveTo(sx, WALL);
            ctx.lineTo(sx + 38, WALL);
            ctx.lineTo(sx - 68, H - WALL);
            ctx.lineTo(sx - 106, H - WALL);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
          // Natuerliche gezackte Eis-Risse im Gletscherboden
          ctx.strokeStyle = "rgba(186, 230, 253, 0.28)";
          ctx.lineWidth = 1.4;
          const cracks: [number, number][][] = [
            [[110, 82], [155, 112], [142, 152], [190, 178]],
            [[560, 74], [520, 118], [545, 162], [495, 198]],
            [[135, 295], [182, 260], [228, 276], [260, 245]],
            [[540, 290], [488, 262], [452, 280], [412, 248]],
          ];
          for (const cr of cracks) {
            ctx.beginPath();
            cr.forEach(([cx, cy], idx) => (idx === 0 ? ctx.moveTo(cx, cy) : ctx.lineTo(cx, cy)));
            ctx.stroke();
          }
          // Filigranes 6-armiges Schneeflocken-Ornament in der Mitte
          ctx.save();
          ctx.translate(W / 2, H / 2);
          ctx.strokeStyle = "rgba(224, 242, 254, 0.28)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, 22, 0, Math.PI * 2);
          ctx.stroke();
          for (let k = 0; k < 6; k++) {
            const a = (Math.PI * k) / 3;
            const ca = Math.cos(a);
            const sa = Math.sin(a);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(ca * 74, sa * 74);
            for (const d of [36, 56]) {
              const bx = ca * d;
              const by = sa * d;
              ctx.moveTo(bx, by);
              ctx.lineTo(bx + Math.cos(a + 0.65) * 14, by + Math.sin(a + 0.65) * 14);
              ctx.moveTo(bx, by);
              ctx.lineTo(bx + Math.cos(a - 0.65) * 14, by + Math.sin(a - 0.65) * 14);
            }
            ctx.stroke();
          }
          ctx.restore();
          // Weiche weisse Schneeverwehungen an den Hoehlenraendern
          ctx.fillStyle = "rgba(224, 242, 254, 0.22)";
          for (let x = 52; x < W - 40; x += 78) {
            ctx.beginPath();
            ctx.ellipse(x, WALL + 4, 34, 10, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(x + 28, H - WALL - 4, 36, 10, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.strokeStyle = "#0f2c4c";
          ctx.lineWidth = WALL;
          ctx.strokeRect(WALL / 2, WALL / 2, W - WALL, H - WALL);
          ctx.strokeStyle = "#7dd3fc";
          ctx.lineWidth = 2;
          ctx.strokeRect(WALL, WALL, W - WALL * 2, H - WALL * 2);
          // Gezackte Eiszapfen an Ober- & Unterkante
          for (let x = WALL + 14; x < W - WALL - 14; x += 26) {
            const len = 10 + ((x * 7) % 10);
            ctx.fillStyle = "#bae6fd";
            ctx.beginPath();
            ctx.moveTo(x - 6, WALL);
            ctx.lineTo(x + 6, WALL);
            ctx.lineTo(x, WALL + len);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#7dd3fc";
            ctx.beginPath();
            ctx.moveTo(x - 5, H - WALL);
            ctx.lineTo(x + 5, H - WALL);
            ctx.lineTo(x, H - WALL - len * 0.85);
            ctx.closePath();
            ctx.fill();
          }
          // Eis-Stalagmiten links & rechts
          for (let y = WALL + 24; y < H - WALL - 24; y += 34) {
            const len = 9 + ((y * 5) % 8);
            ctx.fillStyle = "#93c5fd";
            ctx.beginPath();
            ctx.moveTo(WALL, y - 6);
            ctx.lineTo(WALL, y + 6);
            ctx.lineTo(WALL + len, y);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(W - WALL, y - 6);
            ctx.lineTo(W - WALL, y + 6);
            ctx.lineTo(W - WALL - len, y);
            ctx.closePath();
            ctx.fill();
          }
          for (const [tx, ty] of corners) {
            const grad = ctx.createRadialGradient(tx, ty, 2, tx, ty, 72 + flicker);
            grad.addColorStop(0, "rgba(125, 211, 252, 0.55)");
            grad.addColorStop(0.5, "rgba(56, 189, 248, 0.22)");
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(tx, ty, 72 + flicker, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#e0f2fe";
            for (const [ox, oy, h] of [[-5, 2, 11], [0, -2, 14], [5, 2, 10]]) {
              ctx.beginPath();
              ctx.moveTo(tx + ox - 3, ty + oy + 4);
              ctx.lineTo(tx + ox, ty + oy - h * 0.6);
              ctx.lineTo(tx + ox + 3, ty + oy + 4);
              ctx.closePath();
              ctx.fill();
            }
          }
        } else if (g.skin === 7) {
          // === ENDLOS-ARENA 7: KRISTALL-KATHEDRALE (KRISTALL-DRACHE) ===
          ctx.fillStyle = "#081b1c";
          ctx.fillRect(0, 0, W, H);
          const tile = 32;
          for (let ty = WALL; ty < H - WALL; ty += tile) {
            for (let tx = WALL; tx < W - WALL; tx += tile) {
              const gx = (tx / tile) | 0;
              const gy = (ty / tile) | 0;
              ctx.fillStyle = (gx + gy) % 2 === 0 ? "#0f2e30" : "#0b2426";
              ctx.fillRect(tx, ty, tile - 1, tile - 1);
            }
          }
          ctx.strokeStyle = "rgba(244, 114, 182, 0.24)";
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(W / 2, H / 2 - 74);
          ctx.lineTo(W / 2 + 96, H / 2);
          ctx.lineTo(W / 2, H / 2 + 74);
          ctx.lineTo(W / 2 - 96, H / 2);
          ctx.closePath();
          ctx.stroke();
          ctx.strokeStyle = "#134e4a";
          ctx.lineWidth = WALL;
          ctx.strokeRect(WALL / 2, WALL / 2, W - WALL, H - WALL);
          ctx.strokeStyle = "#2dd4bf";
          ctx.lineWidth = 2;
          ctx.strokeRect(WALL, WALL, W - WALL * 2, H - WALL * 2);
          for (const [tx, ty] of corners) {
            const grad = ctx.createRadialGradient(tx, ty, 2, tx, ty, 62 + flicker);
            grad.addColorStop(0, "rgba(244, 114, 182, 0.42)");
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(tx, ty, 62 + flicker, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#99f6e4";
            ctx.beginPath();
            ctx.arc(tx, ty, 5, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (g.skin === 8) {
          // === ENDLOS-ARENA 8: VULKAN-SCHMIEDE (MAGMA-GOLEM) ===
          ctx.fillStyle = "#160a08";
          ctx.fillRect(0, 0, W, H);
          const tile = 32;
          for (let ty = WALL; ty < H - WALL; ty += tile) {
            for (let tx = WALL; tx < W - WALL; tx += tile) {
              const gx = (tx / tile) | 0;
              const gy = (ty / tile) | 0;
              const h = (gx * 31 + gy * 67) % 17;
              ctx.fillStyle = h < 6 ? "#1e110e" : h < 13 ? "#261512" : "#1a0e0c";
              ctx.fillRect(tx, ty, tile, tile);
              if (h === 4 || h === 12) {
                ctx.fillStyle = "rgba(249, 115, 22, 0.28)";
                ctx.fillRect(tx + 6, ty + 14, 18, 2);
                ctx.fillRect(tx + 14, ty + 14, 2, 10);
              }
            }
          }
          ctx.strokeStyle = "rgba(239, 68, 68, 0.22)";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(W / 2, H / 2, 74, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = "#3b1710";
          ctx.lineWidth = WALL;
          ctx.strokeRect(WALL / 2, WALL / 2, W - WALL, H - WALL);
          ctx.strokeStyle = "#090404";
          ctx.lineWidth = 3;
          ctx.strokeRect(WALL, WALL, W - WALL * 2, H - WALL * 2);
          for (const [tx, ty] of corners) {
            const grad = ctx.createRadialGradient(tx, ty, 2, tx, ty, 64 + flicker);
            grad.addColorStop(0, "rgba(249, 115, 22, 0.45)");
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(tx, ty, 64 + flicker, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#fde047";
            ctx.beginPath();
            ctx.arc(tx, ty, 5, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (g.skin === 9) {
          // === ENDLOS-ARENA 9: NEON-CYBER-GRID (CYBER-SPINNE) ===
          ctx.fillStyle = "#070b18";
          ctx.fillRect(0, 0, W, H);
          ctx.strokeStyle = "rgba(34, 211, 238, 0.14)";
          ctx.lineWidth = 1;
          for (let tx = WALL; tx <= W - WALL; tx += 32) {
            ctx.beginPath();
            ctx.moveTo(tx, WALL);
            ctx.lineTo(tx, H - WALL);
            ctx.stroke();
          }
          for (let ty = WALL; ty <= H - WALL; ty += 32) {
            ctx.beginPath();
            ctx.moveTo(WALL, ty);
            ctx.lineTo(W - WALL, ty);
            ctx.stroke();
          }
          ctx.strokeStyle = "rgba(232, 121, 249, 0.22)";
          ctx.lineWidth = 2;
          ctx.strokeRect(W / 2 - 90, H / 2 - 58, 180, 116);
          ctx.strokeStyle = "#162447";
          ctx.lineWidth = WALL;
          ctx.strokeRect(WALL / 2, WALL / 2, W - WALL, H - WALL);
          ctx.strokeStyle = "#22d3ee";
          ctx.lineWidth = 2;
          ctx.strokeRect(WALL, WALL, W - WALL * 2, H - WALL * 2);
          for (const [tx, ty] of corners) {
            const grad = ctx.createRadialGradient(tx, ty, 2, tx, ty, 58 + flicker);
            grad.addColorStop(0, "rgba(34, 211, 238, 0.42)");
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(tx, ty, 58 + flicker, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#e879f9";
            ctx.fillRect(tx - 4, ty - 4, 8, 8);
          }
        } else if (g.skin === 10) {
          // === ENDLOS-ARENA 10: GOLDENE PYRAMIDEN-KAMMER (ZEIT-PHARAO) ===
          ctx.fillStyle = "#1c160b";
          ctx.fillRect(0, 0, W, H);
          const tile = 32;
          for (let ty = WALL; ty < H - WALL; ty += tile) {
            for (let tx = WALL; tx < W - WALL; tx += tile) {
              const gx = (tx / tile) | 0;
              const gy = (ty / tile) | 0;
              ctx.fillStyle = (gx + gy) % 2 === 0 ? "#282010" : "#221a0d";
              ctx.fillRect(tx, ty, tile - 1, tile - 1);
            }
          }
          ctx.strokeStyle = "rgba(253, 224, 71, 0.2)";
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(W / 2, H / 2, 72, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(W / 2 - 72, H / 2);
          ctx.lineTo(W / 2 + 72, H / 2);
          ctx.moveTo(W / 2, H / 2 - 72);
          ctx.lineTo(W / 2, H / 2 + 72);
          ctx.stroke();
          ctx.strokeStyle = "#4d3815";
          ctx.lineWidth = WALL;
          ctx.strokeRect(WALL / 2, WALL / 2, W - WALL, H - WALL);
          ctx.strokeStyle = "#f59e0b";
          ctx.lineWidth = 2;
          ctx.strokeRect(WALL, WALL, W - WALL * 2, H - WALL * 2);
          for (const [tx, ty] of corners) {
            const grad = ctx.createRadialGradient(tx, ty, 2, tx, ty, 60 + flicker);
            grad.addColorStop(0, "rgba(253, 224, 71, 0.42)");
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(tx, ty, 60 + flicker, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#fde047";
            ctx.beginPath();
            ctx.arc(tx, ty, 5, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (g.skin === 11) {
          // === ENDLOS-ARENA 11: KOSMOS-OBSERVATORIUM (KOSMOS-AUGE) ===
          ctx.fillStyle = "#080417";
          ctx.fillRect(0, 0, W, H);
          const neb = ctx.createRadialGradient(W / 2, H / 2, 14, W / 2, H / 2, 230);
          neb.addColorStop(0, "rgba(168, 85, 247, 0.22)");
          neb.addColorStop(0.55, "rgba(56, 189, 248, 0.1)");
          neb.addColorStop(1, "rgba(8, 4, 23, 0)");
          ctx.fillStyle = neb;
          ctx.fillRect(WALL, WALL, W - WALL * 2, H - WALL * 2);
          for (let s = 0; s < 38; s++) {
            const sx2 = WALL + ((s * 97 + 19) % (W - WALL * 2));
            const sy2 = WALL + ((s * 61 + 37) % (H - WALL * 2));
            ctx.fillStyle = s % 3 === 0 ? "rgba(253, 224, 71, 0.55)" : "rgba(226, 232, 240, 0.45)";
            ctx.fillRect(sx2, sy2, s % 4 === 0 ? 3 : 2, s % 4 === 0 ? 3 : 2);
          }
          ctx.strokeStyle = "rgba(192, 132, 252, 0.2)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(W / 2, H / 2, 86, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = "#1e123b";
          ctx.lineWidth = WALL;
          ctx.strokeRect(WALL / 2, WALL / 2, W - WALL, H - WALL);
          ctx.strokeStyle = "#a855f7";
          ctx.lineWidth = 2;
          ctx.strokeRect(WALL, WALL, W - WALL * 2, H - WALL * 2);
          for (const [tx, ty] of corners) {
            const grad = ctx.createRadialGradient(tx, ty, 2, tx, ty, 62 + flicker);
            grad.addColorStop(0, "rgba(168, 85, 247, 0.45)");
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(tx, ty, 62 + flicker, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#38bdf8";
            ctx.beginPath();
            ctx.arc(tx, ty, 5, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (difficulty === 0) {
          // === ARENA 1: MOOS-WALD / SUMPF-LICHTUNG (WALD-SCHLEIM) ===
          ctx.fillStyle = "#0e1a13";
          ctx.fillRect(0, 0, W, H);
          const tile = 32;
          for (let ty = WALL; ty < H - WALL; ty += tile) {
            for (let tx = WALL; tx < W - WALL; tx += tile) {
              const gx = (tx / tile) | 0;
              const gy = (ty / tile) | 0;
              const h = (gx * 37 + gy * 73) % 19;
              ctx.fillStyle = h < 5 ? "#14271c" : h < 12 ? "#112118" : "#182e20";
              ctx.fillRect(tx, ty, tile, tile);
              // Moos-Flecken & Grasbueschel
              if (h === 2 || h === 9) {
                ctx.fillStyle = "#1f422b";
                ctx.fillRect(tx + 5, ty + 8, 12, 8);
                ctx.fillRect(tx + 9, ty + 6, 6, 12);
              } else if (h === 4 || h === 15) {
                ctx.fillStyle = "#2d5a39";
                ctx.fillRect(tx + 10, ty + 18, 2, 6);
                ctx.fillRect(tx + 13, ty + 16, 2, 8);
                ctx.fillRect(tx + 16, ty + 19, 2, 5);
              } else if (h === 17) {
                // Winziger Wald-Pilz
                ctx.fillStyle = "#d6d3d1";
                ctx.fillRect(tx + 14, ty + 16, 3, 5);
                ctx.fillStyle = "#4ade80";
                ctx.fillRect(tx + 11, ty + 13, 9, 4);
                ctx.fillStyle = "#dcfce7";
                ctx.fillRect(tx + 13, ty + 14, 2, 2);
              }
            }
          }
          // Knorriger Hecken- & Baumstamm-Rand
          ctx.strokeStyle = "#1d3826";
          ctx.lineWidth = WALL;
          ctx.strokeRect(WALL / 2, WALL / 2, W - WALL, H - WALL);
          ctx.fillStyle = "#274c33";
          for (let x = 8; x < W - 8; x += 26) {
            ctx.beginPath();
            ctx.arc(x, 10, 9, 0, Math.PI * 2);
            ctx.arc(x + 12, H - 10, 9, 0, Math.PI * 2);
            ctx.fill();
          }
          for (let y = 20; y < H - 20; y += 26) {
            ctx.beginPath();
            ctx.arc(10, y, 9, 0, Math.PI * 2);
            ctx.arc(W - 10, y + 10, 9, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.strokeStyle = "#08120c";
          ctx.lineWidth = 3;
          ctx.strokeRect(WALL, WALL, W - WALL * 2, H - WALL * 2);
          // 4 Leuchtende Gluehpilze in den Ecken
          for (const [tx, ty] of corners) {
            const grad = ctx.createRadialGradient(tx, ty, 2, tx, ty, 54 + flicker);
            grad.addColorStop(0, "rgba(74, 222, 128, 0.34)");
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(tx, ty, 54 + flicker, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#cbd5e1";
            ctx.fillRect(tx - 2, ty + 1, 4, 7);
            ctx.fillStyle = "#22c55e";
            ctx.beginPath();
            ctx.arc(tx, ty, 7, Math.PI, 0);
            ctx.fill();
            ctx.fillStyle = "#bbf7d0";
            ctx.fillRect(tx - 3, ty - 4, 2, 2);
            ctx.fillRect(tx + 2, ty - 3, 2, 2);
          }
        } else if (difficulty === 1) {
          // === ARENA 2: WOHNZIMMER-PARKETT & TEPPICH (GIGA-STAUBSAUGER) ===
          ctx.fillStyle = "#1c130e";
          ctx.fillRect(0, 0, W, H);
          // Dunkle Parkett-Dielen
          const plankH = 20;
          const plankW = 64;
          for (let row = 0, ty = WALL; ty < H - WALL; row++, ty += plankH) {
            const off = (row % 2) * (plankW / 2);
            for (let tx = WALL - off; tx < W - WALL; tx += plankW) {
              const shade = (row * 5 + ((tx / plankW) | 0) * 3) % 3;
              ctx.fillStyle = shade === 0 ? "#281c14" : shade === 1 ? "#221710" : "#2e2017";
              ctx.fillRect(Math.max(WALL, tx), ty, plankW - 1, plankH - 1);
            }
          }
          // Grosser Wohnzimmer-Teppich in der Mitte mit Bordueren & Fransen!
          const rugX = 112;
          const rugY = 74;
          const rugW = W - 224;
          const rugH = H - 148;
          // Fransen links & rechts
          ctx.fillStyle = "#a8a29e";
          for (let fy = rugY + 4; fy < rugY + rugH - 2; fy += 8) {
            ctx.fillRect(rugX - 8, fy, 8, 3);
            ctx.fillRect(rugX + rugW, fy, 8, 3);
          }
          // Teppich-Grundflaeche
          ctx.fillStyle = "#361826";
          ctx.fillRect(rugX, rugY, rugW, rugH);
          ctx.strokeStyle = "#854d0e";
          ctx.lineWidth = 4;
          ctx.strokeRect(rugX + 6, rugY + 6, rugW - 12, rugH - 12);
          ctx.strokeStyle = "#5b233b";
          ctx.lineWidth = 2;
          ctx.strokeRect(rugX + 16, rugY + 16, rugW - 32, rugH - 32);
          // Dezentes Teppich-Rautenmuster in der Mitte
          ctx.strokeStyle = "rgba(180, 83, 9, 0.35)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(W / 2, rugY + 28);
          ctx.lineTo(W / 2 + 84, H / 2);
          ctx.lineTo(W / 2, rugY + rugH - 28);
          ctx.lineTo(W / 2 - 84, H / 2);
          ctx.closePath();
          ctx.stroke();

          // Holz-Sockelleisten als Rand
          ctx.strokeStyle = "#3b261a";
          ctx.lineWidth = WALL;
          ctx.strokeRect(WALL / 2, WALL / 2, W - WALL, H - WALL);
          ctx.strokeStyle = "#120b07";
          ctx.lineWidth = 3;
          ctx.strokeRect(WALL, WALL, W - WALL * 2, H - WALL * 2);
          // Kleine Wand-Steckdosen an der oberen Sockelleiste
          for (const sx of [W * 0.3, W * 0.7]) {
            ctx.fillStyle = "#d6d3d1";
            ctx.fillRect(sx - 6, 6, 12, 10);
            ctx.fillStyle = "#1c1917";
            ctx.fillRect(sx - 3, 10, 2, 2);
            ctx.fillRect(sx + 1, 10, 2, 2);
          }
          // 4 Warme Stehlampen-Lichtkegel in den Ecken
          for (const [tx, ty] of corners) {
            const grad = ctx.createRadialGradient(tx, ty, 2, tx, ty, 60 + flicker * 0.6);
            grad.addColorStop(0, "rgba(253, 224, 71, 0.3)");
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(tx, ty, 60 + flicker * 0.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#78716c";
            ctx.fillRect(tx - 4, ty - 4, 8, 8);
            ctx.fillStyle = "#fef08a";
            ctx.beginPath();
            ctx.arc(tx, ty, 4, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (difficulty === 2) {
          // === ARENA 3: GRUSEL-TIERARZT-KLINIK / OP-SAAL (DR. PIEKS) ===
          ctx.fillStyle = "#0b161d";
          ctx.fillRect(0, 0, W, H);
          // Steriles Schachbrett-Fliesenmuster
          const tile = 32;
          for (let ty = WALL; ty < H - WALL; ty += tile) {
            for (let tx = WALL; tx < W - WALL; tx += tile) {
              const even = (((tx / tile) | 0) + ((ty / tile) | 0)) % 2 === 0;
              ctx.fillStyle = even ? "#10212b" : "#152b36";
              ctx.fillRect(tx + 1, ty + 1, tile - 2, tile - 2);
            }
          }
          // Dezentes Klinik-Emblem in der Bodenmitte
          ctx.strokeStyle = "rgba(45, 212, 191, 0.16)";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(W / 2, H / 2, 62, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = "rgba(244, 63, 94, 0.14)";
          ctx.fillRect(W / 2 - 26, H / 2 - 8, 52, 16);
          ctx.fillRect(W / 2 - 8, H / 2 - 26, 16, 52);

          // Metallische Klinik-Wandleisten mit Nieten
          ctx.strokeStyle = "#1e3a4c";
          ctx.lineWidth = WALL;
          ctx.strokeRect(WALL / 2, WALL / 2, W - WALL, H - WALL);
          ctx.fillStyle = "#385e74";
          for (let x = 24; x < W - 20; x += 48) {
            ctx.fillRect(x, 9, 4, 4);
            ctx.fillRect(x, H - 13, 4, 4);
          }
          ctx.strokeStyle = "#071016";
          ctx.lineWidth = 3;
          ctx.strokeRect(WALL, WALL, W - WALL * 2, H - WALL * 2);
          // 4 Flackernde OP-Lampen in den Ecken
          for (const [tx, ty] of corners) {
            const grad = ctx.createRadialGradient(tx, ty, 2, tx, ty, 62 + flicker * 0.8);
            grad.addColorStop(0, "rgba(45, 212, 191, 0.34)");
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(tx, ty, 62 + flicker * 0.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#475569";
            ctx.beginPath();
            ctx.arc(tx, ty, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#99f6e4";
            ctx.beginPath();
            ctx.arc(tx, ty, 4, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          // === ARENA 4: NEBLIGES NACHT-JAGDLAGER (SCHATTEN-JAEGER) ===
          ctx.fillStyle = "#120d10";
          ctx.fillRect(0, 0, W, H);
          const tile = 32;
          for (let ty = WALL; ty < H - WALL; ty += tile) {
            for (let tx = WALL; tx < W - WALL; tx += tile) {
              const gx = (tx / tile) | 0;
              const gy = (ty / tile) | 0;
              const h = (gx * 29 + gy * 53) % 17;
              ctx.fillStyle = h < 6 ? "#181116" : h < 12 ? "#1e151a" : "#150f13";
              ctx.fillRect(tx, ty, tile, tile);
              // Vereinzelte Pfoten-Spuren & Kiesel auf dem Waldboden
              if (h === 3) {
                ctx.fillStyle = "rgba(148, 163, 184, 0.14)";
                ctx.fillRect(tx + 12, ty + 14, 5, 4);
                ctx.fillRect(tx + 10, ty + 10, 2, 2);
                ctx.fillRect(tx + 14, ty + 9, 2, 2);
                ctx.fillRect(tx + 17, ty + 10, 2, 2);
              }
            }
          }
          // Subtiler ausgetretener Jagd-Kreis in der Lichtung
          ctx.strokeStyle = "rgba(245, 158, 11, 0.13)";
          ctx.lineWidth = 3;
          ctx.setLineDash([12, 10]);
          ctx.beginPath();
          ctx.arc(W / 2, H / 2, 92, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          // Holzpalisaden-Zaun als Rand
          ctx.strokeStyle = "#2b1b15";
          ctx.lineWidth = WALL;
          ctx.strokeRect(WALL / 2, WALL / 2, W - WALL, H - WALL);
          ctx.fillStyle = "#442a1e";
          for (let x = 10; x < W - 10; x += 22) {
            ctx.fillRect(x, 3, 10, 16);
            ctx.fillRect(x, H - 19, 10, 16);
          }
          for (let y = 20; y < H - 20; y += 22) {
            ctx.fillRect(3, y, 16, 10);
            ctx.fillRect(W - 19, y, 16, 10);
          }
          ctx.strokeStyle = "#090608";
          ctx.lineWidth = 3;
          ctx.strokeRect(WALL, WALL, W - WALL * 2, H - WALL * 2);
          // 4 Warm-orange flackernde Jagd-Laternen in den Ecken
          for (const [tx, ty] of corners) {
            const grad = ctx.createRadialGradient(tx, ty, 2, tx, ty, 58 + flicker);
            grad.addColorStop(0, "rgba(245, 158, 11, 0.38)");
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(tx, ty, 58 + flicker, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#44403c";
            ctx.fillRect(tx - 4, ty - 5, 8, 11);
            ctx.fillStyle = "#f59e0b";
            ctx.fillRect(tx - 2.5, ty - 3, 5, 6);
            ctx.fillStyle = "#fef3c7";
            ctx.fillRect(tx - 1, ty - 2, 2, 3);
          }
        }
          })(bgCtx);
          arenaBgCache.set(bgKey, bgCanvas);
        }
        ctx.drawImage(bgCanvas, 0, 0);

        // 2) Gefahren-Zonen (Magische Runen-Kreise, Fangnetze + Explosion)
        for (const z of g.zones) {
          ctx.save();
          ctx.translate(z.x, z.y);
          if (z.kind === "net") {
            if (z.warnLeft > 0) {
              const p = 1 - z.warnLeft / z.warnTotal;
              // Zielkreis am Boden (gestricheltes Fangseil)
              ctx.strokeStyle = "#38bdf8";
              ctx.lineWidth = 2;
              ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.arc(0, 0, z.r, 0, Math.PI * 2);
              ctx.stroke();
              ctx.setLineDash([]);

              // Herabfallendes Fangnetz: schrumpft von aussen auf Zielgroesse zu
              const dropR = z.r * (1.45 - 0.45 * p);
              ctx.strokeStyle = `rgba(226, 232, 240, ${0.3 + 0.55 * p})`;
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.arc(0, 0, dropR, 0, Math.PI * 2);
              ctx.stroke();

              // 4 goldene Netz-Gewichte ziehen sich von aussen zusammen
              for (let k = 0; k < 4; k++) {
                const a = (Math.PI / 2) * k + Math.PI / 4 + p * 0.6;
                const wx = Math.cos(a) * dropR;
                const wy = Math.sin(a) * dropR;
                ctx.fillStyle = "#f59e0b";
                ctx.beginPath();
                ctx.arc(wx, wy, 3.5, 0, Math.PI * 2);
                ctx.fill();
              }
              // Dezente rote Gefahren-Fuellung in der Mitte
              ctx.fillStyle = `rgba(239, 68, 68, ${0.12 + 0.2 * p})`;
              ctx.beginPath();
              ctx.arc(0, 0, z.r * p, 0, Math.PI * 2);
              ctx.fill();
            } else {
              // Aktives Fangnetz: dunkler Fang-Schatten + gekreuztes Maschengitter + Randseil & Gewichte!
              ctx.fillStyle = "rgba(15, 23, 42, 0.52)";
              ctx.beginPath();
              ctx.arc(0, 0, z.r, 0, Math.PI * 2);
              ctx.fill();

              // Gekreuzte Rauten-Maschen sauber im Netz-Kreis geclippt
              ctx.save();
              ctx.beginPath();
              ctx.arc(0, 0, z.r - 1, 0, Math.PI * 2);
              ctx.clip();
              const step = 11;
              ctx.strokeStyle = "#e2e8f0";
              ctx.lineWidth = 1.8;
              ctx.beginPath();
              for (let d = -z.r * 2; d <= z.r * 2; d += step) {
                ctx.moveTo(d - z.r, -z.r);
                ctx.lineTo(d + z.r, z.r);
                ctx.moveTo(d + z.r, -z.r);
                ctx.lineTo(d - z.r, z.r);
              }
              ctx.stroke();
              // Cyanfarbener Energie-Glanz auf den Seilen
              ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
              ctx.lineWidth = 1;
              ctx.beginPath();
              for (let d = -z.r * 2 + 1; d <= z.r * 2; d += step) {
                ctx.moveTo(d - z.r, -z.r);
                ctx.lineTo(d + z.r, z.r);
              }
              ctx.stroke();
              ctx.restore();

              // Dickes Randseil
              ctx.strokeStyle = "#38bdf8";
              ctx.lineWidth = 3;
              ctx.beginPath();
              ctx.arc(0, 0, z.r, 0, Math.PI * 2);
              ctx.stroke();
              ctx.strokeStyle = "#f8fafc";
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.arc(0, 0, z.r, 0, Math.PI * 2);
              ctx.stroke();

              // 6 goldene Metall-Gewichte am Netzrand
              for (let k = 0; k < 6; k++) {
                const a = (Math.PI * 2 * k) / 6;
                const wx = Math.cos(a) * z.r;
                const wy = Math.sin(a) * z.r;
                ctx.fillStyle = "#f59e0b";
                ctx.beginPath();
                ctx.arc(wx, wy, 4, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#fde047";
                ctx.beginPath();
                ctx.arc(wx - 1, wy - 1, 1.5, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          } else if (z.warnLeft > 0) {
            const p = 1 - z.warnLeft / z.warnTotal;
            ctx.rotate(g.elapsedMs * 0.002);
            ctx.strokeStyle =
              z.kind === "puddle"
                ? "#4ade80"
                : z.kind === "dust_pillar"
                  ? "#cbd5e1"
                  : "#2dd4bf";
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            ctx.arc(0, 0, z.r, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle =
              z.kind === "med_gas"
                ? `rgba(45, 212, 191, ${0.14 + 0.22 * p})`
                : z.kind === "dust_pillar"
                  ? `rgba(148, 163, 184, ${0.18 + 0.24 * p})`
                  : "rgba(239, 68, 68, 0.25)";
            ctx.beginPath();
            ctx.arc(0, 0, z.r * p, 0, Math.PI * 2);
            ctx.fill();
            if (z.kind === "med_gas") {
              // Kleines Klinik-Kreuz im Warnkreis
              ctx.rotate(-g.elapsedMs * 0.002);
              ctx.fillStyle = "rgba(244, 63, 94, 0.75)";
              ctx.fillRect(-7, -2, 14, 4);
              ctx.fillRect(-2, -7, 4, 14);
            }
          } else {
            if (z.kind === "puddle") {
              // Blubbernde Gift-Pfuetze mit aufsteigenden Saeure-Blasen
              const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, z.r);
              grad.addColorStop(0, "rgba(134,239,172,0.72)");
              grad.addColorStop(0.7, "rgba(34,197,94,0.45)");
              grad.addColorStop(1, "rgba(22,163,74,0.18)");
              ctx.fillStyle = grad;
              ctx.beginPath();
              ctx.arc(0, 0, z.r, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = "rgba(74,222,128,0.65)";
              ctx.lineWidth = 1.5;
              ctx.stroke();
              // 4 animierte Blubber-Blasen
              for (let b = 0; b < 4; b++) {
                const phase = (g.elapsedMs * 0.003 + b * 1.7 + z.x * 0.1) % 1;
                const ba = b * 1.6 + z.y * 0.05;
                const br = z.r * 0.52 * (0.4 + 0.5 * ((b * 37) % 10) / 10);
                const bx2 = Math.cos(ba) * br;
                const by2 = Math.sin(ba) * br - phase * 6;
                const rad = 2.5 + Math.sin(phase * Math.PI) * 3.5;
                ctx.strokeStyle = `rgba(220, 252, 231, ${0.85 * (1 - phase)})`;
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.arc(bx2, by2, rad, 0, Math.PI * 2);
                ctx.stroke();
              }
            } else if (z.kind === "dust_pillar") {
              // Aufwirbelnde graue Staubwolken-Saeule mit Strom-Funken
              for (let k = 0; k < 5; k++) {
                const a = (Math.PI * 2 * k) / 5 + g.elapsedMs * 0.008;
                const px2 = Math.cos(a) * z.r * 0.38;
                const py2 = Math.sin(a) * z.r * 0.38;
                ctx.fillStyle = k % 2 === 0 ? "rgba(148,163,184,0.78)" : "rgba(71,85,105,0.72)";
                ctx.beginPath();
                ctx.arc(px2, py2, z.r * 0.56, 0, Math.PI * 2);
                ctx.fill();
              }
              ctx.fillStyle = "rgba(250,204,21,0.55)";
              ctx.beginPath();
              ctx.arc(0, 0, z.r * 0.35, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = "#facc15";
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(0, 0, z.r * 0.92, 0, Math.PI * 2);
              ctx.stroke();
            } else if (z.kind === "trap") {
              // Echte 16-Bit Baerenfalle (Mob = klassisches Eisen/Rost-Bronze, Boss = groessere Gold-Stahl-Jaegerfalle!)
              const ts = getBearTrapSprites();
              const isBossTrap = z.r > 16;
              const spr = isBossTrap
                ? z.exploded
                  ? ts.bossShut
                  : ts.bossOpen
                : z.exploded
                  ? ts.mobShut
                  : ts.mobOpen;
              const sc = isBossTrap ? 1.38 : 1;
              ctx.imageSmoothingEnabled = false;
              ctx.fillStyle = "rgba(9, 7, 20, 0.45)";
              ctx.fillRect(
                Math.round((-spr.width * sc) / 2 + 2),
                Math.round((-spr.height * sc) / 2 + 4),
                Math.round(spr.width * sc - 4),
                Math.round(spr.height * sc - 2),
              );
              ctx.drawImage(
                spr,
                Math.round((-spr.width * sc) / 2),
                Math.round((-spr.height * sc) / 2),
                Math.round(spr.width * sc),
                Math.round(spr.height * sc),
              );
              if (!z.exploded && Math.floor(g.elapsedMs / 240) % 2 === 0) {
                ctx.fillStyle = isBossTrap ? "#ef4444" : "#f97316";
                ctx.fillRect(-2, -2, 4, 4);
              }
            } else if (z.kind === "spider_web") {
              // ECHTES RADIALES SPINNENNETZ (8 Speichen + 4 leicht durchhaengende Seiden-/Neon-Ringe!)
              const alpha = Math.min(1, z.activeLeft / 0.6);
              ctx.globalAlpha = alpha;
              ctx.fillStyle = "rgba(34, 211, 238, 0.12)";
              ctx.beginPath();
              ctx.arc(0, 0, z.r, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = "#e0f2fe";
              ctx.lineWidth = 1.4;
              for (let s = 0; s < 8; s++) {
                const a = (Math.PI * 2 * s) / 8;
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.lineTo(Math.cos(a) * z.r, Math.sin(a) * z.r);
                ctx.stroke();
              }
              ctx.strokeStyle = "#67e8f9";
              ctx.lineWidth = 1.25;
              for (const frac of [0.28, 0.52, 0.76, 0.98]) {
                const rr = z.r * frac;
                ctx.beginPath();
                for (let s = 0; s < 8; s++) {
                  const a1 = (Math.PI * 2 * s) / 8;
                  const a2 = (Math.PI * 2 * (s + 1)) / 8;
                  const am = (a1 + a2) / 2;
                  const x1 = Math.cos(a1) * rr;
                  const y1 = Math.sin(a1) * rr;
                  const x2 = Math.cos(a2) * rr;
                  const y2 = Math.sin(a2) * rr;
                  const cx = Math.cos(am) * rr * 0.84;
                  const cy = Math.sin(am) * rr * 0.84;
                  if (s === 0) ctx.moveTo(x1, y1);
                  ctx.quadraticCurveTo(cx, cy, x2, y2);
                }
                ctx.closePath();
                ctx.stroke();
              }
            } else if (z.kind === "ice_patch") {
              const alpha = Math.min(1, z.activeLeft / 0.6);
              ctx.globalAlpha = alpha;
              const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, z.r);
              grad.addColorStop(0, "rgba(224, 242, 254, 0.52)");
              grad.addColorStop(0.7, "rgba(125, 211, 252, 0.34)");
              grad.addColorStop(1, "rgba(56, 189, 248, 0.08)");
              ctx.fillStyle = grad;
              ctx.beginPath();
              ctx.arc(0, 0, z.r, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = "rgba(224, 242, 254, 0.75)";
              ctx.lineWidth = 1.4;
              ctx.stroke();
              ctx.beginPath();
              ctx.moveTo(-z.r * 0.5, -z.r * 0.2);
              ctx.lineTo(0, z.r * 0.1);
              ctx.lineTo(z.r * 0.45, -z.r * 0.3);
              ctx.stroke();
            } else if (z.kind === "time_bubble") {
              const alpha = Math.min(1, z.activeLeft / 0.6);
              ctx.globalAlpha = alpha;
              ctx.fillStyle = "rgba(253, 224, 71, 0.14)";
              ctx.beginPath();
              ctx.arc(0, 0, z.r, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = "#fde047";
              ctx.lineWidth = 2;
              ctx.setLineDash([6, 4]);
              ctx.stroke();
              ctx.setLineDash([]);
              const hand = g.elapsedMs * 0.004;
              ctx.beginPath();
              ctx.moveTo(0, 0);
              ctx.lineTo(Math.cos(hand) * z.r * 0.7, Math.sin(hand) * z.r * 0.7);
              ctx.moveTo(0, 0);
              ctx.lineTo(Math.cos(hand * 0.25) * z.r * 0.45, Math.sin(hand * 0.25) * z.r * 0.45);
              ctx.stroke();
            } else {
              const alpha = Math.min(1, z.activeLeft / 0.5);
              ctx.globalAlpha = alpha;
              for (let k = 0; k < 5; k++) {
                const a = (Math.PI * 2 * k) / 5 + g.elapsedMs * 0.0025;
                const ox = Math.cos(a) * z.r * 0.32;
                const oy = Math.sin(a) * z.r * 0.32;
                const grad = ctx.createRadialGradient(ox, oy, 2, ox, oy, z.r * 0.68);
                grad.addColorStop(0, "rgba(94,234,212,0.58)");
                grad.addColorStop(0.6, "rgba(20,184,166,0.34)");
                grad.addColorStop(1, "rgba(15,118,110,0)");
                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.arc(ox, oy, z.r * 0.68, 0, Math.PI * 2);
                ctx.fill();
              }
              // Dezentes rotes Medizin-Kreuz in der Mitte
              ctx.fillStyle = "rgba(244, 63, 94, 0.55)";
              ctx.fillRect(-6, -2, 12, 4);
              ctx.fillRect(-2, -6, 4, 12);
            }
          }
          ctx.restore();
        }

        if (g.phase === "boss") drawSigFloor(ctx, sigHost);

        // 2b) Spieler-Lava-, Frost- & Gift-Zonen (Kometen-Regen & Gift-Kolben!)
        for (const lv of g.lavas) {
          const alpha = Math.min(1, lv.life / 0.8);
          ctx.save();
          ctx.globalAlpha = alpha * 0.72;
          const grad = ctx.createRadialGradient(lv.x, lv.y, 4, lv.x, lv.y, lv.r);
          if (lv.kind === "frost") {
            grad.addColorStop(0, "rgba(224,242,254,0.85)");
            grad.addColorStop(1, "rgba(14,165,233,0.15)");
          } else if (lv.kind === "poison") {
            grad.addColorStop(0, "rgba(190,242,100,0.85)");
            grad.addColorStop(0.55, "rgba(101,163,13,0.5)");
            grad.addColorStop(1, "rgba(54,83,20,0.1)");
          } else if (lv.kind === "vortex") {
            grad.addColorStop(0, "rgba(15,5,30,0.95)");
            grad.addColorStop(0.55, "rgba(147,51,234,0.65)");
            grad.addColorStop(1, "rgba(88,28,135,0.08)");
          } else {
            grad.addColorStop(0, "rgba(253,224,71,0.85)");
            grad.addColorStop(0.55, "rgba(249,115,22,0.55)");
            grad.addColorStop(1, "rgba(220,38,38,0.1)");
          }
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(lv.x, lv.y, lv.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // 2b-ii) Heilige Aura / SEELEN-FRESSER um das Pet!
        const garlicDrawLv = g.upgrades.garlic ?? 0;
        if (garlicDrawLv > 0) {
          const isSoul = (g.upgrades.vampiric ?? 0) > 0;
          const auraR = (isSoul ? 92 : 64) + garlicDrawLv * 14 + Math.sin(g.elapsedMs * 0.01) * 3;
          ctx.save();
          const grad = ctx.createRadialGradient(g.px, g.py, auraR * 0.5, g.px, g.py, auraR);
          grad.addColorStop(0, "rgba(0,0,0,0)");
          grad.addColorStop(1, isSoul ? "rgba(244,63,94,0.28)" : "rgba(134,239,172,0.22)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(g.px, g.py, auraR, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = isSoul ? "rgba(244,63,94,0.75)" : "rgba(134,239,172,0.65)";
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        // 2b-iii) Sonnen-Laser / HIMMELS-KANONE!
        for (const pb of g.pBeams) {
          const a = Math.max(0, pb.life / pb.maxLife);
          ctx.save();
          ctx.globalAlpha = a;
          ctx.strokeStyle = pb.color;
          ctx.lineWidth = pb.width;
          ctx.beginPath();
          ctx.moveTo(pb.x1, pb.y1);
          ctx.lineTo(pb.x2, pb.y2);
          ctx.stroke();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = pb.width * 0.35;
          ctx.stroke();
          ctx.restore();
        }

        // 2c) Vampir-Peitschen-Lichtboegen!
        for (const w of g.whips) {
          const a = Math.max(0, w.life / w.maxLife);
          ctx.save();
          ctx.globalAlpha = a;
          ctx.translate(w.x, w.y);
          ctx.scale(w.dir, 1);
          ctx.strokeStyle = w.color;
          ctx.lineWidth = 10;
          ctx.beginPath();
          ctx.moveTo(6, 0);
          ctx.quadraticCurveTo(w.len * 0.55, -26, w.len, -4);
          ctx.stroke();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(6, 0);
          ctx.quadraticCurveTo(w.len * 0.55, -24, w.len, -4);
          ctx.stroke();
          ctx.restore();
        }

        // Saug-Sog-Windlinien beim Giga-Staubsauger!
        if (g.phase === "boss" && g.magnetPullLeft > 0) {
          ctx.save();
          const t = g.elapsedMs * 0.006;
          for (let k = 0; k < 12; k++) {
            const baseA = (Math.PI * 2 * k) / 12 + t * 0.35;
            const prog = (t * 0.9 + k * 0.23) % 1;
            const rOuter = 175 * (1 - prog) + g.bR + 10;
            const rInner = Math.max(g.bR + 4, rOuter - 38);
            ctx.strokeStyle = k % 2 === 0 ? `rgba(226, 232, 240, ${0.65 * prog})` : `rgba(250, 204, 21, ${0.55 * prog})`;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(g.bx + Math.cos(baseA) * rOuter, g.by + Math.sin(baseA) * rOuter);
            ctx.lineTo(g.bx + Math.cos(baseA + 0.14) * rInner, g.by + Math.sin(baseA + 0.14) * rInner);
            ctx.stroke();
          }
          // Pulsierender Saug-Ring um die Duese
          const suckR = g.bR + 18 + Math.sin(g.elapsedMs * 0.025) * 6;
          ctx.strokeStyle = "rgba(250, 204, 21, 0.55)";
          ctx.lineWidth = 2.5;
          ctx.setLineDash([8, 6]);
          ctx.beginPath();
          ctx.arc(g.bx, g.by, suckR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        // 2d) Dynamische Arena-Events (Kraft-Schrein, Magnet-Truhe, Explosive Faesser!)
        for (const ev of g.arenaEvents) {
          ctx.save();
          ctx.translate(ev.x, ev.y);
          if (ev.kind === "power_shrine") {
            const pulse = 0.85 + Math.sin(g.elapsedMs * 0.012) * 0.15;
            const grad = ctx.createRadialGradient(0, 0, 6, 0, 0, ev.r);
            grad.addColorStop(0, g.shrineBuffActive ? "rgba(253, 224, 71, 0.45)" : "rgba(56, 189, 248, 0.3)");
            grad.addColorStop(1, "rgba(56, 189, 248, 0.04)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(0, 0, ev.r * pulse, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = g.shrineBuffActive ? "#fde047" : "#38bdf8";
            ctx.lineWidth = 2.5;
            ctx.setLineDash([8, 5]);
            ctx.beginPath();
            ctx.arc(0, 0, ev.r, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            // Kleiner Stern in der Mitte + klares Kurz-Label
            ctx.fillStyle = "#fef08a";
            ctx.fillRect(-2, -6, 4, 12);
            ctx.fillRect(-6, -2, 12, 4);
            ctx.font = "bold 8px monospace";
            ctx.textAlign = "center";
            ctx.fillStyle = g.shrineBuffActive ? "#fde047" : "#bae6fd";
            ctx.fillText(g.shrineBuffActive ? "AKTIV: +30% DMG" : "+30% DMG · 2x ULT", 0, ev.r + 11);
          } else if (ev.kind === "heal_shrine") {
            const inside = Math.hypot(g.px - ev.x, g.py - ev.y) < ev.r + 6;
            const pulse = 0.88 + Math.sin(g.elapsedMs * 0.011) * 0.12;
            const grad = ctx.createRadialGradient(0, 0, 5, 0, 0, ev.r);
            grad.addColorStop(0, inside ? "rgba(255, 255, 255, 0.48)" : "rgba(255, 255, 255, 0.30)");
            grad.addColorStop(1, "rgba(255, 255, 255, 0.05)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(0, 0, ev.r * pulse, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = inside ? "#bbf7d0" : "#ffffff";
            ctx.lineWidth = 2.5;
            ctx.setLineDash([8, 5]);
            ctx.beginPath();
            ctx.arc(0, 0, ev.r, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            // Rotes Heil-Kreuz in der Mitte (mit dunklem Pixel-Rand)
            ctx.fillStyle = "#090714";
            ctx.fillRect(-4, -10, 8, 20);
            ctx.fillRect(-10, -4, 20, 8);
            ctx.fillStyle = "#ef4444";
            ctx.fillRect(-3, -9, 6, 18);
            ctx.fillRect(-9, -3, 18, 6);
            ctx.fillStyle = "#fca5a5";
            ctx.fillRect(-2, -7, 2, 14);
            ctx.fillRect(-7, -2, 14, 2);
            ctx.font = "bold 8px monospace";
            ctx.textAlign = "center";
            ctx.fillStyle = inside ? "#86efac" : "#ffffff";
            ctx.fillText(inside ? "HEILT +HP" : "HEIL-KREIS", 0, ev.r + 11);
          } else if (ev.kind === "elite_chest") {
            const bob = Math.sin(g.elapsedMs * 0.01) * 3;
            ctx.translate(0, bob);
            ctx.fillStyle = "rgba(192, 132, 252, 0.35)";
            ctx.beginPath();
            ctx.arc(0, 0, 20, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#090714";
            ctx.fillRect(-12, -10, 24, 20);
            ctx.fillStyle = "#7e22ce";
            ctx.fillRect(-10, -8, 20, 16);
            ctx.fillStyle = "#fde047";
            ctx.fillRect(-10, -2, 20, 3);
            ctx.fillRect(-3, -6, 6, 9);
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(-2, -4, 2, 2);
          } else if (ev.kind === "magnet_chest") {
            const bob = Math.sin(g.elapsedMs * 0.008) * 2.5;
            ctx.translate(0, bob);
            ctx.fillStyle = "rgba(253, 224, 71, 0.25)";
            ctx.beginPath();
            ctx.arc(0, 0, 18, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#090714";
            ctx.fillRect(-11, -9, 22, 18);
            ctx.fillStyle = "#b45309";
            ctx.fillRect(-9, -7, 18, 14);
            ctx.fillStyle = "#facc15";
            ctx.fillRect(-9, -2, 18, 3);
            ctx.fillRect(-3, -5, 6, 8);
          } else {
            // Explosives rotes Fass
            ctx.fillStyle = "#090714";
            ctx.fillRect(-10, -13, 20, 26);
            ctx.fillStyle = ev.hitFlash > 0 ? "#ffffff" : "#dc2626";
            ctx.fillRect(-8, -11, 16, 22);
            ctx.fillStyle = "#1e293b";
            ctx.fillRect(-8, -7, 16, 3);
            ctx.fillRect(-8, 4, 16, 3);
            ctx.fillStyle = "#fde047";
            ctx.fillRect(-3, -3, 6, 6);
          }
          ctx.restore();
        }

        // 2e) Spieler-Schock-Minen & Kristall-Geschuetze & Geister-Woelfe
        for (const mn of g.mines) {
          const blink = Math.sin(g.elapsedMs * 0.018 + mn.x) > 0;
          ctx.save();
          ctx.translate(mn.x, mn.y);
          ctx.fillStyle = "#090714";
          ctx.beginPath();
          ctx.arc(0, 0, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = mn.napalm ? "#9a3412" : "#1e3a5f";
          ctx.beginPath();
          ctx.arc(0, 0, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = blink ? (mn.napalm ? "#fb923c" : "#38bdf8") : "#fef08a";
          ctx.beginPath();
          ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        // Wandernde Tornados (Wirbelsturm / DONNER-ZYKLON)
        for (const tn of g.tornadoes) {
          ctx.save();
          ctx.translate(tn.x, tn.y);
          const rot = g.elapsedMs * 0.014;
          for (let ring = 0; ring < 3; ring++) {
            const rr = tn.r * (0.45 + ring * 0.28);
            ctx.strokeStyle = tn.thunder
              ? ring === 2 ? "rgba(253, 224, 71, 0.85)" : "rgba(94, 234, 212, 0.7)"
              : `rgba(94, 234, 212, ${0.75 - ring * 0.18})`;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(0, 0, rr, rot + ring * 2.1, rot + ring * 2.1 + Math.PI * 1.35);
            ctx.stroke();
          }
          ctx.restore();
        }
        // Abprallende Plasma-Kugeln (Plasma-Kugel / TESLA-SPHAERE)
        for (const orb of g.plasmaOrbs) {
          ctx.save();
          const grad = ctx.createRadialGradient(orb.x, orb.y, 2, orb.x, orb.y, orb.r + 8);
          grad.addColorStop(0, "#ffffff");
          grad.addColorStop(0.45, orb.tesla ? "#fde047" : "#818cf8");
          grad.addColorStop(1, "rgba(129, 140, 248, 0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(orb.x, orb.y, orb.r + 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = orb.tesla ? "#fde047" : "#c7d2fe";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        for (const tr of g.turrets) {
          ctx.save();
          ctx.translate(tr.x, tr.y);
          ctx.fillStyle = "#090714";
          ctx.fillRect(-9, -9, 18, 18);
          ctx.fillStyle = tr.alpha ? "#0891b2" : "#7e22ce";
          ctx.fillRect(-7, -7, 14, 14);
          ctx.fillStyle = tr.alpha ? "#67e8f9" : "#e879f9";
          ctx.fillRect(-4, -4, 8, 8);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(-1.5, -1.5, 3, 3);
          ctx.restore();
        }
        for (const w of g.wolves) {
          ctx.save();
          ctx.translate(w.x, w.y);
          if (w.vx < 0) ctx.scale(-1, 1);
          ctx.globalAlpha = 0.88;
          ctx.fillStyle = w.alpha ? "#fde047" : "#67e8f9";
          // Pixeliger Geister-Wolf (Koerper + Kopf + Ohren + Schweif)
          ctx.fillRect(-9, -4, 14, 8);
          ctx.fillRect(3, -8, 8, 7);
          ctx.fillRect(4, -11, 2, 3);
          ctx.fillRect(8, -11, 2, 3);
          ctx.fillRect(-13, -6, 5, 3);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(7, -6, 2, 2);
          ctx.restore();
        }

        // Schrotflinten-Zielkegel-Warnung (Schatten-Jaeger)
        if (g.phase === "boss" && g.bShotgunWarn > 0) {
          ctx.save();
          const cone = 0.36;
          const dist = 280;
          const lx = g.bx + Math.cos(g.bShotgunAng - cone) * dist;
          const ly = g.by + Math.sin(g.bShotgunAng - cone) * dist;
          const rx = g.bx + Math.cos(g.bShotgunAng + cone) * dist;
          const ry = g.by + Math.sin(g.bShotgunAng + cone) * dist;
          const grad = ctx.createRadialGradient(g.bx, g.by, 12, g.bx, g.by, dist);
          grad.addColorStop(0, "rgba(249, 115, 22, 0.52)");
          grad.addColorStop(0.7, "rgba(239, 68, 68, 0.22)");
          grad.addColorStop(1, "rgba(239, 68, 68, 0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(g.bx, g.by);
          ctx.lineTo(lx, ly);
          ctx.lineTo(rx, ry);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = "rgba(251, 146, 60, 0.85)";
          ctx.lineWidth = 2;
          ctx.setLineDash([7, 5]);
          ctx.beginPath();
          ctx.moveTo(g.bx, g.by);
          ctx.lineTo(lx, ly);
          ctx.moveTo(g.bx, g.by);
          ctx.lineTo(rx, ry);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        // Sturzflug- / Sprung-Warnung
        if (g.bChargeWarn > 0) {
          ctx.strokeStyle =
            difficulty === 0
              ? "rgba(74, 222, 128, 0.8)"
              : difficulty === 2
                ? "rgba(45, 212, 191, 0.85)"
                : "rgba(248, 113, 113, 0.85)";
          ctx.lineWidth = 20;
          ctx.setLineDash([10, 6]);
          ctx.beginPath();
          ctx.moveTo(g.bx, g.by);
          ctx.lineTo(g.bChargeTx, g.bChargeTy);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Kabel-Strom-Laser (Giga-Staubsauger) & Suchscheinwerfer-Kegel (Schatten-Jaeger)
        // Leise rieselnde Schneeflocken in der Eis-Yeti Gletscherhoehle!
        if (g.skin === 6) {
          ctx.save();
          ctx.fillStyle = "rgba(240, 249, 255, 0.72)";
          for (let s = 0; s < 26; s++) {
            const sx = ((s * 97 + g.elapsedMs * (0.015 + (s % 3) * 0.006) + Math.sin(g.elapsedMs * 0.002 + s) * 14) % (W - WALL * 2)) + WALL;
            const sy = ((s * 61 + g.elapsedMs * (0.024 + (s % 4) * 0.008)) % (H - WALL * 2)) + WALL;
            const sr = s % 3 === 0 ? 2.2 : 1.4;
            ctx.beginPath();
            ctx.arc(sx, sy, sr, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // Boss-Linien rendern (Spinnen-Faeden, Tentakel-Peitschen, Lava-Risse, Skalpell-Schnitte, Iris-Strahl)
        for (const ln of g.bossLines) {
          ctx.save();
          if (ln.warnLeft > 0) {
            const p = 1 - ln.warnLeft / Math.max(0.01, ln.warnTotal);
            ctx.strokeStyle = ln.color;
            ctx.globalAlpha = 0.35 + p * 0.45;
            ctx.lineWidth = Math.max(2, ln.width * 0.3);
            ctx.setLineDash([8, 6]);
            ctx.beginPath();
            ctx.moveTo(ln.x1, ln.y1);
            ctx.lineTo(ln.x2, ln.y2);
            ctx.stroke();
            ctx.setLineDash([]);
          } else {
            const alpha = Math.min(1, ln.activeLeft / 0.25);
            ctx.globalAlpha = alpha;
            if (ln.kind === "tentacle") {
              ctx.strokeStyle = "#581c87";
              ctx.lineWidth = ln.width + 4;
              ctx.lineCap = "round";
              ctx.beginPath();
              ctx.moveTo(ln.x1, ln.y1);
              const mx = (ln.x1 + ln.x2) / 2 + Math.sin(g.elapsedMs * 0.018) * 18;
              const my = (ln.y1 + ln.y2) / 2 + Math.cos(g.elapsedMs * 0.018) * 18;
              ctx.quadraticCurveTo(mx, my, ln.x2, ln.y2);
              ctx.stroke();
              ctx.strokeStyle = "#a3e635";
              ctx.lineWidth = ln.width * 0.65;
              ctx.stroke();
            } else if (ln.kind === "lava_crack") {
              const segs = 7;
              ctx.strokeStyle = "#ea580c";
              ctx.lineWidth = ln.width + 4;
              ctx.lineCap = "round";
              ctx.beginPath();
              for (let k = 0; k <= segs; k++) {
                const f = k / segs;
                const j = k === 0 || k === segs ? 0 : (k % 2 === 0 ? 1 : -1) * 9;
                const px2 = ln.x1 + (ln.x2 - ln.x1) * f + j;
                const py2 = ln.y1 + (ln.y2 - ln.y1) * f - j;
                if (k === 0) ctx.moveTo(px2, py2);
                else ctx.lineTo(px2, py2);
              }
              ctx.stroke();
              ctx.strokeStyle = "#fde047";
              ctx.lineWidth = Math.max(3, ln.width * 0.45);
              ctx.stroke();
            } else {
              ctx.strokeStyle = ln.color;
              ctx.lineWidth = ln.width + 3;
              ctx.lineCap = "round";
              ctx.beginPath();
              ctx.moveTo(ln.x1, ln.y1);
              ctx.lineTo(ln.x2, ln.y2);
              ctx.stroke();
              ctx.strokeStyle = "#ffffff";
              ctx.lineWidth = Math.max(2, ln.width * 0.42);
              ctx.stroke();
            }
          }
          ctx.restore();
        }

        for (const l of g.lasers) {
          const drawBeam = (ang: number) => {
            const ex = g.bx + Math.cos(ang) * 620;
            const ey = g.by + Math.sin(ang) * 620;
            if (l.warnLeft > 0) {
              ctx.beginPath();
              ctx.moveTo(g.bx, g.by);
              ctx.lineTo(ex, ey);
              ctx.strokeStyle = l.kind === "spotlight" ? "rgba(253,224,71,0.85)" : "rgba(248,113,113,0.85)";
              ctx.lineWidth = 3;
              ctx.setLineDash([7, 5]);
              ctx.stroke();
              ctx.setLineDash([]);
            } else if (l.kind === "spotlight") {
              // Echter breiter werdender Suchscheinwerfer-Lichtkegel!
              const spread = 0.085;
              const lx = g.bx + Math.cos(ang - spread) * 620;
              const ly = g.by + Math.sin(ang - spread) * 620;
              const rx = g.bx + Math.cos(ang + spread) * 620;
              const ry = g.by + Math.sin(ang + spread) * 620;
              const grad = ctx.createLinearGradient(g.bx, g.by, ex, ey);
              grad.addColorStop(0, "rgba(254, 249, 195, 0.82)");
              grad.addColorStop(0.45, "rgba(250, 204, 21, 0.36)");
              grad.addColorStop(1, "rgba(250, 204, 21, 0.06)");
              ctx.fillStyle = grad;
              ctx.beginPath();
              ctx.moveTo(g.bx, g.by);
              ctx.lineTo(lx, ly);
              ctx.lineTo(rx, ry);
              ctx.closePath();
              ctx.fill();
              // Scharfer heisser Suchstrahl-Kern
              ctx.strokeStyle = "rgba(254, 240, 138, 0.9)";
              ctx.lineWidth = 6;
              ctx.beginPath();
              ctx.moveTo(g.bx, g.by);
              ctx.lineTo(ex, ey);
              ctx.stroke();
              ctx.strokeStyle = "#ffffff";
              ctx.lineWidth = 2;
              ctx.stroke();
            } else {
              // Knisternder Stromkabel-Blitz-Laser (gelb-rot gezackt!)
              ctx.strokeStyle = "rgba(239, 68, 68, 0.38)";
              ctx.lineWidth = 20;
              ctx.beginPath();
              ctx.moveTo(g.bx, g.by);
              ctx.lineTo(ex, ey);
              ctx.stroke();
              const steps = 16;
              const nx = -Math.sin(ang);
              const ny = Math.cos(ang);
              ctx.strokeStyle = "#facc15";
              ctx.lineWidth = 6;
              ctx.beginPath();
              ctx.moveTo(g.bx, g.by);
              for (let s = 1; s <= steps; s++) {
                const frac = s / steps;
                const jitter = s < steps ? (Math.sin(g.elapsedMs * 0.04 + s * 2.3) * 8) : 0;
                ctx.lineTo(g.bx + (ex - g.bx) * frac + nx * jitter, g.by + (ey - g.by) * frac + ny * jitter);
              }
              ctx.stroke();
              ctx.strokeStyle = "#ffffff";
              ctx.lineWidth = 2.2;
              ctx.stroke();
            }
          };
          drawBeam(l.angle);
          if (l.double) drawBeam(l.angle + Math.PI);
        }

        // 3) Facettierte Vampire-Survivors XP-Gems & Herzen
        for (const gem of g.gems) {
          const bobY = Math.sin(gem.phase) * 2;
          ctx.save();
          ctx.translate(gem.x, gem.y + bobY);
          if (gem.kind === "heart") {
            ctx.fillStyle = "#f43f5e";
            ctx.fillRect(-5, -4, 4, 4);
            ctx.fillRect(1, -4, 4, 4);
            ctx.fillRect(-5, -1, 10, 4);
            ctx.fillRect(-3, 3, 6, 2);
            ctx.fillRect(-1, 5, 2, 2);
            ctx.fillStyle = "#fecdd3";
            ctx.fillRect(-4, -3, 2, 2);
          } else if (gem.kind === "gold") {
            // Echte runde Gold-Muenze (klar unterscheidbar von feindlichen Projektilen!)
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#d97706";
            ctx.beginPath();
            ctx.arc(0, 0, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#facc15";
            ctx.beginPath();
            ctx.arc(0, 0, 4.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#fef9c3";
            ctx.fillRect(-1.5, -3.5, 2, 7);
          } else {
            // Funkelnder blauer XP-Kristall mit weissem Glanz-Kreuz
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            ctx.moveTo(0, -8);
            ctx.lineTo(6, 0);
            ctx.lineTo(0, 8);
            ctx.lineTo(-6, 0);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#38bdf8";
            ctx.beginPath();
            ctx.moveTo(0, -6);
            ctx.lineTo(4.5, 0);
            ctx.lineTo(0, 6);
            ctx.lineTo(-4.5, 0);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(-3, -0.8, 6, 1.6);
            ctx.fillRect(-0.8, -3, 1.6, 6);
          }
          ctx.restore();
        }

        // 4) Dash-Nachbilder (transparentes Pet!)
        for (const gh of g.ghosts) {
          ctx.save();
          ctx.globalAlpha = gh.life * 2.2;
          ctx.translate(gh.x, gh.y);
          if (gh.facingLeft) ctx.scale(-1, 1);
          if (petImgRef.current) {
            drawPet(ctx, petImgRef.current, -20, -20, 40);
          }
          ctx.restore();
        }

        // 5) 16-Bit Pixel-Art Minions (inkl. goldener Elite-Aura!)
        const sprites = getBossSprites(g.skin, g.variant);
        drawMobLinks(ctx, g.minions, g.elapsedMs / 1000);
        for (const m of g.minions) {
          ctx.fillStyle = "rgba(0,0,0,0.45)";
          ctx.beginPath();
          ctx.ellipse(m.x, m.y + m.r, m.r * 0.9, 4, 0, 0, Math.PI * 2);
          ctx.fill();
          if (m.elite) {
            ctx.strokeStyle = "#fde047";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.r + 3, 0, Math.PI * 2);
            ctx.stroke();
          }
          // Klare visuelle Kennzeichnung je nach Mob-Verhalten (Stuermer / Bomber / Orbiter / Splitter)
          if (m.behavior === "bomber") {
            const pulse = 0.45 + 0.4 * Math.sin(g.elapsedMs * 0.014 + m.id);
            ctx.strokeStyle = `rgba(249, 115, 22, ${pulse})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.r + 2, 0, Math.PI * 2);
            ctx.stroke();
          } else if (m.behavior === "orbiter") {
            ctx.strokeStyle = "rgba(56, 189, 248, 0.7)";
            ctx.lineWidth = 1.5;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.r + 3, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          } else if (m.behavior === "dasher" && ((m.dashLeft ?? 0) > 0 || (m.dashCd ?? 9) < 0.45)) {
            ctx.strokeStyle = (m.dashLeft ?? 0) > 0 ? "#fde047" : "#f87171";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.r + 4, 0, Math.PI * 2);
            ctx.stroke();
          } else if (m.behavior === "splitter" && m.elite) {
            ctx.strokeStyle = "rgba(163, 230, 53, 0.85)";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.r + 6, 0, Math.PI * 2);
            ctx.stroke();
          } else if (m.behavior === "sniper" && (m.aimLeft ?? 0) > 0 && m.aimX !== undefined && m.aimY !== undefined) {
            // Sichtbare rote/pinke Sniper-Ziellinie!
            ctx.save();
            ctx.strokeStyle = (m.aimLeft ?? 0) < 0.22 ? "#fde047" : "rgba(244, 63, 94, 0.85)";
            ctx.lineWidth = (m.aimLeft ?? 0) < 0.22 ? 2.4 : 1.4;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(m.x, m.y);
            ctx.lineTo(m.aimX, m.aimY);
            ctx.stroke();
            ctx.restore();
          } else if (m.behavior === "shielded" && m.shieldAng !== undefined) {
            // Leuchtender Front-Schildbogen!
            ctx.save();
            ctx.strokeStyle = g.skin === 8 ? "#fb923c" : "#38bdf8";
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.r + 5, m.shieldAng - 1.0, m.shieldAng + 1.0);
            ctx.stroke();
            ctx.restore();
          } else if (m.behavior === "teleporter" && (m.tpWarn ?? 0) > 0 && m.tpX !== undefined && m.tpY !== undefined) {
            // Neon-Zielportal vor dem Blink-Teleport!
            const p = 1 - (m.tpWarn ?? 0) / 0.65;
            ctx.save();
            ctx.strokeStyle = m.color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(m.tpX, m.tpY, 8 + p * 12, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = "rgba(192, 132, 252, 0.22)";
            ctx.fill();
            ctx.restore();
          } else if (m.behavior === "healer" && (m.auraFx ?? 0) > 0) {
            // Pulsierender Heil-Ring um den Sanitaeter/Priester!
            const p = 1 - (m.auraFx ?? 0) / 0.55;
            ctx.save();
            ctx.strokeStyle = `rgba(74, 222, 128, ${1 - p})`;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(m.x, m.y, 16 + p * 105, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
          if (m.kind) {
            drawUniqueMob(ctx, m, g.elapsedMs / 1000, g.px, g.py);
          } else {
            const sp = m.hitFlash > 0 ? sprites.minionFlash : sprites.minion;
            const sc = m.elite ? 1.35 : 1;
            const drawW = sp.width * sc;
            const drawH = sp.height * sc;
            const hopY = m.hopH ?? 0;
            ctx.save();
            ctx.translate(m.x, m.y - hopY);
            if (g.px < m.x) ctx.scale(-1, 1);
            ctx.drawImage(sp, -drawW / 2, -drawH / 2, drawW, drawH);
            ctx.restore();
          }
          // Eisblock-Overlay fuer von der Eis-Uhr eingefrorene Mobs!
          if ((m.freezeLeft ?? 0) > 0) {
            ctx.fillStyle = "rgba(125, 211, 252, 0.45)";
            ctx.strokeStyle = "#e0f2fe";
            ctx.lineWidth = 1.6;
            ctx.fillRect(m.x - m.r - 2, m.y - m.r - 2, (m.r + 2) * 2, (m.r + 2) * 2);
            ctx.strokeRect(m.x - m.r - 2, m.y - m.r - 2, (m.r + 2) * 2, (m.r + 2) * 2);
          }
        }

        // 6) 16-Bit Gothic Pixel-Art Boss (NUR wenn Boss erschienen oder sich gerade aufloest!)
        if (g.phase === "boss" || g.phase === "boss_dying") {
          const isDying = g.phase === "boss_dying";
          const dyingElapsed = isDying ? Math.max(0, g.transitionTotal - g.transitionLeft) : 0;
          const dyingProg = isDying ? Math.min(1, dyingElapsed / 1.5) : 0;
          const dyingEase = dyingProg * dyingProg * (3 - 2 * dyingProg); // Smoothstep
          if (isDying && dyingProg >= 1) {
            // Boss bereits vollstaendig aufgeloest — 0.7s ruhige Stille vor dem Raumwechsel
          } else {
          const bob = isDying ? 0 : Math.sin(g.elapsedMs * 0.007) * 3;
          // Wald-Schleim Sprung-Parabel beim Sprung-Beben & rhythmischen Huepfen!
          let jumpLift = !isDying && g.skin === 0 ? g.bHopH : 0;
          let jumpScale = 1 + (jumpLift / 36) * 0.14;
          if (!isDying && difficulty === 0 && g.bChargeWarn <= 0 && g.bChargeLeft > 0) {
            const prog = 1 - Math.max(0, g.bChargeLeft / Math.max(0.01, g.bChargeTotal));
            const arc = Math.sin(prog * Math.PI);
            jumpLift = arc * 36;
            jumpScale = 1 + arc * 0.24;
          }
          const bx = g.bx;
          const by = g.by + bob - jumpLift - (isDying ? dyingEase * 14 : 0);
          // Sanfte Aufloesung nach oben (ohne Hektik / Zittern)
          let tpScale = isDying ? 1 : 1;
          let tpAlpha = isDying ? Math.max(0, 1 - dyingEase * 0.92) : g.bStealthLeft > 0 ? 0.28 : 1;
          if (!isDying && g.bTpLeft > 0) {
            if (!g.bTpMoved) {
              const t = Math.max(0, (g.bTpLeft - 0.24) / 0.36);
              tpScale = 0.1 + 0.9 * t;
              tpAlpha = 0.12 + 0.88 * t;
            } else {
              const t = 1 - Math.max(0, g.bTpLeft / 0.24);
              tpScale = 0.15 + 0.85 * t;
              tpAlpha = 0.2 + 0.8 * t;
            }
          }
          if (isDying) {
            const glowAlpha = Math.sin(dyingProg * Math.PI) * 0.4;
            const glowR = g.bR * (1.1 + dyingEase * 0.65);
            const core = ctx.createRadialGradient(bx, by, 4, bx, by, glowR);
            core.addColorStop(0, `rgba(248, 113, 113, ${glowAlpha})`);
            core.addColorStop(0.55, `rgba(239, 68, 68, ${glowAlpha * 0.5})`);
            core.addColorStop(1, "rgba(239, 68, 68, 0)");
            ctx.fillStyle = core;
            ctx.beginPath();
            ctx.arc(bx, by, glowR, 0, Math.PI * 2);
            ctx.fill();
          } else {
            if (g.enraged) {
              const aura = ctx.createRadialGradient(bx, by, g.bR * 0.5, bx, by, g.bR + 22);
              aura.addColorStop(0, "rgba(239,68,68,0.5)");
              aura.addColorStop(1, "rgba(239,68,68,0)");
              ctx.fillStyle = aura;
              ctx.beginPath();
              ctx.arc(bx, by, g.bR + 22, 0, Math.PI * 2);
              ctx.fill();
            }
            // Magma-Golem: leuchtender orange-roter Schildring
            if (g.bShieldLeft > 0) {
              ctx.save();
              ctx.strokeStyle = "#fb923c";
              ctx.lineWidth = 3.5;
              ctx.fillStyle = "rgba(251, 146, 60, 0.16)";
              ctx.beginPath();
              ctx.arc(bx, by, g.bR + 10, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.restore();
            }
            // Zeit-Pharao: goldener Chrono-Ring waehrend ZEIT-STOPP
            if (g.bTimeFreezeLeft > 0) {
              ctx.save();
              ctx.strokeStyle = "#fde047";
              ctx.lineWidth = 2.5;
              ctx.setLineDash([8, 6]);
              ctx.beginPath();
              ctx.arc(bx, by, g.bR + 22, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            }
            // Kosmos-Auge: 3 rotierende Astral-Satelliten-Orbs
            if (g.skin === 11) {
              ctx.save();
              for (let s = 0; s < 3; s++) {
                const sa = g.bOrbitAng + (Math.PI * 2 * s) / 3;
                const sx = bx + Math.cos(sa) * (g.bR + 24);
                const sy = by + Math.sin(sa) * (g.bR + 24);
                ctx.fillStyle = "#e879f9";
                ctx.beginPath();
                ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = "#ffffff";
                ctx.lineWidth = 1.5;
                ctx.stroke();
              }
              ctx.restore();
            }
          }
          const shadowScale = (isDying ? Math.max(0, 1 - dyingEase) : tpScale) * (1 - (jumpLift / 36) * 0.35);
          if (shadowScale > 0.02) {
            ctx.fillStyle = "rgba(0,0,0,0.48)";
            ctx.beginPath();
            ctx.ellipse(g.bx, g.by + g.bR + 4, g.bR * 1.05 * shadowScale, 9 * shadowScale, 0, 0, Math.PI * 2);
            ctx.fill();
          }

          const framePeriod = g.enraged ? 210 : 340;
          const bossSprite =
            !isDying && g.bHitFlash > 0
              ? sprites.bossFlash
              : Math.floor(g.elapsedMs / framePeriod) % 2 === 0
                ? sprites.bossF1
                : sprites.bossF2;
          ctx.save();
          ctx.globalAlpha = tpAlpha;
          ctx.translate(bx, by);
          ctx.scale(tpScale * jumpScale, tpScale * jumpScale);
          if (isDying) {
            // Von unten nach oben sanft abschneiden -> echter Aufloesungs-Effekt
            const visH = Math.max(0, bossSprite.height * (1 - dyingEase));
            ctx.beginPath();
            ctx.rect(-bossSprite.width / 2 - 4, -bossSprite.height / 2 - 4, bossSprite.width + 8, visH + 4);
            ctx.clip();
          }
          ctx.drawImage(bossSprite, -bossSprite.width / 2, -bossSprite.height / 2);
          if (isDying) {
            // Sanftes rotes Schaden-Schimmern auf dem Boss waehrend des Aufloesens
            const redPulse = 0.28 + Math.sin(dyingElapsed * 14) * 0.14;
            ctx.globalAlpha = tpAlpha * redPulse;
            ctx.drawImage(sprites.bossHurt, -bossSprite.width / 2, -bossSprite.height / 2);
            ctx.globalAlpha = tpAlpha;
          }

          // Pixelige 16-Bit Pump-Action Schrotflinte beim Schatten-Jaeger!
          if (difficulty === 3 && (g.bShotgunWarn > 0 || g.bShotgunBursts > 0 || g.bShotgunVisual > 0)) {
            ctx.save();
            ctx.rotate(g.bShotgunAng);
            // Wenn nach links gezielt wird, vertikal spiegeln damit der Griff unten bleibt
            if (Math.cos(g.bShotgunAng) < 0) ctx.scale(1, -1);
            const kick = g.bShotgunRecoil > 0 ? -(g.bShotgunRecoil / 0.15) * 6 : 0;
            ctx.translate(10 + kick, 6);

            // Dunkle Pixel-Outline
            ctx.fillStyle = "#090714";
            ctx.fillRect(-10, -2, 10, 8);  // Holzschaft
            ctx.fillRect(-1, -4, 11, 8);   // Verschluss
            ctx.fillRect(9, -5, 19, 6);    // Lauf + Magazinrohr
            ctx.fillRect(11, 0, 10, 5);    // Pump-Griff

            // Brauner Holzschaft hinten
            ctx.fillStyle = "#92400e";
            ctx.fillRect(-9, -1, 8, 6);
            ctx.fillStyle = "#b45309";
            ctx.fillRect(-8, -1, 6, 2);

            // Grauer Metall-Verschluss
            ctx.fillStyle = "#475569";
            ctx.fillRect(0, -3, 10, 6);
            ctx.fillStyle = "#94a3b8";
            ctx.fillRect(1, -3, 8, 2);

            // Langer Stahl-Lauf + Glanzkante + unteres Rohr
            ctx.fillStyle = "#334155";
            ctx.fillRect(10, -4, 17, 4);
            ctx.fillStyle = "#cbd5e1";
            ctx.fillRect(10, -4, 16, 1.5);

            // Holz-Pump-Vorderschaft
            ctx.fillStyle = "#78350f";
            ctx.fillRect(12, 0, 8, 4);
            ctx.fillStyle = "#b45309";
            ctx.fillRect(13, 0, 6, 1.5);

            // Pixeliger Muendungsblitz beim Schuss!
            if (g.bShotgunRecoil > 0.06) {
              ctx.fillStyle = "#f97316";
              ctx.fillRect(27, -8, 6, 12);
              ctx.fillRect(31, -5, 7, 6);
              ctx.fillStyle = "#fde047";
              ctx.fillRect(27, -5, 6, 6);
              ctx.fillRect(33, -3, 5, 2);
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(28, -3, 3, 2);
            }
            ctx.restore();
          }
          ctx.restore();
          }
        }

        if (g.phase === "boss") drawSigMid(ctx, sigHost);

        // 7) Kreisende Klingen (oder INFERNO-RING: riesige brennende Sensen!)
        const orbitLv = g.upgrades.orbit ?? 0;
        const hasInfernoDraw = orbitLv > 0 && (g.upgrades.nova ?? 0) > 0;
        if (orbitLv > 0 && g.phase !== "boss_dying" && g.phase !== "room_warp") {
          const bladeCount = orbitLv * 2 + (hasInfernoDraw ? 1 : 0);
          const orbitR = hasInfernoDraw ? 56 : 46;
          ctx.strokeStyle = hasInfernoDraw ? "rgba(251, 146, 60, 0.28)" : "rgba(56, 189, 248, 0.18)";
          ctx.lineWidth = hasInfernoDraw ? 3 : 2;
          ctx.beginPath();
          ctx.arc(g.px, g.py, orbitR, 0, Math.PI * 2);
          ctx.stroke();
          for (let i = 0; i < bladeCount; i++) {
            const a = g.orbitAngle + (Math.PI * 2 * i) / bladeCount;
            const ox = g.px + Math.cos(a) * orbitR;
            const oy = g.py + Math.sin(a) * orbitR;
            ctx.save();
            ctx.translate(ox, oy);
            ctx.rotate(a + Math.PI / 2);
            if (hasInfernoDraw) {
              // Brennende Inferno-Sense!
              ctx.fillStyle = "#ef4444";
              ctx.fillRect(-4, -14, 8, 18);
              ctx.fillStyle = "#fde047";
              ctx.fillRect(-2, -16, 4, 14);
              ctx.fillStyle = "#fb923c";
              ctx.fillRect(3, -14, 8, 5);
              ctx.fillStyle = "#7c2d12";
              ctx.fillRect(-2, 4, 4, 8);
            } else {
              ctx.fillStyle = "#bae6fd";
              ctx.fillRect(-3, -10, 6, 14);
              ctx.fillStyle = "#38bdf8";
              ctx.fillRect(-2, -13, 4, 4);
              ctx.fillStyle = "#fde047";
              ctx.fillRect(-6, 3, 12, 3);
              ctx.fillStyle = "#92400e";
              ctx.fillRect(-2, 6, 4, 5);
            }
            ctx.restore();
          }
        }

        // 7b) Schwebende Kampf-Drohnen / SCHWARM-FLOTTE!
        const droneDrawLv = g.upgrades.drone ?? 0;
        if (droneDrawLv > 0) {
          const isSwarm = (g.upgrades.multishot ?? 0) > 0;
          const dCnt = isSwarm ? 4 : droneDrawLv;
          for (let i = 0; i < dCnt; i++) {
            const a = g.droneAngle + (Math.PI * 2 * i) / dCnt;
            const dx = g.px + Math.cos(a) * 34;
            const dy = g.py + Math.sin(a) * 34;
            ctx.fillStyle = "#090714";
            ctx.fillRect(dx - 6, dy - 6, 12, 12);
            ctx.fillStyle = isSwarm ? "#fde047" : "#38bdf8";
            ctx.fillRect(dx - 4, dy - 4, 8, 8);
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(dx - 2, dy - 2, 4, 4);
          }
        }

        // 7c) Schatten-Klone (Geist-Kopien deines eigenen Pets!)
        const cloneDrawLv = g.upgrades.shadow_clone ?? 0;
        if (cloneDrawLv > 0 && g.cloneTrail.length > 0) {
          const isArmy = (g.upgrades.spirit_wolf ?? 0) > 0;
          const slots = isArmy ? [12, 24] : [14];
          for (const idx of slots) {
            const pos = g.cloneTrail[Math.min(idx, g.cloneTrail.length - 1)];
            ctx.save();
            ctx.translate(pos.x, pos.y);
            ctx.fillStyle = "rgba(192, 132, 252, 0.32)";
            ctx.beginPath();
            ctx.arc(0, 0, 15, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 0.62;
            if (pos.facingLeft) ctx.scale(-1, 1);
            if (petImgRef.current) {
              drawPet(ctx, petImgRef.current, -14, -16, 28);
            } else {
              ctx.fillStyle = "#c084fc";
              ctx.fillRect(-8, -8, 16, 16);
            }
            ctx.restore();
          }
        }

        // 7d) Heiliges Pentagramm-Siegel ueber der Arena!
        if (g.pentagramFx > 0) {
          const a = Math.min(1, g.pentagramFx / 0.85);
          ctx.save();
          ctx.translate(W / 2, H / 2);
          ctx.rotate((1 - a) * 0.4);
          ctx.globalAlpha = a * 0.85;
          const r = 148;
          ctx.strokeStyle = (g.upgrades.clock_lancet ?? 0) > 0 ? "#7dd3fc" : "#f43f5e";
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.stroke();
          // 5-zackiger Pentagramm-Stern
          ctx.beginPath();
          for (let k = 0; k <= 5; k++) {
            const ang = -Math.PI / 2 + ((k * 2) % 5) * ((Math.PI * 2) / 5);
            const px = Math.cos(ang) * r;
            const py = Math.sin(ang) * r;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
          ctx.restore();
        }

        // 8) Transparentes Pet-Sprite (OHNE Hintergrund!) + Mini-HP-Balken darunter!
        const walkBob = Math.sin(g.walkPhase) * 2;
        const isWarping = g.phase === "room_warp";
        const warpProg = isWarping ? 1 - Math.max(0, g.transitionLeft / Math.max(0.01, g.transitionTotal)) : 0;
        const warpIntensity = isWarping ? (warpProg < 0.5 ? warpProg / 0.5 : 1 - (warpProg - 0.5) / 0.5) : 0;

        if (isWarping) {
          // Leuchtender Teleport-Runenkreis & Lichtstrahl unter dem Pet
          const ringR = 16 + warpIntensity * 14;
          ctx.save();
          ctx.strokeStyle = `rgba(56, 189, 248, ${0.4 + warpIntensity * 0.55})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.ellipse(g.px, g.py + 12, ringR, ringR * 0.42, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = `rgba(192, 132, 252, ${0.35 + warpIntensity * 0.55})`;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.ellipse(g.px, g.py + 12, ringR * 0.72, ringR * 0.3, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          const beamW = 8 + warpIntensity * 26;
          const beamGrad = ctx.createLinearGradient(g.px - beamW / 2, 0, g.px + beamW / 2, 0);
          beamGrad.addColorStop(0, "rgba(56, 189, 248, 0)");
          beamGrad.addColorStop(0.5, `rgba(186, 230, 253, ${0.22 + warpIntensity * 0.55})`);
          beamGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
          ctx.fillStyle = beamGrad;
          ctx.fillRect(g.px - beamW / 2, 0, beamW, g.py + 14);
          ctx.restore();
        }

        ctx.fillStyle = "rgba(0,0,0,0.45)";
        ctx.beginPath();
        ctx.ellipse(g.px, g.py + 13, 11 * (1 - warpIntensity * 0.7), 4 * (1 - warpIntensity * 0.7), 0, 0, Math.PI * 2);
        ctx.fill();

        if (isWarping || g.phase === "boss_dying" || g.invuln <= 0 || Math.floor(g.invuln * 16) % 2 === 0) {
          ctx.save();
          const warpEase = warpIntensity * warpIntensity * (3 - 2 * warpIntensity);
          ctx.translate(g.px, g.py + walkBob - warpEase * 10);
          if (isWarping) {
            ctx.globalAlpha = Math.max(0, 1 - warpEase);
            if (g.facingLeft) ctx.scale(-1, 1);
          } else if (g.facingLeft) {
            ctx.scale(-1, 1);
          }
          if (petImgRef.current) {
            drawPet(ctx, petImgRef.current, -16, -18, 32);
          } else {
            ctx.fillStyle = "#fde047";
            ctx.fillRect(-10, -10, 20, 20);
          }
          ctx.restore();
        }
        if (g.shields > 0) {
          // Mit dem Pet wippen und um das ganze Sprite inkl. Hut/Helm (ragt ~22 px nach oben) legen
          ctx.strokeStyle = "rgba(56, 189, 248, 0.85)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(g.px, g.py + walkBob - 3, 24, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (g.petSlowLeft > 0) {
          ctx.strokeStyle = difficulty === 3 ? "rgba(56, 189, 248, 0.85)" : "rgba(45, 212, 191, 0.85)";
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.ellipse(g.px, g.py + 12, 14, 6, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        // Mini-HP-Leiste direkt unter dem Pet
        const hpW = 28;
        const hpRatio = Math.max(0, g.pHp / g.pMaxHp);
        ctx.fillStyle = "#090714";
        ctx.fillRect(g.px - hpW / 2 - 1, g.py + 17, hpW + 2, 5);
        ctx.fillStyle = hpRatio > 0.35 ? "#ef4444" : "#f97316";
        ctx.fillRect(g.px - hpW / 2, g.py + 18, Math.round(hpW * hpRatio), 3);

        // 9) Detaillierte Projektile (Dolche / Schleim / Kristalle / Eiszapfen)
        for (const b of g.bullets) {
          const ang = Math.atan2(b.vy, b.vx);
          ctx.save();
          ctx.translate(b.x, b.y);
          ctx.rotate(ang);
          if (b.style === "boomerang") {
            // Rotierendes Heiliges Kreuz / Bumerang!
            ctx.rotate(g.elapsedMs * 0.022);
            ctx.fillStyle = b.color;
            ctx.fillRect(-b.r, -3, b.r * 2, 6);
            ctx.fillRect(-3, -b.r, 6, b.r * 2);
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(-2, -2, 4, 4);
          } else if (b.style === "sawblade") {
            // Rotierendes Metall-Saegeblatt!
            ctx.rotate(g.elapsedMs * 0.032);
            ctx.fillStyle = b.color;
            ctx.beginPath();
            for (let t = 0; t < 16; t++) {
              const ang = (Math.PI * 2 * t) / 16;
              const rad = t % 2 === 0 ? b.r : b.r * 0.62;
              if (t === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
              else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
            }
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#0f172a";
            ctx.beginPath();
            ctx.arc(0, 0, b.r * 0.3, 0, Math.PI * 2);
            ctx.fill();
          } else if (b.style === "missile") {
            // Zielsuchende Seelen-Rakete mit Leuchtspur!
            ctx.fillStyle = "rgba(244,114,182,0.45)";
            ctx.fillRect(-14, -3, 12, 6);
            ctx.fillStyle = b.color;
            ctx.beginPath();
            ctx.moveTo(10, 0);
            ctx.lineTo(-6, 5);
            ctx.lineTo(-4, 0);
            ctx.lineTo(-6, -5);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(-2, -1.5, 7, 3);
          } else if (b.style === "frost_lance") {
            // Durchschlagender Eis-Speer!
            ctx.fillStyle = "rgba(56,189,248,0.4)";
            ctx.fillRect(-20, -3, 18, 6);
            ctx.fillStyle = "#38bdf8";
            ctx.beginPath();
            ctx.moveTo(14, 0);
            ctx.lineTo(-8, 6);
            ctx.lineTo(-4, 0);
            ctx.lineTo(-8, -6);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(-4, -1.5, 14, 3);
          } else if (b.style === "plasma") {
            // EVOLUTION: MASCHINEN-SALVE (goldener durchschlagender Plasma-Bolzen!)
            ctx.fillStyle = "rgba(253,224,71,0.45)";
            ctx.fillRect(-18, -4, 14, 8);
            ctx.fillStyle = "#f59e0b";
            ctx.fillRect(-6, -4, 14, 8);
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(-2, -2, 12, 4);
          } else if (b.style === "axe") {
            // Rotierende schwere Pixel-Wurf-Axt!
            ctx.rotate(g.elapsedMs * 0.028);
            ctx.fillStyle = "#78350f";
            ctx.fillRect(-2, -b.r, 4, b.r * 2);
            ctx.fillStyle = "#090714";
            ctx.fillRect(-b.r, -b.r + 1, b.r * 2, 9);
            ctx.fillStyle = b.color;
            ctx.fillRect(-b.r + 1.5, -b.r + 2.5, b.r * 2 - 3, 6);
            ctx.fillStyle = "#fef2f2";
            ctx.fillRect(-b.r + 2, -b.r + 2.5, b.r * 2 - 4, 2);
          } else if (b.style === "chakram") {
            // Gluehende Ketten-Chakram Wurfscheibe!
            ctx.rotate(g.elapsedMs * 0.035);
            ctx.strokeStyle = b.color;
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.arc(0, 0, b.r, 0, Math.PI * 2);
            ctx.stroke();
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(0, 0, b.r * 0.72, 0, Math.PI * 2);
            ctx.stroke();
          } else if (b.style === "flame") {
            // Heisser Flammenwerfer-Feuerball
            const a = Math.max(0.2, b.life / 0.42);
            ctx.globalAlpha = a;
            ctx.fillStyle = b.color;
            ctx.beginPath();
            ctx.arc(0, 0, b.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#fde047";
            ctx.beginPath();
            ctx.arc(1, 0, b.r * 0.55, 0, Math.PI * 2);
            ctx.fill();
          } else if (b.style === "shuriken") {
            // 4-zackiger rotierender Ninja-Shuriken!
            ctx.rotate(g.elapsedMs * 0.032);
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            for (let k = 0; k < 8; k++) {
              const a = (Math.PI * 2 * k) / 8;
              const rad = k % 2 === 0 ? b.r + 3 : b.r * 0.38;
              if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
              else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
            }
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = b.color || "#e2e8f0";
            ctx.beginPath();
            for (let k = 0; k < 8; k++) {
              const a = (Math.PI * 2 * k) / 8;
              const rad = k % 2 === 0 ? b.r + 1.5 : b.r * 0.32;
              if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
              else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
            }
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            ctx.arc(0, 0, 2, 0, Math.PI * 2);
            ctx.fill();
          } else if (b.style === "dagger") {
            // Leuchtender Magie-Dolch mit Schweif
            ctx.fillStyle = `${b.color}55`;
            ctx.fillRect(-14, -2, 10, 4);
            ctx.fillStyle = b.color;
            ctx.fillRect(-4, -3, 10, 6);
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, -1.5, 8, 3);
          } else if (b.style === "slime") {
            // Wabbelnder Gift-Schleim-Blob (Spalt-Schleime pulsieren kurz vor dem Zerplatzen!)
            const pulse = b.splitOnExpire && b.life < 0.35 ? 1 + Math.sin(g.elapsedMs * 0.045) * 0.22 : 1;
            const wobX = (1 + Math.sin(g.elapsedMs * 0.014 + b.y * 0.1) * 0.14) * pulse;
            const wobY = (1 - Math.sin(g.elapsedMs * 0.014 + b.y * 0.1) * 0.12) * pulse;
            ctx.scale(wobX, wobY);
            ctx.fillStyle = b.splitOnExpire && b.life < 0.35 ? "rgba(250, 204, 21, 0.45)" : "rgba(239, 68, 68, 0.32)";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 3.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 1.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#16a34a";
            ctx.beginPath();
            ctx.arc(0, 0, b.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = b.color;
            ctx.beginPath();
            ctx.arc(1, 0, Math.max(2, b.r - 2), 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#dcfce7";
            ctx.fillRect(-2, -3, 3, 2);
            ctx.fillRect(2, 1, 2, 2);
          } else if (b.style === "dust") {
            // Rotierender wolliger Staubflusen-Ball (Giga-Staubsauger) mit rotem Gefahren-Kern
            ctx.fillStyle = "rgba(239, 68, 68, 0.32)";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 3.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.rotate(g.elapsedMs * 0.014 + b.x * 0.04);
            ctx.fillStyle = "#0f172a";
            for (let k = 0; k < 5; k++) {
              const a = (Math.PI * 2 * k) / 5;
              ctx.beginPath();
              ctx.arc(Math.cos(a) * (b.r * 0.52), Math.sin(a) * (b.r * 0.52), b.r * 0.62, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.fillStyle = "#94a3b8";
            for (let k = 0; k < 5; k++) {
              const a = (Math.PI * 2 * k) / 5;
              ctx.beginPath();
              ctx.arc(Math.cos(a) * (b.r * 0.48), Math.sin(a) * (b.r * 0.48), b.r * 0.48, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.fillStyle = "#e2e8f0";
            ctx.beginPath();
            ctx.arc(-1.5, -1.5, b.r * 0.35, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#ef4444";
            ctx.beginPath();
            ctx.arc(0, 0, b.r * 0.34, 0, Math.PI * 2);
            ctx.fill();
          } else if (b.style === "spark") {
            // Knisternder Strom-Funke (Giga-Staubsauger Saug-Salve)
            ctx.fillStyle = "rgba(250, 204, 21, 0.36)";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.rotate(g.elapsedMs * 0.025);
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            for (let t = 0; t < 8; t++) {
              const a = (Math.PI * 2 * t) / 8;
              const rad = t % 2 === 0 ? b.r + 3.5 : b.r * 0.45;
              if (t === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
              else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
            }
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#facc15";
            ctx.beginPath();
            for (let t = 0; t < 8; t++) {
              const a = (Math.PI * 2 * t) / 8;
              const rad = t % 2 === 0 ? b.r + 1.8 : b.r * 0.38;
              if (t === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
              else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
            }
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(0, 0, b.r * 0.35, 0, Math.PI * 2);
            ctx.fill();
          } else if (b.style === "syringe") {
            // Echte Klinik-Spritze (Dr. Pieks): Glaszylinder, gruene/rote Fluessigkeit, Kolben & spitze Nadel!
            ctx.fillStyle = "rgba(239, 68, 68, 0.28)";
            ctx.fillRect(-13, -5, 24, 10);
            // Dunkle Outline
            ctx.fillStyle = "#090714";
            ctx.fillRect(-11, -4, 17, 8);
            // Kolben hinten
            ctx.fillStyle = "#94a3b8";
            ctx.fillRect(-14, -1.2, 4, 2.4);
            ctx.fillRect(-15, -3.5, 2, 7);
            // Glaszylinder
            ctx.fillStyle = "#e2e8f0";
            ctx.fillRect(-9.5, -2.8, 14, 5.6);
            // Leuchtende Fluessigkeit im Zylinder
            ctx.fillStyle = b.color || "#2dd4bf";
            ctx.fillRect(-8, -2, 10, 4);
            // Dosier-Striche
            ctx.fillStyle = "#0f172a";
            ctx.fillRect(-5, -2.5, 1, 2);
            ctx.fillRect(-1, -2.5, 1, 2);
            // Lange spitze Metall-Nadel vorne
            ctx.fillStyle = "#f8fafc";
            ctx.fillRect(4.5, -0.9, 10, 1.8);
            ctx.fillStyle = "#ef4444";
            ctx.fillRect(12.5, -0.9, 2.5, 1.8);
          } else if (b.style === "pill") {
            // Rotierende rot-weisse Kapsel-Pille (Dr. Pieks Pillen-Schwarm)
            ctx.fillStyle = "rgba(239, 68, 68, 0.35)";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 3.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.rotate(g.elapsedMs * 0.014 + b.y * 0.06);
            // Outline
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            ctx.roundRect(-8.5, -4.8, 17, 9.6, 4.8);
            ctx.fill();
            // Linke rote Haelfte
            ctx.fillStyle = "#ef4444";
            ctx.beginPath();
            ctx.roundRect(-7.2, -3.6, 8, 7.2, [3.6, 0, 0, 3.6]);
            ctx.fill();
            // Rechte weisse Haelfte
            ctx.fillStyle = "#f8fafc";
            ctx.beginPath();
            ctx.roundRect(0.2, -3.6, 7, 7.2, [0, 3.6, 3.6, 0]);
            ctx.fill();
            // Glanz-Linie
            ctx.fillStyle = "rgba(255,255,255,0.75)";
            ctx.fillRect(-5, -2.4, 10, 1.3);
          } else if (b.style === "arrow") {
            // Echter Jagd-/Betaeubungspfeil (Schatten-Jaeger) mit Federn & Metallspitze!
            ctx.fillStyle = "rgba(245, 158, 11, 0.3)";
            ctx.fillRect(-15, -3, 14, 6);
            // Orange-rote Pfeilfedern hinten
            ctx.fillStyle = "#ef4444";
            ctx.beginPath();
            ctx.moveTo(-13, 0);
            ctx.lineTo(-17, -5);
            ctx.lineTo(-9, -3.5);
            ctx.lineTo(-7, 0);
            ctx.lineTo(-9, 3.5);
            ctx.lineTo(-17, 5);
            ctx.closePath();
            ctx.fill();
            // Schaft
            ctx.fillStyle = "#090714";
            ctx.fillRect(-11, -2.2, 19, 4.4);
            ctx.fillStyle = "#d97706";
            ctx.fillRect(-10, -1.2, 17, 2.4);
            // Spitze Metall-Pfeilspitze
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            ctx.moveTo(13, 0);
            ctx.lineTo(4, 5);
            ctx.lineTo(6, 0);
            ctx.lineTo(4, -5);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#f8fafc";
            ctx.beginPath();
            ctx.moveTo(11, 0);
            ctx.lineTo(5.5, 3.2);
            ctx.lineTo(7, 0);
            ctx.lineTo(5.5, -3.2);
            ctx.closePath();
            ctx.fill();
          } else if (b.style === "bola") {
            // Rotierende Bola (Schatten-Jaeger): 2 Metallkugeln verbunden durch ein drehendes Seil!
            ctx.rotate(g.elapsedMs * 0.02 + b.x * 0.04);
            const span = b.r + 3;
            // Gefahren-Aura
            ctx.fillStyle = "rgba(239, 68, 68, 0.25)";
            ctx.beginPath();
            ctx.arc(0, 0, span + 3, 0, Math.PI * 2);
            ctx.fill();
            // Seil zwischen den 2 Gewichten
            ctx.strokeStyle = "#090714";
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.moveTo(-span, 0);
            ctx.lineTo(span, 0);
            ctx.stroke();
            ctx.strokeStyle = "#fde68a";
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(-span, 0);
            ctx.lineTo(span, 0);
            ctx.stroke();
            // 2 Metallgewichte an den Enden
            for (const endX of [-span, span]) {
              ctx.fillStyle = "#090714";
              ctx.beginPath();
              ctx.arc(endX, 0, 4.8, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = b.color || "#f59e0b";
              ctx.beginPath();
              ctx.arc(endX, 0, 3.6, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = "#fef3c7";
              ctx.beginPath();
              ctx.arc(endX - 1, -1, 1.3, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (b.style === "pellet") {
            // Gluehende Schrotflinten-Kugel (Schatten-Jaeger) mit kurzem Feuerschweif!
            ctx.fillStyle = "rgba(249, 115, 22, 0.48)";
            ctx.fillRect(-13, -2.5, 11, 5);
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 1.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#f97316";
            ctx.beginPath();
            ctx.arc(0, 0, b.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#fef08a";
            ctx.beginPath();
            ctx.arc(1, -0.5, b.r * 0.48, 0, Math.PI * 2);
            ctx.fill();
          } else if (b.style === "bone") {
            // Rotierender roter Jagdhund-Knochen mit Gefahren-Aura & dunkler Outline
            ctx.fillStyle = "rgba(239, 68, 68, 0.36)";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.rotate(g.elapsedMs * 0.016 + b.x * 0.05);
            const len = b.r + 2;
            const knob = 3.2;
            // Dunkle Outline (Schaft + 4 Knochen-Enden)
            ctx.fillStyle = "#090714";
            ctx.fillRect(-len - 1, -3, (len + 1) * 2, 6);
            for (const [kx, ky] of [
              [-len, -2.6],
              [-len, 2.6],
              [len, -2.6],
              [len, 2.6],
            ]) {
              ctx.beginPath();
              ctx.arc(kx, ky, knob + 1.2, 0, Math.PI * 2);
              ctx.fill();
            }
            // Roter Knochen-Koerper
            ctx.fillStyle = b.color || "#ef4444";
            ctx.fillRect(-len, -1.8, len * 2, 3.6);
            for (const [kx, ky] of [
              [-len, -2.6],
              [-len, 2.6],
              [len, -2.6],
              [len, 2.6],
            ]) {
              ctx.beginPath();
              ctx.arc(kx, ky, knob, 0, Math.PI * 2);
              ctx.fill();
            }
            // Heller Glanz auf Schaft & Enden
            ctx.fillStyle = "#fecaca";
            ctx.fillRect(-len + 2, -1.2, len * 2 - 4, 1.2);
            ctx.fillRect(-len - 1, -3.5, 2, 1.5);
            ctx.fillRect(len - 1, -3.5, 2, 1.5);
          } else if (b.style === "snowball") {
            ctx.fillStyle = "rgba(186, 230, 253, 0.38)";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 3.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#bae6fd";
            ctx.beginPath();
            ctx.arc(0, 0, b.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#f8fafc";
            ctx.beginPath();
            ctx.arc(-b.r * 0.18, -b.r * 0.18, b.r * 0.74, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "#38bdf8";
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.arc(0, 0, b.r, 0, Math.PI * 2);
            ctx.stroke();
          } else if (b.style === "icicle") {
            // Eis-Yeti: spitzer, funkelnder Eiszapfen mit weissem Frost-Kern!
            ctx.fillStyle = "rgba(125, 211, 252, 0.35)";
            ctx.beginPath();
            ctx.ellipse(-4, 0, b.r + 5, b.r * 0.75, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#0c4a6e";
            ctx.beginPath();
            ctx.moveTo(b.r + 6, 0);
            ctx.lineTo(-b.r - 3, b.r * 0.8);
            ctx.lineTo(-b.r * 0.5, 0);
            ctx.lineTo(-b.r - 3, -b.r * 0.8);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = b.color || "#7dd3fc";
            ctx.beginPath();
            ctx.moveTo(b.r + 4, 0);
            ctx.lineTo(-b.r - 1, b.r * 0.55);
            ctx.lineTo(-b.r * 0.3, 0);
            ctx.lineTo(-b.r - 1, -b.r * 0.55);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(-2, -1, b.r + 2, 2);
          } else if (b.style === "crystal") {
            // Kristall-Drache: geschliffener Prisma-Diamant mit Licht-Funkeln!
            ctx.fillStyle = "rgba(244, 114, 182, 0.35)";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            ctx.moveTo(b.r + 5, 0);
            ctx.lineTo(0, b.r + 1.5);
            ctx.lineTo(-b.r - 4, 0);
            ctx.lineTo(0, -b.r - 1.5);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = b.color || "#f472b6";
            ctx.beginPath();
            ctx.moveTo(b.r + 3, 0);
            ctx.lineTo(0, b.r - 0.5);
            ctx.lineTo(-b.r - 2, 0);
            ctx.lineTo(0, -b.r + 0.5);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(1.5, -1, b.r * 0.3, 0, Math.PI * 2);
            ctx.fill();
          } else if (b.style === "jelly") {
            // Gift-Krake: leuchtende Gift-Qualle mit 3 zappelnden Tentakeln!
            const wig = Math.sin(g.elapsedMs * 0.022 + b.x * 0.1) * 2.5;
            ctx.strokeStyle = b.color || "#a3e635";
            ctx.lineWidth = 1.6;
            for (const ty of [-3.5, 0, 3.5]) {
              ctx.beginPath();
              ctx.moveTo(-2, ty * 0.7);
              ctx.quadraticCurveTo(-7, ty + wig, -12, ty - wig * 0.6);
              ctx.stroke();
            }
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            ctx.arc(1, 0, b.r + 1.5, -Math.PI * 0.55, Math.PI * 0.55);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = b.color || "#a3e635";
            ctx.beginPath();
            ctx.arc(1, 0, b.r, -Math.PI * 0.52, Math.PI * 0.52);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#ecfccb";
            ctx.beginPath();
            ctx.arc(3, -1.5, b.r * 0.35, 0, Math.PI * 2);
            ctx.fill();
          } else if (b.style === "grass_blade") {
            // Robo-Maeher: wirbelnde Metall-/Rasen-Sichelklinge!
            ctx.rotate(g.elapsedMs * 0.026);
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 2.5, 0.3, Math.PI * 1.45);
            ctx.arc(2.5, 0, b.r * 0.6, Math.PI * 1.45, 0.3, true);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = b.color || "#4ade80";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 1.2, 0.35, Math.PI * 1.4);
            ctx.arc(2.2, 0, b.r * 0.55, Math.PI * 1.4, 0.35, true);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(-b.r * 0.35, -b.r * 0.35, 1.5, 0, Math.PI * 2);
            ctx.fill();
          } else if (b.style === "magma_rock") {
            // Magma-Golem: dunkler Vulkan-Brocken mit gluehenden orangenen Lavarissen!
            ctx.rotate(g.elapsedMs * 0.012);
            ctx.fillStyle = "rgba(249, 115, 22, 0.38)";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 3.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#1c1917";
            ctx.beginPath();
            for (let k = 0; k < 6; k++) {
              const a = (Math.PI * 2 * k) / 6;
              const rad = k % 2 === 0 ? b.r + 1.5 : b.r * 0.78;
              if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
              else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
            }
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = b.color || "#f97316";
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(-b.r * 0.6, -b.r * 0.3);
            ctx.lineTo(0, 0);
            ctx.lineTo(b.r * 0.7, -b.r * 0.2);
            ctx.moveTo(0, 0);
            ctx.lineTo(-b.r * 0.1, b.r * 0.7);
            ctx.stroke();
            ctx.fillStyle = "#fde047";
            ctx.beginPath();
            ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
            ctx.fill();
          } else if (b.style === "cyber_web") {
            // Cyber-Spinne: Neon-Sechseck-Datenbolzen mit leuchtendem Netz-Kreuz!
            ctx.rotate(g.elapsedMs * 0.018);
            ctx.strokeStyle = b.color || "#22d3ee";
            ctx.fillStyle = "rgba(34, 211, 238, 0.28)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let k = 0; k < 6; k++) {
              const a = (Math.PI * 2 * k) / 6;
              if (k === 0) ctx.moveTo(Math.cos(a) * (b.r + 1.5), Math.sin(a) * (b.r + 1.5));
              else ctx.lineTo(Math.cos(a) * (b.r + 1.5), Math.sin(a) * (b.r + 1.5));
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.strokeStyle = "#f0abfc";
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(-b.r, 0);
            ctx.lineTo(b.r, 0);
            ctx.moveTo(0, -b.r);
            ctx.lineTo(0, b.r);
            ctx.stroke();
          } else if (b.style === "scarab") {
            // Zeit-Pharao: goldener gefluegelter Skarabaeus / Sonnen-Klinge!
            ctx.fillStyle = "rgba(253, 224, 71, 0.32)";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 3.5, 0, Math.PI * 2);
            ctx.fill();
            // Fluegel links/rechts
            ctx.fillStyle = "#f59e0b";
            ctx.beginPath();
            ctx.ellipse(0, -b.r * 0.75, b.r * 0.55, b.r * 0.85, -0.35, 0, Math.PI * 2);
            ctx.ellipse(0, b.r * 0.75, b.r * 0.55, b.r * 0.85, 0.35, 0, Math.PI * 2);
            ctx.fill();
            // Goldener Kern
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            ctx.ellipse(1, 0, b.r * 0.95, b.r * 0.65, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = b.color || "#fde047";
            ctx.beginPath();
            ctx.ellipse(1, 0, b.r * 0.72, b.r * 0.45, 0, 0, Math.PI * 2);
            ctx.fill();
          } else if (b.style === "star_orb") {
            // Kosmos-Auge: rotierender 4-zackiger Galaxie-Supernova-Stern!
            ctx.rotate(g.elapsedMs * 0.02);
            ctx.fillStyle = "rgba(192, 132, 252, 0.38)";
            ctx.beginPath();
            ctx.arc(0, 0, b.r + 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = b.color || "#c084fc";
            ctx.beginPath();
            for (let k = 0; k < 8; k++) {
              const a = (Math.PI * 2 * k) / 8;
              const rad = k % 2 === 0 ? b.r + 4.5 : b.r * 0.4;
              if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
              else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
            }
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(0, 0, b.r * 0.42, 0, Math.PI * 2);
            ctx.fill();
          } else {
            // Feindlicher Spritzen-/Gefahren-Pfeil mit rotem Schweif (nie verwechselbar mit blauen XP-Gems!)
            ctx.fillStyle = "rgba(239, 68, 68, 0.4)";
            ctx.fillRect(-15, -3.5, 13, 7);
            ctx.fillStyle = "#090714";
            ctx.beginPath();
            ctx.moveTo(12, 0);
            ctx.lineTo(-8, 6.5);
            ctx.lineTo(-5, 0);
            ctx.lineTo(-8, -6.5);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#fb7185";
            ctx.beginPath();
            ctx.moveTo(10, 0);
            ctx.lineTo(-6, 4.5);
            ctx.lineTo(-3.5, 0);
            ctx.lineTo(-6, -4.5);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(-2, -1, 8, 2);
            ctx.fillStyle = "#e0f2fe";
            ctx.fillRect(-3, -1.5, 9, 3);
          }
          ctx.restore();
        }

        // 10) Feuer- & ULT-Novas (mehrschichtige Ringe)
        for (const n of g.novas) {
          const alpha = Math.max(0, n.life / n.maxLife);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = n.color;
          ctx.lineWidth = 8;
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // 10b) Schatten-Jaeger Rauchbomben-Spur (geworfene Rauchgranate + grauer Rauchschweif!)
        for (const tp of g.teleportTrails) {
          const a = Math.max(0, tp.life / tp.maxLife);
          const prog = 1 - a;
          ctx.save();
          // Dezente gestrichelte Rauch-Spur zwischen Absprung & Ziel
          ctx.globalAlpha = a * 0.52;
          ctx.strokeStyle = "#94a3b8";
          ctx.lineWidth = 6 * a + 2;
          ctx.setLineDash([8, 8]);
          ctx.beginPath();
          ctx.moveTo(tp.x1, tp.y1);
          ctx.lineTo(tp.x2, tp.y2);
          ctx.stroke();
          ctx.setLineDash([]);

          // Kleine graue Rauch-Puffs entlang der Flugbahn
          for (let k = 1; k <= 5; k++) {
            const frac = k / 6;
            const px = tp.x1 + (tp.x2 - tp.x1) * frac;
            const py = tp.y1 + (tp.y2 - tp.y1) * frac;
            ctx.globalAlpha = a * 0.42;
            ctx.fillStyle = k % 2 === 0 ? "#cbd5e1" : "#64748b";
            ctx.beginPath();
            ctx.arc(px, py, 8 + (1 - a) * 10, 0, Math.PI * 2);
            ctx.fill();
          }

          // Fliegende Rauchgranate mit Funken (waehrend der ersten Haelfte)
          if (prog < 0.55) {
            const gFrac = prog / 0.55;
            const gx = tp.x1 + (tp.x2 - tp.x1) * gFrac;
            const gy = tp.y1 + (tp.y2 - tp.y1) * gFrac - Math.sin(gFrac * Math.PI) * 34;
            ctx.globalAlpha = 1;
            ctx.fillStyle = "#0f172a";
            ctx.beginPath();
            ctx.arc(gx, gy, 6.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#64748b";
            ctx.beginPath();
            ctx.arc(gx, gy, 5, 0, Math.PI * 2);
            ctx.fill();
            // Funken-Zuendschnur
            ctx.fillStyle = "#facc15";
            ctx.beginPath();
            ctx.arc(gx + 3, gy - 4, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // 10c) Dichte, wabernde Rauchwolken-Puffs der Rauchbombe (bleiben ~1.7s sichtbar!)
        for (const sc of g.smokeClouds) {
          const a = Math.max(0, sc.life / sc.maxLife);
          const expand = 0.72 + (1 - a) * 0.48;
          ctx.save();
          ctx.translate(sc.x, sc.y);
          // 7 ueberlappende weiche Rauch-Puffs in dunkelgrau bis hellgrau
          for (let k = 0; k < 7; k++) {
            const ang = (Math.PI * 2 * k) / 7 + sc.seed + (1 - a) * 0.6;
            const dist = (k === 0 ? 0 : sc.r * 0.44 * expand);
            const px = Math.cos(ang) * dist;
            const py = Math.sin(ang) * dist - (1 - a) * 10;
            const puffR = sc.r * (k === 0 ? 0.65 : 0.48) * expand;
            const grad = ctx.createRadialGradient(px, py, puffR * 0.15, px, py, puffR);
            const shade = k % 2 === 0 ? "148, 163, 184" : "71, 85, 105";
            grad.addColorStop(0, `rgba(${shade}, ${0.78 * a})`);
            grad.addColorStop(0.65, `rgba(51, 65, 85, ${0.55 * a})`);
            grad.addColorStop(1, "rgba(15, 23, 42, 0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(px, py, puffR, 0, Math.PI * 2);
            ctx.fill();
          }
          // Weisser Rauch-Kern-Schimmer kurz nach Explosion
          if (a > 0.7) {
            ctx.fillStyle = `rgba(241, 245, 249, ${(a - 0.7) * 1.4})`;
            ctx.beginPath();
            ctx.arc(0, 0, sc.r * 0.35, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // 11) Gezackte Ketten-Blitze + Einschlags-Ringe
        for (const l of g.lightnings) {
          ctx.save();
          ctx.strokeStyle = "rgba(192,132,252,0.55)";
          ctx.lineWidth = 7;
          ctx.beginPath();
          for (const s of l.segments) {
            ctx.moveTo(s.x1, s.y1);
            ctx.lineTo(s.x2, s.y2);
          }
          ctx.stroke();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2.5;
          ctx.stroke();
          for (const h of l.hits) {
            ctx.fillStyle = "rgba(243,232,255,0.75)";
            ctx.beginPath();
            ctx.arc(h.x, h.y, 14, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // 12) Partikel
        for (const p of g.particles) {
          ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
          ctx.fillStyle = p.color;
          ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        }
        ctx.globalAlpha = 1;

        if (g.phase === "boss") drawSigOverlay(ctx, sigHost);

        // 13) Schwebende Schadenszahlen
        ctx.textAlign = "center";
        for (const f of g.floats) {
          ctx.font = f.big ? "bold 13px monospace" : "bold 11px monospace";
          ctx.fillStyle = "#090714";
          ctx.fillText(f.text, f.x + 1.5, f.y + 1.5);
          ctx.fillStyle = f.color;
          ctx.fillText(f.text, f.x, f.y);
        }

        // 14) Schwebende Atmosphaere-Partikel (Sporen / Runen-Staub / Schneeflocken / Blut-Funken / Spezial-Arenen) + Vignette + Screen-Flash
        ctx.fillStyle =
          g.skin === 4
            ? "rgba(163,230,53,0.44)"
            : g.skin === 5
              ? "rgba(250,204,21,0.4)"
              : g.skin === 6
                ? "rgba(224,242,254,0.52)"
                : g.skin === 7
                  ? "rgba(244,114,182,0.44)"
                  : g.skin === 8
                    ? "rgba(249,115,22,0.48)"
            : g.skin === 9
              ? "rgba(34,211,238,0.42)"
              : g.skin === 10
                ? "rgba(253,224,71,0.42)"
                : g.skin === 11
                  ? "rgba(192,132,252,0.48)"
                  : difficulty === 0
                    ? "rgba(134,239,172,0.38)"
                    : difficulty === 1
                      ? "rgba(226,232,240,0.34)"
                      : difficulty === 2
                        ? "rgba(94,234,212,0.38)"
                        : "rgba(251,191,36,0.42)";
        for (const a of g.ambient) {
          ctx.fillRect(a.x, a.y, a.s, a.s);
        }

        ctx.drawImage(vignetteCanvas, 0, 0);

        if (g.screenFlash > 0) {
          ctx.fillStyle = g.screenFlashCol;
          ctx.globalAlpha = g.screenFlash * 0.45;
          ctx.fillRect(0, 0, W, H);
          ctx.globalAlpha = 1;
        }

        // 15) Sanfte Raum-Ueberblendung (ruhiges Aufloesen in den naechsten Boss-Raum)
        if (g.phase === "room_warp") {
          const prog = 1 - Math.max(0, g.transitionLeft / Math.max(0.01, g.transitionTotal));
          const rawWarp = prog < 0.5 ? prog / 0.5 : 1 - (prog - 0.5) / 0.5; // 0 -> 1 -> 0
          const warp = rawWarp * rawWarp * (3 - 2 * rawWarp); // Smoothstep

          ctx.save();
          ctx.fillStyle = `rgba(8, 6, 22, ${warp * 0.94})`;
          ctx.fillRect(0, 0, W, H);

          const aura = ctx.createRadialGradient(g.px, g.py, 4, g.px, g.py, 90 + warp * 50);
          aura.addColorStop(0, `rgba(125, 211, 252, ${warp * 0.25})`);
          aura.addColorStop(1, "rgba(125, 211, 252, 0)");
          ctx.fillStyle = aura;
          ctx.fillRect(0, 0, W, H);

          if (warp > 0.3) {
            const labelAlpha = Math.min(1, (warp - 0.3) / 0.45);
            ctx.globalAlpha = labelAlpha;
            ctx.textAlign = "center";
            ctx.font = "bold 20px monospace";
            ctx.fillStyle = "#090714";
            const nextWaveNum = g.warpSwapped ? g.wave : g.wave + 1;
            ctx.fillText(tb("endless.waveUp", { wave: nextWaveNum }), W / 2 + 2, H / 2 - 4);
            ctx.fillStyle = "#fde047";
            ctx.fillText(tb("endless.waveUp", { wave: nextWaveNum }), W / 2, H / 2 - 6);
            const nSkin = endlessSkin(nextWaveNum);
            const nVar = endlessVariant(nextWaveNum);
            const nName =
              (nVar > 0 ? tb(`endless.variants.${nVar}`) : "") +
              tb(`bosses.${nSkin}.name`, { defaultValue: BOSSES[endlessBoss(nextWaveNum)].name });
            ctx.font = "bold 12px monospace";
            ctx.fillStyle = "#bae6fd";
            ctx.fillText(nName.toUpperCase(), W / 2, H / 2 + 16);
          }
          ctx.restore();
        }

        ctx.restore();
      }
      } catch (err) {
        console.error("Arena loop error:", err);
      } finally {
        if (loopAlive) rafId = requestAnimationFrame(loop);
      }
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      loopAlive = false;
      cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", markCanvasResize);
      window.removeEventListener("orientationchange", markCanvasResize);
      canvasRo?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function pickUpgrade(u: UpgradeDef) {
    const g = gRef.current;
    if (!g) return;
    const unlockedEv = evolutionUnlockedBy(g.upgrades, u.id);
    g.upgrades[u.id] = (g.upgrades[u.id] ?? 0) + 1;
    g.upgradesPicked.push(u.id);
    if (u.id === "shield_heal") {
      g.pHp = Math.min(g.pMaxHp, g.pHp + Math.round(g.pMaxHp * 0.35));
      g.shields += 1;
    }
    if (unlockedEv) {
      sfx.win();
      g.floats.push({ x: g.px, y: g.py - 32, text: `★ ${tb(`evolutions.${unlockedEv.id}.name`, { defaultValue: unlockedEv.name })}!`, color: unlockedEv.color, life: 1.2, big: true });
      g.novas.push({ x: g.px, y: g.py, r: 10, maxR: 150, color: unlockedEv.color, life: 0.45, maxLife: 0.45 });
    } else {
      sfx.coin();
    }
    resetJoy();
    setLevelChoices(null);
    g.paused = false;
  }

  function updatePointer(clientX: number, clientY: number, active: boolean) {
    if (isMobile) return;
    const g = gRef.current;
    const canvas = canvasRef.current;
    if (!g || !canvas) return;
    g.pointerActive = active;
    if (!active) return;
    const rect = canvas.getBoundingClientRect();
    g.pointerX = ((clientX - rect.left) / rect.width) * W;
    g.pointerY = ((clientY - rect.top) / rect.height) * H;
  }

  function handleJoyDown(e: React.PointerEvent<HTMLDivElement>) {
    // Primaerer Finger = kein anderer liegt auf dem Schirm. Ein noch gemerkter Finger ist dann veraltet
    // (Loslassen ging z.B. beim Drehen verloren) und darf den Joystick nicht blockieren.
    if (joyPointerIdRef.current !== null && !e.isPrimary) return;
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
    const rect = e.currentTarget.getBoundingClientRect();
    joyPointerIdRef.current = e.pointerId;
    joyCenterRef.current = { x: e.clientX, y: e.clientY };
    joyVecRef.current = { x: 0, y: 0 };
    setJoyState({
      active: true,
      baseX: e.clientX - rect.left,
      baseY: e.clientY - rect.top,
      knobX: 0,
      knobY: 0,
    });
  }

  function handleJoyMove(e: React.PointerEvent<HTMLDivElement>) {
    if (joyPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateJoy(e.clientX, e.clientY);
  }

  function handleJoyUp(e: React.PointerEvent<HTMLDivElement>) {
    if (joyPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    resetJoy();
  }

  function updateJoy(clientX: number, clientY: number) {
    const maxR = 52;
    const dx = clientX - joyCenterRef.current.x;
    const dy = clientY - joyCenterRef.current.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const ang = Math.atan2(dy, dx);
    const kx = Math.cos(ang) * clamped;
    const ky = Math.sin(ang) * clamped;
    const mag = dist < 6 ? 0 : Math.min(1, dist / maxR);
    joyVecRef.current = mag === 0 ? { x: 0, y: 0 } : { x: Math.cos(ang) * mag, y: Math.sin(ang) * mag };
    // Direktes DOM-Transform statt React setState bei 60-120Hz Touch-Events (kein UI-Lag!)
    if (joyKnobRef.current) {
      joyKnobRef.current.style.transform = `translate3d(${kx}px, ${ky}px, 0)`;
    }
  }

  const petPct = Math.max(0, Math.round((hud.petHp / hud.petMaxHp) * 100));
  const bossPct = Math.max(0, Math.round((hud.bossHp / hud.bossMaxHp) * 100));
  const wavePct = Math.min(100, Math.round((hud.mobsKilled / Math.max(1, hud.mobsTotal)) * 100));
  const xpPct = Math.min(100, Math.round((hud.xp / hud.xpNext) * 100));
  const activeUpgrades = ARENA_UPGRADES.filter((u) => (hud.upgrades[u.id] ?? 0) > 0);
  const activeEvos = activeEvolutionsFor(hud.upgrades);

  // Musik-Phase (Mob-Welle -> Boss -> Enrage), Level-Up-Dimming & sauberes Stoppen
  useEffect(() => {
    if (endOverlay) {
      stopArenaMusic();
      return;
    }
    setArenaMusicState({
      mode: hud.phase === "mobs" || hud.phase === "room_warp" ? "mobs" : "boss",
      enraged: hud.enraged,
      ducked: !!levelChoices || manualPaused,
    });
  }, [hud.phase, hud.enraged, levelChoices, manualPaused, endOverlay]);

  useEffect(() => {
    const onVisMusic = () => {
      if (document.hidden) {
        setArenaMusicState({ ducked: true });
      } else if (!levelChoices) {
        setArenaMusicState({ ducked: false });
      }
    };
    document.addEventListener("visibilitychange", onVisMusic);
    return () => document.removeEventListener("visibilitychange", onVisMusic);
  }, [levelChoices]);

  return (
    <div ref={wrapRef} className={`va-wrap stack ${isMobile ? "va-fullscreen" : ""}`}>
      {/* TOP HUD (auf Mobile als kompaktes Overlay im Vordergrund, auf Desktop ueber der Arena) */}
      <div className="va-hud-overlay">
        {/* VAMPIRE-SURVIVORS SIGNATURE TOP XP BAR (+ Pixel-Ton & Exit-Button) */}
        <div className="va-top-strip">
          <div className="va-xp-bar vs-xp" style={{ flex: 1 }} title={tb("arena.xpBarTitle")}>
            <div className="va-xp-fill" style={{ width: `${xpPct}%` }} />
            <span className="va-xp-text">
              {endless ? `${tb("endless.wave", { wave: hud.wave })} · ` : ""}
              {tb("arena.level", { level: hud.level, xp: hud.xp, next: hud.xpNext })}
              {hud.runMod !== "normal" ? ` · ${tb(`runMods.${hud.runMod}.label`)}` : ""}
            </span>
          </div>
          <button
            type="button"
            className={`va-exit-btn va-combo-btn ${comboBookOpen ? "active" : ""}`}
            disabled={!!countdown || !!endOverlay}
            onClick={() => (comboBookOpen ? closeComboBook() : openComboBook())}
            aria-label={tb("arena.comboBookTitle")}
            title={tb("arena.comboBookTitle")}
          >
            <PixelIcon name="star" size={16} />
          </button>
          <button
            type="button"
            className={`va-exit-btn va-pause-btn ${manualPaused ? "active" : ""}`}
            disabled={!!countdown || !!levelChoices || !!endOverlay}
            onClick={togglePause}
            aria-label={manualPaused ? tb("arena.resume") : tb("arena.pause")}
            title={manualPaused ? tb("arena.resume") : tb("arena.pause")}
          >
            <PixelIcon name={manualPaused ? "play" : "pause"} size={18} />
          </button>
          <button
            type="button"
            className={`va-exit-btn va-mute-btn ${muted ? "muted" : ""}`}
            onClick={() => setMuted(toggleSfxMuted())}
            aria-label={muted ? tb("arena.soundOn") : tb("arena.soundOff")}
            title={muted ? tb("arena.soundOn") : tb("arena.soundOff")}
          >
            <PixelIcon name={muted ? "soundOff" : "soundOn"} size={18} />
          </button>
          {onCancel && (
            <button
              type="button"
              className={`va-exit-btn va-quit-btn ${confirmExit ? "confirm" : ""}`}
              onClick={() => {
                if (!confirmExit) {
                  setConfirmExit(true);
                  return;
                }
                resetJoy();
                stopArenaMusic();
                setLandscapeMode(false);
                onCancel();
              }}
              aria-label={confirmExit ? tb("arena.leaveConfirm") : tb("arena.leave")}
              title={tb("arena.leave")}
            >
              {confirmExit ? tb("arena.quit") : "✕"}
            </button>
          )}
        </div>

        {/* GOTHIC TOP HUD */}
        <div className="va-hud">
          <div className="va-bar-col">
            <div className="va-bar-label">
              <strong>{petName}</strong>
              <span>
                {hud.petHp}/{hud.petMaxHp} {hud.shields > 0 ? `· 🛡×${hud.shields}` : ""}
              </span>
            </div>
            <div className="rpg-hp-bar">
              <div className="rpg-hp-fill pet-fill" style={{ width: `${petPct}%` }} />
            </div>
          </div>

          <div className="va-center-lv">
            <span className="va-timer-pill">
              {String(Math.floor(hud.elapsedSec / 60)).padStart(2, "0")}:{String(hud.elapsedSec % 60).padStart(2, "0")}
            </span>
            <span className="muted" style={{ fontSize: 10 }}>
              ☠ {hud.kills}
            </span>
          </div>

          <div className="va-bar-col">
            {hud.phase === "boss" || hud.phase === "boss_dying" ? (
              <>
                <div className="va-bar-label">
                  <strong>
                    {bossName} {hud.enraged ? "🔥" : ""}
                  </strong>
                  <span>
                    {hud.bossHp}/{hud.bossMaxHp}
                  </span>
                </div>
                <div className="rpg-hp-bar">
                  <div className="rpg-hp-fill boss-fill" style={{ width: `${bossPct}%` }} />
                </div>
              </>
            ) : (
              <>
                <div className="va-bar-label">
                  <strong>{tb("arena.mobWave")}</strong>
                  <span>
                    {hud.mobsKilled}/{hud.mobsTotal} besiegt
                  </span>
                </div>
                <div className="rpg-hp-bar">
                  <div className="rpg-hp-fill wave-fill" style={{ width: `${wavePct}%` }} />
                </div>
              </>
            )}
          </div>
        </div>

        {/* WAFFEN-SLOTS + AKTIVE SYNERGIE-EVOLUTIONEN */}
        {(!isMobile || activeUpgrades.length > 0 || activeEvos.length > 0) && (
          <div className="vs-weapon-row">
            <div className="vs-weapon-tray">
              {(isMobile ? activeUpgrades : Array.from({ length: 8 }, (_, i) => activeUpgrades[i])).map((u, i) => {
                const lv = u ? hud.upgrades[u.id] ?? 1 : 0;
                return (
                  <div
                    key={u ? u.id : i}
                    className={`vs-weapon-slot ${u ? "filled" : ""}`}
                    style={u ? { borderColor: u.color } : undefined}
                    title={u ? tb("arena.upgradeLevel", { name: upName(u.id, u.name), level: lv }) : tb("arena.emptySlot")}
                  >
                    {u ? (
                      <>
                        <PixelIcon name={u.icon} size={isMobile ? 14 : 18} />
                        <span className="vs-slot-lv">{lv}</span>
                      </>
                    ) : (
                      <span className="vs-slot-empty">·</span>
                    )}
                  </div>
                );
              })}
            </div>
            {activeEvos.length > 0 && (
              <div className="vs-evo-chips">
                {activeEvos.map((ev) => {
                  const uA = UPGRADE_BY_ID[ev.pair[0]];
                  const uB = UPGRADE_BY_ID[ev.pair[1]];
                  const pairText = `${upName(uA.id, uA.name)} + ${upName(uB.id, uB.name)}`;
                  return (
                    <span
                      key={ev.id}
                      className="vs-evo-chip"
                      style={{ borderColor: ev.color, color: ev.color }}
                      title={`${pairText}: ${tb(`evolutions.${ev.id}.desc`, { defaultValue: ev.desc })}`}
                    >
                      ★ {tb(`evolutions.${ev.id}.name`, { defaultValue: ev.name })}
                      <span className="vs-evo-pair">({pairText})</span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* CANVAS + GOTHIC LEVEL-UP OVERLAY */}
      <div className="va-canvas-shell">
        <canvas
          ref={canvasRef}
          width={W * 2}
          height={H * 2}
          className="va-canvas"
          onPointerDown={(e) => {
            if (isMobile) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            updatePointer(e.clientX, e.clientY, true);
          }}
          onPointerMove={(e) => {
            if (isMobile) return;
            if (e.buttons > 0 || e.pointerType === "touch") updatePointer(e.clientX, e.clientY, true);
          }}
          onPointerUp={() => updatePointer(0, 0, false)}
          onPointerCancel={() => updatePointer(0, 0, false)}
        />

        {/* 3, 2, 1, FIGHT! COUNTDOWN OVERLAY */}
        {countdown && (
          <div className="va-countdown-overlay">
            <div className={`va-countdown-num ${countdown === "FIGHT!" ? "go" : ""}`}>{countdown === "FIGHT!" ? tb("arena.fight") : countdown}</div>
            {isMobile && isPortrait && (
              <div className="va-rotate-hint">{tb("arena.rotate")}</div>
            )}
          </div>
        )}

        {/* BOSS ERWACHT! WARNUNG */}
        {bossIntroBanner && !levelChoices && !endOverlay && (
          <div className="va-boss-warn-overlay">
            <div className="va-boss-warn-box">
              <PixelIcon name="warn" size={24} />
              <span>{tb("arena.awakens", { boss: bossName.toUpperCase() })}</span>
              <PixelIcon name="warn" size={24} />
            </div>
          </div>
        )}

        {/* MOBILE MULTI-TOUCH FLOATING JOYSTICK (LINKE HAELFTE) + DAUMEN-BUTTONS (RECHTS) */}
        {isMobile && !levelChoices && !endOverlay && (
          <div className="va-touch-hud">
            <div
              className="va-joy-zone"
              onPointerDown={handleJoyDown}
              onPointerMove={handleJoyMove}
              onPointerUp={handleJoyUp}
              onPointerCancel={handleJoyUp}
              onLostPointerCapture={handleJoyUp}
            >
              {joyState.active && (
                <div
                  className="va-joy-base active"
                  style={{ left: joyState.baseX, top: joyState.baseY }}
                >
                  <div ref={joyKnobRef} className="va-joy-knob" />
                </div>
              )}
            </div>

            <div className="va-touch-actions">
              <button
                type="button"
                className={`va-thumb-btn dash ${hud.dashReadyPct >= 100 ? "ready" : ""}`}
                disabled={hud.dashReadyPct < 100}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (gRef.current) gRef.current.wantDash = true;
                }}
              >
                <PixelIcon name="wing" size={34} />
                <span>{hud.dashReadyPct >= 100 ? tb("arena.dash") : `${hud.dashReadyPct}%`}</span>
              </button>
              <button
                type="button"
                className={`va-thumb-btn ult ${hud.ultPct >= 100 ? "ready" : ""}`}
                disabled={hud.ultPct < 100}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (gRef.current) gRef.current.wantUlt = true;
                }}
              >
                <PixelIcon name="flame" size={34} />
                <span>{hud.ultPct >= 100 ? tb("arena.ult") : `${hud.ultPct}%`}</span>
              </button>
            </div>
          </div>
        )}

        {/* PAUSE-OVERLAY */}
        {manualPaused && !levelChoices && !endOverlay && (() => {
          const seenEvos = new Set<string>();
          const activePause: { id: string; color: string; name: string; a: UpgradeDef; b: UpgradeDef }[] = [];
          const almostPause: { id: string; color: string; name: string; owned: UpgradeDef; missing: UpgradeDef }[] = [];
          for (const u of activeUpgrades) {
            for (const { evo } of evolutionsForUpgrade(u.id)) {
              if (seenEvos.has(evo.id)) continue;
              seenEvos.add(evo.id);
              const a = UPGRADE_BY_ID[evo.pair[0]];
              const b = UPGRADE_BY_ID[evo.pair[1]];
              const ownedA = (hud.upgrades[a.id] ?? 0) > 0;
              const ownedB = (hud.upgrades[b.id] ?? 0) > 0;
              const name = tb(`evolutions.${evo.id}.name`, { defaultValue: evo.name });
              if (ownedA && ownedB) {
                activePause.push({ id: evo.id, color: evo.color, name, a, b });
              } else {
                almostPause.push({
                  id: evo.id,
                  color: evo.color,
                  name,
                  owned: ownedA ? a : b,
                  missing: ownedA ? b : a,
                });
              }
            }
          }
          return (
            <div className="va-upgrade-overlay">
              <div className="vs-levelup-panel va-pause-panel">
                <div className="va-upgrade-title" style={{ marginBottom: 4 }}>{tb("arena.pausedTitle")}</div>
                <div className="small muted" style={{ marginBottom: 10 }}>
                  {endless ? `${tb("endless.wave", { wave: hud.wave })} · ` : ""}
                  {tb("end.levelValue", { level: hud.level })} · {String(Math.floor(hud.elapsedSec / 60)).padStart(2, "0")}:
                  {String(hud.elapsedSec % 60).padStart(2, "0")}
                </div>
                {(activePause.length > 0 || almostPause.length > 0) && (
                  <div className="va-pause-combos">
                    {activePause.length > 0 && (
                      <div className="va-cb-sec">
                        <div className="va-cb-sec-title is-active">{tb("arena.comboSecActive", { count: activePause.length })}</div>
                        <div className="va-cb-grid">
                          {activePause.map((c) => (
                            <div key={c.id} className="va-cb-card is-active" style={{ borderColor: c.color }}>
                              <div className="va-cb-name" style={{ color: c.color }}>★ {c.name}</div>
                              <div className="va-cb-pair">
                                <span className="va-uc-pair-chip owned" style={{ borderColor: c.a.color }}>
                                  <PixelIcon name={c.a.icon} size={11} /> {upName(c.a.id, c.a.name)} ✓
                                </span>
                                <span className="va-uc-pair-plus">+</span>
                                <span className="va-uc-pair-chip owned" style={{ borderColor: c.b.color }}>
                                  <PixelIcon name={c.b.icon} size={11} /> {upName(c.b.id, c.b.name)} ✓
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {almostPause.length > 0 && (
                      <div className="va-cb-sec">
                        <div className="va-cb-sec-title is-almost">{tb("arena.comboSecAlmost", { count: almostPause.length })}</div>
                        <div className="va-cb-grid">
                          {almostPause.map((c) => (
                            <div key={c.id} className="va-cb-card is-almost" style={{ borderColor: c.color }}>
                              <div className="va-cb-name" style={{ color: c.color }}>→ {c.name}</div>
                              <div className="va-cb-pair">
                                <span className="va-uc-pair-chip owned" style={{ borderColor: c.owned.color }}>
                                  <PixelIcon name={c.owned.icon} size={11} /> {upName(c.owned.id, c.owned.name)} ✓
                                </span>
                                <span className="va-uc-pair-plus">+</span>
                                <span className="va-uc-pair-chip missing" style={{ borderColor: c.missing.color }}>
                                  <PixelIcon name={c.missing.icon} size={11} /> {upName(c.missing.id, c.missing.name)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div className="va-pause-actions">
                  <button type="button" className="btn primary" onClick={togglePause}>
                    {tb("arena.resume")}
                  </button>
                  <button type="button" className="btn ghost" onClick={openComboBook}>
                    {tb("arena.comboBookBtn")}
                  </button>
                  {onCancel && (
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => {
                        resetJoy();
                        stopArenaMusic();
                        setLandscapeMode(false);
                        onCancel();
                      }}
                    >
                      {tb("arena.leave")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
        {levelChoices && (
          <div className="va-upgrade-overlay">
            <div className="vs-levelup-panel">
              <div className="va-upgrade-title">
                <PixelIcon name="star" size={18} /> {tb("arena.levelUp")} <PixelIcon name="star" size={18} />
              </div>
              <div className="va-upgrade-grid">
                {levelChoices.map((u) => {
                  const curLv = hud.upgrades[u.id] ?? 0;
                  const nextLv = curLv + 1;
                  const evo = evolutionUnlockedBy(hud.upgrades, u.id);
                  const relatedEvos = evolutionsForUpgrade(u.id);
                  const evoPartner = evo
                    ? UPGRADE_BY_ID[evo.pair[0] === u.id ? evo.pair[1] : evo.pair[0]]
                    : null;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      className={`va-upgrade-card ${evo ? "is-evo" : ""}`}
                      style={{ "--up-col": evo ? evo.color : u.color } as React.CSSProperties}
                      onClick={() => pickUpgrade(u)}
                    >
                      <div className="va-uc-top">
                        <span className="va-uc-stars">
                          {"★".repeat(nextLv)}
                          {"☆".repeat(Math.max(0, u.maxStacks - nextLv))}
                        </span>
                        <span className={`va-uc-lv ${evo ? "is-evo" : curLv === 0 ? "is-new" : ""}`}>
                          {evo ? tb("arena.evolution") : curLv === 0 ? tb("arena.new") : tb("arena.levelStep", { from: curLv, to: nextLv })}
                        </span>
                      </div>
                      <div className="va-uc-emblem" style={{ borderColor: evo ? evo.color : u.color }}>
                        <PixelIcon name={u.icon} size={30} />
                      </div>
                      <strong className="va-uc-name">{upName(u.id, u.name)}</strong>
                      <span className="va-uc-desc">{tb(`upgrades.${u.id}.desc`, { defaultValue: u.desc })}</span>
                      {evo && evoPartner ? (
                        <div className="va-uc-evo-box is-unlock" style={{ borderColor: evo.color }}>
                          <div className="va-uc-evo-head" style={{ color: evo.color }}>
                            ⚡ {tb("arena.comboReady")}
                          </div>
                          <div className="va-uc-evo-pair">
                            <span className="va-uc-pair-chip" style={{ borderColor: u.color }}>
                              <PixelIcon name={u.icon} size={11} />
                            </span>
                            <span className="va-uc-pair-plus">+</span>
                            <span className="va-uc-pair-chip owned" style={{ borderColor: evoPartner.color }}>
                              <PixelIcon name={evoPartner.icon} size={11} /> {upName(evoPartner.id, evoPartner.name)}
                            </span>
                          </div>
                          <div className="va-uc-combo-res" style={{ color: evo.color, textAlign: "center" }}>
                            ★ {tb(`evolutions.${evo.id}.name`, { defaultValue: evo.name })}
                          </div>
                        </div>
                      ) : relatedEvos.length > 0 ? (
                        <div className="va-uc-combo-hints">
                          {relatedEvos.map(({ evo: rel, partner: partnerId }) => {
                            const partner = UPGRADE_BY_ID[partnerId];
                            const hasPartner = (hud.upgrades[partnerId] ?? 0) > 0;
                            const isActive = curLv > 0 && hasPartner;
                            return (
                              <div
                                key={rel.id}
                                className={`va-uc-combo-hint ${isActive ? "is-active" : ""}`}
                                style={isActive ? { borderColor: rel.color } : undefined}
                              >
                                <span className="va-uc-combo-arrow">{isActive ? "★" : "+"}</span>
                                <span className={`va-uc-pair-chip ${hasPartner ? "owned" : ""}`} style={{ borderColor: partner.color }}>
                                  <PixelIcon name={partner.icon} size={11} /> {upName(partner.id, partner.name)}
                                  {hasPartner ? " ✓" : ""}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <div style={{ display: "flex", justifyContent: "center", gap: 8, marginTop: 8 }}>
                <button
                  type="button"
                  className="btn-ghost-sm"
                  disabled={rerollsLeft <= 0}
                  onClick={() => {
                    const g = gRef.current;
                    if (!g || rerollsLeft <= 0) return;
                    const curIds = new Set(levelChoices.map((c) => c.id));
                    const fullPool = ARENA_UPGRADES.filter((u) => (g.upgrades[u.id] ?? 0) < u.maxStacks);
                    const fresh = fullPool.filter((u) => !curIds.has(u.id));
                    const src = fresh.length >= 3 ? fresh : fullPool;
                    const next = [...src].sort(() => Math.random() - 0.5).slice(0, 3);
                    if (next.length > 0) {
                      sfx.rotate();
                      setRerollsLeft((r) => Math.max(0, r - 1));
                      setLevelChoices(next);
                    }
                  }}
                >
                  {tb("arena.reroll", { count: rerollsLeft })}
                </button>
                <button type="button" className="btn-ghost-sm" onClick={openComboBook}>
                  {tb("arena.comboBookBtn")}
                </button>
              </div>
            </div>
          </div>
        )}
        {/* KOMBI-UEBERSICHT MODAL (gruppiert in Aktiv / Fehlt nur 1 Waffe / Alle) */}
        {comboBookOpen && !endOverlay && (() => {
          const activeList = WEAPON_EVOLUTIONS.filter(
            (ev) => (hud.upgrades[ev.pair[0]] ?? 0) > 0 && (hud.upgrades[ev.pair[1]] ?? 0) > 0,
          );
          const almostList = WEAPON_EVOLUTIONS.filter((ev) => {
            const a = (hud.upgrades[ev.pair[0]] ?? 0) > 0;
            const b = (hud.upgrades[ev.pair[1]] ?? 0) > 0;
            return (a && !b) || (!a && b);
          });
          const restList = WEAPON_EVOLUTIONS.filter(
            (ev) => (hud.upgrades[ev.pair[0]] ?? 0) === 0 && (hud.upgrades[ev.pair[1]] ?? 0) === 0,
          );
          const renderCard = (ev: (typeof WEAPON_EVOLUTIONS)[number], state: "active" | "almost" | "rest") => {
            const uA = UPGRADE_BY_ID[ev.pair[0]];
            const uB = UPGRADE_BY_ID[ev.pair[1]];
            const ownA = (hud.upgrades[uA.id] ?? 0) > 0;
            const ownB = (hud.upgrades[uB.id] ?? 0) > 0;
            return (
              <div
                key={ev.id}
                className={`va-cb-card is-${state}`}
                style={{ borderColor: state === "rest" ? "rgba(255,255,255,0.14)" : ev.color }}
              >
                <div className="va-cb-pair">
                  <span className={`va-uc-pair-chip ${ownA ? "owned" : ""}`} style={{ borderColor: uA.color }}>
                    <PixelIcon name={uA.icon} size={11} /> {upName(uA.id, uA.name)}
                    {ownA ? " ✓" : ""}
                  </span>
                  <span className="va-uc-pair-plus">+</span>
                  <span className={`va-uc-pair-chip ${ownB ? "owned" : ""}`} style={{ borderColor: uB.color }}>
                    <PixelIcon name={uB.icon} size={11} /> {upName(uB.id, uB.name)}
                    {ownB ? " ✓" : ""}
                  </span>
                </div>
                <div className="va-cb-name" style={{ color: ev.color }}>
                  {state === "active" ? "★ " : "→ "}
                  {tb(`evolutions.${ev.id}.name`, { defaultValue: ev.name })}
                </div>
                <div className="va-cb-desc">{tb(`evolutions.${ev.id}.desc`, { defaultValue: ev.desc })}</div>
              </div>
            );
          };
          return (
            <div className="va-upgrade-overlay" style={{ zIndex: 35 }} onClick={closeComboBook}>
              <div className="vs-levelup-panel va-cb-panel" onClick={(e) => e.stopPropagation()}>
                <div className="va-cb-header">
                  <div className="va-upgrade-title" style={{ margin: 0 }}>
                    <PixelIcon name="star" size={16} /> {tb("arena.comboBookTitle")}
                  </div>
                  <button type="button" className="btn-ghost-sm" onClick={closeComboBook}>
                    ✕ {tb("arena.comboClose")}
                  </button>
                </div>
                <div className="va-cb-scroll">
                  {activeList.length > 0 && (
                    <div className="va-cb-sec">
                      <div className="va-cb-sec-title is-active">{tb("arena.comboSecActive", { count: activeList.length })}</div>
                      <div className="va-cb-grid">{activeList.map((ev) => renderCard(ev, "active"))}</div>
                    </div>
                  )}
                  {almostList.length > 0 && (
                    <div className="va-cb-sec">
                      <div className="va-cb-sec-title is-almost">{tb("arena.comboSecAlmost", { count: almostList.length })}</div>
                      <div className="va-cb-grid">{almostList.map((ev) => renderCard(ev, "almost"))}</div>
                    </div>
                  )}
                  <div className="va-cb-sec">
                    <div className="va-cb-sec-title">{tb("arena.comboSecAll", { count: restList.length })}</div>
                    <div className="va-cb-grid">{restList.map((ev) => renderCard(ev, "rest"))}</div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
        {endOverlay && (
          <div className={`va-end-overlay ${endOverlay.won ? "win" : "lose"}`}>
            <div className={`vs-end-panel ${endOverlay.won ? "win" : "lose"}`}>
              <div className="vs-end-hero">
                {petImgRef.current && <img src={petImgRef.current.src} alt={petName} className="vs-end-pet" />}
                <span className="vs-end-badge">
                  <PixelIcon name={endOverlay.won ? "trophy" : "grave"} size={26} />
                </span>
              </div>
              <div className="vs-end-body">
                <div className="vs-end-title">
                  {endOverlay.won ? tb("end.win") : endless ? tb("endless.reached", { wave: endOverlay.wave ?? 1 }) : tb("end.lose")}
                </div>
                <div className="vs-end-sub">
                  <Trans
                    i18nKey={endOverlay.won ? "end.wonText" : endless ? "endless.overText" : "end.lostText"}
                    ns="boss"
                    values={{ pet: petName, boss: bossName }}
                    components={{ b: <strong /> }}
                  />
                </div>
                <div className="vs-end-stats">
                  <div className="vs-end-stat">
                    <PixelIcon name="clock" size={16} />
                    <strong>{Math.round(endOverlay.elapsedMs / 1000)}s</strong>
                    <span>{tb("end.time")}</span>
                  </div>
                  <div className="vs-end-stat">
                    <PixelIcon name="sword" size={16} />
                    <strong>{endOverlay.dmgDealt}</strong>
                    <span>{tb("end.damage")}</span>
                  </div>
                  <div className="vs-end-stat">
                    <PixelIcon name="target" size={16} />
                    <strong>{endOverlay.kills}</strong>
                    <span>{tb("end.minions")}</span>
                  </div>
                  <div className="vs-end-stat">
                    <PixelIcon name="arrowUp" size={16} />
                    <strong>{tb("end.levelValue", { level: endOverlay.levelReached })}</strong>
                    <span>{tb("end.level")}</span>
                  </div>
                </div>
                <button type="button" className="btn primary vs-end-btn" onClick={() => onFinishRef.current(endOverlay)}>
                  {endOverlay.won || endless ? tb("end.claim") : tb("end.next")}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      {!isMobile && (
        <>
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
              <span>{hud.dashReadyPct >= 100 ? tb("arena.dashDesktop") : tb("arena.dashPct", { pct: hud.dashReadyPct })}</span>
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
              <span>{hud.ultPct >= 100 ? tb("arena.ultDesktop") : tb("arena.ultPct", { pct: hud.ultPct })}</span>
            </button>
          </div>

          <div className="muted" style={{ fontSize: 11, textAlign: "center" }}>
            <Trans i18nKey="arena.controls" ns="boss" components={{ b: <strong /> }} />
          </div>
        </>
      )}
    </div>
  );
}

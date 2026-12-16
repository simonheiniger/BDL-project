import { useEffect, useRef, useState } from "react";
import { PixelIcon } from "./PixelIcons";
import { sfx } from "../sfx";

export type BossTheme = "slime" | "crystal" | "ice";

const THEME_META: Record<
  BossTheme,
  {
    dropLabel: string;
    waveLabel: string;
    color: string;
    glow: string;
  }
> = {
  slime: {
    dropLabel: "SCHLEIM-REGEN!",
    waveLabel: "SCHLEIM-WELLE!",
    color: "#4ade80",
    glow: "rgba(74, 222, 128, 0.55)",
  },
  crystal: {
    dropLabel: "KRISTALL-HAGEL!",
    waveLabel: "FELS-SCHOCKWELLE!",
    color: "#c084fc",
    glow: "rgba(192, 132, 252, 0.55)",
  },
  ice: {
    dropLabel: "EISZAPFEN-STURM!",
    waveLabel: "GLETSCHER-STOSS!",
    color: "#38bdf8",
    glow: "rgba(56, 189, 248, 0.6)",
  },
};

function BossProjectileSvg({ theme, isHeart }: { theme: BossTheme; isHeart?: boolean }) {
  if (isHeart) {
    return (
      <div className="proj-heart">
        <PixelIcon name="heart" size={22} />
      </div>
    );
  }
  if (theme === "slime") {
    return (
      <svg viewBox="0 0 12 14" width="24" height="28" style={{ imageRendering: "pixelated" }}>
        <rect x="5" y="1" width="2" height="2" fill="#86efac" />
        <rect x="4" y="3" width="4" height="2" fill="#4ade80" />
        <rect x="2" y="5" width="8" height="5" fill="#22c55e" />
        <rect x="3" y="10" width="6" height="2" fill="#16a34a" />
        <rect x="4" y="6" width="2" height="2" fill="#dcfce7" />
      </svg>
    );
  }
  if (theme === "crystal") {
    return (
      <svg viewBox="0 0 12 16" width="22" height="30" style={{ imageRendering: "pixelated" }}>
        <rect x="5" y="0" width="2" height="3" fill="#e9d5ff" />
        <rect x="3" y="3" width="6" height="4" fill="#c084fc" />
        <rect x="2" y="7" width="8" height="4" fill="#9333ea" />
        <rect x="4" y="11" width="4" height="3" fill="#7e22ce" />
        <rect x="5" y="14" width="2" height="2" fill="#581c87" />
        <rect x="4" y="4" width="2" height="4" fill="#f3e8ff" />
      </svg>
    );
  }
  // ice
  return (
    <svg viewBox="0 0 12 16" width="22" height="30" style={{ imageRendering: "pixelated" }}>
      <rect x="2" y="0" width="8" height="3" fill="#e0f2fe" />
      <rect x="3" y="3" width="6" height="4" fill="#38bdf8" />
      <rect x="4" y="7" width="4" height="4" fill="#0284c7" />
      <rect x="5" y="11" width="2" height="5" fill="#7dd3fc" />
      <rect x="3" y="1" width="2" height="4" fill="#ffffff" />
    </svg>
  );
}

type Drop = {
  id: number;
  x: number; // 8..92 %
  y: number; // -10..110 %
  speed: number; // % per sec
  isHeart?: boolean;
  consumed?: boolean;
};

/**
 * Modus A: Fallende Geschosse (Schleim-Regen / Kristall-Hagel / Eiszapfen-Sturm).
 * 4.2 Sekunden Live-Ausweichen mit Touch/Maus oder Pfeiltasten/A-D!
 */
export function FallingDodgeArena({
  theme,
  petImg,
  petName,
  agi,
  hasCloak,
  onDone,
}: {
  theme: BossTheme;
  petImg?: string;
  petName: string;
  agi: number;
  hasCloak: boolean;
  onDone: (dodgeScore: number, bonusPicked: boolean) => void;
}) {
  const DURATION_MS = 4200;
  const arenaRef = useRef<HTMLDivElement | null>(null);
  const petXRef = useRef(50);
  const targetXRef = useRef<number | null>(null);
  const keysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const dropsRef = useRef<Drop[]>([]);
  const hitsRef = useRef(0);
  const bonusRef = useRef(false);
  const invulnUntilRef = useRef(0);
  const finishedRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const [renderState, setRenderState] = useState<{
    petX: number;
    drops: Drop[];
    timeLeft: number;
    hits: number;
    hurtFlash: boolean;
    bonusGot: boolean;
  }>({
    petX: 50,
    drops: [],
    timeLeft: DURATION_MS,
    hits: 0,
    hurtFlash: false,
    bonusGot: false,
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
        keysRef.current.left = true;
        targetXRef.current = null;
      } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
        keysRef.current.right = true;
        targetXRef.current = null;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") keysRef.current.left = false;
      else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") keysRef.current.right = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    const start = performance.now();
    let last = start;
    let nextSpawn = start + 180;
    let heartSpawned = false;
    let idSeq = 1;
    let rafId = 0;

    const speedFactor = theme === "slime" ? 0.96 : theme === "crystal" ? 1.12 : 1.26;
    const spawnGap = theme === "slime" ? 340 : theme === "crystal" ? 280 : 230;
    const moveSpeed = 76 + Math.min(35, agi * 0.6) + (hasCloak ? 14 : 0);

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const elapsed = now - start;
      const timeLeft = Math.max(0, DURATION_MS - elapsed);

      // Pet bewegen (Tastatur oder Touch/Maus-Ziel)
      if (keysRef.current.left) petXRef.current = Math.max(10, petXRef.current - moveSpeed * dt);
      if (keysRef.current.right) petXRef.current = Math.min(90, petXRef.current + moveSpeed * dt);
      if (targetXRef.current !== null) {
        const diff = targetXRef.current - petXRef.current;
        const step = Math.sign(diff) * Math.min(Math.abs(diff), moveSpeed * 1.65 * dt);
        petXRef.current = Math.max(10, Math.min(90, petXRef.current + step));
      }

      // Geschosse spawnen (bis 600ms vor Ende) — bei Eis-Drache / Golem auch Doppel-Salven!
      if (now >= nextSpawn && timeLeft > 600) {
        nextSpawn = now + spawnGap;
        const x = 10 + Math.random() * 80;
        dropsRef.current.push({
          id: idSeq++,
          x,
          y: -8,
          speed: (66 + Math.random() * 28) * speedFactor,
        });
        if ((theme === "ice" && Math.random() < 0.45) || (theme === "crystal" && Math.random() < 0.25)) {
          const x2 = x > 50 ? 12 + Math.random() * 34 : 54 + Math.random() * 34;
          dropsRef.current.push({
            id: idSeq++,
            x: x2,
            y: -14,
            speed: (62 + Math.random() * 24) * speedFactor,
          });
        }
      }
      if (!heartSpawned && elapsed > 1400) {
        heartSpawned = true;
        dropsRef.current.push({
          id: idSeq++,
          x: 18 + Math.random() * 64,
          y: -8,
          speed: 54,
          isHeart: true,
        });
      }

      // Geschosse bewegen & Kollision pruefen
      const nextDrops: Drop[] = [];
      for (const d of dropsRef.current) {
        if (d.consumed) continue;
        d.y += d.speed * dt;
        // Pet steht bei y ~ 78..94, x ~ petX +/- 8
        const nearY = d.y >= 72 && d.y <= 94;
        const nearX = Math.abs(d.x - petXRef.current) < (d.isHeart ? 11 : 8.5);
        if (nearY && nearX) {
          if (d.isHeart) {
            d.consumed = true;
            bonusRef.current = true;
            sfx.coin();
            continue;
          } else if (now >= invulnUntilRef.current) {
            d.consumed = true;
            hitsRef.current += 1;
            invulnUntilRef.current = now + 450;
            sfx.miss();
            continue;
          }
        }
        if (d.y < 108) nextDrops.push(d);
      }
      dropsRef.current = nextDrops;

      setRenderState({
        petX: petXRef.current,
        drops: nextDrops.map((d) => ({ ...d })),
        timeLeft,
        hits: hitsRef.current,
        hurtFlash: now < invulnUntilRef.current,
        bonusGot: bonusRef.current,
      });

      if (timeLeft <= 0 && !finishedRef.current) {
        finishedRef.current = true;
        const score = hitsRef.current === 0 ? 100 : hitsRef.current === 1 ? 65 : hitsRef.current === 2 ? 35 : 10;
        if (score === 100) sfx.coin();
        window.setTimeout(() => onDoneRef.current(score, bonusRef.current), 280);
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [theme, agi, hasCloak]);

  function handlePointer(clientX: number) {
    const el = arenaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / rect.width) * 100;
    targetXRef.current = Math.max(10, Math.min(90, pct));
  }

  const meta = THEME_META[theme];

  return (
    <div className={`dodge-arena theme-${theme} stack`}>
      <div className="dodge-header">
        <span className="pill">{(renderState.timeLeft / 1000).toFixed(1)}s</span>
        <strong>{meta.dropLabel} — WEICH DEN GESCHOSSEN AUS!</strong>
        <span className={`dodge-status ${renderState.hits === 0 ? "dodged" : "hit"}`}>
          {renderState.hits === 0 ? "0 Treffer" : `${renderState.hits} Treffer`}
          {renderState.bonusGot ? " · +5 HP!" : ""}
        </span>
      </div>

      <div
        ref={arenaRef}
        className={`rain-arena theme-${theme}`}
        onPointerDown={(e) => handlePointer(e.clientX)}
        onPointerMove={(e) => {
          if (e.buttons > 0 || e.pointerType === "touch") handlePointer(e.clientX);
        }}
      >
        {renderState.drops.map((d) => (
          <div
            key={d.id}
            className="rain-drop"
            style={{ left: `${d.x}%`, top: `${d.y}%` }}
          >
            <BossProjectileSvg theme={theme} isHeart={d.isHeart} />
          </div>
        ))}

        <div
          className={`rain-pet ${renderState.hurtFlash ? "hurt" : ""}`}
          style={{ left: `${renderState.petX}%` }}
        >
          {petImg ? <img src={petImg} alt={petName} /> : <PixelIcon name="paw" size={32} />}
        </div>
      </div>

      <div className="muted" style={{ fontSize: 11, textAlign: "center" }}>
        Steuerung: Tippen / Ziehen in der Arena oder ← / → (A / D) · 0 Treffer = Konter-Schlag!
      </div>
    </div>
  );
}

/**
 * Modus B: Schockwellen-Sprung (Timing-Reaktions-Duell, 3 Wellen).
 * Tippe oder drücke Leertaste, wenn die Boss-Welle in der grünen Sprung-Zone ist!
 */
export function ShockwaveTimingArena({
  theme,
  petImg,
  petName,
  agi,
  hasCloak,
  onDone,
}: {
  theme: BossTheme;
  petImg?: string;
  petName: string;
  agi: number;
  hasCloak: boolean;
  onDone: (dodgeScore: number, bonusPicked: boolean) => void;
}) {
  const TOTAL_WAVES = 3;
  // Zielzone um Pet (x = 20%): knackige Timing-Zone, etwas breiter bei hoher AGI oder Schatten-Umhang
  const zoneHalf = 7.5 + Math.min(4, agi * 0.05) + (hasCloak ? 2.5 : 0);
  const zoneCenter = 20;
  const zoneMin = zoneCenter - zoneHalf;
  const zoneMax = zoneCenter + zoneHalf;

  const [waveIdx, setWaveIdx] = useState(0);
  const [waveX, setWaveX] = useState(96);
  const [jumping, setJumping] = useState(false);
  const [feedback, setFeedback] = useState<"perfect" | "miss" | null>(null);
  const [dodgedCount, setDodgedCount] = useState(0);

  const waveXRef = useRef(96);
  const resolvedRef = useRef(false);
  const dodgedRef = useRef(0);
  const bonusRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (waveIdx >= TOTAL_WAVES) return;
    resolvedRef.current = false;
    waveXRef.current = 98;
    setWaveX(98);
    setFeedback(null);

    // Unterschiedliche Tempi pro Welle (Welle 2 etwas langsamer als Finte, Welle 3 extra schnell!)
    const baseSpeed = theme === "slime" ? 74 : theme === "crystal" ? 86 : 96;
    const speed = waveIdx === 0 ? baseSpeed : waveIdx === 1 ? baseSpeed * 0.78 : baseSpeed * 1.22;
    let last = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!resolvedRef.current) {
        waveXRef.current -= speed * dt;
        setWaveX(waveXRef.current);
        if (waveXRef.current < zoneMin - 4) {
          resolvedRef.current = true;
          setFeedback("miss");
          sfx.miss();
          advance(waveIdx);
          return;
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [waveIdx, theme, zoneMin]);

  function advance(curIdx: number) {
    window.setTimeout(() => {
      if (curIdx + 1 >= TOTAL_WAVES) {
        const score = Math.round((dodgedRef.current / TOTAL_WAVES) * 100);
        if (score === 100) sfx.coin();
        onDoneRef.current(score, bonusRef.current);
      } else {
        setWaveIdx(curIdx + 1);
      }
    }, 420);
  }

  function triggerJump() {
    if (resolvedRef.current || waveIdx >= TOTAL_WAVES) return;
    resolvedRef.current = true;
    setJumping(true);
    window.setTimeout(() => setJumping(false), 320);

    const x = waveXRef.current;
    if (x >= zoneMin && x <= zoneMax) {
      dodgedRef.current += 1;
      setDodgedCount(dodgedRef.current);
      if (waveIdx === 1) bonusRef.current = true; // Perfekter 2. Sprung gibt +5 HP!
      setFeedback("perfect");
      sfx.coin();
    } else {
      setFeedback("miss");
      sfx.miss();
    }
    advance(waveIdx);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.key === "ArrowUp" || e.key === "w" || e.key === "W" || e.key === "Enter") {
        e.preventDefault();
        triggerJump();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const meta = THEME_META[theme];

  return (
    <div className={`dodge-arena theme-${theme} stack`}>
      <div className="dodge-header">
        <span className="pill">
          Welle {Math.min(waveIdx + 1, TOTAL_WAVES)} / {TOTAL_WAVES}
        </span>
        <strong>{meta.waveLabel} — IM GRÜNEN BEREICH SPRINGEN!</strong>
        <span className={`dodge-status ${feedback === "perfect" ? "dodged" : feedback === "miss" ? "hit" : ""}`}>
          {feedback === "perfect" ? "PERFEKT!" : feedback === "miss" ? "GETROFFEN!" : `${dodgedCount}/${TOTAL_WAVES}`}
        </span>
      </div>

      <div className={`timing-track theme-${theme}`} onPointerDown={triggerJump}>
        {/* Gruene Sprung-Zone */}
        <div
          className="timing-zone"
          style={{ left: `${zoneMin}%`, width: `${zoneMax - zoneMin}%` }}
        />

        {/* Pet links */}
        <div className={`timing-pet ${jumping ? "jumping" : ""}`} style={{ left: `${zoneCenter}%` }}>
          {petImg ? <img src={petImg} alt={petName} /> : <PixelIcon name="paw" size={32} />}
        </div>

        {/* Heranrasende Boss-Schockwelle */}
        <div
          className={`timing-wave theme-${theme}`}
          style={{ left: `${Math.max(4, waveX)}%` }}
        >
          <PixelIcon name={theme === "slime" ? "slime" : theme === "crystal" ? "golem" : "flame"} size={28} />
        </div>
      </div>

      <button type="button" className="btn-primary timing-jump-btn" onPointerDown={triggerJump}>
        <PixelIcon name="bolt" size={18} /> SPRINGEN / BLOCKEN! (Leertaste oder Tippen)
      </button>
    </div>
  );
}

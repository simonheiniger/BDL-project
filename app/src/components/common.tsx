import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { HOUSE_TIERS, STAT_NAMES, type Pet } from "../contracts";
import { xpToNext, MAX_LEVEL } from "../gamemath";
import { useMaxLevel, type PetView } from "../hooks";
import { PixelIcon, type PixelIconName } from "./PixelIcons";

const tierClass = (v: PetView) => (v.egg ? "tier-egg" : `tier-${String(v.attrs.Seltenheit ?? "Common").toLowerCase()}`);
/** Seltenheit fuer Anzeige; Eier sind noch geheim, verhungerte Pets haben keine Traits mehr */
const tierText = (v: PetView) => (v.egg ? "???" : v.dead ? "R.I.P." : String(v.attrs.Seltenheit));
const stageText = (v: PetView) => (v.dead ? "Geist" : String(v.attrs.Stufe));
const STAT_ICONS: readonly PixelIconName[] = ["sword", "bolt", "brain", "heart"];

/**
 * Sammelkarte: on-chain Pixel-Art (tokenURI) + Seltenheits-Rahmen + Holo-Glanz.
 */
export function NftCard({
  view,
  size = "md",
  awake = false,
  link = true,
  art,
  children,
}: {
  art?: React.ReactNode;
  view: PetView;
  size?: "sm" | "md" | "lg";
  awake?: boolean;
  link?: boolean;
  children?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  function onMove(e: React.PointerEvent) {
    const el = ref.current;
    if (!el || art) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    el.style.setProperty("--mx", `${x * 100}%`);
    el.style.setProperty("--my", `${y * 100}%`);
    el.style.setProperty("--rx", `${(0.5 - y) * 12}deg`);
    el.style.setProperty("--ry", `${(x - 0.5) * 12}deg`);
  }
  function onLeave() {
    ref.current?.style.setProperty("--rx", "0deg");
    ref.current?.style.setProperty("--ry", "0deg");
  }

  const artBlock = (
    <div className={`art ${awake ? "awake" : ""}`}>{art ?? <img src={view.image} alt={view.name} />}</div>
  );

  const lv = Number(view.pet.level);
  const milestoneCls =
    view.egg || view.dead ? "" : lv >= 50 ? "milestone-lv50" : lv >= 30 ? "milestone-lv30" : lv >= 15 ? "milestone-lv15" : "";

  const body = (
    <div ref={ref} className={`nft ${size} ${tierClass(view)} ${milestoneCls}`} onPointerMove={onMove} onPointerLeave={onLeave}>
      {link ? (
        <Link to={`/pet/${view.id}`} className="nft-link">
          {artBlock}
        </Link>
      ) : (
        artBlock
      )}
      <div className="nft-info">
        <div className="row between">
          {link ? (
            <Link to={`/pet/${view.id}`} className="nft-link grow" style={{ minWidth: 0 }}>
              <strong className="nft-name" style={{ display: "block" }}>
                {view.name}
              </strong>
            </Link>
          ) : (
            <strong className="nft-name">{view.name}</strong>
          )}
          <span className="lv">Lv {Number(view.pet.level)}</span>
        </div>
        {view.kind && view.kind !== view.name && <div className="xs muted nft-kind">{view.kind}</div>}
        <div className="row between small">
          <span className="tier-label">{tierText(view)}</span>
          <span className="muted xs">
            {stageText(view)}
            {!view.egg && ` · Gen ${Number(view.pet.generation)}`}
          </span>
        </div>
        {children}
      </div>
      <div className="holo" />
    </div>
  );

  return body;
}

export { SteckbriefCard, Traits } from "./Steckbrief";

export function StatBars({ stats, compare }: { stats: readonly number[]; compare?: readonly number[] }) {
  const max = Math.max(60, ...stats.map(Number));
  return (
    <div className="stats">
      {STAT_NAMES.map((n, i) => (
        <div key={n} className="stat">
          <span className="label row">
            <PixelIcon name={STAT_ICONS[i]} size={13} /> {n}
          </span>
          <div className={`bar stat-${i}`}>
            <div style={{ width: `${Math.min(100, (Number(stats[i]) / max) * 100)}%` }} />
          </div>
          <span className="val">
            {Number(stats[i])}
            {compare && Number(stats[i]) !== Number(compare[i]) && (
              <span className="up"> +{Number(stats[i]) - Number(compare[i])}</span>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

export function XpBar({ pet }: { pet: Pet }) {
  const { data: maxInfo } = useMaxLevel();
  const maxLv = maxInfo?.maxLevel ?? MAX_LEVEL;
  const level = Number(pet.level);
  if (level >= maxLv) {
    return (
      <div className="xp">
        <div className="xp-head small">
          <span className="pixel-font xs" style={{ color: "var(--accent)" }}>
            MAX LEVEL ({maxLv})
          </span>
        </div>
        <div className="bar">
          <div style={{ width: "100%" }} />
        </div>
      </div>
    );
  }
  const need = xpToNext(level);
  const pct = Math.min(100, Math.round((Number(pet.xp) / need) * 100));
  const next =
    level === 1
      ? "Schlüpft bei Lv 2"
      : level === 4
        ? "Erwachsen bei Lv 5"
        : level === 14
          ? "Held bei Lv 15"
          : level === 49
            ? "Mythisch bei Lv 50"
            : null;
  return (
    <div className="xp">
      <div className="xp-head xs">
        <span className="muted">
          XP {Number(pet.xp)} / {need} bis Lv {level + 1}
        </span>
        {next && <span className="evo">{next}</span>}
      </div>
      <div className="bar">
        <div style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export { PixelConfirm, StatusBanner, TxStatus } from "./Notifications";

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Zufriedenheit 0..100 (unter 50 gibt es weniger XP) */
export function MoodBar({ mood, compact = false }: { mood: number; compact?: boolean }) {
  const face = mood >= 75 ? "" : mood >= 50 ? "" : mood >= 25 ? "" : "";
  const cls = mood < 50 ? "low" : mood < 75 ? "mid" : "";
  return (
    <div>
      <div
        className={`stat ${compact ? "compact" : ""}`}
        title="Unter 50 Zufriedenheit gibt Pflege weniger XP. Bei 0 % hungert das Pet: pro Tag ein Level weniger, nach Level 1 verhungert es. Grössere Häuser halten dein Pet länger glücklich."
      >
        <span className="label">{compact ? face : `${face} Laune`}</span>
        <div className={`bar mood ${cls}`}>
          <div style={{ width: `${Math.max(0, Math.min(100, mood))}%` }} />
        </div>
        <span className={`val ${mood < 50 ? "warn-text" : ""}`}>{mood}%</span>
      </div>
      {!compact && mood === 0 && (
        <div className="xs warn-text" style={{ marginTop: 2 }}>
          Laune bei 0 % – dein Pet verliert jeden Tag ein Level und verhungert nach Level 1. Jetzt per NFC pflegen!
        </div>
      )}
      {!compact && mood > 0 && mood < 50 && (
        <div className="xs warn-text" style={{ marginTop: 2 }}>
          Laune unter 50 % – Pflege bringt gerade weniger XP. Jede Pflege per NFC hebt die Laune wieder um +25 %!
        </div>
      )}
    </div>
  );
}

export function SlotPips({ used, total }: { used: number; total: number }) {
  return (
    <span className="slot-pips" title={`${used} von ${total} Plätzen belegt`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`slot-pip ${i < used ? "filled" : "free"}`} />
      ))}
    </span>
  );
}

export function Tabs<T extends string>({
  items,
  active,
  onChange,
}: {
  items: { id: T; label: string; badge?: number | string }[];
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      {items.map((it) => (
        <button
          key={it.id}
          role="tab"
          aria-selected={active === it.id}
          className={`tab-btn ${active === it.id ? "active" : ""}`}
          onClick={() => onChange(it.id)}
        >
          <span>{it.label}</span>
          {it.badge !== undefined && it.badge !== 0 && <span className="nav-badge">{it.badge}</span>}
        </button>
      ))}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn ghost small" onClick={onClose} aria-label="Schliessen">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function PetMiniCard({
  view,
  selected,
  danger,
  disabled,
  subtitle,
  onClick,
}: {
  view: PetView;
  selected?: boolean;
  danger?: boolean;
  disabled?: boolean;
  subtitle?: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className={`pet-mini ${selected ? (danger ? "selected-danger" : "selected") : ""}`}
      disabled={disabled}
      onClick={onClick}
    >
      <img src={view.image} alt={view.name} />
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="nft-name">{view.name}</div>
        <div className="xs muted">
          Lv {Number(view.pet.level)} · {tierText(view)}
        </div>
        {subtitle && <div className="xs" style={{ color: "var(--accent2)" }}>{subtitle}</div>}
      </div>
      {selected && <span>{danger ? "" : ""}</span>}
    </button>
  );
}

export function PetSelect({
  pets,
  value,
  onChange,
  subtitleOf,
  align = "left",
}: {
  pets: PetView[];
  value: string;
  onChange: (id: string) => void;
  subtitleOf?: (v: PetView) => string | null;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = pets.find((p) => p.id.toString() === value) ?? pets[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!current) return null;

  return (
    <div ref={ref} className="retro-select">
      <button
        type="button"
        className="retro-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <div className="row" style={{ minWidth: 0 }}>
          <img src={current.image} alt={current.name} />
          <div style={{ minWidth: 0 }}>
            <div className="nft-name">{current.name}</div>
            <div className="xs muted">
              Lv {Number(current.pet.level)} · {tierText(current)}
            </div>
          </div>
        </div>
        <span className="caret">▼</span>
      </button>

      {open && (
        <div className={`retro-select-menu ${align === "right" ? "right" : ""}`} role="listbox">
          {pets.map((v) => {
            const idStr = v.id.toString();
            const active = idStr === current.id.toString();
            const sub = subtitleOf?.(v);
            return (
              <button
                key={idStr}
                type="button"
                role="option"
                aria-selected={active}
                className={`retro-select-option ${active ? "active" : ""}`}
                onClick={() => {
                  onChange(idStr);
                  setOpen(false);
                }}
              >
                <img src={v.image} alt={v.name} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row between" style={{ gap: 6 }}>
                    <strong className="nft-name">{v.name}</strong>
                    <span className={`lv ${tierClass(v)}`}>Lv {Number(v.pet.level)}</span>
                  </div>
                  <div className="row between xs muted" style={{ marginTop: 2 }}>
                    <span>
                      {tierText(v)} · {stageText(v)}
                    </span>
                    {sub && <span style={{ color: "var(--accent)", fontWeight: 600 }}>{sub}</span>}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function RetroSelect({
  options,
  value,
  onChange,
  align = "left",
}: {
  options: { value: string; label: string; hint?: string }[];
  value: string;
  onChange: (value: string) => void;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!current) return null;

  return (
    <div ref={ref} className="retro-select">
      <button
        type="button"
        className="retro-select-trigger"
        style={{ minWidth: 190 }}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <div style={{ minWidth: 0 }}>
          <strong className="small">{current.label}</strong>
          {current.hint && <span className="xs muted" style={{ marginLeft: 6 }}>{current.hint}</span>}
        </div>
        <span className="caret">▼</span>
      </button>

      {open && (
        <div className={`retro-select-menu ${align === "right" ? "right" : ""}`} role="listbox">
          {options.map((o) => {
            const active = o.value === current.value;
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={active}
                className={`retro-select-option ${active ? "active" : ""}`}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
              >
                <div className="grow">
                  <div className="small" style={{ fontWeight: 600 }}>{o.label}</div>
                  {o.hint && <div className="xs muted">{o.hint}</div>}
                </div>
                {active && <span style={{ color: "var(--accent)" }}>✓</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export const tierInfo = (tier: number) => HOUSE_TIERS[Math.min(tier, HOUSE_TIERS.length - 1)];

/** Sekunden lesbar formatieren (z.B. 125 -> "2m 05s", 42 -> "42s") */
export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m < 60) return `${m}m ${String(r).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

/**
 * Bild gross ansehen (Vollbild-Overlay). Ersetzt Links auf data:-URLs: die blockieren Browser beim Oeffnen in einem
 * neuen Tab, und in der Handy-App gaebe es gar keinen Tab. Klick/Esc schliesst.
 */
export function ImageViewer({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="image-viewer" role="dialog" aria-label={alt} onClick={onClose}>
      <img src={src} alt={alt} />
      <button className="btn ghost small image-viewer-close" onClick={onClose}>
        ✕ Schliessen
      </button>
    </div>
  );
}

/** Animierter Platzhalter beim Nachladen einer Lazy-Route */
export function PageSkeleton() {
  return (
    <div className="stack" aria-busy="true" aria-label="Seite wird geladen">
      <div className="card skel-hero">
        <div className="skel skel-title" />
        <div className="skel skel-line" style={{ width: "68%" }} />
      </div>
      <div className="cards">
        <PetCardSkeleton count={4} />
      </div>
    </div>
  );
}

/** Platzhalter-Karten fuer Pet-Gitter (Home, Marktplatz) */
export function PetCardSkeleton({ count = 4 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="nft md skel-card" aria-hidden="true">
          <div className="skel skel-art" />
          <div className="nft-info">
            <div className="row between">
              <div className="skel skel-line" style={{ width: "56%", height: 15 }} />
              <div className="skel skel-pill" />
            </div>
            <div className="skel skel-line" style={{ width: "42%", height: 11, marginTop: 6 }} />
            <div className="skel skel-line" style={{ width: "100%", height: 10, marginTop: 12 }} />
            <div className="skel skel-btn" />
          </div>
        </div>
      ))}
    </>
  );
}

/** Platzhalter-Zeilen fuer Listen (Ranking, Haeuser) */
export function RowSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="stack-sm" aria-busy="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skel-row" aria-hidden="true">
          <div className="skel skel-avatar" />
          <div className="grow stack-sm" style={{ gap: 6 }}>
            <div className="skel skel-line" style={{ width: `${45 + (i % 3) * 14}%`, height: 14 }} />
            <div className="skel skel-line" style={{ width: `${30 + (i % 2) * 18}%`, height: 11 }} />
          </div>
          <div className="skel skel-pill" style={{ width: 64, height: 22 }} />
        </div>
      ))}
    </div>
  );
}

import { useEffect, useState } from "react";
import type React from "react";
import { AsciiPixelSvg } from "./Steckbrief";
import { isNative, isWebCompanion } from "../native";
import type { TxPhase } from "../hooks";

export type NotifKind = "info" | "ok" | "warn" | "err" | "pending";
type SpriteKey = "ticket" | "nfc" | "care" | "outfit" | "shop" | "ok" | "pending" | "info" | "warn" | "err";

// ================================================================ 16-Bit Pixel-Art Embleme fuer alle Meldungen

const NOTIF_SPRITES: Record<SpriteKey, { pal: Record<string, string>; rows: readonly string[] }> = {
  ticket: {
    pal: {
      "#": "#141020",
      G: "#ffc83d",
      Y: "#fff6c7",
      D: "#c98d2c",
      P: "#ff7597",
      W: "#ffffff",
    },
    rows: [
      ".##########.",
      "#GYYYYYYYYG#",
      "#GY######YG#",
      "##Y#GPPG#Y##",
      ".#Y#PWWP#Y#.",
      ".#Y#PWWP#Y#.",
      "##Y#GPPG#Y##",
      "#GY######YG#",
      "#GDDDDDDDDG#",
      ".##########.",
    ],
  },
  nfc: {
    pal: {
      "#": "#141020",
      C: "#4cc9f0",
      L: "#b8f2ff",
      G: "#78e08f",
      D: "#1e4e68",
    },
    rows: [
      "...######...",
      "..#CCCCCC#..",
      ".#C######C#.",
      "#C#.####.#C#",
      "#C#.LLLL.#C#",
      "...#.##.#...",
      "....#GG#....",
      "...#GGGG#...",
      "...######...",
    ],
  },
  care: {
    pal: {
      "#": "#141020",
      P: "#ff7597",
      L: "#ffc2d4",
      D: "#c93b6b",
      G: "#ffc83d",
      W: "#ffffff",
    },
    rows: [
      ".........G..",
      ".###..###GW.",
      "#PLL##LLPG..",
      "#PLPPPPPP#..",
      "#PPPPPPPP#..",
      ".#PPPPPP#...",
      "..#PPPP#....",
      "...#DD#.....",
      "....##......",
    ],
  },
  outfit: {
    pal: { "#": "#0b0816", D: "#7d6fc4", L: "#c4b8ff", R: "#ff7597", G: "#ffc83d", W: "#ffffff" },
    rows: [
      "...######...",
      "...#DDLD#...",
      "...#DDLD#...",
      "...#DDLD#...",
      "...#RRRR#.G.",
      ".##########W",
      "#DDDDDDDDDD#",
      ".##########.",
    ],
  },
  shop: {
    pal: { "#": "#141020", G: "#ffc83d", Y: "#fff6c7", D: "#b9822f", B: "#7a4b2a" },
    rows: [
      "....####....",
      "...#B..B#...",
      ".##########.",
      "#GYYGGGGGGG#",
      "#GYGGGGGGDG#",
      "#GGGG##GGDG#",
      "#GGGGGGGGDG#",
      "#DDDDDDDDDD#",
      ".##########.",
    ],
  },
  ok: {
    pal: {
      "#": "#111a17",
      G: "#78e08f",
      L: "#c8ffd6",
      D: "#2f8f5b",
      W: "#ffffff",
      Y: "#ffc83d",
    },
    rows: [
      "..########..",
      ".#GLLLLLLG#.",
      "#GLGGGGWWGG#",
      "#GGGGGGWWGG#",
      "#GWWGGWWGDG#",
      "#GGWWWWGGDG#",
      "#GGGWWGGGDG#",
      ".#DDDDDDDD#.",
      "..########..",
    ],
  },
  pending: {
    pal: {
      "#": "#141020",
      G: "#f6c177",
      Y: "#fff2cc",
      B: "#2b2448",
      C: "#7fd4e6",
      L: "#d4f6ff",
    },
    rows: [
      ".##########.",
      ".#GGGGGGGG#.",
      "..#YCCCCY#..",
      "...#CLLC#...",
      "....#CC#....",
      "....#CC#....",
      "...#BBBB#...",
      "..#BBCCBB#..",
      ".#GGGGGGGG#.",
      ".##########.",
    ],
  },
  info: {
    pal: {
      "#": "#141829",
      C: "#4cc9f0",
      L: "#bdf0ff",
      D: "#246d8c",
      W: "#ffffff",
    },
    rows: [
      "..########..",
      ".#CLLLLLLC#.",
      "#CLCCCWWCDC#",
      "#CCCCCCCCDC#",
      "#CCCCWWCCDC#",
      "#CCCCWWCCDC#",
      "#CCCCWWCCDC#",
      ".#DDDDDDDD#.",
      "..########..",
    ],
  },
  warn: {
    pal: {
      "#": "#1c150c",
      G: "#ffc83d",
      Y: "#fff3bd",
      D: "#b8791a",
      K: "#1c150c",
    },
    rows: [
      "....####....",
      "...#GYYG#...",
      "...#GYYG#...",
      "..#GYKKYG#..",
      "..#GYKKYG#..",
      ".#GGYKKYGG#.",
      ".#GGGGGGGG#.",
      "#GGGKKKKGGG#",
      "#DDDDDDDDDD#",
      ".##########.",
    ],
  },
  err: {
    pal: {
      "#": "#1f0f18",
      R: "#ff5c8a",
      L: "#ffb3c9",
      D: "#a8244d",
      W: "#ffffff",
    },
    rows: [
      "..########..",
      ".#RLLLLLLR#.",
      "#RLRRRRRRDR#",
      "#RRWW..WWRR#",
      "#RRRWWWWWRR#",
      "#RRRWWWWWRR#",
      "#RRWW..WWRR#",
      ".#DDDDDDDD#.",
      "..########..",
    ],
  },
};

const CLOSE_X_ROWS = [
  "W.....W",
  "WW...WW",
  ".WW.WW.",
  "..WWW..",
  ".WW.WW.",
  "WW...WW",
  "W.....W",
] as const;

const LEADING_EMOJI_RE =
  /^(?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B50}\u{FE0F}\u{200D}]+\s*)+/u;

/** Erkennt anhand von Text + Typ das passende Pixel-Art-Emblem und die Retro-Kopfzeile */
function classifyMessage(kind: NotifKind, rawText: string | null): { sprite: SpriteKey; kicker: string } {
  const t = rawText ?? "";
  if (kind === "pending") return { sprite: "pending", kicker: "AKTION LÄUFT" };
  if (kind === "err") return { sprite: "err", kicker: "FEHLER" };

  if (/Gutschein|\+\s*\d+\s*XP|XP wurden gutgeschrieben/i.test(t) && kind === "ok") {
    return { sprite: "ticket", kicker: "★ BELOHNUNG ERHALTEN" };
  }
  if (/NFC|Chip|entsperrt/i.test(t)) {
    return {
      sprite: "nfc",
      kicker: kind === "ok" ? "★ NFC-SIGNAL AKTIV" : kind === "warn" ? "NFC-HINWEIS" : "NFC-STATUS",
    };
  }
  if (kind === "ok") {
    if (/Angezogen|Ausgezogen/i.test(t)) return { sprite: "outfit", kicker: "★ OUTFIT GEWECHSELT" };
    if (/gekauft|Kauf/i.test(t)) return { sprite: "shop", kicker: "★ KAUF ABGESCHLOSSEN" };
    if (/geschafft|\+XP|gepflegt|gefüttert|trainiert|gespielt/i.test(t)) {
      return { sprite: "care", kicker: "★ PFLEGE ERFOLGREICH" };
    }
    return { sprite: "ok", kicker: "★ BESTÄTIGT" };
  }
  if (kind === "warn") {
    if (/Pause|Cooldown|/i.test(t)) return { sprite: "warn", kicker: "RUHEPAUSE AKTIV" };
    return { sprite: "warn", kicker: "ACHTUNG" };
  }
  return { sprite: "info", kicker: "HINWEIS" };
}

/** Hebt "+25 XP" / "+XP" in reinen Text-Meldungen als goldene Pixel-Plakette hervor */
function formatNotifString(raw: string): React.ReactNode {
  const clean = raw.replace(LEADING_EMOJI_RE, "").replace(/\s*\s*$/, "");
  const parts = clean.split(/(\+\d+\s*XP|\+XP)/g);
  if (parts.length === 1) return clean;
  return parts.map((part, idx) =>
    /^\+(?:\d+\s*)?XP$/.test(part) ? (
      <span key={idx} className="pnotif-xp-pill">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function PixelNotifBox({
  kind,
  isToast = false,
  role,
  onClose,
  kicker: kickerOverride,
  actions,
  children,
}: {
  kind: NotifKind;
  isToast?: boolean;
  role?: "status" | "alert";
  onClose?: () => void;
  kicker?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const str = typeof children === "string" ? children : null;
  const classified = classifyMessage(kind, str);
  const sprite = classified.sprite;
  const kicker = kickerOverride ?? classified.kicker;
  const sp = NOTIF_SPRITES[sprite];

  return (
    <div
      className={`pnotif kind-${kind} ${isToast ? "is-toast" : ""} ${onClose ? "is-dismissible" : ""}`}
      role={role}
    >
      <div className={`pnotif-icon-well ${kind === "pending" ? "pulse" : ""}`}>
        <AsciiPixelSvg rows={sp.rows} palette={sp.pal} size={26} />
      </div>

      <div className="pnotif-content">
        <div className="pnotif-kicker">{kicker}</div>
        <div className="pnotif-body">{str !== null ? formatNotifString(str) : children}</div>
        {actions && <div className="pnotif-actions">{actions}</div>}
      </div>

      {onClose && (
        <button type="button" className="pnotif-close" onClick={onClose} aria-label="Schliessen" title="Schliessen">
          <AsciiPixelSvg rows={CLOSE_X_ROWS} palette={{ W: "currentColor" }} size={9} />
        </button>
      )}

      {kind === "pending" && (
        <div className="pnotif-progress" aria-hidden="true">
          <div className="pnotif-progress-bar" />
        </div>
      )}
    </div>
  );
}

/** Im Desktop-Browser signiert die Wallet-Erweiterung (MetaMask) selbst; Handy-App und iPhone-Companion laufen ueber den Relay. */
const WALLET_HINT = isNative || isWebCompanion() ? "" : " (ggf. in MetaMask bestätigen)";

/**
 * Transaktions-HUD (schwebt sticky oben im Viewport, damit Bestaetigungen auch unten im Shop / auf Safari & Android sofort sichtbar sind).
 */
export function TxStatus({
  pending,
  phase,
  error,
  success,
  cancel,
  clear,
}: {
  pending: string | null;
  phase?: TxPhase;
  error: string | null;
  success?: string | null;
  cancel?: () => void;
  clear?: () => void;
}) {
  const waitingWallet = !!pending && !isNative && !isWebCompanion() && (phase === "wallet" || phase === "switch");
  const [slowWallet, setSlowWallet] = useState(false);

  useEffect(() => {
    if (!waitingWallet) {
      setSlowWallet(false);
      return;
    }
    const t = setTimeout(() => setSlowWallet(true), 6000);
    return () => clearTimeout(t);
  }, [waitingWallet, pending, phase]);

  if (pending) {
    const text =
      phase === "switch"
        ? `${pending} … bitte in MetaMask bestätigen`
        : phase === "estimate"
          ? `${pending} … wird vorbereitet`
          : phase === "wallet"
            ? `${pending} … bitte in MetaMask bestätigen`
            : phase === "confirm"
              ? `${pending} … wird auf der Blockchain bestätigt`
              : `${pending} … bitte kurz warten${WALLET_HINT}`;
    return (
      <PixelNotifBox
        kind="pending"
        isToast
        role="status"
        actions={
          slowWallet && cancel ? (
            <button type="button" className="btn ghost small" onClick={cancel}>
              Abbrechen
            </button>
          ) : undefined
        }
      >
        {slowWallet ? (
          <div>
            <div>{text}</div>
            <div className="xs muted" style={{ marginTop: 4 }}>
              MetaMask öffnet sich nicht? Klicke oben rechts auf das MetaMask-Fuchs-Symbol (oft wartet dort noch eine
              offene Anfrage oder MetaMask ist gesperrt).
            </div>
          </div>
        ) : (
          text
        )}
      </PixelNotifBox>
    );
  }
  if (error) {
    return (
      <PixelNotifBox kind="err" isToast role="alert" onClose={clear}>
        {error}
      </PixelNotifBox>
    );
  }
  if (success) {
    return (
      <PixelNotifBox kind="ok" isToast role="status" onClose={clear}>
        {success}
      </PixelNotifBox>
    );
  }
  return null;
}

/**
 * Retro-Pixel-Dialogbox fuer Erfolge, Gutscheine, NFC-Scans, Hinweise, Warnungen & Fehler (Web, Safari & Android-App).
 */
export function StatusBanner({
  kind = "info",
  children,
  onClose,
}: {
  kind?: "info" | "ok" | "warn" | "err";
  children: React.ReactNode;
  onClose?: () => void;
}) {
  return (
    <PixelNotifBox kind={kind} role={kind === "err" ? "alert" : "status"} onClose={onClose}>
      {children}
    </PixelNotifBox>
  );
}

/**
 * Retro-Pixel-Rueckfrage vor folgenschweren Aktionen (z.B. Auszug aus dem Haus).
 */
export function PixelConfirm({
  title = "WIRKLICH?",
  children,
  confirmLabel,
  cancelLabel = "Abbrechen",
  onConfirm,
  onCancel,
  disabled,
}: {
  title?: string;
  children: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  disabled?: boolean;
}) {
  return (
    <PixelNotifBox
      kind="warn"
      kicker={title}
      role="alert"
      actions={
        <>
          <button className="btn danger small" disabled={disabled} onClick={onConfirm}>
            {confirmLabel}
          </button>
          <button className="btn ghost small" onClick={onCancel}>
            {cancelLabel}
          </button>
        </>
      }
    >
      {children}
    </PixelNotifBox>
  );
}

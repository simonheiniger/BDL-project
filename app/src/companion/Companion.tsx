import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Trans, useTranslation } from "react-i18next";
import i18n, { fmtDate } from "../i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useBalance, useChainId, usePublicClient } from "wagmi";
import { formatEther, type Address } from "viem";
import { ownedHouseIds, petIdsInHouse } from "../chainData";
import { privateKeyToAccount } from "viem/accounts";
import { ACTIONS, STAT_NAMES, useContracts } from "../contracts";
import { config } from "../wagmi";
import {
  friendlyError,
  loadHouse,
  loadPet,
  useCareMeta,
  useChainQuery,
  useMyPets,
  type HouseView,
  type PetView,
} from "../hooks";
import {
  Modal,
  MoodBar,
  SlotPips,
  StatusBanner,
  TxStatus,
  XpBar,
  formatDuration,
  short,
  tierInfo,
} from "../components/common";
import {
  caretakerAddress,
  caretakerKey,
  fingerprint,
  loadGrants,
  resetCaretakerKey,
  sendAsCaretaker,
  sendCare,
  sweepToOwner,
  type Grant,
} from "../caretaker";
import { keyAddress, listScans, loadScan, saveScan, scanExpiry, signScanWithKey, useScan } from "../scan";
import { claimPairCode, clearPhonePair, isPairId, phoneRegister, setPhonePair, usePair } from "../relay";
import { isNative, isWebCompanion, onOpenUrl } from "../native";
import { graveText } from "../graveTexts";
import { BattleArena } from "../components/BattleArena";
import { DuelPanel } from "../components/DuelPanel";
import { WeeklyChallenge } from "../components/WeeklyChallenge";
import { PixelIcon } from "../components/PixelIcons";
import { HatchModal } from "../components/Hatch";
import { LevelUpPopup } from "../components/LevelUpPopup";
import { SettingsModal } from "../components/SettingsModal";
import { CompanionShop } from "./CompanionShop";
import { MobileWardrobeModal } from "./MobileWardrobeModal";
import { getPlayerName } from "../playerNames";
import { getAudioSettings, isHapticsEnabled, sfx, subscribeAudioSettings } from "../sfx";
import {
  applyAlertMode,
  getAlertMode,
  getAlertZone,
  isIosDevice,
  isStandalonePwa,
  isWebPushSupported,
  refreshAlerts,
  subscribePlayerTopics,
  type AlertMode,
} from "./turnierPush";
import { fmtEth } from "../format";
import { InviteManager, InviteOnPhone } from "../components/InviteManager";
import { savedInvite } from "../invite";

/** Im Safari-Fenster (nicht vom Home-Bildschirm gestartet) */
const inSafariTab = () =>
  !(navigator as unknown as { standalone?: boolean }).standalone && !window.matchMedia("(display-mode: standalone)").matches;

/** iPhone: Hinweise fuer Home-Bildschirm und NFC (es gibt keine iOS-App, der Handy-Teil laeuft in Safari) */
function IosHints() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem("bdl.ios-hint") === "1";
    } catch {
      return false;
    }
  });
  const { t } = useTranslation(["companion", "common"]);
  if (!isWebCompanion() || hidden) return null;
  return (
    <section className="card subtle stack-sm">
      <strong className="small">{t("ios.title")}</strong>
      {inSafariTab() && (
        <div className="stack-sm">
          <p className="xs mb-0">
            <strong>{t("ios.setupTitle")}</strong>
          </p>
          <ol className="xs mb-0" style={{ paddingLeft: 18, margin: 0, display: "grid", gap: 3 }}>
            <li>
              <Trans t={t} i18nKey="ios.step1" components={{ b: <strong />, i: <em /> }} />
            </li>
            <li>
              <Trans t={t} i18nKey="ios.step2" components={{ b: <strong />, i: <em /> }} />
            </li>
            <li>
              <Trans t={t} i18nKey="ios.step3" components={{ b: <strong />, i: <em /> }} />
            </li>
          </ol>
        </div>
      )}
      <p className="xs mb-0">
        <Trans t={t} i18nKey="ios.nfc" components={{ b: <strong />, i: <em /> }} />
      </p>
      <p className="xs muted mb-0">{t("ios.dataLoss")}</p>
      <button
        type="button"
        className="btn ghost small"
        onClick={() => {
          setHidden(true);
          try {
            localStorage.setItem("bdl.ios-hint", "1");
          } catch {
            /* egal */
          }
        }}
      >
        {t("common:understood")}
      </button>
    </section>
  );
}

/**
 * Handy-Companion (Pocket-Tamagotchi) – Android-App (Capacitor) bzw. auf dem iPhone direkt in Safari:
 * Gruppiert Pets nach Häusern, zeigt XP, Laune, Cooldown & Tageslimit live an und
 * trennt Alltagspflege sauber von NFC-Scans und Handy-Einstellungen.
 */

const pairIdFrom = (text: string) => /(?:p=)?([0-9a-f]{32})/i.exec(text.trim())?.[1]?.toLowerCase() ?? null;
const SCAN_TTL_MIN = 15;

function haptic(ms = 14) {
  if (!isHapticsEnabled()) return;
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* nicht unterstuetzt */
  }
}

type TabId = "care" | "battle" | "shop" | "settings";

// Gemeinsam gewaehltes Pet fuer Pflege- und Kampf-Tab (bleibt beim Tab-Wechsel und App-Neustart erhalten)
const PET_KEY = "bdl.companion.pet";
const petListeners = new Set<() => void>();
let selectedPet = (() => {
  try {
    return localStorage.getItem(PET_KEY) ?? "";
  } catch {
    return "";
  }
})();

export function useSelectedPet(): [string, (id: string) => void] {
  const id = useSyncExternalStore(
    (cb) => {
      petListeners.add(cb);
      return () => petListeners.delete(cb);
    },
    () => selectedPet,
  );
  const set = useCallback((next: string) => {
    selectedPet = next;
    try {
      localStorage.setItem(PET_KEY, next);
    } catch {
      /* egal */
    }
    petListeners.forEach((l) => l());
  }, []);
  return [id, set];
}

function friendlyCaretakerError(e: unknown): string {
  const raw = e instanceof Error ? `${e.message}` : String(e);
  const t = i18n.getFixedT(null, "companion");
  if (/NotPetOwner/.test(raw)) return t("errors.grantExpired");
  if (/Cooldown/.test(raw)) return t("errors.cooldown");
  if (/DailyLimit/.test(raw)) return t("errors.dailyLimit");
  if (/insufficient funds|exceeds the balance/i.test(raw)) return t("errors.noFunds");
  return friendlyError(e);
}

type PetBundle = {
  view: PetView;
  houseId: bigint;
  mood: number;
};

/** Einzelne Tamagotchi-Hero-Buehne fuer das ausgewaehlte Pet */
function PocketPetStage({
  bundle,
  owner,
  house,
  targets,
  onPrev,
  onNext,
  petIndex = 0,
  petCount = 1,
  slideDir = null,
}: {
  bundle: PetBundle;
  owner: Address;
  house: HouseView | null;
  targets: { id: bigint; tier: number }[];
  onPrev?: () => void;
  onNext?: () => void;
  petIndex?: number;
  petCount?: number;
  slideDir?: "prev" | "next" | null;
}) {
  const { t } = useTranslation(["companion", "common"]);
  const { view, mood } = bundle;
  const houseId = house?.id ?? 0n;
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const scan = useScan(chainId, houseId);
  const scanKey = scan?.key ?? null;
  const { careInfo, cooldownSec } = useCareMeta(view.id, Number(view.pet.level), owner);
  const { data: revivePrice } = useChainQuery(
    ["revivePrice"],
    async (pc, c) =>
      ((await pc.readContract({ ...c.PetNFT, functionName: "revivePrice" }).catch(() => null)) as bigint | null),
    view.dead,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [awake, setAwake] = useState(false);
  const [floatPop, setFloatPop] = useState<string | null>(null);
  const [showMenu, setShowMenu] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const [hatchOpen, setHatchOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [dragX, setDragX] = useState(0);
  const touchRef = useRef<{ x: number; y: number; lock: "x" | "y" | null; dx: number } | null>(null);
  const swipedRef = useRef(false);
  const canSwitch = petCount > 1 && !!onPrev && !!onNext;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    setShowMenu(false);
    setConfirmOut(false);
    setReleaseOpen(false);
    setWardrobeOpen(false);
    setErr(null);
    setOk(null);
  }, [view.id]);

  useEffect(() => {
    if (!awake) return;
    const t = setTimeout(() => {
      setAwake(false);
      setFloatPop(null);
    }, 1800);
    return () => clearTimeout(t);
  }, [awake]);

  const housed = houseId > 0n;
  const minsLeft = scan ? Math.max(0, Math.ceil((scan.expiresAt - now) / 60000)) : 0;
  const scanPct = scan ? Math.max(4, Math.min(100, Math.round(((scan.expiresAt - now) / (SCAN_TTL_MIN * 60000)) * 100))) : 0;
  const cdLeft =
    cooldownSec !== undefined && cooldownSec > 0
      ? Math.max(0, Number(view.pet.lastAction) + cooldownSec - Math.floor(now / 1000))
      : 0;

  async function releasePet() {
    if (!c || !pc) return;
    setReleaseOpen(false);
    setShowMenu(false);
    setErr(null);
    setOk(null);
    setBusy(t("stage.releasing", { name: view.name }));
    try {
      const chain = config.chains.find((x) => x.id === chainId)!;
      await sendAsCaretaker({ pc, chain, target: c.PetNFT, functionName: "release", args: [view.id] });
      await qc.invalidateQueries();
      sfx.coin();
      haptic(20);
      setOk(t("stage.released", { name: view.name }));
    } catch (e) {
      sfx.miss();
      setErr(friendlyCaretakerError(e));
    } finally {
      setBusy(null);
    }
  }

  async function move(label: string, functionName: "moveIn" | "moveOut", args: bigint[]) {
    if (!c || !pc) return;
    setErr(null);
    setOk(null);
    setBusy(label);
    try {
      const chain = config.chains.find((x) => x.id === chainId)!;
      await sendAsCaretaker({ pc, chain, target: c.PetHouse, functionName, args });
      await qc.invalidateQueries();
      sfx.coin();
      haptic(18);
      setOk(t("stage.moveDone", { label }));
      setConfirmOut(false);
      setShowMenu(false);
    } catch (e) {
      setErr(friendlyCaretakerError(e));
    } finally {
      setBusy(null);
    }
  }

  async function care(action: number, label: string) {
    if (!c || !pc || !housed || !scanKey) return;
    setErr(null);
    setOk(null);
    setBusy(label);
    haptic(12);
    try {
      const h = await loadHouse(pc, c, houseId);
      if (!h) throw new Error(t("errors.houseNotFound"));
      const expiry = await scanExpiry(pc);
      const signature = await signScanWithKey(scanKey, {
        chainId,
        houses: c.PetHouse.address,
        houseId,
        petId: view.id,
        player: owner,
        nonce: h.nonce,
        expiry,
      });
      const chain = config.chains.find((x) => x.id === chainId)!;
      await sendCare({ pc, chain, pets: c.PetNFT, petId: view.id, action, expiry, signature });
      await qc.invalidateQueries();
      sfx.win();
      haptic(25);
      setAwake(true);
      setFloatPop(t("stage.carePop", { label }));
    } catch (e) {
      sfx.miss();
      setErr(friendlyCaretakerError(e));
    } finally {
      setBusy(null);
    }
  }

  const rarityCls = view.egg ? "common" : String(view.attrs.Seltenheit ?? "Common").toLowerCase();
  const stageBgCls = housed && house ? `tier-${house.tier}` : "homeless";

  const modalOpen = wardrobeOpen || hatchOpen || releaseOpen;

  function onStageTouchStart(e: React.TouchEvent<HTMLElement>) {
    if (!canSwitch || modalOpen || e.touches.length !== 1) return;
    swipedRef.current = false;
    const pt = e.touches[0];
    touchRef.current = { x: pt.clientX, y: pt.clientY, lock: null, dx: 0 };
  }

  function onStageTouchMove(e: React.TouchEvent<HTMLElement>) {
    if (modalOpen) return;
    const st = touchRef.current;
    if (!st || e.touches.length !== 1) return;
    const pt = e.touches[0];
    const dx = pt.clientX - st.x;
    const dy = pt.clientY - st.y;
    if (st.lock === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      st.lock = Math.abs(dx) > Math.abs(dy) * 1.15 ? "x" : "y";
    }
    if (st.lock === "x") {
      st.dx = dx;
      setDragX(Math.max(-88, Math.min(88, dx * 0.65)));
    }
  }

  function onStageTouchEnd() {
    const st = touchRef.current;
    touchRef.current = null;
    setDragX(0);
    if (!st || st.lock !== "x" || Math.abs(st.dx) < 42) return;
    swipedRef.current = true;
    setTimeout(() => {
      swipedRef.current = false;
    }, 300);
    if (st.dx < 0) onNext?.();
    else onPrev?.();
  }

  function onStageClickCapture(e: React.MouseEvent<HTMLElement>) {
    if (swipedRef.current) {
      e.preventDefault();
      e.stopPropagation();
      swipedRef.current = false;
    }
  }

  return (
    <div
      className={`gm-stage-wrap stack-sm ${view.dead ? "dead" : ""} ${canSwitch ? "swipeable" : ""}`}
      onTouchStart={onStageTouchStart}
      onTouchMove={onStageTouchMove}
      onTouchEnd={onStageTouchEnd}
      onTouchCancel={onStageTouchEnd}
      onClickCapture={onStageClickCapture}
    >
      {/* TAMAGOTCHI HERO-BUEHNE */}
      <section className={`gm-stage ${stageBgCls} ${scan ? "unlocked" : ""}`}>
        <div className="gm-stage-top">
          <div className="gm-stage-title">
            <strong className="pixel-font gm-pet-name">{view.name}</strong>
            {view.dead ? (
              <span className="badge danger row">
                <PixelIcon name="grave" size={11} /> {t("common:rip")}
              </span>
            ) : (
              <span className={`lv tier-${rarityCls}`}>{t("common:level", { level: Number(view.pet.level) })}</span>
            )}
          </div>

          <div className="row" style={{ gap: 6 }}>
            {housed && house ? (
              <span className={`badge ${scan ? "ok" : "danger"} row`} style={{ fontSize: "0.56rem" }}>
                <PixelIcon name={scan ? "unlock" : "lock"} size={11} />
                {scan ? t("stage.houseUnlocked", { id: house.id.toString(), mins: minsLeft }) : t("common:house", { id: house.id.toString() })}
              </span>
            ) : (
              <span className="badge danger" style={{ fontSize: "0.56rem" }}>
                {t("stage.noHouse")}
              </span>
            )}
            <button
              type="button"
              className="gm-more-btn"
              aria-label={t("stage.petOptions")}
              onClick={() => {
                sfx.tap();
                setShowMenu((v) => !v);
                setConfirmOut(false);
              }}
            >
              ⋯
            </button>
          </div>
        </div>

        {/* Optionales kleines Menue (Ausziehen & Freilassen) */}
        {showMenu && (
          <div className="gm-stage-menu">
            {housed && !view.dead && (
              !confirmOut ? (
                <button
                  type="button"
                  className="btn ghost small"
                  disabled={!!busy}
                  onClick={() => setConfirmOut(true)}
                >
                  {t("stage.moveOutOf", { id: houseId.toString() })}
                </button>
              ) : (
                <div className="row wrap" style={{ gap: 6 }}>
                  <span className="xs warn-text">{t("stage.confirmMoveOut")}</span>
                  <button
                    type="button"
                    className="btn danger small"
                    disabled={!!busy}
                    onClick={() => move(t("stage.moveOut"), "moveOut", [view.id])}
                  >
                    {t("common:yes")}
                  </button>
                  <button type="button" className="btn ghost small" onClick={() => setConfirmOut(false)}>
                    {t("common:no")}
                  </button>
                </div>
              )
            )}
            {!view.egg && !view.dead && (
              <button
                type="button"
                className="btn secondary small"
                disabled={!!busy}
                onClick={() => {
                  sfx.tap();
                  setShowMenu(false);
                  setWardrobeOpen(true);
                }}
              >
                <PixelIcon name="bag" size={13} /> {t("stage.dressUp")}
              </button>
            )}
            <button
              type="button"
              className="btn danger small"
              disabled={!!busy}
              onClick={() => {
                sfx.tap();
                setShowMenu(false);
                setReleaseOpen(true);
              }}
            >
              {t("stage.releasePet", { name: view.name })}
            </button>
          </div>
        )}

        {/* Restzeit-Leiste wenn Haus entsperrt */}
        {scan && (
          <div className="gm-scan-bar">
            <div style={{ width: `${scanPct}%` }} />
          </div>
        )}

        {/* ZENTRALES LEBENDIGES PET */}
        <div className="gm-hero-center">
          {canSwitch && (
            <button
              type="button"
              className="gm-stage-nav left"
              aria-label={t("stage.prevPet")}
              onClick={onPrev}
            >
              <PixelIcon name="arrowLeft" size={16} />
            </button>
          )}
          {floatPop && <div className="gm-float-pop">{floatPop}</div>}
          <div
            key={view.id.toString()}
            className={`gm-hero-slide ${slideDir && dragX === 0 ? `from-${slideDir}` : ""}`}
            style={dragX !== 0 ? { transform: `translateX(${dragX}px)`, transition: "none" } : undefined}
          >
            <div className={`gm-hero-avatar ${awake ? "awake" : ""}`}>
              <img src={view.image} alt={view.name} className="pixel" />
            </div>
            <div className="gm-hero-shadow" />
          </div>
          {canSwitch && (
            <button
              type="button"
              className="gm-stage-nav right"
              aria-label={t("stage.nextPet")}
              onClick={onNext}
            >
              <PixelIcon name="arrowRight" size={16} />
            </button>
          )}
        </div>

        {canSwitch && (
          <div className="gm-stage-pager" aria-hidden="true">
            {petCount <= 8 ? (
              Array.from({ length: petCount }, (_, idx) => (
                <span key={idx} className={`gm-stage-dot ${idx === petIndex ? "active" : ""}`} />
              ))
            ) : (
              <span className="gm-stage-count">
                {petIndex + 1} / {petCount}
              </span>
            )}
          </div>
        )}

        {/* XP, LAUNE & 4-STATS HUD */}
        {!view.dead ? (
          <div className="gm-stage-bars">
            <XpBar pet={view.pet} />
            {housed && <MoodBar mood={mood} compact />}
            {!view.egg && (
              <div className="gm-stat-strip">
                {STAT_NAMES.map((sn, i) => (
                  <div key={sn} className="gm-stat-chip">
                    <PixelIcon name={ACTIONS[i].icon} size={13} />
                    <span className="gm-stat-lbl">{sn}</span>
                    <strong>{Number(view.pet.stats[i])}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="xs muted" style={{ textAlign: "center" }}>
            {t("stage.ghost")}
            {view.attrs.Spezies ? ` · ${String(view.attrs.Spezies)}` : ""}
          </div>
        )}
      </section>

      {/* ZUSTANDS-HINWEISE & GAME-AKTIONEN */}
      {view.egg && (
        <div className="stack-sm">
          <div className="gm-info-pill">
            <PixelIcon name="egg" size={14} />
            <span>{t("stage.egg")}</span>
          </div>
          <button
            type="button"
            className="btn primary full"
            disabled={!!busy}
            onClick={() => {
              sfx.tap();
              haptic(14);
              setHatchOpen(true);
            }}
          >
            {t("stage.hatchNow")}
          </button>
          <HatchModal petId={hatchOpen ? view.id : null} mode="caretaker" onClose={() => setHatchOpen(false)} />
        </div>
      )}

      {view.dead && (
        <div className="card danger-zone mb-0 stack-sm">
          <strong className="small row">
            <PixelIcon name="candle" size={14} /> {t("stage.deadTitle", { name: view.name })}
          </strong>
          <p className="xs muted mb-0">{graveText(view.attrs.Spezies, view.name)}</p>
          <p className="xs muted mb-0">
            {revivePrice != null ? t("stage.revivable", { price: formatEther(revivePrice) }) : t("stage.releaseOnly")}
          </p>
          <button
            type="button"
            className="btn danger small full"
            disabled={!!busy}
            onClick={() => {
              sfx.tap();
              setReleaseOpen(true);
            }}
          >
            {t("stage.releasePet", { name: view.name })}
          </button>
        </div>
      )}

      <MobileWardrobeModal open={wardrobeOpen} pet={view} onClose={() => setWardrobeOpen(false)} />

      <Modal open={releaseOpen} title={t("stage.releaseTitle")} onClose={() => setReleaseOpen(false)}>
        <div className="stack">
          <p className="small mb-0">
            {view.dead
              ? t("stage.releaseConfirmDead", { name: view.name })
              : t("stage.releaseConfirmAlive", { name: view.name })}
          </p>
          <div className="row wrap">
            <button type="button" className="btn ghost" onClick={() => setReleaseOpen(false)}>
              {t("common:cancel")}
            </button>
            <button type="button" className="btn danger" disabled={!!busy} onClick={releasePet}>
              {t("stage.releaseYes")}
            </button>
          </div>
        </div>
      </Modal>

      {housed && !view.egg && !view.dead && mood < 50 && (
        <div className="gm-info-pill warn">
          <span>{t("stage.lowMood")}</span>
        </div>
      )}

      {housed && scanKey && !view.dead && cdLeft > 0 && (
        <div className="gm-info-pill">
          <span>
            <Trans t={t} i18nKey="stage.pause" values={{ time: formatDuration(cdLeft) }} components={{ b: <strong />, i: <em /> }} />
            {careInfo && careInfo.products > 0n ? t("stage.pauseQuarter") : ""}
          </span>
        </div>
      )}

      {/* 2x2 FETTE 3D GAME-ACTION-BUTTONS (auch gesperrt als Tages-Uebersicht sichtbar) */}
      {housed && !view.egg && !view.dead && (
        <div className={`gm-action-grid ${!scanKey ? "locked" : ""}`}>
          {ACTIONS.map((a, i) => {
            const doneToday = careInfo ? (careInfo.done[i] ?? 0) >= careInfo.maxPerDay : false;
            const disabled = !scanKey || !!busy || doneToday;
            const label = t(`common:actions.${a.key}`);
            return (
              <button
                key={a.key}
                type="button"
                className={`gm-action-btn ${doneToday ? "done" : ""} ${!scanKey && !doneToday ? "locked" : ""}`}
                disabled={disabled}
                onClick={() => care(i, label)}
              >
                <div className="gm-action-icon">
                  <PixelIcon name={a.icon} size={22} />
                </div>
                <div className="gm-action-meta">
                  <strong className="pixel-font">{label}</strong>
                  <span className="xs muted">
                    {doneToday ? t("stage.done") : t("stage.actionMeta", { stat: a.stat, focus: Number(view.pet.focus[i]) })}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* ANKLEIDE-BUTTON GUT SICHTBAR IM DAUMENBEREICH */}
      {!view.egg && !view.dead && (() => {
        const eq = Number(view.pet.equipped);
        const worn = view.worn;
        const wornCount =
          [0, 8, 16, 24].filter((s) => ((eq >> s) & 0xff) > 0).length +
          [0, 8, 16].filter((s) => ((worn >> s) & 0xff) > 0).length;
        return (
          <button
            type="button"
            className="gm-wardrobe-cta"
            disabled={!!busy}
            onClick={() => {
              sfx.tap();
              haptic(12);
              setWardrobeOpen(true);
            }}
          >
            <span className="gm-wardrobe-cta-icon">
              <PixelIcon name="bag" size={20} />
            </span>
            <span className="gm-wardrobe-cta-txt">
              <strong className="pixel-font">{t("stage.dressUp")}</strong>
              <span className="xs muted">{t("stage.dressUpSub", { count: wornCount })}</span>
            </span>
            <span className="gm-wardrobe-cta-pill">
              <PixelIcon name="arrowRight" size={14} />
            </span>
          </button>
        );
      })()}

      {/* KOMPAKTER NFC-SCAN-BANNER WENN HAUS GESPERRT */}
      {housed && !scanKey && !view.egg && !view.dead && (
        <div className="gm-nfc-lock">
          <div className="gm-nfc-pulse">
            <PixelIcon name="nfc" size={22} />
          </div>
          <div className="grow">
            <strong className="pixel-font small" style={{ display: "block", color: "var(--accent)" }}>
              {t("stage.unlockHouse", { id: houseId.toString() })}
            </strong>
            <span className="xs muted">{t("stage.unlockHint")}</span>
          </div>
        </div>
      )}

      {/* OHNE HAUS -> EINZIEHEN */}
      {!housed && !view.dead && (
        <div className="stack-sm">
          {targets.length > 0 ? (
            targets.map((target) => (
              <button
                key={target.id.toString()}
                type="button"
                className="btn primary full"
                disabled={!!busy}
                onClick={() => move(t("stage.moveInto", { id: target.id.toString() }), "moveIn", [view.id, target.id])}
              >
                {t("stage.moveIntoTier", { tier: tierInfo(target.tier).name, id: target.id.toString() })}
              </button>
            ))
          ) : (
            <div className="gm-nfc-lock">
              <div className="gm-nfc-pulse">
                <PixelIcon name="house" size={20} />
              </div>
              <span className="xs muted">{t("stage.moveInHint")}</span>
            </div>
          )}
        </div>
      )}

      {busy && <TxStatus pending={busy} error={null} />}
      {ok && (
        <StatusBanner kind="ok" onClose={() => setOk(null)}>
          {ok}
        </StatusBanner>
      )}
      {err && (
        <StatusBanner kind="err" onClose={() => setErr(null)}>
          {err}
        </StatusBanner>
      )}
    </div>
  );
}

/** Alle Pets eines freigegebenen Kontos, sauber nach Haeusern gruppiert */
const ALERT_MODES: AlertMode[] = ["all", "near", "off"];

/** Turnier- & Duell-Benachrichtigungen (Android Native Push + iOS Home-Screen PWA / Web Push) */
function TurnierAlarmCard({ owners }: { owners: string[] }) {
  const { t } = useTranslation(["companion", "common"]);
  const [mode, setMode] = useState<AlertMode>(getAlertMode);
  const [zone, setZone] = useState<string | null>(getAlertZone);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  const iosNeedsInstall = !isNative && isIosDevice() && !isStandalonePwa();
  const webUnsupported = !isNative && !iosNeedsInstall && !isWebPushSupported();

  async function choose(next: AlertMode) {
    setBusy(true);
    setMsg(null);
    try {
      const z = await applyAlertMode(next);
      setMode(next);
      setZone(z);
      if (next !== "off" && owners.length > 0) {
        subscribePlayerTopics(owners);
      }
      if (next === "off") setMsg({ kind: "ok", text: t("alerts.turnedOff") });
      else if (!z && next === "near") setMsg({ kind: "warn", text: t("alerts.noLocation") });
      else setMsg({ kind: "ok", text: next === "all" ? t("alerts.onAll") : t("alerts.onNear", { zone: z }) });
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h3>{t("alerts.title")}</h3>
      {iosNeedsInstall ? (
        <StatusBanner kind="info">
          <div className="stack-sm">
            <strong>{t("alerts.iosTitle")}</strong>
            <ol className="xs mb-0" style={{ paddingLeft: 18, margin: 0, display: "grid", gap: 3 }}>
              <li>
                <Trans t={t} i18nKey="ios.step1" components={{ b: <strong />, i: <em /> }} />
              </li>
              <li>
                <Trans t={t} i18nKey="alerts.iosStep2" components={{ b: <strong />, i: <em /> }} />
              </li>
              <li>
                <Trans t={t} i18nKey="alerts.iosStep3" components={{ b: <strong />, i: <em /> }} />
              </li>
            </ol>
          </div>
        </StatusBanner>
      ) : webUnsupported ? (
        <p className="xs muted mb-0">{t("alerts.unsupported")}</p>
      ) : (
        <>
          <div className="row wrap">
            {ALERT_MODES.map((m) => (
              <button
                key={m}
                className={`btn small ${mode === m ? "" : "ghost"}`}
                disabled={busy}
                onClick={() => choose(m)}
              >
                {t(`alerts.${m}`)}
              </button>
            ))}
          </div>
          <p className="xs muted mt-1 mb-0">
            {t("alerts.explain")}
            {zone ? t("alerts.explainZone", { zone }) : ""}
          </p>
        </>
      )}
      {msg && (
        <div className="mt-1">
          <StatusBanner kind={msg.kind} onClose={() => setMsg(null)}>
            {msg.text}
          </StatusBanner>
        </div>
      )}
    </section>
  );
}

function OwnerCareView({ owner, scanTick }: { owner: Address; scanTick: number }) {
  const { t } = useTranslation(["companion", "common"]);
  const chainId = useChainId();
  const { data: ids } = useMyPets(owner);
  void scanTick;
  const activeScanKey = listScans(chainId)
    .map((s) => s.houseId.toString())
    .sort()
    .join(",");

  const { data: grouped, isLoading } = useChainQuery(
    ["companionGrouped", owner, ids?.join(","), activeScanKey],
    async (pc, c) => {
      const bundles = (
        await Promise.all(
          ids!.map(async (pid): Promise<PetBundle | null> => {
            const [view, houseId, mood] = await Promise.all([
              loadPet(pc, c, pid),
              pc.readContract({ ...c.PetHouse, functionName: "houseOf", args: [pid] }) as Promise<bigint>,
              pc.readContract({ ...c.PetHouse, functionName: "moodOf", args: [pid] }) as Promise<bigint>,
            ]);
            return view ? { view, houseId, mood: Number(mood) } : null;
          }),
        )
      ).filter((b): b is PetBundle => b !== null);

      const houseIds = [...new Set(bundles.filter((b) => b.houseId > 0n).map((b) => b.houseId))];
      const houses = (await Promise.all(houseIds.map((hid) => loadHouse(pc, c, hid))))
        .filter((h): h is HouseView => !!h)
        // Entsperrte (gerade gescannte) Haeuser immer ganz nach oben -> kein Scrollen noetig!
        .sort((a, b) => {
          const sa = loadScan(chainId, a.id) ? 1 : 0;
          const sb = loadScan(chainId, b.id) ? 1 : 0;
          return sb - sa || Number(a.id - b.id);
        });

      // Gescannte eigene Haeuser mit freiem Platz (fuer obdachlose Pets) + fremde Haeuser (fuer NFC-Playdates)
      const targets: { id: bigint; tier: number }[] = [];
      const playdateHosts: { house: HouseView; key: `0x${string}`; hostPet: PetView }[] = [];
      for (const s of listScans(chainId)) {
        const h = await loadHouse(pc, c, s.houseId);
        if (!h) continue;
        if (h.owner.toLowerCase() === owner.toLowerCase()) {
          if (h.occupants < tierInfo(h.tier).capacity) targets.push({ id: h.id, tier: h.tier });
        } else {
          // Fremdes Haus: erstes lebendes Gastgeber-Pet finden
          for (const cid of await petIdsInHouse(pc, c, h.id)) {
            const hv = await loadPet(pc, c, cid);
            if (hv && !hv.egg && !hv.dead) {
              playdateHosts.push({ house: h, key: s.key, hostPet: hv });
              break;
            }
          }
        }
      }

      const homeless = bundles.filter((b) => b.houseId === 0n);
      return { houses, bundles, homeless, targets, playdateHosts };
    },
    !!ids,
    {
      staleTime: 30_000,
      persistKey: `companionGrouped:${owner.toLowerCase()}`,
    },
  );

  const c = useContracts();
  const pc = usePublicClient();
  const qc = useQueryClient();
  const [pdBusy, setPdBusy] = useState<string | null>(null);
  const [pdMsg, setPdMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [selectedPetId, setSelectedPetId] = useSelectedPet();
  const [slideDir, setSlideDir] = useState<"prev" | "next" | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = stripRef.current?.querySelector<HTMLElement>(".gm-pet-pill.active");
    el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [selectedPetId]);

  if (isLoading || !grouped) return <p className="muted small">{t("common:loadingPets")}</p>;

  if (grouped.bundles.length === 0) {
    return (
      <section className="card highlight" style={{ textAlign: "center" }}>
        <div style={{ fontSize: "2.2rem" }}></div>
        <h3>{t("care.noPetsTitle")}</h3>
        <p className="small muted mb-0">{t("care.noPetsText")}</p>
      </section>
    );
  }

  const living = grouped.bundles.filter((b) => !b.view.egg && !b.view.dead);

  async function doPlaydate(visitorPet: PetView, host: { house: HouseView; key: `0x${string}`; hostPet: PetView }) {
    if (!c?.PetProgression || !pc) {
      setPdMsg({ kind: "err", text: t("errors.noProgression") });
      return;
    }
    setPdMsg(null);
    setPdBusy(t("care.playdateBusy", { name: host.hostPet.name }));
    try {
      const block = await pc.getBlock();
      const day = block.timestamp / 86400n;
      const expiry = block.timestamp + 1800n;
      const sig = await privateKeyToAccount(host.key).signTypedData({
        domain: { name: "BDL Pet Games", version: "1", chainId, verifyingContract: c.PetProgression.address },
        types: {
          Playdate: [
            { name: "visitor", type: "address" },
            { name: "visitorPetId", type: "uint256" },
            { name: "hostHouseId", type: "uint256" },
            { name: "day", type: "uint256" },
            { name: "expiry", type: "uint256" },
          ],
        },
        primaryType: "Playdate",
        message: {
          visitor: owner,
          visitorPetId: visitorPet.id,
          hostHouseId: host.house.id,
          day,
          expiry,
        },
      });
      const chain = config.chains.find((x) => x.id === chainId)!;
      await sendAsCaretaker({
        pc,
        chain,
        target: c.PetProgression,
        functionName: "playdate",
        args: [visitorPet.id, host.hostPet.id, host.house.id, expiry, sig],
      });
      await qc.invalidateQueries();
      setPdMsg({
        kind: "ok",
        text: t("care.playdateDone", { visitor: visitorPet.name, host: host.hostPet.name }),
      });
    } catch (e) {
      setPdMsg({ kind: "err", text: friendlyCaretakerError(e) });
    } finally {
      setPdBusy(null);
    }
  }

  // Alle Pets sortiert: entsperrte lebende Pets zuerst, dann andere lebende, dann Eier/Geister
  const orderedBundles = [...grouped.bundles].sort((a, b) => {
    const ua = a.houseId > 0n && loadScan(chainId, a.houseId) ? 1 : 0;
    const ub = b.houseId > 0n && loadScan(chainId, b.houseId) ? 1 : 0;
    if (ua !== ub) return ub - ua;
    const la = !a.view.dead && !a.view.egg ? 1 : 0;
    const lb = !b.view.dead && !b.view.egg ? 1 : 0;
    if (la !== lb) return lb - la;
    return Number(b.view.pet.level - a.view.pet.level);
  });

  const activeIdx = Math.max(
    0,
    orderedBundles.findIndex((b) => b.view.id.toString() === selectedPetId),
  );
  const activeBundle = orderedBundles[activeIdx] ?? null;
  const activeHouse = activeBundle
    ? grouped.houses.find((h) => h.id === activeBundle.houseId) ?? null
    : null;

  function switchPet(delta: -1 | 1) {
    if (orderedBundles.length <= 1) return;
    const nextIdx = (activeIdx + delta + orderedBundles.length) % orderedBundles.length;
    const nextPet = orderedBundles[nextIdx];
    if (!nextPet) return;
    sfx.tap();
    haptic(10);
    setSlideDir(delta > 0 ? "next" : "prev");
    setSelectedPetId(nextPet.view.id.toString());
  }

  return (
    <div className="gm-care-view stack-sm">
      {grouped.playdateHosts.length > 0 && living.length > 0 && (
        <section className="card highlight stack-sm mb-0">
          <div className="row between">
            <strong className="pixel-font small">{t("care.playdateTitle")}</strong>
            <span className="badge ok">{t("care.playdateBadge")}</span>
          </div>
          {pdBusy && <TxStatus pending={pdBusy} error={null} />}
          {pdMsg && (
            <StatusBanner kind={pdMsg.kind} onClose={() => setPdMsg(null)}>
              {pdMsg.text}
            </StatusBanner>
          )}
          {grouped.playdateHosts.map((host) => (
            <div key={host.house.id.toString()} className="card subtle mb-0 stack-sm">
              <div className="row">
                <img src={host.hostPet.image} alt={host.hostPet.name} width={44} height={44} className="pixel" />
                <div className="grow">
                  <strong className="small">
                    {t("care.playdateVisit", { id: host.house.id.toString(), name: host.hostPet.name })}
                  </strong>
                  <div className="xs muted">{t("care.playdateHint")}</div>
                </div>
              </div>
              <button
                type="button"
                className="btn primary full small"
                disabled={!!pdBusy}
                onClick={() => doPlaydate(living[0].view, host)}
              >
                {t("care.playdateStart", { name: living[0].view.name })}
              </button>
            </div>
          ))}
        </section>
      )}

      {/* HORIZONTALER PET-SWITCHER (kein endloses Scrollen!) */}
      {orderedBundles.length > 1 && (
        <div ref={stripRef} className="gm-pet-strip" role="tablist" aria-label={t("care.choosePet")}>
          {orderedBundles.map((b, idx) => {
            const isSel = activeBundle?.view.id === b.view.id;
            const unlocked = b.houseId > 0n && !!loadScan(chainId, b.houseId);
            const dotCls = b.view.dead || b.view.egg
              ? "off"
              : unlocked
                ? "ok"
                : b.mood < 50
                  ? "warn"
                  : "lock";
            return (
              <button
                key={b.view.id.toString()}
                type="button"
                role="tab"
                aria-selected={isSel}
                className={`gm-pet-pill ${isSel ? "active" : ""}`}
                onClick={() => {
                  sfx.tap();
                  haptic(10);
                  setSlideDir(idx === activeIdx ? null : idx > activeIdx ? "next" : "prev");
                  setSelectedPetId(b.view.id.toString());
                }}
              >
                <span className={`gm-status-dot ${dotCls}`} />
                <img src={b.view.image} alt={b.view.name} className="pixel" width={26} height={26} />
                <div className="gm-pet-pill-txt">
                  <strong>{b.view.name}</strong>
                  <span>{b.view.dead ? t("common:rip") : t("common:level", { level: Number(b.view.pet.level) })}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* AKTIVES PET GROSS AUF DER TAMAGOTCHI-BUEHNE */}
      {activeBundle && (
        <PocketPetStage
          bundle={activeBundle}
          owner={owner}
          house={activeHouse}
          targets={activeHouse ? [] : grouped.targets}
          onPrev={orderedBundles.length > 1 ? () => switchPet(-1) : undefined}
          onNext={orderedBundles.length > 1 ? () => switchPet(1) : undefined}
          petIndex={activeIdx}
          petCount={orderedBundles.length}
          slideDir={slideDir}
        />
      )}
    </div>
  );
}

/** KI-Taktikkampf-Tab fuer die Handy-App (Caretaker zahlt kleine Kampf-Gebuehr direkt aus Pflege-Guthaben) */
function OwnerBattleView({ owner }: { owner: Address }) {
  const { t } = useTranslation(["companion", "common"]);
  const { data: ids } = useMyPets(owner);
  const { data: pets } = useChainQuery<PetView[]>(
    ["companionBattlePets", owner, ids?.join(",")],
    async (pc, ct) =>
      (await Promise.all(ids!.map((id) => loadPet(pc, ct, id)))).filter((v): v is PetView => !!v && !v.egg && !v.dead),
    !!ids,
    {
      staleTime: 30_000,
      persistKey: `companionBattlePets:${owner.toLowerCase()}`,
    },
  );
  const [selectedId, setSelectedId] = useSelectedPet();
  const [subTab, setSubTab] = useState<"duels" | "bosses" | "weekly">("duels");
  const active = pets?.find((p) => p.id.toString() === selectedId) ?? pets?.[0] ?? null;

  if (!pets) return <p className="muted small">{t("common:loadingPets")}</p>;
  if (!active) return <p className="muted small">{t("battle.noFighter")}</p>;

  return (
    <div className="stack-sm gm-battle-shell">
      {/* Sauberer Modus-Umschalter: 1v1-Duelle & PvE-Bosse */}
      <div className="arena-tabs arena-tabs-3 arena-tabs-stacked" role="tablist" aria-label={t("battle.mode")}>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "duels"}
          className={`arena-tab ${subTab === "duels" ? "active" : ""}`}
          onClick={() => {
            sfx.tap();
            haptic(10);
            setSubTab("duels");
          }}
        >
          <PixelIcon name="duel" size={16} />
          <span>{t("battle.duels")}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "bosses"}
          className={`arena-tab ${subTab === "bosses" ? "active" : ""}`}
          onClick={() => {
            sfx.tap();
            haptic(10);
            setSubTab("bosses");
          }}
        >
          <PixelIcon name="sword" size={16} />
          <span>{t("battle.bosses")}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "weekly"}
          className={`arena-tab ${subTab === "weekly" ? "active" : ""}`}
          onClick={() => {
            sfx.tap();
            haptic(10);
            setSubTab("weekly");
          }}
        >
          <PixelIcon name="trophy" size={16} />
          <span>{t("battle.weekly")}</span>
        </button>
      </div>

      {subTab !== "duels" && pets.length > 1 && (
        <div className="gm-pet-strip" role="tablist" aria-label={t("battle.chooseFighter")}>
          {pets.map((p) => (
            <button
              key={p.id.toString()}
              type="button"
              role="tab"
              aria-selected={p.id === active.id}
              className={`gm-pet-pill ${p.id === active.id ? "active" : ""}`}
              onClick={() => {
                sfx.tap();
                haptic(10);
                setSelectedId(p.id.toString());
              }}
            >
              <img src={p.image} alt={p.name} className="pixel" width={24} height={24} />
              <div className="gm-pet-pill-txt">
                <strong>{p.name}</strong>
                <span>{t("common:level", { level: Number(p.pet.level) })}</span>
              </div>
            </button>
          ))}
        </div>
      )}
      {subTab === "weekly" ? (
        <WeeklyChallenge owner={owner} pet={active} pets={pets} mode="caretaker" />
      ) : subTab === "bosses" ? (
        <div className="stack-sm">
          <BattleArena pet={active} owner={owner} mode="caretaker" />
        </div>
      ) : (
        <div className="stack-sm">
          <DuelPanel pet={active} pets={pets} onSelectPet={setSelectedId} owner={owner} mode="caretaker" />
        </div>
      )}
    </div>
  );
}

/** Liste aller eigenen Haeuser fuer den NFC-Tab (inkl. Entsperrt-Status) */
function NfcHousesList({ owners, scanTick }: { owners: Address[]; scanTick: number }) {
  const { t } = useTranslation(["companion", "common"]);
  const chainId = useChainId();
  const { data: houses } = useChainQuery(
    ["companionAllHouses", owners.join(","), scanTick],
    async (pc, c) => {
      const seen = new Set<string>();
      const out: HouseView[] = [];
      for (const owner of owners) {
        for (const hid of await ownedHouseIds(pc, c, owner)) {
          const k = hid.toString();
          if (seen.has(k)) continue;
          seen.add(k);
          const h = await loadHouse(pc, c, hid);
          if (h && h.owner.toLowerCase() === owner.toLowerCase()) out.push(h);
        }
      }
      return out.sort((a, b) => {
        const sa = loadScan(chainId, a.id) ? 1 : 0;
        const sb = loadScan(chainId, b.id) ? 1 : 0;
        return sb - sa || Number(a.id - b.id);
      });
    },
    owners.length > 0,
  );

  if (!houses) return <p className="muted small mb-0">{t("houses.loading")}</p>;
  if (houses.length === 0) {
    return <p className="muted small mb-0">{t("houses.none")}</p>;
  }
  return (
    <div className="gm-care-view stack-sm">
      {houses.map((h) => {
        const tier = tierInfo(h.tier);
        const s = loadScan(chainId, h.id);
        const mins = s ? Math.max(0, Math.ceil((s.expiresAt - Date.now()) / 60000)) : 0;
        return (
          <div key={h.id.toString()} className="card subtle mb-0 stack-sm">
            <div className="row">
              <span style={{ fontSize: "1.45rem" }}>{tier.emoji}</span>
              <div>
                <strong className="small">
                  {tier.name} #{h.id.toString()}
                </strong>
                <div className="row xs muted">
                  <SlotPips used={h.occupants} total={tier.capacity} />
                  <span>{t("houses.occupied", { used: h.occupants, total: tier.capacity })}</span>
                </div>
              </div>
            </div>
            <div>
              {s ? (
                <span className="badge ok">{t("houses.unlocked", { mins })}</span>
              ) : (
                <span className="badge">{t("houses.ready")}</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Unter diesem Betrag lohnt das Zuruecksenden nicht (Gas-Kosten) */
const SWEEP_MIN = 5_000_000_000_000n; // 0.000005 ETH

/** Restguthaben dieses Handys an ein verbundenes Konto zuruecksenden (vor Handywechsel / Abmelden) */
function SweepButtons({ owners, balance, onDone }: { owners: Address[]; balance?: bigint; onDone: () => void }) {
  const { t } = useTranslation(["companion", "common"]);
  const chainId = useChainId();
  const pc = usePublicClient();
  const [confirm, setConfirm] = useState<Address | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (balance === undefined || balance < SWEEP_MIN) return msg ? <p className="xs ok-text mt-1 mb-0">{msg.text}</p> : null;

  async function sweep(to: Address) {
    if (!pc) return;
    setBusy(true);
    setMsg(null);
    try {
      const chain = config.chains.find((x) => x.id === chainId)!;
      const sent = await sweepToOwner({ pc, chain, to });
      setMsg({ ok: true, text: t("sweep.sent", { amount: fmtEth(sent), to: getPlayerName(to) }) });
      setConfirm(null);
      onDone();
    } catch (e) {
      setMsg({ ok: false, text: friendlyCaretakerError(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-sm mt-1">
      {confirm ? (
        <div className="card warn mb-0 stack-sm">
          <span className="xs">
            <Trans t={t} i18nKey="sweep.confirm" values={{ to: getPlayerName(confirm) }} components={{ b: <strong />, i: <em /> }} />
          </span>
          <div className="row wrap">
            <button className="btn primary small" disabled={busy} onClick={() => sweep(confirm)}>
              {busy ? t("sweep.sending") : t("sweep.yes")}
            </button>
            <button className="btn ghost small" disabled={busy} onClick={() => setConfirm(null)}>
              {t("common:cancel")}
            </button>
          </div>
        </div>
      ) : (
        owners.map((o) => (
          <button key={o} className="btn secondary small" onClick={() => setConfirm(o)}>
            {t("sweep.toAccount", { to: owners.length > 1 ? getPlayerName(o) : t("sweep.myAccount") })}
          </button>
        ))
      )}
      {msg && <p className={`xs mb-0 ${msg.ok ? "ok-text" : "warn-text"}`}>{msg.text}</p>}
    </div>
  );
}

export default function Companion() {
  const { t } = useTranslation(["companion", "common"]);
  const [identity, setIdentity] = useState(0);
  const me = caretakerAddress();
  void identity;
  const chainId = useChainId();
  const c = useContracts();
  const pair = usePair("phone");
  const [tab, setTab] = useState<TabId>("care");
  const [handySub, setHandySub] = useState<"nfc" | "device">("nfc");
  const [banner, setBanner] = useState<{ kind: "ok" | "warn" | "err" | "info"; text: string } | null>(null);
  const [manual, setManual] = useState("");
  const [scanTick, setScanTick] = useState(0);
  const [copied, setCopied] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const audioSettings = useSyncExternalStore(subscribeAudioSettings, getAudioSettings);
  const pc = usePublicClient();
  // Turnier-Push: Themen beim Start mit aktuellem Standort erneuern
  useEffect(refreshAlerts, []);
  const { data: bal, refetch: refetchBal } = useBalance({ address: me });
  const {
    data: grants,
    error: grantsError,
    refetch,
  } = useChainQuery<Grant[]>(["grants", me], (pc, c) => loadGrants(pc, c, me), true, {
    staleTime: 60_000,
    persistKey: `grants:${me.toLowerCase()}`,
    persistMaxAgeMs: 60 * 60_000,
  });

  // Einladen darf nur das Handy, das der Besitzer der Contracts freigegeben hat (prueft auch api/gas.ts)
  const { data: gameOwner } = useChainQuery(
    ["houseOwner"],
    (pc, c) => pc.readContract({ ...c.PetHouse, functionName: "owner" }) as Promise<Address>,
  );
  const mayInvite = !!gameOwner && !!grants?.some((g) => g.owner.toLowerCase() === gameOwner.toLowerCase());
  const [invite] = useState(savedInvite);

  // Persoenliche Duell-Push-Topics fuer verbundene Konten abonnieren
  useEffect(() => {
    if (grants && grants.length > 0) subscribePlayerTopics(grants.map((g) => g.owner));
  }, [grants]);

  async function pairFromInput() {
    const cleaned = manual.replace(/\s+/g, "").trim();
    try {
      if (/^\d{8}$/.test(cleaned)) {
        const { pair: id } = await claimPairCode(cleaned);
        await register(id);
      } else {
        const id = pairIdFrom(cleaned);
        if (!id || !isPairId(id)) {
          throw new Error(t("pairing.badCode"));
        }
        await register(id);
      }
      setManual("");
    } catch (e) {
      setBanner({ kind: "err", text: (e as Error).message });
    }
  }

  function doLogout() {
    resetCaretakerKey();
    clearPhonePair();
    for (const k of Object.keys(localStorage)) if (k.startsWith("bdl.scan.")) localStorage.removeItem(k);
    setBanner({ kind: "info", text: t("pairing.loggedOut") });
    setConfirmLogout(false);
    setTab("care");
    setIdentity((n) => n + 1);
  }

  async function register(id: string) {
    setPhonePair(id);
    try {
      await phoneRegister(id, me);
      setBanner({
        kind: "ok",
        text: t("pairing.connected", { code: fingerprint(me) }),
      });
    } catch (e) {
      setBanner({
        kind: "err",
        text: t("pairing.registerFailed", { error: (e as Error).message }),
      });
    }
  }

  // Links: NFC-Chip /house/<id>#k=<key> und Kopplungs-QR /phone#p=<id>
  useEffect(() => {
    return onOpenUrl(async (url) => {
      const p = /p=([0-9a-f]{32})/.exec(url.hash);
      if (url.pathname === "/phone" && p) return register(p[1]);
      const h = /^\/house\/(\d+)$/.exec(url.pathname);
      const k = /k=(?:0x)?([0-9a-fA-F]{64})/.exec(url.hash);
      if (!h || !k || !pc || !c) return;
      const houseId = BigInt(h[1]);
      const key = `0x${k[1]}` as const;
      const house = await loadHouse(pc, c, houseId);
      if (!house) {
        setBanner({
          kind: "err",
          text: t("pairing.houseMissing", { id: houseId.toString() }),
        });
      } else if (keyAddress(key).toLowerCase() === house.tag.toLowerCase()) {
        saveScan(chainId, houseId, key);
        setScanTick((n) => n + 1);
        setTab("care");
        setBanner({ kind: "ok", text: t("pairing.houseUnlocked", { id: houseId.toString() }) });
      } else {
        setBanner({
          kind: "err",
          text: t("pairing.chipMismatch", { id: houseId.toString() }),
        });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pc, c, chainId]);

  // Countdown aktualisieren
  useEffect(() => {
    const t = setInterval(() => setScanTick((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);

  // Waehrend des Wartens auf PC-Freigabe automatisch alle 5s neu pruefen
  useEffect(() => {
    if (!pair || (grants && grants.length > 0)) return;
    const t = setInterval(() => refetch(), 5000);
    return () => clearInterval(t);
  }, [pair, grants, refetch]);

  const scans = listScans(chainId);
  const connected = !!grants && grants.length > 0;
  const bestScanMins = scans.reduce((best, s) => {
    const exp = loadScan(chainId, s.houseId)?.expiresAt ?? 0;
    return Math.max(best, Math.max(0, Math.ceil((exp - Date.now()) / 60000)));
  }, 0);

  return (
    <div className="app companion-shell gm-app">
      <header className="topbar gm-topbar">
        <span className="logo">
          <PixelIcon name="egg" size={20} />
          <span>BDL Pets</span>
        </span>
        <div className="gm-hud-pills">
          {connected ? (
            <>
              <button
                type="button"
                className="gm-hud-pill"
                onClick={() => {
                  sfx.tap();
                  setTab("settings");
                  setHandySub("device");
                }}
                title={t("app.balance")}
              >
                <PixelIcon name="coin" size={13} />
                <span>{bal ? `${fmtEth(bal.value)}` : "…"}</span>
              </button>
              <button
                type="button"
                className={`gm-hud-pill ${scans.length > 0 ? "ok" : ""}`}
                onClick={() => {
                  sfx.tap();
                  setTab("settings");
                  setHandySub("nfc");
                }}
                title={t("app.nfcStatus")}
              >
                <PixelIcon name={scans.length > 0 ? "unlock" : "lock"} size={12} />
                <span>{scans.length > 0 ? `${bestScanMins}m` : "NFC"}</span>
              </button>
            </>
          ) : (
            <span className="badge gold row">{t("app.pair")}</span>
          )}
          <button
            type="button"
            className={`gm-hud-pill gm-settings-btn ${audioSettings.muted ? "warn" : ""}`}
            onClick={() => {
              sfx.tap();
              haptic(10);
              setSettingsOpen(true);
            }}
            aria-label={t("common:settings.title")}
            title={t("common:settings.title")}
          >
            <PixelIcon name={audioSettings.muted ? "soundOff" : "gear"} size={14} />
          </button>
        </div>
      </header>

      <main>
        {banner && (
          <div className="companion-sticky-notif">
            <StatusBanner kind={banner.kind} onClose={() => setBanner(null)}>
              {banner.text}
            </StatusBanner>
          </div>
        )}

        {!isNative && grants && !connected && <InviteOnPhone code={invite} />}

        <IosHints />

        {!c ? (
          <StatusBanner kind="err">{t("app.noNetwork", { chainId })}</StatusBanner>
        ) : grantsError && !grants ? (
          <section className="card warn">
            <p className="small">{t("app.noServer")}</p>
            <button className="btn primary small" onClick={() => refetch()}>
              {t("common:retry")}
            </button>
          </section>
        ) : !grants ? (
          <section className="card" style={{ textAlign: "center", padding: 28 }}>
            <div style={{ fontSize: "2rem" }}></div>
            <p className="muted small mb-0">{t("app.connecting")}</p>
          </section>
        ) : !connected ? (
          /* -------------------- Gefuehrtes Onboarding (noch nicht gekoppelt) -------------------- */
          <section className="card hero stack">
            <div className="row">
              <img
                src="/gallery/01.svg"
                alt="BDL Pet"
                width={58}
                height={58}
                className="pixel"
                style={{ borderRadius: 6, border: "2px solid var(--accent)", background: "#131026" }}
              />
              <div>
                <h2 style={{ margin: 0, color: "var(--accent)" }}>{t("pairing.title")}</h2>
                <div className="xs muted">{t("pairing.subtitle")}</div>
              </div>
            </div>

            {pair && (
              <StatusBanner kind="info">
                <strong>{t("pairing.waiting")}</strong>
                <div className="xs mt-1">
                  <Trans t={t} i18nKey="pairing.waitingHint" values={{ code: fingerprint(me) }} components={{ b: <strong />, i: <em /> }} />
                </div>
                <button className="btn secondary small mt-1" onClick={() => refetch()}>
                  {t("pairing.checkNow")}
                </button>
              </StatusBanner>
            )}

            <div className="card subtle mb-0" style={{ textAlign: "center" }}>
              <div className="xs muted">{t("pairing.securityCode")}</div>
              <div style={{ margin: "8px 0" }}>
                <span className="code-display">{fingerprint(me)}</span>
              </div>
              <div className="xs muted">{t("pairing.securityHint")}</div>
            </div>

            <div className="stack-sm">
              <div className="onboarding-step">
                <span className="step-num">1</span>
                <div className="small">
                  <Trans t={t} i18nKey="pairing.step1" components={{ b: <strong />, i: <em /> }} />
                </div>
              </div>
              <div className="onboarding-step">
                <span className="step-num">2</span>
                <div className="small">
                  <Trans t={t} i18nKey="pairing.step2" components={{ b: <strong />, i: <em /> }} />
                </div>
              </div>
            </div>

            <div className="stack-sm">
              <input
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                placeholder={t("pairing.codePlaceholder")}
                inputMode="numeric"
                style={{ fontSize: "1.1rem", textAlign: "center", letterSpacing: "0.1em" }}
              />
              <button className="btn primary full" disabled={!manual.trim()} onClick={pairFromInput}>
                {t("pairing.connect")}
              </button>
            </div>
          </section>
        ) : (
          /* -------------------- Haupt-App mit 3 klaren Tabs -------------------- */
          <>
            {tab === "care" && (
              <div className="gm-care-tab">
                {grants.map((g) => (
                  <OwnerCareView key={g.owner} owner={g.owner} scanTick={scanTick} />
                ))}
              </div>
            )}

            {tab === "battle" && (
              <div className="stack">
                {grants.map((g) => (
                  <OwnerBattleView key={g.owner} owner={g.owner} />
                ))}
              </div>
            )}

            {tab === "shop" && (
              <div className="stack">
                {grants.map((g) => (
                  <CompanionShop key={g.owner} owner={g.owner} />
                ))}
              </div>
            )}

            {tab === "settings" && (
              <div className="stack">
                <div className="arena-tabs arena-tabs-stacked" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={handySub === "nfc"}
                    className={`arena-tab ${handySub === "nfc" ? "active" : ""}`}
                    onClick={() => setHandySub("nfc")}
                  >
                    <PixelIcon name="nfc" size={16} />
                    <span>{t("menu.nfcHouses", { count: scans.length })}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={handySub === "device"}
                    className={`arena-tab ${handySub === "device" ? "active" : ""}`}
                    onClick={() => setHandySub("device")}
                  >
                    <PixelIcon name="gear" size={16} />
                    <span>{t("menu.devicePush")}</span>
                  </button>
                </div>

                {handySub === "nfc" ? (
                  <>
                    <section className="card highlight">
                      <h3>{t("menu.scanTitle")}</h3>
                      <p className="small mb-0">
                        <Trans t={t} i18nKey={isWebCompanion() ? "menu.scanIos" : "menu.scanAndroid"} components={{ b: <strong />, i: <em /> }} />
                      </p>
                    </section>

                    <section className="card">
                      <h3>{t("menu.activeScans", { count: scans.length })}</h3>
                      {scans.length === 0 ? (
                        <p className="muted small mb-0">{t("menu.noScans")}</p>
                      ) : (
                        <div className="stack-sm">
                          {scans.map((s) => {
                            const exp = loadScan(chainId, s.houseId)?.expiresAt ?? 0;
                            const mins = Math.max(0, Math.ceil((exp - Date.now()) / 60000));
                            const pct = Math.max(4, Math.min(100, Math.round(((exp - Date.now()) / (SCAN_TTL_MIN * 60000)) * 100)));
                            return (
                              <div key={s.houseId.toString()} className="card subtle mb-0">
                                <div className="row between small">
                                  <strong>{t("common:house", { id: s.houseId.toString() })}</strong>
                                  <span className="badge ok">{t("menu.minsLeft", { mins })}</span>
                                </div>
                                <div className="bar mt-1">
                                  <div style={{ width: `${pct}%`, backgroundColor: "var(--ok)" }} />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                    <section className="card">
                      <h3>{t("menu.yourHouses")}</h3>
                      <NfcHousesList owners={grants.map((g) => g.owner)} scanTick={scanTick} />
                    </section>
                  </>
                ) : (
                  <>
                    <section className="card">
                      <h3>{t("menu.accounts")}</h3>
                      {grants.map((g) => {
                        const days = Math.max(0, Math.ceil((g.until * 1000 - Date.now()) / 86_400_000));
                        return (
                          <div key={g.owner} className="card subtle mb-0 row between wrap">
                            <div>
                              <div className="small">
                                <strong>{t("menu.account", { address: getPlayerName(g.owner) })}</strong>
                              </div>
                              <div className="xs muted">{t("menu.grantedUntil", { date: fmtDate(g.until * 1000) })}</div>
                            </div>
                            <span className={`badge ${days <= 3 ? "danger" : "ok"}`}>{t("menu.daysLeft", { days })}</span>
                          </div>
                        );
                      })}
                    </section>

                    <section className="card">
                      <h3>{t("menu.balanceTitle")}</h3>
                      <div className="row between">
                        <span className="small">{t("menu.currentBalance")}</span>
                        <strong className="pixel-font ok-text">
                          {bal ? `${fmtEth(bal.value)} ETH` : "…"}
                        </strong>
                      </div>
                      <p className="xs muted mt-1 mb-0">{t("menu.balanceHint")}</p>
                      <SweepButtons owners={grants.map((g) => g.owner)} balance={bal?.value} onDone={() => refetchBal()} />
                    </section>

                    {mayInvite && (
                      <InviteManager signer={me} sign={(message) => privateKeyToAccount(caretakerKey()).signMessage({ message })} />
                    )}

                    <TurnierAlarmCard owners={grants.map((g) => g.owner)} />

                    <section className="card">
                      <h3>{t("menu.deviceTitle")}</h3>
                      <p className="xs muted">
                        <Trans t={t} i18nKey="menu.deviceRights" components={{ b: <strong />, i: <em /> }} />
                      </p>
                      <div className="row between small">
                        <span>{t("menu.deviceCode")}</span>
                        <strong>{fingerprint(me)}</strong>
                      </div>
                      <div className="row between wrap xs muted mt-1">
                        <code>{short(me)}</code>
                        <button
                          type="button"
                          className="btn ghost small"
                          onClick={() => {
                            navigator.clipboard?.writeText(me);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 2000);
                          }}
                        >
                          {copied ? t("menu.copied") : t("menu.copyAddress")}
                        </button>
                      </div>

                      <details className="tech-box">
                        <summary>{t("menu.morePairLogout")}</summary>
                        <div className="stack-sm">
                          <div className="row">
                            <input
                              className="grow"
                              value={manual}
                              onChange={(e) => setManual(e.target.value)}
                              placeholder={t("menu.pcCode")}
                            />
                            <button className="btn secondary small" disabled={!manual.trim()} onClick={pairFromInput}>
                              {t("menu.pair")}
                            </button>
                          </div>

                          {!confirmLogout ? (
                            <button className="btn danger small" onClick={() => setConfirmLogout(true)}>
                              {t("menu.logout")}
                            </button>
                          ) : (
                            <div className="card warn mb-0 stack-sm">
                              <span className="xs">{t("menu.logoutConfirm")}</span>
                              {bal && bal.value >= SWEEP_MIN && (
                                <span className="xs">
                                  <Trans
                                    t={t}
                                    i18nKey="menu.logoutFunds"
                                    values={{ amount: fmtEth(bal.value) }}
                                    components={{ b: <strong />, i: <em /> }}
                                  />
                                </span>
                              )}
                              <div className="row wrap">
                                <button className="btn danger small" onClick={doLogout}>
                                  {t("menu.logoutYes")}
                                </button>
                                <button className="btn ghost small" onClick={() => setConfirmLogout(false)}>
                                  {t("common:cancel")}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </details>
                    </section>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {connected && <LevelUpPopup owners={grants.map((g) => g.owner)} />}

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        showHaptics
        onOpenMore={
          connected
            ? () => {
                setSettingsOpen(false);
                setTab("settings");
                setHandySub("device");
              }
            : undefined
        }
      />

      {connected && (
        <nav className="bottom-nav gm-dock" aria-label={t("app.navigation")}>
          <button
            type="button"
            className={`bottom-nav-btn ${tab === "care" ? "active" : ""}`}
            onClick={() => {
              sfx.tap();
              haptic(10);
              setTab("care");
            }}
          >
            <span className="gm-dock-icon">
              <PixelIcon name="paw" size={22} />
              {scans.length > 0 && <span className="gm-dock-dot ok" />}
            </span>
            <span>{t("app.tabCare")}</span>
          </button>
          <button
            type="button"
            className={`bottom-nav-btn ${tab === "battle" ? "active" : ""}`}
            onClick={() => {
              sfx.tap();
              haptic(10);
              setTab("battle");
            }}
          >
            <span className="gm-dock-icon">
              <PixelIcon name="sword" size={22} />
            </span>
            <span>{t("app.tabBattle")}</span>
          </button>
          <button
            type="button"
            className={`bottom-nav-btn ${tab === "shop" ? "active" : ""}`}
            onClick={() => {
              sfx.tap();
              haptic(10);
              setTab("shop");
            }}
          >
            <span className="gm-dock-icon">
              <PixelIcon name="shop" size={22} />
            </span>
            <span>{t("app.tabShop")}</span>
          </button>
          <button
            type="button"
            className={`bottom-nav-btn ${tab === "settings" ? "active" : ""}`}
            onClick={() => {
              sfx.tap();
              haptic(10);
              setTab("settings");
            }}
          >
            <span className="gm-dock-icon">
              <PixelIcon name="gear" size={22} />
            </span>
            <span>{t("app.tabMenu")}</span>
          </button>
        </nav>
      )}
    </div>
  );
}

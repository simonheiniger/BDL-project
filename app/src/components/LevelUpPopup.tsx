import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAccount, useChainId, usePublicClient } from "wagmi";
import type { Address } from "viem";
import { ownedPetIds } from "../chainData";
import { useContracts, type Pet } from "../contracts";
import { MAX_LEVEL, totalXp, xpToNext } from "../gamemath";
import { loadPet, useChainQuery, type PetView } from "../hooks";
import { Confetti } from "./Loot";
import { PixelIcon } from "./PixelIcons";
import { sfx, vibrate } from "../sfx";

type StoredPet = { level: number; xp: number };
type StoredMap = Record<string, StoredPet>;

export type LevelUpEvent = {
  petId: bigint;
  oldLevel: number;
  oldXp: number;
  newLevel: number;
  newXp: number;
  view: PetView;
};

const STORE_PREFIX = "bdl.pet-levels.v1";

function storeKey(chainId: number, owner: string) {
  return `${STORE_PREFIX}:${chainId}:${owner.toLowerCase()}`;
}

function loadStored(key: string): StoredMap | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as StoredMap) : null;
  } catch {
    return null;
  }
}

function saveStored(key: string, map: StoredMap) {
  try {
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    /* ignorieren */
  }
}

type StageKey = "stageEgg" | "stageBaby" | "stageAdult" | "stageHero" | "stageMythic";

function stageKeyForLevel(level: number): StageKey {
  if (level <= 1) return "stageEgg";
  if (level < 5) return "stageBaby";
  if (level < 15) return "stageAdult";
  if (level < 50) return "stageHero";
  return "stageMythic";
}

const MILESTONES = [5, 15, 30, 50] as const;

/**
 * Globaler Level-Up-Beobachter (funktioniert am PC ueber Wallet-Adresse und am Handy ueber Caretaker-Grants).
 * Vergleicht die aktuellen Level/XP aller eigenen Pets mit dem lokal gespeicherten Stand und oeffnet sofort
 * das Level-Up-Popup mit animiertem XP-Balken, sobald ein Pet aufsteigt.
 */
export function LevelUpPopup({ owners }: { owners?: Address[] }) {
  const { address } = useAccount();
  const chainId = useChainId();
  const c = useContracts();
  const pc = usePublicClient();

  // Als Text vergleichen: Aufrufer uebergeben bei jedem Rendern ein neues Array
  const ownerKey = [...new Set((owners && owners.length > 0 ? owners : address ? [address] : []).map((o) => o.toLowerCase()))].join(",");
  const ownerList = useMemo(() => (ownerKey ? (ownerKey.split(",") as Address[]) : []), [ownerKey]);

  const { data: snapshots } = useChainQuery(
    ["levelUpWatch", ownerKey],
    async (pub, ct) => {
      const out: { owner: Address; id: bigint; level: number; xp: number; dna: bigint }[] = [];
      for (const owner of ownerList) {
        const ownedIds = await ownedPetIds(pub, ct, owner);
        const pets = await Promise.all(
          ownedIds.map((id) =>
            (pub.readContract({ ...ct.PetNFT, functionName: "getPet", args: [id] }) as Promise<Pet>).catch(() => null),
          ),
        );
        ownedIds.forEach((id, i) => {
          const p = pets[i];
          if (!p) return;
          const level = Number(p.level);
          const xp = Number(p.xp);
          if (level > 0 && p.dna !== 0n) {
            out.push({ owner, id, level, xp, dna: p.dna });
          }
        });
      }
      return out;
    },
    ownerList.length > 0,
    // Direkt nach einer Transaktion kann der RPC noch den alten Stand liefern -> regelmaessig nachschauen
    { refetchInterval: 20_000 },
  );

  const [queue, setQueue] = useState<LevelUpEvent[]>([]);
  const handledRef = useRef(new Map<string, "loading" | "shown">());

  useEffect(() => {
    if (!snapshots || !c || !pc) return;

    for (const owner of ownerList) {
      const key = storeKey(chainId, owner);
      const prevMap = loadStored(key);
      const nextMap: StoredMap = { ...(prevMap ?? {}) };

      for (const item of snapshots) {
        if (item.owner.toLowerCase() !== owner) continue;
        const pid = item.id.toString();
        const prev = prevMap?.[pid];
        if (!prev || item.level <= prev.level) {
          nextMap[pid] = { level: item.level, xp: item.xp };
          continue;
        }
        // Aufstieg: neues Level erst speichern, wenn das Popup bereit ist. Sonst ginge es bei einem Abbruch verloren.
        const handled = `${chainId}:${pid}:${item.level}`;
        const state = handledRef.current.get(handled);
        // Schon gezeigt, aber ein veralteter RPC-Stand hat das gespeicherte Level zurueckgesetzt -> nur nachtragen
        if (state === "shown") nextMap[pid] = { level: item.level, xp: item.xp };
        if (state) continue;
        handledRef.current.set(handled, "loading");
        void (async () => {
          let view: PetView | null = null;
          for (let i = 0; i < 3 && !view; i++) {
            if (i > 0) await new Promise((res) => setTimeout(res, 1_500));
            view = await loadPet(pc, c, item.id).catch(() => null);
          }
          if (!view) {
            handledRef.current.delete(handled); // naechster Durchgang versucht es wieder
            return;
          }
          handledRef.current.set(handled, "shown");
          const map = loadStored(key) ?? {};
          saveStored(key, { ...map, [pid]: { level: item.level, xp: item.xp } });
          const ev: LevelUpEvent = {
            petId: item.id,
            oldLevel: prev.level,
            oldXp: prev.xp,
            newLevel: item.level,
            newXp: item.xp,
            view,
          };
          setQueue((q) => [...q, ev]);
        })();
      }

      saveStored(key, nextMap);
    }
  }, [snapshots, chainId, c, pc, ownerList]);

  const current = queue[0] ?? null;

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQueue((q) => q.slice(1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current]);

  if (!current) return null;

  return (
    <LevelUpDialog
      key={`${current.petId.toString()}-${current.newLevel}`}
      ev={current}
      remaining={queue.length - 1}
      onClose={() => {
        sfx.tap();
        setQueue((q) => q.slice(1));
      }}
    />
  );
}

function LevelUpDialog({
  ev,
  remaining,
  onClose,
}: {
  ev: LevelUpEvent;
  remaining: number;
  onClose: () => void;
}) {
  const { t } = useTranslation("common");
  const { view, oldLevel, oldXp, newLevel, newXp } = ev;

  const oldStage = stageKeyForLevel(oldLevel);
  const newStage = stageKeyForLevel(newLevel);
  const evolved = oldStage !== newStage;
  const crossedMilestones = MILESTONES.filter((m) => oldLevel < m && newLevel >= m);
  const isEpic = evolved || crossedMilestones.length > 0;
  const gainedXp = Math.max(0, totalXp(newLevel, newXp) - totalXp(oldLevel, oldXp));
  const powerBoostPct = Math.max(4, (newLevel - oldLevel) * 4);

  const [displayLevel, setDisplayLevel] = useState(oldLevel);
  const [barPct, setBarPct] = useState(() => {
    const need = Math.max(1, xpToNext(oldLevel));
    return Math.min(100, (oldXp / need) * 100);
  });
  const [displayXp, setDisplayXp] = useState(oldXp);
  const [flashKey, setFlashKey] = useState(0);
  const [doneAnim, setDoneAnim] = useState(false);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (reduced) {
      setDisplayLevel(newLevel);
      setDisplayXp(newXp);
      setBarPct(newLevel >= MAX_LEVEL ? 100 : Math.min(100, (newXp / Math.max(1, xpToNext(newLevel))) * 100));
      setDoneAnim(true);
      if (isEpic) {
        sfx.levelUpEpic();
        vibrate([20, 45, 25, 45, 45]);
      } else {
        sfx.levelUp();
        vibrate([16, 40, 26]);
      }
      return;
    }

    let cancelled = false;
    let raf = 0;
    const timers: number[] = [];

    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        const id = window.setTimeout(() => resolve(), ms);
        timers.push(id);
      });

    const animateBar = (fromXp: number, toXp: number, need: number, durMs: number) =>
      new Promise<void>((resolve) => {
        const start = performance.now();
        const step = (now: number) => {
          if (cancelled) return resolve();
          const p = Math.min(1, (now - start) / durMs);
          const eased = 1 - Math.pow(1 - p, 3);
          const cur = fromXp + (toXp - fromXp) * eased;
          setDisplayXp(Math.round(cur));
          setBarPct(Math.min(100, (cur / Math.max(1, need)) * 100));
          if (p < 1) {
            raf = requestAnimationFrame(step);
          } else {
            resolve();
          }
        };
        raf = requestAnimationFrame(step);
      });

    (async () => {
      await wait(160);
      for (let lv = oldLevel; lv < newLevel; lv++) {
        if (cancelled) return;
        const need = Math.max(1, xpToNext(lv));
        const startXp = lv === oldLevel ? Math.min(oldXp, need) : 0;
        setDisplayLevel(lv);
        await animateBar(startXp, need, need, 480);
        if (cancelled) return;

        const reached = lv + 1;
        setDisplayLevel(reached);
        setFlashKey((k) => k + 1);
        const finalEpic = isEpic && reached === newLevel;
        if (finalEpic) {
          sfx.levelUpEpic();
          vibrate([20, 45, 25, 45, 45]);
        } else {
          sfx.levelUp();
          vibrate([16, 40, 26]);
        }
        await wait(260);
      }

      if (cancelled) return;
      if (newLevel >= MAX_LEVEL) {
        setDisplayXp(0);
        setBarPct(100);
      } else {
        const need = Math.max(1, xpToNext(newLevel));
        setDisplayXp(0);
        setBarPct(0);
        await animateBar(0, Math.min(newXp, need), need, 400);
      }
      if (!cancelled) setDoneAnim(true);
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [oldLevel, oldXp, newLevel, newXp, isEpic]);

  const curNeed = xpToNext(displayLevel);
  const titleText = evolved
    ? t("levelUp.epicTitle")
    : crossedMilestones.length > 0
      ? t("levelUp.milestoneTitle")
      : t("levelUp.title");

  return (
    <div
      className="modal-backdrop win-backdrop lvup-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={titleText}
    >
      <div className={`modal-panel win-panel lvup-panel ${isEpic ? "lvup-epic" : ""}`} onClick={(e) => e.stopPropagation()}>
        <Confetti color={isEpic ? "#f6c177" : "#5fd8ff"} count={isEpic ? 90 : 52} />
        <div className="win-rays" aria-hidden />

        <div className="lvup-header">
          <span className={`lvup-kicker ${isEpic ? "epic" : ""}`}>
            <PixelIcon name={isEpic ? "crown" : "star"} size={14} /> {titleText}
          </span>
          <h2 className="lvup-pet-name">{view.name}</h2>
        </div>

        {/* Pet-Avatar mit Level-Up-Bounce & Glow */}
        <div className={`lvup-avatar-wrap ${flashKey > 0 ? "pop" : ""}`} key={`av-${flashKey}`}>
          <div className={`lvup-avatar-ring ${isEpic ? "epic" : ""}`}>
            <img src={view.image} alt={view.name} className="pixel" />
          </div>
        </div>

        {/* Level-Sprung Anzeige */}
        <div className="lvup-level-row">
          <span className="lvup-lv-old">{t("level", { level: oldLevel })}</span>
          <PixelIcon name="arrowRight" size={16} />
          <span className={`lvup-lv-new ${flashKey > 0 ? "bump" : ""}`} key={`lv-${displayLevel}`}>
            {t("level", { level: displayLevel })}
          </span>
        </div>

        {/* Animierter XP-Balken */}
        <div className="lvup-xp-box">
          <div className="row between xs">
            <span className="pixel-font lvup-xp-gain">
              {gainedXp > 0 ? t("levelUp.gainedXp", { xp: gainedXp }) : t("level", { level: displayLevel })}
            </span>
            <span className="muted">
              {displayLevel >= MAX_LEVEL
                ? t("levelUp.maxLevel")
                : t("levelUp.xpProgress", { xp: displayXp, next: curNeed })}
            </span>
          </div>
          <div className={`lvup-bar-track ${flashKey > 0 ? "flash" : ""}`} key={`bar-${flashKey}`}>
            <div className="lvup-bar-fill" style={{ width: `${barPct}%` }} />
          </div>
        </div>

        {/* Power-Boost & Meilensteine / Entwicklung */}
        <div className={`lvup-rewards ${doneAnim ? "ready" : ""}`}>
          <span className="badge ok">
            <PixelIcon name="bolt" size={12} /> {t("levelUp.powerBoost", { pct: powerBoostPct })}
          </span>

          {evolved && (
            <span className="badge gold lvup-milestone-badge">
              <PixelIcon name="star" size={12} />{" "}
              {t("levelUp.evolution", { from: t(`levelUp.${oldStage}`), to: t(`levelUp.${newStage}`) })}
            </span>
          )}

          {crossedMilestones.map((m) => (
            <span key={m} className="badge gold lvup-milestone-badge">
              <PixelIcon name="crown" size={12} /> {t(`levelUp.milestone${m}`)}
            </span>
          ))}
        </div>

        <button type="button" className="btn primary full" onClick={onClose}>
          {remaining > 0 ? t("levelUp.next", { left: remaining }) : t("levelUp.awesome")}
        </button>
      </div>
    </div>
  );
}

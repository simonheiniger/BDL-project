import { Link } from "react-router-dom";
import { useContracts } from "../contracts";
import { useChainQuery, useTx, type PetView } from "../hooks";
import { TxStatus } from "./common";
import { PixelIcon, type PixelIconName } from "./PixelIcons";

export const MILESTONES: readonly {
  idx: number | null;
  level: number;
  icon: PixelIconName;
  title: string;
  reward: string;
  tier: "common" | "rare" | "epic" | "legendary";
}[] = [
  { idx: 0, level: 5, icon: "shield", title: "Abenteurer", reward: "Fusion freigeschaltet + Abzeichen", tier: "common" },
  { idx: 1, level: 15, icon: "bolt", title: "Champion", reward: "Champion-Glow auf Karte + Abzeichen", tier: "rare" },
  { idx: null, level: 20, icon: "sword", title: "Pro-Liga", reward: "Zugang zur Arena Pro-Liga", tier: "rare" },
  { idx: 2, level: 30, icon: "star", title: "Meister", reward: "Meister-Aura + Abzeichen", tier: "epic" },
  { idx: 3, level: 50, icon: "crown", title: "Legende", reward: "Goldener Legenden-Rahmen + Abzeichen", tier: "legendary" },
];

export function usePetProgression(view: PetView | null | undefined) {
  const c = useContracts();
  return useChainQuery(
    ["petProg", view?.id.toString() ?? ""],
    async (pc, ct) => {
      if (!ct.PetProgression || !view) return null;
      const [st, cycles, lastDay, bXp, bDay, gXp, gDay, pve, pvp, pd, m0, m1, m2, m3] = await Promise.all([
        pc.readContract({ ...ct.PetProgression, functionName: "streak", args: [view.id] }) as Promise<number>,
        pc.readContract({ ...ct.PetProgression, functionName: "streakRewardedCycles", args: [view.id] }) as Promise<number>,
        pc.readContract({ ...ct.PetProgression, functionName: "lastActiveDay", args: [view.id] }) as Promise<number>,
        pc.readContract({ ...ct.PetProgression, functionName: "battleXpToday", args: [view.id] }) as Promise<bigint>,
        pc.readContract({ ...ct.PetProgression, functionName: "battleDayOf", args: [view.id] }) as Promise<bigint>,
        pc.readContract({ ...ct.PetProgression, functionName: "xpToday", args: [view.id] }) as Promise<bigint>,
        pc.readContract({ ...ct.PetProgression, functionName: "dayOf", args: [view.id] }) as Promise<bigint>,
        pc.readContract({ ...ct.PetProgression, functionName: "pveWins", args: [view.id] }) as Promise<number>,
        pc.readContract({ ...ct.PetProgression, functionName: "pvpWins", args: [view.id] }) as Promise<number>,
        pc.readContract({ ...ct.PetProgression, functionName: "playdateCount", args: [view.id] }) as Promise<number>,
        pc.readContract({ ...ct.PetProgression, functionName: "milestoneClaimed", args: [view.id, 0] }) as Promise<boolean>,
        pc.readContract({ ...ct.PetProgression, functionName: "milestoneClaimed", args: [view.id, 1] }) as Promise<boolean>,
        pc.readContract({ ...ct.PetProgression, functionName: "milestoneClaimed", args: [view.id, 2] }) as Promise<boolean>,
        pc.readContract({ ...ct.PetProgression, functionName: "milestoneClaimed", args: [view.id, 3] }) as Promise<boolean>,
      ]);
      return {
        streak: Number(st),
        cycles: Number(cycles),
        lastDay: Number(lastDay),
        battleXpToday: Number(bXp),
        battleDay: Number(bDay),
        gameXpToday: Number(gXp),
        gameDay: Number(gDay),
        pveWins: Number(pve),
        pvpWins: Number(pvp),
        playdates: Number(pd),
        claimed: [m0, m1, m2, m3] as [boolean, boolean, boolean, boolean],
      };
    },
    !!c?.PetProgression && !!view && !view.egg && !view.dead,
  );
}

export function countClaimablePassRewards(
  level: number,
  prog: ReturnType<typeof usePetProgression>["data"],
): number {
  if (!prog) return 0;
  let n = prog.streak >= (prog.cycles + 1) * 7 ? 1 : 0;
  for (const m of MILESTONES) {
    if (m.idx !== null && level >= m.level && !prog.claimed[m.idx]) n++;
  }
  return n;
}

export function ProgressionWidgets({
  view,
  isOwner,
  onGoCare,
}: {
  view: PetView;
  isOwner: boolean;
  onGoCare?: () => void;
}) {
  const c = useContracts();
  const tx = useTx();
  const level = Number(view.pet.level);
  const { data: prog, refetch } = usePetProgression(view);

  if (view.egg || view.dead) return null;

  const streakDays = prog?.streak ?? 0;
  const cyclePos = streakDays === 0 ? 0 : ((streakDays - 1) % 7) + 1;
  const canClaimStreak = !!prog && prog.streak >= (prog.cycles + 1) * 7;
  const todayUtc = Math.floor(Date.now() / 86400_000);
  const activeToday = !!prog && prog.lastDay >= todayUtc;

  const caredToday =
    Number(view.pet.actionsToday) > 0 && Math.floor(Number(view.pet.lastAction) / 86400) === todayUtc;
  const playedToday =
    ((prog?.battleXpToday ?? 0) > 0 && (prog?.battleDay ?? 0) === todayUtc) ||
    ((prog?.gameXpToday ?? 0) > 0 && (prog?.gameDay ?? 0) === todayUtc);
  const socialDone = (prog?.playdates ?? 0) > 0 || (prog?.pvpWins ?? 0) > 0;
  const questsDone = [caredToday, playedToday, socialDone].filter(Boolean).length;

  const unlockedCount = MILESTONES.filter((m) => level >= m.level).length;
  const currentRank = [...MILESTONES].reverse().find((m) => level >= m.level);
  const nextMilestone = MILESTONES.find((m) => level < m.level);
  const passPct = Math.min(100, Math.round((level / 50) * 100));

  return (
    <div className="stack">
      <TxStatus {...tx} />

      {/* ===== SEASON PASS HERO + MEILENSTEIN-PFAD ===== */}
      <section className="card season-pass-card stack">
        <div className="season-pass-hero">
          <div className="season-pass-title-block">
            <div className="row wrap" style={{ gap: 8 }}>
              <span className="badge gold">PET-PASS</span>
              {currentRank ? (
                <span className="badge cyan row" style={{ gap: 4 }}>
                  <PixelIcon name={currentRank.icon} size={12} /> {currentRank.title}
                </span>
              ) : (
                <span className="badge">Einsteiger</span>
              )}
            </div>
            <h3 style={{ margin: "6px 0 2px" }} className="row">
              <PixelIcon name="crown" size={20} /> Stufe {level} / 50
            </h3>
            <p className="xs muted mb-0">
              {nextMilestone
                ? `Noch ${nextMilestone.level - level} Level bis „${nextMilestone.title}“ (Lv ${nextMilestone.level})`
                : "Maximale Pass-Stufe erreicht – wahre Legende!"}
            </p>
          </div>

          <div className="season-pass-kpis">
            <div className="sp-kpi">
              <span className="sp-kpi-val">{unlockedCount}/5</span>
              <span className="sp-kpi-lbl">Meilensteine</span>
            </div>
            <div className="sp-kpi">
              <span className="sp-kpi-val">{questsDone}/3</span>
              <span className="sp-kpi-lbl">Quests heute</span>
            </div>
            <div className="sp-kpi">
              <span className="sp-kpi-val">{streakDays}d</span>
              <span className="sp-kpi-lbl">Streak</span>
            </div>
          </div>
        </div>

        {/* Gesamt-Fortschrittsbalken */}
        <div className="sp-overall-bar" role="progressbar" aria-valuenow={passPct} aria-valuemin={0} aria-valuemax={100}>
          <div className="sp-overall-fill" style={{ width: `${Math.max(4, passPct)}%` }} />
          <span className="sp-overall-label">PASS-FORTSCHRITT · {passPct}%</span>
        </div>

        {/* Horizontaler Belohnungspfad (Season Pass Track) */}
        <div className="sp-track-wrap">
          <div className="sp-track">
            {MILESTONES.map((m, idx) => {
              const reached = level >= m.level;
              const claimed = m.idx !== null && !!prog?.claimed[m.idx];
              const claimable = reached && m.idx !== null && !claimed && isOwner && !!c?.PetProgression;
              const prevLevel = idx === 0 ? 1 : MILESTONES[idx - 1].level;
              const segPct =
                level >= m.level
                  ? 100
                  : level <= prevLevel
                    ? 0
                    : Math.round(((level - prevLevel) / (m.level - prevLevel)) * 100);

              return (
                <div
                  key={m.level}
                  className={`sp-tier sp-tier-${m.tier} ${reached ? "reached" : "locked"} ${claimable ? "claimable" : ""} ${claimed ? "claimed" : ""}`}
                >
                  {/* Verbindungs-Fortschrittslinie oben */}
                  <div className="sp-rail">
                    <div className="sp-rail-fill" style={{ width: `${segPct}%` }} />
                  </div>

                  {/* Level-Pill */}
                  <div className="sp-tier-lv">LV {m.level}</div>

                  {/* Belohnungs-Icon-Bühne */}
                  <div className="sp-reward-stage">
                    <PixelIcon name={m.icon} size={36} />
                  </div>

                  {/* Titel & Belohnung */}
                  <div className="sp-tier-body">
                    <strong className="sp-tier-title">{m.title}</strong>
                    <span className="sp-tier-desc">{m.reward}</span>
                  </div>

                  {/* Status / Abholen */}
                  <div className="sp-tier-foot">
                    {!reached ? (
                      <span className="sp-state locked">
                        <PixelIcon name="lock" size={12} /> noch {m.level - level} Lv
                      </span>
                    ) : m.idx === null ? (
                      <span className="sp-state done">✓ Freigeschaltet</span>
                    ) : claimed ? (
                      <span className="sp-state done">✓ Abgeholt</span>
                    ) : claimable ? (
                      <button
                        type="button"
                        className="btn primary small full sp-claim-btn"
                        disabled={!!tx.pending}
                        onClick={() =>
                          tx
                            .send(`Meilenstein Lv ${m.level} abholen`, {
                              ...c.PetProgression!,
                              functionName: "claimMilestone",
                              args: [view.id, m.idx],
                            })
                            .then(() => refetch())
                        }
                      >
                        Abholen
                      </button>
                    ) : (
                      <span className="sp-state done">✓ Erreicht</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ===== 7-TAGE-STREAK PASS ===== */}
      <section className="card stack-sm">
        <div className="row between wrap">
          <h3 style={{ margin: 0 }} className="row">
            <PixelIcon name="flame" size={18} /> 7-Tage-Streak-Bonus
          </h3>
          <div className="row" style={{ gap: 6 }}>
            <span className={`badge ${activeToday ? "ok" : ""}`}>
              {activeToday ? "Heute erledigt ✓" : "Heute noch offen"}
            </span>
            <span className="badge gold">
              {streakDays} {streakDays === 1 ? "Tag" : "Tage"} in Folge
            </span>
          </div>
        </div>

        <div className="sp-streak-grid" aria-label={`Streak ${cyclePos} von 7 Tagen`}>
          {Array.from({ length: 7 }, (_, i) => {
            const done = i < cyclePos;
            const isGrand = i === 6;
            const isNext = i === cyclePos;
            const isTodayDone = done && activeToday && i === cyclePos - 1;
            const label = isGrand
              ? "+50 XP & Pin"
              : isTodayDone
                ? "Heute ✓"
                : done
                  ? "✓"
                  : isNext
                    ? activeToday
                      ? "Morgen"
                      : "Heute!"
                    : "Offen";
            return (
              <div
                key={i}
                className={`sp-streak-node ${done ? "done" : ""} ${isGrand ? "grand" : ""} ${isNext ? "next" : ""}`}
              >
                <span className="sp-streak-day">TAG {i + 1}</span>
                <div className="sp-streak-icon">
                  {isGrand ? (
                    <PixelIcon name="chestGold" size={32} />
                  ) : done ? (
                    <PixelIcon name="flame" size={22} />
                  ) : (
                    <span className="muted">·</span>
                  )}
                </div>
                <span className="sp-streak-reward">{label}</span>
              </div>
            );
          })}
        </div>

        <div className="row between wrap" style={{ gap: 8 }}>
          <p className="xs muted mb-0">
            Sei jeden Tag 1× aktiv (Pflege, Kampf, Minispiel oder Playdate) – an Tag 7 warten{" "}
            <strong>+50 Bonus-XP &amp; der seltene Streak-Anstecker</strong> für deinen Pet-Rucksack!
          </p>
          {isOwner && c?.PetProgression && caredToday && !activeToday && (
            <button
              type="button"
              className="btn secondary small"
              disabled={!!tx.pending}
              onClick={() =>
                tx
                  .send("Pflege-Streak bestätigen", {
                    ...c.PetProgression!,
                    functionName: "syncCareStreak",
                    args: [view.id],
                  })
                  .then(() => refetch())
              }
            >
              Pflege für Streak zählen
            </button>
          )}
          {isOwner && c?.PetProgression && canClaimStreak && (
            <button
              type="button"
              className="btn primary small sp-claim-btn"
              disabled={!!tx.pending}
              onClick={() =>
                tx
                  .send("7-Tage-Streak-Belohnung abholen", {
                    ...c.PetProgression!,
                    functionName: "claimStreakReward",
                    args: [view.id],
                  })
                  .then(() => refetch())
              }
            >
              7-Tage-Truhe öffnen
            </button>
          )}
        </div>
      </section>

      {/* ===== TAGES-QUESTS ===== */}
      <section className="card stack-sm">
        <div className="row between wrap">
          <h3 style={{ margin: 0 }} className="row">
            <PixelIcon name="scroll" size={18} /> Tages-Quests
          </h3>
          <span className={`badge ${questsDone === 3 ? "ok" : "cyan"}`}>{questsDone} / 3 erledigt</span>
        </div>

        <div className="sp-quest-grid">
          <div className={`sp-quest-card ${caredToday ? "done" : ""}`}>
            <div className="row between">
              <PixelIcon name="heart" size={20} />
              <span className={`badge ${caredToday ? "ok" : ""}`}>{caredToday ? "✓ Erledigt" : "Offen"}</span>
            </div>
            <strong className="small">1× per NFC pflegen</strong>
            <span className="xs muted">Hält Laune hoch, stoppt Hungern &amp; zählt für deine Streak.</span>
            {!caredToday && isOwner && onGoCare && (
              <button type="button" className="btn ghost small" onClick={onGoCare}>
                Zur Pflege →
              </button>
            )}
          </div>

          <div className={`sp-quest-card ${playedToday ? "done" : ""}`}>
            <div className="row between">
              <PixelIcon name="sword" size={20} />
              <span className={`badge ${playedToday ? "ok" : ""}`}>{playedToday ? "✓ Erledigt" : "Offen"}</span>
            </div>
            <strong className="small">PvE-Boss oder Minispiel</strong>
            <span className="xs muted">Sammle Bonus-XP durch Taktik-Kämpfe oder Minispiele.</span>
            {!playedToday && (
              <div className="row wrap" style={{ gap: 6, marginTop: "auto" }}>
                <Link className="btn ghost small" to={`/spiele?pet=${view.id.toString()}`}>
                  Spiele →
                </Link>
                <Link className="btn ghost small" to={`/duelle?pet=${view.id.toString()}`}>
                  Kämpfe →
                </Link>
              </div>
            )}
          </div>

          <div className={`sp-quest-card ${socialDone ? "done" : ""}`}>
            <div className="row between">
              <PixelIcon name="duel" size={20} />
              <span className={`badge ${socialDone ? "ok" : ""}`}>{socialDone ? "✓ Erledigt" : "Offen"}</span>
            </div>
            <strong className="small">Playdate oder 1v1-Duell</strong>
            <span className="xs muted">Besuche ein fremdes NFC-Haus oder fordere einen Spieler heraus.</span>
            {!socialDone && (
              <Link className="btn ghost small" to={`/duelle?pet=${view.id.toString()}`}>
                1v1-Duell starten →
              </Link>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

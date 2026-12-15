import { useContracts } from "../contracts";
import { useChainQuery, useTx, type PetView } from "../hooks";
import { TxStatus } from "./common";
import { PixelIcon, type PixelIconName } from "./PixelIcons";

export const MILESTONES: readonly { idx: number | null; level: number; icon: PixelIconName; title: string; reward: string }[] = [
  { idx: 0, level: 5, icon: "shield", title: "Abenteurer", reward: "Fusion freigeschaltet + Abzeichen" },
  { idx: 1, level: 15, icon: "bolt", title: "Champion", reward: "Champion-Glow auf der Pet-Karte + Abzeichen" },
  { idx: null, level: 20, icon: "sword", title: "Pro-Liga", reward: "Zugang zur Arena Pro-Liga" },
  { idx: 2, level: 30, icon: "star", title: "Meister", reward: "Meister-Aura + Abzeichen" },
  { idx: 3, level: 50, icon: "crown", title: "Legende", reward: "Goldener Legenden-Rahmen im Ranking + Abzeichen" },
];

export function ProgressionWidgets({ view, isOwner }: { view: PetView; isOwner: boolean }) {
  const c = useContracts();
  const tx = useTx();
  const level = Number(view.pet.level);

  const { data: prog, refetch } = useChainQuery(
    ["petProg", view.id.toString()],
    async (pc, ct) => {
      if (!ct.PetProgression) return null;
      const [st, cycles, lastDay, bXp, gXp, pve, pvp, pd, m0, m1, m2, m3] = await Promise.all([
        pc.readContract({ ...ct.PetProgression, functionName: "streak", args: [view.id] }) as Promise<number>,
        pc.readContract({ ...ct.PetProgression, functionName: "streakRewardedCycles", args: [view.id] }) as Promise<number>,
        pc.readContract({ ...ct.PetProgression, functionName: "lastActiveDay", args: [view.id] }) as Promise<number>,
        pc.readContract({ ...ct.PetProgression, functionName: "battleXpToday", args: [view.id] }) as Promise<bigint>,
        pc.readContract({ ...ct.PetProgression, functionName: "xpToday", args: [view.id] }) as Promise<bigint>,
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
        gameXpToday: Number(gXp),
        pveWins: Number(pve),
        pvpWins: Number(pvp),
        playdates: Number(pd),
        claimed: [m0, m1, m2, m3] as [boolean, boolean, boolean, boolean],
      };
    },
    !!c?.PetProgression && !view.egg && !view.dead,
  );

  if (view.egg || view.dead) return null;

  const streakDays = prog?.streak ?? 0;
  const cyclePos = streakDays === 0 ? 0 : ((streakDays - 1) % 7) + 1;
  const canClaimStreak = !!prog && prog.streak >= (prog.cycles + 1) * 7;

  const caredToday = Number(view.pet.actionsToday) > 0;
  const playedToday = (prog?.battleXpToday ?? 0) > 0 || (prog?.gameXpToday ?? 0) > 0;
  const socialDone = (prog?.playdates ?? 0) > 0 || (prog?.pvpWins ?? 0) > 0;

  return (
    <div className="stack">
      <TxStatus {...tx} />

      {/* 7-Tage-Streak & taegliche Quests */}
      <section className="card stack-sm">
        <div className="row between wrap">
          <h3 style={{ margin: 0 }} className="row">
            <PixelIcon name="flame" size={18} /> Pflege-Streak &amp; Tages-Quests
          </h3>
          <span className="badge gold">
            {streakDays} {streakDays === 1 ? "Tag" : "Tage"}
          </span>
        </div>

        <div className="streak-bar" aria-label={`Streak ${cyclePos} von 7 Tagen`}>
          {Array.from({ length: 7 }, (_, i) => {
            const done = i < cyclePos;
            return (
              <div key={i} className={`streak-day ${done ? "done" : ""}`}>
                <span>{done ? <PixelIcon name="flame" size={14} /> : "·"}</span>
                <span className="xs">T{i + 1}</span>
              </div>
            );
          })}
        </div>
        <p className="xs muted mb-0">
          7 Tage in Folge aktiv (NFC-Pflege, KI-Kampf, Spiel oder Playdate) → <strong>+50 Bonus-XP &amp; seltener Streak-Anstecker</strong> ins TBA!
        </p>

        {isOwner && c?.PetProgression && canClaimStreak && (
          <button
            type="button"
            className="btn primary small"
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
            7-Tage-Belohnung abholen (+50 XP &amp; Anstecker)
          </button>
        )}

        <div className="stack-sm mt-1">
          <div className="quest-row">
            <span>[{caredToday ? "✓" : " "}] 1× per NFC pflegen</span>
            <span className="xs muted">{caredToday ? "Erledigt" : "Offen"}</span>
          </div>
          <div className="quest-row">
            <span>[{playedToday ? "✓" : " "}] 1× KI-Taktikkampf oder Minispiel</span>
            <span className="xs muted">{playedToday ? "Erledigt" : "Offen"}</span>
          </div>
          <div className="quest-row">
            <span>[{socialDone ? "✓" : " "}] Soziales NFC-Playdate oder 1v1-Duell</span>
            <span className="xs muted">{socialDone ? "Erledigt" : "Offen"}</span>
          </div>
        </div>
      </section>

      {/* Level-Meilensteine & Freischaltungen */}
      <section className="card stack-sm">
        <div className="row between wrap">
          <h3 style={{ margin: 0 }} className="row">
            <PixelIcon name="star" size={18} /> Meilensteine &amp; Freischaltungen
          </h3>
          <span className="badge cyan">Level {level}</span>
        </div>
        <div className="stack-sm">
          {MILESTONES.map((m) => {
            const reached = level >= m.level;
            const claimed = m.idx !== null && !!prog?.claimed[m.idx];
            return (
              <div key={m.level} className={`milestone-row ${reached ? "reached" : ""}`}>
                <div>
                  <div className="small row">
                    <PixelIcon name={m.icon} size={14} />
                    <strong>
                      Lv {m.level} – {m.title}
                    </strong>
                  </div>
                  <div className="xs muted">{m.reward}</div>
                </div>
                {!reached ? (
                  <span className="badge">noch {m.level - level} Lv</span>
                ) : m.idx === null ? (
                  <span className="badge ok">✓ Freigeschaltet</span>
                ) : claimed ? (
                  <span className="badge ok">✓ Abgeholt</span>
                ) : isOwner && c?.PetProgression ? (
                  <button
                    type="button"
                    className="btn primary small"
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
                  <span className="badge ok">✓ Erreicht</span>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

import { useCallback, useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useChainId, usePublicClient } from "wagmi";
import { formatEther, keccak256, toBytes, type Address } from "viem";
import { useQueryClient } from "@tanstack/react-query";
import { useContracts } from "../contracts";
import { config } from "../wagmi";
import { loadPet, useChainQuery, useTx, type PetView } from "../hooks";
import { sendAsCaretaker } from "../caretaker";
import { API_BASE } from "../native";
import { apiErrorText } from "../i18n";
import { StatusBanner, TxStatus } from "./common";
import { PixelIcon } from "./PixelIcons";
import { GAMES, GameRound, addGameVoucher } from "../pages/Spiele";

type BoardEntry = { rank: number; petId: string; score: number };
type Weekly = {
  week: number;
  game: string;
  endsAt: number;
  top: BoardEntry[];
  me: { petId: string; rank: number; score: number }[];
  prev: { week: number; game: string; top: BoardEntry[] };
  rewards: number[];
};
type BattleClaim = { result: Record<string, string | number | boolean>; sig: `0x${string}` };

async function gameApi(body: Record<string, unknown>) {
  const r = await fetch(`${API_BASE}/api/game`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(apiErrorText(j, `HTTP ${r.status}`));
  return j;
}

/**
 * Wochen-Challenge: Spiel der Woche (gleicher Level fuer alle), Rangliste, Belohnung der Vorwoche abholen.
 * PC (wallet): XP-Gutscheine der Laeufe landen in der Spielhalle. Handy (caretaker): nur Rangliste.
 */
export function WeeklyChallenge({
  owner,
  pet,
  pets,
  mode,
}: {
  owner: Address;
  pet: PetView;
  pets: PetView[];
  mode: "wallet" | "caretaker";
}) {
  const { t } = useTranslation(["compete", "common"]);
  const chainId = useChainId();
  const c = useContracts();
  const pc = usePublicClient();
  const qc = useQueryClient();
  const tx = useTx();
  const [data, setData] = useState<Weekly | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(async () => {
    try {
      setData(await gameApi({ op: "weekly", chainId, petIds: pets.map((p) => p.id.toString()) }));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [chainId, pets]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(i);
  }, []);

  // Namen & Bilder der Pets in der Rangliste
  const boardIds = [...new Set([...(data?.top ?? []), ...(data?.prev.top ?? [])].map((e) => e.petId))];
  const { data: boardPets } = useChainQuery(
    ["weeklyBoardPets", boardIds.join(",")],
    async (client, ct) => {
      const out: Record<string, { name: string; image: string }> = {};
      await Promise.all(
        boardIds.map(async (id) => {
          const v = await loadPet(client, ct, BigInt(id)).catch(() => null);
          if (v) out[id] = { name: v.name, image: v.image };
        }),
      );
      return out;
    },
    boardIds.length > 0,
  );

  // Belohnung der Vorwoche: Gebuehr + ob schon abgeholt (used[nonce] im Contract)
  const myPrev = (data?.prev.top ?? []).filter((e) => pets.some((p) => p.id.toString() === e.petId));
  const { data: claimInfo, refetch: refetchClaim } = useChainQuery(
    ["weeklyClaim", data?.prev.week, myPrev.map((e) => e.petId).join(",")],
    async (client, ct) => {
      if (!ct.PetProgression) return null;
      const fee = (await client.readContract({ ...ct.PetProgression, functionName: "battleFee", args: [0] })) as bigint;
      const used: Record<string, boolean> = {};
      for (const e of myPrev) {
        const nonce = BigInt(keccak256(toBytes(`bdl-weekly:${chainId}:${data!.prev.week}:${e.petId}`)));
        used[e.petId] = (await client.readContract({ ...ct.PetProgression, functionName: "used", args: [nonce] })) as boolean;
      }
      return { fee, used };
    },
    !!data && myPrev.length > 0,
  );

  // Wochen-Liga (Contract WeeklyLeague): Pot, Startgeld, Abschluss der Vorwoche
  const { data: league, refetch: refetchLeague } = useChainQuery(
    ["weeklyLeague", data?.week, pet.id.toString()],
    async (client, ct) => {
      if (!ct.WeeklyLeague || !data) return null;
      const L = ct.WeeklyLeague;
      const read = (functionName: string, args: unknown[] = []) => client.readContract({ ...L, functionName, args });
      const [fee, enabled, pot, count, isIn, prevSettled] = await Promise.all([
        read("entryFee"),
        read("potEnabled"),
        read("pot", [BigInt(data.week)]),
        read("entrants", [BigInt(data.week)]),
        read("entered", [BigInt(data.week), pet.id]),
        read("settled", [BigInt(data.prev.week)]),
      ]);
      return {
        fee: fee as bigint,
        enabled: enabled as boolean,
        pot: pot as bigint,
        count: Number(count as bigint),
        entered: isIn as boolean,
        prevSettled: prevSettled as boolean,
      };
    },
    !!data,
  );

  async function enterLeague() {
    if (!c?.WeeklyLeague || !league) return;
    setErr(null);
    setOk(null);
    const done = await tx.send(t("league.enterTx", { fee: formatEther(league.fee) }), {
      ...c.WeeklyLeague,
      functionName: "enter",
      args: [pet.id],
      value: league.fee,
    });
    if (done) void refetchLeague();
  }

  async function settleLeague() {
    if (!c?.WeeklyLeague || !pc) return;
    setErr(null);
    setOk(null);
    setBusy(t("league.settling"));
    try {
      const j = (await gameApi({ op: "settleWeekly", chainId })) as {
        week: number;
        game: number;
        trophyPets: string[];
        potPets: string[];
        sig: `0x${string}`;
      };
      const args = [BigInt(j.week), j.game, j.trophyPets.map(BigInt), j.potPets.map(BigInt), j.sig] as const;
      if (mode === "caretaker") {
        const chain = config.chains.find((x) => x.id === chainId)!;
        await sendAsCaretaker({ pc, chain, target: c.WeeklyLeague, functionName: "settle", args: [...args] });
      } else {
        const done = await tx.send(t("league.settleTx"), { ...c.WeeklyLeague, functionName: "settle", args });
        if (!done) return;
      }
      setOk(t("league.settled"));
      void refetchLeague();
      void qc.invalidateQueries();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function claim(entry: BoardEntry) {
    if (!c?.PetProgression || !pc || !claimInfo) return;
    setErr(null);
    setOk(null);
    const xp = data!.rewards[entry.rank - 1];
    setBusy(t("weekly.claiming"));
    try {
      const j = (await gameApi({ op: "claimWeekly", chainId, petId: entry.petId, player: owner })) as { battleClaim: BattleClaim };
      const r = j.battleClaim.result;
      const args = [
        {
          player: r.player as Address,
          petId: BigInt(String(r.petId)),
          difficulty: Number(r.difficulty),
          won: Boolean(r.won),
          xp: Number(r.xp),
          focusStat: Number(r.focusStat),
          nonce: BigInt(String(r.nonce)),
          expiry: BigInt(String(r.expiry)),
        },
        j.battleClaim.sig,
      ] as const;
      if (mode === "caretaker") {
        const chain = config.chains.find((x) => x.id === chainId)!;
        await sendAsCaretaker({ pc, chain, target: c.PetProgression, functionName: "claimBattle", args: [...args], value: claimInfo.fee });
      } else {
        const done = await tx.send(t("weekly.rewardTx", { xp }), {
          ...c.PetProgression,
          functionName: "claimBattle",
          args,
          value: claimInfo.fee,
        });
        if (!done) return;
      }
      setOk(t("weekly.claimed", { xp }));
      void refetchClaim();
      void qc.invalidateQueries();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (!data) return err ? <StatusBanner kind="err">{err}</StatusBanner> : <p className="muted small">{t("weekly.loading")}</p>;

  const game = GAMES.find((g) => g.id === data.game);
  const gameName = (id: string) => t(`games.${id}` as "games.snake", { defaultValue: id });
  const left = Math.max(0, data.endsAt - now);
  const d = Math.floor(left / 86_400_000);
  const h = Math.floor((left % 86_400_000) / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  const timeLeft = d > 0 ? t("weekly.time.days", { d, h }) : h > 0 ? t("weekly.time.hours", { h, m }) : t("weekly.time.minutes", { m });
  const myBest = data.me.find((x) => x.petId === pet.id.toString());
  const isMine = (petId: string) => pets.some((p) => p.id.toString() === petId);

  if (playing && game) {
    return (
      <GameRound
        game={game}
        petId={pet.id.toString()}
        petImage={pet.image}
        player={owner}
        chainId={chainId}
        challenge
        backLabel={t("weekly.back")}
        onBack={() => {
          setPlaying(false);
          void refresh();
        }}
        onChallenge={() => void refresh()}
        onVoucher={mode === "wallet" ? (v, sig) => addGameVoucher(chainId, owner, v, sig) : undefined}
      />
    );
  }

  return (
    <div className="stack-sm weekly-panel">
      {mode === "caretaker" && busy && <TxStatus pending={busy} error={null} />}
      {mode === "wallet" && <TxStatus {...tx} />}
      {err && (
        <StatusBanner kind="err" onClose={() => setErr(null)}>
          {err}
        </StatusBanner>
      )}
      {ok && (
        <StatusBanner kind="ok" onClose={() => setOk(null)}>
          {ok}
        </StatusBanner>
      )}

      {/* Spiel der Woche */}
      <section className="weekly-hero" style={{ ["--gcol" as string]: game?.color ?? "#fde047" }}>
        <div className="row between wrap">
          <span className="xs muted">{t("weekly.gameOfWeek")}</span>
          <span className="badge gold">{t("weekly.endsIn", { time: timeLeft })}</span>
        </div>
        <div className="row" style={{ gap: 12 }}>
          <span className="arcade-card-icon" style={{ ["--gcol" as string]: game?.color }}>
            <PixelIcon name={game?.icon ?? "star"} size={30} />
          </span>
          <div className="grow">
            <strong className="pixel-font weekly-game-name">{gameName(data.game)}</strong>
            <div className="xs muted">{t("weekly.intro")}</div>
          </div>
        </div>
        <div className="small">
          {myBest ? (
            <Trans
              t={t}
              i18nKey="weekly.yourBest"
              values={{ name: pet.name, score: myBest.score, rank: myBest.rank }}
              components={{ b: <strong /> }}
            />
          ) : (
            t("weekly.notPlayed", { name: pet.name })
          )}
        </div>
        <button type="button" className="btn primary full weekly-play-btn" disabled={!game} onClick={() => setPlaying(true)}>
          <PixelIcon name="play" size={16} /> {t("weekly.play")}
        </button>
        {mode === "caretaker" && <div className="xs muted">{t("weekly.noXpOnPhone")}</div>}
      </section>

      {/* Preisgeld-Pot der laufenden Woche */}
      {league && (
        <section className="card mb-0 stack-sm">
          {league.enabled ? (
            <>
              <div className="small">
                <Trans
                  t={t}
                  i18nKey="league.pot"
                  values={{ amount: formatEther(league.pot), count: league.count }}
                  components={{ b: <strong /> }}
                />
              </div>
              {league.entered ? (
                <span className="badge ok">{t("league.entered", { name: pet.name })}</span>
              ) : mode === "wallet" ? (
                <>
                  <div className="xs muted">{t("league.potInfo", { fee: formatEther(league.fee), name: pet.name })}</div>
                  <button type="button" className="btn secondary" disabled={!!tx.pending} onClick={enterLeague}>
                    {t("league.enter", { fee: formatEther(league.fee) })}
                  </button>
                </>
              ) : (
                <div className="xs muted">{t("league.phoneEnter")}</div>
              )}
            </>
          ) : (
            <div className="xs muted">{t("league.potOff")}</div>
          )}
          <div className="xs muted">{t("league.trophyHint")}</div>
        </section>
      )}

      {/* Vorwoche abschliessen (Trophaeen + Preisgeld), danach Belohnung abholen */}
      {league && !league.prevSettled && data.prev.top.length > 0 && (
        <button type="button" className="btn primary full" disabled={!!busy || !!tx.pending} onClick={settleLeague}>
          <PixelIcon name="trophy" size={16} /> {t("league.settle", { week: data.prev.week })}
        </button>
      )}

      {/* Belohnung der Vorwoche */}
      {myPrev.length > 0 &&
        claimInfo &&
        myPrev.map((e) =>
          claimInfo.used[e.petId] ? (
            <div key={e.petId} className="badge ok">
              {t("weekly.alreadyClaimed")} · {boardPets?.[e.petId]?.name ?? `#${e.petId}`}
            </div>
          ) : (
            <button key={e.petId} type="button" className="btn primary full" disabled={!!busy || !!tx.pending} onClick={() => claim(e)}>
              <PixelIcon name="trophy" size={16} />{" "}
              {t("weekly.claim", { rank: e.rank, xp: data.rewards[e.rank - 1], fee: formatEther(claimInfo.fee) })}
            </button>
          ),
        )}

      {/* Rangliste */}
      <section className="card mb-0">
        <div className="row between wrap">
          <h3 style={{ margin: 0 }}>{t("weekly.board")}</h3>
          <span className="xs muted">
            {t("weekly.rewards", { first: data.rewards[0], second: data.rewards[1], third: data.rewards[2] })}
          </span>
        </div>
        {data.top.length === 0 ? (
          <p className="muted small mb-0">{t("weekly.empty")}</p>
        ) : (
          <ol className="weekly-board">
            {data.top.map((e) => {
              const bp = boardPets?.[e.petId];
              return (
                <li key={e.petId} className={`weekly-row ${isMine(e.petId) ? "mine" : ""} ${e.rank <= 3 ? `top${e.rank}` : ""}`}>
                  <span className="weekly-rank">{e.rank}</span>
                  {bp?.image ? <img src={bp.image} alt="" className="pixel weekly-avatar" /> : <span className="weekly-avatar" />}
                  <span className="grow weekly-name">
                    {bp?.name ?? `#${e.petId}`}
                    {isMine(e.petId) && <span className="badge ok">{t("weekly.mine")}</span>}
                  </span>
                  <strong className="weekly-score">{t("weekly.points", { score: e.score })}</strong>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Vorwoche (Ruhmeshalle) */}
      <section className="card subtle mb-0">
        <strong className="small">{t("weekly.lastWeek", { game: gameName(data.prev.game) })}</strong>
        {data.prev.top.length === 0 ? (
          <p className="xs muted mb-0">{t("weekly.lastWeekEmpty")}</p>
        ) : (
          <div className="row wrap" style={{ gap: 8, marginTop: 6 }}>
            {data.prev.top.map((e) => (
              <span key={e.petId} className={`weekly-podium top${e.rank}`}>
                <PixelIcon name="trophy" size={12} /> {e.rank}. {boardPets?.[e.petId]?.name ?? `#${e.petId}`} ·{" "}
                {t("weekly.points", { score: e.score })}
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

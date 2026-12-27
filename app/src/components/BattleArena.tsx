import { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { apiErrorText, fmtNumber } from "../i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useChainId, usePublicClient } from "wagmi";
import { formatEther, keccak256, parseEther, toBytes, type Address } from "viem";
import { slotItem, useContracts } from "../contracts";
import { config } from "../wagmi";
import { friendlyError, loadPet, useChainQuery, useTx, type PetView } from "../hooks";
import { loadPlayerNicknames } from "../playerNames";
import { sendAsCaretaker } from "../caretaker";
import { API_BASE } from "../native";
import { StatusBanner, TxStatus } from "./common";
import { PixelIcon } from "./PixelIcons";
import { sfx } from "../sfx";
import { VampireBossArena } from "./VampireBossArena";
import { VARIANT_FILTERS, getBossSprites } from "./VampireBossSprites";
import {
  ARENA_UPGRADES,
  BOSSES,
  ENDLESS,
  bossMaxHpFor,
  endlessSkin,
  endlessVariant,
  type ArenaFinishPayload,
  type ArenaSummary,
  type BossDifficulty,
} from "../../api/_battle";
import { WEEKLY_REWARD_XP, endlessWeeklyClaimNonceKey, weekEnd, weeklyXpChunks } from "../../api/_challenge";

/** Rendert den echten 16-Bit Pixel-Art Boss-Sprite als gestochen scharfe Vorschau auf der Boss-Karte */
export function BossSpritePreview({
  difficulty,
  variant = 0,
  size,
}: {
  difficulty: BossDifficulty | number;
  variant?: number;
  size?: number;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const sp = getBossSprites(difficulty).bossF1;
    cv.width = sp.width;
    cv.height = sp.height;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.filter = variant > 0 ? (VARIANT_FILTERS[variant] ?? "none") : "none";
    ctx.drawImage(sp, 0, 0);
    ctx.filter = "none";
  }, [difficulty, variant]);
  return (
    <canvas
      ref={ref}
      className="boss-sprite-canvas pixel"
      style={size ? { width: size, height: size } : undefined}
      aria-hidden="true"
    />
  );
}

type BattleClaim = {
  result: {
    player: Address;
    petId: string;
    difficulty: number;
    won: boolean;
    xp: number;
    focusStat: number;
    nonce: string;
    expiry: string;
  };
  sig: `0x${string}`;
};

type FallbackVoucher = {
  v: { player: Address; petId: string; kind: number; xp: number; nonce: string; expiry: string; chainId: number };
  sig: `0x${string}`;
};

type ActiveRun = {
  token: string;
  difficulty: BossDifficulty;
  petMaxHp: number;
  bossMaxHp: number;
  stats: [number, number, number, number];
  equipCount: number;
  endless?: boolean;
};

type EndlessEntry = { rank: number; petId: string; wave: number; kills: number };

/** Wochen-Rangliste Boss-Endlos (Server: api/battle.ts op endlessBoard + claimEndlessWeekly) */
function EndlessBoard({
  pet,
  owner,
  mode,
  refreshKey,
}: {
  pet: PetView;
  owner: Address;
  mode: "wallet" | "caretaker";
  refreshKey: number;
}) {
  const { t } = useTranslation("boss");
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const tx = useTx();
  const [busy, setBusy] = useState<string | null>(null);
  const [claimErr, setClaimErr] = useState<string | null>(null);
  const [claimOk, setClaimOk] = useState<string | null>(null);
  const [data, setData] = useState<{
    week: number;
    prevWeek?: number;
    endsAt?: number;
    rewards?: readonly number[];
    top: EndlessEntry[];
    prev: EndlessEntry[];
    me: EndlessEntry[];
  } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(i);
  }, []);
  useEffect(() => {
    let stale = false;
    fetch(`${API_BASE}/api/battle`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "endlessBoard", chainId, petIds: [pet.id.toString()] }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => !stale && j && setData(j))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [chainId, pet.id, refreshKey]);
  const ids = [...new Set([...(data?.top ?? []), ...(data?.prev ?? [])].map((e) => e.petId))];
  const { data: names } = useChainQuery(
    ["endlessBoardPets", ids.join(",")],
    async (client, ct) => {
      const out: Record<string, { name: string; image: string; owner: string }> = {};
      await Promise.all(
        ids.map(async (id) => {
          const v = await loadPet(client, ct, BigInt(id)).catch(() => null);
          if (v) out[id] = { name: v.name, image: v.image, owner: v.owner };
        }),
      );
      return out;
    },
    ids.length > 0,
  );

  const rewards = data?.rewards ?? WEEKLY_REWARD_XP;
  const prevWeek = data ? (data.prevWeek ?? data.week - 1) : null;
  const myPrevEntry = data?.prev.find((e) => e.petId === pet.id.toString()) ?? null;

  const { data: claimInfo, refetch: refetchClaim } = useChainQuery(
    ["endlessWeeklyClaim", prevWeek, myPrevEntry?.petId],
    async (client, ct) => {
      if (prevWeek === null || !myPrevEntry) return null;
      if (ct.WeeklyRewards) {
        const nonce = BigInt(keccak256(toBytes(endlessWeeklyClaimNonceKey(chainId, prevWeek, myPrevEntry.petId, 0))));
        const done = (await client.readContract({ ...ct.WeeklyRewards, functionName: "used", args: [nonce] })) as boolean;
        return { direct: true as const, fee: 0n, states: [done], roomToday: 9999 };
      }
      const prog = ct.PetProgression;
      if (!prog) return null;
      const fee = (await client.readContract({ ...prog, functionName: "battleFee", args: [0] })) as bigint;
      const todayUtc = Math.floor(Date.now() / 86_400_000);
      const chunks = weeklyXpChunks(rewards[myPrevEntry.rank - 1] ?? 0);
      const [states, bDay, bXp] = await Promise.all([
        Promise.all(
          chunks.map(async (_, idx) => {
            const nonce = BigInt(keccak256(toBytes(endlessWeeklyClaimNonceKey(chainId, prevWeek, myPrevEntry.petId, idx))));
            return (await client.readContract({ ...prog, functionName: "used", args: [nonce] })) as boolean;
          }),
        ),
        client.readContract({ ...prog, functionName: "battleDayOf", args: [BigInt(myPrevEntry.petId)] }) as Promise<bigint>,
        client.readContract({ ...prog, functionName: "battleXpToday", args: [BigInt(myPrevEntry.petId)] }) as Promise<bigint>,
      ]);
      const roomToday = Number(bDay) === todayUtc ? Math.max(0, 900 - Number(bXp)) : 900;
      return { direct: false as const, fee, states, roomToday };
    },
    !!data && !!myPrevEntry,
  );

  async function claimWeeklyPrize(entry: EndlessEntry) {
    if ((!c?.WeeklyRewards && !c?.PetProgression) || !pc || !claimInfo) return;
    setClaimErr(null);
    setClaimOk(null);
    setBusy(t("select.sendingReward"));
    try {
      const res = await fetch(`${API_BASE}/api/battle`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "claimEndlessWeekly", chainId, petId: entry.petId, player: owner }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(apiErrorText(j, t("select.httpError", { status: res.status })));

      if (j.directReward && c.WeeklyRewards) {
        const dr = j.directReward as { reward: Record<string, string | number>; sig: `0x${string}` };
        const totalXp = Number(dr.reward.xp);
        const args = [
          {
            player: dr.reward.player as Address,
            petId: BigInt(String(dr.reward.petId)),
            xp: totalXp,
            focusStat: Number(dr.reward.focusStat),
            nonce: BigInt(String(dr.reward.nonce)),
            expiry: BigInt(String(dr.reward.expiry)),
          },
          dr.sig,
        ] as const;
        if (mode === "caretaker") {
          const chain = config.chains.find((x) => x.id === chainId)!;
          await sendAsCaretaker({ pc, chain, target: c.WeeklyRewards, functionName: "claimReward", args: [...args] });
          setClaimOk(t("endless.claimed", { xp: totalXp }));
        } else {
          const done = await tx.send(t("endless.rewardTx", { xp: totalXp }), {
            ...c.WeeklyRewards,
            functionName: "claimReward",
            args,
          });
          if (done) setClaimOk(t("endless.claimed", { xp: totalXp }));
        }
        void refetchClaim();
        void qc.invalidateQueries();
        return;
      }

      if (!c.PetProgression) return;
      const claims = (j.battleClaims ?? (j.battleClaim ? [j.battleClaim] : [])) as BattleClaim[];
      let roomLeft = claimInfo.roomToday;
      let creditedXp = 0;
      for (let i = 0; i < claims.length; i++) {
        if (claimInfo.states[i]) continue;
        const bc = claims[i];
        const partXp = Number(bc.result.xp);
        if (roomLeft < partXp) break;
        roomLeft -= partXp;
        const args = [
          {
            player: bc.result.player,
            petId: BigInt(bc.result.petId),
            difficulty: Number(bc.result.difficulty),
            won: Boolean(bc.result.won),
            xp: partXp,
            focusStat: Number(bc.result.focusStat),
            nonce: BigInt(bc.result.nonce),
            expiry: BigInt(bc.result.expiry),
          },
          bc.sig,
        ] as const;
        if (mode === "caretaker") {
          const chain = config.chains.find((x) => x.id === chainId)!;
          await sendAsCaretaker({
            pc,
            chain,
            target: c.PetProgression,
            functionName: "claimBattle",
            args: [...args],
            value: claimInfo.fee,
          });
        } else {
          const done = await tx.send(t("endless.rewardTx", { xp: partXp }), {
            ...c.PetProgression,
            functionName: "claimBattle",
            args,
            value: claimInfo.fee,
          });
          if (!done) break;
        }
        creditedXp += partXp;
      }
      if (creditedXp > 0) setClaimOk(t("endless.claimed", { xp: creditedXp }));
      void refetchClaim();
      void qc.invalidateQueries();
    } catch (e) {
      setClaimErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  if (!data) return null;
  const endsAt = data.endsAt ?? weekEnd(data.week);
  const left = Math.max(0, endsAt - now);
  const d = Math.floor(left / 86_400_000);
  const h = Math.floor((left % 86_400_000) / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  const timeLeft =
    d > 0
      ? t("endless.time.days", { d, h })
      : h > 0
        ? t("endless.time.hours", { h, m })
        : t("endless.time.minutes", { m });
  const mine = data.me[0];
  const fullPrevXp = myPrevEntry ? (rewards[myPrevEntry.rank - 1] ?? 0) : 0;
  const prevChunks = myPrevEntry ? (claimInfo?.direct ? [fullPrevXp] : weeklyXpChunks(fullPrevXp)) : [];
  const remChunks = myPrevEntry && claimInfo ? prevChunks.filter((_, idx) => !claimInfo.states[idx]) : [];
  const remXp = remChunks.reduce((sum, x) => sum + x, 0);
  let availRoom = claimInfo?.roomToday ?? 900;
  const claimableNow = remChunks.filter((x) => {
    if (availRoom < x) return false;
    availRoom -= x;
    return true;
  });
  const claimableXp = claimableNow.reduce((sum, x) => sum + x, 0);

  return (
    <section className="card mb-0 endless-board-card">
      <div className="row between wrap" style={{ gap: 8, alignItems: "center" }}>
        <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 6 }}>
          <PixelIcon name="trophy" size={16} />
          <span>{t("endless.board")}</span>
        </h3>
        <span className="badge gold">{t("endless.endsIn", { time: timeLeft })}</span>
        <span className="xs muted">
          {t("endless.rewards", { first: rewards[0], second: rewards[1], third: rewards[2] })}
        </span>
        {mine && (
          <span className="badge gold">
            {t("endless.yourBest", { name: pet.name, wave: mine.wave, rank: mine.rank })}
          </span>
        )}
      </div>
      {claimErr && (
        <StatusBanner kind="err" onClose={() => setClaimErr(null)}>
          {claimErr}
        </StatusBanner>
      )}
      {claimOk && (
        <StatusBanner kind="ok" onClose={() => setClaimOk(null)}>
          {claimOk}
        </StatusBanner>
      )}
      <TxStatus {...tx} />
      {myPrevEntry && claimInfo && (
        <div style={{ marginTop: 8 }}>
          {remChunks.length === 0 ? (
            <div className="badge ok">
              ✓ {t("endless.alreadyClaimed")} · {names?.[myPrevEntry.petId]?.name ?? pet.name}
            </div>
          ) : claimableNow.length === 0 ? (
            <div className="badge gold">{t("endless.dailyCapReached", { xp: remXp })}</div>
          ) : (
            <button
              type="button"
              className="btn primary full"
              disabled={!!busy || !!tx.pending}
              onClick={() => claimWeeklyPrize(myPrevEntry)}
            >
              <PixelIcon name="trophy" size={16} />{" "}
              {claimInfo.direct
                ? t("endless.claimDirect", { rank: myPrevEntry.rank, xp: claimableXp })
                : claimableNow.length > 1
                  ? t("endless.claimMulti", {
                      rank: myPrevEntry.rank,
                      xp: claimableXp,
                      count: claimableNow.length,
                      fee: formatEther(claimInfo.fee),
                    })
                  : t("endless.claim", {
                      rank: myPrevEntry.rank,
                      xp: claimableXp,
                      fee: formatEther(claimInfo.fee),
                    })}
            </button>
          )}
        </div>
      )}
      {(() => {
        const nicks = loadPlayerNicknames();
        const visibleTop = names
          ? data.top.filter((e) => !!names[e.petId]).map((e, i) => ({ ...e, rank: i + 1 }))
          : data.top;
        if (visibleTop.length === 0) return <p className="muted small mb-0">{t("endless.empty")}</p>;
        return (
          <ol className="weekly-board">
            {visibleTop.map((e) => {
              const info = names?.[e.petId];
              const nick = info?.owner ? nicks[info.owner.toLowerCase()] : "";
              return (
                <li
                  key={e.petId}
                  className={`weekly-row ${e.petId === pet.id.toString() ? "mine" : ""} ${e.rank <= 3 ? `top${e.rank}` : ""}`}
                >
                  <span className="weekly-rank">{e.rank}</span>
                  {info?.image ? (
                    <img src={info.image} alt="" className="pixel weekly-avatar" />
                  ) : (
                    <span className="weekly-avatar" />
                  )}
                  <span className="grow weekly-name">
                    {info?.name ?? `#${e.petId}`}
                    {nick ? <span className="xs muted"> · {nick}</span> : null}
                  </span>
                  <strong className="weekly-score">{t("endless.row", { wave: e.wave, kills: e.kills })}</strong>
                </li>
              );
            })}
          </ol>
        );
      })()}
      {(() => {
        const visiblePrev = names
          ? data.prev.filter((e) => !!names[e.petId]).map((e, i) => ({ ...e, rank: i + 1 }))
          : data.prev;
        if (visiblePrev.length === 0) return null;
        return (
          <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
            <span className="xs muted">{t("endless.lastWeek")}:</span>
            {visiblePrev.map((e) => (
              <span key={e.petId} className={`weekly-podium top${e.rank}`}>
                <PixelIcon name="trophy" size={12} /> {e.rank}. {names?.[e.petId]?.name ?? `#${e.petId}`} ·{" "}
                {t("endless.row", { wave: e.wave, kills: e.kills })}
              </span>
            ))}
          </div>
        );
      })()}
    </section>
  );
}

/**
 * Echtzeit Top-Down Boss-Arena (Vampire-Survivors-Style) – funktioniert am PC (WASD/Maus + MetaMask)
 * und auf dem Handy (Touch + Caretaker).
 */
export function BattleArena({
  pet,
  owner,
  mode,
}: {
  pet: PetView;
  owner: Address;
  mode: "wallet" | "caretaker";
}) {
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const tx = useTx();

  const [difficulty, setDifficulty] = useState<BossDifficulty>(0);
  const [run, setRun] = useState<ActiveRun | null>(null);
  const [summary, setSummary] = useState<ArenaSummary | null>(null);
  const [claimData, setClaimData] = useState<{ battleClaim: BattleClaim | null; fallbackVoucher: FallbackVoucher | null } | null>(
    null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [endlessRun, setEndlessRun] = useState(false);
  const [endlessResult, setEndlessResult] = useState<{ wave: number; rank: number } | null>(null);
  const [boardKey, setBoardKey] = useState(0);

  // Endlos: Gebuehr/Belohnung laufen ueber die Gebuehrenstufe ENDLESS.feeTier
  const boss = BOSSES[endlessRun ? ENDLESS.feeTier : difficulty];
  const { t } = useTranslation(["boss", "common"]);
  const bossText = (d: number, field: "name" | "desc") =>
    t(`bosses.${d}.${field}` as "bosses.0.name", { defaultValue: BOSSES[d]?.[field] ?? "" });
  const s0 = Number(pet.pet.stats[0]);
  const s1 = Number(pet.pet.stats[1]);
  const s2 = Number(pet.pet.stats[2]);
  const s3 = Number(pet.pet.stats[3]);
  const statsTuple = useMemo<[number, number, number, number]>(() => [s0, s1, s2, s3], [s0, s1, s2, s3]);

  const equipCount = useMemo(() => {
    let n = 0;
    for (let s = 0; s < 7; s++) {
      if (slotItem(pet.pet.equipped, pet.worn, s) > 0) n++;
    }
    return n;
  }, [pet.pet.equipped, pet.worn]);

  async function startBattle(diff: BossDifficulty, endless = false) {
    setDifficulty(diff);
    setEndlessRun(endless);
    setEndlessResult(null);
    setErr(null);
    setOk(null);
    setSummary(null);
    setClaimData(null);
    setBusy(t("select.starting"));
    try {
      const res = await fetch(`${API_BASE}/api/battle`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "start",
          difficulty: diff,
          petId: pet.id.toString(),
          player: owner,
          chainId,
          stats: statsTuple,
          equipCount,
          endless,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(apiErrorText(j, t("select.httpError", { status: res.status })));
      sfx.tap();
      setRun({
        token: j.token,
        difficulty: diff,
        petMaxHp: j.petMaxHp ?? 110,
        bossMaxHp: j.bossMaxHp ?? bossMaxHpFor(diff, statsTuple),
        stats: [...statsTuple] as [number, number, number, number],
        equipCount,
        endless,
      });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function handleArenaFinish(payload: ArenaFinishPayload) {
    if (!run) return;
    const tok = run.token;
    setRun(null);
    setBusy(t("select.evaluating"));
    setErr(null);
    try {
      const res = await fetch(`${API_BASE}/api/battle`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "finish_arena", token: tok, ...payload }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(apiErrorText(j, t("select.httpError", { status: res.status })));
      setSummary(j.summary as ArenaSummary);
      if (j.endless) {
        setEndlessResult(j.endless as { wave: number; rank: number });
        setBoardKey((k) => k + 1);
      }
      setClaimData({ battleClaim: j.battleClaim ?? null, fallbackVoucher: j.fallbackVoucher ?? null });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function submitReward() {
    if (!claimData || !c) return;
    setErr(null);
    setOk(null);
    setBusy(t("select.sendingReward"));
    try {
      if (claimData.battleClaim && c.PetProgression) {
        const bc = claimData.battleClaim;
        const args = [
          {
            player: bc.result.player,
            petId: BigInt(bc.result.petId),
            difficulty: bc.result.difficulty,
            won: bc.result.won,
            xp: bc.result.xp,
            focusStat: bc.result.focusStat,
            nonce: BigInt(bc.result.nonce),
            expiry: BigInt(bc.result.expiry),
          },
          bc.sig,
        ] as const;
        const value = parseEther(boss.feeEth);

        if (mode === "caretaker") {
          const chain = config.chains.find((x) => x.id === chainId)!;
          await sendAsCaretaker({
            pc,
            chain,
            target: c.PetProgression,
            functionName: "claimBattle",
            args: [...args],
            value,
          });
          setOk(t("select.credited", { xp: bc.result.xp }));
          setClaimData(null);
          qc.invalidateQueries();
        } else {
          const done = await tx.send(t("select.rewardTx", { xp: bc.result.xp }), {
            ...c.PetProgression,
            functionName: "claimBattle",
            args,
            value,
          });
          if (done) {
            setOk(t("select.credited", { xp: bc.result.xp }));
            setClaimData(null);
          }
        }
      } else if (claimData.fallbackVoucher && mode === "wallet") {
        const fv = claimData.fallbackVoucher;
        const done = await tx.send(t("select.xpTx", { xp: fv.v.xp }), {
          ...c.PetGames,
          functionName: "claim",
          args: [
            [
              {
                player: fv.v.player,
                petId: BigInt(fv.v.petId),
                kind: fv.v.kind,
                xp: fv.v.xp,
                nonce: BigInt(fv.v.nonce),
                expiry: BigInt(fv.v.expiry),
              },
            ],
            [fv.sig],
          ],
        });
        if (done) {
          setOk(t("select.credited", { xp: fv.v.xp }));
          setClaimData(null);
        }
      } else {
        setErr(t("select.noProgression"));
      }
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="battle-box stack">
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
      <TxStatus {...tx} />

      {/* 1) BOSS-AUSWAHL */}
      {!run && !summary && (
        <>
          <div className="muted boss-intro-copy" style={{ fontSize: 13 }}>
            <Trans t={t} i18nKey="select.intro" values={{ pet: pet.name }} components={{ b: <strong /> }} />
          </div>

          <div className="hybrid-deck-banner">
            <PixelIcon name={equipCount > 0 ? "crown" : "bag"} size={16} />
            {equipCount > 0 ? (
              <span>
                <Trans t={t} i18nKey="select.perks" values={{ count: equipCount }} components={{ b: <strong /> }} />
                {equipCount >= 1 && t("select.perkFire")}
                {equipCount >= 3 && t("select.perkShield")}
                {equipCount >= 5 && t("select.perkDamage")}
              </span>
            ) : (
              <span>{t("select.perkTip", { pet: pet.name })}</span>
            )}
          </div>

          <button
            type="button"
            className="boss-card endless-card"
            disabled={!!busy}
            onClick={() => startBattle(0, true)}
          >
            <div className="boss-card-top">
              <span className="boss-stars">∞</span>
              <span className="boss-tier-tag tier-nightmare">{t("endless.title")}</span>
            </div>
            <div className="boss-desc">{t("endless.desc")}</div>
            <div className="boss-card-foot">
              <span className="badge ok">{t("endless.rewardInfo", { max: ENDLESS.maxXp })}</span>
              <span className="boss-cta">{t("endless.fight")}</span>
            </div>
          </button>

          <EndlessBoard pet={pet} owner={owner} mode={mode} refreshKey={boardKey} />

          <h3 className="small muted" style={{ margin: "6px 0 0", letterSpacing: "0.04em", textTransform: "uppercase" }}>
            {t("select.campaignTitle")}
          </h3>

          <div className="boss-grid">
            {BOSSES.map((b) => {
              const tierCls =
                b.difficulty === 0
                  ? "tier-easy"
                  : b.difficulty === 1
                    ? "tier-mid"
                    : b.difficulty === 2
                      ? "tier-hard"
                      : "tier-nightmare";
              const tierLabel = t(`select.tiers.${b.difficulty}` as "select.tiers.0");
              const stars =
                b.difficulty === 3 ? "★★★★" : "★".repeat(b.difficulty + 1) + "☆".repeat(2 - b.difficulty);
              const maxWinXp = Math.min(300, b.baseWinXp + 20 + b.difficulty * 8);
              return (
                <button
                  key={b.difficulty}
                  type="button"
                  className={`boss-card ${tierCls} ${difficulty === b.difficulty ? "active" : ""}`}
                  disabled={!!busy}
                  onClick={() => startBattle(b.difficulty)}
                >
                  <div className="boss-card-top">
                    <span className="boss-stars">{stars}</span>
                    <span className={`boss-tier-tag ${tierCls}`}>{tierLabel}</span>
                  </div>
                  <div className="boss-sprite-wrap">
                    <BossSpritePreview difficulty={b.difficulty} />
                  </div>
                  <div className="boss-name">{bossText(b.difficulty, "name")}</div>
                  <div className="boss-desc">{bossText(b.difficulty, "desc")}</div>
                  <div className="boss-meta">
                    <span className="badge">{t("select.hp", { hp: bossMaxHpFor(b.difficulty, statsTuple) })}</span>
                    <span className="badge ok">
                      {b.baseWinXp === maxWinXp
                        ? t("select.xp", { xp: maxWinXp })
                        : t("select.xpRange", { min: b.baseWinXp, max: maxWinXp })}
                    </span>
                  </div>
                  <div className="boss-card-foot">
                    <span className="boss-fee">{b.feeEth} ETH</span>
                    <span className="boss-cta">{t("select.fight")}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* 2) AKTIVE LIVE BOSS-ARENA */}
      {run && (
        <VampireBossArena
          key={run.token}
          difficulty={run.difficulty}
          petName={pet.name}
          petImage={pet.image}
          petStats={run.stats}
          petMaxHp={run.petMaxHp}
          bossMaxHp={run.bossMaxHp}
          equipCount={run.equipCount}
          endless={run.endless}
          onFinish={handleArenaFinish}
          onCancel={() => setRun(null)}
        />
      )}

      {/* 3) KAMPF-ERGEBNIS */}
      {summary && (() => {
        const groupedUpgrades = Object.entries(
          summary.upgradesPicked.reduce<Record<string, number>>((acc, id) => {
            acc[id] = (acc[id] ?? 0) + 1;
            return acc;
          }, {}),
        );
        const petHpPct = Math.max(0, Math.min(100, Math.round((summary.petHp / Math.max(1, summary.petMaxHp)) * 100)));
        const bossHpPct = Math.max(0, Math.min(100, Math.round((summary.bossHp / Math.max(1, summary.bossMaxHp)) * 100)));
        const resWave = endlessRun ? (summary.wave ?? endlessResult?.wave ?? 1) : null;
        const resSkin = resWave !== null ? endlessSkin(resWave) : difficulty;
        const resVariant = resWave !== null ? endlessVariant(resWave) : 0;
        const resBossName =
          (resVariant > 0 ? t(`endless.variants.${resVariant}` as "endless.variants.1") : "") +
          bossText(resSkin, "name");
        return (
          <div className={`battle-result-card ${summary.won ? "win" : "lose"}`}>
            <div className="brc-stage">
              <div className={`brc-side ${summary.won ? "victor" : "fallen"}`}>
                <div className="brc-avatar-frame pet">
                  <img src={pet.image} alt={pet.name} className="brc-pet-img pixel" />
                </div>
                <strong className="brc-side-name">{pet.name}</strong>
                <div className="brc-side-hp">
                  <div className="rpg-hp-bar">
                    <div className="rpg-hp-fill pet-fill" style={{ width: `${petHpPct}%` }} />
                  </div>
                  <span className="xs muted">{t("result.hp", { hp: summary.petHp, max: summary.petMaxHp })}</span>
                </div>
              </div>

              <div className="brc-center">
                <div className={`brc-eyebrow ${summary.won ? "win" : "lose"}`}>
                  <PixelIcon name={summary.won ? "trophy" : "grave"} size={15} />
                  <span>{summary.won ? t("result.won") : t("result.lost")}</span>
                </div>
                <h3 className="brc-title">
                  {endlessResult
                    ? t("endless.resultTitle", { wave: endlessResult.wave })
                    : summary.won
                      ? t("result.bossDefeated", { boss: bossText(difficulty, "name") })
                      : t("result.defeatedBy", { boss: bossText(difficulty, "name") })}
                </h3>
                {endlessResult && <div className="xs muted">{t("endless.rank", { rank: endlessResult.rank })}</div>}
                <div className="brc-xp-hero">
                  <PixelIcon name="star" size={16} />
                  <span>+{summary.xp} XP</span>
                </div>
              </div>

              <div className={`brc-side ${summary.won ? "fallen" : "victor"}`}>
                <div className="brc-avatar-frame boss">
                  <BossSpritePreview difficulty={resSkin} variant={resVariant} size={74} />
                </div>
                <strong className="brc-side-name">{resBossName}</strong>
                <div className="brc-side-hp">
                  <div className="rpg-hp-bar">
                    <div className="rpg-hp-fill boss-fill" style={{ width: `${bossHpPct}%` }} />
                  </div>
                  <span className="xs muted">{t("result.hp", { hp: summary.bossHp, max: summary.bossMaxHp })}</span>
                </div>
              </div>
            </div>

            <div className="brc-stats-grid">
              <div className="brc-stat">
                <span className="brc-stat-label">{t("result.time")}</span>
                <strong className="brc-stat-val">{Math.round(summary.elapsedMs / 1000)}s</strong>
              </div>
              <div className="brc-stat">
                <span className="brc-stat-label">{t("result.arenaLevel")}</span>
                <strong className="brc-stat-val">{t("common:level", { level: summary.levelReached })}</strong>
              </div>
              <div className="brc-stat">
                <span className="brc-stat-label">{t("result.damage")}</span>
                <strong className="brc-stat-val">{fmtNumber(summary.dmgDealt)}</strong>
              </div>
              <div className="brc-stat">
                <span className="brc-stat-label">{t("result.minions")}</span>
                <strong className="brc-stat-val">{summary.kills}</strong>
              </div>
            </div>

            {groupedUpgrades.length > 0 && (
              <div className="brc-build">
                <div className="brc-build-label">{t("result.build", { count: summary.upgradesPicked.length })}</div>
                <div className="va-active-upgrades" style={{ justifyContent: "center" }}>
                  {groupedUpgrades.map(([uid, count]) => {
                    const def = ARENA_UPGRADES.find((u) => u.id === uid);
                    if (!def) return null;
                    return (
                      <span key={uid} className="va-up-chip" style={{ borderColor: def.color }}>
                        <PixelIcon name={def.icon} size={12} />{" "}
                        {t(`upgrades.${def.id}.name` as "upgrades.multishot.name", { defaultValue: def.name })}
                        {count > 1 && <strong style={{ color: def.color, marginLeft: 3 }}>×{count}</strong>}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="brc-actions">
              {claimData && (
                <button type="button" className="btn primary brc-claim-btn" disabled={!!busy} onClick={submitReward}>
                  <PixelIcon name="star" size={14} /> {busy ?? t("result.claim", { xp: summary.xp, fee: boss.feeEth })}
                </button>
              )}
              <div className="brc-actions-secondary">
                {summary.won && !endlessRun && difficulty < 3 && (
                  <button
                    type="button"
                    className={claimData ? "btn secondary" : "btn primary"}
                    disabled={!!busy}
                    onClick={() => {
                      const nextDiff = (difficulty + 1) as BossDifficulty;
                      setSummary(null);
                      setClaimData(null);
                      startBattle(nextDiff);
                    }}
                  >
                    {t("result.nextBoss")}
                  </button>
                )}
                <button
                  type="button"
                  className="btn secondary"
                  disabled={!!busy}
                  onClick={() => {
                    setSummary(null);
                    setClaimData(null);
                    startBattle(difficulty, endlessRun);
                  }}
                >
                  {t("result.again")}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    setSummary(null);
                    setClaimData(null);
                    setOk(null);
                    setErr(null);
                  }}
                >
                  {t("result.allBosses")}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

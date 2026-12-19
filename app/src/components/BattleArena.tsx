import { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { apiErrorText, fmtNumber } from "../i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useChainId, usePublicClient } from "wagmi";
import { parseEther, type Address } from "viem";
import { slotItem, useContracts } from "../contracts";
import { config } from "../wagmi";
import { useTx, type PetView } from "../hooks";
import { sendAsCaretaker } from "../caretaker";
import { API_BASE } from "../native";
import { StatusBanner, TxStatus } from "./common";
import { PixelIcon } from "./PixelIcons";
import { sfx } from "../sfx";
import { VampireBossArena } from "./VampireBossArena";
import { getBossSprites } from "./VampireBossSprites";
import {
  ARENA_UPGRADES,
  BOSSES,
  bossMaxHpFor,
  type ArenaFinishPayload,
  type ArenaSummary,
  type BossDifficulty,
} from "../../api/_battle";

/** Rendert den echten 16-Bit Pixel-Art Boss-Sprite als gestochen scharfe Vorschau auf der Boss-Karte */
export function BossSpritePreview({ difficulty, size }: { difficulty: BossDifficulty; size?: number }) {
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
    ctx.drawImage(sp, 0, 0);
  }, [difficulty]);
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
};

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

  const boss = BOSSES[difficulty];
  const { t } = useTranslation(["boss", "common"]);
  const bossText = (d: number, field: "name" | "desc") =>
    t(`bosses.${d}.${field}` as "bosses.0.name", { defaultValue: BOSSES[d][field] });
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

  async function startBattle(diff: BossDifficulty) {
    setDifficulty(diff);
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
      });
    } catch (e) {
      setErr((e as Error).message);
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
      setClaimData({ battleClaim: j.battleClaim ?? null, fallbackVoucher: j.fallbackVoucher ?? null });
    } catch (e) {
      setErr((e as Error).message);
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
      setErr((e as Error).message);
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
                  {summary.won
                    ? t("result.bossDefeated", { boss: bossText(difficulty, "name") })
                    : t("result.defeatedBy", { boss: bossText(difficulty, "name") })}
                </h3>
                <div className="brc-xp-hero">
                  <PixelIcon name="star" size={16} />
                  <span>+{summary.xp} XP</span>
                </div>
              </div>

              <div className={`brc-side ${summary.won ? "fallen" : "victor"}`}>
                <div className="brc-avatar-frame boss">
                  <BossSpritePreview difficulty={difficulty} size={74} />
                </div>
                <strong className="brc-side-name">{bossText(difficulty, "name")}</strong>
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
                {summary.won && difficulty < 3 && (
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
                    startBattle(difficulty);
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

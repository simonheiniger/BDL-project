import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useChainId, usePublicClient } from "wagmi";
import { parseEther, type Address } from "viem";
import { useContracts } from "../contracts";
import { config } from "../wagmi";
import { useTx, type PetView } from "../hooks";
import { sendAsCaretaker } from "../caretaker";
import { API_BASE } from "../native";
import { StatusBanner, TxStatus } from "./common";
import { PixelIcon, type PixelIconName } from "./PixelIcons";
import { sfx } from "../sfx";
import {
  BATTLE_MOVES,
  BOSSES,
  type ArenaModifier,
  type BattleMove,
  type BattleSummary,
  type RoundLog,
} from "../../api/_battle";

const MOVE_ICON: readonly PixelIconName[] = ["sword", "bolt", "brain", "shield", "flame"];
const BOSS_ICON: readonly PixelIconName[] = ["slime", "golem", "dragon"];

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

type LiveState = {
  round: number;
  maxRounds: number;
  cue: string;
  isFrostBreath: boolean;
  petHp: number;
  petMaxHp: number;
  bossHp: number;
  bossMaxHp: number;
  energy: number;
  combo: number;
  armorBroken: boolean;
  enraged: boolean;
  modifier: ArenaModifier | null;
  lastRound: RoundLog | null;
};

/**
 * Wiederverwendbare PvE-Taktikkampf-Arena – funktioniert am PC (MetaMask) und auf dem Handy (Caretaker).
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

  const [difficulty, setDifficulty] = useState<0 | 1 | 2>(0);
  const [token, setToken] = useState<string | null>(null);
  const [live, setLive] = useState<LiveState | null>(null);
  const [fx, setFx] = useState<{ key: number; petHit: boolean; bossHit: boolean; crit: boolean; ult: boolean } | null>(null);
  const [summary, setSummary] = useState<BattleSummary | null>(null);
  const [claimData, setClaimData] = useState<{ battleClaim: BattleClaim | null; fallbackVoucher: FallbackVoucher | null } | null>(
    null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const boss = BOSSES[difficulty];
  const statsTuple: [number, number, number, number] = [
    Number(pet.pet.stats[0]),
    Number(pet.pet.stats[1]),
    Number(pet.pet.stats[2]),
    Number(pet.pet.stats[3]),
  ];

  async function startBattle(diff: 0 | 1 | 2) {
    setDifficulty(diff);
    setErr(null);
    setOk(null);
    setSummary(null);
    setClaimData(null);
    setFx(null);
    setBusy("Starte Kampf…");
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
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Fehler ${res.status}`);
      sfx.tap();
      setToken(j.token);
      setLive({
        round: 1,
        maxRounds: j.maxRounds ?? BOSSES[diff].maxRounds,
        cue: j.cue ?? j.cues?.[0] ?? "",
        isFrostBreath: !!j.isFrostBreath,
        petHp: j.petMaxHp ?? 100,
        petMaxHp: j.petMaxHp ?? 100,
        bossHp: j.bossMaxHp ?? BOSSES[diff].maxHp,
        bossMaxHp: j.bossMaxHp ?? BOSSES[diff].maxHp,
        energy: 0,
        combo: 0,
        armorBroken: diff !== 1,
        enraged: false,
        modifier: j.modifier ?? null,
        lastRound: null,
      });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function pickMove(m: BattleMove) {
    if (!token || !live || busy) return;
    setBusy("Zug…");
    setErr(null);
    try {
      const res = await fetch(`${API_BASE}/api/battle`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "turn", token, move: m }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Fehler ${res.status}`);
      const lr = j.lastRound as RoundLog;
      const sum = j.summary as BattleSummary;

      if (lr.outcome === "ult") sfx.win();
      else if (lr.outcome === "win") {
        sfx.punch();
        if (lr.crit) sfx.coin();
      } else if (lr.outcome === "lose") sfx.miss();
      else sfx.chop();

      setFx({
        key: Date.now(),
        petHit: lr.dmgToPet > 0,
        bossHit: lr.dmgToBoss > 0,
        crit: lr.crit,
        ult: lr.outcome === "ult",
      });
      window.setTimeout(() => setFx(null), 550);

      if (j.finished) {
        setToken(null);
        setLive(null);
        setSummary(sum);
        setClaimData({ battleClaim: j.battleClaim ?? null, fallbackVoucher: j.fallbackVoucher ?? null });
        if (sum.won) sfx.win();
      } else {
        setToken(j.token);
        setLive((prev) =>
          prev
            ? {
                ...prev,
                round: sum.rounds.length + 1,
                cue: j.nextCue ?? "",
                isFrostBreath: !!j.nextIsFrostBreath,
                petHp: sum.petHp,
                bossHp: sum.bossHp,
                energy: sum.energy,
                combo: sum.combo,
                armorBroken: sum.armorBroken,
                enraged: sum.enraged,
                lastRound: lr,
              }
            : null,
        );
      }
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
    setBusy("Sende Belohnung…");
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
          setOk(`+${bc.result.xp} XP gutgeschrieben!`);
          setClaimData(null);
          qc.invalidateQueries();
        } else {
          const done = await tx.send(`Kampf-Belohnung (+${bc.result.xp} XP)`, {
            ...c.PetProgression,
            functionName: "claimBattle",
            args,
            value,
          });
          if (done) {
            setOk(`+${bc.result.xp} XP gutgeschrieben!`);
            setClaimData(null);
          }
        }
      } else if (claimData.fallbackVoucher && mode === "wallet") {
        const fv = claimData.fallbackVoucher;
        const done = await tx.send(`Kampf-XP (+${fv.v.xp} XP)`, {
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
          setOk(`+${fv.v.xp} XP gutgeschrieben!`);
          setClaimData(null);
        }
      } else {
        setErr("PetProgression-Contract ist auf diesem Netzwerk noch nicht deployed – bitte am PC einlösen oder deployen.");
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const petHpPct = live ? Math.max(0, Math.round((live.petHp / live.petMaxHp) * 100)) : 100;
  const bossHpPct = live ? Math.max(0, Math.round((live.bossHp / live.bossMaxHp) * 100)) : 100;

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
      {mode === "wallet" && <TxStatus {...tx} />}
      {mode === "caretaker" && busy && <TxStatus pending={busy} error={null} />}

      {!token && !summary && (
        <div className="stack-sm">
          <div className="tactics-bar">
            <span className="tactic-pill">
              <PixelIcon name="sword" size={12} /> Angriff &gt; Trick
            </span>
            <span className="tactic-pill">
              <PixelIcon name="bolt" size={12} /> Konter &gt; Angriff
            </span>
            <span className="tactic-pill">
              <PixelIcon name="brain" size={12} /> Trick &gt; Schild
            </span>
            <span className="tactic-pill">
              <PixelIcon name="shield" size={12} /> Schild &gt; Konter/Atem
            </span>
            <span className="tactic-pill ult-pill">
              <PixelIcon name="flame" size={12} /> 100% Energie = Super-Schlag!
            </span>
          </div>
          <div className="boss-grid">
            {BOSSES.map((b) => {
              const tierCls = b.difficulty === 0 ? "tier-easy" : b.difficulty === 1 ? "tier-mid" : "tier-hard";
              const stars = "★".repeat(b.difficulty + 1) + "☆".repeat(2 - b.difficulty);
              return (
                <button
                  key={b.difficulty}
                  type="button"
                  className={`card subtle boss-card ${tierCls} ${difficulty === b.difficulty ? "selected" : ""}`}
                  disabled={!!busy}
                  onClick={() => startBattle(b.difficulty)}
                >
                  <div className="row between" style={{ width: "100%" }}>
                    <span className="boss-stars">{stars}</span>
                    <span className="badge gold">{b.feeEth} ETH</span>
                  </div>
                  <div className="boss-sprite-wrap">
                    <PixelIcon name={BOSS_ICON[b.difficulty]} size={50} />
                  </div>
                  <strong className="pixel-font" style={{ fontSize: "0.78rem" }}>
                    {b.name}
                  </strong>
                  <div className="xs muted">{b.trait}</div>
                  <div className="boss-card-foot">
                    <span className="xs" style={{ color: "var(--ok)", fontWeight: 700 }}>
                      bis +{b.baseWinXp + 12 + b.difficulty * 10} XP
                    </span>
                    <span className="boss-cta">Kämpfen →</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {token && live && (
        <div className={`card highlight stack-sm mb-0 rpg-battle-card ${fx?.ult ? "ult-flash" : ""}`}>
          <div className="row between wrap" style={{ gap: 8 }}>
            <strong className="pixel-font small row">
              <PixelIcon name={BOSS_ICON[boss.difficulty]} size={18} /> {boss.name}
            </strong>
            <div className="row wrap" style={{ gap: 6 }}>
              {live.modifier && (
                <span className="badge" title={live.modifier.desc}>
                  {live.modifier.name}
                </span>
              )}
              {live.combo >= 2 && <span className="badge gold">KOMBO ×{live.combo}!</span>}
              <span className="badge cyan">
                Runde {live.round} / {live.maxRounds}
              </span>
            </div>
          </div>

          {live.modifier && (
            <div className="xs muted" style={{ marginTop: -2 }}>
              Arena-Effekt: <strong>{live.modifier.desc}</strong>
            </div>
          )}

          {/* Live-RPG-Kampfbühne mit HP-Balken, Energie & Treffer-Popups */}
          <div className="rpg-stage">
            <div className={`rpg-fighter ${fx?.petHit ? "shake-hit" : ""} ${fx?.bossHit ? "lunge-right" : ""}`}>
              {fx && live.lastRound && live.lastRound.dmgToPet > 0 && (
                <span key={`p-${fx.key}`} className="rpg-dmg-pop bad">
                  −{live.lastRound.dmgToPet}
                </span>
              )}
              {fx && live.lastRound && live.lastRound.healPet > 0 && (
                <span key={`h-${fx.key}`} className="rpg-dmg-pop heal">
                  +{live.lastRound.healPet} HP
                </span>
              )}
              <img src={pet.image} alt={pet.name} className="pixel" width={72} height={72} />
              <strong className="xs">{pet.name}</strong>
              <div className="rpg-hp-wrap">
                <div className="rpg-hp-bar">
                  <div
                    className={`rpg-hp-fill ${petHpPct < 30 ? "low" : ""}`}
                    style={{ width: `${petHpPct}%` }}
                  />
                </div>
                <span className="xs muted">
                  {live.petHp}/{live.petMaxHp} HP
                </span>
              </div>
              <div className="rpg-ult-wrap">
                <div className="rpg-ult-bar">
                  <div
                    className={`rpg-ult-fill ${live.energy >= 100 ? "ready" : ""}`}
                    style={{ width: `${live.energy}%` }}
                  />
                </div>
                <span className="xs" style={{ color: live.energy >= 100 ? "#fde047" : "var(--muted)" }}>
                  {live.energy >= 100 ? "SUPER BEREIT!" : `Super ${live.energy}%`}
                </span>
              </div>
            </div>

            <div className="rpg-vs">
              {live.lastRound ? (
                <div className="rpg-clash-pill">
                  <PixelIcon name={MOVE_ICON[live.lastRound.playerMove]} size={18} />
                  <span className="xs muted">vs</span>
                  <PixelIcon name={MOVE_ICON[live.lastRound.bossMove]} size={18} />
                </div>
              ) : (
                <span className="pixel-font" style={{ color: "var(--danger)" }}>
                  VS
                </span>
              )}
            </div>

            <div className={`rpg-fighter ${fx?.bossHit ? "shake-hit" : ""} ${live.enraged ? "enraged" : ""}`}>
              {fx && live.lastRound && live.lastRound.dmgToBoss > 0 && (
                <span key={`b-${fx.key}`} className={`rpg-dmg-pop ${fx.crit || fx.ult ? "crit" : "ok"}`}>
                  {fx.ult ? "SUPER! " : fx.crit ? "KRIT! " : ""}−{live.lastRound.dmgToBoss}
                </span>
              )}
              {fx && live.lastRound && live.lastRound.bossHeal > 0 && (
                <span key={`bh-${fx.key}`} className="rpg-dmg-pop heal">
                  +{live.lastRound.bossHeal} HP
                </span>
              )}
              <PixelIcon name={BOSS_ICON[boss.difficulty]} size={58} />
              <strong className="xs">{boss.name}</strong>
              <div className="rpg-hp-wrap">
                <div className="rpg-hp-bar">
                  <div className="rpg-hp-fill boss" style={{ width: `${bossHpPct}%` }} />
                </div>
                <span className="xs muted">
                  {live.bossHp}/{live.bossMaxHp} HP
                </span>
              </div>
              <div className="row wrap" style={{ gap: 4, justifyContent: "center" }}>
                {boss.difficulty === 1 && (
                  <span className={`badge ${live.armorBroken ? "ok" : "cyan"}`} style={{ fontSize: "0.62rem" }}>
                    {live.armorBroken ? "Rüstung gebrochen (+25%)" : "Kristall-Rüstung"}
                  </span>
                )}
                {live.enraged && (
                  <span className="badge danger" style={{ fontSize: "0.62rem" }}>
                    EIS-WUT (+20% ATK)
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Live-Feedback der letzten Runde */}
          {live.lastRound && (
            <div className={`rpg-log-line ${live.lastRound.outcome}`}>
              <span>
                R{live.lastRound.round}:{" "}
                <strong>
                  {live.lastRound.outcome === "ult"
                    ? "SUPER-SCHLAG!"
                    : live.lastRound.outcome === "win"
                      ? "Perfekter Konter!"
                      : live.lastRound.outcome === "lose"
                        ? "Gekontert worden!"
                        : "Schlagabtausch"}
                </strong>
                {live.lastRound.crit ? " (KRIT!)" : ""} · −{live.lastRound.dmgToBoss} Boss / −{live.lastRound.dmgToPet} Pet
                {live.lastRound.healPet > 0 ? ` · +${live.lastRound.healPet} HP` : ""}
              </span>
              {live.lastRound.note && <div className="xs" style={{ color: "#fde047", marginTop: 2 }}>{live.lastRound.note}</div>}
            </div>
          )}

          {/* Gegner-Hinweis für den nächsten Zug */}
          <div className={`card subtle mb-0 rpg-cue-box ${live.isFrostBreath ? "frost-alert" : ""}`}>
            <div className="xs muted">{live.isFrostBreath ? "ACHTUNG – SPEZIALANGRIFF!" : "Gegner-Hinweis:"}</div>
            <strong className="small">
              {boss.name} {live.cue}
            </strong>
          </div>

          {/* Super-Schlag Button (wenn 100% Energie) */}
          {live.energy >= 100 && (
            <button
              type="button"
              className="btn primary full arc-ctrl rpg-ult-btn"
              disabled={!!busy}
              onClick={() => pickMove(4)}
            >
              <PixelIcon name="flame" size={18} /> SUPER-SCHLAG AUSLÖSEN! (1,95× Schaden · unkonterbar)
            </button>
          )}

          {/* 4 Taktik-Züge */}
          <div className="action-grid">
            {BATTLE_MOVES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`action-btn ${live.modifier?.boostMove === m.id ? "mod-boosted" : ""}`}
                disabled={!!busy}
                onClick={() => pickMove(m.id)}
              >
                <div className="action-btn-top">
                  <span className="action-btn-title row">
                    <PixelIcon name={MOVE_ICON[m.id]} size={14} /> {m.label}
                  </span>
                  <span className="xs muted">
                    {m.stat}
                    {live.modifier?.boostMove === m.id ? " ★" : ""}
                  </span>
                </div>
                <span className="xs muted">{m.hint}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {summary && (
        <div className={`card ${summary.won ? "highlight" : "warn"} stack-sm mb-0`}>
          <div className="row between">
            <strong className="pixel-font small row">
              <PixelIcon name={summary.won ? "trophy" : "sword"} size={16} />{" "}
              {summary.won ? `Sieg gegen ${boss.name}!` : `Niederlage gegen ${boss.name}`}
            </strong>
            <span className="badge ok">+{summary.xp} XP</span>
          </div>
          <div className="xs muted">
            Rest-HP {pet.name}: <strong>{summary.petHp}/{summary.petMaxHp}</strong> · {boss.name}:{" "}
            <strong>{summary.bossHp}/{summary.bossMaxHp}</strong> · {summary.modifier.name}
          </div>

          <div className="stack-sm">
            {summary.rounds.map((r) => (
              <div key={r.round} className="xs row between wrap" style={{ borderBottom: "1px solid var(--line)", paddingBottom: 3 }}>
                <span className="row">
                  R{r.round}: <PixelIcon name={MOVE_ICON[r.playerMove]} size={13} /> vs{" "}
                  <PixelIcon name={MOVE_ICON[r.bossMove]} size={13} />
                  {r.crit && <strong style={{ color: "#fde047", marginLeft: 4 }}>KRIT</strong>}
                </span>
                <span
                  style={{
                    color:
                      r.outcome === "ult"
                        ? "#fde047"
                        : r.outcome === "win"
                          ? "var(--ok)"
                          : r.outcome === "lose"
                            ? "var(--danger)"
                            : "var(--muted)",
                  }}
                >
                  {r.outcome === "ult"
                    ? "SUPER!"
                    : r.outcome === "win"
                      ? "Konter!"
                      : r.outcome === "lose"
                        ? "Getroffen"
                        : "Ausgeglichen"}{" "}
                  (−{r.dmgToBoss} Boss / −{r.dmgToPet} Pet{r.healPet > 0 ? ` / +${r.healPet} HP` : ""})
                </span>
              </div>
            ))}
          </div>

          <div className="row wrap">
            {claimData && (
              <button
                type="button"
                className="btn primary grow"
                disabled={!!busy || !!tx.pending}
                onClick={submitReward}
              >
                +{summary.xp} XP abholen ({c?.PetProgression ? `${boss.feeEth} ETH` : "Gas"})
              </button>
            )}
            <button type="button" className="btn ghost small" onClick={() => setSummary(null)}>
              Nochmal kämpfen
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

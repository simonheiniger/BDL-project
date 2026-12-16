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
import { BATTLE_MOVES, BOSSES, type BattleMove, type BattleSummary } from "../../api/_battle";

const MOVE_ICON: readonly PixelIconName[] = ["sword", "bolt", "brain", "shield"];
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
  const [cues, setCues] = useState<string[]>([]);
  const [moves, setMoves] = useState<BattleMove[]>([]);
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
    setMoves([]);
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
      setToken(j.token);
      setCues(j.cues);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function pickMove(m: BattleMove) {
    if (!token || busy) return;
    const next = [...moves, m];
    setMoves(next);
    if (next.length >= cues.length) {
      await finishBattle(token, next);
    }
  }

  async function finishBattle(tok: string, playedMoves: BattleMove[]) {
    setBusy("Werte Kampf aus…");
    setErr(null);
    try {
      const res = await fetch(`${API_BASE}/api/battle`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "finish", token: tok, moves: playedMoves }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Fehler ${res.status}`);
      setSummary(j.summary);
      setClaimData({ battleClaim: j.battleClaim, fallbackVoucher: j.fallbackVoucher });
      setToken(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function submitReward() {
    if (!c || !pc || !claimData) return;
    setErr(null);
    setOk(null);
    try {
      if (c.PetProgression && claimData.battleClaim) {
        const r = claimData.battleClaim.result;
        const tuple = {
          player: r.player,
          petId: BigInt(r.petId),
          difficulty: r.difficulty,
          won: r.won,
          xp: r.xp,
          focusStat: r.focusStat,
          nonce: BigInt(r.nonce),
          expiry: BigInt(r.expiry),
        };
        const fee = parseEther(boss.feeEth);
        if (mode === "caretaker") {
          setBusy("Sende Kampfergebnis…");
          const chain = config.chains.find((x) => x.id === chainId)!;
          await sendAsCaretaker({
            pc,
            chain,
            target: c.PetProgression,
            functionName: "claimBattle",
            args: [tuple, claimData.battleClaim.sig],
            value: fee,
          });
          await qc.invalidateQueries();
          setOk(`+${r.xp} XP gutgeschrieben${r.won ? " & Boss-Sieg gezählt " : ""}!`);
          setClaimData(null);
        } else {
          const done = await tx.send(`Kampf-Belohnung (+${r.xp} XP)`, {
            ...c.PetProgression,
            functionName: "claimBattle",
            args: [tuple, claimData.battleClaim.sig],
            value: fee,
          });
          if (done) {
            setOk(`+${r.xp} XP gutgeschrieben${r.won ? " & Boss-Sieg gezählt " : ""}!`);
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
              <PixelIcon name="shield" size={12} /> Schild &gt; Konter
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
                  <div className="xs muted">{b.desc}</div>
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

      {token && (
        <div className="card highlight stack-sm mb-0">
          <div className="row between">
            <strong className="pixel-font small row">
              <PixelIcon name={BOSS_ICON[boss.difficulty]} size={18} /> {boss.name}
            </strong>
            <span className="badge cyan">
              Runde {moves.length + 1} / {cues.length}
            </span>
          </div>

          <div className="battle-stage">
            <div className="battle-side">
              <img src={pet.image} alt={pet.name} className="pixel" width={64} height={64} />
              <div className="xs">
                <strong>{pet.name}</strong> (Lv {Number(pet.pet.level)})
              </div>
            </div>
            <span className="pixel-font" style={{ color: "var(--danger)" }}>
              VS
            </span>
            <div className="battle-side">
              <PixelIcon name={BOSS_ICON[boss.difficulty]} size={48} />
              <div className="xs">
                <strong>{boss.name}</strong>
              </div>
            </div>
          </div>

          <div className="card subtle mb-0" style={{ borderColor: "var(--accent)" }}>
            <div className="xs muted">Gegner-Hinweis:</div>
            <strong className="small">
              {boss.name} {cues[moves.length]}
            </strong>
          </div>

          <div className="action-grid">
            {BATTLE_MOVES.map((m) => (
              <button
                key={m.id}
                type="button"
                className="action-btn"
                disabled={!!busy}
                onClick={() => pickMove(m.id)}
              >
                <div className="action-btn-top">
                  <span className="action-btn-title row">
                    <PixelIcon name={MOVE_ICON[m.id]} size={14} /> {m.label}
                  </span>
                  <span className="xs muted">{m.stat}</span>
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
            <strong>{summary.bossHp}/{summary.bossMaxHp}</strong>
          </div>

          <div className="stack-sm">
            {summary.rounds.map((r) => (
              <div key={r.round} className="xs row between" style={{ borderBottom: "1px solid var(--line)", paddingBottom: 3 }}>
                <span className="row">
                  R{r.round}: <PixelIcon name={MOVE_ICON[r.playerMove]} size={13} /> vs{" "}
                  <PixelIcon name={MOVE_ICON[r.bossMove]} size={13} />
                </span>
                <span style={{ color: r.outcome === "win" ? "var(--ok)" : r.outcome === "lose" ? "var(--danger)" : "var(--muted)" }}>
                  {r.outcome === "win" ? "Konter!" : r.outcome === "lose" ? "Getroffen" : "Ausgeglichen"} (−{r.dmgToBoss} Boss / −
                  {r.dmgToPet} Pet)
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

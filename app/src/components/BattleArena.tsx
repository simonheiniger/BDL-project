import { useEffect, useMemo, useRef, useState } from "react";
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
function BossSpritePreview({ difficulty }: { difficulty: BossDifficulty }) {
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
  return <canvas ref={ref} className="boss-sprite-canvas pixel" aria-hidden="true" />;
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
    setBusy("Starte Boss-Arena…");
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
      if (!res.ok) throw new Error(j.error ?? `Fehler ${res.status}`);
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
    setBusy("Werte Kampf aus…");
    setErr(null);
    try {
      const res = await fetch(`${API_BASE}/api/battle`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "finish_arena", token: tok, ...payload }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Fehler ${res.status}`);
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
            <strong>Echtzeit Boss-Arena:</strong> Steuere {pet.name} frei durch die Arena, weiche
            Boss-Attacken mit <strong>Dash</strong> aus, sammle <strong>XP-Gems</strong> und wähle bei jedem{" "}
            <strong>Level-Up</strong> mächtige Waffen-Upgrades (Fächer-Schuss, Kreisende Klingen, Ketten-Blitz, Feuer-Nova)!
          </div>

          <div className="hybrid-deck-banner">
            <PixelIcon name={equipCount > 0 ? "crown" : "bag"} size={16} />
            {equipCount > 0 ? (
              <span>
                <strong>Kleidungs-Perks ({equipCount} Teile):</strong>{" "}
                {equipCount >= 1 && "+10% Feuerrate"}
                {equipCount >= 3 && " · +1 Start-Schutzschild"}
                {equipCount >= 5 && " · +15% Schaden"}
              </span>
            ) : (
              <span>Tipp: Zieh {pet.name} Kleidung an (1 / 3 / 5 Teile) für Start-Boni in der Boss-Arena!</span>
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
              const tierLabel =
                b.difficulty === 0
                  ? "LEICHT"
                  : b.difficulty === 1
                    ? "MITTEL"
                    : b.difficulty === 2
                      ? "SCHWER"
                      : "ALPTRAUM";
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
                  <div className="boss-name">{b.name}</div>
                  <div className="boss-desc">{b.desc}</div>
                  <div className="boss-meta">
                    <span className="badge">{bossMaxHpFor(b.difficulty, statsTuple)} HP</span>
                    <span className="badge ok">
                      {b.baseWinXp === maxWinXp ? `+${maxWinXp} XP` : `+${b.baseWinXp}–${maxWinXp} XP`}
                    </span>
                  </div>
                  <div className="boss-card-foot">
                    <span className="boss-fee">{b.feeEth} ETH</span>
                    <span className="boss-cta">KÄMPFEN ▶</span>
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
      {summary && (
        <div className="battle-result stack">
          <div className={`battle-banner ${summary.won ? "win" : "lose"}`}>
            <div className="battle-banner-title">
              <PixelIcon name={summary.won ? "trophy" : "sword"} size={26} />
              <span>{summary.won ? `Sieg über ${boss.name}!` : `Besiegt von ${boss.name}`}</span>
            </div>

            <div className="battle-banner-sub">
              <span className="battle-xp-pill">+{summary.xp} XP</span>
              <span className="battle-mod-pill">Zeit: {Math.round(summary.elapsedMs / 1000)}s</span>
              <span className="battle-mod-pill">Arena-LV {summary.levelReached}</span>
              <span className="battle-mod-pill">Schaden: {summary.dmgDealt}</span>
              {summary.kills > 0 && <span className="battle-mod-pill">Minions: {summary.kills}</span>}
            </div>

            <div className="battle-hp-summary">
              <div className="battle-hp-card">
                <div className="battle-hp-card-top">
                  <strong>{pet.name}</strong>
                  <span>
                    {summary.petHp} / {summary.petMaxHp} HP
                  </span>
                </div>
                <div className="rpg-hp-bar">
                  <div
                    className="rpg-hp-fill pet-fill"
                    style={{ width: `${Math.max(0, Math.round((summary.petHp / summary.petMaxHp) * 100))}%` }}
                  />
                </div>
              </div>

              <div className="battle-hp-card">
                <div className="battle-hp-card-top">
                  <strong>{boss.name}</strong>
                  <span>
                    {summary.bossHp} / {summary.bossMaxHp} HP
                  </span>
                </div>
                <div className="rpg-hp-bar">
                  <div
                    className="rpg-hp-fill boss-fill"
                    style={{ width: `${Math.max(0, Math.round((summary.bossHp / summary.bossMaxHp) * 100))}%` }}
                  />
                </div>
              </div>
            </div>

            {summary.upgradesPicked.length > 0 && (
              <div className="va-active-upgrades" style={{ justifyContent: "center" }}>
                {summary.upgradesPicked.map((uid, idx) => {
                  const def = ARENA_UPGRADES.find((u) => u.id === uid);
                  if (!def) return null;
                  return (
                    <span key={`${uid}-${idx}`} className="va-up-chip" style={{ borderColor: def.color }}>
                      <PixelIcon name={def.icon} size={12} /> {def.name}
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          <div className="battle-result-actions">
            {claimData && (
              <button type="button" className="btn primary" disabled={!!busy} onClick={submitReward}>
                {busy ?? `+${summary.xp} XP einlösen (${boss.feeEth} ETH)`}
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
              Nochmal kämpfen
            </button>
            {summary.won && difficulty < 3 && (
              <button
                type="button"
                className="btn primary"
                disabled={!!busy}
                onClick={() => {
                  const nextDiff = (difficulty + 1) as BossDifficulty;
                  setSummary(null);
                  setClaimData(null);
                  startBattle(nextDiff);
                }}
              >
                Nächster Boss ▶
              </button>
            )}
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
              Neuer Kampf
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

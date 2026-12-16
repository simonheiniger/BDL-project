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
import { PixelIcon, type PixelIconName } from "./PixelIcons";
import { sfx } from "../sfx";
import { FallingDodgeArena, ShockwaveTimingArena, type BossTheme } from "./BossDodgeMinigames";
import {
  BOSSES,
  CARDS,
  bossMaxHpFor,
  cardPreviewValue,
  type ArenaModifier,
  type BattleSummary,
  type BossIntent,
  type CardId,
  type DodgeWave,
  type TurnLog,
} from "../../api/_battle";

const BOSS_ICON: readonly PixelIconName[] = ["slime", "golem", "dragon"];
const BOSS_THEME: readonly BossTheme[] = ["slime", "crystal", "ice"];

function dodgeModeForIntent(kind: BossIntent["kind"]): "grid" | "rain" | "timing" {
  if (kind === "heavy" || kind === "heal_attack") return "rain";
  if (kind === "guard_attack") return "timing";
  return "grid";
}

function dodgeModeLabel(kind: BossIntent["kind"], theme: BossTheme): string {
  const mode = dodgeModeForIntent(kind);
  if (mode === "rain") {
    return theme === "slime" ? "Schleim-Regen (Ausweichen)" : theme === "crystal" ? "Kristall-Hagel (Ausweichen)" : "Eiszapfen-Sturm (Ausweichen)";
  }
  if (mode === "timing") {
    return theme === "slime" ? "Schleim-Welle (Timing-Sprung)" : theme === "crystal" ? "Fels-Schockwelle (Timing-Sprung)" : "Gletscher-Stoss (Timing-Sprung)";
  }
  return kind === "frost_breath" ? "Eis-Sturm (3×3-Feld)" : "Gefahren-Felder (3×3-Feld)";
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

type LiveState = {
  round: number;
  maxRounds: number;
  petHp: number;
  petMaxHp: number;
  bossHp: number;
  bossMaxHp: number;
  poison: number;
  bossBlock: number;
  vulnerable: number;
  armorBroken: boolean;
  enraged: boolean;
  modifier: ArenaModifier;
  hand: CardId[];
  intent: BossIntent;
  dodgeWaves: DodgeWave[];
  lastRound: TurnLog | null;
};

type DodgePhaseState = {
  waveIdx: number;
  stage: "warn" | "strike" | "done";
  danger: number[];
  bonusTile: number | null;
  bonusClaimed: boolean;
  warnMs: number;
  dodged: number;
  total: number;
  lastResult: "dodged" | "hit" | null;
};

/**
 * Hybrid PvE-Kampf-Arena: Taktik-Karten (Deckbuilder inkl. goldener Item-Karten) + 3x3 Live-Ausweichen!
 * Funktioniert am PC (MetaMask, Maus & Tastatur) und auf dem Handy (Caretaker & Touch).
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
  const [playedCards, setPlayedCards] = useState<CardId[]>([]);
  const [dodge, setDodge] = useState<DodgePhaseState | null>(null);
  const [altDodgeMode, setAltDodgeMode] = useState<"rain" | "timing" | null>(null);
  const [petTile, setPetTile] = useState<number>(4);
  const [fx, setFx] = useState<{ key: number; petHit: boolean; bossHit: boolean; crit: boolean; perfect: boolean } | null>(null);
  const [summary, setSummary] = useState<BattleSummary | null>(null);
  const [claimData, setClaimData] = useState<{ battleClaim: BattleClaim | null; fallbackVoucher: FallbackVoucher | null } | null>(
    null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const petTileRef = useRef(4);
  const bonusPickedRef = useRef(false);
  const dodgeCancelRef = useRef(false);

  const boss = BOSSES[difficulty];
  const statsTuple: [number, number, number, number] = [
    Number(pet.pet.stats[0]),
    Number(pet.pet.stats[1]),
    Number(pet.pet.stats[2]),
    Number(pet.pet.stats[3]),
  ];

  // Alle aktuell angezogenen Kleidungs-Slots (0..6) fuer goldene Item-Spezialkarten
  const equipSlots = useMemo(() => {
    const out: number[] = [];
    for (let s = 0; s < 7; s++) {
      if (slotItem(pet.pet.equipped, pet.worn, s) > 0) out.push(s);
    }
    return out;
  }, [pet.pet.equipped, pet.worn]);

  // Live-Berechnung der aktuell in dieser Runde gespielten Karten (Energie, Block, Vorschau-Schaden, Buffs)
  const turnPreview = useMemo(() => {
    if (!live) {
      return {
        maxEnergy: 3,
        energyLeft: 3,
        petBlock: 0,
        estDmg: 0,
        estHeal: 0,
        estPoison: 0,
        nextBoostMult: 1,
        roundBoostMult: 1,
        willBeVulnerable: false,
        nextBoost: false,
        guaranteedCrit: false,
        roundBoost: false,
        hasCloak: false,
      };
    }
    const maxEnergy = 3 + (live.modifier.extraEnergy ?? 0);
    let energyLeft = maxEnergy;
    let petBlock = 0;
    let estDmg = 0;
    let estHeal = 0;
    let estPoison = 0;
    let nextBoostMult = 1;
    let roundBoostMult = 1;
    let guaranteedCrit = false;
    let hasCloak = false;
    let curVuln = live.vulnerable > 0;
    let curPoison = live.poison;

    for (const cid of playedCards) {
      const def = CARDS[cid];
      energyLeft -= def.cost;
      if (cid === "eq_face") {
        energyLeft += 1;
        guaranteedCrit = true;
      }
      if (cid === "eq_badge") roundBoostMult = 1.4;
      if (cid === "eq_back") hasCloak = true;
      const val = cardPreviewValue(cid, statsTuple, live.modifier);
      if (val.block) petBlock += val.block;
      if (val.heal) estHeal += val.heal;
      if (val.poison) {
        estPoison += val.poison;
        curPoison += val.poison;
      }
      if (val.dmg) {
        let hit = Math.round(val.dmg * nextBoostMult * roundBoostMult);
        nextBoostMult = 1;
        if (cid === "nova" && curPoison > 0) hit += Math.round(curPoison * 1.5);
        if (curVuln) hit = Math.round(hit * 1.4);
        if (guaranteedCrit) {
          hit = Math.round(hit * 1.4);
          guaranteedCrit = false;
        }
        estDmg += hit;
      }
      if (cid === "shatter" || cid === "eq_head") curVuln = true;
      if (cid === "focus") nextBoostMult = 1.55;
    }

    return {
      maxEnergy,
      energyLeft,
      petBlock,
      estDmg,
      estHeal,
      estPoison,
      nextBoostMult,
      roundBoostMult,
      willBeVulnerable: curVuln,
      nextBoost: nextBoostMult > 1,
      guaranteedCrit,
      roundBoost: roundBoostMult > 1,
      hasCloak,
    };
  }, [live, playedCards, statsTuple]);

  // Tastatur-Steuerung (Pfeiltasten & WASD) waehrend der 3x3 Ausweich-Phase
  useEffect(() => {
    if (!dodge || dodge.stage === "done") return;
    const onKey = (e: KeyboardEvent) => {
      const cur = petTileRef.current;
      const r = Math.floor(cur / 3);
      const col = cur % 3;
      let nr = r;
      let nc = col;
      if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") nr = Math.max(0, r - 1);
      else if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") nr = Math.min(2, r + 1);
      else if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") nc = Math.max(0, col - 1);
      else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") nc = Math.min(2, col + 1);
      else return;
      e.preventDefault();
      movePetToTile(nr * 3 + nc);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dodge]);

  useEffect(() => {
    return () => {
      dodgeCancelRef.current = true;
    };
  }, []);

  function movePetToTile(idx: number) {
    if (idx < 0 || idx > 8) return;
    petTileRef.current = idx;
    setPetTile(idx);
    sfx.tap();
    setDodge((prev) => {
      if (!prev || prev.stage !== "warn") return prev;
      if (prev.bonusTile !== null && !prev.bonusClaimed && idx === prev.bonusTile) {
        bonusPickedRef.current = true;
        sfx.coin();
        return { ...prev, bonusClaimed: true };
      }
      return prev;
    });
  }

  async function startBattle(diff: 0 | 1 | 2) {
    dodgeCancelRef.current = true;
    setDifficulty(diff);
    setErr(null);
    setOk(null);
    setSummary(null);
    setClaimData(null);
    setFx(null);
    setDodge(null);
    setAltDodgeMode(null);
    setPlayedCards([]);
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
          equipSlots,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Fehler ${res.status}`);
      sfx.tap();
      setToken(j.token);
      setLive({
        round: 1,
        maxRounds: j.maxRounds ?? BOSSES[diff].maxRounds,
        petHp: j.petMaxHp ?? 100,
        petMaxHp: j.petMaxHp ?? 100,
        bossHp: j.bossMaxHp ?? BOSSES[diff].maxHp,
        bossMaxHp: j.bossMaxHp ?? BOSSES[diff].maxHp,
        poison: 0,
        bossBlock: 0,
        vulnerable: 0,
        armorBroken: diff !== 1,
        enraged: false,
        modifier: j.modifier,
        hand: j.hand ?? [],
        intent: j.intent,
        dodgeWaves: j.dodgeWaves ?? [],
        lastRound: null,
      });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function playCard(cid: CardId) {
    if (!live || dodge || altDodgeMode || busy) return;
    if (playedCards.includes(cid)) return;
    const def = CARDS[cid];
    if (def.cost > turnPreview.energyLeft) {
      sfx.miss();
      return;
    }
    if (def.kind === "attack") sfx.punch();
    else if (def.kind === "defense") sfx.tap();
    else sfx.coin();
    setPlayedCards((prev) => [...prev, cid]);
  }

  function resetCards() {
    if (dodge || altDodgeMode || busy) return;
    sfx.tap();
    setPlayedCards([]);
  }

  function sleep(ms: number) {
    return new Promise<void>((resolve) => window.setTimeout(resolve, ms));
  }

  async function endCardTurn() {
    if (!live || !token || dodge || altDodgeMode || busy) return;

    // Wenn die Karten den Boss sehr wahrscheinlich sofort auf 0 HP bringen, direkt Zug senden (kein Ausweichen noetig!)
    const likelyKo = live.bossHp - turnPreview.estDmg - (live.poison + turnPreview.estPoison) <= 0 && live.bossBlock === 0;
    if (likelyKo || live.dodgeWaves.length === 0) {
      await submitTurn(playedCards, 100, false);
      return;
    }

    // Je nach Boss-Angriff einen anderen Ausweich-Modus starten!
    const dMode = dodgeModeForIntent(live.intent.kind);
    if (dMode === "rain" || dMode === "timing") {
      setAltDodgeMode(dMode);
      return;
    }

    // Phase 2 (3x3-Feld): Live-Ausweich-Arena starten!
    dodgeCancelRef.current = false;
    bonusPickedRef.current = false;
    petTileRef.current = 4;
    setPetTile(4);

    const waves = live.dodgeWaves;
    const extraWarn = turnPreview.hasCloak ? 110 : 0;
    let dodged = 0;

    for (let wi = 0; wi < waves.length; wi++) {
      if (dodgeCancelRef.current) return;
      const w = waves[wi];
      const warnMs = w.warnMs + extraWarn;
      const alreadyOnBonus = w.bonusTile !== null && petTileRef.current === w.bonusTile;
      if (alreadyOnBonus) {
        bonusPickedRef.current = true;
        sfx.coin();
      }

      setDodge({
        waveIdx: wi,
        stage: "warn",
        danger: w.danger,
        bonusTile: w.bonusTile,
        bonusClaimed: bonusPickedRef.current,
        warnMs,
        dodged,
        total: waves.length,
        lastResult: null,
      });

      await sleep(warnMs);
      if (dodgeCancelRef.current) return;

      const hit = w.danger.includes(petTileRef.current);
      if (!hit) {
        dodged++;
        sfx.coin();
      } else {
        sfx.miss();
      }

      setDodge({
        waveIdx: wi,
        stage: "strike",
        danger: w.danger,
        bonusTile: null,
        bonusClaimed: bonusPickedRef.current,
        warnMs,
        dodged,
        total: waves.length,
        lastResult: hit ? "hit" : "dodged",
      });

      await sleep(360);
    }

    if (dodgeCancelRef.current) return;

    const dodgeScore = Math.round((dodged / waves.length) * 100);
    setDodge((prev) => (prev ? { ...prev, stage: "done", dodged } : null));
    await sleep(350);
    if (dodgeCancelRef.current) return;

    await submitTurn(playedCards, dodgeScore, bonusPickedRef.current);
  }

  async function submitTurn(cards: CardId[], dodgeScore: number, bonusPicked: boolean) {
    if (!token) return;
    setBusy("Auswertung…");
    setErr(null);
    try {
      const res = await fetch(`${API_BASE}/api/battle`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "turn", token, cards, dodgeScore, bonusPicked }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Fehler ${res.status}`);
      const lr = j.lastRound as TurnLog;
      const sum = j.summary as BattleSummary;

      if (lr.perfectDodge) sfx.win();
      else if (lr.dmgToBoss > 0) sfx.punch();
      else if (lr.dmgToPet > 0) sfx.miss();

      setDodge(null);
      setAltDodgeMode(null);
      setPlayedCards([]);
      setFx({
        key: Date.now(),
        petHit: lr.dmgToPet > 0,
        bossHit: lr.dmgToBoss + lr.poisonDmg + lr.counterDmg > 0,
        crit: lr.critCount > 0,
        perfect: lr.perfectDodge,
      });
      window.setTimeout(() => setFx(null), 600);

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
                petHp: sum.petHp,
                bossHp: sum.bossHp,
                poison: sum.poison,
                bossBlock: sum.bossBlock,
                vulnerable: sum.vulnerable,
                armorBroken: sum.armorBroken,
                enraged: sum.enraged,
                hand: j.nextHand ?? [],
                intent: j.nextIntent,
                dodgeWaves: j.nextDodgeWaves ?? [],
                lastRound: lr,
              }
            : null,
        );
      }
    } catch (e) {
      setDodge(null);
      setAltDodgeMode(null);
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
      <TxStatus {...tx} />

      {/* 1) BOSS-AUSWAHL */}
      {!live && !summary && (
        <>
          <div className="muted" style={{ fontSize: 13 }}>
            <strong>Karten-Taktik × Live-Ausweichen:</strong> Spiele erst deine Karten (3⚡ Energie) und weiche danach
            auf dem <strong>3×3-Feld</strong> den Boss-Attacken aus! Perfektes Ausweichen löst einen{" "}
            <strong>Konter-Schlag</strong> aus!
          </div>

          <div className="hybrid-deck-banner">
            <PixelIcon name={equipSlots.length > 0 ? "crown" : "bag"} size={16} />
            {equipSlots.length > 0 ? (
              <span>
                <strong>{equipSlots.length} goldene Item-Spezialkarte{equipSlots.length > 1 ? "n" : ""}</strong> durch{" "}
                {pet.name}s Kleidung im Deck freigeschaltet!
              </span>
            ) : (
              <span>Tipp: Zieh {pet.name} Kleidung an, um goldene Spezialkarten im Kampf freizuschalten!</span>
            )}
          </div>

          <div className="boss-grid">
            {BOSSES.map((b) => (
              <button
                key={b.difficulty}
                type="button"
                className={`boss-card ${difficulty === b.difficulty ? "active" : ""}`}
                disabled={!!busy}
                onClick={() => startBattle(b.difficulty)}
              >
                <div className="boss-emoji">
                  <PixelIcon name={BOSS_ICON[b.difficulty]} size={36} />
                </div>
                <div className="boss-name">{b.name}</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {b.desc}
                </div>
                <div className="boss-meta">
                  <span>{bossMaxHpFor(b.difficulty, statsTuple)} HP</span>
                  <span>{b.maxRounds} Runden</span>
                  <span className="pill">+{b.baseWinXp}–{b.baseWinXp + 12 + b.difficulty * 10} XP</span>
                </div>
                <div className="boss-fee">Belohnungs-Gebühr: {b.feeEth} ETH</div>
              </button>
            ))}
          </div>
        </>
      )}

      {/* 2) AKTIVER HYBRID-KAMPF */}
      {live && (
        <div className="battle-play stack">
          {/* Kopfzeile mit Runde & Arena-Event */}
          <div className="rpg-topbar">
            <span className="pill">
              Runde {live.round} / {live.maxRounds}
            </span>
            <span className="rpg-mod-badge" title={live.modifier.desc}>
              <PixelIcon name="star" size={14} /> {live.modifier.name}: {live.modifier.desc}
            </span>
          </div>

          {/* LIVE RPG-BÜHNE (Pet vs Boss) */}
          <div className={`rpg-stage ${fx?.perfect ? "ult-flash" : ""}`}>
            {/* PET */}
            <div className={`rpg-fighter rpg-pet ${fx?.petHit ? "hit-shake" : ""} ${fx?.bossHit ? "attack-lunge" : ""}`}>
              <div className="rpg-avatar-wrap">
                {pet.image ? (
                  <img src={pet.image} alt={pet.name} className="rpg-pet-img" />
                ) : (
                  <PixelIcon name="paw" size={44} />
                )}
                {fx && live.lastRound && live.lastRound.dmgToPet > 0 && (
                  <span key={`p-${fx.key}`} className="rpg-dmg-pop dmg-bad">
                    −{live.lastRound.dmgToPet}
                  </span>
                )}
                {fx && live.lastRound && live.lastRound.healPet > 0 && (
                  <span key={`h-${fx.key}`} className="rpg-dmg-pop dmg-heal">
                    +{live.lastRound.healPet} HP
                  </span>
                )}
              </div>
              <div className="rpg-name">{pet.name}</div>
              <div className="rpg-hp-bar">
                <div className="rpg-hp-fill pet-fill" style={{ width: `${petHpPct}%` }} />
                <span className="rpg-hp-text">
                  {live.petHp} / {live.petMaxHp} HP
                </span>
              </div>
              <div className="rpg-status-row">
                {turnPreview.petBlock > 0 && (
                  <span className="rpg-tag tag-block">
                    <PixelIcon name="shield" size={11} /> +{turnPreview.petBlock} Block
                  </span>
                )}
                {turnPreview.estHeal > 0 && (
                  <span className="rpg-tag tag-heal">+{turnPreview.estHeal} HP</span>
                )}
                {turnPreview.roundBoost && <span className="rpg-tag tag-combo">+45% DMG</span>}
                {turnPreview.nextBoost && <span className="rpg-tag tag-combo">+50% NÄCHSTE</span>}
                {turnPreview.guaranteedCrit && <span className="rpg-tag tag-combo">KRIT!</span>}
              </div>
            </div>

            <div className="rpg-vs">VS</div>

            {/* BOSS */}
            <div className={`rpg-fighter rpg-boss ${fx?.bossHit ? "hit-shake" : ""} ${fx?.petHit ? "boss-lunge" : ""}`}>
              <div className="rpg-avatar-wrap">
                <PixelIcon name={BOSS_ICON[difficulty]} size={56} />
                {fx && live.lastRound && live.lastRound.dmgToBoss + live.lastRound.counterDmg > 0 && (
                  <span key={`b-${fx.key}`} className={`rpg-dmg-pop ${fx.crit || fx.perfect ? "dmg-crit" : "dmg-good"}`}>
                    −{live.lastRound.dmgToBoss + live.lastRound.counterDmg}
                    {fx.perfect ? " KONTER!" : fx.crit ? " KRIT!" : ""}
                  </span>
                )}
              </div>
              <div className="rpg-name">{boss.name}</div>
              <div className="rpg-hp-bar">
                <div className="rpg-hp-fill boss-fill" style={{ width: `${bossHpPct}%` }} />
                <span className="rpg-hp-text">
                  {live.bossHp} / {live.bossMaxHp} HP
                </span>
              </div>
              <div className="rpg-status-row">
                {difficulty === 1 && !live.armorBroken && (
                  <span className="rpg-tag tag-armor">
                    <PixelIcon name="shield" size={11} /> Kristall-Rüstung
                  </span>
                )}
                {difficulty === 1 && live.armorBroken && <span className="rpg-tag tag-broken">Rüstung gebrochen!</span>}
                {live.enraged && (
                  <span className="rpg-tag tag-rage">
                    <PixelIcon name="flame" size={11} /> EIS-WUT!
                  </span>
                )}
                {live.bossBlock > 0 && <span className="rpg-tag tag-rage">Dornen-Schild {live.bossBlock}</span>}
                {(live.vulnerable > 0 || turnPreview.willBeVulnerable) && (
                  <span className="rpg-tag tag-combo">Verwundbar (+40%)</span>
                )}
                {live.poison > 0 && <span className="rpg-tag tag-poison">Gift {live.poison}</span>}
              </div>
            </div>
          </div>

          {/* LETZTER RUNDEN-LOG */}
          {live.lastRound && !dodge && !altDodgeMode && (
            <div className={`rpg-log-line ${live.lastRound.perfectDodge ? "win" : live.lastRound.dmgToPet > 12 ? "lose" : "draw"}`}>
              <strong>Runde {live.lastRound.round}:</strong>{" "}
              {live.lastRound.dmgToBoss > 0 && <>Karten <strong>−{live.lastRound.dmgToBoss}</strong> · </>}
              {live.lastRound.poisonDmg > 0 && <>Gift <strong>−{live.lastRound.poisonDmg}</strong> · </>}
              Ausweichen <strong>{live.lastRound.dodgeScore}%</strong>
              {live.lastRound.blockedDmg > 0 && <> · {live.lastRound.blockedDmg} geblockt</>}
              {" · "}Schaden erhalten: <strong>−{live.lastRound.dmgToPet}</strong>
              {live.lastRound.note && <div className="rpg-log-note">{live.lastRound.note}</div>}
            </div>
          )}

          {/* SICHTBARE BOSS-ABSICHT */}
          <div className={`rpg-cue-box ${live.intent.kind === "frost_breath" ? "frost-alert" : ""}`}>
            <PixelIcon name={live.intent.kind === "frost_breath" ? "flame" : "warn"} size={18} />
            <div style={{ flex: 1 }}>
              <div>
                <strong>{boss.name} plant:</strong> {live.intent.label} ·{" "}
                <span className="intent-dmg">{live.intent.dmg} DMG</span>
                {live.intent.bossBlock > 0 && <> · +{live.intent.bossBlock} Boss-Schild</>}
                {live.intent.bossHeal > 0 && <> · Heilt +{live.intent.bossHeal} HP</>}
              </div>
              <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                Ausweich-Phase: <strong>{dodgeModeLabel(live.intent.kind, BOSS_THEME[difficulty])}</strong>
                {live.intent.tacticHint && <> · <span style={{ color: "var(--accent)" }}>{live.intent.tacticHint}</span></>}
              </div>
            </div>
          </div>

          {/* PHASE 1: KARTEN-ZUG */}
          {!dodge && !altDodgeMode && (
            <div className="card-phase stack">
              <div className="energy-row">
                <div className="energy-pips">
                  <span className="energy-label">ENERGIE:</span>
                  {Array.from({ length: Math.max(turnPreview.maxEnergy, turnPreview.energyLeft) }).map((_, i) => (
                    <span key={i} className={`energy-orb ${i < turnPreview.energyLeft ? "full" : "empty"}`}>
                      <PixelIcon name="bolt" size={12} />
                    </span>
                  ))}
                  <strong>
                    {turnPreview.energyLeft} / {turnPreview.maxEnergy}
                  </strong>
                </div>
                {playedCards.length > 0 && (
                  <button type="button" className="btn-ghost-sm" onClick={resetCards} disabled={!!busy}>
                    Zurücksetzen
                  </button>
                )}
              </div>

              <div className="card-hand-grid">
                {live.hand.map((cid) => {
                  const def = CARDS[cid];
                  const val = cardPreviewValue(cid, statsTuple, live.modifier);
                  const isPlayed = playedCards.includes(cid);
                  const cantAfford = !isPlayed && def.cost > turnPreview.energyLeft;
                  const isItem = def.equipSlot !== undefined;
                  // Live-Kombo-Vorschau fuer noch nicht gespielte Angriffs-Karten!
                  let shownDmg = val.dmg;
                  if (shownDmg && !isPlayed) {
                    shownDmg = Math.round(shownDmg * turnPreview.nextBoostMult * turnPreview.roundBoostMult);
                    if (cid === "nova" && live.poison + turnPreview.estPoison > 0) {
                      shownDmg += Math.round((live.poison + turnPreview.estPoison) * 1.5);
                    }
                    if (turnPreview.willBeVulnerable) shownDmg = Math.round(shownDmg * 1.4);
                    if (turnPreview.guaranteedCrit) shownDmg = Math.round(shownDmg * 1.4);
                  }
                  const isBoosted = !!(shownDmg && val.dmg && shownDmg > val.dmg);
                  return (
                    <button
                      key={cid}
                      type="button"
                      className={`tactic-card kind-${def.kind} ${isItem ? "is-item" : ""} ${isPlayed ? "played" : ""}`}
                      disabled={isPlayed || cantAfford || !!busy}
                      onClick={() => playCard(cid)}
                    >
                      <div className="tc-top">
                        <span className={`tc-cost ${def.cost === 0 ? "free" : ""}`}>
                          <PixelIcon name="bolt" size={11} /> {def.cost}
                        </span>
                        {isItem ? <span className="tc-item-tag">ITEM</span> : <span className="tc-stat">{def.statLabel}</span>}
                      </div>
                      <div className="tc-icon">
                        <PixelIcon name={def.icon} size={26} />
                      </div>
                      <div className="tc-name">{def.name}</div>
                      <div className="tc-nums">
                        {shownDmg && (
                          <span className={`tc-num dmg ${isBoosted ? "boosted" : ""}`}>
                            ⚔ {shownDmg}
                            {isBoosted ? "★" : ""}
                          </span>
                        )}
                        {val.block && <span className="tc-num blk">🛡 +{val.block}</span>}
                        {val.heal && <span className="tc-num heal">♥ +{val.heal}</span>}
                        {val.poison && <span className="tc-num psn">☠ +{val.poison}</span>}
                      </div>
                      <div className="tc-desc">{isPlayed ? "✓ GESPIELT" : def.desc}</div>
                    </button>
                  );
                })}
              </div>

              <button type="button" className="btn-primary dodge-launch-btn" disabled={!!busy} onClick={endCardTurn}>
                <PixelIcon name="bolt" size={18} />{" "}
                {live.bossHp - turnPreview.estDmg - (live.poison + turnPreview.estPoison) <= 0 && live.bossBlock === 0
                  ? "FINISHER AUSLÖSEN!"
                  : `ZUG BEENDEN → AUSWEICHEN! (${playedCards.length} Karte${playedCards.length === 1 ? "" : "n"})`}
              </button>
            </div>
          )}

          {/* PHASE 2A: FALLENDE GESCHOSSE (Schleim-Regen / Kristall-Hagel / Eiszapfen-Sturm) */}
          {altDodgeMode === "rain" && (
            <FallingDodgeArena
              theme={BOSS_THEME[difficulty]}
              petImg={pet.image}
              petName={pet.name}
              agi={statsTuple[1]}
              hasCloak={turnPreview.hasCloak}
              onDone={(score, bonus) => {
                setAltDodgeMode(null);
                submitTurn(playedCards, score, bonus);
              }}
            />
          )}

          {/* PHASE 2B: SCHOCKWELLEN-SPRUNG (Timing-Leiste) */}
          {altDodgeMode === "timing" && (
            <ShockwaveTimingArena
              theme={BOSS_THEME[difficulty]}
              petImg={pet.image}
              petName={pet.name}
              agi={statsTuple[1]}
              hasCloak={turnPreview.hasCloak}
              onDone={(score, bonus) => {
                setAltDodgeMode(null);
                submitTurn(playedCards, score, bonus);
              }}
            />
          )}

          {/* PHASE 2C: 3x3 LIVE-AUSWEICH-ARENA (Boss-Themed!) */}
          {dodge && (
            <div className={`dodge-arena theme-${BOSS_THEME[difficulty]} stack`}>
              <div className="dodge-header">
                <span className="pill">
                  Welle {dodge.waveIdx + 1} / {dodge.total}
                </span>
                <strong>{live.intent.patternName} — TIPPE AUF EIN SICHERES FELD!</strong>
                <span className={`dodge-status ${dodge.lastResult ?? ""}`}>
                  {dodge.stage === "done"
                    ? `${dodge.dodged}/${dodge.total} ausgewichen!`
                    : dodge.lastResult === "dodged"
                      ? "AUSGEWICHEN!"
                      : dodge.lastResult === "hit"
                        ? "GETROFFEN!"
                        : "WEICH AUS!"}
                </span>
              </div>

              <div className="dodge-grid-3x3">
                {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((idx) => {
                  const isPet = petTile === idx;
                  const isDanger = dodge.danger.includes(idx);
                  const isBonus = dodge.bonusTile === idx && !dodge.bonusClaimed && dodge.stage === "warn";
                  const tileClass =
                    dodge.stage === "strike" && isDanger
                      ? "tile-strike"
                      : dodge.stage === "warn" && isDanger
                        ? "tile-warn"
                        : "tile-safe";
                  return (
                    <button
                      key={idx}
                      type="button"
                      className={`dodge-tile ${tileClass} ${isPet ? "has-pet" : ""}`}
                      onPointerDown={() => movePetToTile(idx)}
                      onClick={() => movePetToTile(idx)}
                    >
                      {isBonus && !isPet && (
                        <span className="dodge-bonus">
                          <PixelIcon name="heart" size={20} />
                          <small>+5</small>
                        </span>
                      )}
                      {isDanger && !isPet && (
                        <span className="dodge-warn-mark">
                          <PixelIcon
                            name={
                              dodge.stage === "strike"
                                ? difficulty === 0
                                  ? "slime"
                                  : difficulty === 1
                                    ? "golem"
                                    : "flame"
                                : "warn"
                            }
                            size={22}
                          />
                        </span>
                      )}
                      {isPet && (
                        <div className="dodge-pet-token">
                          {pet.image ? <img src={pet.image} alt={pet.name} /> : <PixelIcon name="paw" size={28} />}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="muted" style={{ fontSize: 11, textAlign: "center" }}>
                Steuerung: Feld antippen / klicken oder Pfeiltasten / WASD · Perfekt ausweichen = Konter-Schlag!
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3) KAMPF-ERGEBNIS */}
      {summary && (
        <div className="battle-result stack">
          <div className={`battle-banner ${summary.won ? "win" : "lose"}`}>
            <div className="battle-banner-title">
              <PixelIcon name={summary.won ? "trophy" : "sword"} size={26} />
              <span>{summary.won ? `Sieg über ${boss.name}!` : `Knapp verloren gegen ${boss.name}`}</span>
            </div>

            <div className="battle-banner-sub">
              <span className="battle-xp-pill">+{summary.xp} XP</span>
              <span className="battle-mod-pill">
                <PixelIcon name="star" size={13} /> {summary.modifier.name}
              </span>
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
          </div>

          <div className="round-log">
            {summary.rounds.map((r) => (
              <div key={r.round} className={`round-row ${r.perfectDodge ? "win" : r.dmgToPet > 12 ? "lose" : "draw"}`}>
                <span className="rr-num">R{r.round}</span>
                <span className="rr-cards">
                  {r.playedCards.length > 0 ? r.playedCards.map((c) => CARDS[c].name).join(" + ") : "Kein Zug"}
                </span>
                <span className={`rr-dodge ${r.perfectDodge ? "perfect" : ""}`}>Ausw. {r.dodgeScore}%</span>
                <span className="rr-dmg">
                  <span className="rr-boss-dmg">
                    Boss −{r.dmgToBoss + r.poisonDmg + r.counterDmg + (r.reflectDmg ?? 0)}
                  </span>
                  <span className="rr-pet-dmg">Du −{r.dmgToPet}</span>
                  {r.perfectDodge && <span className="rr-tag konter">KONTER!</span>}
                  {r.critCount > 0 && <span className="rr-tag crit">KRIT!</span>}
                </span>
              </div>
            ))}
          </div>

          <div className="battle-result-actions">
            {claimData && (
              <button type="button" className="btn-primary" disabled={!!busy} onClick={submitReward}>
                {busy ?? `+${summary.xp} XP einlösen (${boss.feeEth} ETH)`}
              </button>
            )}
            <button
              type="button"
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

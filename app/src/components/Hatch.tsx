import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useChainId, usePublicClient } from "wagmi";
import { parseEventLogs } from "viem";
import { RARITY, useContracts } from "../contracts";
import { loadPet, useChainQuery, useTx, type PetView } from "../hooks";
import { config } from "../wagmi";
import { sendAsCaretaker } from "../caretaker";
import { revealViaBot } from "../reveal";
import { Confetti, LuckyWheel, OddsLegend, playFanfare } from "./Loot";
import { Modal, NftCard, TxStatus } from "./common";
import { PixelIcon } from "./PixelIcons";
import { sfx, vibrate } from "../sfx";

type Phase = "ready" | "spinning" | "stopping" | "revealed";
/** Enthuellung wie ein Karten-Pack: zu -> aufreissen -> Karte */
type Pack = "closed" | "tearing" | "card";

/**
 * Waehrend ein Ei ausgebruetet wird, bleibt es im Hintergrund (Pet-Liste, Pet-Seite) ein Ei.
 * Sonst sieht man das fertige Pet schon, bevor das Rad stoppt (die Listen laden bei jedem Block neu).
 * Gibt null zurueck, wenn das Ei nie geladen war -> Karte ausblenden.
 */
export function useEggMask() {
  const eggs = useRef(new Map<string, PetView>());
  return (v: PetView, hatching: bigint | null): PetView | null => {
    const k = v.id.toString();
    if (v.egg) {
      eggs.current.set(k, v);
      return v;
    }
    if (hatching !== v.id) return v;
    return eggs.current.get(k) ?? null;
  };
}

const DEFAULT_ODDS = [5500, 2800, 1300, 400];

/**
 * Ei ausbruethen (2. Transaktion des Commit-Reveal): Rad dreht waehrend der Transaktion,
 * bremst auf die on-chain gewuerfelte Seltenheit ab, danach wird das Pet enthuellt.
 * Die Transaktion schickt der Reveal-Bot (api/reveal.ts) -> kein zweites MetaMask-Popup.
 * Nur wenn der Bot nicht erreichbar ist, bruetet die eigene Wallet aus.
 * Das Rad dreht erst auf Klick, auch direkt nach dem Kauf.
 */
export function HatchModal({
  petId,
  onClose,
  mode = "wallet",
}: {
  petId: bigint | null;
  onClose: () => void;
  mode?: "wallet" | "caretaker";
}) {
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const tx = useTx();
  const [phase, setPhase] = useState<Phase>("ready");
  const [tier, setTier] = useState<number | null>(null);
  const [pet, setPet] = useState<PetView | null>(null);
  const [pack, setPack] = useState<Pack>("closed");
  const [rip, setRip] = useState(0);
  const dragRef = useRef<{ x: number; moved: boolean; lastTick: number } | null>(null);
  const { data: chainOdds } = useChainQuery(["hatchOdds"], async (pc, c) =>
    ((await pc.readContract({ ...c.PetNFT, functionName: "hatchOdds" })) as readonly number[]).map(Number),
  );
  // Fallback = Werte aus PetNFT.hatchOdds(), damit das Rad auch bei langsamem Lesen sofort erscheint
  const odds = chainOdds ?? DEFAULT_ODDS;

  function reset() {
    setPhase("ready");
    setTier(null);
    setPet(null);
    setPack("closed");
    setRip(0);
    tx.clear();
  }

  async function hatchViaWallet(): Promise<number | null> {
    let rc;
    if (mode === "caretaker") {
      try {
        const chain = config.chains.find((x) => x.id === chainId)!;
        rc = await sendAsCaretaker({ pc: pc!, chain, target: c!.PetNFT, functionName: "hatch", args: [petId!] });
      } catch (e) {
        tx.setError((e as Error).message);
        return null;
      }
    } else {
      rc = await tx.send("Ei ausgebrütet", {
        ...c!.PetNFT,
        functionName: "hatch",
        args: [petId!],
      });
    }
    if (!rc) return null;
    const logs = parseEventLogs({ abi: c!.PetNFT.abi, logs: rc.logs });
    const hatched = logs.find((l) => l.eventName === "Hatched") as { args: { tier: number } } | undefined;
    tx.setSuccess(null);
    if (!hatched) {
      // > 256 Bloecke liegengelassen: neu scharf gestellt -> nochmal ausbruethen
      tx.setError("Das Ei war zu lange liegen. Es wurde neu angewärmt – bitte nochmal ausbrüten.");
      return null;
    }
    return Number(hatched.args.tier);
  }

  async function hatch() {
    if (!c || !pc || petId === null) return;
    setPhase("spinning");
    tx.clear();
    let t: number | null;
    try {
      t = (await revealViaBot("egg", petId, chainId)).tier ?? null;
    } catch {
      t = null;
    }
    if (t === null) t = await hatchViaWallet(); // Fallback: Bot nicht erreichbar
    if (t === null) return setPhase("ready");
    setPet(await loadPet(pc, c, petId));
    setTier(t);
    setPhase("stopping");
    qc.invalidateQueries();
  }

  const close = () => {
    if (phase === "spinning" || phase === "stopping") return;
    if (phase === "revealed") qc.invalidateQueries();
    reset();
    onClose();
  };

  const rar = tier !== null ? RARITY[tier] : null;

  function openPack() {
    if (pack !== "closed") return;
    setRip(1);
    setPack("tearing");
    sfx.coin();
    vibrate([14, 30, 18, 25, 40]);
    // Ablauf (CSS): aufladen 0-0.45 s, Deckel reisst 0.45-0.8 s, Karte gleitet heraus 0.6-1.4 s, Huelle faellt weg;
    // ab 1.6 s nur noch die Karte (dreht sich um) + Konfetti + Fanfare
    setTimeout(() => {
      setPack("card");
      playFanfare(tier ?? 0);
      vibrate([20, 45, 35]);
    }, 1600);
  }

  function onPackPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    if (pack !== "closed") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, moved: false, lastTick: 0 };
  }

  function onPackPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    const d = dragRef.current;
    if (!d || pack !== "closed") return;
    const dx = Math.abs(e.clientX - d.x);
    if (dx > 8) d.moved = true;
    const p = Math.min(1, dx / 130);
    setRip(p);
    if (p - d.lastTick >= 0.18) {
      d.lastTick = p;
      sfx.tap();
      vibrate(6);
    }
    if (p >= 0.55) {
      dragRef.current = null;
      openPack();
    }
  }

  function onPackPointerUp() {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d || pack !== "closed") return;
    if (!d.moved) {
      openPack();
    } else {
      setRip(0);
    }
  }

  return (
    <Modal open={petId !== null} title={phase === "revealed" ? "Geschlüpft!" : "Ei ausbrüten"} onClose={close}>
      <div className="stack hatch">
        <TxStatus {...tx} />
        {phase !== "revealed" && (
          <>
            <p className="small muted mb-0">
              Das Glücksrad zeigt, wie selten dein Pet wird. Gewürfelt wird on-chain aus dem Block deines Kaufs –
              niemand kann das Ergebnis vorher kennen oder beeinflussen.
            </p>
            <LuckyWheel odds={odds} spinning={phase === "spinning"} result={tier} onStop={() => setPhase("revealed")} />
            <OddsLegend odds={odds} />
            <button className="btn primary full" disabled={phase !== "ready" || !c} onClick={hatch}>
              {phase === "ready" ? "Rad drehen!" : "Rad dreht…"}
            </button>
          </>
        )}
        {phase === "revealed" && (!pet || !rar) && <p className="small muted">Lade dein neues Pet…</p>}
        {phase === "revealed" && pet && rar && (
          <div className="hatch-reveal" style={{ "--rar": rar.color } as React.CSSProperties}>
            <div className="hatch-tier pixel-font">{rar.name}!</div>
            <div className="pack-stage">
              {pack !== "closed" && (
                <>
                  {pack === "card" && tier === 3 && <div className="loot-flash" aria-hidden />}
                  {pack === "card" && <Confetti color={rar.color} count={[30, 40, 70, 110][tier ?? 0]} />}
                  <div className={`loot-burst pack-burst r${tier}`}>
                    <div className="loot-rays" aria-hidden />
                    <div className="flip-card">
                      <div className="flip-back" aria-hidden>
                        <div className="flip-back-inner">
                          <PixelIcon name="egg" size={54} />
                          <span className="pixel-font flip-back-title">BDL PETS</span>
                          <span className="pixel-font flip-back-tier">{rar.name}</span>
                        </div>
                      </div>
                      <div className="flip-front">
                        <NftCard view={pet} size="md" />
                      </div>
                    </div>
                  </div>
                </>
              )}
              {pack !== "card" && (
                <button
                  type="button"
                  className={`pack ${pack === "tearing" ? "tearing" : ""}`}
                  style={{ "--rip": rip } as React.CSSProperties}
                  onPointerDown={onPackPointerDown}
                  onPointerMove={onPackPointerMove}
                  onPointerUp={onPackPointerUp}
                  onPointerCancel={() => {
                    dragRef.current = null;
                    if (pack === "closed") setRip(0);
                  }}
                  aria-label="Pack aufreissen"
                >
                  <span className="pack-beam" aria-hidden />
                  <span className="pack-top" aria-hidden>
                    <span className="pack-crimp" />
                    <span className="pack-notch left" />
                    <span className="pack-notch right" />
                  </span>
                  <span className="pack-tear-cue" aria-hidden>
                    <span className="pack-tear-line" />
                    <span className="pack-tear-arrow">
                      <PixelIcon name="arrowRight" size={12} />
                    </span>
                  </span>
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <span key={i} className={`pack-bit b${i}`} aria-hidden />
                  ))}
                  <span className="pack-body">
                    <span className="pack-crest">
                      <PixelIcon name="egg" size={58} />
                    </span>
                    <span className="pack-title pixel-font">BDL PETS</span>
                    <span className="pack-sub">MYSTERY BOOSTER</span>
                    <span className="pack-tier pixel-font">{rar.name}</span>
                  </span>
                  <span className="pack-bottom" aria-hidden>
                    <span className="pack-crimp" />
                  </span>
                </button>
              )}
            </div>
            {pack === "closed" && (
              <p className="small muted mb-0">Oben quer wischen oder tippen zum Aufreissen!</p>
            )}
            {pack === "card" && (
              <button
                className="btn primary full"
                onClick={() => {
                  qc.invalidateQueries();
                  reset();
                  onClose();
                }}
              >
                Weiter
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

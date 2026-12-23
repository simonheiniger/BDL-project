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
    setPack("tearing");
    // Ablauf (CSS): aufladen 0-0.45 s, Deckel reisst 0.45-0.8 s, Karte gleitet heraus 0.6-1.4 s, Huelle faellt weg;
    // ab 1.6 s nur noch die Karte (dreht sich um) + Konfetti + Fanfare
    setTimeout(() => {
      setPack("card");
      playFanfare(tier ?? 0);
    }, 1600);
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
                  className={`pack ${pack === "tearing" ? "tearing" : ""}`}
                  onClick={openPack}
                  aria-label="Pack öffnen"
                >
                  <span className="pack-beam" aria-hidden />
                  <span className="pack-top" />
                  {[1, 2, 3, 4, 5].map((i) => (
                    <span key={i} className={`pack-bit b${i}`} aria-hidden />
                  ))}
                  <span className="pack-body">
                    <span className="pack-egg"></span>
                    <span className="pack-title pixel-font">BDL PETS</span>
                    <span className="pack-tier pixel-font">{rar.name}</span>
                  </span>
                </button>
              )}
            </div>
            {pack === "closed" && <p className="small muted mb-0">Tippe aufs Pack, um es zu öffnen!</p>}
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

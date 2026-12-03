import { useState } from "react";
import { usePublicClient } from "wagmi";
import { parseEventLogs } from "viem";
import { RARITY, useContracts } from "../contracts";
import { loadPet, useChainQuery, useTx, type PetView } from "../hooks";
import { Confetti, LuckyWheel, OddsLegend } from "./Loot";
import { Modal, NftCard, TxStatus } from "./common";

type Phase = "ready" | "spinning" | "stopping" | "revealed";

const DEFAULT_ODDS = [5500, 2800, 1300, 400];

/**
 * Ei ausbruethen (2. Transaktion des Commit-Reveal): Rad dreht waehrend der Transaktion,
 * bremst auf die on-chain gewuerfelte Seltenheit ab, danach wird das Pet enthuellt.
 */
export function HatchModal({ petId, onClose }: { petId: bigint | null; onClose: () => void }) {
  const c = useContracts();
  const pc = usePublicClient();
  const tx = useTx();
  const [phase, setPhase] = useState<Phase>("ready");
  const [tier, setTier] = useState<number | null>(null);
  const [pet, setPet] = useState<PetView | null>(null);
  const { data: chainOdds } = useChainQuery(["hatchOdds"], async (pc, c) =>
    ((await pc.readContract({ ...c.PetNFT, functionName: "hatchOdds" })) as readonly number[]).map(Number),
  );
  // Fallback = Werte aus PetNFT.hatchOdds(), damit das Rad auch bei langsamem Lesen sofort erscheint
  const odds = chainOdds ?? DEFAULT_ODDS;

  function reset() {
    setPhase("ready");
    setTier(null);
    setPet(null);
    tx.clear();
  }

  async function hatch() {
    if (!c || !pc || petId === null) return;
    setPhase("spinning");
    const rc = await tx.send("Ei ausgebrütet", {
      ...c.PetNFT,
      functionName: "hatch",
      args: [petId],
    });
    if (!rc) return setPhase("ready");
    const logs = parseEventLogs({ abi: c.PetNFT.abi, logs: rc.logs });
    const hatched = logs.find((l) => l.eventName === "Hatched") as { args: { tier: number } } | undefined;
    if (!hatched) {
      // > 256 Bloecke liegengelassen: neu scharf gestellt -> nochmal ausbruethen
      tx.setSuccess(null);
      tx.setError("Das Ei war zu lange liegen. Es wurde neu angewärmt – bitte nochmal ausbrüten.");
      return setPhase("ready");
    }
    tx.setSuccess(null);
    const [view] = await Promise.all([loadPet(pc, c, petId)]);
    setPet(view);
    setTier(Number(hatched.args.tier));
    setPhase("stopping");
  }

  const close = () => {
    if (phase === "spinning" || phase === "stopping") return;
    reset();
    onClose();
  };

  const rar = tier !== null ? RARITY[tier] : null;

  return (
    <Modal open={petId !== null} title={phase === "revealed" ? "🐣 Geschlüpft!" : "🥚 Ei ausbrüten"} onClose={close}>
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
              {phase === "ready" ? "🐣 Ausbrüten!" : "Rad dreht…"}
            </button>
          </>
        )}
        {phase === "revealed" && (!pet || !rar) && <p className="small muted">Lade dein neues Pet…</p>}
        {phase === "revealed" && pet && rar && (
          <div className="hatch-reveal" style={{ "--rar": rar.color } as React.CSSProperties}>
            <Confetti color={rar.color} count={tier! >= 2 ? 60 : 30} />
            <div className="hatch-tier pixel-font">{rar.name}!</div>
            <div className="hatch-card">
              <NftCard view={pet} size="md" />
            </div>
            <button
              className="btn primary full"
              onClick={() => {
                reset();
                onClose();
              }}
            >
              Weiter
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

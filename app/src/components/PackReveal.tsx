import { useEffect, useRef, useState } from "react";
import { RARITY } from "../contracts";
import type { PetView } from "../hooks";
import { Confetti, playFanfare } from "./Loot";
import { NftCard } from "./common";
import { PixelIcon } from "./PixelIcons";
import { sfx, vibrate } from "../sfx";

type Step = "closed" | "opening" | "done";

/** Zeitpunkt, zu dem die Vorderseite der Karte erscheint (Ablauf siehe .pk.opening in styles.css) */
const SHOW_MS = 2950;

/**
 * Enthuellung als Booster-Pack: antippen -> Streifen reisst ab -> Karte wird herausgezogen -> dreht sich um.
 * Die Karte steckt von Anfang an zwischen Rueck- und Vorderfolie; es wird nichts ausgetauscht.
 */
export function PackReveal({ pet, tier, onDone }: { pet: PetView; tier: number; onDone?: () => void }) {
  const [step, setStep] = useState<Step>("closed");
  const timers = useRef<number[]>([]);
  const rar = RARITY[tier];

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  function open() {
    if (step !== "closed") return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const at = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, calm ? 0 : ms));
    setStep("opening");
    vibrate(12);
    if (!calm) {
      for (const ms of [260, 360, 460, 560]) at(ms, sfx.tap); // Reissen
      at(300, () => vibrate([14, 30, 18]));
      at(1000, sfx.coin); // Karte gleitet heraus
    }
    at(SHOW_MS, () => {
      setStep("done");
      playFanfare(tier);
      vibrate([20, 45, 35]);
      onDone?.();
    });
  }

  return (
    <>
      <div className={`pk r${tier} ${step === "closed" ? "" : "opening"} ${step === "done" ? "done" : ""}`}>
        {step === "done" && tier === 3 && <div className="loot-flash" aria-hidden />}
        {step === "done" && <Confetti color={rar.color} count={[30, 40, 70, 110][tier]} />}
        {step === "done" && (
          <div className={`loot-burst pk-rays r${tier}`} aria-hidden>
            <div className="loot-rays" />
          </div>
        )}
        <div className="pk-shake">
          <div className="pk-foil pk-back" aria-hidden />
          <div className="pk-card" aria-hidden={step !== "done"}>
            <div className="pk-card-back" aria-hidden>
              <div className="pk-card-back-inner">
                <PixelIcon name="egg" size={54} />
                <span className="pixel-font">BDL PETS</span>
              </div>
            </div>
            <div className="pk-card-front">
              <NftCard view={pet} size="md" link={step === "done"} />
            </div>
          </div>
          <div className="pk-foil pk-front" aria-hidden>
            <span className="pk-crest">
              <PixelIcon name="egg" size={58} />
            </span>
            <span className="pk-title pixel-font">BDL PETS</span>
            <span className="pk-sub">MYSTERY BOOSTER</span>
            <span className="pk-crimp" />
          </div>
          <span className="pk-slit" aria-hidden />
          <div className="pk-lid" aria-hidden>
            <span className="pk-crimp" />
          </div>
        </div>
        {step === "closed" && <button type="button" className="pk-hit" onClick={open} aria-label="Pack öffnen" />}
      </div>
      {step === "closed" && <p className="small muted mb-0">Tippe auf das Pack, um es zu öffnen!</p>}
    </>
  );
}

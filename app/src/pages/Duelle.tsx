import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAccount } from "wagmi";
import { loadPet, useChainQuery, useMyPets, type PetView } from "../hooks";
import { PetSelect } from "../components/common";
import { BattleArena } from "../components/BattleArena";
import { DuelPanel } from "../components/DuelPanel";
import { PixelIcon } from "../components/PixelIcons";

export default function Duelle() {
  const [search] = useSearchParams();
  const { address, isConnected } = useAccount();
  const initialTarget = search.get("target") ?? "";
  const initialTargetName = search.get("targetName") ?? "";

  const { data: myIds } = useMyPets();
  const { data: myPets } = useChainQuery<PetView[]>(
    ["duelMyPets", myIds?.join(",")],
    async (pc, ct) =>
      (await Promise.all(myIds!.map((id) => loadPet(pc, ct, id)))).filter((v): v is PetView => !!v && !v.egg && !v.dead),
    !!myIds,
  );
  const [petId, setPetId] = useState<string>(() => search.get("pet") ?? "");
  const activePet = useMemo(
    () => myPets?.find((p) => p.id.toString() === petId) ?? myPets?.[0] ?? null,
    [myPets, petId],
  );

  return (
    <div className="stack">
      <section className="card hero">
        <div className="row between wrap" style={{ gap: 12 }}>
          <div>
            <h2 style={{ margin: 0 }} className="row">
              <PixelIcon name="sword" size={22} /> Kampf-Arena (KI-Bosse &amp; 1v1-Duelle)
            </h2>
            <p className="small muted mb-0">
              Alle Kämpfe auf einen Blick: Trainiere gegen KI-Bosse oder fordere andere Spieler mit frei wählbarem
              Einsatz heraus!
            </p>
          </div>
          {isConnected && activePet && myPets && myPets.length > 0 && (
            <PetSelect pets={myPets} value={activePet.id.toString()} onChange={(v) => setPetId(v)} />
          )}
        </div>
      </section>

      {!isConnected ? (
        <section className="card">
          <p className="small muted mb-0">Verbinde oben deine Wallet, um ein Pet für Kämpfe &amp; Duelle auszuwählen.</p>
        </section>
      ) : !activePet || !address ? (
        <section className="card">
          <p className="small muted mb-0">Du hast aktuell kein lebendes, geschlüpftes Pet.</p>
        </section>
      ) : (
        <div className="stack">
          {/* 1) KI-Boss-Kaempfe sofort sichtbar */}
          <section className="card stack-sm">
            <div className="row between wrap">
              <h3 style={{ margin: 0 }} className="row">
                <PixelIcon name="sword" size={18} /> KI-Boss-Kämpfe (Sofort-Training)
              </h3>
              <span className="badge cyan">PC &amp; Handy</span>
            </div>
            <BattleArena pet={activePet} owner={address} mode="wallet" />
          </section>

          {/* 2) 1v1-Skill-Duelle sofort darunter sichtbar */}
          <section className="card stack-sm">
            <div className="row between wrap">
              <h3 style={{ margin: 0 }} className="row">
                <PixelIcon name="duel" size={20} /> 1v1-Skill-Duelle (PvP)
              </h3>
              <span className="badge gold">Wählbarer Einsatz</span>
            </div>
            <DuelPanel
              pet={activePet}
              owner={address}
              mode="wallet"
              initialTarget={initialTarget}
              initialTargetName={initialTargetName}
            />
          </section>
        </div>
      )}
    </div>
  );
}

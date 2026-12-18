import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useAccount } from "wagmi";
import { loadPet, useChainQuery, useMyPets, usePreferredPetId, type PetView } from "../hooks";
import { ProgressionWidgets } from "../components/ProgressionWidgets";
import { PixelIcon } from "../components/PixelIcons";

export default function SeasonPass() {
  const [search] = useSearchParams();
  const { isConnected } = useAccount();
  const { data: myIds } = useMyPets();
  const { data: myPets } = useChainQuery<PetView[]>(
    ["seasonPassPets", myIds?.join(",")],
    async (pc, ct) =>
      (await Promise.all(myIds!.map((id) => loadPet(pc, ct, id)))).filter((v): v is PetView => !!v && !v.egg && !v.dead),
    !!myIds,
  );

  const [petId, setPetId] = usePreferredPetId(search.get("pet") ?? "");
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
              <PixelIcon name="star" size={22} /> Season Pass
            </h2>
            <p className="small muted mb-0">
              Schalte Meilenstein-Belohnungen frei, halte deine 7-Tage-Streak am Leben und meistere tägliche Quests mit deinen Pets.
            </p>
          </div>
          {isConnected && myPets && myPets.length > 1 && activePet && (
            <div className="row wrap" style={{ gap: 6 }}>
              {myPets.map((p) => (
                <button
                  key={p.id.toString()}
                  type="button"
                  className={`duel-pet-pill ${p.id === activePet.id ? "active" : ""}`}
                  onClick={() => setPetId(p.id.toString())}
                >
                  <img src={p.image} alt={p.name} className="pixel" width={20} height={20} />
                  <span>{p.name}</span>
                  <span className="xs muted">Lv {Number(p.pet.level)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {!isConnected ? (
        <section className="card">
          <p className="small muted mb-0">Verbinde oben deine Wallet, um deinen Season Pass und deine Belohnungen zu sehen.</p>
        </section>
      ) : !myPets ? (
        <section className="card">
          <p className="small muted mb-0">Lade deine Pets…</p>
        </section>
      ) : !activePet ? (
        <section className="card">
          <p className="small muted mb-0">Du hast aktuell kein lebendes, geschlüpftes Pet für den Season Pass.</p>
        </section>
      ) : (
        <ProgressionWidgets view={activePet} isOwner />
      )}
    </div>
  );
}

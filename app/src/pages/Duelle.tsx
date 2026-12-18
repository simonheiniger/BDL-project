import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAccount } from "wagmi";
import { STAT_NAMES } from "../contracts";
import { loadPet, useChainQuery, useMyPets, usePreferredPetId, type PetView } from "../hooks";
import { PetSelect } from "../components/common";
import { BattleArena } from "../components/BattleArena";
import { DuelPanel } from "../components/DuelPanel";
import { PixelIcon } from "../components/PixelIcons";

export default function Duelle() {
  const [search] = useSearchParams();
  const { address, isConnected } = useAccount();
  const initialTarget = search.get("target") ?? "";
  const initialTargetName = search.get("targetName") ?? "";
  const initialTab = search.get("tab") === "bosses" ? "bosses" : "duels";
  const [tab, setTab] = useState<"duels" | "bosses">(initialTarget ? "duels" : initialTab);

  const { data: myIds } = useMyPets();
  const { data: myPets } = useChainQuery<PetView[]>(
    ["duelMyPets", myIds?.join(",")],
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
    <div className="stack arena-hub">
      {/* Kompakter Arena-Header + Aktiver Kämpfer */}
      <section className="card hero arena-hero">
        <div className="arena-hero-top">
          <div className="arena-title-block">
            <h2 style={{ margin: 0 }} className="row">
              <PixelIcon name="sword" size={22} /> Kampf-Arena
            </h2>
            <p className="small muted mb-0">
              Wähle deinen Kämpfer und tritt in 1v1-PvP-Duellen oder gegen PvE-Bosse an.
            </p>
          </div>

          {isConnected && activePet && myPets && myPets.length > 0 && (
            <div className="arena-fighter-box">
              <div className="arena-fighter-info">
                <img src={activePet.image} alt={activePet.name} className="arena-fighter-img pixel" />
                <div>
                  <div className="xs muted" style={{ textTransform: "uppercase", letterSpacing: "0.06em" }}>
                    Aktiver Kämpfer
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <strong className="pixel-font" style={{ fontSize: "0.85rem" }}>
                      {activePet.name}
                    </strong>
                    <span className="badge gold">Lv {Number(activePet.pet.level)}</span>
                  </div>
                  <div className="arena-fighter-stats">
                    {activePet.attrs.Seltenheit && <span>{String(activePet.attrs.Seltenheit)}</span>}
                    {STAT_NAMES.map((s, idx) => (
                      <span key={s}>
                        {s} <strong>{Number(activePet.pet.stats[idx])}</strong>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              {myPets.length > 1 && (
                <div className="arena-fighter-switch">
                  <PetSelect pets={myPets} value={activePet.id.toString()} onChange={(v) => setPetId(v)} />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Aufgeräumter 2-Tab-Umschalter */}
        {isConnected && activePet && (
          <div className="arena-tabs" role="tablist" aria-label="Kampf-Modus">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "duels"}
              className={`arena-tab ${tab === "duels" ? "active" : ""}`}
              onClick={() => setTab("duels")}
            >
              <PixelIcon name="duel" size={18} />
              <span>1v1-Duelle (PvP)</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "bosses"}
              className={`arena-tab ${tab === "bosses" ? "active" : ""}`}
              onClick={() => setTab("bosses")}
            >
              <PixelIcon name="sword" size={18} />
              <span>PvE-Bosse (Training)</span>
            </button>
          </div>
        )}
      </section>

      {!isConnected ? (
        <section className="card">
          <p className="small muted mb-0">Verbinde oben deine Wallet, um ein Pet für Kämpfe &amp; Duelle auszuwählen.</p>
        </section>
      ) : !activePet || !address ? (
        <section className="card">
          <p className="small muted mb-0">Du hast aktuell kein lebendes, geschlüpftes Pet.</p>
        </section>
      ) : tab === "bosses" ? (
        <section className="card stack-sm">
          <div className="row between wrap">
            <h3 style={{ margin: 0 }} className="row">
              <PixelIcon name="sword" size={18} /> PvE-Boss-Training
            </h3>
            <span className="badge cyan">Sofort spielbar · PC &amp; Handy</span>
          </div>
          <BattleArena pet={activePet} owner={address} mode="wallet" />
        </section>
      ) : (
        <section className="card stack-sm">
          <div className="row between wrap">
            <h3 style={{ margin: 0 }} className="row">
              <PixelIcon name="duel" size={20} /> 1v1-Skill-Duelle
            </h3>
            <span className="badge gold">Wählbarer Einsatz</span>
          </div>
          <DuelPanel
            pet={activePet}
            pets={myPets}
            onSelectPet={(id) => setPetId(id)}
            owner={address}
            mode="wallet"
            initialTarget={initialTarget}
            initialTargetName={initialTargetName}
          />
        </section>
      )}
    </div>
  );
}

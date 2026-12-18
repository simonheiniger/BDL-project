import { useState } from "react";
import { useAccount, useChainId, useConnect } from "wagmi";
import { bdl, demoWallet, local } from "../wagmi";
import { formatEther, parseEventLogs } from "viem";
import { Link } from "react-router-dom";
import { useContracts } from "../contracts";
import {
  useChainQuery,
  useMyHouses,
  useMyPets,
  usePetHousing,
  useTx,
  loadPet,
  setPreferredPetId,
  type HouseView,
  type PetView,
} from "../hooks";
import { useActiveCaretaker, useOpenPhoneModal } from "../components/PhonePanel";
import { usePhoneStatus } from "../relay";
import { Modal, MoodBar, NftCard, RetroSelect, SlotPips, StatusBanner, TxStatus, tierInfo } from "../components/common";
import { HouseSprite } from "../components/HouseSprites";
import { HatchModal, useEggMask } from "../components/Hatch";
import { PixelIcon } from "../components/PixelIcons";
import { sfx } from "../sfx";

// Dateien aus app/public/gallery (manifest.json) – nach neuem prerender-gallery.ts Nummern pruefen
const SHOWCASE = [
  { file: "01.svg", label: "Katze" },
  { file: "16.svg", label: "Axolotl" },
  { file: "06.svg", label: "Drache" },
  { file: "22.svg", label: "Panda" },
  { file: "17.svg", label: "Nilpferd" },
  { file: "32.svg", label: "Mischling" },
  { file: "44.svg", label: "Mythisch" },
  { file: "65.svg", label: "Mit Krone" },
];

/** Einstieg fuer neue Spieler ohne verbundene Wallet */
function WelcomeScreen() {
  const eth = (window as unknown as { ethereum?: { request: (a: unknown) => Promise<unknown> } }).ethereum;
  const { connect, connectors, isPending } = useConnect();
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  async function addNetwork() {
    try {
      const rpcUrl =
        location.protocol === "https:" ? `${location.origin}/api/rpc` : bdl.rpcUrls.default.http[0];
      await eth!.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: `0x${bdl.id.toString(16)}`,
            chainName: "BDL-Test",
            nativeCurrency: { name: "Test-Ether", symbol: "ETH", decimals: 18 },
            rpcUrls: [rpcUrl],
          },
        ],
      });
      setMsg({ kind: "ok", text: "Netzwerk „BDL-Test“ wurde in MetaMask eingerichtet! Du kannst jetzt verbinden." });
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    }
  }

  return (
    <div className="stack">
      <section className="card hero">
        <h1>Willkommen bei BDL Pets!</h1>
        <p style={{ maxWidth: 680 }}>
          Ziehe dein eigenes <strong>Pixel-Art-Tamagotchi</strong> auf, pflege es über ein echtes{" "}
          <strong>3D-Haus mit NFC-Chip</strong>, spiele Minispiele, kreuze seltene Mischlinge und tritt in Turnieren an.
        </p>

        <div className="showcase-strip" aria-label="Beispiel-Pets">
          {SHOWCASE.map((p) => (
            <div key={p.file} className="showcase-pet">
              <img src={`/gallery/${p.file}`} alt={p.label} />
              <span>{p.label}</span>
            </div>
          ))}
        </div>

        <div className="guide-grid">
          <div className="guide-card">
            <div className="guide-icon"><PixelIcon name="house" size={24} /></div>
            <strong>1. Physisches 3D-Haus</strong>
            <p>Dein Pet lebt in einem 3D-gedruckten Haus mit NFC-Chip. Grössere Häuser bieten mehr Plätze.</p>
          </div>
          <div className="guide-card">
            <div className="guide-icon"><PixelIcon name="phone" size={24} /></div>
            <strong>2. Mit Handy pflegen</strong>
            <p>Handy ans Haus halten, füttern &amp; trainieren – schon sammelt dein Pet XP und wächst!</p>
          </div>
          <div className="guide-card">
            <div className="guide-icon"><PixelIcon name="gamepad" size={24} /></div>
            <strong>3. Spiele &amp; Fusion</strong>
            <p>Kostenlose Minispiele bringen Extra-XP. Ab Level 5 kannst du zwei Pets zu einem Mischling kreuzen.</p>
          </div>
          <div className="guide-card">
            <div className="guide-icon"><PixelIcon name="bag" size={24} /></div>
            <strong>4. Eigener Rucksack</strong>
            <p>Hüte, Trophäen und Preisgelder gehören direkt dem Pet und ziehen beim Verkauf automatisch mit.</p>
          </div>
        </div>

        <div className="onboarding">
          <h3>In 3 einfachen Schritten loslegen</h3>
          {msg && (
            <StatusBanner kind={msg.kind === "ok" ? "ok" : "err"} onClose={() => setMsg(null)}>
              {msg.text}
            </StatusBanner>
          )}
          <div className={`onboarding-step ${eth ? "done" : ""}`}>
            <span className="step-num">{eth ? "✓" : "1"}</span>
            <div className="grow small">
              <strong>{eth ? "MetaMask gefunden!" : "MetaMask installieren"}</strong>
              <div className="muted">
                {eth ? (
                  "Dein Browser ist bereit für BDL Pets."
                ) : (
                  <>
                    Installiere die kostenlose Browser-Erweiterung{" "}
                    <a href="https://metamask.io" target="_blank" rel="noreferrer">
                      metamask.io
                    </a>{" "}
                    (am PC) und lade danach diese Seite neu.
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="onboarding-step">
            <span className="step-num">2</span>
            <div className="grow small">
              <div className="row between wrap">
                <div>
                  <strong>Kurs-Testnetz hinzufügen & Test-ETH holen</strong>
                  <div className="muted">Ein Klick richtet das kostenlose Testnetz in MetaMask ein. Test-ETH gibt es im Kurs.</div>
                </div>
                <button className="btn secondary small" disabled={!eth} onClick={addNetwork}>
                  BDL-Test hinzufügen
                </button>
              </div>
            </div>
          </div>

          <div className="onboarding-step">
            <span className="step-num">3</span>
            <div className="grow small">
              <div className="row between wrap">
                <div>
                  <strong>Wallet verbinden & spielen</strong>
                  <div className="muted">Nur Spielgeld (Test-ETH) – niemals echtes Geld oder dein echtes Konto verwenden.</div>
                </div>
                <div className="row wrap">
                  <button
                    className="btn primary"
                    disabled={isPending || !eth}
                    onClick={() => connect({ connector: connectors[0] })}
                  >
                    Mit MetaMask starten
                  </button>
                  {import.meta.env.VITE_DEFAULT_CHAIN !== "24888" && (
                    <button
                      className="btn ghost small"
                      disabled={isPending}
                      onClick={() => {
                        demoWallet.set(true);
                        connect({ connector: connectors[1], chainId: local.id });
                      }}
                    >
                      Demo-Modus
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

/** Pet-Karte mit integriertem Haus-Status, Laune und direktem Einziehen-Button */
function PetEntry({
  view,
  houses,
  freeHouses,
  onMoveIn,
  onHatch,
  busy,
}: {
  view: PetView;
  houses: HouseView[];
  freeHouses: HouseView[];
  onMoveIn: (pet: PetView) => void;
  onHatch: (pet: PetView) => void;
  busy: boolean;
}) {
  const { data: housing } = usePetHousing(view.id);
  const inHouse = !!housing && housing.houseId > 0n;
  const myHouse = inHouse ? houses.find((h) => h.id === housing.houseId) : undefined;
  const houseLabel = inHouse
    ? `${myHouse ? tierInfo(myHouse.tier).name : "Haus"} #${housing.houseId.toString()}`
    : "";

  return (
    <div className="petentry">
      <NftCard view={view}>
        {view.egg && (
          <div className="nft-footer">
            <span className="xs muted">Seltenheit noch geheim – dreh am Glücksrad!</span>
            <button type="button" className="btn primary small full egg-btn" disabled={busy} onClick={() => onHatch(view)}>
              Ausbrüten
            </button>
          </div>
        )}
        {view.dead && (
          <div className="nft-footer">
            <span className="badge danger">Verhungert</span>
            <Link className="btn ghost small full" to={`/pet/${view.id}`}>
              Freilassen…
            </Link>
          </div>
        )}
        {housing && !view.egg && !view.dead && (
          <div className="nft-footer">
            {inHouse ? (
              <>
                <div className="row between xs">
                  <Link
                    to={`/house/${housing.houseId}`}
                    className="row"
                    style={{ textDecoration: "none", fontWeight: 600, gap: 4 }}
                  >
                    {myHouse && <HouseSprite tier={myHouse.tier} size={14} />}
                    <span>{houseLabel}</span>
                  </Link>
                  <span className={housing.mood < 50 ? "warn-text" : "muted"}>
                    {housing.mood === 0 ? "Hungert!" : housing.mood < 50 ? "Braucht Pflege!" : "Zuhause"}
                  </span>
                </div>
                <MoodBar mood={housing.mood} compact />
                <div className="row" style={{ gap: 6, marginTop: 6 }}>
                  <Link
                    to={`/duelle?pet=${view.id}&tab=bosses`}
                    className="btn primary small grow"
                    onClick={() => {
                      sfx.tap();
                      setPreferredPetId(view.id.toString());
                    }}
                  >
                    <PixelIcon name="sword" size={12} /> Kämpfen
                  </Link>
                  <Link
                    to={`/pet/${view.id}`}
                    className="btn ghost small"
                    onClick={() => {
                      sfx.tap();
                      setPreferredPetId(view.id.toString());
                    }}
                  >
                    <PixelIcon name="bag" size={12} />
                  </Link>
                </div>
              </>
            ) : (
              <div className="stack-sm">
                <span className="badge danger">
                  Kein Haus – nicht pflegbar{housing.mood === 0 ? " · hungert!" : ""}
                </span>
                {freeHouses.length > 0 ? (
                  <button
                    type="button"
                    className="btn primary small full"
                    disabled={busy}
                    onClick={() => onMoveIn(view)}
                  >
                    Jetzt einziehen
                  </button>
                ) : (
                  <span className="xs muted">Kein freier Hausplatz verfügbar</span>
                )}
              </div>
            )}
          </div>
        )}
      </NftCard>
    </div>
  );
}

export default function Home() {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const c = useContracts();
  const openPhone = useOpenPhoneModal();
  const phone = usePhoneStatus();
  const { data: onChainPhone } = useActiveCaretaker();
  const { data: ids } = useMyPets();
  const { data: views } = useChainQuery(
    ["myPetViews", ids?.join(",")],
    async (pc, c) => (await Promise.all(ids!.map((id) => loadPet(pc, c, id)))).filter((v) => v !== null),
    !!ids,
  );
  const { data: price } = useChainQuery(["mintPrice"], (pc, c) =>
    pc.readContract({ ...c.PetNFT, functionName: "mintPrice" }) as Promise<bigint>,
  );
  const { data: houses } = useMyHouses();
  const { data: marketPending } = useChainQuery(
    ["homeMarketPending", address],
    (pc, c) => pc.readContract({ ...c.Marketplace, functionName: "pending", args: [address] }) as Promise<bigint>,
    !!address,
  );
  const { data: arenaPending } = useChainQuery(
    ["homeArenaPending", address],
    (pc, c) => pc.readContract({ ...c.Arena, functionName: "pending", args: [address] }) as Promise<bigint>,
    !!address,
  );

  const tx = useTx();
  const [houseSel, setHouseSel] = useState("");
  const [movePet, setMovePet] = useState<PetView | null>(null);
  const [hatchId, setHatchId] = useState<bigint | null>(null);
  const eggMask = useEggMask();

  if (!isConnected) return <WelcomeScreen />;

  const freeHouses = (houses ?? []).filter((h) => h.occupants < tierInfo(h.tier).capacity);
  const target = freeHouses.find((h) => h.id.toString() === houseSel) ?? freeHouses[0];

  // Offene Spiel-Gutscheine zaehlen
  let pendingVoucherXp = 0;
  let pendingVoucherCount = 0;
  try {
    const raw = localStorage.getItem(`game-vouchers:${chainId}:${address?.toLowerCase()}`);
    const list = JSON.parse(raw ?? "[]") as { v?: { xp?: number; expiry?: string } }[];
    const now = Date.now() / 1000;
    for (const s of list) {
      if (Number(s.v?.expiry ?? 0) > now) {
        pendingVoucherCount++;
        pendingVoucherXp += Number(s.v?.xp ?? 0);
      }
    }
  } catch {
    /* ignorieren */
  }

  async function handleMoveInRequest(pet: PetView) {
    if (!c) return;
    if (freeHouses.length === 1) {
      await tx.send(`${pet.name} zieht in ${tierInfo(freeHouses[0].tier).name} #${freeHouses[0].id} ein`, {
        ...c.PetHouse,
        functionName: "moveIn",
        args: [pet.id, freeHouses[0].id],
      });
    } else {
      setMovePet(pet);
    }
  }

  return (
    <>
      <TxStatus {...tx} />

      {/* Kompakte Game-Quick-Actions auf der Startseite */}
      {(views?.length ?? 0) > 0 && (
        <div className="home-quickbar">
          <Link to="/duelle?tab=bosses" className="home-qbtn gold" onClick={() => sfx.tap()}>
            <PixelIcon name="sword" size={16} />
            <span>PvE-Bosse</span>
          </Link>
          <Link to="/spiele" className="home-qbtn cyan" onClick={() => sfx.tap()}>
            <PixelIcon name="gamepad" size={16} />
            <span>Minispiele{pendingVoucherCount > 0 ? ` (${pendingVoucherCount})` : ""}</span>
          </Link>
          <Link to="/fusion" className="home-qbtn purple" onClick={() => sfx.tap()}>
            <PixelIcon name="dna" size={16} />
            <span>Fusion</span>
          </Link>
          <Link to="/boxen" className="home-qbtn" onClick={() => sfx.tap()}>
            <PixelIcon name="gift" size={16} />
            <span>Boxen &amp; Shop</span>
          </Link>
        </div>
      )}

      {/* Aktions-Leiste: nur das Wichtigste auf einen Blick */}
      <div className="attention-bar">
        {!phone.caretaker && !phone.online && !onChainPhone && (views?.length ?? 0) > 0 && (
          <div className="attention-item cyan">
            <div className="small">
              <strong>Noch kein Handy verbunden?</strong> Verbinde einmalig die Android-App, damit du deine Pets per NFC
              am 3D-Haus pflegen kannst.
            </div>
            <button className="btn secondary small" onClick={openPhone}>
              Handy einrichten →
            </button>
          </div>
        )}
        {pendingVoucherCount > 0 && (
          <div className="attention-item">
            <div className="small">
              <strong>{pendingVoucherCount} Spiel-Gutscheine bereit!</strong> Du kannst jetzt{" "}
              <strong>+{pendingVoucherXp} XP</strong> abholen.
            </div>
            <Link className="btn primary small" to="/spiele">
              XP einlösen →
            </Link>
          </div>
        )}
        {marketPending !== undefined && marketPending > 0n && (
          <div className="attention-item ok">
            <div className="small">
              <strong>Verkaufserlös bereit:</strong> {formatEther(marketPending)} ETH warten im Marktplatz auf dich.
            </div>
            <Link className="btn primary small" to="/market">
              Auszahlen →
            </Link>
          </div>
        )}
        {arenaPending !== undefined && arenaPending > 0n && (
          <div className="attention-item ok">
            <div className="small">
              <strong>Arena-Guthaben bereit:</strong> {formatEther(arenaPending)} ETH warten in der Arena auf dich.
            </div>
            <Link className="btn primary small" to="/arena">
              Auszahlen →
            </Link>
          </div>
        )}
      </div>

      {/* Sektion: Meine Pets */}
      <div className="row between wrap" style={{ marginBottom: 12 }}>
        <div>
          <h2 style={{ marginBottom: 2 }}>Meine Pets {views ? `(${views.length})` : ""}</h2>
          <p className="xs muted mb-0">Klicke auf ein Pet für Details, Pflege, Kleidung und Verkauf.</p>
        </div>
        {c && price !== undefined && (
          <div className="row wrap">
            {freeHouses.length > 1 && (
              <RetroSelect
                align="right"
                value={target?.id.toString() ?? ""}
                onChange={setHouseSel}
                options={freeHouses.map((h) => ({
                  value: h.id.toString(),
                  label: `${tierInfo(h.tier).emoji} ${tierInfo(h.tier).name} #${h.id.toString()}`,
                  hint: `${tierInfo(h.tier).capacity - h.occupants} frei`,
                }))}
              />
            )}
            <button
              className="btn primary"
              disabled={!!tx.pending || !target}
              title={target ? "Mystery-Ei kaufen und am Glücksrad ausbrüten" : "Kein freier Hausplatz verfügbar"}
              onClick={async () => {
                const rc = await tx.send("Ei gekauft", {
                  ...c.PetNFT,
                  functionName: "mint",
                  args: [target!.id],
                  value: price,
                });
                if (!rc) return;
                const minted = parseEventLogs({ abi: c.PetNFT.abi, logs: rc.logs }).find((l) => l.eventName === "Minted") as
                  | { args: { petId: bigint } }
                  | undefined;
                tx.clear();
                if (minted) setHatchId(minted.args.petId);
              }}
            >
              Ei kaufen ({formatEther(price)} ETH)
            </button>
          </div>
        )}
      </div>

      {houses && freeHouses.length === 0 && hatchId === null && (
        <StatusBanner kind="warn">
          <strong>
            {houses.length === 0 ? "Du hast noch kein 3D-Haus." : "Alle deine Häuser sind voll."}
          </strong>{" "}
          Neue Pets brauchen einen freien Platz in einem physischen 3D-Haus mit NFC-Chip.
          {houses.length === 0 && " Frag deinen Kurs-Host oder Admin nach deinem ersten Haus!"}
        </StatusBanner>
      )}

      {views?.length === 0 && freeHouses.length > 0 && (
        <div className="card highlight" style={{ textAlign: "center", padding: "24px 18px" }}>
          <div style={{ fontSize: "2.4rem", marginBottom: 6 }}></div>
          <h3>Du hast noch kein Pet!</h3>
          <p className="small muted">
            In deinem Haus <strong>{tierInfo(freeHouses[0].tier).name} #{freeHouses[0].id.toString()}</strong> ist Platz
            frei. Klicke oben auf <strong>„Ei kaufen“</strong> und dreh am Glücksrad, um dein erstes Tamagotchi schlüpfen zu lassen!
          </p>
        </div>
      )}

      <div className="cards">
        {views?.map((live) => {
          const v = eggMask(live, hatchId);
          return v && (
          <PetEntry
            key={v.id.toString()}
            view={v}
            houses={houses ?? []}
            freeHouses={freeHouses}
            onMoveIn={handleMoveInRequest}
            onHatch={(p) => setHatchId(p.id)}
            busy={!!tx.pending}
          />
          );
        })}
      </div>

      {/* Sektion: Meine Haeuser */}
      <div className="row between wrap" style={{ marginTop: 8, marginBottom: 12 }}>
        <div>
          <h2 style={{ marginBottom: 2 }}>Meine Häuser {houses ? `(${houses.length})` : ""}</h2>
          <p className="xs muted mb-0">Öffne ein Haus, um alle Bewohner zusammen zu sehen und zu pflegen.</p>
        </div>
      </div>

      {houses?.length === 0 && (
        <div className="card subtle">
          <p className="small muted mb-0">
            Noch keine Häuser in deiner Wallet. Ein 3D-Haus mit NFC-Chip bekommst du im Kurs oder von einem Admin.
          </p>
        </div>
      )}

      <div className="grid">
        {houses?.map((h) => {
          const t = tierInfo(h.tier);
          const free = t.capacity - h.occupants;
          return (
            <Link key={h.id.toString()} to={`/house/${h.id}`} className="card housecard">
              <div className="row between" style={{ width: "100%" }}>
                <span className="houseicon">
                  <HouseSprite tier={h.tier} size={48} />
                </span>
                <span className={`badge ${free > 0 ? "ok" : ""}`}>
                  {free > 0 ? `${free} ${free === 1 ? "Platz" : "Plätze"} frei` : "Voll"}
                </span>
              </div>
              <div>
                <strong className="pixel-font small">
                  {t.name} #{h.id.toString()}
                </strong>
                <div className="row mt-1">
                  <SlotPips used={h.occupants} total={t.capacity} />
                  <span className="xs muted">
                    {h.occupants}/{t.capacity} belegt
                  </span>
                </div>
              </div>
              <div className="row between xs muted" style={{ width: "100%", marginTop: 4 }}>
                <span>Laune: −{t.decay}/Tag</span>
                <span style={{ color: "var(--accent2)" }}>Öffnen →</span>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Dezenter Technik-Bereich fuer Fortgeschrittene */}
      <details className="tech-box" style={{ marginTop: 24 }}>
        <summary>Erweiterte Werkzeuge (NFC-Chip & Handy)</summary>
        <div className="row wrap">
          <button className="btn small" onClick={openPhone}>
            Handy-Kopplung verwalten
          </button>
          <Link className="btn ghost small" to="/nfc">
            NFC-Chip neu programmieren
          </Link>
        </div>
      </details>

      {/* Modal: Haus auswaehlen fuer direkten Einzug */}
      <Modal
        open={!!movePet}
        title={movePet ? `Wo soll ${movePet.name} einziehen?` : ""}
        onClose={() => setMovePet(null)}
      >
        {movePet && c && (
          <div className="stack">
            <p className="small muted mb-0">Wähle ein Haus mit freiem Platz:</p>
            {freeHouses.map((h) => {
              const t = tierInfo(h.tier);
              return (
                <button
                  key={h.id.toString()}
                  className="btn full"
                  style={{ justifyContent: "space-between" }}
                  disabled={!!tx.pending}
                  onClick={async () => {
                    const pet = movePet;
                    setMovePet(null);
                    await tx.send(`${pet.name} zieht in ${t.name} #${h.id} ein`, {
                      ...c.PetHouse,
                      functionName: "moveIn",
                      args: [pet.id, h.id],
                    });
                  }}
                >
                  <span className="row" style={{ gap: 8 }}>
                    <HouseSprite tier={h.tier} size={26} /> {t.name} #{h.id.toString()}
                  </span>
                  <span className="xs muted">
                    {t.capacity - h.occupants} frei · −{t.decay}/Tag
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </Modal>

      <HatchModal petId={hatchId} onClose={() => setHatchId(null)} />
    </>
  );
}

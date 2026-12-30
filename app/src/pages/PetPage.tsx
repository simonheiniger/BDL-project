import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAccount, useChainId, usePublicClient } from "wagmi";
import { formatEther, parseEther, type Address } from "viem";
import { ACTIONS, ZERO, slotItem, useContracts } from "../contracts";
import {
  wardrobeItemsTransfer,
  type Item,
  useCare,
  useCareMeta,
  useChainQuery,
  useHouse,
  useInventory,
  useMyHouses,
  usePet,
  usePetHousing,
  useShopItems,
  useStarvation,
  useTx,
} from "../hooks";
import { usePhoneStatus } from "../relay";
import { graveText } from "../graveTexts";
import {
  ProgressionWidgets,
  countClaimablePassRewards,
  usePetProgression,
} from "../components/ProgressionWidgets";
import { useScan } from "../scan";
import { useOpenPhoneModal } from "../components/PhonePanel";
import { HatchModal, useEggMask } from "../components/Hatch";
import { PetBagAndShop } from "../components/BagShop";
import { PixelIcon } from "../components/PixelIcons";
import {
  Modal,
  MoodBar,
  NftCard,
  StatBars,
  StatusBanner,
  SteckbriefCard,
  Tabs,
  TxStatus,
  XpBar,
  formatDuration,
  short,
  tierInfo,
} from "../components/common";

type PetTab = "care" | "pass" | "bag" | "details";

/** Gleiche Regeln wie PetNames.validName: 1..24 Bytes, Buchstaben/Ziffern/Leerzeichen/-, Umlaute, keine Rand-/Doppel-Leerzeichen */
const NAME_RE = /^[A-Za-z0-9äöüÄÖÜß-]+( [A-Za-z0-9äöüÄÖÜß-]+)*$/;
const validPetName = (n: string) => NAME_RE.test(n) && new TextEncoder().encode(n).length <= 24;

export default function PetPage() {
  const { id: idParam } = useParams();
  const [search] = useSearchParams();
  const id = idParam ? BigInt(idParam) : undefined;
  const { address } = useAccount();
  const c = useContracts();
  const pc = usePublicClient();
  const openPhone = useOpenPhoneModal();
  const { data: liveView, isLoading } = usePet(id);
  const { data: progData } = usePetProgression(liveView);
  // Waehrend des Ausbruetens bleibt die Seite beim Ei, damit das Pet erst nach dem Rad sichtbar wird
  const [hatchOpen, setHatchOpen] = useState(false);
  const eggMask = useEggMask();
  const view = liveView ? (eggMask(liveView, hatchOpen ? liveView.id : null) ?? liveView) : liveView;
  const { data: inv } = useInventory(view?.account);
  const { data: items } = useShopItems();
  const { data: myHouses } = useMyHouses();
  const tx = useTx();
  const care = useCare(tx);
  const chainId = useChainId();
  const { data: housing } = usePetHousing(id);
  const { data: starving } = useStarvation(id);
  const { data: house } = useHouse(housing && housing.houseId > 0n ? housing.houseId : undefined);
  const scan = useScan(chainId, housing?.houseId);
  const phone = usePhoneStatus();
  const canCare = !!scan || (phone.online && !!housing && phone.houses.includes(Number(housing.houseId)));
  const [awake, setAwake] = useState(search.has("nfc"));
  const [price, setPrice] = useState("0.0005");
  const [tab, setTab] = useState<PetTab>("care");

  const { careInfo, cooldownSec } = useCareMeta(id, view ? Number(view.pet.level) : undefined, address);

  useEffect(() => {
    if (!awake) return;
    const t = setTimeout(() => setAwake(false), 2500);
    return () => clearTimeout(t);
  }, [awake]);

  // Wiederbeleben: Preis aus PetNFT (null, solange der Contract das noch nicht kann)
  const { data: revivePrice } = useChainQuery(
    ["revivePrice"],
    async (pc, c) =>
      ((await pc.readContract({ ...c.PetNFT, functionName: "revivePrice" }).catch(() => null)) as bigint | null),
    true,
  );
  const [reviveOpen, setReviveOpen] = useState(false);

  const { data: listing } = useChainQuery(
    ["listing", id?.toString()],
    async (pc, c) => {
      const [seller, price] = (await pc.readContract({ ...c.Marketplace, functionName: "listings", args: [id] })) as [
        Address,
        bigint,
        bigint,
      ];
      return seller === ZERO ? null : { seller, price };
    },
    id !== undefined,
  );

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const isOwner = !!view && address?.toLowerCase() === view.owner.toLowerCase();

  // Falls Besucher nicht der Besitzer ist, auf Rucksack-Tab statt Pflege starten
  useEffect(() => {
    if (view && (!isOwner || view.egg || view.dead) && tab === "care") setTab("bag");
  }, [view, isOwner, tab]);
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [nameOpen, setNameOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const navigate = useNavigate();

  if (isLoading) return <p className="muted">Lade Pet…</p>;
  if (!view || !c) return <StatusBanner kind="err">Pet #{idParam} existiert nicht (evtl. verschmolzen oder ungültige Nummer).</StatusBanner>;

  const { pet } = view;
  const cdLeft =
    cooldownSec !== undefined && cooldownSec > 0
      ? Math.max(0, Number(pet.lastAction) + cooldownSec - Math.floor(now / 1000))
      : 0;
  const freeHouses = (myHouses ?? []).filter((h) => h.occupants < tierInfo(h.tier).capacity);
  // Slots 0..3 verwaltet der PetNFT, 4..6 der Kleiderschrank (Wardrobe)
  const equip = (item: Item) =>
    tx.send("Angezogen", {
      ...(item.source === 2 ? c.Wardrobe! : c.PetNFT),
      functionName: "equip",
      args: [id, item.id],
    });
  const unequip = (slot: number) =>
    tx.send("Ausgezogen", {
      ...(slot >= 4 ? c.Wardrobe! : c.PetNFT),
      functionName: "unequip",
      args: [id, slot >= 4 ? slot - 4 : slot],
    });
  const setOutfit = (items4: [number, number, number, number], items3: [number, number, number]) =>
    tx.send("Outfit angezogen", {
      ...c.PetNFT,
      functionName: "setOutfit",
      args: [id, items4, items3],
    });

  const claimablePass = view ? countClaimablePassRewards(Number(view.pet.level), progData) : 0;

  const tabItems: { id: PetTab; label: string; badge?: number }[] = [
    ...(isOwner && !view.egg && !view.dead ? [{ id: "care" as const, label: "Pflegen" }] : []),
    ...(!view.egg && !view.dead
      ? [{ id: "pass" as const, label: "Season Pass", ...(claimablePass > 0 ? { badge: claimablePass } : {}) }]
      : []),
    {
      id: "bag",
      label: "Rucksack & Shop",
      badge: (inv?.cosmetics.length ?? 0) + (inv?.trophies.length ?? 0),
    },
    { id: "details", label: isOwner ? "Steckbrief & Verkauf" : "Steckbrief" },
  ];

  return (
    <>
      <div className="breadcrumb">
        <Link to="/">← Meine Pets</Link>
        {housing && housing.houseId > 0n && (
          <>
            <span>/</span>
            <Link to={`/house/${housing.houseId}`}>Haus #{housing.houseId.toString()}</Link>
          </>
        )}
      </div>

      <TxStatus {...tx} />

      {search.has("nfc") && (
        <StatusBanner kind="ok">NFC-Haus gescannt – dein Pet ist wach und bereit!</StatusBanner>
      )}

      {/* Kompakter Hero */}
      <section className="pethero">
        <NftCard view={view} size="lg" awake={awake} link={false} />
        <div className="grow card stack">
          <div className="row between wrap">
            <div>
              <h2 style={{ margin: 0 }}>{view.name}</h2>
              {view.kind !== view.name && <div className="small muted">{view.kind}</div>}
              {isOwner && c.PetNames && !view.egg && !view.dead && !view.named && (
                <button
                  type="button"
                  className="btn ghost small"
                  style={{ margin: "4px 0" }}
                  onClick={() => {
                    setNewName("");
                    setNameOpen(true);
                  }}
                >
                  Eigenen Namen geben
                </button>
              )}
              <div className="xs muted">
                Token #{view.id.toString()} · {Number(pet.fusionCount)}× verschmolzen ·{" "}
                {isOwner ? (view.dead ? "Gehörte dir" : "Gehört dir") : `${view.dead ? "Gehörte" : "Besitzer"} ${short(view.owner)}`}
              </div>
            </div>
            {listing && <span className="badge gold">{formatEther(listing.price)} ETH</span>}
          </div>

          {housing && !view.dead && (
            <div className="card subtle mb-0 stack-sm">
              <div className="row between small">
                <span>
                  {housing.houseId > 0n && house ? (
                    <>
                      {tierInfo(house.tier).emoji}{" "}
                      <Link to={`/house/${housing.houseId}`} style={{ fontWeight: 600 }}>
                        {tierInfo(house.tier).name} #{housing.houseId.toString()}
                      </Link>
                    </>
                  ) : (
                    <span className="warn-text">Wohnt in keinem Haus</span>
                  )}
                </span>
                <span className="xs muted">
                  {housing.houseId === 0n ? "sinkt wie in der Hütte" : "Zufriedenheit"}
                </span>
              </div>
              <MoodBar mood={housing.mood} />
              {starving && starving.nextLossAt > 0 && (
                <div className="xs warn-text">
                  <strong>{view.name} hungert!</strong> In{" "}
                  <strong>{formatDuration(Math.max(0, starving.nextLossAt - Math.floor(now / 1000)))}</strong> verliert
                  es ein Level{Number(pet.level) <= 1 ? " – auf Level 1 heisst das: es verhungert" : ""}. Jede Pflege per
                  NFC stoppt das Hungern.
                </div>
              )}
            </div>
          )}

          {/* Direktes Einziehen fuer obdachlose Pets */}
          {isOwner && housing && housing.houseId === 0n && !view.dead && (
            <div className="card highlight mb-0 stack-sm">
              <strong className="small">Dieses Pet braucht ein Zuhause!</strong>
              <p className="xs muted mb-0">Ohne Haus kann es nicht gepflegt werden. Lass es direkt hier einziehen:</p>
              {freeHouses.length > 0 ? (
                <div className="row wrap">
                  {freeHouses.map((h) => (
                    <button
                      key={h.id.toString()}
                      className="btn primary small"
                      disabled={!!tx.pending}
                      onClick={() =>
                        tx.send(`${view.name} zieht in Haus #${h.id} ein`, {
                          ...c.PetHouse,
                          functionName: "moveIn",
                          args: [id, h.id],
                        })
                      }
                    >
                      {tierInfo(h.tier).emoji} In {tierInfo(h.tier).name} #{h.id.toString()} einziehen
                    </button>
                  ))}
                </div>
              ) : (
                <p className="xs warn-text mb-0">
                  Du hast aktuell keinen freien Platz in deinen Häusern. Lass erst ein anderes Pet ausziehen oder hol dir
                  ein grösseres Haus.
                </p>
              )}
            </div>
          )}

          {view.egg ? (
            <div className="card highlight mb-0 stack-sm">
              <strong className="small">Noch ein Mystery-Ei</strong>
              <p className="xs muted mb-0">
                Art, Seltenheit und Stats entstehen beim Ausbrüten. Erst danach kannst du es pflegen und anziehen.
              </p>
              {isOwner && (
                <button className="btn primary egg-btn" disabled={!!tx.pending} onClick={() => setHatchOpen(true)}>
                  Ausbrüten
                </button>
              )}
            </div>
          ) : view.dead ? (
            <div className="card danger-zone mb-0 stack-sm">
              <strong className="small">{view.name} ist für immer eingeschlafen</strong>
              <p className="xs muted mb-0">
                {graveText(view.attrs.Spezies, view.name)} Jetzt wacht sein kleiner Geist über dem Grabstein – und
                erinnert sich an jedes Spiel und jedes Abenteuer mit dir.
              </p>
              <p className="xs muted mb-0">
                {revivePrice != null
                  ? `Du kannst ${view.name} für ${formatEther(revivePrice)} ETH ins Leben zurückholen – es wacht als Baby mit voller Laune wieder auf. Oder du lässt es in Frieden gehen:`
                  : "Du kannst es in Frieden gehen lassen:"}{" "}
                Unter „Steckbrief“ freilassen – dann ist es für immer fort, und mit ihm alles, was in seinem Rucksack
                war. Nur der Hausplatz wird wieder frei.
              </p>
              {isOwner && revivePrice != null && (
                <button className="btn primary" disabled={!!tx.pending} onClick={() => setReviveOpen(true)}>
                  {view.name} wiederbeleben ({formatEther(revivePrice)} ETH)
                </button>
              )}
            </div>
          ) : (
            <>
              <XpBar pet={pet} />
              <StatBars stats={pet.stats} />
              {isOwner && (
                <div className="row wrap" style={{ gap: 8 }}>
                  <Link to={`/spiele?pet=${view.id.toString()}`} className="btn primary small">
                    <PixelIcon name="gamepad" size={14} /> Spiele &amp; Training
                  </Link>
                  <Link to={`/duelle?pet=${view.id.toString()}`} className="btn secondary small">
                    <PixelIcon name="sword" size={14} /> Kämpfe &amp; 1v1
                  </Link>
                  <Link to={`/boxen?pet=${view.id.toString()}`} className="btn ghost small">
                    <PixelIcon name="gift" size={14} /> Geschenkboxen
                  </Link>
                </div>
              )}
            </>
          )}
        </div>
      </section>
      <HatchModal petId={hatchOpen ? view.id : null} onClose={() => setHatchOpen(false)} />
      <Modal open={reviveOpen} title={`${view.name} zurückholen?`} onClose={() => setReviveOpen(false)}>
        <div className="stack">
          <p className="small mb-0">
            Für <strong>{revivePrice != null ? formatEther(revivePrice) : "?"} ETH</strong> wacht {view.name} wieder auf:
            als Baby (Level 2), mit voller Laune und den Stats von damals. Diesmal gut aufpassen und regelmässig pflegen!
          </p>
          <div className="row wrap">
            <button
              className="btn primary"
              disabled={!!tx.pending || revivePrice == null}
              onClick={async () => {
                const ok = await tx.send(`${view.name} ist zurück! `, {
                  ...c.PetNFT,
                  functionName: "revive",
                  args: [view.id],
                  value: revivePrice!,
                });
                if (ok) setReviveOpen(false);
              }}
            >
              Ja, zurückholen
            </button>
            <button className="btn ghost" onClick={() => setReviveOpen(false)}>
              Abbrechen
            </button>
          </div>
        </div>
      </Modal>
      <Modal open={nameOpen} title="Namen geben" onClose={() => setNameOpen(false)}>
        <div className="stack">
          <p className="small mb-0">
            Gib <strong>{view.name}</strong> einen eigenen Namen. Das geht <strong>nur ein einziges Mal</strong> und
            ist gratis (nur Gas). Der Name bleibt beim Pet, auch wenn du es verkaufst.
          </p>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            maxLength={24}
            placeholder={view.name}
            aria-label="Neuer Name"
            autoFocus
          />
          <p className={`xs mb-0 ${newName && !validPetName(newName) ? "warn-text" : "muted"}`}>
            Max. 24 Zeichen: Buchstaben (auch ä ö ü), Zahlen, Bindestrich und einzelne Leerzeichen.
          </p>
          <p className="xs warn-text mb-0">
            Der Name steht <strong>öffentlich und für immer</strong> auf der Blockchain – bitte keine echten Namen
            oder persönlichen Angaben verwenden.
          </p>
          <button
            className="btn primary"
            disabled={!!tx.pending || !validPetName(newName)}
            onClick={async () => {
              const ok = await tx.send(`${view.name} heisst jetzt ${newName}`, {
                ...c.PetNames!,
                functionName: "setName",
                args: [id, newName],
              });
              if (ok) setNameOpen(false);
            }}
          >
            „{newName || "…"}“ für immer festlegen
          </button>
        </div>
      </Modal>

      {/* Tab-Leiste */}
      <Tabs items={tabItems} active={tab} onChange={setTab} />

      {/* -------------------- TAB 1: PFLEGEN -------------------- */}
      {tab === "care" && isOwner && (
        <section className="card stack">
          <div className="row between wrap">
            <h3 style={{ margin: 0 }}>Pet pflegen</h3>
            {careInfo && careInfo.productPrice > 0n && (
              <span className="xs muted">
                Gebühr: {formatEther(careInfo.fee)} ETH · jede Aktion {careInfo.maxPerDay}× pro Tag
              </span>
            )}
          </div>

          {housing && housing.houseId === 0n && (
            <StatusBanner kind="warn">
              Lass dein Pet zuerst oben in eines deiner Häuser einziehen – danach kannst du es pflegen.
            </StatusBanner>
          )}

          {housing && housing.houseId > 0n && !canCare && (
            <StatusBanner kind="info">
              <div className="row between wrap">
                <div className="grow">
                  <strong>NFC-Scan nötig:</strong> Halte dein Handy an den Chip von{" "}
                  <strong>Haus #{housing.houseId.toString()}</strong> (am einfachsten direkt in der Android-App!).
                </div>
                <button className="btn secondary small" onClick={openPhone}>
                  Handy verbinden
                </button>
              </div>
            </StatusBanner>
          )}

          {cdLeft > 0 && (
            <StatusBanner kind="warn">
              Pause läuft noch: <strong>{formatDuration(cdLeft)}</strong>
              {careInfo && careInfo.products > 0n
                ? " (Du hast ein Pflegeprodukt – es verkürzt die Pause automatisch auf ¼!)"
                : ""}
            </StatusBanner>
          )}

          <p className="xs muted mb-0">
            Jede Pflege gibt <strong>+20 XP</strong> (bei Laune unter 50 % etwas weniger). Die Aktion, die du am häufigsten
            nutzt, stärkt beim nächsten Level-Up diesen Wert besonders (+3 statt +1)!
          </p>

          <div className="action-grid">
            {ACTIONS.map((a, i) => {
              const doneToday = careInfo ? (careInfo.done[i] ?? 0) >= careInfo.maxPerDay : false;
              const disabled = !!tx.pending || !canCare || !housing || housing.houseId === 0n || doneToday;
              return (
                <button
                  key={a.label}
                  type="button"
                  className={`action-btn ${doneToday ? "done" : ""}`}
                  disabled={disabled}
                  onClick={async () => {
                    setAwake(true);
                    await care(id!, housing!.houseId, i, a.label);
                  }}
                >
                  <div className="action-btn-top">
                    <span className="action-btn-title">
                      {a.emoji} {a.label}
                    </span>
                    <span className="badge">{doneToday ? "Erledigt" : a.stat}</span>
                  </div>
                  <span className="xs muted">
                    {doneToday
                      ? "Heute schon gemacht"
                      : !canCare
                        ? "Erst NFC-Haus scannen"
                        : `Stärkt ${a.stat} · Fokus ${Number(pet.focus[i])}`}
                  </span>
                </button>
              );
            })}
          </div>

          {careInfo && careInfo.productPrice > 0n && (
            <div className="card subtle mb-0 row between wrap">
              <div>
                <strong className="small">Pflegeprodukte: {careInfo.products.toString()}</strong>
                <div className="xs muted">
                  Verkürzt die Wartezeit zwischen Pflegen auf ¼ – wird automatisch nur benutzt, wenn nötig.
                </div>
              </div>
              <button
                className="btn secondary small"
                disabled={!!tx.pending}
                onClick={() =>
                  tx.send("Pflegeprodukt gekauft", {
                    ...c.PetNFT,
                    functionName: "buyProducts",
                    args: [1n],
                    value: careInfo.productPrice,
                  })
                }
              >
                +1 kaufen ({formatEther(careInfo.productPrice)} ETH)
              </button>
            </div>
          )}
        </section>
      )}

      {/* -------------------- TAB 2: SEASON PASS -------------------- */}
      {tab === "pass" && !view.egg && !view.dead && (
        <ProgressionWidgets view={view} isOwner={isOwner} onGoCare={isOwner ? () => setTab("care") : undefined} />
      )}

      {/* -------------------- TAB 3: RUCKSACK & SHOP -------------------- */}
      {tab === "bag" && (() => {
        const eqCnt = [0, 1, 2, 3, 4, 5, 6].filter((s) => slotItem(view.pet.equipped, view.worn, s) > 0).length;
        const nextGoal = eqCnt < 1 ? "noch 1 Teil bis +10% Feuerrate" : eqCnt < 3 ? `noch ${3 - eqCnt} bis +1 Start-Schild` : eqCnt < 5 ? `noch ${5 - eqCnt} bis +15% Schaden` : "Alle 3 Kampf-Perks aktiv!";
        return (
          <div className="stack-sm">
            {!view.egg && !view.dead && (
              <div className="equip-perk-bar">
                <div className="row between wrap" style={{ gap: 6 }}>
                  <strong className="small row">
                    <PixelIcon name="crown" size={15} /> Boss-Arena Kleidungs-Perks ({eqCnt}/5)
                  </strong>
                  <span className="xs" style={{ color: eqCnt >= 5 ? "var(--ok)" : "var(--accent)" }}>
                    {nextGoal}
                  </span>
                </div>
                <div className="equip-perk-steps">
                  <span className={`badge ${eqCnt >= 1 ? "ok" : ""}`}>1+ Teil: +10% Feuerrate</span>
                  <span className={`badge ${eqCnt >= 3 ? "ok" : ""}`}>3+ Teile: +1 Schild</span>
                  <span className={`badge ${eqCnt >= 5 ? "ok" : ""}`}>5+ Teile: +15% Schaden</span>
                </div>
              </div>
            )}
            <PetBagAndShop
              view={view}
              inv={inv}
              items={items}
              isOwner={isOwner}
              address={address}
              contracts={c}
              tx={tx}
              onEquip={equip}
              onUnequip={unequip}
              onSetOutfit={setOutfit}
            />
          </div>
        );
      })()}

      {/* -------------------- TAB 4: STECKBRIEF & VERKAUF -------------------- */}
      {tab === "details" && (
        <div className="stack">
          <SteckbriefCard view={view} />

          {isOwner && !view.dead && (
            <section className="card stack">
              <h3 style={{ margin: 0 }}>Auf dem Marktplatz verkaufen</h3>
              {listing ? (
                <div className="row between wrap">
                  <div>
                    <div className="small">
                      <strong>Aktuell angeboten für {formatEther(listing.price)} ETH</strong>
                    </div>
                    <div className="xs muted">Andere Spieler können dieses Pet im Marktplatz kaufen.</div>
                  </div>
                  <button
                    className="btn danger small"
                    disabled={!!tx.pending}
                    onClick={() =>
                      tx.send("Angebot zurückgezogen", { ...c.Marketplace, functionName: "cancel", args: [id] })
                    }
                  >
                    Angebot zurückziehen
                  </button>
                </div>
              ) : (
                <>
                  <p className="xs muted mb-0">
                    Der Käufer erhält dein Pet <strong>inklusive komplettem Rucksack</strong> (Kleidung, Trophäen,
                    Preisgeld). Hinweis: Es sind 2 kurze Bestätigungen in MetaMask nötig (Freigeben + Einstellen).
                  </p>
                  <div className="row wrap">
                    <input
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      style={{ width: "7rem" }}
                      inputMode="decimal"
                      aria-label="Verkaufspreis in ETH"
                    />
                    <span className="small">ETH</span>
                    <button
                      className="btn primary"
                      disabled={!!tx.pending}
                      onClick={async () => {
                        const ok = await tx.send("Schritt 1/2: Marktplatz freigeben", {
                          ...c.PetNFT,
                          functionName: "approve",
                          args: [c.Marketplace.address, id],
                        });
                        if (ok) {
                          await tx.send("Schritt 2/2: Auf Marktplatz gestellt", {
                            ...c.Marketplace,
                            functionName: "list",
                            args: [id, parseEther(price)],
                          });
                        }
                      }}
                    >
                      Jetzt verkaufen
                    </button>
                  </div>
                </>
              )}
            </section>
          )}

          {isOwner && (
            <section className="card danger-zone">
              <h3>Freilassen</h3>
              <p className="xs muted">
                {view.dead ? (
                  <>
                    Das Grab wird aufgelöst und der Hausplatz frei. Weil {view.name} verhungert ist, verfällt sein
                    Rucksack: Accessoires und ETH darin sind für immer verloren.
                  </>
                ) : (
                  <>
                    Das Pet wird endgültig gelöscht (Burn) und macht seinen Hausplatz frei. Accessoires und ETH aus dem
                    Rucksack bekommst du vorher zurück. Siegerurkunden gehen verloren.
                  </>
                )}
              </p>
              <button className="btn danger small" disabled={!!tx.pending} onClick={() => setReleaseOpen(true)}>
                {view.name} freilassen
              </button>
            </section>
          )}

          <Modal open={releaseOpen} title="Wirklich freilassen?" onClose={() => setReleaseOpen(false)}>
            <div className="stack">
              <p className="small mb-0">
                <strong>{view.name}</strong> wird für immer gelöscht – das lässt sich nicht rückgängig machen.
                {(inv?.trophies.length ?? 0) > 0 && ` Seine ${inv!.trophies.length} Siegerurkunde(n) gehen dabei verloren.`}
                {view.dead && " Sein Rucksack mit allen Accessoires und ETH verfällt."}
              </p>
              <div className="row wrap">
                <button className="btn ghost" onClick={() => setReleaseOpen(false)}>
                  Abbrechen
                </button>
                <button
                  className="btn danger"
                  disabled={!!tx.pending}
                  onClick={async () => {
                    setReleaseOpen(false);
                    // Kleiderschrank-Items nimmt release() nicht mit -> vorher selbst zum Besitzer schicken
                    // (nicht bei verhungerten Pets: deren Rucksack ist gesperrt und verfaellt)
                    if (pc && address && !view.dead) {
                      const move = await wardrobeItemsTransfer(pc, c, view.account, address);
                      if (move && !(await tx.send("Kleiderschrank-Teile zu dir geschickt", move))) return;
                    }
                    const rc = await tx.send(`${view.name} freigelassen`, {
                      ...c.PetNFT,
                      functionName: "release",
                      args: [id],
                    });
                    if (rc) navigate("/");
                  }}
                >
                  Ja, endgültig freilassen
                </button>
              </div>
            </div>
          </Modal>

          <details className="tech-box">
            <summary>Technische Blockchain-Details (ERC-6551)</summary>
            <div className="stack-sm xs muted">
              <div>
                Besitzer-Adresse: <code>{view.owner}</code>
              </div>
              <div>
                Pet-Wallet (ERC-6551 TBA): <code>{view.account}</code>
              </div>
              <div>
                Inventar-Schutz-Zähler (state): <code>{inv?.state.toString() ?? "…"}</code>
              </div>
              <div>Pixel-Art und Eigenschaften werden vollständig on-chain aus der DNA berechnet.</div>
            </div>
          </details>
        </div>
      )}
    </>
  );
}

import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAccount, useChainId, usePublicClient } from "wagmi";
import { formatEther, parseEther, type Address } from "viem";
import { ACTIONS, RARITY, SLOTS, ZERO, accountAbi, slotItem, useContracts, zoneString } from "../contracts";
import {
  certificateWithName,
  wardrobeItemsTransfer,
  itemContract,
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
import { useScan } from "../scan";
import { useOpenPhoneModal } from "../components/PhonePanel";
import { HatchModal, useEggMask } from "../components/Hatch";
import { ItemSprite } from "../components/Loot";
import {
  Modal,
  MoodBar,
  NftCard,
  StatBars,
  StatusBanner,
  Tabs,
  Traits,
  TxStatus,
  XpBar,
  formatDuration,
  short,
  tierInfo,
} from "../components/common";

type PetTab = "care" | "bag" | "details";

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
  const [price, setPrice] = useState("0.05");
  const [tab, setTab] = useState<PetTab>("care");

  const { careInfo, cooldownSec } = useCareMeta(id, view ? Number(view.pet.level) : undefined, address);

  useEffect(() => {
    if (!awake) return;
    const t = setTimeout(() => setAwake(false), 2500);
    return () => clearTimeout(t);
  }, [awake]);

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
    cooldownSec !== undefined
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

  const tabItems: { id: PetTab; label: string; badge?: number }[] = [
    ...(isOwner && !view.egg && !view.dead ? [{ id: "care" as const, label: "❤️ Pflegen" }] : []),
    {
      id: "bag",
      label: "🎒 Rucksack & Shop",
      badge: (inv?.cosmetics.length ?? 0) + (inv?.trophies.length ?? 0),
    },
    { id: "details", label: isOwner ? "🧬 Steckbrief & Verkauf" : "🧬 Steckbrief" },
  ];

  return (
    <>
      <div className="breadcrumb">
        <Link to="/">← Meine Pets</Link>
        {housing && housing.houseId > 0n && (
          <>
            <span>/</span>
            <Link to={`/house/${housing.houseId}`}>🏠 Haus #{housing.houseId.toString()}</Link>
          </>
        )}
      </div>

      <TxStatus {...tx} />

      {search.has("nfc") && (
        <StatusBanner kind="ok">📡 NFC-Haus gescannt – dein Pet ist wach und bereit!</StatusBanner>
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
                  ✏️ Eigenen Namen geben
                </button>
              )}
              <div className="xs muted">
                Token #{view.id.toString()} · {Number(pet.fusionCount)}× verschmolzen ·{" "}
                {isOwner ? "Gehört dir" : `Besitzer ${short(view.owner)}`}
              </div>
            </div>
            {listing && <span className="badge gold">🏷️ {formatEther(listing.price)} ETH</span>}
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
                    <span className="warn-text">⛺ Wohnt in keinem Haus</span>
                  )}
                </span>
                <span className="xs muted">
                  {housing.houseId === 0n ? "sinkt wie in der Hütte" : "Zufriedenheit"}
                </span>
              </div>
              <MoodBar mood={housing.mood} />
              {starving && starving.nextLossAt > 0 && (
                <div className="xs warn-text">
                  🍽️ <strong>{view.name} hungert!</strong> In{" "}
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
              <strong className="small">🏠 Dieses Pet braucht ein Zuhause!</strong>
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
              <strong className="small">🥚 Noch ein Mystery-Ei</strong>
              <p className="xs muted mb-0">
                Art, Seltenheit und Stats entstehen beim Ausbrüten. Erst danach kannst du es pflegen und anziehen.
              </p>
              {isOwner && (
                <button className="btn primary egg-btn" disabled={!!tx.pending} onClick={() => setHatchOpen(true)}>
                  🐣 Ausbrüten
                </button>
              )}
            </div>
          ) : view.dead ? (
            <div className="card danger-zone mb-0 stack-sm">
              <strong className="small">🪦 {view.name} ist verhungert</strong>
              <p className="xs muted mb-0">
                Es stand zu lange auf 0 % Laune und hat jeden Tag ein Level verloren. Pflege, Spiele und Verkauf sind
                nicht mehr möglich. Unter „Steckbrief“ kannst du es freilassen: der Hausplatz wird frei und du bekommst
                Accessoires und ETH aus dem Rucksack zurück.
              </p>
            </div>
          ) : (
            <>
              <XpBar pet={pet} />
              <StatBars stats={pet.stats} />
            </>
          )}
        </div>
      </section>
      <HatchModal petId={hatchOpen ? view.id : null} onClose={() => setHatchOpen(false)} />
      <Modal open={nameOpen} title="✏️ Namen geben" onClose={() => setNameOpen(false)}>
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
            🔓 Der Name steht <strong>öffentlich und für immer</strong> auf der Blockchain – bitte keine echten Namen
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
            ✅ „{newName || "…"}“ für immer festlegen
          </button>
        </div>
      </Modal>

      {/* Tab-Leiste */}
      <Tabs items={tabItems} active={tab} onChange={setTab} />

      {/* -------------------- TAB 1: PFLEGEN -------------------- */}
      {tab === "care" && isOwner && (
        <section className="card stack">
          <div className="row between wrap">
            <h3 style={{ margin: 0 }}>❤️ Pet pflegen</h3>
            {careInfo && careInfo.productPrice > 0n && (
              <span className="xs muted">
                Gebühr: {formatEther(careInfo.fee)} ETH · jede Aktion {careInfo.maxPerDay}× pro Tag
              </span>
            )}
          </div>

          {housing && housing.houseId === 0n && (
            <StatusBanner kind="warn">
              ⛺ Lass dein Pet zuerst oben in eines deiner Häuser einziehen – danach kannst du es pflegen.
            </StatusBanner>
          )}

          {housing && housing.houseId > 0n && !canCare && (
            <StatusBanner kind="info">
              <div className="row between wrap">
                <div className="grow">
                  <strong>📡 NFC-Scan nötig:</strong> Halte dein Handy an den Chip von{" "}
                  <strong>Haus #{housing.houseId.toString()}</strong> (am einfachsten direkt in der Android-App!).
                </div>
                <button className="btn secondary small" onClick={openPhone}>
                  📱 Handy verbinden
                </button>
              </div>
            </StatusBanner>
          )}

          {cdLeft > 0 && (
            <StatusBanner kind="warn">
              ⏳ Pause läuft noch: <strong>{formatDuration(cdLeft)}</strong>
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
                    <span className="badge">{doneToday ? "✔ Erledigt" : a.stat}</span>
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
                <strong className="small">🧴 Pflegeprodukte: {careInfo.products.toString()}</strong>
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

      {/* -------------------- TAB 2: RUCKSACK & SHOP -------------------- */}
      {tab === "bag" && (
        <div className="stack">
          <section className="card stack">
            <h3 style={{ margin: 0 }}>🎒 Rucksack & Sparschwein dieses Pets</h3>
            <p className="xs muted mb-0">
              Alles hier drin gehört direkt deinem Pet – bei einem Verkauf wechselt der gesamte Rucksack automatisch mit.
            </p>

            <div className="card subtle mb-0 row between wrap">
              <div>
                <div className="xs muted">Gewonnenes Preisgeld</div>
                <strong className="pixel-font" style={{ color: "var(--accent)" }}>
                  💰 {inv ? formatEther(inv.eth) : "…"} ETH
                </strong>
              </div>
              {isOwner && inv && inv.eth > 0n && (
                <button
                  className="btn primary small"
                  disabled={!!tx.pending}
                  onClick={() =>
                    tx.send("Preisgeld ausgezahlt", {
                      address: view.account,
                      abi: accountAbi,
                      functionName: "execute",
                      args: [address, inv.eth, "0x", 0],
                    })
                  }
                >
                  💸 Auf mein Konto auszahlen
                </button>
              )}
            </div>

            <div>
              <h4>🎩 Kleidung & Accessoires</h4>
              {isOwner && (
                <p className="xs muted">
                  Tippe auf ein Teil, um es anzuziehen oder auszuziehen (erscheint direkt im Bild). Pro Slot ein Teil – Kopf,
                  Gesicht, Hals, Rücken, Kleidung, Anstecker und Ausrüstung gehen gleichzeitig.
                </p>
              )}
              {inv?.cosmetics.length === 0 ? (
                <p className="muted small">Noch keine Kleidung im Rucksack – schau unten im Shop vorbei!</p>
              ) : (
                <div className="stack-sm">
                  {SLOTS.map((slot, si) => {
                    const own = inv?.cosmetics.filter(({ item }) => item.slot === si) ?? [];
                    if (own.length === 0) return null;
                    return (
                      <div key={slot.name} className="row wrap" style={{ alignItems: "center" }}>
                        <span className="xs muted slot-label">
                          {slot.emoji} {slot.name}
                        </span>
                        {own.map(({ item, amount }) => {
                          const on = slotItem(pet.equipped, view.worn, si) === item.id;
                          return (
                            <button
                              key={item.uid}
                              className={`chip ${on ? "active" : ""}`}
                              disabled={!isOwner || !!tx.pending || view.egg || view.dead}
                              onClick={() => (on ? unequip(si) : equip(item))}
                            >
                              <ItemSprite item={item} size={20} />{" "}
                              <span style={{ color: RARITY[item.rarity]?.color }}>{item.name}</span> ×{amount.toString()}
                              {on && " · Angezogen ✓"}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <h4>🏆 Gewonnene Trophäen</h4>
              {inv?.trophies.length === 0 ? (
                <p className="muted small mb-0">Noch keine Turniersiege. Probier die Arena aus!</p>
              ) : (
                <>
                  {inv?.trophies.some((t) => t.image) && (
                    <div className="certificates">
                      {inv.trophies
                        .filter((t) => t.image)
                        .map((t) => (
                          <a
                            key={t.id.toString()}
                            href={certificateWithName(t.image!, view.id, view.name, t.id)}
                            target="_blank"
                            rel="noreferrer"
                            title="Urkunde gross ansehen"
                          >
                            <img
                              className="certificate"
                              src={certificateWithName(t.image!, view.id, view.name, t.id)}
                              alt={`Siegerurkunde Nr. ${t.id} von ${view.name}`}
                            />
                          </a>
                        ))}
                    </div>
                  )}
                  <ul className="trophies">
                  {inv?.trophies.map((t) => (
                    <li key={t.id.toString()} className="trophy-item small">
                      <span>
                        🏆 <strong>Urkunde Nr. {t.id.toString()}</strong> · Zone <code>{zoneString(t.zone)}</code>
                      </span>
                      <span className="xs muted">
                        {t.entrants} Teilnehmer · {new Date(Number(t.timestamp) * 1000).toLocaleDateString("de-CH")}
                      </span>
                    </li>
                  ))}
                  </ul>
                </>
              )}
            </div>
          </section>

          <section className="card">
            <h3>🛍️ Kleider-Shop für {view.name}</h3>
            <p className="xs muted">
              Gekaufte Accessoires landen direkt im Rucksack dieses Pets. Nur fürs Aussehen – kein Pay-to-Win! Epic- und
              Legendary-Teile gibt es nur in <Link to="/boxen">🎁 Geschenkboxen</Link>.
            </p>
            <div className="shop-grid">
              {items?.filter((it) => !it.boxOnly).map((it) => {
                const left = it.maxSupply - it.minted;
                return (
                  <div key={it.uid} className={`shop-item rarity-${it.rarity}`}>
                    <div>
                      <div className="shop-item-emoji">
                        <ItemSprite item={it} size={40} />
                      </div>
                      <strong className="pixel-font small">{it.name}</strong>
                      <div className="xs" style={{ color: RARITY[it.rarity]?.color }}>
                        {RARITY[it.rarity]?.name}
                      </div>
                      <div className="xs muted">{left.toString()} Stück verfügbar</div>
                    </div>
                    <button
                      className="btn secondary small full"
                      disabled={!!tx.pending || left <= 0n}
                      onClick={() =>
                        tx.send(`${it.name} gekauft`, {
                          ...itemContract(c, it),
                          functionName: "buy",
                          args: [BigInt(it.id), 1n, view.account],
                          value: it.price,
                        })
                      }
                    >
                      {left <= 0n ? "Ausverkauft" : `Kaufen · ${formatEther(it.price)} ETH`}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* -------------------- TAB 3: STECKBRIEF & VERKAUF -------------------- */}
      {tab === "details" && (
        <div className="stack">
          <section className="card">
            <div className="row between wrap" style={{ marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>🧬 Eigenschaften (Steckbrief)</h3>
              <a className="btn ghost small" href={view.image} target="_blank" rel="noreferrer">
                🖼️ Originalbild öffnen
              </a>
            </div>
            <Traits view={view} />
          </section>

          {isOwner && !view.dead && (
            <section className="card stack">
              <h3 style={{ margin: 0 }}>🏪 Auf dem Marktplatz verkaufen</h3>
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
                      🏷️ Jetzt verkaufen
                    </button>
                  </div>
                </>
              )}
            </section>
          )}

          {isOwner && (
            <section className="card danger-zone">
              <h3>🕊️ Freilassen</h3>
              <p className="xs muted">
                Das Pet wird endgültig gelöscht (Burn) und macht seinen Hausplatz frei. Accessoires und ETH aus dem
                Rucksack bekommst du vorher zurück. Siegerurkunden gehen verloren.
              </p>
              <button className="btn danger small" disabled={!!tx.pending} onClick={() => setReleaseOpen(true)}>
                🕊️ {view.name} freilassen
              </button>
            </section>
          )}

          <Modal open={releaseOpen} title="🕊️ Wirklich freilassen?" onClose={() => setReleaseOpen(false)}>
            <div className="stack">
              <p className="small mb-0">
                <strong>{view.name}</strong> wird für immer gelöscht – das lässt sich nicht rückgängig machen.
                {(inv?.trophies.length ?? 0) > 0 && ` Seine ${inv!.trophies.length} Siegerurkunde(n) gehen dabei verloren.`}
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
                    if (pc && address) {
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
            <summary>🔧 Technische Blockchain-Details (ERC-6551)</summary>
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

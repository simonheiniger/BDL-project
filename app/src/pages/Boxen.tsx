import { useState } from "react";
import { Link } from "react-router-dom";
import { useChainId } from "wagmi";
import { formatEther, parseEventLogs } from "viem";
import { BOX_STYLE, RARITY, useContracts } from "../contracts";
import {
  loadPet,
  useChainQuery,
  useGiftBoxes,
  useMyPets,
  useMyTickets,
  useShopItems,
  useTx,
  type GiftBox,
  type Item,
  type PetView,
  type Ticket,
} from "../hooks";
import { Modal, PetSelect, StatusBanner, TxStatus } from "../components/common";
import { Confetti, ItemReel, ItemTile, OddsLegend, playFanfare } from "../components/Loot";
import { revealViaBot } from "../reveal";

type Phase = "buying" | "ready" | "opening" | "rolling" | "won";
type Opening = {
  box: GiftBox;
  petName: string;
  phase: Phase;
  /** gekauftes Ticket; im Schritt "ready" wartet die Box auf den Klick "Box oeffnen" */
  ticketId?: bigint;
  winner: Item | null;
  refunded: boolean;
};

/** Geschenkboxen: Box waehlen -> kaufen (Commit) -> oeffnen (Reveal) -> Walze rollt aufs gewonnene Accessoire */
export default function Boxen() {
  const c = useContracts();
  const chainId = useChainId();
  const tx = useTx();
  const { data: boxes } = useGiftBoxes();
  const { data: items } = useShopItems();
  const { data: tickets } = useMyTickets();
  const { data: ids } = useMyPets();
  const { data: views } = useChainQuery(
    ["boxPetViews", ids?.join(",")],
    async (pc, c) =>
      (await Promise.all(ids!.map((id) => loadPet(pc, c, id)))).filter((v): v is PetView => v !== null && !v.egg),
    !!ids,
  );
  const [petSel, setPetSel] = useState("");
  const [open, setOpen] = useState<Opening | null>(null);

  const pets = views ?? [];
  const pet = pets.find((p) => p.id.toString() === petSel) ?? pets[0];
  const unopened = (tickets ?? []).filter((t) => !t.opened);

  /** Fallback ohne Reveal-Bot: eigene Wallet oeffnet. Ergebnis = itemId, null = abgebrochen/neu versiegelt */
  async function openViaWallet(ticketId: bigint): Promise<number | null> {
    const rc = await tx.send("Box geöffnet", {
      ...c!.GiftBoxes,
      functionName: "open",
      args: [ticketId],
    });
    if (!rc) return null;
    const ev = parseEventLogs({ abi: c!.GiftBoxes.abi, logs: rc.logs }).find((l) => l.eventName === "BoxOpened") as
      { args: { itemId: bigint } } | undefined;
    tx.setSuccess(null);
    if (!ev) {
      tx.setError("Die Box lag zu lange ungeöffnet und wurde neu versiegelt – bitte nochmal öffnen.");
      return null;
    }
    return Number(ev.args.itemId);
  }

  /** Oeffnen schickt der Reveal-Bot (api/reveal.ts) -> kein zweites MetaMask-Popup nach dem Kauf */
  async function openTicket(ticketId: bigint, box: GiftBox, petName: string) {
    if (!c || !items) return;
    setOpen({ box, petName, phase: "opening", winner: null, refunded: false });
    let itemId: number | null;
    try {
      itemId = (await revealViaBot("box", ticketId, chainId)).itemId ?? null;
    } catch {
      itemId = null;
    }
    if (itemId === null) itemId = await openViaWallet(ticketId);
    if (itemId === null) return setOpen(null);
    const winner = items.find((i) => i.id === itemId) ?? null;
    setOpen({
      box,
      petName,
      phase: winner ? "rolling" : "won",
      winner,
      refunded: !winner,
    });
  }

  async function buyAndOpen(box: GiftBox) {
    if (!c || !pet) return;
    setOpen({
      box,
      petName: pet.name,
      phase: "buying",
      winner: null,
      refunded: false,
    });
    const rc = await tx.send(`${box.name} gekauft`, {
      ...c.GiftBoxes,
      functionName: "buy",
      args: [BigInt(box.id), pet.id],
      value: box.price,
    });
    if (!rc) return setOpen(null);
    const ev = parseEventLogs({ abi: c.GiftBoxes.abi, logs: rc.logs }).find((l) => l.eventName === "BoxBought") as
      { args: { ticketId: bigint } } | undefined;
    tx.setSuccess(null);
    if (!ev) return setOpen(null);
    setOpen({ box, petName: pet.name, phase: "ready", ticketId: ev.args.ticketId, winner: null, refunded: false });
  }

  const busy = !!tx.pending || (!!open && open.phase !== "won");

  return (
    <div className="stack">
      <TxStatus {...tx} />
      <section className="card hero">
        <h1>🎁 Geschenkboxen</h1>
        <p className="small muted mb-0" style={{ maxWidth: 720 }}>
          Wähle eine Box, und die Walze rollt auf ein zufälliges Accessoire. Je teurer die Box, desto besser die Chancen
          auf <strong style={{ color: RARITY[2].color }}>Epic</strong> und{" "}
          <strong style={{ color: RARITY[3].color }}>Legendary</strong>. Epic- und Legendary-Items gibt es nur hier. Das
          Ergebnis wird on-chain aus dem Kauf-Block gewürfelt (Commit-Reveal; geöffnet wird automatisch, du bestätigst nur den Kauf), es lässt sich also weder vorhersagen noch
          manipulieren. Gewinne landen direkt im Rucksack des gewählten Pets.
        </p>
      </section>

      {pets.length === 0 ? (
        <StatusBanner kind="warn">
          Du brauchst ein geschlüpftes Pet, das die Geschenke bekommt. <Link to="/">Zu deinen Pets →</Link>
        </StatusBanner>
      ) : (
        <div className="row wrap between">
          <strong className="small">Geschenk für:</strong>
          <PetSelect pets={pets} value={pet?.id.toString() ?? ""} onChange={setPetSel} align="right" />
        </div>
      )}

      {unopened.length > 0 && boxes && (
        <section className="card highlight">
          <h3>📦 Noch ungeöffnet</h3>
          <div className="row wrap">
            {unopened.map((t: Ticket) => {
              const box = boxes.find((b) => b.id === t.boxId);
              if (!box) return null;
              return (
                <button
                  key={t.id.toString()}
                  className="btn secondary small"
                  disabled={busy}
                  onClick={() => openTicket(t.id, box, `Pet #${t.petId}`)}
                >
                  {BOX_STYLE[box.id - 1]?.emoji ?? "🎁"} {box.name} für Pet #{t.petId.toString()} öffnen
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className="box-grid">
        {boxes
          ?.filter((b) => b.active)
          .map((b) => {
            const style = BOX_STYLE[b.id - 1] ?? BOX_STYLE[0];
            return (
              <section key={b.id} className={`card giftbox giftbox-${b.id}`}>
                <div className="giftbox-art" aria-hidden>
                  {style.emoji}
                </div>
                <h2 className="mb-0">{b.name}</h2>
                <p className="xs muted">{style.blurb}</p>
                <div className="odds-bar" aria-label="Chancen">
                  {b.odds.map((o, t) =>
                    o > 0 ? (
                      <span key={t} style={{ flexGrow: o, background: RARITY[t].color }} title={RARITY[t].name} />
                    ) : null,
                  )}
                </div>
                <OddsLegend odds={b.odds} />
                <button className="btn primary full" disabled={busy || !pet} onClick={() => buyAndOpen(b)}>
                  <span className="box-btn-label">Öffnen</span>
                <span className="box-btn-price">{formatEther(b.price)} ETH</span>
                </button>
              </section>
            );
          })}
      </div>

      {items && (
        <section className="card">
          <h3>🎒 Mögliche Accessoires</h3>
          <p className="xs muted">Innerhalb einer Seltenheit ist jedes noch verfügbare Item gleich wahrscheinlich.</p>
          {[3, 2, 1, 0].map((r) => (
            <div key={r} className="stack-sm" style={{ marginBottom: 10 }}>
              <strong className="pixel-font small" style={{ color: RARITY[r].color }}>
                {RARITY[r].name}
              </strong>
              <div className="item-grid">
                {items
                  .filter((i) => i.rarity === r)
                  .map((i) => (
                    <div key={i.id} className="stack-sm" style={{ alignItems: "center" }}>
                      <ItemTile item={i} size={44} />
                      <span className="xs muted">{(i.maxSupply - i.minted).toString()} übrig</span>
                    </div>
                  ))}
              </div>
            </div>
          ))}
        </section>
      )}

      <Modal
        open={!!open}
        title={open ? `${BOX_STYLE[open.box.id - 1]?.emoji ?? "🎁"} ${open.box.name}` : ""}
        onClose={() => {
          // "ready": Ticket bleibt bei den ungeoeffneten Boxen und laesst sich spaeter oeffnen
          if (open?.phase === "won" || open?.phase === "ready") setOpen(null);
        }}
      >
        {open && items && (
          <div className="stack box-open">
            {open.phase !== "won" && (
              <>
                <ItemReel
                  items={items}
                  odds={open.box.odds}
                  speed={open.phase === "buying" || open.phase === "ready" ? "slow" : "fast"}
                  winner={open.winner}
                  onStop={() => {
                    if (open.winner) playFanfare(open.winner.rarity);
                    setOpen((o) => (o ? { ...o, phase: "won" } : o));
                  }}
                />
                <div className="box-wait">
                  <div className={`giftbox-art small ${open.phase === "rolling" || open.phase === "ready" ? "" : "shaking"}`} aria-hidden>
                    {BOX_STYLE[open.box.id - 1]?.emoji ?? "🎁"}
                  </div>
                  {open.phase === "ready" && open.ticketId !== undefined && (
                    <button
                      className="btn primary"
                      onClick={() => openTicket(open.ticketId!, open.box, open.petName)}
                    >
                      🎁 Box öffnen!
                    </button>
                  )}
                  <p className="small muted mb-0">
                    {open.phase === "ready"
                      ? "Gekauft! Bereit, wenn du es bist."
                      : open.phase === "buying"
                      ? "Box kaufen – bitte in der Wallet bestätigen."
                      : open.phase === "opening"
                        ? "Die Box wird geöffnet …"
                        : "Die Walze rollt …"}
                  </p>
                </div>
              </>
            )}
            {open.phase === "won" && (
              <div
                className="hatch-reveal"
                style={
                  {
                    "--rar": RARITY[open.winner?.rarity ?? 0].color,
                  } as React.CSSProperties
                }
              >
                {open.winner ? (
                  <>
                    {open.winner.rarity === 3 && <div className="loot-flash" aria-hidden />}
                    <Confetti color={RARITY[open.winner.rarity].color} count={[30, 40, 70, 110][open.winner.rarity]} />
                    <div className="hatch-tier pixel-font">{RARITY[open.winner.rarity].name}!</div>
                    {/* Lichtstrahlen hinter dem Item, je seltener desto mehr Show */}
                    <div className={`loot-burst r${open.winner.rarity}`}>
                      <div className="loot-rays" aria-hidden />
                      <ItemTile item={open.winner} size={96} />
                    </div>
                    <p className="small mb-0">
                      <strong>{open.winner.name}</strong> liegt jetzt im Rucksack von {open.petName}. Anziehen kannst du
                      es auf der Pet-Seite.
                    </p>
                  </>
                ) : (
                  <p className="small">Alles ausverkauft – du hast den Kaufpreis zurückbekommen.</p>
                )}
                <button className="btn primary full" onClick={() => setOpen(null)}>
                  Weiter
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

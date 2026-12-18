import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useChainId } from "wagmi";
import { formatEther, parseEventLogs } from "viem";
import { BOX2_STYLE, BOX_STYLE, RARITY, useContracts } from "../contracts";
import {
  boxContract,
  loadPet,
  useChainQuery,
  useGiftBoxes,
  useMyPets,
  useMyTickets,
  usePreferredPetId,
  useShopItems,
  useTx,
  type GiftBox,
  type Item,
  type PetView,
  type Ticket,
} from "../hooks";
import { Modal, PetSelect, StatusBanner, TxStatus } from "../components/common";
import { Confetti, ItemReel, ItemTile, OddsLegend, playFanfare } from "../components/Loot";
import { PixelIcon, type PixelIconName } from "../components/PixelIcons";
import { revealViaBot } from "../reveal";

type Phase = "opening" | "rolling" | "won";
type Opening = {
  ticketKey: string;
  box: GiftBox;
  petName: string;
  phase: Phase;
  winner: Item | null;
  refunded: boolean;
};

/** Geschenkboxen: Box waehlen -> kaufen (Commit) -> oeffnen (Reveal) -> Walze rollt aufs gewonnene Accessoire */
/** Optik je Box: erste Reihe BOX_STYLE, Kleiderschrank-Reihe BOX2_STYLE */
const boxStyle = (b: GiftBox) =>
  (b.source === 2 ? BOX2_STYLE[b.id - 1] : BOX_STYLE[b.id - 1]) ?? BOX_STYLE[0];

const boxIcon = (b: GiftBox): PixelIconName =>
  b.source === 2
    ? b.id === 2
      ? "chestDark"
      : "chestBlue"
    : b.id === 3
      ? "chestGold"
      : b.id === 2
        ? "chestPurple"
        : "chestWood";

export default function Boxen() {
  const c = useContracts();
  const chainId = useChainId();
  const qc = useQueryClient();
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
  const [search] = useSearchParams();
  const [petSel, setPetSel] = usePreferredPetId(search.get("pet") ?? "");
  const [open, setOpen] = useState<Opening | null>(null);
  const [openedKeys, setOpenedKeys] = useState<string[]>([]);

  const pets = views ?? [];
  const pet = pets.find((p) => p.id.toString() === petSel) ?? pets[0];
  const unopened = (tickets ?? []).filter((t) => !t.opened && !openedKeys.includes(`${t.source}:${t.id}`));

  /** Fallback ohne Reveal-Bot: eigene Wallet oeffnet. Ergebnis = itemId, null = abgebrochen/neu versiegelt */
  async function openViaWallet(ticketId: bigint, box: GiftBox): Promise<number | null> {
    const ct = boxContract(c!, box);
    const rc = await tx.send("Box geöffnet", {
      ...ct,
      functionName: "open",
      args: [ticketId],
    });
    if (!rc) return null;
    const ev = parseEventLogs({ abi: ct.abi, logs: rc.logs }).find((l) => l.eventName === "BoxOpened") as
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
    const ticketKey = `${box.source}:${ticketId}`;
    setOpen({ ticketKey, box, petName, phase: "opening", winner: null, refunded: false });
    let itemId: number | null;
    try {
      itemId = (await revealViaBot(box.source === 2 ? "box2" : "box", ticketId, chainId)).itemId ?? null;
    } catch {
      itemId = null;
    }
    if (itemId === null) itemId = await openViaWallet(ticketId, box);
    if (itemId === null) return setOpen(null);
    const winner = items.find((i) => i.source === box.source && i.id === itemId) ?? null;
    setOpen({
      ticketKey,
      box,
      petName,
      phase: winner ? "rolling" : "won",
      winner,
      refunded: !winner,
    });
  }

  function closeReveal() {
    if (!open || open.phase !== "won") return;
    const key = open.ticketKey;
    setOpen(null);
    setOpenedKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
    qc.invalidateQueries();
  }

  /** Kaufen = nur Commit. Die Box landet bei "Noch ungeoeffnet" und wird geoeffnet, wann man will. */
  async function buy(box: GiftBox) {
    if (!c || !pet) return;
    const rc = await tx.send(`${box.name} gekauft`, {
      ...boxContract(c, box),
      functionName: "buy",
      args: [BigInt(box.id), pet.id],
      value: box.price,
    });
    if (rc) tx.setSuccess(`${box.name} gekauft! Du findest sie oben bei „Noch ungeöffnet“.`);
  }

  const busy = !!tx.pending || (!!open && open.phase !== "won");

  return (
    <div className="stack">
      <TxStatus {...tx} />
      <section className="card hero">
        <h1>Geschenkboxen</h1>
        <p className="small muted mb-0" style={{ maxWidth: 720 }}>
          Wähle eine Box, und die Walze rollt auf ein zufälliges Accessoire. Je teurer die Box, desto besser die Chancen
          auf <strong style={{ color: RARITY[2].color }}>Epic</strong> und{" "}
          <strong style={{ color: RARITY[3].color }}>Legendary</strong>. Epic- und Legendary-Items gibt es nur hier. Das
          Ergebnis wird on-chain aus dem Kauf-Block gewürfelt (Commit-Reveal), es lässt sich also weder vorhersagen noch
          manipulieren. Gekaufte Boxen landen bei „Noch ungeöffnet“ – öffnen kannst du sie, wann du willst, ohne
          weitere Wallet-Bestätigung. Gewinne landen direkt im Rucksack des gewählten Pets.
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
          <h3>Noch ungeöffnet ({unopened.length})</h3>
          <div className="unopened-grid">
            {unopened.map((t: Ticket) => {
              const box = boxes.find((b) => b.source === t.source && b.id === t.boxId);
              if (!box) return null;
              const targetPet = pets.find((p) => p.id === t.petId);
              const petName = targetPet?.name ?? `Pet #${t.petId}`;
              return (
                <div key={`${t.source}:${t.id}`} className={`unopened-box giftbox-${box.id}`}>
                  <div className="giftbox-art small shaking" aria-hidden>
                    <PixelIcon name={boxIcon(box)} size={56} />
                  </div>
                  <strong className="pixel-font small">{box.name}</strong>
                  <span className="unopened-pet-chip">
                    {targetPet && <img src={targetPet.image} alt="" className="unopened-pet-avatar" />}
                    <span>für {petName}</span>
                  </span>
                  <button
                    className="btn primary small full"
                    disabled={busy}
                    onClick={() => openTicket(t.id, box, petName)}
                  >
                    Öffnen!
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="box-grid">
        {boxes
          ?.filter((b) => b.active)
          .map((b) => {
            const style = boxStyle(b);
            return (
              <section key={b.uid} className={`card giftbox giftbox-${b.id}`}>
                <div className="giftbox-art" aria-hidden>
                  <PixelIcon name={boxIcon(b)} size={76} />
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
                <button className="btn primary full" disabled={busy || !pet} onClick={() => buy(b)}>
                  <span className="box-btn-label">Kaufen</span>
                <span className="box-btn-price">{formatEther(b.price)} ETH</span>
                </button>
              </section>
            );
          })}
      </div>

      {items && (
        <section className="card">
          <h3>Mögliche Accessoires</h3>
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
                    <div key={i.uid} className="stack-sm" style={{ alignItems: "center" }}>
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
        title={open ? open.box.name : ""}
        onClose={closeReveal}
      >
        {open && items && (
          <div className="stack box-open">
            {open.phase !== "won" && (
              <>
                <ItemReel
                  items={items.filter((i) => i.source === open.box.source)}
                  odds={open.box.odds}
                  speed="fast"
                  winner={open.winner}
                  onStop={() => {
                    if (open.winner) playFanfare(open.winner.rarity);
                    setOpen((o) => (o ? { ...o, phase: "won" } : o));
                  }}
                />
                <div className="box-wait">
                  <div className={`giftbox-art small ${open.phase === "rolling" ? "" : "shaking"}`} aria-hidden>
                    <PixelIcon name={boxIcon(open.box)} size={48} />
                  </div>
                  <p className="small muted mb-0">
                    {open.phase === "opening" ? "Die Box wird geöffnet …" : "Die Walze rollt …"}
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
                <button className="btn primary full" onClick={closeReveal}>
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

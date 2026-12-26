import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useBalance, useChainId, usePublicClient } from "wagmi";
import { formatEther, parseEther, parseEventLogs, type Address } from "viem";
import { BOX2_STYLE, BOX_STYLE, RARITY, useContracts } from "../contracts";
import { config } from "../wagmi";
import { fusePreview } from "../gamemath";
import {
  friendlyError,
  loadHouse,
  loadPet,
  useChainQuery,
  useGiftBoxes,
  useMyPets,
  useShopItems,
  type GiftBox,
  type HouseView,
  type Item,
  type PetView,
} from "../hooks";
import { caretakerAddress, sendAsCaretaker } from "../caretaker";
import { Modal, StatusBanner, TxStatus, tierInfo } from "../components/common";
import { HatchModal } from "../components/Hatch";
import { Confetti, ItemReel, ItemTile, OddsLegend, playFanfare } from "../components/Loot";
import { PixelIcon, type PixelIconName } from "../components/PixelIcons";
import { MILESTONES, usePetProgression } from "../components/ProgressionWidgets";
import { revealViaBot } from "../reveal";
import {
  loadActiveOffers,
  loadForeignPets,
  notifyNewOffer,
  notifyOfferAccepted,
  readPetAccountState,
} from "../offers";
import { sfx, vibrate } from "../sfx";
import { getPlayerName } from "../playerNames";
import { useSelectedPet } from "./Companion";
import { MobileWardrobeModal } from "./MobileWardrobeModal";

type ShopSub = "egg" | "boxes" | "market" | "fusion" | "more";

function useOwnerPets(owner: Address) {
  const { data: ids } = useMyPets(owner);
  return useChainQuery<PetView[]>(
    ["companionShopPets", owner, ids?.join(",")],
    async (pc, c) => (await Promise.all(ids!.map((id) => loadPet(pc, c, id)))).filter((p): p is PetView => !!p),
    !!ids,
    { staleTime: 30_000, persistKey: `companionShopPets:${owner.toLowerCase()}` },
  );
}

function useOwnerHouses(owner: Address) {
  return useChainQuery<HouseView[]>(
    ["companionShopHouses", owner],
    async (pc, c) => {
      const next = Number((await pc.readContract({ ...c.PetHouse, functionName: "nextHouseId" })) as bigint);
      const ids = Array.from({ length: Math.max(0, next - 1) }, (_, i) => BigInt(i + 1));
      const all = await Promise.all(ids.map((id) => loadHouse(pc, c, id)));
      return all.filter((h): h is HouseView => !!h && h.owner.toLowerCase() === owner.toLowerCase());
    },
    true,
    { staleTime: 30_000, persistKey: `companionShopHouses:${owner.toLowerCase()}` },
  );
}

export function CompanionShop({ owner }: { owner: Address }) {
  const { t } = useTranslation(["companion", "common"]);
  const [sub, setSub] = useState<ShopSub>("egg");
  const { data: pets = [] } = useOwnerPets(owner);
  const { data: houses = [] } = useOwnerHouses(owner);

  return (
    <div className="stack-sm">
      <div className="gm-shop-tabs" role="tablist">
        {(
          [
            ["egg", "egg", t("shop.tabEgg")],
            ["boxes", "gift", t("shop.tabBoxes")],
            ["market", "shop", t("shop.tabMarket")],
            ["fusion", "dna", t("shop.tabFusion")],
            ["more", "trophy", t("shop.tabMore")],
          ] as const
        ).map(([id, icon, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={sub === id}
            className={`gm-shop-tab ${sub === id ? "active" : ""}`}
            onClick={() => {
              sfx.tap();
              vibrate(10);
              setSub(id);
            }}
          >
            <PixelIcon name={icon} size={15} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {sub === "egg" && <MobileEggSection owner={owner} pets={pets} houses={houses} />}
      {sub === "boxes" && <MobileBoxesSection owner={owner} pets={pets} />}
      {sub === "market" && <MobileMarketSection owner={owner} pets={pets} />}
      {sub === "fusion" && <MobileFusionSection pets={pets} />}
      {sub === "more" && <MobileMoreSection owner={owner} pets={pets} />}
    </div>
  );
}

function MobileEggSection({ owner, pets, houses }: { owner: Address; pets: PetView[]; houses: HouseView[] }) {
  const { t } = useTranslation(["companion", "common"]);
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [hatchId, setHatchId] = useState<bigint | null>(null);

  const { data: mintPrice } = useChainQuery<bigint>(
    ["mintPrice"],
    async (pub, ct) => (await pub.readContract({ ...ct.PetNFT, functionName: "mintPrice" })) as bigint,
    true,
  );

  const freeHouses = houses.filter((h) => tierInfo(h.tier).capacity > h.occupants);
  const eggs = pets.filter((p) => p.egg);

  async function buyEgg(houseId: bigint) {
    if (!c || !pc || mintPrice === undefined) return;
    setMsg(null);
    setBusy(t("shop.eggBuying"));
    try {
      const chain = config.chains.find((x) => x.id === chainId)!;
      const rc = await sendAsCaretaker({
        pc,
        chain,
        target: c.PetNFT,
        functionName: "mintFor",
        args: [owner, houseId],
        value: mintPrice,
      });
      await qc.invalidateQueries();
      sfx.coin();
      vibrate(20);
      const minted = parseEventLogs({ abi: c.PetNFT.abi, logs: rc.logs }).find((l) => l.eventName === "Minted") as
        | { args: { petId: bigint } }
        | undefined;
      if (minted?.args?.petId) {
        setHatchId(minted.args.petId);
      } else {
        setMsg({ kind: "ok", text: t("shop.eggBought") });
      }
    } catch (e) {
      sfx.miss();
      setMsg({ kind: "err", text: friendlyError(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack-sm">
      {busy && <TxStatus pending={busy} error={null} />}
      {msg && (
        <StatusBanner kind={msg.kind} onClose={() => setMsg(null)}>
          {msg.text}
        </StatusBanner>
      )}

      {eggs.length > 0 && (
        <section className="card highlight stack-sm mb-0">
          <h3 className="mb-0">{t("shop.eggsWaiting")}</h3>
          {eggs.map((egg) => (
            <div key={egg.id.toString()} className="row between wrap" style={{ gap: 8 }}>
              <div className="row" style={{ gap: 8 }}>
                <img src={egg.image} alt={egg.name} width={44} height={44} className="pixel" />
                <strong className="small">{egg.name}</strong>
              </div>
              <button
                type="button"
                className="btn primary small"
                disabled={!!busy}
                onClick={() => {
                  sfx.tap();
                  setHatchId(egg.id);
                }}
              >
                {t("stage.hatchNow")}
              </button>
            </div>
          ))}
        </section>
      )}

      <HatchModal petId={hatchId} mode="caretaker" onClose={() => setHatchId(null)} />

      <section className="card stack-sm mb-0">
        <div className="row between">
          <h3 className="mb-0">{t("shop.eggTitle")}</h3>
          {mintPrice !== undefined && (
            <span className="badge gold">{t("shop.eggPrice", { price: formatEther(mintPrice) })}</span>
          )}
        </div>
        {freeHouses.length === 0 ? (
          <p className="xs muted mb-0">{t("shop.eggNoHouse")}</p>
        ) : (
          freeHouses.map((h) => (
            <button
              key={h.id.toString()}
              type="button"
              className="btn primary full"
              disabled={!!busy || mintPrice === undefined}
              onClick={() => buyEgg(h.id)}
            >
              {t("shop.eggBuy", { id: h.id.toString(), price: mintPrice !== undefined ? formatEther(mintPrice) : "…" })}
            </button>
          ))
        )}
      </section>

      <MobileSpeciesGallery />
    </div>
  );
}

type GalleryManifest = { title: string; items: { label: string; file: string }[] }[];

function MobileSpeciesGallery() {
  const { t } = useTranslation(["companion"]);
  const { data: manifest } = useQuery<GalleryManifest>({
    queryKey: ["galerie-manifest"],
    queryFn: async () => (await fetch("/gallery/manifest.json")).json() as Promise<GalleryManifest>,
    staleTime: Infinity,
  });
  const [sectionIdx, setSectionIdx] = useState(0);

  if (!manifest || manifest.length === 0) return null;
  const active = manifest[sectionIdx] ?? manifest[0];

  return (
    <section className="card stack-sm mb-0">
      <div className="row between">
        <h3 className="mb-0">{t("shop.eggGalleryTitle")}</h3>
        <span className="xs muted">{t("shop.eggGalleryCount", { count: active.items.length })}</span>
      </div>
      <div className="row" style={{ gap: 6, overflowX: "auto", paddingBottom: 2 }}>
        {manifest.map((s, idx) => (
          <button
            key={s.title}
            type="button"
            className={`chip small ${idx === sectionIdx ? "active" : ""}`}
            style={{ flexShrink: 0 }}
            onClick={() => {
              sfx.tap();
              setSectionIdx(idx);
            }}
          >
            {s.title.split(" (")[0]} ({s.items.length})
          </button>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
        {active.items.map((it) => (
          <figure
            key={it.label}
            className="card subtle mb-0"
            style={{
              margin: 0,
              padding: "6px 4px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 4,
              textAlign: "center",
            }}
          >
            <img
              className="pixel"
              src={`/gallery/${it.file}`}
              alt={it.label}
              loading="lazy"
              style={{ width: "100%", maxWidth: 84, aspectRatio: "1 / 1", borderRadius: 8 }}
            />
            <figcaption className="xs" style={{ fontSize: "0.66rem", lineHeight: 1.15 }}>
              {it.label}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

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

function MobileBoxesSection({ owner, pets }: { owner: Address; pets: PetView[] }) {
  const { t } = useTranslation(["companion", "common"]);
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const { data: boxes = [] } = useGiftBoxes();
  const { data: items = [] } = useShopItems();
  const living = pets.filter((p) => !p.egg && !p.dead);
  const [petId, setPetId] = useSelectedPet();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [reveal, setReveal] = useState<{
    box: GiftBox;
    petName: string;
    phase: "opening" | "rolling" | "won";
    winner: Item | null;
  } | null>(null);

  const activePet = living.find((p) => p.id.toString() === petId) ?? living[0] ?? null;

  const { data: tickets = [] } = useChainQuery(
    ["companionTickets", owner],
    async (pub, ct) => {
      const load = async (target: { address: Address; abi: typeof ct.GiftBoxes.abi }, source: 1 | 2) => {
        const ids = (await pub.readContract({ ...target, functionName: "ticketsOf", args: [owner] })) as readonly bigint[];
        return Promise.all(
          ids.map(async (id) => {
            const [, , boxId, opened, pId] = (await pub.readContract({
              ...target,
              functionName: "tickets",
              args: [id],
            })) as [Address, bigint, number, boolean, bigint];
            return { id, source, boxId: Number(boxId), opened, petId: pId };
          }),
        );
      };
      const [a, b] = await Promise.all([
        load(ct.GiftBoxes, 1),
        ct.GiftBoxes2 ? load(ct.GiftBoxes2, 2) : Promise.resolve([]),
      ]);
      return [...a, ...b].filter((x) => !x.opened);
    },
    true,
  );

  async function buyBox(box: GiftBox) {
    if (!c || !pc || !activePet) return;
    const target = box.source === 2 ? c.GiftBoxes2 : c.GiftBoxes;
    if (!target) return;
    setMsg(null);
    setBusy(t("shop.boxesBuying"));
    try {
      const chain = config.chains.find((x) => x.id === chainId)!;
      const rc = await sendAsCaretaker({
        pc,
        chain,
        target,
        functionName: "buy",
        args: [BigInt(box.id), activePet.id],
        value: box.price,
      });
      await qc.invalidateQueries();
      sfx.coin();
      vibrate(18);
      const bought = parseEventLogs({ abi: target.abi, logs: rc.logs }).find((l) => l.eventName === "BoxBought") as
        | { args: { ticketId: bigint } }
        | undefined;
      if (bought?.args?.ticketId) {
        setBusy(null);
        await openBox(box, bought.args.ticketId, activePet.name);
        return;
      }
      setMsg({ kind: "ok", text: t("shop.boxesBought") });
    } catch (e) {
      sfx.miss();
      setMsg({ kind: "err", text: friendlyError(e) });
    } finally {
      setBusy(null);
    }
  }

  async function openBox(box: GiftBox, ticketId: bigint, petName: string) {
    if (!c || !pc) return;
    const target = box.source === 2 ? c.GiftBoxes2 : c.GiftBoxes;
    if (!target) return;
    setMsg(null);
    setReveal({ box, petName, phase: "opening", winner: null });
    try {
      let itemId: number | null = null;
      try {
        itemId = (await revealViaBot(box.source === 2 ? "box2" : "box", ticketId, chainId)).itemId ?? null;
      } catch {
        itemId = null;
      }
      if (itemId === null) {
        const chain = config.chains.find((x) => x.id === chainId)!;
        const rc = await sendAsCaretaker({ pc, chain, target, functionName: "open", args: [ticketId] });
        const ev = parseEventLogs({ abi: target.abi, logs: rc.logs }).find((l) => l.eventName === "BoxOpened") as
          | { args: { itemId: bigint } }
          | undefined;
        if (!ev) {
          setReveal(null);
          setMsg({ kind: "err", text: t("shop.boxesRearmed") });
          return;
        }
        itemId = Number(ev.args.itemId);
      }
      const winner = items.find((i) => i.source === box.source && i.id === itemId) ?? null;
      setReveal({ box, petName, phase: winner ? "rolling" : "won", winner });
      void qc.invalidateQueries();
    } catch (e) {
      sfx.miss();
      setReveal(null);
      setMsg({ kind: "err", text: friendlyError(e) });
    }
  }

  if (living.length === 0) {
    return (
      <section className="card mb-0">
        <p className="small muted mb-0">{t("shop.boxesNoPet")}</p>
      </section>
    );
  }

  return (
    <div className="stack-sm">
      {busy && <TxStatus pending={busy} error={null} />}
      {msg && (
        <StatusBanner kind={msg.kind} onClose={() => setMsg(null)}>
          {msg.text}
        </StatusBanner>
      )}

      {tickets.length > 0 && (
        <section className="card highlight stack-sm mb-0">
          <h3 className="mb-0">{t("shop.boxesUnopened", { count: tickets.length })}</h3>
          <div className="unopened-grid">
            {tickets.map((tk) => {
              const box = boxes.find((b) => b.source === tk.source && b.id === tk.boxId);
              const targetPet = pets.find((p) => p.id === tk.petId);
              if (!box) return null;
              const petName = targetPet?.name ?? `Pet #${tk.petId.toString()}`;
              return (
                <div key={`${tk.source}-${tk.id.toString()}`} className={`unopened-box giftbox-${box.id}`}>
                  <div className="giftbox-art small shaking" aria-hidden>
                    <PixelIcon name={boxIcon(box)} size={48} />
                  </div>
                  <strong className="pixel-font small">{box.name}</strong>
                  <span className="unopened-pet-chip">
                    {targetPet && <img src={targetPet.image} alt="" className="unopened-pet-avatar" />}
                    <span>{t("shop.boxesForLabel", { name: petName })}</span>
                  </span>
                  <button
                    type="button"
                    className="btn primary small full"
                    disabled={!!busy || !!reveal}
                    onClick={() => openBox(box, tk.id, petName)}
                  >
                    {t("shop.boxesOpenNow")}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="card stack-sm mb-0">
        <span className="xs muted">{t("shop.boxesForPet")}</span>
        <div className="gm-pet-strip">
          {living.map((p) => (
            <button
              key={p.id.toString()}
              type="button"
              className={`gm-pet-pill ${activePet?.id === p.id ? "active" : ""}`}
              onClick={() => {
                sfx.tap();
                setPetId(p.id.toString());
              }}
            >
              <img src={p.image} alt={p.name} width={24} height={24} className="pixel" />
              <div className="gm-pet-pill-txt">
                <strong>{p.name}</strong>
                <span>{t("common:level", { level: Number(p.pet.level) })}</span>
              </div>
            </button>
          ))}
        </div>

        {[1, 2].map((src) => {
          const list = boxes.filter((b) => b.source === src && b.active);
          if (list.length === 0) return null;
          return (
            <div key={src} className="stack-sm">
              <strong className="small">{src === 1 ? t("shop.boxesAccess") : t("shop.boxesWardrobe")}</strong>
              {list.map((b) => {
                const style = boxStyle(b);
                return (
                  <div key={`${b.source}-${b.id}`} className={`card giftbox giftbox-${b.id} mb-0 stack-sm`} style={{ textAlign: "left", alignItems: "stretch" }}>
                    <div className="row" style={{ gap: 12 }}>
                      <div className="giftbox-art small" aria-hidden style={{ margin: 0, flexShrink: 0 }}>
                        <PixelIcon name={boxIcon(b)} size={54} />
                      </div>
                      <div className="grow" style={{ minWidth: 0 }}>
                        <strong className="pixel-font small" style={{ display: "block" }}>{b.name}</strong>
                        <p className="xs muted mb-0">{style.blurb}</p>
                      </div>
                    </div>
                    <div className="odds-bar" aria-label={t("shop.boxesOddsLabel")}>
                      {b.odds.map((o, idx) =>
                        o > 0 ? (
                          <span key={idx} style={{ flexGrow: o, background: RARITY[idx].color }} title={RARITY[idx].name} />
                        ) : null,
                      )}
                    </div>
                    <OddsLegend odds={b.odds} />
                    <button
                      type="button"
                      className="btn primary full"
                      disabled={!!busy || !!reveal}
                      onClick={() => buyBox(b)}
                    >
                      {t("shop.boxesBuy", { price: formatEther(b.price) })}
                    </button>
                  </div>
                );
              })}
            </div>
          );
        })}
      </section>

      {items.length > 0 && (
        <details className="card mb-0">
          <summary className="small" style={{ cursor: "pointer", fontWeight: 600 }}>
            {t("shop.boxesPossibleItems", { count: items.length })}
          </summary>
          <div className="stack-sm mt-1">
            {[3, 2, 1, 0].map((r) => {
              const rItems = items.filter((i) => i.rarity === r);
              if (rItems.length === 0) return null;
              return (
                <div key={r} className="stack-sm">
                  <strong className="pixel-font xs" style={{ color: RARITY[r].color }}>
                    {RARITY[r].name}
                  </strong>
                  <div className="item-grid">
                    {rItems.map((i) => (
                      <div key={i.uid} className="stack-sm" style={{ alignItems: "center", gap: 2 }}>
                        <ItemTile item={i} size={40} />
                        <span className="xs muted">{t("shop.boxesLeft", { count: Number(i.maxSupply - i.minted) })}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </details>
      )}

      <Modal
        open={!!reveal}
        title={reveal ? reveal.box.name : ""}
        onClose={() => {
          if (reveal?.phase === "opening" || reveal?.phase === "rolling") return;
          setReveal(null);
          void qc.invalidateQueries();
        }}
      >
        {reveal && (
          <div className="stack box-open">
            {reveal.phase !== "won" && (
              <>
                <ItemReel
                  items={items.filter((i) => i.source === reveal.box.source)}
                  odds={reveal.box.odds}
                  speed="fast"
                  winner={reveal.winner}
                  onStop={() => {
                    if (reveal.winner) playFanfare(reveal.winner.rarity);
                    vibrate([18, 45, 30]);
                    setReveal((r) => (r ? { ...r, phase: "won" } : r));
                  }}
                />
                <div className="box-wait">
                  <div className={`giftbox-art small ${reveal.phase === "rolling" ? "" : "shaking"}`} aria-hidden>
                    <PixelIcon name={boxIcon(reveal.box)} size={44} />
                  </div>
                  <p className="small muted mb-0" style={{ textAlign: "center" }}>
                    {reveal.phase === "opening" ? t("shop.boxesOpening") : t("shop.boxesRolling")}
                  </p>
                </div>
              </>
            )}
            {reveal.phase === "won" && reveal.winner && (
              <div
                className="hatch-reveal"
                style={{ ["--rar" as string]: RARITY[reveal.winner.rarity]?.color ?? "#fde047" }}
              >
                <Confetti color={RARITY[reveal.winner.rarity]?.color ?? "#fde047"} count={64} />
                <div className="hatch-banner">
                  {RARITY[reveal.winner.rarity]?.name}
                </div>
                <ItemTile item={reveal.winner} size={84} />
                <p className="small muted mb-0">
                  {t("shop.boxesWonFor", { item: reveal.winner.name, pet: reveal.petName })}
                </p>
                <button
                  type="button"
                  className="btn primary full"
                  onClick={() => {
                    sfx.tap();
                    setReveal(null);
                    void qc.invalidateQueries();
                  }}
                >
                  {t("common:understood")}
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

const MAX_UINT96 = (1n << 96n) - 1n;
const GAS_STATION_MAX = parseEther("0.15");
const GAS_MIN_BUFFER = parseEther("0.00025");

function parseEthInput(raw: string): { clean: string; wei: bigint } | null {
  const clean = raw.replace(/\s*eth\s*$/i, "").replace(",", ".").trim();
  if (!clean) return null;
  try {
    const wei = parseEther(clean);
    if (wei <= 0n || wei > MAX_UINT96) return null;
    return { clean, wei };
  } catch {
    return null;
  }
}

function MobileMarketSection({ owner, pets }: { owner: Address; pets: PetView[] }) {
  const { t } = useTranslation(["companion", "common"]);
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const { data: phoneBal } = useBalance({ address: caretakerAddress(), chainId });
  const [marketTab, setMarketTab] = useState<"listings" | "offers" | "sell">("listings");
  const [sellPetId, setSellPetId] = useSelectedPet();
  const [priceStr, setPriceStr] = useState("0.02");
  const [offerPetId, setOfferPetId] = useState("");
  const [offerEth, setOfferEth] = useState("0.03");
  const [offerDays, setOfferDays] = useState<1 | 3 | 7>(3);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const { data: activeOffers = [] } = useChainQuery(
    ["companionOffers", owner],
    (pub, ct) => loadActiveOffers(pub, ct),
    true,
  );
  const { data: foreignPets = [] } = useChainQuery(
    ["companionForeignPets", owner],
    (pub, ct) => loadForeignPets(pub, ct, owner),
    true,
    { staleTime: 30_000 },
  );

  const { data: marketData } = useChainQuery(
    ["companionMarket", owner],
    async (pub, ct) => {
      const logs = await pub.getContractEvents({
        address: ct.Marketplace.address,
        abi: ct.Marketplace.abi,
        eventName: "Listed",
        fromBlock: 0n,
      });
      const petIds = [...new Set(logs.map((l) => (l as unknown as { args: { petId: bigint } }).args.petId))];
      const rows = (
        await Promise.all(
          petIds.map(async (petId) => {
            const [seller, price, state] = (await pub.readContract({
              ...ct.Marketplace,
              functionName: "listings",
              args: [petId],
            })) as [Address, bigint, bigint];
            if (seller === "0x0000000000000000000000000000000000000000") return null;
            const view = await loadPet(pub, ct, petId);
            if (!view || view.owner.toLowerCase() !== seller.toLowerCase()) return null;
            return { petId, seller, price, state, view };
          }),
        )
      ).filter((x): x is NonNullable<typeof x> => x !== null);
      const pending = (await pub.readContract({
        ...ct.Marketplace,
        functionName: "pending",
        args: [owner],
      })) as bigint;
      return { rows, pending };
    },
    true,
  );

  const listedIds = new Set((marketData?.rows ?? []).map((r) => r.petId.toString()));
  const sellable = pets.filter((p) => !p.dead && !listedIds.has(p.id.toString()));
  const selPet = sellable.find((p) => p.id.toString() === sellPetId) ?? sellable[0] ?? null;
  const selForeign = foreignPets.find((p) => p.id.toString() === offerPetId) ?? foreignPets[0] ?? null;
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const incomingOffers = activeOffers.filter(
    (o) => o.pet && !o.pet.dead && o.pet.owner.toLowerCase() === owner.toLowerCase() && o.expiresAt > nowSec,
  );
  const myOffers = activeOffers.filter((o) => o.buyer.toLowerCase() === owner.toLowerCase());

  async function runTx(label: string, okText: string, fn: () => Promise<void>) {
    setMsg(null);
    setBusy(label);
    try {
      await fn();
      await qc.invalidateQueries();
      sfx.coin();
      vibrate(18);
      setMsg({ kind: "ok", text: okText });
    } catch (e) {
      sfx.miss();
      setMsg({ kind: "err", text: friendlyError(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack-sm">
      {busy && <TxStatus pending={busy} error={null} />}
      {msg && (
        <StatusBanner kind={msg.kind} onClose={() => setMsg(null)}>
          {msg.text}
        </StatusBanner>
      )}

      {marketData && marketData.pending > 0n && (
        <button
          type="button"
          className="btn primary full"
          disabled={!!busy}
          onClick={() =>
            runTx(t("shop.marketWithdrawing"), t("shop.marketWithdrawn"), async () => {
              const chain = config.chains.find((x) => x.id === chainId)!;
              await sendAsCaretaker({
                pc: pc!,
                chain,
                target: c!.Marketplace,
                functionName: "withdrawFor",
                args: [owner],
              });
            })
          }
        >
          {t("shop.marketWithdraw", { amount: formatEther(marketData.pending) })}
        </button>
      )}

      {incomingOffers.length > 0 && (
        <section className="card highlight stack-sm mb-0">
          <h3 className="mb-0">{t("shop.offersIncoming", { count: incomingOffers.length })}</h3>
          {incomingOffers.map((o) => (
            <div key={o.id.toString()} className="card subtle mb-0 row between wrap" style={{ gap: 8 }}>
              <div className="row" style={{ gap: 8 }}>
                {o.pet && <img src={o.pet.image} alt={o.pet.name} width={40} height={40} className="pixel" />}
                <div>
                  <strong className="small">{o.pet?.name ?? `Pet #${o.petId.toString()}`}</strong>
                  <div className="xs muted">
                    {t("shop.offersFrom", { who: getPlayerName(o.buyer), amount: formatEther(o.amount) })}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn primary small"
                disabled={!!busy || !o.pet}
                onClick={() => {
                  if (!o.pet || !c || !pc) return;
                  const targetPet = o.pet;
                  void runTx(t("shop.offersAccepting"), t("shop.offersAccepted"), async () => {
                    const chain = config.chains.find((x) => x.id === chainId)!;
                    await sendAsCaretaker({
                      pc,
                      chain,
                      target: c.PetNFT,
                      functionName: "approveFor",
                      args: [c.Marketplace.address, targetPet.id],
                    });
                    await sendAsCaretaker({
                      pc,
                      chain,
                      target: c.Marketplace,
                      functionName: "acceptOffer",
                      args: [o.id],
                    });
                    notifyOfferAccepted(o.buyer, targetPet.name, formatEther(o.amount));
                  });
                }}
              >
                {t("shop.offersAccept")}
              </button>
            </div>
          ))}
        </section>
      )}

      <div className="gm-market-subtabs">
        {(
          [
            ["listings", t("shop.marketTabListings")],
            ["offers", t("shop.marketTabOffers")],
            ["sell", t("shop.marketTabSell")],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            className={`btn small ${marketTab === k ? "primary" : "ghost"}`}
            onClick={() => {
              sfx.tap();
              setMarketTab(k);
            }}
          >
            {lbl}
          </button>
        ))}
      </div>

      {marketTab === "listings" && (
        <section className="card stack-sm mb-0">
          <h3 className="mb-0">{t("shop.marketTitle")}</h3>
        {!marketData || marketData.rows.length === 0 ? (
          <p className="xs muted mb-0">{t("shop.marketEmpty")}</p>
        ) : (
          marketData.rows.map((r) => {
            const mine = r.seller.toLowerCase() === owner.toLowerCase();
            return (
              <div key={r.petId.toString()} className="card subtle mb-0 row between wrap" style={{ gap: 8 }}>
                <div className="row" style={{ gap: 8 }}>
                  <img src={r.view.image} alt={r.view.name} width={44} height={44} className="pixel" />
                  <div>
                    <strong className="small">{r.view.name}</strong>
                    <div className="xs muted">
                      {t("common:level", { level: Number(r.view.pet.level) })} · {getPlayerName(r.seller)}
                    </div>
                  </div>
                </div>
                {mine ? (
                  <button
                    type="button"
                    className="btn ghost small"
                    disabled={!!busy}
                    onClick={() =>
                      runTx(t("shop.marketCancelling"), t("shop.marketCancelled"), async () => {
                        const chain = config.chains.find((x) => x.id === chainId)!;
                        await sendAsCaretaker({
                          pc: pc!,
                          chain,
                          target: c!.Marketplace,
                          functionName: "cancel",
                          args: [r.petId],
                        });
                      })
                    }
                  >
                    {t("shop.marketCancel")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn primary small"
                    disabled={!!busy}
                    onClick={() =>
                      runTx(t("shop.marketBuying"), t("shop.marketBought"), async () => {
                        const chain = config.chains.find((x) => x.id === chainId)!;
                        await sendAsCaretaker({
                          pc: pc!,
                          chain,
                          target: c!.Marketplace,
                          functionName: "buyFor",
                          args: [r.petId, r.state, owner],
                          value: r.price,
                        });
                      })
                    }
                  >
                    {t("shop.marketBuy", { price: formatEther(r.price) })}
                  </button>
                )}
              </div>
            );
          })
        )}
        </section>
      )}

      {marketTab === "offers" && (
      <>
      <section className="card stack-sm mb-0">
        <h3 className="mb-0">{t("shop.offersMakeTitle")}</h3>
        {foreignPets.length === 0 ? (
          <p className="xs muted mb-0">{t("shop.offersNoForeign")}</p>
        ) : (
          <>
            <div className="gm-pet-strip">
              {foreignPets.map((p) => (
                <button
                  key={p.id.toString()}
                  type="button"
                  className={`gm-pet-pill ${selForeign?.id === p.id ? "active" : ""}`}
                  onClick={() => {
                    sfx.tap();
                    setOfferPetId(p.id.toString());
                  }}
                >
                  <img src={p.image} alt={p.name} width={24} height={24} className="pixel" />
                  <div className="gm-pet-pill-txt">
                    <strong>{p.name}</strong>
                    <span>
                      {t("common:level", { level: Number(p.pet.level) })} · {getPlayerName(p.owner)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
            <div className="row wrap" style={{ gap: 6 }}>
              {([1, 3, 7] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`chip small ${offerDays === d ? "active" : ""}`}
                  onClick={() => setOfferDays(d)}
                >
                  {d === 1 ? t("shop.offersDay1") : d === 3 ? t("shop.offersDay3") : t("shop.offersDay7")}
                </button>
              ))}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <input
                className="grow"
                type="text"
                value={offerEth}
                onChange={(e) => setOfferEth(e.target.value)}
                inputMode="decimal"
                placeholder={t("shop.offersAmountPh")}
                aria-label={t("shop.offersAmountPh")}
              />
              <span className="xs muted" style={{ fontWeight: 700 }}>
                ETH
              </span>
            </div>
            <button
              type="button"
              className="btn primary small full"
              disabled={!!busy || !selForeign}
              onClick={() => {
                if (!selForeign || !c || !pc) return;
                const parsed = parseEthInput(offerEth);
                if (!parsed) {
                  setMsg({ kind: "err", text: t("shop.invalidAmount") });
                  return;
                }
                const { clean, wei } = parsed;
                if (wei > GAS_STATION_MAX && phoneBal && phoneBal.value < wei + GAS_MIN_BUFFER) {
                  setMsg({
                    kind: "err",
                    text: t("shop.offersLowPhoneBal", {
                      amount: clean,
                      bal: Number(formatEther(phoneBal.value)).toFixed(3),
                    }),
                  });
                  return;
                }
                void runTx(t("shop.offersSending"), t("shop.offersSent"), async () => {
                  const chain = config.chains.find((x) => x.id === chainId)!;
                  const st = await readPetAccountState(pc, selForeign.account);
                  await sendAsCaretaker({
                    pc,
                    chain,
                    target: c.Marketplace,
                    functionName: "makeOfferFor",
                    args: [selForeign.id, st, BigInt(offerDays) * 86400n, owner],
                    value: wei,
                  });
                  notifyNewOffer(selForeign.owner, selForeign.name, clean, owner);
                });
              }}
            >
              {t("shop.offersSend")}
            </button>
          </>
        )}
      </section>

      {myOffers.length > 0 && (
        <section className="card stack-sm mb-0">
          <h3 className="mb-0">{t("shop.offersMine", { count: myOffers.length })}</h3>
          {myOffers.map((o) => (
            <div key={o.id.toString()} className="card subtle mb-0 row between wrap" style={{ gap: 8 }}>
              <div className="row" style={{ gap: 8 }}>
                {o.pet && <img src={o.pet.image} alt={o.pet.name} width={36} height={36} className="pixel" />}
                <div>
                  <strong className="small">{o.pet?.name ?? `Pet #${o.petId.toString()}`}</strong>
                  <div className="xs muted">
                    {formatEther(o.amount)} ETH {o.expiresAt <= nowSec ? `· ${t("shop.offersExpired")}` : ""}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn ghost small"
                disabled={!!busy}
                onClick={() =>
                  runTx(t("shop.offersCancelling"), t("shop.offersCancelled"), async () => {
                    const chain = config.chains.find((x) => x.id === chainId)!;
                    await sendAsCaretaker({
                      pc: pc!,
                      chain,
                      target: c!.Marketplace,
                      functionName: "cancelOffer",
                      args: [o.id],
                    });
                  })
                }
              >
                {t("shop.offersCancel")}
              </button>
            </div>
          ))}
        </section>
      )}
      </>
      )}

      {marketTab === "sell" && (
        <section className="card stack-sm mb-0">
          <h3 className="mb-0">{t("shop.marketSellTitle")}</h3>
          {sellable.length === 0 ? (
            <p className="xs muted mb-0">{t("shop.marketNoSellable")}</p>
          ) : (
            <>
              <div className="gm-pet-strip">
                {sellable.map((p) => (
                  <button
                    key={p.id.toString()}
                    type="button"
                    className={`gm-pet-pill ${selPet?.id === p.id ? "active" : ""}`}
                    onClick={() => setSellPetId(p.id.toString())}
                  >
                    <img src={p.image} alt={p.name} width={24} height={24} className="pixel" />
                    <div className="gm-pet-pill-txt">
                      <strong>{p.name}</strong>
                      <span>{t("common:level", { level: Number(p.pet.level) })}</span>
                    </div>
                  </button>
                ))}
              </div>
              <div className="row" style={{ gap: 8 }}>
                <input
                  className="grow"
                  type="text"
                  value={priceStr}
                  onChange={(e) => setPriceStr(e.target.value)}
                  inputMode="decimal"
                  placeholder={t("shop.marketPricePh")}
                  aria-label={t("shop.marketPricePh")}
                />
                <span className="xs muted" style={{ fontWeight: 700 }}>
                  ETH
                </span>
              </div>
              <button
                type="button"
                className="btn secondary small full"
                disabled={!!busy || !selPet}
                onClick={() => {
                  if (!selPet || !c || !pc) return;
                  const parsed = parseEthInput(priceStr);
                  if (!parsed) {
                    setMsg({ kind: "err", text: t("shop.invalidAmount") });
                    return;
                  }
                  const { wei } = parsed;
                  void runTx(t("shop.marketListing"), t("shop.marketListed"), async () => {
                    const chain = config.chains.find((x) => x.id === chainId)!;
                    await sendAsCaretaker({
                      pc,
                      chain,
                      target: c.PetNFT,
                      functionName: "approveFor",
                      args: [c.Marketplace.address, selPet.id],
                    });
                    await sendAsCaretaker({
                      pc,
                      chain,
                      target: c.Marketplace,
                      functionName: "list",
                      args: [selPet.id, wei],
                    });
                  });
                }}
              >
                {t("shop.marketList")}
              </button>
            </>
          )}
        </section>
      )}
    </div>
  );
}

function MobileFusionSection({ pets }: { pets: PetView[] }) {
  const { t } = useTranslation(["companion", "common"]);
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const eligible = pets.filter((p) => !p.egg && !p.dead && Number(p.pet.level) >= 5);
  const [keepId, setKeepId] = useState("");
  const [burnId, setBurnId] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const keep = eligible.find((p) => p.id.toString() === keepId) ?? eligible[0] ?? null;
  const burn = eligible.find((p) => p.id.toString() === burnId && p.id !== keep?.id) ?? eligible.find((p) => p.id !== keep?.id) ?? null;

  if (eligible.length < 2 || !keep || !burn) {
    return (
      <section className="card stack-sm mb-0">
        <h3 className="mb-0">{t("shop.fusionTitle")}</h3>
        <p className="xs muted mb-0">{t("shop.fusionNeedTwo")}</p>
      </section>
    );
  }

  const prev = fusePreview(
    { stats: keep.pet.stats, level: Number(keep.pet.level), xp: Number(keep.pet.xp), fusionCount: Number(keep.pet.fusionCount) },
    { stats: burn.pet.stats, level: Number(burn.pet.level), xp: Number(burn.pet.xp), fusionCount: Number(burn.pet.fusionCount) },
  );
  const nextGen = Math.max(Number(keep.pet.generation), Number(burn.pet.generation)) + 1;

  async function doFuse() {
    if (!c || !pc || !keep || !burn) return;
    setMsg(null);
    setBusy(t("shop.fusionBusy"));
    try {
      const chain = config.chains.find((x) => x.id === chainId)!;
      await sendAsCaretaker({ pc, chain, target: c.PetNFT, functionName: "fuse", args: [keep.id, burn.id] });
      await qc.invalidateQueries();
      setConfirm(false);
      sfx.levelUpEpic();
      vibrate([20, 45, 30, 45, 45]);
      setMsg({ kind: "ok", text: t("shop.fusionDone") });
    } catch (e) {
      sfx.miss();
      setMsg({ kind: "err", text: friendlyError(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card stack-sm mb-0">
      <h3 className="mb-0">{t("shop.fusionTitle")}</h3>
      <p className="xs muted mb-0">{t("shop.fusionHint")}</p>
      {busy && <TxStatus pending={busy} error={null} />}
      {msg && (
        <StatusBanner kind={msg.kind} onClose={() => setMsg(null)}>
          {msg.text}
        </StatusBanner>
      )}

      <span className="xs muted">{t("shop.fusionKeep")}</span>
      <div className="gm-pet-strip">
        {eligible.map((p) => (
          <button
            key={p.id.toString()}
            type="button"
            className={`gm-pet-pill ${keep.id === p.id ? "active" : ""}`}
            onClick={() => {
              setKeepId(p.id.toString());
              setConfirm(false);
            }}
          >
            <img src={p.image} alt={p.name} width={24} height={24} className="pixel" />
            <div className="gm-pet-pill-txt">
              <strong>{p.name}</strong>
              <span>{t("common:level", { level: Number(p.pet.level) })}</span>
            </div>
          </button>
        ))}
      </div>

      <span className="xs muted">{t("shop.fusionBurn")}</span>
      <div className="gm-pet-strip">
        {eligible
          .filter((p) => p.id !== keep.id)
          .map((p) => (
            <button
              key={p.id.toString()}
              type="button"
              className={`gm-pet-pill ${burn.id === p.id ? "active" : ""}`}
              onClick={() => {
                setBurnId(p.id.toString());
                setConfirm(false);
              }}
            >
              <img src={p.image} alt={p.name} width={24} height={24} className="pixel" />
              <div className="gm-pet-pill-txt">
                <strong>{p.name}</strong>
                <span>{t("common:level", { level: Number(p.pet.level) })}</span>
              </div>
            </button>
          ))}
      </div>

      <div className="card subtle mb-0 small">
        <strong>{t("shop.fusionPreview", { level: prev.level, gen: nextGen })}</strong>
        <div className="xs muted">
          STR {prev.stats[0]} · AGI {prev.stats[1]} · INT {prev.stats[2]} · VIT {prev.stats[3]}
        </div>
      </div>

      {!confirm ? (
        <button type="button" className="btn danger full" disabled={!!busy} onClick={() => setConfirm(true)}>
          {t("shop.fusionStart")}
        </button>
      ) : (
        <div className="card warn mb-0 stack-sm">
          <span className="xs">{t("shop.fusionConfirm", { burn: burn.name })}</span>
          <div className="row wrap" style={{ gap: 8 }}>
            <button type="button" className="btn danger small" disabled={!!busy} onClick={doFuse}>
              {t("shop.fusionYes")}
            </button>
            <button type="button" className="btn ghost small" onClick={() => setConfirm(false)}>
              {t("common:cancel")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function MobileMoreSection({ owner, pets }: { owner: Address; pets: PetView[] }) {
  const { t } = useTranslation(["companion", "common"]);
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const living = pets.filter((p) => !p.egg && !p.dead);
  const [petId, setPetId] = useSelectedPet();
  const activePet = living.find((p) => p.id.toString() === petId) ?? living[0] ?? null;
  const { data: prog } = usePetProgression(activePet);
  const [newName, setNewName] = useState("");
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const { data: ranking = [] } = useChainQuery<PetView[]>(
    ["companionRanking"],
    async (pub, ct) => {
      const total = Number((await pub.readContract({ ...ct.PetNFT, functionName: "totalMinted" })) as bigint);
      const ids = Array.from({ length: total }, (_, i) => BigInt(i + 1));
      const all = (await Promise.all(ids.map((id) => loadPet(pub, ct, id)))).filter(
        (p): p is PetView => !!p && !p.egg && !p.dead,
      );
      return all.sort((a, b) => Number(b.pet.level - a.pet.level)).slice(0, 12);
    },
    true,
    { staleTime: 60_000, persistKey: "companionRanking" },
  );

  async function act(label: string, okText: string, fn: () => Promise<void>) {
    setMsg(null);
    setBusy(label);
    try {
      await fn();
      await qc.invalidateQueries();
      sfx.win();
      vibrate(16);
      setMsg({ kind: "ok", text: okText });
    } catch (e) {
      sfx.miss();
      setMsg({ kind: "err", text: friendlyError(e) });
    } finally {
      setBusy(null);
    }
  }

  const canClaimStreak = !!prog && prog.streak >= (prog.cycles + 1) * 7;
  const claimableMilestones = activePet && prog
    ? MILESTONES.filter((m) => m.idx !== null && Number(activePet.pet.level) >= m.level && !prog.claimed[m.idx])
    : [];

  const wornCount = activePet
    ? [0, 8, 16, 24].filter((s) => ((Number(activePet.pet.equipped) >> s) & 0xff) > 0).length +
      [0, 8, 16].filter((s) => ((activePet.worn >> s) & 0xff) > 0).length
    : 0;

  return (
    <div className="stack-sm">
      {busy && <TxStatus pending={busy} error={null} />}
      {msg && (
        <StatusBanner kind={msg.kind} onClose={() => setMsg(null)}>
          {msg.text}
        </StatusBanner>
      )}

      {living.length > 0 && activePet && (
        <>
          <div className="gm-pet-strip">
            {living.map((p) => (
              <button
                key={p.id.toString()}
                type="button"
                className={`gm-pet-pill ${activePet.id === p.id ? "active" : ""}`}
                onClick={() => setPetId(p.id.toString())}
              >
                <img src={p.image} alt={p.name} width={24} height={24} className="pixel" />
                <div className="gm-pet-pill-txt">
                  <strong>{p.name}</strong>
                  <span>{t("common:level", { level: Number(p.pet.level) })}</span>
                </div>
              </button>
            ))}
          </div>

          {/* Season Pass */}
          {c?.PetProgression && (
            <section className="card stack-sm mb-0">
              <div className="row between">
                <h3 className="mb-0">{t("shop.morePass")}</h3>
                <span className="badge ok">{t("shop.passStreak", { days: prog?.streak ?? 0 })}</span>
              </div>
              {canClaimStreak && (
                <button
                  type="button"
                  className="btn primary full small"
                  disabled={!!busy}
                  onClick={() =>
                    act(t("shop.passClaimStreak"), t("shop.passClaimStreak"), async () => {
                      const chain = config.chains.find((x) => x.id === chainId)!;
                      await sendAsCaretaker({
                        pc: pc!,
                        chain,
                        target: c.PetProgression!,
                        functionName: "claimStreakReward",
                        args: [activePet.id],
                      });
                    })
                  }
                >
                  {t("shop.passClaimStreak")}
                </button>
              )}
              {claimableMilestones.map((m) => (
                <button
                  key={m.level}
                  type="button"
                  className="btn primary full small"
                  disabled={!!busy}
                  onClick={() =>
                    act(t("shop.passClaimMilestone", { level: m.level }), t("shop.passClaimMilestone", { level: m.level }), async () => {
                      const chain = config.chains.find((x) => x.id === chainId)!;
                      await sendAsCaretaker({
                        pc: pc!,
                        chain,
                        target: c.PetProgression!,
                        functionName: "claimMilestone",
                        args: [activePet.id, m.idx!],
                      });
                    })
                  }
                >
                  {t("shop.passClaimMilestone", { level: m.level })}
                </button>
              ))}
              {!canClaimStreak && claimableMilestones.length === 0 && (
                <p className="xs muted mb-0">{t("shop.passNone", { name: activePet.name })}</p>
              )}
            </section>
          )}

          {/* Umkleide & Umbenennen */}
          <div className="stack-sm">
            <button
              type="button"
              className="gm-wardrobe-cta"
              disabled={!!busy}
              onClick={() => {
                sfx.tap();
                vibrate(12);
                setWardrobeOpen(true);
              }}
            >
              <span className="gm-wardrobe-cta-icon">
                <PixelIcon name="bag" size={20} />
              </span>
              <span className="gm-wardrobe-cta-txt">
                <strong className="pixel-font">{t("stage.dressUp")}</strong>
                <span className="xs muted">{t("stage.dressUpSub", { count: wornCount })}</span>
              </span>
              <span className="gm-wardrobe-cta-pill">
                <PixelIcon name="arrowRight" size={14} />
              </span>
            </button>

            <MobileWardrobeModal
              open={wardrobeOpen}
              pet={activePet}
              onClose={() => setWardrobeOpen(false)}
            />

            {!activePet.named && c?.PetNames && (
              <section className="card stack-sm mb-0">
                <h3 className="mb-0">{t("shop.nameTitle")}</h3>
                <div className="row" style={{ gap: 8 }}>
                  <input
                    className="grow"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={t("shop.namePh")}
                    maxLength={16}
                  />
                  <button
                    type="button"
                    className="btn primary small"
                    disabled={!!busy || newName.trim().length < 2}
                    onClick={() =>
                      act(t("shop.nameSave"), t("shop.nameDone"), async () => {
                        const chain = config.chains.find((x) => x.id === chainId)!;
                        await sendAsCaretaker({
                          pc: pc!,
                          chain,
                          target: c.PetNames!,
                          functionName: "setName",
                          args: [activePet.id, newName.trim()],
                        });
                        setNewName("");
                      })
                    }
                  >
                    {t("shop.nameSave")}
                  </button>
                </div>
              </section>
            )}
          </div>
        </>
      )}

      {/* Rangliste */}
      <section className="card stack-sm mb-0">
        <h3 className="mb-0">{t("shop.rankingTitle")}</h3>
        <ol className="weekly-board">
          {ranking.map((p, idx) => {
            const mine = p.owner.toLowerCase() === owner.toLowerCase();
            return (
              <li
                key={p.id.toString()}
                className={`weekly-row ${mine ? "mine" : ""} ${idx < 3 ? `top${idx + 1}` : ""}`}
              >
                <span className="weekly-rank">{idx + 1}</span>
                <img src={p.image} alt={p.name} className="pixel weekly-avatar" />
                <span className="grow weekly-name">
                  {p.name}
                  {mine ? " ★" : <span className="xs muted"> · {getPlayerName(p.owner)}</span>}
                </span>
                <span className="badge">{t("common:level", { level: Number(p.pet.level) })}</span>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

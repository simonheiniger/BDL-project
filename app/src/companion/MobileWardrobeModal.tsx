import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { useChainId, usePublicClient } from "wagmi";
import { formatEther } from "viem";
import { RARITY, useContracts } from "../contracts";
import { config } from "../wagmi";
import { friendlyError, useInventory, useShopItems, type Item, type PetView } from "../hooks";
import { sendAsCaretaker } from "../caretaker";
import { Modal, StatusBanner, TxStatus } from "../components/common";
import { ItemSprite } from "../components/Loot";
import { PixelIcon } from "../components/PixelIcons";
import { sfx, vibrate } from "../sfx";

const ALL_SLOT_KEYS = ["head", "face", "neck", "back", "clothes", "badge", "gear"] as const;
const previewCache = new Map<string, string>();

function unpack4(equipped: number | bigint): [number, number, number, number] {
  const n = Number(equipped);
  return [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];
}

function unpack3(worn: number): [number, number, number] {
  return [worn & 0xff, (worn >> 8) & 0xff, (worn >> 16) & 0xff];
}

function packDraft(d4: [number, number, number, number], d3: [number, number, number]): bigint {
  return (
    BigInt(d4[0]) |
    (BigInt(d4[1]) << 8n) |
    (BigInt(d4[2]) << 16n) |
    (BigInt(d4[3]) << 24n) |
    (d3[0] > 0 ? BigInt(d3[0] + 32) << 32n : 0n) |
    (d3[1] > 0 ? BigInt(d3[1] + 32) << 40n : 0n) |
    (d3[2] > 0 ? BigInt(d3[2] + 32) << 48n : 0n)
  );
}

export function MobileWardrobeModal({
  open,
  pet,
  onClose,
}: {
  open: boolean;
  pet: PetView;
  onClose: () => void;
}) {
  const { t } = useTranslation(["companion", "common"]);
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const { data: inv } = useInventory(open ? pet.account : undefined);
  const { data: allItems = [] } = useShopItems();

  const [tab, setTab] = useState<"bag" | "shop">("bag");
  const [slotFilter, setSlotFilter] = useState<number | "all">("all");
  const [d4, setD4] = useState<[number, number, number, number]>(() => unpack4(pet.pet.equipped));
  const [d3, setD3] = useState<[number, number, number]>(() => unpack3(pet.worn));
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const cur4 = unpack4(pet.pet.equipped);
  const cur3 = unpack3(pet.worn);

  useEffect(() => {
    if (!open) return;
    setD4(unpack4(pet.pet.equipped));
    setD3(unpack3(pet.worn));
    setSlotFilter("all");
    setPreviewSrc(null);
    setMsg(null);
  }, [open, pet.id, pet.pet.equipped, pet.worn]);

  const dirty = d4.some((v, i) => v !== cur4[i]) || d3.some((v, i) => v !== cur3[i]);
  const wornCount = d4.filter((v) => v > 0).length + d3.filter((v) => v > 0).length;
  const packed = packDraft(d4, d3);

  // Live-Vorschau direkt ueber PetRenderer.svg() laden, sobald der Entwurf sich aendert
  useEffect(() => {
    if (!open || !dirty || !c || !pc) {
      setPreviewSrc(null);
      setPreviewBusy(false);
      return;
    }
    const key = `${c.PetRenderer.address}:${pet.id.toString()}:${pet.pet.level.toString()}:${packed.toString()}`;
    const cached = previewCache.get(key);
    if (cached) {
      setPreviewSrc(cached);
      setPreviewBusy(false);
      return;
    }
    let cancelled = false;
    setPreviewBusy(true);
    pc.readContract({
      ...c.PetRenderer,
      functionName: "svg",
      args: [pet.pet, packed],
    })
      .then((svg) => {
        if (cancelled) return;
        const url = `data:image/svg+xml;utf8,${encodeURIComponent(String(svg))}`;
        previewCache.set(key, url);
        setPreviewSrc(url);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setPreviewBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, dirty, c, pc, pet.id, pet.pet, packed]);

  function getSlotItemId(slotIdx: number): number {
    return slotIdx < 4 ? d4[slotIdx] : d3[slotIdx - 4];
  }

  function clearSlot(slotIdx: number) {
    sfx.tap();
    vibrate(6);
    if (slotIdx < 4) {
      setD4((prev) => {
        const next: [number, number, number, number] = [...prev];
        next[slotIdx] = 0;
        return next;
      });
    } else {
      const idx = slotIdx - 4;
      setD3((prev) => {
        const next: [number, number, number] = [...prev];
        next[idx] = 0;
        return next;
      });
    }
  }

  function toggleItem(item: Item) {
    sfx.tap();
    vibrate(8);
    if (item.source === 1) {
      const idx = item.slot;
      if (idx < 0 || idx > 3) return;
      setD4((prev) => {
        const next: [number, number, number, number] = [...prev];
        next[idx] = prev[idx] === item.id ? 0 : item.id;
        return next;
      });
    } else {
      const idx = item.slot - 4;
      if (idx < 0 || idx > 2) return;
      setD3((prev) => {
        const next: [number, number, number] = [...prev];
        next[idx] = prev[idx] === item.id ? 0 : item.id;
        return next;
      });
    }
  }

  function isSelected(item: Item): boolean {
    if (item.source === 1) return d4[item.slot] === item.id;
    return d3[item.slot - 4] === item.id;
  }

  async function saveOutfit() {
    if (!c || !pc) return;
    setMsg(null);
    setBusy(t("wardrobe.saving"));
    try {
      const chain = config.chains.find((x) => x.id === chainId)!;
      await sendAsCaretaker({
        pc,
        chain,
        target: c.PetNFT,
        functionName: "setOutfit",
        args: [pet.id, d4, d3],
      });
      await qc.invalidateQueries();
      sfx.win();
      vibrate([14, 30, 22]);
      setMsg({ kind: "ok", text: t("wardrobe.saved") });
    } catch (e) {
      sfx.miss();
      setMsg({ kind: "err", text: friendlyError(e) });
    } finally {
      setBusy(null);
    }
  }

  async function buyItem(item: Item) {
    if (!c || !pc) return;
    const target = item.source === 2 ? c.Cosmetics2 : c.Cosmetics;
    if (!target) return;
    setMsg(null);
    setBusy(t("wardrobe.buying", { item: item.name }));
    try {
      const chain = config.chains.find((x) => x.id === chainId)!;
      await sendAsCaretaker({
        pc,
        chain,
        target,
        functionName: "buy",
        args: [BigInt(item.id), 1n, pet.account],
        value: item.price,
      });
      await qc.invalidateQueries();
      sfx.coin();
      vibrate(18);
      setMsg({ kind: "ok", text: t("wardrobe.bought", { item: item.name }) });
      setTab("bag");
    } catch (e) {
      sfx.miss();
      setMsg({ kind: "err", text: friendlyError(e) });
    } finally {
      setBusy(null);
    }
  }

  const ownedItems = inv?.cosmetics ?? [];
  const ownedSet = new Set(ownedItems.map((x) => `${x.item.source}:${x.item.id}`));
  const filteredOwned =
    slotFilter === "all" ? ownedItems : ownedItems.filter((x) => x.item.slot === slotFilter);
  const buyable = allItems.filter(
    (i) => !i.boxOnly && i.maxSupply > i.minted && (slotFilter === "all" || i.slot === slotFilter),
  );

  const findItem = (slotIdx: number): Item | null => {
    const id = getSlotItemId(slotIdx);
    if (id === 0) return null;
    const src = slotIdx < 4 ? 1 : 2;
    return (
      ownedItems.find((x) => x.item.source === src && x.item.id === id)?.item ??
      allItems.find((x) => x.source === src && x.id === id) ??
      null
    );
  };

  return (
    <Modal open={open} title={t("wardrobe.title", { name: pet.name })} onClose={onClose}>
      <div className="stack-sm">
        {/* Grosse Live-Vorschau */}
        <div className="card subtle mb-0 row" style={{ gap: 12, alignItems: "center" }}>
          <div style={{ position: "relative", flexShrink: 0 }}>
            <img
              src={previewSrc ?? pet.image}
              alt={pet.name}
              width={96}
              height={96}
              className="pixel"
              style={{
                borderRadius: 12,
                border: dirty ? "2px solid var(--accent)" : "2px solid var(--line-bright)",
                boxShadow: dirty ? "0 0 14px rgba(246, 193, 119, 0.35)" : undefined,
              }}
            />
            {dirty && (
              <span
                className="badge gold"
                style={{
                  position: "absolute",
                  bottom: -6,
                  left: "50%",
                  transform: "translateX(-50%)",
                  fontSize: "0.52rem",
                  whiteSpace: "nowrap",
                }}
              >
                {previewBusy ? t("wardrobe.previewLoading") : t("wardrobe.preview")}
              </span>
            )}
          </div>
          <div className="grow stack-sm" style={{ gap: 4, minWidth: 0 }}>
            <strong className="pixel-font small">{pet.name}</strong>
            <span className="xs" style={{ color: "var(--accent)" }}>
              {t("wardrobe.slotsUsed", { count: wornCount })}
            </span>
            <span className="xs muted">{t("wardrobe.arenaHint")}</span>
          </div>
        </div>

        {/* Sub-Tabs: Rucksack vs. Shop */}
        <div className="row" style={{ gap: 6 }}>
          <button
            type="button"
            className={`btn small grow ${tab === "bag" ? "primary" : "ghost"}`}
            onClick={() => {
              sfx.tap();
              setTab("bag");
            }}
          >
            {t("wardrobe.tabBag", { count: ownedItems.length })}
          </button>
          <button
            type="button"
            className={`btn small grow ${tab === "shop" ? "primary" : "ghost"}`}
            onClick={() => {
              sfx.tap();
              setTab("shop");
            }}
          >
            {t("wardrobe.tabShop")}
          </button>
        </div>

        {/* Slot-Filter-Leiste (kompakt & uebersichtlich) */}
        <div className="row" style={{ gap: 6, overflowX: "auto", paddingBottom: 2 }}>
          <button
            type="button"
            className={`chip small ${slotFilter === "all" ? "active" : ""}`}
            style={{ flexShrink: 0 }}
            onClick={() => {
              sfx.tap();
              setSlotFilter("all");
            }}
          >
            {t("wardrobe.allSlots")}
          </button>
          {ALL_SLOT_KEYS.map((k, idx) => {
            const worn = findItem(idx);
            const active = slotFilter === idx;
            return (
              <button
                key={k}
                type="button"
                className={`chip small row ${active ? "active" : ""}`}
                style={{ flexShrink: 0, gap: 4, borderColor: worn && !active ? "var(--accent)" : undefined }}
                onClick={() => {
                  sfx.tap();
                  setSlotFilter(active ? "all" : idx);
                }}
              >
                {worn && <ItemSprite item={worn} size={16} />}
                <span>{t(`wardrobe.slot.${k}`)}</span>
              </button>
            );
          })}
        </div>

        {busy && <TxStatus pending={busy} error={null} />}
        {msg && (
          <StatusBanner kind={msg.kind} onClose={() => setMsg(null)}>
            {msg.text}
          </StatusBanner>
        )}

        {tab === "bag" && (
          <>
            {slotFilter !== "all" && findItem(slotFilter) && (
              <div className="row between card subtle mb-0" style={{ padding: "6px 10px" }}>
                <span className="xs muted">
                  {t(`wardrobe.slot.${ALL_SLOT_KEYS[slotFilter]}`)}: <strong>{findItem(slotFilter)!.name}</strong>
                </span>
                <button
                  type="button"
                  className="btn ghost small"
                  disabled={!!busy}
                  onClick={() => clearSlot(slotFilter)}
                >
                  {t("shop.wardrobeUnequip")}
                </button>
              </div>
            )}

            {filteredOwned.length === 0 ? (
              <div className="card subtle mb-0 stack-sm" style={{ textAlign: "center" }}>
                <p className="xs muted mb-0">{t("wardrobe.empty")}</p>
                <button type="button" className="btn secondary small" onClick={() => setTab("shop")}>
                  {t("wardrobe.goShop")}
                </button>
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8, maxHeight: 240, overflowY: "auto" }}>
                {filteredOwned.map(({ item }) => {
                  const active = isSelected(item);
                  const slotKey = ALL_SLOT_KEYS[item.slot] ?? "head";
                  return (
                    <button
                      key={`${item.source}-${item.id}`}
                      type="button"
                      className="card subtle mb-0 row"
                      disabled={!!busy}
                      onClick={() => toggleItem(item)}
                      style={{
                        gap: 8,
                        padding: "8px 10px",
                        textAlign: "left",
                        borderColor: active ? "var(--accent)" : undefined,
                        background: active ? "rgba(246, 193, 119, 0.16)" : undefined,
                      }}
                    >
                      <ItemSprite item={item} size={32} />
                      <div className="grow" style={{ minWidth: 0 }}>
                        <strong className="xs" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {item.name}
                        </strong>
                        <span className="xs" style={{ fontSize: "0.66rem", color: RARITY[item.rarity]?.color }}>
                          {t(`wardrobe.slot.${slotKey}`)} {active ? "✓" : ""}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="row" style={{ gap: 8 }}>
              {wornCount > 0 && (
                <button
                  type="button"
                  className="btn ghost small"
                  disabled={!!busy}
                  onClick={() => {
                    sfx.tap();
                    setD4([0, 0, 0, 0]);
                    setD3([0, 0, 0]);
                  }}
                >
                  {t("wardrobe.stripAll")}
                </button>
              )}
              <button
                type="button"
                className="btn primary grow"
                disabled={!!busy || !dirty}
                onClick={saveOutfit}
              >
                <PixelIcon name="crown" size={14} /> {dirty ? t("wardrobe.save") : t("wardrobe.unchanged")}
              </button>
            </div>
          </>
        )}

        {tab === "shop" && (
          <div className="stack-sm" style={{ maxHeight: 290, overflowY: "auto" }}>
            {buyable.map((item) => {
              const hasIt = ownedSet.has(`${item.source}:${item.id}`);
              const slotKey = ALL_SLOT_KEYS[item.slot] ?? "head";
              return (
                <div key={`${item.source}-${item.id}`} className="card subtle mb-0 row between" style={{ gap: 8, padding: "8px 10px" }}>
                  <div className="row" style={{ gap: 8, minWidth: 0 }}>
                    <ItemSprite item={item} size={34} />
                    <div style={{ minWidth: 0 }}>
                      <strong className="small" style={{ display: "block" }}>{item.name}</strong>
                      <span className="xs muted">
                        {t(`wardrobe.slot.${slotKey}`)} ·{" "}
                        {hasIt
                          ? t("wardrobe.owned")
                          : t("shop.boxesLeft", { count: Number(item.maxSupply - item.minted) })}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn primary small"
                    disabled={!!busy}
                    onClick={() => buyItem(item)}
                  >
                    {formatEther(item.price)} ETH
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}

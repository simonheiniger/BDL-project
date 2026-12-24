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

const SLOT4_KEYS = ["head", "face", "neck", "back"] as const;
const SLOT3_KEYS = ["clothes", "badge", "gear"] as const;

function unpack4(equipped: number | bigint): [number, number, number, number] {
  const n = Number(equipped);
  return [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];
}

function unpack3(worn: number): [number, number, number] {
  return [worn & 0xff, (worn >> 8) & 0xff, (worn >> 16) & 0xff];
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
  const [d4, setD4] = useState<[number, number, number, number]>(() => unpack4(pet.pet.equipped));
  const [d3, setD3] = useState<[number, number, number]>(() => unpack3(pet.worn));
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const cur4 = unpack4(pet.pet.equipped);
  const cur3 = unpack3(pet.worn);

  useEffect(() => {
    if (!open) return;
    setD4(unpack4(pet.pet.equipped));
    setD3(unpack3(pet.worn));
    setMsg(null);
  }, [open, pet.id, pet.pet.equipped, pet.worn]);

  const dirty = d4.some((v, i) => v !== cur4[i]) || d3.some((v, i) => v !== cur3[i]);
  const wornCount = d4.filter((v) => v > 0).length + d3.filter((v) => v > 0).length;

  function toggleItem(item: Item) {
    sfx.tap();
    vibrate(8);
    if (item.source === 1) {
      setD4((prev) => {
        const next: [number, number, number, number] = [...prev];
        next[item.slot] = prev[item.slot] === item.id ? 0 : item.id;
        return next;
      });
    } else {
      setD3((prev) => {
        const next: [number, number, number] = [...prev];
        next[item.slot] = prev[item.slot] === item.id ? 0 : item.id;
        return next;
      });
    }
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
  const buyable = allItems.filter((i) => !i.boxOnly && i.maxSupply > i.minted);

  const findItem = (src: 1 | 2, id: number) =>
    id === 0 ? null : ownedItems.find((x) => x.item.source === src && x.item.id === id)?.item ?? allItems.find((x) => x.source === src && x.id === id) ?? null;

  return (
    <Modal open={open} title={t("wardrobe.title", { name: pet.name })} onClose={onClose}>
      <div className="stack-sm">
        {/* Pet-Vorschau + Bonus-Hinweis */}
        <div className="card subtle mb-0 row" style={{ gap: 12 }}>
          <img src={pet.image} alt={pet.name} width={64} height={64} className="pixel" style={{ borderRadius: 10 }} />
          <div className="grow stack-sm" style={{ gap: 4 }}>
            <strong className="pixel-font small">{pet.name}</strong>
            <span className="xs muted">{t("wardrobe.slotsUsed", { count: wornCount })}</span>
            <span className="xs muted">{t("wardrobe.arenaHint")}</span>
          </div>
        </div>

        {/* Sub-Tabs: Rucksack vs. Accessoire-Shop */}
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

        {busy && <TxStatus pending={busy} error={null} />}
        {msg && (
          <StatusBanner kind={msg.kind} onClose={() => setMsg(null)}>
            {msg.text}
          </StatusBanner>
        )}

        {tab === "bag" && (
          <>
            {/* 7 Slots kompakt */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6 }}>
              {SLOT4_KEYS.map((k, s) => {
                const it = findItem(1, d4[s]);
                return (
                  <button
                    key={k}
                    type="button"
                    className={`card subtle mb-0`}
                    style={{
                      padding: "6px 4px",
                      textAlign: "center",
                      display: "grid",
                      placeItems: "center",
                      gap: 2,
                      borderColor: it ? "var(--accent)" : undefined,
                    }}
                    disabled={!it || !!busy}
                    onClick={() => {
                      if (!it) return;
                      sfx.tap();
                      setD4((p) => {
                        const n: [number, number, number, number] = [...p];
                        n[s] = 0;
                        return n;
                      });
                    }}
                  >
                    {it ? <ItemSprite item={it} size={26} /> : <span className="xs muted">—</span>}
                    <span className="xs muted" style={{ fontSize: "0.62rem" }}>
                      {t(`wardrobe.slot.${k}`)}
                    </span>
                  </button>
                );
              })}
              {SLOT3_KEYS.map((k, s) => {
                const it = findItem(2, d3[s]);
                return (
                  <button
                    key={k}
                    type="button"
                    className={`card subtle mb-0`}
                    style={{
                      padding: "6px 4px",
                      textAlign: "center",
                      display: "grid",
                      placeItems: "center",
                      gap: 2,
                      borderColor: it ? "var(--accent)" : undefined,
                    }}
                    disabled={!it || !!busy}
                    onClick={() => {
                      if (!it) return;
                      sfx.tap();
                      setD3((p) => {
                        const n: [number, number, number] = [...p];
                        n[s] = 0;
                        return n;
                      });
                    }}
                  >
                    {it ? <ItemSprite item={it} size={26} /> : <span className="xs muted">—</span>}
                    <span className="xs muted" style={{ fontSize: "0.62rem" }}>
                      {t(`wardrobe.slot.${k}`)}
                    </span>
                  </button>
                );
              })}
            </div>

            {ownedItems.length === 0 ? (
              <div className="card subtle mb-0 stack-sm" style={{ textAlign: "center" }}>
                <p className="xs muted mb-0">{t("wardrobe.empty")}</p>
                <button type="button" className="btn secondary small" onClick={() => setTab("shop")}>
                  {t("wardrobe.goShop")}
                </button>
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8, maxHeight: 260, overflowY: "auto" }}>
                {ownedItems.map(({ item }) => {
                  const active = item.source === 1 ? d4[item.slot] === item.id : d3[item.slot] === item.id;
                  const slotKey = item.source === 1 ? SLOT4_KEYS[item.slot] : SLOT3_KEYS[item.slot];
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
                        background: active ? "rgba(246, 193, 119, 0.14)" : undefined,
                      }}
                    >
                      <ItemSprite item={item} size={32} />
                      <div className="grow" style={{ minWidth: 0 }}>
                        <strong className="xs" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {item.name}
                        </strong>
                        <span className="xs muted" style={{ fontSize: "0.66rem", color: RARITY[item.rarity]?.color }}>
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
          <div className="stack-sm" style={{ maxHeight: 330, overflowY: "auto" }}>
            {buyable.map((item) => {
              const hasIt = ownedSet.has(`${item.source}:${item.id}`);
              const slotKey = item.source === 1 ? SLOT4_KEYS[item.slot] : SLOT3_KEYS[item.slot];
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

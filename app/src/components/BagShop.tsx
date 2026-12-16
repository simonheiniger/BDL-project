import { useEffect, useMemo, useState } from "react";
import type React from "react";
import { Link } from "react-router-dom";
import { usePublicClient } from "wagmi";
import { formatEther, type Address } from "viem";
import { RARITY, SLOTS, SPRITE_COLORS, accountAbi, slotItem, zoneString, type Contracts } from "../contracts";
import {
  certificateWithName,
  itemContract,
  useItemSpriteData,
  type Inventory,
  type Item,
  type PetView,
  type useTx,
} from "../hooks";
import { ImageViewer } from "./common";
import { API_BASE } from "../native";
import { ItemSprite } from "./Loot";
import { AsciiPixelSvg, EMPTY_SLOT_SPRITES } from "./Steckbrief";

// RAM-Caches fuer blitzschnelle 0ms-Umkleide-Vorschauen (Basis-Pet pro Kleidung + Sprite-Rechtecke)
const basePetSvgCache = new Map<string, string>();
const spriteRectsCache = new Map<number, string>();

/** 512-Byte 4-Bit-Sprite (32x32) -> kompakte SVG-Rechtecke fuer 0ms-Overlay */
function spriteToSvgRects(spriteId: number, d: Uint8Array | undefined): string {
  if (!d || d.length < 512) return "";
  const hit = spriteRectsCache.get(spriteId);
  if (hit !== undefined) return hit;
  const px = (i: number) => (i & 1 ? d[i >> 1] & 15 : d[i >> 1] >> 4);
  const parts: string[] = [];
  for (let y = 0; y < 32; y++) {
    let x = 0;
    while (x < 32) {
      const v = px(y * 32 + x);
      if (!v) {
        x++;
        continue;
      }
      let w = 1;
      while (x + w < 32 && px(y * 32 + x + w) === v) w++;
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="1" fill="${SPRITE_COLORS[v]}"/>`);
      x += w;
    }
  }
  const out = parts.join("");
  spriteRectsCache.set(spriteId, out);
  return out;
}

const PET_BOB_RE =
  /<animateTransform attributeName="transform" type="translate" values="(?:0 0;0 1|0 0;1 0;0 0;-1 0)"[^>]*\/>/;

/** Entfernt alle Animationen aus dem Pet-SVG, damit das Pet beim Anprobieren absolut ruhig steht */
function freezePetSvg(svg: string): string {
  return svg.replace(/<animateTransform[^>]*\/>/g, "").replace(/<animate[^>]*\/>/g, "");
}

/** Baut das komplette Vorschau-SVG in 0ms lokal im Browser (Back-Slots hinter, Front-Slots vor dem Pet) */
function composeInstantPreviewSvg(
  baseSvg: string,
  slots: { index: number; shownItem: Item | null }[],
  sprites: Record<number, Uint8Array>,
  level: number,
  includeClothOverlay: boolean,
): string {
  const dy = level < 2 ? 7 : 0;
  const wrap = (inner: string) => (inner ? (dy ? `<g transform="translate(0 ${dy})">${inner}</g>` : inner) : "");
  // Z-Reihenfolge identisch zu PetRenderer.svg():
  // Hinter dem Koerper: Ausruestung (6), dann Ruecken (3)
  const backOrder = [6, 3];
  // Vor dem Koerper: Anstecker (5), Hals (2), Gesicht (1), Kopf (0)
  // (Kleidung Slot 4 ist bei exactCloth bereits im baseSvg vom PetWear-Renderer eingemalt!)
  const frontOrder = includeClothOverlay ? [4, 5, 2, 1, 0] : [5, 2, 1, 0];

  const backSvg = wrap(
    backOrder
      .map((idx) => {
        const it = slots[idx]?.shownItem;
        return it ? spriteToSvgRects(it.sprite, sprites[it.sprite]) : "";
      })
      .join(""),
  );
  const frontSvg = wrap(
    frontOrder
      .map((idx) => {
        const it = slots[idx]?.shownItem;
        return it ? spriteToSvgRects(it.sprite, sprites[it.sprite]) : "";
      })
      .join(""),
  );

  const bobMatch = PET_BOB_RE.exec(baseSvg);
  let out = baseSvg;
  let petPos = 0;
  if (bobMatch) {
    petPos = bobMatch.index;
    out = out.slice(0, petPos) + backSvg + out.slice(petPos + bobMatch[0].length);
  }
  let closeIdx = out.indexOf("</g></g></g>", petPos);
  if (closeIdx >= 0 && frontSvg) {
    // _blink() schliesst direkt davor mit </g> (<g opacity="0">...</g></g></g></g>):
    // unbedingt HINTER dem </g> von _blink einfuegen, sonst landen Front-Items in opacity="0"!
    while (out.slice(closeIdx + 12, closeIdx + 16) === "</g>") {
      closeIdx += 4;
    }
    out = out.slice(0, closeIdx) + frontSvg + out.slice(closeIdx);
  }
  return freezePetSvg(out);
}

// ================================================================ Pixel-Art Icons fuer Rucksack, Sparschwein & Shop

const BAG_SPRITES = {
  backpack: {
    pal: {
      "#": "#181224",
      R: "#d95763",
      L: "#ff8597",
      D: "#8f2d3c",
      G: "#ffc83d",
      W: "#fff8ee",
      B: "#7a4b2a",
    },
    rows: [
      "....####....",
      "...#BBBB#...",
      "..##RRRR##..",
      ".#RLRRRRLR#.",
      ".#RRRRRRRR#.",
      ".#DDDDDDDD#.",
      ".#DDRGGRDD#.",
      ".#RRRRRRRR#.",
      ".#R#RRRR#R#.",
      ".#R######R#.",
      "..########..",
    ],
  },
  piggy: {
    pal: {
      "#": "#181224",
      P: "#ff8fb1",
      L: "#ffc4d6",
      D: "#c95b82",
      G: "#ffc83d",
      Y: "#fff4b8",
      E: "#181224",
    },
    rows: [
      ".....####.....",
      "....#GYYG#....",
      "..###GGGG###..",
      ".#PLPP##PPPP#.",
      "#PLPPPPPPPPP#.",
      "#PPEPPPPPPPP##",
      "#PPPPPPPPPPPD#",
      "#DPPPPPPPPPDD#",
      ".#DDDDDDDDDD#.",
      "..#DD#..#DD#..",
      "..####..####..",
    ],
  },
  trophy: {
    pal: {
      "#": "#181224",
      G: "#ffc83d",
      Y: "#fff4b8",
      D: "#b9822f",
      B: "#6b3f26",
    },
    rows: [
      ".##########.",
      "#G#YYGGGG#G#",
      "#G#YGGGGG#G#",
      ".##GGGGGG##.",
      "..#GGGGGG#..",
      "...#DDDD#...",
      "....#GG#....",
      "...#GGGG#...",
      "..#BBBBBB#..",
      "..########..",
    ],
  },
  shop: {
    pal: {
      "#": "#181224",
      R: "#e23d4f",
      W: "#fff8ee",
      G: "#f6c177",
      B: "#7a4b2a",
      D: "#4b2d18",
      C: "#7fd4e6",
    },
    rows: [
      ".############.",
      "#RRWWRRWWRRWW#",
      "#RRWWRRWWRRWW#",
      "#RRWWRRWWRRWW#",
      ".##..####..##.",
      ".#B..CCCC..B#.",
      ".#B..CCCC..B#.",
      ".############.",
      ".#GGGGGGGGGG#.",
      ".#BBBBBBBBBB#.",
      ".############.",
    ],
  },
  giftbox: {
    pal: {
      "#": "#181224",
      P: "#c77dff",
      D: "#7b3fbf",
      G: "#ffc83d",
      Y: "#fff4b8",
    },
    rows: [
      "..###..###..",
      ".#GYG##GYG#.",
      "..##GGGG##..",
      ".##########.",
      "#PPPGYYGPPP#",
      ".##########.",
      ".#PPGYYGPP#.",
      ".#DPGGGGPD#.",
      ".#DDPGGPDD#.",
      "..########..",
    ],
  },
  hat: {
    pal: { G: "#f6c177", R: "#ff7597", D: "#362f5c", L: "#655b96" },
    rows: [
      "..DDDDD..",
      "..DLLLD..",
      "..DLLLD..",
      "..RRRRR..",
      "DDDDDDDDD",
      ".GGGGGGG.",
    ],
  },
  coin: {
    pal: { "#": "#181224", G: "#ffc83d", Y: "#fff4b8", D: "#b9822f" },
    rows: [
      "..#####..",
      ".#GYYGG#.",
      "#GYGDGGG#",
      "#GYGGDGG#",
      "#GYGDGGG#",
      ".#GGDDD#.",
      "..#####..",
    ],
  },
} as const;

function BagPixelIcon({ kind, size = 32 }: { kind: keyof typeof BAG_SPRITES; size?: number }) {
  const s = BAG_SPRITES[kind];
  return <AsciiPixelSvg rows={s.rows} palette={s.pal} size={size} />;
}

// ================================================================ Rucksack & Kleider-Shop (Tab 2 auf PetPage)

export function PetBagAndShop({
  view,
  inv,
  items,
  isOwner,
  address,
  contracts: c,
  tx,
  onEquip,
  onUnequip,
  onSetOutfit,
}: {
  view: PetView;
  inv: Inventory | undefined;
  items: Item[] | undefined;
  isOwner: boolean;
  address: Address | undefined;
  contracts: Contracts;
  tx: ReturnType<typeof useTx>;
  onEquip: (item: Item) => Promise<unknown> | void;
  onUnequip: (slot: number) => Promise<unknown> | void;
  onSetOutfit?: (items4: [number, number, number, number], items3: [number, number, number]) => Promise<unknown> | void;
}) {
  const pc = usePublicClient();
  const { data: sprites } = useItemSpriteData();
  const [slotFilter, setSlotFilter] = useState<number | "all">("all");
  const [activeSlot, setActiveSlot] = useState<number | "all" | null>(null);
  const [draft, setDraft] = useState<Record<number, Item | null>>({});
  const [baseSvg, setBaseSvg] = useState<{ cloth: number; svg: string } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [zoom, setZoom] = useState<{ src: string; alt: string } | null>(null);

  const cosmetics = inv?.cosmetics ?? [];
  const trophies = inv?.trophies ?? [];
  const totalPieces = cosmetics.reduce((acc, x) => acc + Number(x.amount), 0);
  const equippedCount = SLOTS.filter((_, si) => slotItem(view.pet.equipped, view.worn, si) > 0).length;
  const hasEth = !!inv && inv.eth > 0n;

  const ownedMap = useMemo(() => {
    const m = new Map<string, bigint>();
    for (const { item, amount } of cosmetics) m.set(item.uid, amount);
    return m;
  }, [cosmetics]);

  // Pro Slot: aktuell on-chain angezogenes Item, Vorschau-Item + alle besessenen Items
  const slotData = useMemo(
    () =>
      SLOTS.map((meta, si) => {
        const equippedId = slotItem(view.pet.equipped, view.worn, si);
        const owned = cosmetics
          .filter((x) => x.item.slot === si)
          .sort((a, b) => {
            const aOn = a.item.id === equippedId ? 1 : 0;
            const bOn = b.item.id === equippedId ? 1 : 0;
            if (aOn !== bOn) return bOn - aOn;
            return b.item.rarity - a.item.rarity;
          });
        const equippedItem =
          owned.find((x) => x.item.id === equippedId)?.item ??
          (items ?? []).find((it) => it.slot === si && it.id === equippedId) ??
          null;
        const hasDraft = Object.prototype.hasOwnProperty.call(draft, si);
        const shownItem = hasDraft ? draft[si] : equippedItem;
        const changed = hasDraft && (draft[si]?.uid ?? null) !== (equippedItem?.uid ?? null);
        return { index: si, name: meta.name, equippedId, equippedItem, shownItem, changed, owned };
      }),
    [cosmetics, items, view.pet.equipped, view.worn, draft],
  );

  // Effektive Aenderungen im Umkleide-Entwurf
  const draftChanges = slotData.filter((s) => s.changed);
  const ownedChanges = draftChanges.filter((s) => s.shownItem === null || (ownedMap.get(s.shownItem.uid) ?? 0n) > 0n);
  const shopTryOns = draftChanges.filter((s) => s.shownItem !== null && (ownedMap.get(s.shownItem.uid) ?? 0n) === 0n);

  const clothSprite = slotData[4]?.shownItem?.sprite ?? 0;

  // Basis-Pet mit genau der aktuellen Kleidung (Slot 4) laden & cachen -> alle anderen 6 Slots sind IMMER 0ms sofort!
  useEffect(() => {
    if (view.egg || view.dead || !pc) return;
    const baseKey = `${c.PetRenderer.address}:${view.pet.dna}:${view.pet.level}:c${clothSprite}`;
    const cached = basePetSvgCache.get(baseKey);
    if (cached) {
      setBaseSvg({ cloth: clothSprite, svg: cached });
      setPreviewBusy(false);
      return;
    }
    let cancelled = false;
    setPreviewBusy(true);
    const packedCloth = clothSprite > 0 ? BigInt(clothSprite) << 32n : 0n;
    pc.readContract({
      ...c.PetRenderer,
      functionName: "svg",
      args: [view.pet, packedCloth],
    })
      .then((svgStr) => {
        if (cancelled) return;
        const s = String(svgStr);
        basePetSvgCache.set(baseKey, s);
        setBaseSvg({ cloth: clothSprite, svg: s });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setPreviewBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pc, c.PetRenderer, view.pet, view.egg, view.dead, clothSprite]);

  // Wenn die Kleidung-Schublade (Slot 4) geoeffnet wird, alle eigenen Kleidungsstuecke still vorladen
  useEffect(() => {
    if (activeSlot !== 4 || view.egg || view.dead || !pc) return;
    let cancelled = false;
    const ownedClothes = slotData[4]?.owned ?? [];
    (async () => {
      for (const { item } of ownedClothes) {
        if (cancelled) break;
        const k = `${c.PetRenderer.address}:${view.pet.dna}:${view.pet.level}:c${item.sprite}`;
        if (basePetSvgCache.has(k)) continue;
        try {
          const svgStr = await pc.readContract({
            ...c.PetRenderer,
            functionName: "svg",
            args: [view.pet, BigInt(item.sprite) << 32n],
          });
          if (!cancelled) basePetSvgCache.set(k, String(svgStr));
        } catch {
          /* ignorieren */
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeSlot, slotData, pc, c.PetRenderer, view.pet, view.egg, view.dead]);

  // Sofortige 0ms-Vorschau im Browser (ruhiges Pet ohne Wackel-Animation!)
  const displayedPetImg = useMemo(() => {
    if (view.egg || view.dead) return view.image;
    if (baseSvg && sprites) {
      const clothMatches = baseSvg.cloth === clothSprite;
      const composed = composeInstantPreviewSvg(
        baseSvg.svg,
        slotData,
        sprites,
        Number(view.pet.level),
        !clothMatches && clothSprite > 0,
      );
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(composed)}`;
    }
    if (view.image.startsWith("data:image/svg+xml;base64,")) {
      try {
        const raw = atob(view.image.slice("data:image/svg+xml;base64,".length));
        return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(freezePetSvg(raw))}`;
      } catch {
        return view.image;
      }
    }
    return view.image;
  }, [baseSvg, sprites, slotData, clothSprite, view.pet.level, view.egg, view.dead, view.image]);

  function toggleTryOn(item: Item) {
    if (!isOwner) return;
    setDraft((prev) => {
      const next = { ...prev };
      const curShown = Object.prototype.hasOwnProperty.call(prev, item.slot)
        ? prev[item.slot]
        : slotData[item.slot].equippedItem;
      const onChain = slotData[item.slot].equippedItem;
      // Wenn genau dieses Teil gerade anprobiert/angezogen ist -> Ausziehen vorschlagen
      const target = curShown?.uid === item.uid ? null : item;
      if ((target?.uid ?? null) === (onChain?.uid ?? null)) {
        delete next[item.slot];
      } else {
        next[item.slot] = target;
      }
      return next;
    });
  }

  function tryUnequipSlot(slot: number) {
    if (!isOwner) return;
    setDraft((prev) => {
      const next = { ...prev };
      const onChain = slotData[slot].equippedItem;
      if (onChain === null) delete next[slot];
      else next[slot] = null;
      return next;
    });
  }

  async function applyDraft() {
    if (ownedChanges.length === 0 || applying) return;
    setApplying(true);
    try {
      if (onSetOutfit) {
        // Alle 7 Slots in EINER einzigen MetaMask-Transaktion uebernehmen!
        const items4: [number, number, number, number] = [0, 1, 2, 3].map((si) => {
          const s = slotData[si];
          const useShown = s.shownItem === null || (ownedMap.get(s.shownItem.uid) ?? 0n) > 0n;
          const it = useShown ? s.shownItem : s.equippedItem;
          return it ? it.id : 0;
        }) as [number, number, number, number];
        const items3: [number, number, number] = [4, 5, 6].map((si) => {
          const s = slotData[si];
          const useShown = s.shownItem === null || (ownedMap.get(s.shownItem.uid) ?? 0n) > 0n;
          const it = useShown ? s.shownItem : s.equippedItem;
          return it ? it.id : 0;
        }) as [number, number, number];
        const res = await onSetOutfit(items4, items3);
        if (res) {
          setDraft((prev) => {
            const next = { ...prev };
            for (const ch of ownedChanges) delete next[ch.index];
            return next;
          });
        }
        return;
      }
      for (const ch of ownedChanges) {
        const res = ch.shownItem ? await onEquip(ch.shownItem) : await onUnequip(ch.index);
        if (res === null || res === false) break;
        setDraft((prev) => {
          const next = { ...prev };
          delete next[ch.index];
          return next;
        });
      }
    } finally {
      setApplying(false);
    }
  }

  // Im Rucksack nach angezogen -> Seltenheit -> Slot sortieren
  const sortedBag = [...cosmetics].sort((a, b) => {
    const aOn = slotItem(view.pet.equipped, view.worn, a.item.slot) === a.item.id ? 1 : 0;
    const bOn = slotItem(view.pet.equipped, view.worn, b.item.slot) === b.item.id ? 1 : 0;
    if (aOn !== bOn) return bOn - aOn;
    if (a.item.slot !== b.item.slot) return a.item.slot - b.item.slot;
    return b.item.rarity - a.item.rarity;
  });

  // Kaufbare Shop-Items (keine Box-Only-Items)
  const shopAll = (items ?? []).filter((it) => !it.boxOnly);
  const shopFiltered = slotFilter === "all" ? shopAll : shopAll.filter((it) => it.slot === slotFilter);

  return (
    <div className="stack">
      {/* ==================== TEIL 1: RUCKSACK & SPARSCHWEIN ==================== */}
      <section className="card dossier-card" style={{ "--dossier-tier": "#f6c177" } as React.CSSProperties}>
        <div className="dossier-head">
          <div className="dossier-identity">
            <div className="dossier-avatar bag-header-well">
              <BagPixelIcon kind="backpack" size={38} />
            </div>
            <div className="dossier-title-block">
              <div className="dossier-kicker">PET-INVENTAR (ERC-6551) · GEHÖRT DIREKT DIESEM PET</div>
              <h3 className="dossier-heading">RUCKSACK &amp; SPARSCHWEIN</h3>
              <div className="dossier-pills">
                <span className={`dossier-pill ${totalPieces > 0 ? "tier" : ""}`}>{totalPieces} Teile</span>
                <span className="dossier-pill">{equippedCount} / 7 Angezogen</span>
                <span className="dossier-pill">{trophies.length} Trophäen</span>
              </div>
            </div>
          </div>
          <div className="xs muted bag-transfer-note">
            Beim Verkauf reist der komplette Rucksack automatisch mit.
          </div>
        </div>

        <div className="dossier-sections">
          {/* Sparschwein-Tresor */}
          <div className={`bag-vault ${hasEth ? "has-eth" : ""}`}>
            <div className="bag-vault-left">
              <div className="dossier-icon-well bag-vault-icon">
                <BagPixelIcon kind="piggy" size={34} />
              </div>
              <div className="bag-vault-info">
                <span className="dossier-label">SPARSCHWEIN · GEWONNENES PREISGELD</span>
                <div className="bag-vault-amount">
                  <BagPixelIcon kind="coin" size={16} />
                  <span>{inv ? formatEther(inv.eth) : "…"} ETH</span>
                </div>
              </div>
            </div>

            <div className="bag-vault-actions">
              {isOwner && hasEth ? (
                <button
                  className="btn primary small"
                  disabled={!!tx.pending}
                  onClick={() =>
                    tx.send("Preisgeld ausgezahlt", {
                      address: view.account,
                      abi: accountAbi,
                      functionName: "execute",
                      args: [address, inv!.eth, "0x", 0],
                    })
                  }
                >
                  Auf mein Konto auszahlen
                </button>
              ) : (
                <Link to="/arena" className="btn dossier-img-btn small">
                  In der Arena Preisgeld gewinnen &gt;
                </Link>
              )}
            </div>
          </div>

          {/* Kleidung & Accessoires — Interaktive RPG Pet-Ankleide */}
          <div className="dossier-group">
            <div className="dossier-group-head">
              <span className="dossier-group-title">
                <BagPixelIcon kind="hat" size={15} /> KLEIDUNG &amp; ACCESSOIRES
              </span>
              <span className="dossier-group-rule" aria-hidden="true" />
              <span className={`dossier-equip-count ${totalPieces > 0 ? "has-gear" : ""}`}>
                {equippedCount}/7 <span className="dossier-equip-word">BESETZT</span> · {totalPieces}{" "}
                <span className="dossier-equip-word">TEILE</span>
              </span>
            </div>

            {cosmetics.length === 0 ? (
              <div className="bag-empty-panel">
                <div className="bag-empty-slots" aria-label="7 kombinierbare Ausrüstungs-Slots">
                  {SLOTS.map((s, si) => (
                    <div key={s.name} className="bag-mini-slot" title={`Slot: ${s.name}`}>
                      <div className="bag-mini-slot-well">
                        <AsciiPixelSvg
                          rows={EMPTY_SLOT_SPRITES[si] ?? EMPTY_SLOT_SPRITES[0]}
                          palette={{ "#": "#1b1630", X: "#4b4278", Y: "#2f2950" }}
                          size={22}
                        />
                      </div>
                      <span>{s.name}</span>
                    </div>
                  ))}
                </div>
                <div className="bag-empty-copy">
                  <strong className="pixel-font small" style={{ color: "var(--accent)" }}>
                    NOCH KEINE OUTFITS IM RUCKSACK
                  </strong>
                  <p className="xs muted mb-0">
                    Dein Pet kann bis zu <strong>7 Teile gleichzeitig</strong> tragen (je eins pro Slot oben) – sie
                    erscheinen sofort im Pixel-Bild!
                  </p>
                </div>
                <div className="row wrap" style={{ justifyContent: "center" }}>
                  <a href="#pet-shop" className="btn primary small">
                    ▼ Im Kleider-Shop stöbern
                  </a>
                  <Link to={`/boxen?pet=${view.id.toString()}`} className="btn dossier-img-btn small">
                    Zu den Geschenkboxen
                  </Link>
                </div>
              </div>
            ) : (
              <div className="stack">
                <div className="row between wrap" style={{ gap: 8 }}>
                  <p className="xs muted mb-0">
                    {isOwner ? (
                      <>
                        Tippe auf ein Körperteil oder einen Slot zum <strong>kostenlosen Anprobieren</strong> – erst beim
                        Klick auf <strong>„Outfit anziehen“</strong> öffnet sich MetaMask!
                      </>
                    ) : (
                      <>
                        Aktuelles Outfit &amp; Rucksack von <strong>{view.name}</strong> (Nur-Lesen-Ansicht – unten im
                        Geschenk-Shop kannst du Accessoires verschenken).
                      </>
                    )}
                  </p>
                  <button
                    type="button"
                    className={`chip small ${activeSlot === "all" ? "active" : ""}`}
                    onClick={() => setActiveSlot((s) => (s === "all" ? null : "all"))}
                  >
                    {activeSlot === "all" ? "Alle Teile zuklappen" : `Alle ${cosmetics.length} Teile anzeigen`}
                  </button>
                </div>

                {/* Interaktive Paper-Doll Ankleide mit Live-Vorschau */}
                <div id="pet-paperdoll" className="paperdoll-wrap">
                  <div className="paperdoll-col left">
                    {[0, 1, 2].map((si) => {
                      const sd = slotData[si];
                      const sel = activeSlot === si;
                      const avail = !sd.shownItem && sd.owned.length > 0;
                      return (
                        <button
                          key={si}
                          type="button"
                          className={`pd-slot ${sd.changed ? "preview" : sd.shownItem ? "filled" : "empty"} ${avail ? "avail" : ""} ${sel ? "active" : ""}`}
                          onClick={() => setActiveSlot((cur) => (cur === si ? null : si))}
                        >
                          <div className="pd-slot-ico">
                            {sd.shownItem ? (
                              <ItemSprite item={sd.shownItem} size={34} />
                            ) : (
                              <AsciiPixelSvg
                                rows={EMPTY_SLOT_SPRITES[si] ?? EMPTY_SLOT_SPRITES[0]}
                                palette={{ "#": "#1b1630", X: avail ? "#fbbf24" : "#4b4278", Y: "#2f2950" }}
                                size={24}
                              />
                            )}
                          </div>
                          <div className="pd-slot-info">
                            <span className="pd-slot-label">
                              {sd.name}
                              {sd.changed ? " · VORSCHAU" : ""}
                            </span>
                            <strong className="pd-slot-val">
                              {sd.shownItem
                                ? sd.shownItem.name
                                : sd.changed
                                  ? "Ausziehen"
                                  : avail
                                    ? `Frei · ${sd.owned.length} verfügbar`
                                    : "Frei"}
                            </strong>
                          </div>
                          {sd.owned.length > 0 && <span className="pd-slot-count">{sd.owned.length}</span>}
                        </button>
                      );
                    })}
                  </div>

                  {/* Mitte: Klickbares Pet mit Körper-Hotspots + Live-Anprobe */}
                  <div className="paperdoll-center">
                    <div className={`paperdoll-pet-frame ${draftChanges.length > 0 ? "previewing" : ""}`}>
                      <img src={displayedPetImg} alt={view.name} className="paperdoll-pet-img" />
                      {draftChanges.length > 0 && (
                        <span className="pd-preview-badge">{previewBusy ? "LÄDT…" : "VORSCHAU"}</span>
                      )}
                      {[
                        { si: 0, cls: "hs-head" },
                        { si: 1, cls: "hs-face" },
                        { si: 2, cls: "hs-neck" },
                        { si: 3, cls: "hs-back" },
                        { si: 4, cls: "hs-body" },
                        { si: 5, cls: "hs-pin" },
                        { si: 6, cls: "hs-gear" },
                      ].map(({ si, cls }) => {
                        const sd = slotData[si];
                        const sel = activeSlot === si;
                        const avail = !sd.shownItem && sd.owned.length > 0;
                        return (
                          <button
                            key={si}
                            type="button"
                            className={`pd-hotspot ${cls} ${sel ? "active" : ""} ${avail ? "avail" : ""}`}
                            title={`${sd.name}: ${sd.shownItem ? sd.shownItem.name : avail ? `Frei (${sd.owned.length} verfügbar)` : "Frei"}`}
                            aria-label={`Slot ${sd.name} öffnen`}
                            onClick={() => setActiveSlot((cur) => (cur === si ? null : si))}
                          >
                            <span className="pd-hs-tag">{sd.name}</span>
                          </button>
                        );
                      })}
                    </div>
                    {/* Slot 6: Ausrüstung direkt unter dem Pet */}
                    {(() => {
                      const sd = slotData[6];
                      const sel = activeSlot === 6;
                      const avail = !sd.shownItem && sd.owned.length > 0;
                      return (
                        <button
                          type="button"
                          className={`pd-slot pd-slot-bottom ${sd.changed ? "preview" : sd.shownItem ? "filled" : "empty"} ${avail ? "avail" : ""} ${sel ? "active" : ""}`}
                          onClick={() => setActiveSlot((cur) => (cur === 6 ? null : 6))}
                        >
                          <div className="pd-slot-ico">
                            {sd.shownItem ? (
                              <ItemSprite item={sd.shownItem} size={34} />
                            ) : (
                              <AsciiPixelSvg
                                rows={EMPTY_SLOT_SPRITES[6]}
                                palette={{ "#": "#1b1630", X: avail ? "#fbbf24" : "#4b4278", Y: "#2f2950" }}
                                size={24}
                              />
                            )}
                          </div>
                          <div className="pd-slot-info">
                            <span className="pd-slot-label">
                              {sd.name}
                              {sd.changed ? " · VORSCHAU" : ""}
                            </span>
                            <strong className="pd-slot-val">
                              {sd.shownItem
                                ? sd.shownItem.name
                                : sd.changed
                                  ? "Ausziehen"
                                  : avail
                                    ? `Frei · ${sd.owned.length} verfügbar`
                                    : "Frei"}
                            </strong>
                          </div>
                          {sd.owned.length > 0 && <span className="pd-slot-count">{sd.owned.length}</span>}
                        </button>
                      );
                    })()}
                  </div>

                  <div className="paperdoll-col right">
                    {[3, 4, 5].map((si) => {
                      const sd = slotData[si];
                      const sel = activeSlot === si;
                      const avail = !sd.shownItem && sd.owned.length > 0;
                      return (
                        <button
                          key={si}
                          type="button"
                          className={`pd-slot ${sd.changed ? "preview" : sd.shownItem ? "filled" : "empty"} ${avail ? "avail" : ""} ${sel ? "active" : ""}`}
                          onClick={() => setActiveSlot((cur) => (cur === si ? null : si))}
                        >
                          <div className="pd-slot-ico">
                            {sd.shownItem ? (
                              <ItemSprite item={sd.shownItem} size={34} />
                            ) : (
                              <AsciiPixelSvg
                                rows={EMPTY_SLOT_SPRITES[si] ?? EMPTY_SLOT_SPRITES[0]}
                                palette={{ "#": "#1b1630", X: avail ? "#fbbf24" : "#4b4278", Y: "#2f2950" }}
                                size={24}
                              />
                            )}
                          </div>
                          <div className="pd-slot-info">
                            <span className="pd-slot-label">
                              {sd.name}
                              {sd.changed ? " · VORSCHAU" : ""}
                            </span>
                            <strong className="pd-slot-val">
                              {sd.shownItem
                                ? sd.shownItem.name
                                : sd.changed
                                  ? "Ausziehen"
                                  : avail
                                    ? `Frei · ${sd.owned.length} verfügbar`
                                    : "Frei"}
                            </strong>
                          </div>
                          {sd.owned.length > 0 && <span className="pd-slot-count">{sd.owned.length}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Umkleide-Bestaetigungsleiste: erst hier oeffnet sich MetaMask! */}
                {draftChanges.length > 0 && (
                  <div className="pd-draft-bar">
                    <div className="stack-sm grow">
                      <div className="row wrap" style={{ gap: 6 }}>
                        <strong className="pixel-font xs" style={{ color: "#fbbf24" }}>
                          UMKLEIDE-VORSCHAU ({draftChanges.length} {draftChanges.length === 1 ? "Änderung" : "Änderungen"})
                        </strong>
                        {draftChanges.map((ch) => (
                          <span key={ch.index} className="badge gold">
                            {ch.name}: {ch.shownItem ? ch.shownItem.name : "Ausziehen"}
                          </span>
                        ))}
                      </div>
                      {shopTryOns.length > 0 && (
                        <div className="xs muted">
                          Nur im Shop anprobiert:{" "}
                          <strong>{shopTryOns.map((s) => s.shownItem?.name).join(", ")}</strong> – kaufe es unten im Shop,
                          um es dauerhaft anzuziehen!
                        </div>
                      )}
                    </div>
                    <div className="row wrap" style={{ gap: 8 }}>
                      {isOwner && !view.egg && !view.dead && ownedChanges.length > 0 && (
                        <button
                          type="button"
                          className="btn primary small"
                          disabled={!!tx.pending || applying}
                          onClick={applyDraft}
                        >
                          {applying ? "Wird angezogen…" : "Outfit anziehen (1 Tx)"}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn ghost small"
                        disabled={applying}
                        onClick={() => setDraft({})}
                      >
                        Zurücksetzen
                      </button>
                    </div>
                  </div>
                )}

                {/* Geöffnete Slot-Schublade ODER Alle-Teile-Ansicht */}
                {typeof activeSlot === "number" && (() => {
                  const sd = slotData[activeSlot];
                  const canTry = isOwner && !view.egg && !view.dead;
                  return (
                    <div className="pd-drawer stack-sm">
                      <div className="row between wrap" style={{ gap: 8 }}>
                        <div className="row wrap" style={{ gap: 8 }}>
                          <strong className="pixel-font small" style={{ color: "var(--accent)" }}>
                            SLOT: {sd.name.toUpperCase()}
                          </strong>
                          <span className={`badge ${sd.changed ? "gold" : sd.shownItem ? "ok" : ""}`}>
                            {sd.changed
                              ? `Vorschau: ${sd.shownItem ? sd.shownItem.name : "Ausziehen"}`
                              : sd.shownItem
                                ? `Angezogen: ${sd.shownItem.name}`
                                : "Aktuell frei"}
                          </span>
                        </div>
                        <div className="row" style={{ gap: 6 }}>
                          {sd.shownItem && canTry && (
                            <button
                              type="button"
                              className="btn ghost small"
                              onClick={() => tryUnequipSlot(sd.index)}
                            >
                              Ausziehen (Vorschau)
                            </button>
                          )}
                          <button type="button" className="btn ghost small" onClick={() => setActiveSlot(null)}>
                            ✕
                          </button>
                        </div>
                      </div>

                      {sd.owned.length === 0 ? (
                        <div className="row between wrap" style={{ gap: 10 }}>
                          <span className="xs muted">
                            Du besitzt noch kein Accessoire für <strong>{sd.name}</strong>.
                          </span>
                          <div className="row wrap" style={{ gap: 8 }}>
                            <a
                              href="#pet-shop"
                              className="btn primary small"
                              onClick={() => setSlotFilter(sd.index)}
                            >
                              Im Shop für {sd.name} stöbern ▼
                            </a>
                            <Link to={`/boxen?pet=${view.id.toString()}`} className="btn ghost small">
                              Geschenkboxen
                            </Link>
                          </div>
                        </div>
                      ) : (
                        <div className="bag-inv-grid">
                          {sd.owned.map(({ item, amount }) => {
                            const onChain = sd.equippedId === item.id;
                            const inPreview = sd.changed && sd.shownItem?.uid === item.uid;
                            const rar = RARITY[item.rarity] ?? RARITY[0];
                            return (
                              <button
                                key={item.uid}
                                type="button"
                                className={`bag-item-card ${inPreview ? "preview" : onChain && !sd.changed ? "equipped" : ""} rarity-${item.rarity}`}
                                style={{ "--item-rar": rar.color } as React.CSSProperties}
                                disabled={!canTry}
                                onClick={() => toggleTryOn(item)}
                              >
                                <div className="bag-item-top">
                                  <span className="bag-slot-tag">{sd.name}</span>
                                  <span className="bag-qty-tag">×{amount.toString()}</span>
                                </div>
                                <div className="bag-item-stage">
                                  <ItemSprite item={item} size={44} />
                                </div>
                                <strong className="bag-item-name">{item.name}</strong>
                                <span className="bag-item-rar" style={{ color: rar.color }}>
                                  {rar.name}
                                </span>
                                <span className={`bag-item-cta ${inPreview ? "preview" : onChain && !sd.changed ? "on" : !sd.shownItem ? "free" : ""}`}>
                                  {inPreview
                                    ? "★ ANPROBIERT"
                                    : onChain && !sd.changed
                                      ? "✓ ANGEZOGEN"
                                      : "▶ ANPROBIEREN"}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {activeSlot === "all" && (
                  <div className="bag-inv-grid">
                    {sortedBag.map(({ item, amount }) => {
                      const sd = slotData[item.slot];
                      const onChain = sd.equippedId === item.id;
                      const inPreview = sd.changed && sd.shownItem?.uid === item.uid;
                      const rar = RARITY[item.rarity] ?? RARITY[0];
                      const slotMeta = SLOTS[item.slot];
                      const canTry = isOwner && !view.egg && !view.dead;
                      return (
                        <button
                          key={item.uid}
                          type="button"
                          className={`bag-item-card ${inPreview ? "preview" : onChain && !sd.changed ? "equipped" : ""} rarity-${item.rarity}`}
                          style={{ "--item-rar": rar.color } as React.CSSProperties}
                          disabled={!canTry}
                          onClick={() => toggleTryOn(item)}
                        >
                          <div className="bag-item-top">
                            <span className="bag-slot-tag">{slotMeta?.name ?? "Item"}</span>
                            <span className="bag-qty-tag">×{amount.toString()}</span>
                          </div>
                          <div className="bag-item-stage">
                            <ItemSprite item={item} size={44} />
                          </div>
                          <strong className="bag-item-name">{item.name}</strong>
                          <span className="bag-item-rar" style={{ color: rar.color }}>
                            {rar.name}
                          </span>
                          <span className={`bag-item-cta ${inPreview ? "preview" : onChain && !sd.changed ? "on" : !sd.shownItem ? "free" : ""}`}>
                            {inPreview
                              ? "★ ANPROBIERT"
                              : onChain && !sd.changed
                                ? "✓ ANGEZOGEN"
                                : "▶ ANPROBIEREN"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Gewonnene Trophaeen */}
          <div className="dossier-group">
            <div className="dossier-group-head">
              <span className="dossier-group-title">
                <BagPixelIcon kind="trophy" size={15} /> GEWONNENE TROPHÄEN
              </span>
              <span className="dossier-group-rule" aria-hidden="true" />
              <span className={`dossier-equip-count ${trophies.length > 0 ? "has-gear" : ""}`}>
                {trophies.length} {trophies.length === 1 ? "SIEG" : "SIEGE"}
              </span>
            </div>

            {trophies.length === 0 ? (
              <div className="bag-trophy-empty">
                <div className="dossier-icon-well bag-trophy-well">
                  <BagPixelIcon kind="trophy" size={30} />
                </div>
                <div className="grow" style={{ minWidth: 190 }}>
                  <strong className="pixel-font xs" style={{ color: "var(--text)", display: "block" }}>
                    VITRINE NOCH LEER
                  </strong>
                  <span className="xs muted">
                    Noch keine Turniersiege – gewinne in der Arena echte On-Chain-Siegerurkunden!
                  </span>
                </div>
                <Link to="/arena" className="btn dossier-img-btn small">
                  Zur Arena &gt;
                </Link>
              </div>
            ) : (
              <div className="stack-sm">
                {trophies.some((t) => t.image) && (
                  <div className="certificates">
                    {trophies
                      .filter((t) => t.image)
                      .map((t) => {
                        const src = certificateWithName(t.image!, view.id, view.name, t.id);
                        const alt = `Siegerurkunde Nr. ${t.id} von ${view.name}`;
                        return (
                          <button
                            key={t.id.toString()}
                            className="certificate-btn"
                            onClick={() => setZoom({ src, alt })}
                            title="Urkunde gross ansehen"
                          >
                            <img className="certificate" src={src} alt={alt} />
                          </button>
                        );
                      })}
                  </div>
                )}
                {zoom && <ImageViewer src={zoom.src} alt={zoom.alt} onClose={() => setZoom(null)} />}
                <ul className="trophies mb-0">
                  {trophies.map((t) => (
                    <li key={t.id.toString()} className="trophy-item small">
                      <span className="row" style={{ gap: 8 }}>
                        <BagPixelIcon kind="trophy" size={18} />
                        <span>
                          <strong>Urkunde Nr. {t.id.toString()}</strong> · Zone <code>{zoneString(t.zone)}</code>
                        </span>
                      </span>
                      <span className="xs muted">
                        {t.entrants} Teilnehmer · {new Date(Number(t.timestamp) * 1000).toLocaleDateString("de-CH")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ==================== TEIL 2: KLEIDER-SHOP (PIXEL-BOUTIQUE) ==================== */}
      <section id="pet-shop" className="card dossier-card" style={{ "--dossier-tier": "#7fd4e6" } as React.CSSProperties}>
        <div className="dossier-head">
          <div className="dossier-identity">
            <div className="dossier-avatar bag-header-well">
              <BagPixelIcon kind="shop" size={40} />
            </div>
            <div className="dossier-title-block">
              <div className="dossier-kicker">
                {isOwner
                  ? "ON-CHAIN PIXEL-BOUTIQUE · NUR FÜRS AUSSEHEN (KEIN PAY-TO-WIN)"
                  : `GESCHENK AN EIN FREMDES PET · DU ZAHLST MIT DEINER WALLET`}
              </div>
              <h3 className="dossier-heading">
                {isOwner ? `KLEIDER-SHOP FÜR ${view.name}` : `GESCHENK-SHOP FÜR ${view.name}`}
              </h3>
              <div className="dossier-pills">
                <span className="dossier-pill tier">{shopAll.length} Artikel</span>
                <span className="dossier-pill">
                  {isOwner ? "Direkt in den Pet-Rucksack" : `Landet als Geschenk im Rucksack von ${view.name}`}
                </span>
              </div>
            </div>
          </div>

          <Link to={`/boxen?pet=${view.id.toString()}`} className="shop-lootbox-banner">
            <BagPixelIcon kind="giftbox" size={28} />
            <div>
              <strong className="pixel-font xs" style={{ color: "#ffc83d", display: "block" }}>
                EPIC &amp; LEGENDARY
              </strong>
              <span className="xs" style={{ color: "#e5d4ff" }}>
                Nur in Geschenkboxen &gt;
              </span>
            </div>
          </Link>
        </div>

        {/* Pixel-Slot-Filterleiste */}
        <div className="shop-filter-bar" role="tablist" aria-label="Kleider-Shop nach Slot filtern">
          <button
            type="button"
            className={`shop-filter-btn ${slotFilter === "all" ? "active" : ""}`}
            onClick={() => setSlotFilter("all")}
          >
            <span>✦ ALLE</span>
            <span className="shop-filter-cnt">{shopAll.length}</span>
          </button>
          {SLOTS.map((s, si) => {
            const cnt = shopAll.filter((it) => it.slot === si).length;
            if (cnt === 0) return null;
            return (
              <button
                key={s.name}
                type="button"
                className={`shop-filter-btn ${slotFilter === si ? "active" : ""}`}
                onClick={() => setSlotFilter(si)}
              >
                <AsciiPixelSvg
                  rows={EMPTY_SLOT_SPRITES[si] ?? EMPTY_SLOT_SPRITES[0]}
                  palette={{
                    "#": "#181224",
                    X: slotFilter === si ? "#151226" : "#9c95c9",
                    Y: slotFilter === si ? "#3b2f16" : "#5e568c",
                  }}
                  size={15}
                />
                <span>{s.name}</span>
                <span className="shop-filter-cnt">{cnt}</span>
              </button>
            );
          })}
        </div>

        {/* Pixel-Shop-Kacheln */}
        <div className="pixel-shop-grid">
          {shopFiltered.map((it) => {
            const left = it.maxSupply - it.minted;
            const soldOut = left <= 0n;
            const rar = RARITY[it.rarity] ?? RARITY[0];
            const owned = ownedMap.get(it.uid) ?? 0n;
            const pctLeft =
              it.maxSupply > 0n ? Math.max(0, Math.min(100, Math.round((Number(left) / Number(it.maxSupply)) * 100))) : 0;

            return (
              <div
                key={it.uid}
                className={`pixel-shop-card rarity-${it.rarity} ${soldOut ? "sold-out" : ""}`}
                style={{ "--item-rar": rar.color } as React.CSSProperties}
              >
                <div className="pixel-shop-top">
                  <span className="bag-slot-tag">{SLOTS[it.slot]?.name ?? "Slot"}</span>
                  {owned > 0n ? (
                    <span className="shop-owned-tag" title="Bereits im Rucksack dieses Pets">
                      ✓ ×{owned.toString()}
                    </span>
                  ) : (
                    <span className="pixel-shop-rar" style={{ color: rar.color }}>
                      {rar.name}
                    </span>
                  )}
                </div>

                <div className="pixel-shop-pedestal">
                  <ItemSprite item={it} size={48} />
                </div>

                <div className="pixel-shop-info">
                  <strong className="pixel-shop-name">{it.name}</strong>
                  {owned > 0n && (
                    <span className="pixel-shop-rar" style={{ color: rar.color }}>
                      {rar.name}
                    </span>
                  )}
                  <div className="pixel-stock">
                    <div className="pixel-stock-bar">
                      <div
                        style={{
                          width: `${pctLeft}%`,
                          backgroundColor: soldOut ? "var(--danger)" : pctLeft <= 20 ? "var(--accent)" : "var(--accent2)",
                        }}
                      />
                    </div>
                    <span className="pixel-stock-txt">
                      {soldOut ? "0 übrig" : `${left.toString()} / ${it.maxSupply.toString()} frei`}
                    </span>
                  </div>
                </div>

                {isOwner && !view.egg && !view.dead && cosmetics.length > 0 && (
                  <button
                    type="button"
                    className="btn ghost small full"
                    style={{ marginBottom: 6 }}
                    onClick={() => {
                      toggleTryOn(it);
                      document.getElementById("pet-paperdoll")?.scrollIntoView({ behavior: "smooth", block: "center" });
                    }}
                  >
                    {slotData[it.slot]?.shownItem?.uid === it.uid && slotData[it.slot]?.changed
                      ? "★ Wird anprobiert"
                      : "Anprobieren"}
                  </button>
                )}

                <button
                  type="button"
                  className={`btn small full pixel-buy-btn ${soldOut ? "" : "can-buy"}`}
                  disabled={!!tx.pending || soldOut}
                  onClick={async () => {
                    const done = await tx.send(
                      isOwner ? `${it.name} gekauft` : `${it.name} an ${view.name} verschenkt!`,
                      {
                        ...itemContract(c, it),
                        functionName: "buy",
                        args: [BigInt(it.id), 1n, view.account],
                        value: it.price,
                      },
                    );
                    if (done && !isOwner) {
                      fetch(`${API_BASE}/api/duel`, {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({
                          op: "gift-notify",
                          targetAddress: view.owner,
                          petName: view.name,
                          itemName: it.name,
                          fromAddress: address ?? "",
                        }),
                      }).catch(() => {});
                    }
                  }}
                >
                  {soldOut ? (
                    "AUSVERKAUFT"
                  ) : (
                    <>
                      <span>{isOwner ? "KAUFEN" : "VERSCHENKEN"}</span>
                      <span className="pixel-buy-price">{formatEther(it.price)} ETH</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

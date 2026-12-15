import { useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useContracts } from "../contracts";
import { fusePreview } from "../gamemath";
import { wardrobeItemsTransfer, loadPet, useChainQuery, useInventory, useMyPets, useTx } from "../hooks";
import { Modal, NftCard, StatBars, StatusBanner, TxStatus } from "../components/common";

const MIN_LEVEL = 5;
const TIER_RANK: Record<string, number> = { Common: 0, Rare: 1, Epic: 2, Legendary: 3 };

export default function Fusion() {
  const { isConnected } = useAccount();
  const c = useContracts();
  const pc = usePublicClient();
  const { data: ids } = useMyPets();
  const { data: views } = useChainQuery(
    ["fusionViews", ids?.join(",")],
    async (pc, c) => (await Promise.all(ids!.map((id) => loadPet(pc, c, id)))).filter((v) => v !== null),
    !!ids,
  );
  const [keepId, setKeepId] = useState<string>("");
  const [burnId, setBurnId] = useState<string>("");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overSlot, setOverSlot] = useState<"keep" | "burn" | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const tx = useTx();

  if (!isConnected) {
    return <StatusBanner kind="info">🦊 Verbinde zuerst deine Wallet, um deine Pets zu verschmelzen.</StatusBanner>;
  }

  const eligible = views?.filter((v) => Number(v.pet.level) >= MIN_LEVEL) ?? [];
  const tooLow = views?.filter((v) => Number(v.pet.level) < MIN_LEVEL) ?? [];
  const keep = eligible.find((v) => v.id.toString() === keepId);
  const burn = eligible.find((v) => v.id.toString() === burnId);
  const { data: burnInv } = useInventory(burn?.account);

  const preview =
    keep && burn && keep.id !== burn.id
      ? fusePreview(
          {
            ...keep.pet,
            level: Number(keep.pet.level),
            xp: Number(keep.pet.xp),
            fusionCount: Number(keep.pet.fusionCount),
            stats: keep.pet.stats.map(Number),
          },
          {
            ...burn.pet,
            level: Number(burn.pet.level),
            xp: Number(burn.pet.xp),
            fusionCount: Number(burn.pet.fusionCount),
            stats: burn.pet.stats.map(Number),
          },
        )
      : null;

  function assignSlot(slot: "keep" | "burn", idStr: string) {
    if (!idStr) return;
    if (slot === "keep") {
      if (burnId === idStr) setBurnId(keepId); // tauschen, wenn es im anderen Slot war
      setKeepId(idStr);
    } else {
      if (keepId === idStr) setKeepId(burnId);
      setBurnId(idStr);
    }
  }

  function pickPet(idStr: string) {
    if (keepId === idStr) return setKeepId("");
    if (burnId === idStr) return setBurnId("");
    if (!keepId) return setKeepId(idStr);
    if (!burnId) return setBurnId(idStr);
    setBurnId(idStr);
  }

  function swap() {
    setKeepId(burnId);
    setBurnId(keepId);
  }

  function onDragStart(e: React.DragEvent, idStr: string) {
    e.dataTransfer.setData("text/plain", idStr);
    e.dataTransfer.effectAllowed = "move";
    setDraggingId(idStr);
  }

  function onDragEnd() {
    setDraggingId(null);
    setOverSlot(null);
  }

  function onDropSlot(e: React.DragEvent, slot: "keep" | "burn") {
    e.preventDefault();
    const idStr = e.dataTransfer.getData("text/plain") || draggingId || "";
    assignSlot(slot, idStr);
    setDraggingId(null);
    setOverSlot(null);
  }

  async function doFuse() {
    if (!keep || !burn || !c || !pc) return;
    setConfirmOpen(false);
    // Kleiderschrank-Items nimmt fuse() nicht mit (PetNFT kennt nur den ersten Cosmetics-Contract) -> vorher umziehen
    const move = await wardrobeItemsTransfer(pc, c, burn.account, keep.account);
    if (move && !(await tx.send("Kleiderschrank-Teile ins behaltene Pet verschoben", move))) return;
    const ok = await tx.send(`${keep.name} & ${burn.name} verschmolzen!`, {
      ...c.PetNFT,
      functionName: "fuse",
      args: [keep.id, burn.id],
    });
    if (ok) setBurnId("");
  }

  return (
    <>
      <h2>🧬 Fusion (2 Pets → 1 stärkeres Pet)</h2>
      <p className="muted small">
        Ziehe zwei Pets ab <strong>Level {MIN_LEVEL}</strong> oben in die beiden Felder (oder tippe sie an). Chance auf
        seltene <strong>Mischlinge</strong> – Kleidung, Trophäen & Preisgeld werden automatisch übernommen!
      </p>

      <TxStatus {...tx} />

      {eligible.length < 2 && (
        <StatusBanner kind="warn">
          <strong>Noch nicht genug Pets bereit:</strong> Du brauchst mindestens <strong>2 Pets ab Level {MIN_LEVEL}</strong>{" "}
          (aktuell bereit: {eligible.length}).
          {tooLow.length > 0 && ` Pflege oder spiele Minispiele, um deine anderen ${tooLow.length} Pets hochzuleveln!`}
        </StatusBanner>
      )}

      {/* Visuelle 2-Slot-Dropzonen */}
      <div className="fusion-slots">
        <div
          className={`fusion-slot ${keep ? "filled" : ""} ${overSlot === "keep" ? "drag-over" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (overSlot !== "keep") setOverSlot("keep");
          }}
          onDragLeave={() => setOverSlot((s) => (s === "keep" ? null : s))}
          onDrop={(e) => onDropSlot(e, "keep")}
        >
          <div className="pixel-font xs" style={{ color: "var(--accent)" }}>
            1. Bleibt bestehen ⭐
          </div>
          {keep ? (
            <div
              className="row between drag-pet"
              draggable
              onDragStart={(e) => onDragStart(e, keep.id.toString())}
              onDragEnd={onDragEnd}
            >
              <div className="row">
                <img
                  src={keep.image}
                  alt={keep.name}
                  width={56}
                  height={56}
                  className="pixel"
                  style={{ borderRadius: 6, border: "2px solid var(--accent)" }}
                />
                <div>
                  <strong className="nft-name">{keep.name}</strong>
                  <div className="row xs muted mt-1">
                    <span className={`lv tier-${String(keep.attrs.Seltenheit ?? "Common").toLowerCase()}`}>
                      Lv {Number(keep.pet.level)}
                    </span>
                    <span>{String(keep.attrs.Seltenheit)}</span>
                  </div>
                </div>
              </div>
              <button className="btn ghost small" onClick={() => setKeepId("")} title="Entfernen">
                ✕
              </button>
            </div>
          ) : (
            <div className="small muted">
              {overSlot === "keep" ? "✨ Hier loslassen!" : "👉 Pet hier hineinziehen oder unten anklicken"}
            </div>
          )}
        </div>

        <div className="stack-sm" style={{ alignItems: "center" }}>
          <span className="big">+</span>
          {keep && burn && (
            <button type="button" className="btn ghost small" onClick={swap} title="Rollen tauschen">
              ⇄ Tauschen
            </button>
          )}
        </div>

        <div
          className={`fusion-slot burn ${burn ? "filled" : ""} ${overSlot === "burn" ? "drag-over" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (overSlot !== "burn") setOverSlot("burn");
          }}
          onDragLeave={() => setOverSlot((s) => (s === "burn" ? null : s))}
          onDrop={(e) => onDropSlot(e, "burn")}
        >
          <div className="pixel-font xs" style={{ color: "var(--danger)" }}>
            2. Verschmilzt hinein 🔥
          </div>
          {burn ? (
            <div
              className="row between drag-pet"
              draggable
              onDragStart={(e) => onDragStart(e, burn.id.toString())}
              onDragEnd={onDragEnd}
            >
              <div className="row">
                <img
                  src={burn.image}
                  alt={burn.name}
                  width={56}
                  height={56}
                  className="pixel"
                  style={{ borderRadius: 6, border: "2px solid var(--danger)" }}
                />
                <div>
                  <strong className="nft-name">{burn.name}</strong>
                  <div className="xs warn-text">Verschwindet dauerhaft</div>
                </div>
              </div>
              <button className="btn ghost small" onClick={() => setBurnId("")} title="Entfernen">
                ✕
              </button>
            </div>
          ) : (
            <div className="small muted">
              {overSlot === "burn" ? "🔥 Hier loslassen!" : "👉 Zweites Pet hier hineinziehen oder unten anklicken"}
            </div>
          )}
        </div>
      </div>

      {/* Ziehbare & anklickbare Pet-Auswahl */}
      {eligible.length > 0 && (
        <section className="card">
          <div className="row between wrap" style={{ marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>Deine bereiten Pets (ab Level {MIN_LEVEL})</h3>
            <span className="xs muted">✋ Ziehen oder antippen</span>
          </div>
          <div className="pet-picker">
            {eligible.map((v) => {
              const idStr = v.id.toString();
              const isKeep = keepId === idStr;
              const isBurn = burnId === idStr;
              const tierCls = `tier-${String(v.attrs.Seltenheit ?? "Common").toLowerCase()}`;
              return (
                <button
                  key={idStr}
                  type="button"
                  draggable
                  onDragStart={(e) => onDragStart(e, idStr)}
                  onDragEnd={onDragEnd}
                  onClick={() => pickPet(idStr)}
                  className={`pet-mini drag-pet ${isKeep ? "selected" : isBurn ? "selected-danger" : ""} ${draggingId === idStr ? "dragging" : ""}`}
                >
                  <img src={v.image} alt={v.name} style={{ width: 54, height: 54 }} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row between" style={{ gap: 6 }}>
                      <strong className="nft-name">{v.name}</strong>
                      <span className={`lv ${tierCls}`}>Lv {Number(v.pet.level)}</span>
                    </div>
                    <div className="xs muted" style={{ marginTop: 2 }}>
                      {String(v.attrs.Seltenheit)} · {String(v.attrs.Stufe)}
                    </div>
                    <div className="xs" style={{ color: isBurn ? "var(--danger)" : "var(--accent2)", marginTop: 2 }}>
                      {isKeep ? "⭐ In Slot 1" : isBurn ? "🔥 In Slot 2" : "✋ Ziehen oder klicken"}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Ergebnis-Vorschau */}
      {preview && keep && burn && (
        <section className="card highlight stack">
          <h3 style={{ margin: 0 }}>✨ Vorschau des Ergebnisses</h3>
          <div className="row fusionrow">
            <NftCard view={keep} size="sm" link={false} />
            <span className="big">+</span>
            <NftCard view={burn} size="sm" link={false} />
            <span className="big">→</span>
            <div className="card subtle mb-0">
              <strong className="pixel-font small">{keep.name} (verstärkt)</strong>
              <div className="small mt-1">
                Level {Number(keep.pet.level)} → <strong className="up">Level {preview.level}</strong> ({preview.xp} XP)
              </div>
              <div className="xs muted">Fusion Nr. {preview.fusionCount}</div>
            </div>
          </div>

          <StatBars stats={preview.stats} compare={keep.pet.stats.map(Number)} />

          <div className="card subtle mb-0 stack-sm small">
            <div>
              🧬 <strong>Gen-Mischung &amp; Seltenheit:</strong> Aussehen, Ohren, Schwanz, Farbe &amp; Muster werden
              50/50 aus beiden Eltern neu gemischt (inkl. kleiner Mutations-Chance). Die Seltenheit wird danach aus den
              neuen Traits berechnet – sie kann steigen oder auch sinken. Die Fellzeichnung (Flecken, Streifen,
              Abzeichen) behält das Pet, das bleibt.
            </div>
            {burnInv && (
              <div>
                🎒 <strong>Wird automatisch aus {burn.name} gerettet:</strong>{" "}
                <strong>{burnInv.cosmetics.reduce((a, x) => a + Number(x.amount), 0)}</strong> Kleidungsteile ·{" "}
                <strong>{burnInv.trophies.length}</strong> Trophäen ·{" "}
                <strong>{(Number(burnInv.eth) / 1e18).toFixed(4)} ETH</strong>
              </div>
            )}
          </div>

          {(TIER_RANK[String(keep.attrs.Seltenheit ?? "Common")] ?? 0) >
            (TIER_RANK[String(burn.attrs.Seltenheit ?? "Common")] ?? 0) && (
            <StatusBanner kind="warn">
              <strong>⚠️ Seltenheits-Risiko:</strong> <strong>{keep.name}</strong> ({String(keep.attrs.Seltenheit)}) ist
              seltener als <strong>{burn.name}</strong> ({String(burn.attrs.Seltenheit)}). Durch die 50/50-Gen-Mischung
              kann die Seltenheit von {keep.name} nach der Fusion sinken – Stats &amp; XP steigen aber trotzdem.
            </StatusBanner>
          )}

          <button className="btn danger full" disabled={!!tx.pending || !c} onClick={() => setConfirmOpen(true)}>
            🔥 Jetzt unwiderruflich verschmelzen
          </button>
        </section>
      )}

      <Modal open={confirmOpen} title="🔥 Fusion bestätigen" onClose={() => setConfirmOpen(false)}>
        {keep && burn && (
          <div className="stack">
            <StatusBanner kind="warn">
              <strong>Achtung – nicht rückgängig machbar:</strong> <strong>{burn.name}</strong> verschmilzt dauerhaft in{" "}
              <strong>{keep.name}</strong> und existiert danach nicht mehr einzeln.
            </StatusBanner>
            {(TIER_RANK[String(keep.attrs.Seltenheit ?? "Common")] ?? 0) >
              (TIER_RANK[String(burn.attrs.Seltenheit ?? "Common")] ?? 0) && (
              <p className="small warn-text mb-0">
                ⚠️ Hinweis: Da <strong>{keep.name}</strong> ({String(keep.attrs.Seltenheit)}) seltener ist als{" "}
                <strong>{burn.name}</strong> ({String(burn.attrs.Seltenheit)}), kann die Seltenheit durch die
                Gen-Mischung sinken.
              </p>
            )}
            <p className="small mb-0">
              Alle Accessoires, Trophäen und Preisgelder aus {burn.name} ziehen automatisch in {keep.name} um.
            </p>
            <div className="row wrap">
              <button className="btn danger grow" disabled={!!tx.pending} onClick={doFuse}>
                Ja, jetzt verschmelzen
              </button>
              <button className="btn ghost" onClick={() => setConfirmOpen(false)}>
                Abbrechen
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAccount } from "wagmi";
import { formatEther, type Address } from "viem";
import { ITEM_EMOJI, ZERO, useContracts } from "../contracts";
import { loadInventory, loadPet, useChainQuery, useShopItems, useTx } from "../hooks";
import { NftCard, StatusBanner, TxStatus, short } from "../components/common";

type SortMode = "newest" | "priceAsc" | "priceDesc" | "levelDesc";

export default function Market() {
  const { address } = useAccount();
  const c = useContracts();
  const { data: items } = useShopItems();
  const tx = useTx();
  const [sort, setSort] = useState<SortMode>("newest");

  const { data: listings, isLoading } = useChainQuery(
    ["listings", items?.length],
    async (pc, c) => {
      const logs = await pc.getContractEvents({ ...c.Marketplace, eventName: "Listed", fromBlock: 0n });
      const ids = [...new Set(logs.map((l) => (l as unknown as { args: { petId: bigint } }).args.petId))];
      const out = [];
      for (const id of ids) {
        const [seller, price, accountState] = (await pc.readContract({
          ...c.Marketplace,
          functionName: "listings",
          args: [id],
        })) as [Address, bigint, bigint];
        if (seller === ZERO) continue;
        const view = await loadPet(pc, c, id);
        if (!view || view.owner.toLowerCase() !== seller.toLowerCase()) continue;
        const inv = await loadInventory(pc, c, view.account, items!);
        out.push({ view, seller, price, accountState, inv });
      }
      return out;
    },
    !!items,
  );

  const { data: pending } = useChainQuery(
    ["marketPending", address],
    (pc, c) => pc.readContract({ ...c.Marketplace, functionName: "pending", args: [address] }) as Promise<bigint>,
    !!address,
  );

  const sorted = useMemo(() => {
    if (!listings) return [];
    const copy = [...listings];
    if (sort === "priceAsc") copy.sort((a, b) => (a.price < b.price ? -1 : 1));
    else if (sort === "priceDesc") copy.sort((a, b) => (a.price > b.price ? -1 : 1));
    else if (sort === "levelDesc") copy.sort((a, b) => Number(b.view.pet.level) - Number(a.view.pet.level));
    else copy.reverse();
    return copy;
  }, [listings, sort]);

  return (
    <>
      <div className="row between wrap" style={{ marginBottom: 8 }}>
        <div>
          <h2 style={{ marginBottom: 2 }}>🏪 Marktplatz</h2>
          <p className="muted small mb-0">
            Kaufst du ein Pet, bekommst du seinen gesamten Rucksack (Kleidung, Trophäen & Preisgeld) automatisch dazu!
          </p>
        </div>
        {sorted.length > 1 && (
          <div className="row wrap">
            {(
              [
                ["newest", "✨ Neueste"],
                ["priceAsc", "💰 Günstigste"],
                ["priceDesc", "💎 Teuerste"],
                ["levelDesc", "⭐ Höchstes Level"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`chip small ${sort === k ? "active" : ""}`}
                onClick={() => setSort(k)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <TxStatus {...tx} />

      {c && pending !== undefined && pending > 0n && (
        <div className="card ok-card row between wrap">
          <div>
            <strong>💰 Verkaufserlös abholbereit: {formatEther(pending)} ETH</strong>
            <div className="xs muted">Ein Pet von dir wurde verkauft!</div>
          </div>
          <button
            className="btn primary small"
            disabled={!!tx.pending}
            onClick={() => tx.send("Verkaufserlös ausgezahlt", { ...c.Marketplace, functionName: "withdraw" })}
          >
            💸 Jetzt auszahlen
          </button>
        </div>
      )}

      {isLoading && <p className="muted small">Lade Angebote…</p>}

      {!isLoading && sorted.length === 0 && (
        <StatusBanner kind="info">
          Gerade stehen keine Pets zum Verkauf. Du kannst deine eigenen Pets auf ihrer Pet-Seite unter{" "}
          <strong>„🧬 Steckbrief & Verkauf“</strong> anbieten!
        </StatusBanner>
      )}

      <div className="cards">
        {sorted.map(({ view, seller, price, accountState, inv }) => {
          const stale = inv.state !== accountState;
          const mine = seller.toLowerCase() === address?.toLowerCase();
          const statSum = view.pet.stats.reduce((a, s) => a + Number(s), 0);
          return (
            <NftCard key={view.id.toString()} view={view} link={true}>
              <div className="nft-footer">
                <div className="inv-line xs">
                  <span className="badge">💪 Gesamt {statSum}</span>
                  {inv.cosmetics.map((x) => (
                    <span key={x.item.uid} className="badge">
                      {ITEM_EMOJI[x.item.name] ?? "✨"}×{x.amount.toString()}
                    </span>
                  ))}
                  {inv.trophies.length > 0 && <span className="badge gold">🏆×{inv.trophies.length}</span>}
                  {inv.eth > 0n && <span className="badge ok">💰 {formatEther(inv.eth)} ETH</span>}
                </div>

                <div className="row between">
                  <strong className="pixel-font small" style={{ color: "var(--accent)" }}>
                    {formatEther(price)} ETH
                  </strong>
                  <span className="muted xs">{mine ? "Dein Angebot" : `von ${short(seller)}`}</span>
                </div>

                {stale && (
                  <p className="warn-text xs mb-0">
                    ⚠️ Rucksack wurde nach dem Einstellen verändert – Kauf sicherheitshalber gesperrt.
                  </p>
                )}

                <div className="row wrap">
                  <Link className="btn ghost small" to={`/pet/${view.id}`}>
                    Details
                  </Link>
                  {mine && c ? (
                    <button
                      className="btn danger small grow"
                      disabled={!!tx.pending}
                      onClick={() =>
                        tx.send("Angebot zurückgezogen", { ...c.Marketplace, functionName: "cancel", args: [view.id] })
                      }
                    >
                      Zurückziehen
                    </button>
                  ) : (
                    address &&
                    c && (
                      <button
                        className="btn primary small grow"
                        disabled={!!tx.pending || stale}
                        onClick={() =>
                          tx.send(`${view.name} gekauft!`, {
                            ...c.Marketplace,
                            functionName: "buy",
                            args: [view.id, inv.state],
                            value: price,
                          })
                        }
                      >
                        🛒 Kaufen
                      </button>
                    )
                  )}
                </div>
              </div>
            </NftCard>
          );
        })}
      </div>
    </>
  );
}

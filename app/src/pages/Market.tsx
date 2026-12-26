import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useAccount, useChainId, usePublicClient } from "wagmi";
import { formatEther, parseEther, type Address } from "viem";
import { ITEM_EMOJI, ZERO, useContracts } from "../contracts";
import { loadPet, useChainQuery, useInventory, useMyPets, usePreferredPetId, useTx, type PetView } from "../hooks";
import {
  loadActiveOffers,
  loadForeignPets,
  notifyNewOffer,
  notifyOfferAccepted,
  readPetAccountState,
} from "../offers";
import { NftCard, PetCardSkeleton, PetSelect, StatusBanner, TxStatus } from "../components/common";
import { PixelIcon } from "../components/PixelIcons";
import { getPlayerName } from "../playerNames";

type SortMode = "newest" | "priceAsc" | "priceDesc" | "levelDesc";
const PRICE_PRESETS = ["0.01", "0.05", "0.1", "0.5"] as const;

export default function Market() {
  const { address } = useAccount();
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const tx = useTx();
  const [sort, setSort] = useState<SortMode>("newest");
  const [sellPetId, setSellPetId] = usePreferredPetId();
  const [sellPrice, setSellPrice] = useState("0.05");
  const [sellErr, setSellErr] = useState<string | null>(null);

  const { data: myPetIds } = useMyPets();
  const { data: myPetViews } = useChainQuery<PetView[]>(
    ["marketMyPets", myPetIds?.join(",")],
    async (pc, ct) =>
      (await Promise.all(myPetIds!.map((id) => loadPet(pc, ct, id)))).filter((v): v is PetView => !!v && !v.dead),
    !!myPetIds,
  );

  // Nur Angebote (schnell); Pet-Bild und Rucksack laden danach pro Karte parallel nach
  const { data: offers, isLoading } = useChainQuery(
    ["listings"],
    async (pc, c) => {
      const logs = await pc.getContractEvents({ ...c.Marketplace, eventName: "Listed", fromBlock: 0n });
      const ids = [...new Set(logs.map((l) => (l as unknown as { args: { petId: bigint } }).args.petId))];
      const rows = await Promise.all(
        ids.map(async (id) => {
          const [seller, price, accountState] = (await pc.readContract({
            ...c.Marketplace,
            functionName: "listings",
            args: [id],
          })) as [Address, bigint, bigint];
          return { id, seller, price, accountState };
        }),
      );
      return rows.filter((r) => r.seller !== ZERO);
    },
    true,
    { perBlock: false },
  );

  // gleicher Query-Key wie usePet(id, { perBlock: false }) -> Cache wird geteilt
  const pets = useQueries({
    queries: (offers ?? []).map((o) => ({
      queryKey: [chainId, "pet", o.id.toString(), undefined],
      queryFn: () => loadPet(pc!, c!, o.id),
      enabled: !!pc && !!c,
      staleTime: 30_000,
    })),
  });

  // Angebote, deren Pet inzwischen jemand anderem gehoert, ausblenden
  const listings = useMemo(
    () =>
      (offers ?? []).flatMap((o, k) => {
        const view = pets[k]?.data;
        // verhungerte Pets sind nicht mehr uebertragbar -> Kauf wuerde scheitern
        if (view === null || (view && (view.dead || view.owner.toLowerCase() !== o.seller.toLowerCase()))) return [];
        return [{ ...o, view }];
      }),
    [offers, pets],
  );

  const { data: pending } = useChainQuery(
    ["marketPending", address],
    (pc, c) => pc.readContract({ ...c.Marketplace, functionName: "pending", args: [address] }) as Promise<bigint>,
    !!address,
  );

  const listedIds = useMemo(() => new Set((offers ?? []).map((o) => o.id.toString())), [offers]);
  const sellablePets = useMemo(
    () => (myPetViews ?? []).filter((p) => !listedIds.has(p.id.toString())),
    [myPetViews, listedIds],
  );
  const selectedSellPet = useMemo(
    () => sellablePets.find((p) => p.id.toString() === sellPetId) ?? sellablePets[0] ?? null,
    [sellablePets, sellPetId],
  );

  async function listSelectedPet() {
    if (!c || !pc || !selectedSellPet) return;
    setSellErr(null);
    let priceWei: bigint;
    const cleanPrice = (sellPrice || "").replace(/\s*eth\s*$/i, "").replace(",", ".").trim();
    try {
      priceWei = parseEther(cleanPrice);
      if (priceWei <= 0n) throw new Error("Preis muss grösser als 0 sein.");
    } catch {
      setSellErr("Bitte einen gültigen Preis > 0 ETH eingeben (z. B. 0.05 oder 100).");
      return;
    }

    const id = selectedSellPet.id;
    const approved = (await pc
      .readContract({ ...c.PetNFT, functionName: "getApproved", args: [id] })
      .catch(() => ZERO)) as Address;
    let ok = approved.toLowerCase() === c.Marketplace.address.toLowerCase();
    if (!ok) {
      ok = !!(await tx.send(`Schritt 1/2: ${selectedSellPet.name} für Marktplatz freigeben`, {
        ...c.PetNFT,
        functionName: "approve",
        args: [c.Marketplace.address, id],
      }));
    }
    if (ok) {
      const done = await tx.send(`${selectedSellPet.name} für ${sellPrice.trim()} ETH angeboten!`, {
        ...c.Marketplace,
        functionName: "list",
        args: [id, priceWei],
      });
      if (done) {
        qc.invalidateQueries({ queryKey: [chainId, "listings"] });
        qc.invalidateQueries({ queryKey: [chainId, "marketMyPets"] });
      }
    }
  }

  const sorted = useMemo(() => {
    if (!listings) return [];
    const copy = [...listings];
    if (sort === "priceAsc") copy.sort((a, b) => (a.price < b.price ? -1 : 1));
    else if (sort === "priceDesc") copy.sort((a, b) => (a.price > b.price ? -1 : 1));
    else if (sort === "levelDesc") copy.sort((a, b) => Number(b.view?.pet.level ?? 0) - Number(a.view?.pet.level ?? 0));
    else copy.reverse();
    return copy;
  }, [listings, sort]);

  return (
    <>
      <div className="row between wrap" style={{ marginBottom: 8 }}>
        <div>
          <h2 style={{ marginBottom: 2 }}>Marktplatz</h2>
          <p className="muted small mb-0">
            Kaufst du ein Pet, bekommst du seinen gesamten Rucksack (Kleidung, Trophäen & Preisgeld) automatisch dazu!
          </p>
        </div>
        {sorted.length > 1 && (
          <div className="row wrap">
            {(
              [
                ["newest", "Neueste"],
                ["priceAsc", "Günstigste"],
                ["priceDesc", "Teuerste"],
                ["levelDesc", "Höchstes Level"],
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
            <strong>Verkaufserlös abholbereit: {formatEther(pending)} ETH</strong>
            <div className="xs muted">Ein Pet von dir wurde verkauft!</div>
          </div>
          <button
            className="btn primary small"
            disabled={!!tx.pending}
            onClick={() => tx.send("Verkaufserlös ausgezahlt", { ...c.Marketplace, functionName: "withdraw" })}
          >
            Jetzt auszahlen
          </button>
        </div>
      )}

      {/* Direkt hier ein eigenes Pet auf dem Marktplatz anbieten */}
      {address && c && sellablePets.length > 0 && selectedSellPet && (
        <section className="card stack-sm" style={{ marginBottom: 14 }}>
          <div className="row between wrap" style={{ gap: 8 }}>
            <strong className="small row">
              <PixelIcon name="shop" size={16} /> Eigenes Pet direkt anbieten
            </strong>
            <span className="xs muted">Rucksack (Kleidung, Trophäen &amp; ETH) wird automatisch mitverkauft</span>
          </div>
          {sellErr && (
            <StatusBanner kind="err" onClose={() => setSellErr(null)}>
              {sellErr}
            </StatusBanner>
          )}
          <div className="row between wrap" style={{ gap: 12, alignItems: "center" }}>
            <PetSelect
              pets={sellablePets}
              value={selectedSellPet.id.toString()}
              onChange={(id) => setSellPetId(id)}
            />
            <div className="row wrap" style={{ gap: 6, alignItems: "center" }}>
              <span className="xs muted">Preis:</span>
              {PRICE_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`chip small ${sellPrice === p ? "active" : ""}`}
                  onClick={() => setSellPrice(p)}
                >
                  {p} ETH
                </button>
              ))}
              <input
                value={sellPrice}
                onChange={(e) => setSellPrice(e.target.value)}
                style={{ width: "5.5rem" }}
                inputMode="decimal"
                aria-label="Verkaufspreis in ETH"
              />
              <span className="xs muted">ETH</span>
            </div>
            <button
              type="button"
              className="btn primary claim-btn-pet"
              disabled={!!tx.pending}
              onClick={listSelectedPet}
            >
              <img src={selectedSellPet.image} alt="" className="pixel" width={22} height={22} />
              <span>
                {selectedSellPet.name} für {sellPrice || "0"} ETH anbieten
              </span>
            </button>
          </div>
        </section>
      )}

      {isLoading && (
        <div className="cards">
          <PetCardSkeleton count={4} />
        </div>
      )}

      {!isLoading && sorted.length === 0 && (
        <StatusBanner kind="info">
          Gerade stehen keine Pets zum Verkauf. Wähle oben einfach eines deiner Pets aus, um das erste Angebot einzustellen!
        </StatusBanner>
      )}

      <div className="cards">
        {sorted.map((l) =>
          l.view ? (
            <ListingCard key={l.id.toString()} {...l} view={l.view} me={address} tx={tx} />
          ) : (
            <div key={l.id.toString()} className="card">
              <p className="muted small mb-0">
                Lade Pet #{l.id.toString()}… ({formatEther(l.price)} ETH)
              </p>
            </div>
          ),
        )}
      </div>

      {address && c && <PcOffersPanel address={address} tx={tx} />}
    </>
  );
}

const OFFER_DURATIONS = [
  { label: "1 Tag", sec: 86400n },
  { label: "3 Tage", sec: 3n * 86400n },
  { label: "7 Tage", sec: 7n * 86400n },
] as const;

function PcOffersPanel({ address, tx }: { address: Address; tx: ReturnType<typeof useTx> }) {
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const [targetId, setTargetId] = useState("");
  const [offerEth, setOfferEth] = useState("0.03");
  const [durationSec, setDurationSec] = useState<bigint>(3n * 86400n);
  const [err, setErr] = useState<string | null>(null);

  const { data: activeOffers = [] } = useChainQuery(
    ["marketOffers"],
    (pub, ct) => loadActiveOffers(pub, ct),
    true,
    { perBlock: false },
  );
  const { data: foreignPets = [] } = useChainQuery(
    ["marketForeignPets", address],
    (pub, ct) => loadForeignPets(pub, ct, address),
    true,
    { perBlock: false, staleTime: 30_000 },
  );

  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const me = address.toLowerCase();
  const incoming = activeOffers.filter(
    (o) => o.pet && !o.pet.dead && o.pet.owner.toLowerCase() === me && o.expiresAt > nowSec,
  );
  const outgoing = activeOffers.filter((o) => o.buyer.toLowerCase() === me);
  const selectedTarget = foreignPets.find((p) => p.id.toString() === targetId) ?? foreignPets[0] ?? null;

  async function submitOffer() {
    if (!c || !pc || !selectedTarget) return;
    setErr(null);
    let wei: bigint;
    const clean = offerEth.replace(/\s*eth\s*$/i, "").replace(",", ".").trim();
    try {
      wei = parseEther(clean);
      if (wei <= 0n) throw new Error();
    } catch {
      setErr("Bitte einen gültigen Betrag > 0 ETH eingeben (z. B. 0.03 oder 100).");
      return;
    }
    const st = await readPetAccountState(pc, selectedTarget.account);
    const done = await tx.send(`Kaufangebot über ${clean} ETH für ${selectedTarget.name} abgegeben!`, {
      ...c.Marketplace,
      functionName: "makeOffer",
      args: [selectedTarget.id, st, durationSec],
      value: wei,
    });
    if (done) {
      notifyNewOffer(selectedTarget.owner, selectedTarget.name, clean, address);
      qc.invalidateQueries({ queryKey: [chainId, "marketOffers"] });
    }
  }

  async function accept(offerId: bigint, pet: PetView, buyer: Address, amount: bigint) {
    if (!c || !pc) return;
    const approved = (await pc
      .readContract({ ...c.PetNFT, functionName: "getApproved", args: [pet.id] })
      .catch(() => ZERO)) as Address;
    let ok = approved.toLowerCase() === c.Marketplace.address.toLowerCase();
    if (!ok) {
      ok = !!(await tx.send(`Schritt 1/2: ${pet.name} für Marktplatz freigeben`, {
        ...c.PetNFT,
        functionName: "approve",
        args: [c.Marketplace.address, pet.id],
      }));
    }
    if (!ok) return;
    const done = await tx.send(`Angebot für ${pet.name} (${formatEther(amount)} ETH) angenommen!`, {
      ...c.Marketplace,
      functionName: "acceptOffer",
      args: [offerId],
    });
    if (done) {
      notifyOfferAccepted(buyer, pet.name, formatEther(amount));
      qc.invalidateQueries();
    }
  }

  async function cancel(offerId: bigint) {
    if (!c) return;
    const done = await tx.send("Kaufangebot zurückgezogen – ETH erstattet!", {
      ...c.Marketplace,
      functionName: "cancelOffer",
      args: [offerId],
    });
    if (done) qc.invalidateQueries({ queryKey: [chainId, "marketOffers"] });
  }

  return (
    <div className="stack" style={{ marginTop: 18 }}>
      {incoming.length > 0 && (
        <section className="card highlight stack-sm">
          <strong className="small row">
            <PixelIcon name="gift" size={16} /> Erhaltene Kaufangebote ({incoming.length})
          </strong>
          {incoming.map((o) => (
            <div key={o.id.toString()} className="card subtle mb-0 row between wrap" style={{ gap: 10 }}>
              <div className="row" style={{ gap: 10 }}>
                {o.pet && <img src={o.pet.image} alt={o.pet.name} width={44} height={44} className="pixel" />}
                <div>
                  <strong className="small">{o.pet?.name ?? `Pet #${o.petId}`}</strong>
                  <div className="xs muted">
                    <strong style={{ color: "var(--accent)" }}>{formatEther(o.amount)} ETH</strong> · von {getPlayerName(o.buyer)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn primary small"
                disabled={!!tx.pending || !o.pet}
                onClick={() => o.pet && accept(o.id, o.pet, o.buyer, o.amount)}
              >
                Annehmen ({formatEther(o.amount)} ETH)
              </button>
            </div>
          ))}
        </section>
      )}

      <section className="card stack-sm">
        <div className="row between wrap" style={{ gap: 8 }}>
          <strong className="small row">
            <PixelIcon name="shop" size={16} /> Kaufangebot für ein fremdes Pet abgeben
          </strong>
          <span className="xs muted">ETH wird sicher hinterlegt – jederzeit zurückziehbar · Push an Besitzer</span>
        </div>
        {err && (
          <StatusBanner kind="err" onClose={() => setErr(null)}>
            {err}
          </StatusBanner>
        )}
        {foreignPets.length === 0 || !selectedTarget ? (
          <p className="xs muted mb-0">Aktuell keine fremden Pets für Angebote gefunden.</p>
        ) : (
          <div className="row between wrap" style={{ gap: 12, alignItems: "center" }}>
            <PetSelect
              pets={foreignPets}
              value={selectedTarget.id.toString()}
              onChange={(id) => setTargetId(id)}
            />
            <div className="row wrap" style={{ gap: 6, alignItems: "center" }}>
              {PRICE_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`chip small ${offerEth === p ? "active" : ""}`}
                  onClick={() => setOfferEth(p)}
                >
                  {p} ETH
                </button>
              ))}
              <input
                value={offerEth}
                onChange={(e) => setOfferEth(e.target.value)}
                style={{ width: "5.2rem" }}
                inputMode="decimal"
                aria-label="Gebot in ETH"
              />
              <span className="xs muted">ETH</span>
              {OFFER_DURATIONS.map((d) => (
                <button
                  key={d.label}
                  type="button"
                  className={`chip small ${durationSec === d.sec ? "active" : ""}`}
                  onClick={() => setDurationSec(d.sec)}
                >
                  {d.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn primary claim-btn-pet"
              disabled={!!tx.pending}
              onClick={submitOffer}
            >
              <img src={selectedTarget.image} alt="" className="pixel" width={22} height={22} />
              <span>
                {offerEth || "0"} ETH für {selectedTarget.name} bieten
              </span>
            </button>
          </div>
        )}
      </section>

      {outgoing.length > 0 && (
        <section className="card stack-sm">
          <strong className="small">Meine offenen Angebote ({outgoing.length})</strong>
          {outgoing.map((o) => {
            const expired = o.expiresAt <= nowSec;
            return (
              <div key={o.id.toString()} className="card subtle mb-0 row between wrap" style={{ gap: 10 }}>
                <div className="row" style={{ gap: 10 }}>
                  {o.pet && <img src={o.pet.image} alt={o.pet.name} width={40} height={40} className="pixel" />}
                  <div>
                    <strong className="small">{o.pet?.name ?? `Pet #${o.petId}`}</strong>
                    <div className="xs muted">
                      {formatEther(o.amount)} ETH {expired ? "· Abgelaufen" : ""}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn ghost small"
                  disabled={!!tx.pending}
                  onClick={() => cancel(o.id)}
                >
                  Zurückziehen (ETH zurück)
                </button>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}

function ListingCard({
  view,
  seller,
  price,
  accountState,
  me,
  tx,
}: {
  view: PetView;
  seller: Address;
  price: bigint;
  accountState: bigint;
  me?: Address;
  tx: ReturnType<typeof useTx>;
}) {
  const c = useContracts();
  const { data: inv } = useInventory(view.account, { perBlock: false });
  const stale = !!inv && inv.state !== accountState;
  const mine = seller.toLowerCase() === me?.toLowerCase();
  const statSum = view.pet.stats.reduce((a, s) => a + Number(s), 0);
  return (
    <NftCard view={view} link={true}>
      <div className="nft-footer">
        <div className="inv-line xs">
          <span className="badge">Gesamt {statSum}</span>
          {!inv && <span className="muted">Rucksack lädt…</span>}
          {inv?.cosmetics.map((x) => (
            <span key={x.item.uid} className="badge">
              {ITEM_EMOJI[x.item.name] ?? ""}×{x.amount.toString()}
            </span>
          ))}
          {inv && inv.trophies.length > 0 && <span className="badge gold">×{inv.trophies.length}</span>}
          {inv && inv.eth > 0n && <span className="badge ok">{formatEther(inv.eth)} ETH</span>}
        </div>

        <div className="row between">
          <strong className="pixel-font small" style={{ color: "var(--accent)" }}>
            {formatEther(price)} ETH
          </strong>
          <span className="muted xs">{mine ? "Dein Angebot" : `von ${getPlayerName(seller)}`}</span>
        </div>

        {stale && (
          <p className="warn-text xs mb-0">
            Rucksack wurde nach dem Einstellen verändert – Kauf sicherheitshalber gesperrt.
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
            me &&
            c && (
              <button
                className="btn primary small grow"
                disabled={!!tx.pending || !inv || stale}
                onClick={() =>
                  inv &&
                  tx.send(`${view.name} gekauft!`, {
                    ...c.Marketplace,
                    functionName: "buy",
                    args: [view.id, inv.state],
                    value: price,
                  })
                }
              >
                Kaufen
              </button>
            )
          )}
        </div>
      </div>
    </NftCard>
  );
}

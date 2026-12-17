import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { isAddress } from "viem";
import { useAccount, useChainId } from "wagmi";
import { ACTIONS, useContracts } from "../contracts";
import {
  loadPet,
  useCare,
  useCareMeta,
  useChainQuery,
  useHouse,
  useHousePets,
  useMyPets,
  usePetHousing,
  useTx,
  type PetView,
} from "../hooks";
import {
  Modal,
  MoodBar,
  NftCard,
  PetMiniCard,
  PixelConfirm,
  SlotPips,
  StatusBanner,
  TxStatus,
  XpBar,
  formatDuration,
  short,
  tierInfo,
} from "../components/common";
import { keyAddress, parseKey, saveScan, useScan } from "../scan";

/** Konventionelle Burn-Adresse: niemand kennt ihren Schluessel */
const BURN_ADDRESS = "0x000000000000000000000000000000000000dEaD";
import { hasWallet } from "../nfc";
import { HouseSprite } from "../components/HouseSprites";
import { PhoneStatusChip, useOpenPhoneModal } from "../components/PhonePanel";
import { usePhoneStatus, usePair, getPhonePair, clearPhonePair } from "../relay";

/** Ein Bewohner mit XP, Laune, Cooldown und vollstaendig beschrifteten Pflege-Buttons */
function Resident({
  petId,
  houseId,
  canCare,
  isOwner,
}: {
  petId: bigint;
  houseId: bigint;
  canCare: boolean;
  isOwner: boolean;
}) {
  const { address } = useAccount();
  const c = useContracts();
  const tx = useTx();
  const care = useCare(tx);
  const { data: view } = useChainQuery(["residentView", petId.toString()], (pc, c) => loadPet(pc, c, petId));
  const { data: housing } = usePetHousing(petId);
  const { careInfo, cooldownSec } = useCareMeta(petId, view ? Number(view.pet.level) : undefined, address);
  const [confirmOut, setConfirmOut] = useState(false);
  const [awake, setAwake] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!awake) return;
    const t = setTimeout(() => setAwake(false), 2000);
    return () => clearTimeout(t);
  }, [awake]);

  if (!view) return null;

  const cdLeft =
    cooldownSec !== undefined
      ? Math.max(0, Number(view.pet.lastAction) + cooldownSec - Math.floor(now / 1000))
      : 0;

  return (
    <div className="card mb-0">
      <TxStatus {...tx} />
      <div className="resident-card">
        <NftCard view={view} size="sm" awake={awake} />
        <div className="grow stack-sm" style={{ minWidth: 220 }}>
          <div className="row between wrap">
            <Link to={`/pet/${petId}`} style={{ textDecoration: "none", color: "inherit" }}>
              <strong className="pixel-font small">{view.name}</strong>
            </Link>
            <Link className="btn ghost small" to={`/pet/${petId}`}>
              Details →
            </Link>
          </div>

          <XpBar pet={view.pet} />
          <MoodBar mood={housing?.mood ?? 0} />

          {isOwner && cdLeft > 0 && (
            <div className="xs" style={{ color: "var(--accent)" }}>
              Pause läuft noch: <strong>{formatDuration(cdLeft)}</strong>
            </div>
          )}

          {isOwner && (
            <>
              <div className="action-grid">
                {ACTIONS.map((a, i) => {
                  const doneToday = careInfo ? (careInfo.done[i] ?? 0) >= careInfo.maxPerDay : false;
                  const disabled = !canCare || !!tx.pending || doneToday;
                  return (
                    <button
                      key={a.label}
                      type="button"
                      className={`action-btn ${doneToday ? "done" : ""}`}
                      disabled={disabled}
                      onClick={async () => {
                        setAwake(true);
                        await care(petId, houseId, i, a.label);
                      }}
                    >
                      <div className="action-btn-top">
                        <span className="action-btn-title">
                          {a.emoji} {a.label}
                        </span>
                        <span className="xs muted">{doneToday ? "" : a.stat}</span>
                      </div>
                      <span className="xs muted">
                        {doneToday ? "Heute erledigt" : !canCare ? "NFC scannen" : `Fokus ${Number(view.pet.focus[i])}`}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div style={{ marginTop: 4 }}>
                {!confirmOut ? (
                  <button
                    className="btn ghost small"
                    disabled={!!tx.pending || !c}
                    onClick={() => setConfirmOut(true)}
                  >
                    Aus Haus ausziehen
                  </button>
                ) : (
                  <PixelConfirm
                    title={`${view.name} ausziehen?`}
                    confirmLabel="Ja, ausziehen"
                    disabled={!!tx.pending || !c}
                    onCancel={() => setConfirmOut(false)}
                    onConfirm={async () => {
                      if (!c) return;
                      const ok = await tx.send(`${view.name} ist ausgezogen`, {
                        ...c.PetHouse,
                        functionName: "moveOut",
                        args: [petId],
                      });
                      if (ok) setConfirmOut(false);
                    }}
                  >
                    Ohne Haus kann {view.name} nicht mehr gepflegt werden.
                  </PixelConfirm>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function HousePage() {
  const { id: idParam } = useParams();
  const { hash } = useLocation();
  const id = idParam ? BigInt(idParam) : undefined;
  const chainId = useChainId();
  const { address } = useAccount();
  const c = useContracts();
  const openPhone = useOpenPhoneModal();
  const { data: house, isLoading } = useHouse(id);
  const { data: residents } = useHousePets(id);
  const { data: myPetIds } = useMyPets();

  // Obdachlose eigene Pets inkl. Bild/Name laden fuer visuelle Auswahlkarten
  const { data: homelessPets } = useChainQuery(
    ["homelessViews", myPetIds?.join(",")],
    async (pc, c) => {
      const out: PetView[] = [];
      for (const pid of myPetIds!) {
        const hid = (await pc.readContract({ ...c.PetHouse, functionName: "houseOf", args: [pid] })) as bigint;
        if (hid === 0n) {
          const v = await loadPet(pc, c, pid);
          if (v) out.push(v);
        }
      }
      return out;
    },
    !!myPetIds,
  );

  const tx = useTx();
  const [search] = useSearchParams();
  const rawTag = search.get("settag");
  const newTag = rawTag && isAddress(rawTag) ? rawTag : null;
  const scan = useScan(chainId, id);
  const phone = usePhoneStatus();
  const isPhone = !!usePair("phone");
  const [scanMsg, setScanMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [disposeOpen, setDisposeOpen] = useState(false);
  const [giftTo, setGiftTo] = useState("");
  const [giftOpen, setGiftOpen] = useState(false);
  const navigate = useNavigate();

  // NFC-Scan: URL-Fragment #k=<Chip-Schluessel> pruefen, merken, aus der Adressleiste entfernen
  useEffect(() => {
    const key = parseKey(hash);
    if (!key || !house || id === undefined) return;
    if (keyAddress(key).toLowerCase() === house.tag.toLowerCase()) {
      saveScan(chainId, id, key);
      setScanMsg({ kind: "ok", text: "NFC-Chip erkannt – Pflege für 15 Minuten freigeschaltet!" });
    } else {
      setScanMsg({
        kind: "err",
        text: `Dieser NFC-Chip passt nicht zu Haus #${id}. Falls du den Chip gerade neu programmiert hast, öffne unten „NFC-Chip-Einstellungen“.`,
      });
    }
    if (hasWallet() || getPhonePair()) history.replaceState(null, "", location.pathname + location.search);
  }, [hash, house, id, chainId]);

  if (isLoading) return <p className="muted">Lade Haus…</p>;
  if (!house || !c || id === undefined) return <StatusBanner kind="err">Haus #{idParam} existiert nicht.</StatusBanner>;

  const t = tierInfo(house.tier);
  const isOwner = address?.toLowerCase() === house.owner.toLowerCase();
  const free = t.capacity - house.occupants;
  const minsLeft = scan ? Math.max(0, Math.ceil((scan.expiresAt - Date.now()) / 60000)) : 0;
  const canCare = !!scan || (phone.online && phone.houses.includes(Number(id)));

  return (
    <>
      <div className="breadcrumb">
        <Link to="/">← Meine Pets & Häuser</Link>
      </div>

      <TxStatus {...tx} />

      {scanMsg && (
        <StatusBanner kind={scanMsg.kind} onClose={() => setScanMsg(null)}>
          {scanMsg.text}
        </StatusBanner>
      )}

      {/* Falls ein neuer Chip per ?settag= uebergeben wurde, prominent ganz oben anzeigen */}
      {isOwner && newTag && newTag.toLowerCase() !== house.tag.toLowerCase() && (
        <section className="card highlight stack-sm">
          <h3 style={{ margin: 0 }}>Neuen NFC-Chip übernehmen?</h3>
          <p className="small mb-0">
            Ein neuer Chip (<code>{short(newTag)}</code>) wurde erkannt. Wenn du ihn übernimmst, funktioniert ab sofort nur
            noch dieser neue Chip für Haus #{id.toString()}.
          </p>
          <button
            className="btn primary"
            disabled={!!tx.pending}
            onClick={() => tx.send("Neuer NFC-Chip übernommen", { ...c.PetHouse, functionName: "setTag", args: [id, newTag] })}
          >
            Neuen Chip übernehmen
          </button>
        </section>
      )}

      {/* Haus-Header */}
      <section className="card">
        <div className="row between wrap">
          <div className="househead">
            <span className="houseicon">
              <HouseSprite tier={house.tier} size={52} />
            </span>
            <div>
              <h2 style={{ margin: 0 }}>
                {t.name} #{id.toString()}
              </h2>
              <div className="row wrap mt-1">
                <SlotPips used={house.occupants} total={t.capacity} />
                <span className="xs muted">
                  {house.occupants}/{t.capacity} Plätze · Laune −{t.decay}/Tag ·{" "}
                  {isOwner ? "Gehört dir" : `Besitzer ${short(house.owner)}`}
                </span>
              </div>
            </div>
          </div>
          {!isPhone && <PhoneStatusChip onClick={openPhone} houseId={id} />}
        </div>

        <div className="mt-2">
          {isPhone ? (
            <StatusBanner kind={scan ? "ok" : "info"}>
              <div className="row between wrap">
                <span>
                  Handy-Scanner aktiv:{" "}
                  {scan ? "Chip gescannt – du kannst jetzt am PC pflegen." : "Chip scannen, dann am PC pflegen."}
                </span>
                <button className="btn ghost small" onClick={clearPhonePair}>
                  Trennen
                </button>
              </div>
            </StatusBanner>
          ) : canCare ? (
            <StatusBanner kind="ok">
              <strong>Haus entsperrt!</strong>{" "}
              {scan ? `Pflege noch ca. ${minsLeft} Minuten aktiv.` : "Gekoppeltes Handy hat dieses Haus gescannt."}
            </StatusBanner>
          ) : (
            <StatusBanner kind="info">
              <div className="row between wrap">
                <div className="grow">
                  <strong>Zum Pflegen dein Handy an das 3D-Haus halten.</strong> Am bequemsten pflegst du direkt in der
                  Android-App!
                </div>
                <button className="btn secondary small" onClick={openPhone}>
                  Handy einrichten
                </button>
              </div>
            </StatusBanner>
          )}
        </div>
      </section>

      {/* Bewohner */}
      <h3 style={{ marginBottom: 10 }}>Bewohner ({residents?.length ?? 0})</h3>
      {residents?.length === 0 ? (
        <div className="card subtle">
          <p className="small muted mb-0">
            Dieses Haus ist noch leer. Lass unten ein Pet einziehen oder schlüpfe ein neues auf der{" "}
            <Link to="/">Startseite</Link>.
          </p>
        </div>
      ) : (
        <div className="residents" style={{ marginBottom: 18 }}>
          {residents?.map((pid) => (
            <Resident key={pid.toString()} petId={pid} houseId={id} canCare={canCare} isOwner={isOwner} />
          ))}
        </div>
      )}

      {/* Freie Plaetze */}
      {isOwner && free > 0 && (
        <section className="card">
          <h3>
            {free} {free === 1 ? "freier Platz" : "freie Plätze"}
          </h3>
          {!homelessPets || homelessPets.length === 0 ? (
            <div className="row between wrap">
              <p className="muted small mb-0">
                Alle deine Pets haben schon ein Zuhause. Du kannst ein neues Pet in dieses Haus schlüpfen lassen!
              </p>
              <Link className="btn primary small" to="/">
                Neues Pet schlüpfen
              </Link>
            </div>
          ) : (
            <>
              <p className="small muted">Tippe auf ein Pet ohne Haus, um es direkt hier einziehen zu lassen:</p>
              <div className="pet-picker">
                {homelessPets.map((p) => (
                  <PetMiniCard
                    key={p.id.toString()}
                    view={p}
                    subtitle="Tippen zum Einziehen"
                    disabled={!!tx.pending}
                    onClick={() =>
                      tx.send(`${p.name} zieht in Haus #${id} ein`, {
                        ...c.PetHouse,
                        functionName: "moveIn",
                        args: [p.id, id],
                      })
                    }
                  />
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* Einklappbare NFC-Technik-Box */}
      {isOwner && (
        <details className="tech-box">
          <summary>NFC-Chip-Einstellungen (nur bei defektem/neuem Chip)</summary>
          <p className="xs muted">
            Aktiver Chip: <code>{short(house.tag)}</code>
          </p>
          <Link className="btn small" to={`/nfc?house=${id}`}>
            Neuen Chip programmieren
          </Link>
        </details>
      )}

      {/* Haus verschenken / uebertragen (nur leer moeglich) */}
      {isOwner && (
        <section className="card stack-sm">
          <h3 style={{ margin: 0 }}>Haus verschenken / übertragen</h3>
          <p className="xs muted mb-0">
            Übertrage dieses Haus direkt an eine andere Wallet-Adresse. Das Haus muss dafür leer sein (erst alle
            Bewohner ausziehen lassen). Der neue Besitzer kann danach unten unter „NFC-Chip-Einstellungen“ einen neuen
            Chip programmieren.
          </p>
          <div className="row wrap mt-1">
            <input
              className="grow"
              value={giftTo}
              onChange={(e) => setGiftTo(e.target.value.trim())}
              placeholder="0x… Empfänger-Wallet-Adresse"
              disabled={!!tx.pending || house.occupants > 0}
            />
            <button
              className="btn secondary small"
              disabled={
                !!tx.pending ||
                house.occupants > 0 ||
                !isAddress(giftTo) ||
                (!!address && giftTo.toLowerCase() === address.toLowerCase())
              }
              title={house.occupants > 0 ? "Erst alle Bewohner ausziehen lassen" : undefined}
              onClick={() => setGiftOpen(true)}
            >
              Haus übertragen
            </button>
          </div>
          {house.occupants > 0 && (
            <p className="xs warn-text mb-0">Erst alle Bewohner ausziehen lassen, bevor du das Haus überträgst.</p>
          )}
          {giftTo && !isAddress(giftTo) && <p className="xs warn-text mb-0">Bitte eine gültige 0x-Wallet-Adresse eingeben.</p>}
          {giftTo && address && giftTo.toLowerCase() === address.toLowerCase() && (
            <p className="xs warn-text mb-0">Das Haus gehört bereits dieser Adresse.</p>
          )}
        </section>
      )}

      {/* Haus entsorgen: es gibt keine Burn-Funktion, darum an die Burn-Adresse uebertragen (nur leer moeglich) */}
      {isOwner && (
        <section className="card danger-zone">
          <h3>Haus entsorgen</h3>
          <p className="xs muted">
            Für Test- oder Demo-Häuser ohne echtes 3D-Haus: Das Haus geht an die Burn-Adresse und gehört danach niemandem
            mehr. Nur leere Häuser – erst alle Bewohner ausziehen lassen.
          </p>
          <button
            className="btn danger small"
            disabled={!!tx.pending || house.occupants > 0}
            title={house.occupants > 0 ? "Erst alle Bewohner ausziehen lassen" : undefined}
            onClick={() => setDisposeOpen(true)}
          >
            {t.name} #{id.toString()} entsorgen
          </button>
        </section>
      )}

      <Modal open={giftOpen} title="Haus wirklich übertragen?" onClose={() => setGiftOpen(false)}>
        <div className="stack">
          <p className="small mb-0">
            <strong>
              {t.name} #{id.toString()}
            </strong>{" "}
            wird an <code>{giftTo}</code> übertragen. Du bist danach nicht mehr Besitzer dieses Hauses.
          </p>
          <div className="row wrap">
            <button className="btn ghost" onClick={() => setGiftOpen(false)}>
              Abbrechen
            </button>
            <button
              className="btn primary"
              disabled={!!tx.pending || !isAddress(giftTo)}
              onClick={async () => {
                setGiftOpen(false);
                const rc = await tx.send(`${t.name} #${id} übertragen`, {
                  ...c.PetHouse,
                  functionName: "transferFrom",
                  args: [address, giftTo as `0x${string}`, id],
                });
                if (rc) navigate("/");
              }}
            >
              Ja, jetzt übertragen
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={disposeOpen} title="Haus wirklich entsorgen?" onClose={() => setDisposeOpen(false)}>
        <div className="stack">
          <p className="small mb-0">
            <strong>
              {t.name} #{id.toString()}
            </strong>{" "}
            wird für immer an die Burn-Adresse übertragen. Ein NFC-Sticker mit diesem Haus funktioniert danach nicht mehr.
          </p>
          <div className="row wrap">
            <button className="btn ghost" onClick={() => setDisposeOpen(false)}>
              Abbrechen
            </button>
            <button
              className="btn danger"
              disabled={!!tx.pending}
              onClick={async () => {
                setDisposeOpen(false);
                const rc = await tx.send(`${t.name} #${id} entsorgt`, {
                  ...c.PetHouse,
                  functionName: "transferFrom",
                  args: [address, BURN_ADDRESS, id],
                });
                if (rc) navigate("/");
              }}
            >
              Ja, endgültig entsorgen
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}

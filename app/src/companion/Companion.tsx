import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useBalance, useChainId, usePublicClient } from "wagmi";
import { formatEther, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ACTIONS, useContracts } from "../contracts";
import { config } from "../wagmi";
import {
  friendlyError,
  loadHouse,
  loadPet,
  useCareMeta,
  useChainQuery,
  useMyPets,
  type HouseView,
  type PetView,
} from "../hooks";
import {
  MoodBar,
  SlotPips,
  StatusBanner,
  TxStatus,
  XpBar,
  formatDuration,
  short,
  tierInfo,
} from "../components/common";
import {
  caretakerAddress,
  fingerprint,
  loadGrants,
  resetCaretakerKey,
  sendAsCaretaker,
  sendCare,
  type Grant,
} from "../caretaker";
import { keyAddress, listScans, loadScan, saveScan, scanExpiry, signScanWithKey, useScan } from "../scan";
import { claimPairCode, clearPhonePair, isPairId, phoneRegister, setPhonePair, usePair } from "../relay";
import { isNative, isWebCompanion, onOpenUrl } from "../native";
import { graveText } from "../graveTexts";
import { BattleArena } from "../components/BattleArena";
import { DuelPanel } from "../components/DuelPanel";
import { PixelIcon } from "../components/PixelIcons";
import {
  applyAlertMode,
  getAlertMode,
  getAlertZone,
  isIosDevice,
  isStandalonePwa,
  isWebPushSupported,
  refreshAlerts,
  subscribePlayerTopics,
  type AlertMode,
} from "./turnierPush";

/** Im Safari-Fenster (nicht vom Home-Bildschirm gestartet) */
const inSafariTab = () =>
  !(navigator as unknown as { standalone?: boolean }).standalone && !window.matchMedia("(display-mode: standalone)").matches;

/** iPhone: Hinweise fuer Home-Bildschirm und NFC (es gibt keine iOS-App, der Handy-Teil laeuft in Safari) */
function IosHints() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem("bdl.ios-hint") === "1";
    } catch {
      return false;
    }
  });
  if (!isWebCompanion() || hidden) return null;
  return (
    <section className="card subtle stack-sm">
      <strong className="small">BDL Pets auf dem iPhone</strong>
      {inSafariTab() && (
        <div className="stack-sm">
          <p className="xs mb-0">
            <strong>App-Icon &amp; Push-Nachrichten einrichten (3 Schritte):</strong>
          </p>
          <ol className="xs mb-0" style={{ paddingLeft: 18, margin: 0, display: "grid", gap: 3 }}>
            <li>
              Tippe unten in Safari auf <strong>Teilen</strong> (Viereck mit Pfeil nach oben).
            </li>
            <li>
              Wähle <strong>„Zum Home-Bildschirm“</strong> und tippe auf <strong>Hinzufügen</strong>.
            </li>
            <li>
              Öffne BDL Pets über das neue <strong>App-Icon</strong> und aktiviere unter{" "}
              <strong>Handy → Gerät &amp; Push</strong> die Benachrichtigungen.
            </li>
          </ol>
        </div>
      )}
      <p className="xs mb-0">
        <strong>NFC:</strong> Entsperre dein iPhone und halte den <strong>oberen Rand</strong> an den Chip. Es erscheint
        eine Mitteilung – antippen, Safari öffnet BDL Pets und entsperrt das Haus. (iPhone XS oder neuer; ältere Modelle:
        im Kontrollzentrum „NFC-Tag-Lesegerät“.)
      </p>
      <p className="xs muted mb-0">
        Safari löscht Daten von Seiten, die länger als 7 Tage nicht geöffnet wurden – dann einfach neu mit dem PC koppeln.
      </p>
      <button
        type="button"
        className="btn ghost small"
        onClick={() => {
          setHidden(true);
          try {
            localStorage.setItem("bdl.ios-hint", "1");
          } catch {
            /* egal */
          }
        }}
      >
        Verstanden
      </button>
    </section>
  );
}

/**
 * Handy-Companion (Pocket-Tamagotchi) – Android-App (Capacitor) bzw. auf dem iPhone direkt in Safari:
 * Gruppiert Pets nach Häusern, zeigt XP, Laune, Cooldown & Tageslimit live an und
 * trennt Alltagspflege sauber von NFC-Scans und Handy-Einstellungen.
 */

const pairIdFrom = (text: string) => /(?:p=)?([0-9a-f]{32})/i.exec(text.trim())?.[1]?.toLowerCase() ?? null;
const SCAN_TTL_MIN = 15;

type TabId = "care" | "battle" | "settings";

function friendlyCaretakerError(e: unknown): string {
  const raw = e instanceof Error ? `${e.message}` : String(e);
  if (/NotPetOwner/.test(raw)) return "Die Handy-Freigabe ist abgelaufen. Bitte am PC unter „Handy“ neu freigeben.";
  if (/Cooldown/.test(raw)) return "Dein Pet ruht sich noch kurz aus – bitte ein paar Sekunden warten.";
  if (/DailyLimit/.test(raw)) return "Diese Pflege-Aktion hast du heute schon gemacht. Probier eine andere!";
  if (/insufficient funds|exceeds the balance/i.test(raw)) {
    return "Pflege-Guthaben auf dem Handy ist leer. Am PC auf „Handy“ klicken und etwas Test-ETH aufladen.";
  }
  return friendlyError(e);
}

type PetBundle = {
  view: PetView;
  houseId: bigint;
  mood: number;
};

/** Einzelne Pocket-Pet-Karte innerhalb eines Hauses (oder ohne Haus) */
function PocketPetCard({
  bundle,
  owner,
  houseId,
  scanKey,
  targets,
}: {
  bundle: PetBundle;
  owner: Address;
  houseId: bigint;
  scanKey: `0x${string}` | null;
  targets: { id: bigint; tier: number }[];
}) {
  const { view, mood } = bundle;
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const { careInfo, cooldownSec } = useCareMeta(view.id, Number(view.pet.level), owner);
  const { data: revivePrice } = useChainQuery(
    ["revivePrice"],
    async (pc, c) =>
      ((await pc.readContract({ ...c.PetNFT, functionName: "revivePrice" }).catch(() => null)) as bigint | null),
    view.dead,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [awake, setAwake] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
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

  const housed = houseId > 0n;
  const cdLeft =
    cooldownSec !== undefined && cooldownSec > 0
      ? Math.max(0, Number(view.pet.lastAction) + cooldownSec - Math.floor(now / 1000))
      : 0;

  async function move(label: string, functionName: "moveIn" | "moveOut", args: bigint[]) {
    if (!c || !pc) return;
    setErr(null);
    setOk(null);
    setBusy(label);
    try {
      const chain = config.chains.find((x) => x.id === chainId)!;
      await sendAsCaretaker({ pc, chain, target: c.PetHouse, functionName, args });
      await qc.invalidateQueries();
      setOk(`${label} erfolgreich!`);
      setConfirmOut(false);
    } catch (e) {
      setErr(friendlyCaretakerError(e));
    } finally {
      setBusy(null);
    }
  }

  async function care(action: number, label: string) {
    if (!c || !pc || !housed || !scanKey) return;
    setErr(null);
    setOk(null);
    setBusy(label);
    try {
      const h = await loadHouse(pc, c, houseId);
      if (!h) throw new Error("Haus nicht gefunden");
      const expiry = await scanExpiry(pc);
      const signature = await signScanWithKey(scanKey, {
        chainId,
        houses: c.PetHouse.address,
        houseId,
        petId: view.id,
        player: owner,
        nonce: h.nonce,
        expiry,
      });
      const chain = config.chains.find((x) => x.id === chainId)!;
      await sendCare({ pc, chain, pets: c.PetNFT, petId: view.id, action, expiry, signature });
      await qc.invalidateQueries();
      setAwake(true);
      setOk(`${label} geschafft! +XP `);
    } catch (e) {
      setErr(friendlyCaretakerError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={`pocket-pet stack-sm ${view.dead ? "dead" : ""}`}>
      <div className="pocket-pet-head">
        <div className={`pocket-pet-avatar ${awake ? "awake" : ""}`}>
          <img src={view.image} alt={view.name} />
        </div>
        <div className="grow stack-sm" style={{ minWidth: 0 }}>
          <div className="row between">
            <strong className="nft-name">{view.name}</strong>
            {view.dead ? (
              <span className="badge danger row">
                <PixelIcon name="grave" size={12} /> R.I.P.
              </span>
            ) : (
              <span className={`lv tier-${view.egg ? "common" : String(view.attrs.Seltenheit ?? "Common").toLowerCase()}`}>
                Lv {Number(view.pet.level)}
              </span>
            )}
          </div>
          {view.dead ? (
            <div className="xs muted">
              Geist{view.attrs.Spezies ? ` · ${String(view.attrs.Spezies)}` : ""}
            </div>
          ) : (
            <>
              <XpBar pet={view.pet} />
              {housed && <MoodBar mood={mood} compact />}
            </>
          )}
        </div>
      </div>

      {view.egg && (
        <div className="xs row" style={{ color: "var(--accent)" }}>
          <PixelIcon name="egg" size={13} /> Noch ein Mystery-Ei – erst am PC unter „Pets“ ausbrüten, dann kannst du es hier pflegen.
        </div>
      )}

      {view.dead && (
        <div className="card danger-zone mb-0 stack-sm">
          <strong className="small row">
            <PixelIcon name="candle" size={14} /> {view.name} ist für immer eingeschlafen
          </strong>
          <p className="xs muted mb-0">
            {graveText(view.attrs.Spezies, view.name)} Jetzt wacht sein kleiner Geist über dem Grabstein – und erinnert
            sich an jedes Spiel und jedes Abenteuer mit dir.
          </p>
          <p className="xs muted mb-0">
            {revivePrice != null
              ? `Am PC unter „Pets“ kannst du ${view.name} für ${formatEther(revivePrice)} ETH wiederbeleben oder unter „Steckbrief“ in Frieden freilassen.`
              : `Am PC unter „Pets“ → „Steckbrief“ kannst du ${view.name} in Frieden freilassen, damit der Hausplatz wieder frei wird.`}
          </p>
        </div>
      )}

      {housed && !view.egg && !view.dead && mood < 50 && (
        <div className="xs warn-text">
          Laune unter 50 % – Pflege bringt weniger XP. Jede Pflege per NFC bringt +25 % Laune!
        </div>
      )}

      {housed && scanKey && !view.dead && cdLeft > 0 && (
        <div className="xs" style={{ color: "var(--accent)" }}>
          Pause läuft noch: <strong>{formatDuration(cdLeft)}</strong>
          {careInfo && careInfo.products > 0n ? " (Pflegeprodukt verkürzt auf ¼)" : ""}
        </div>
      )}

      {/* Pflege-Buttons nur anzeigen, wenn das Haus per NFC entsperrt ist -> viel uebersichtlicher! */}
      {housed && scanKey && !view.egg && !view.dead && (
        <div className="action-grid">
          {ACTIONS.map((a, i) => {
            const doneToday = careInfo ? (careInfo.done[i] ?? 0) >= careInfo.maxPerDay : false;
            const disabled = !!busy || doneToday;
            return (
              <button
                key={a.label}
                type="button"
                className={`action-btn ${doneToday ? "done" : ""}`}
                disabled={disabled}
                onClick={() => care(i, a.label)}
              >
                <div className="action-btn-top">
                  <span className="action-btn-title row">
                    <PixelIcon name={a.icon} size={14} /> {a.label}
                  </span>
                  <span className="xs muted">{doneToday ? "✓" : a.stat}</span>
                </div>
                <span className="xs muted">
                  {doneToday ? "Heute erledigt" : `Fokus ${Number(view.pet.focus[i])}`}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {!housed && !view.dead && (
        <div className="stack-sm">
          {targets.length > 0 ? (
            targets.map((t) => (
              <button
                key={t.id.toString()}
                type="button"
                className="btn primary full"
                disabled={!!busy}
                onClick={() => move(`Einziehen in Haus #${t.id}`, "moveIn", [view.id, t.id])}
              >
                Einziehen in {tierInfo(t.tier).name} #{t.id.toString()}
              </button>
            ))
          ) : (
            <div className="xs muted">
              Halte dein Handy an den NFC-Chip eines eigenen Hauses mit freiem Platz, dann erscheint hier der
              Einziehen-Button.
            </div>
          )}
        </div>
      )}

      {busy && <TxStatus pending={busy} error={null} />}
      {ok && (
        <StatusBanner kind="ok" onClose={() => setOk(null)}>
          {ok}
        </StatusBanner>
      )}
      {err && (
        <StatusBanner kind="err" onClose={() => setErr(null)}>
          {err}
        </StatusBanner>
      )}

      {housed && !view.dead && (
        <div style={{ marginTop: 2 }}>
          {!confirmOut ? (
            <button
              type="button"
              className="btn ghost small"
              disabled={!!busy}
              onClick={() => setConfirmOut(true)}
            >
              Aus Haus ausziehen
            </button>
          ) : (
            <div className="row wrap">
              <span className="xs warn-text">Wirklich ausziehen? (Ohne Haus nicht pflegbar)</span>
              <button
                type="button"
                className="btn danger small"
                disabled={!!busy}
                onClick={() => move("Ausziehen", "moveOut", [view.id])}
              >
                Ja, ausziehen
              </button>
              <button type="button" className="btn ghost small" onClick={() => setConfirmOut(false)}>
                Abbrechen
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Haus-Gruppe fuer einen Besitzer */
function HouseGroupCard({
  house,
  pets,
  owner,
}: {
  house: HouseView;
  pets: PetBundle[];
  owner: Address;
}) {
  const chainId = useChainId();
  const scan = useScan(chainId, house.id);
  const t = tierInfo(house.tier);
  const minsLeft = scan ? Math.max(0, Math.ceil((scan.expiresAt - Date.now()) / 60000)) : 0;
  const pct = scan ? Math.max(4, Math.min(100, Math.round(((scan.expiresAt - Date.now()) / (SCAN_TTL_MIN * 60000)) * 100))) : 0;
  const hasCareable = pets.some((b) => !b.view.dead && !b.view.egg);

  return (
    <section className={`house-group ${scan ? "unlocked" : ""}`}>
      <div className="house-group-head">
        <div className="row">
          <PixelIcon name="house" size={24} />
          <div>
            <strong className="pixel-font small">
              {t.name} #{house.id.toString()}
            </strong>
            <div className="row xs muted">
              <SlotPips used={house.occupants} total={t.capacity} />
              <span>
                {house.occupants}/{t.capacity}
              </span>
            </div>
          </div>
        </div>
        {scan ? (
          <span className="badge ok row">
            <PixelIcon name="unlock" size={12} /> Entsperrt · {minsLeft}m
          </span>
        ) : (
          <span className="badge danger row">
            <PixelIcon name="lock" size={12} /> Gesperrt
          </span>
        )}
      </div>

      <div className="house-group-body">
        {scan ? (
          <div>
            <div className="bar">
              <div style={{ width: `${pct}%`, backgroundColor: "var(--ok)" }} />
            </div>
          </div>
        ) : hasCareable ? (
          <div className="card subtle mb-0" style={{ borderColor: "var(--accent)" }}>
            <div className="small">
              <strong>Haus entsperren:</strong> Halte die Rückseite deines Handys an den NFC-Chip von{" "}
              <strong>Haus #{house.id.toString()}</strong>. Danach kannst du 15 Minuten lang pflegen.
            </div>
          </div>
        ) : null}

        {pets.map((b) => (
          <PocketPetCard
            key={b.view.id.toString()}
            bundle={b}
            owner={owner}
            houseId={house.id}
            scanKey={scan?.key ?? null}
            targets={[]}
          />
        ))}
      </div>
    </section>
  );
}

/** Alle Pets eines freigegebenen Kontos, sauber nach Haeusern gruppiert */
const ALERT_OPTIONS: { mode: AlertMode; label: string }[] = [
  { mode: "all", label: "Alle" },
  { mode: "near", label: "Nur in der Nähe" },
  { mode: "off", label: "Aus" },
];

/** Turnier- & Duell-Benachrichtigungen (Android Native Push + iOS Home-Screen PWA / Web Push) */
function TurnierAlarmCard({ owners }: { owners: string[] }) {
  const [mode, setMode] = useState<AlertMode>(getAlertMode);
  const [zone, setZone] = useState<string | null>(getAlertZone);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  const iosNeedsInstall = !isNative && isIosDevice() && !isStandalonePwa();
  const webUnsupported = !isNative && !iosNeedsInstall && !isWebPushSupported();

  async function choose(next: AlertMode) {
    setBusy(true);
    setMsg(null);
    try {
      const z = await applyAlertMode(next);
      setMode(next);
      setZone(z);
      if (next !== "off" && owners.length > 0) {
        subscribePlayerTopics(owners);
      }
      if (next === "off") setMsg({ kind: "ok", text: "Benachrichtigungen ausgeschaltet." });
      else if (!z && next === "near") setMsg({ kind: "warn", text: "Standort nicht verfügbar – ohne Standort gibt es keine Meldungen „in der Nähe“. Erlaube den Standort oder wähle „Alle“." });
      else setMsg({ kind: "ok", text: next === "all" ? "Du wirst bei jedem neuen Turnier & 1v1-Duell benachrichtigt." : `Du wirst bei Turnieren in deiner Zone ${z} & bei 1v1-Duellen benachrichtigt.` });
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h3>Benachrichtigungen</h3>
      {iosNeedsInstall ? (
        <StatusBanner kind="info">
          <div className="stack-sm">
            <strong>Push-Nachrichten auf dem iPhone aktivieren:</strong>
            <ol className="xs mb-0" style={{ paddingLeft: 18, margin: 0, display: "grid", gap: 3 }}>
              <li>
                Tippe unten in Safari auf <strong>Teilen</strong> (Viereck mit Pfeil nach oben).
              </li>
              <li>
                Wähle <strong>„Zum Home-Bildschirm“</strong> → <strong>Hinzufügen</strong>.
              </li>
              <li>
                Öffne BDL Pets über das neue <strong>App-Icon</strong> und tippe hier auf <strong>„Alle“</strong>.
              </li>
            </ol>
          </div>
        </StatusBanner>
      ) : webUnsupported ? (
        <p className="xs muted mb-0">
          Dieser Browser unterstützt keine Push-Benachrichtigungen.
        </p>
      ) : (
        <>
          <div className="row wrap">
            {ALERT_OPTIONS.map((o) => (
              <button
                key={o.mode}
                className={`btn small ${mode === o.mode ? "" : "ghost"}`}
                disabled={busy}
                onClick={() => choose(o.mode)}
              >
                {o.label}
              </button>
            ))}
          </div>
          <p className="xs muted mt-1 mb-0">
            Neues Turnier oder 1v1-Duell-Herausforderung → Nachricht aufs Handy, auch wenn die App zu ist.
            {zone ? ` „In der Nähe“ = deine Zone ${zone} (ca. 20–40 km), aktualisiert bei jedem Öffnen der App.` : ""}
          </p>
        </>
      )}
      {msg && (
        <div className="mt-1">
          <StatusBanner kind={msg.kind} onClose={() => setMsg(null)}>
            {msg.text}
          </StatusBanner>
        </div>
      )}
    </section>
  );
}

function OwnerCareView({ owner, scanTick }: { owner: Address; scanTick: number }) {
  const chainId = useChainId();
  const { data: ids } = useMyPets(owner);

  const { data: grouped, isLoading } = useChainQuery(
    ["companionGrouped", owner, ids?.join(","), scanTick],
    async (pc, c) => {
      const bundles: PetBundle[] = [];
      for (const pid of ids!) {
        const [view, houseId, mood] = await Promise.all([
          loadPet(pc, c, pid),
          pc.readContract({ ...c.PetHouse, functionName: "houseOf", args: [pid] }) as Promise<bigint>,
          pc.readContract({ ...c.PetHouse, functionName: "moodOf", args: [pid] }) as Promise<bigint>,
        ]);
        if (view) bundles.push({ view, houseId, mood: Number(mood) });
      }

      const houseIds = [...new Set(bundles.filter((b) => b.houseId > 0n).map((b) => b.houseId))];
      const houses = (await Promise.all(houseIds.map((hid) => loadHouse(pc, c, hid))))
        .filter((h): h is HouseView => !!h)
        // Entsperrte (gerade gescannte) Haeuser immer ganz nach oben -> kein Scrollen noetig!
        .sort((a, b) => {
          const sa = loadScan(chainId, a.id) ? 1 : 0;
          const sb = loadScan(chainId, b.id) ? 1 : 0;
          return sb - sa || Number(a.id - b.id);
        });

      // Gescannte eigene Haeuser mit freiem Platz (fuer obdachlose Pets) + fremde Haeuser (fuer NFC-Playdates)
      const targets: { id: bigint; tier: number }[] = [];
      const playdateHosts: { house: HouseView; key: `0x${string}`; hostPet: PetView }[] = [];
      for (const s of listScans(chainId)) {
        const h = await loadHouse(pc, c, s.houseId);
        if (!h) continue;
        if (h.owner.toLowerCase() === owner.toLowerCase()) {
          if (h.occupants < tierInfo(h.tier).capacity) targets.push({ id: h.id, tier: h.tier });
        } else {
          // Fremdes Haus: erstes lebendes Gastgeber-Pet finden
          const logs = await pc.getContractEvents({
            address: c.PetHouse.address,
            abi: c.PetHouse.abi,
            eventName: "MovedIn",
            args: { houseId: h.id },
            fromBlock: 0n,
          });
          const candIds = [...new Set(logs.map((l) => (l as unknown as { args: { petId: bigint } }).args.petId))];
          for (const cid of candIds) {
            const cur = (await pc.readContract({ ...c.PetHouse, functionName: "houseOf", args: [cid] })) as bigint;
            if (cur !== h.id) continue;
            const hv = await loadPet(pc, c, cid);
            if (hv && !hv.egg && !hv.dead) {
              playdateHosts.push({ house: h, key: s.key, hostPet: hv });
              break;
            }
          }
        }
      }

      const homeless = bundles.filter((b) => b.houseId === 0n);
      return { houses, bundles, homeless, targets, playdateHosts };
    },
    !!ids,
  );

  const c = useContracts();
  const pc = usePublicClient();
  const qc = useQueryClient();
  const [pdBusy, setPdBusy] = useState<string | null>(null);
  const [pdMsg, setPdMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  if (isLoading || !grouped) return <p className="muted small">Lade deine Pets…</p>;

  if (grouped.bundles.length === 0) {
    return (
      <section className="card highlight" style={{ textAlign: "center" }}>
        <div style={{ fontSize: "2.2rem" }}></div>
        <h3>Noch keine Pets</h3>
        <p className="small muted mb-0">
          Schlüpfe dein erstes Pet am PC auf der Startseite – danach erscheint es automatisch hier!
        </p>
      </section>
    );
  }

  const living = grouped.bundles.filter((b) => !b.view.egg && !b.view.dead);

  async function doPlaydate(visitorPet: PetView, host: { house: HouseView; key: `0x${string}`; hostPet: PetView }) {
    if (!c?.PetProgression || !pc) {
      setPdMsg({ kind: "err", text: "PetProgression-Contract ist auf diesem Netzwerk noch nicht deployed." });
      return;
    }
    setPdMsg(null);
    setPdBusy(`Playdate mit ${host.hostPet.name}…`);
    try {
      const block = await pc.getBlock();
      const day = block.timestamp / 86400n;
      const expiry = block.timestamp + 1800n;
      const sig = await privateKeyToAccount(host.key).signTypedData({
        domain: { name: "BDL Pet Games", version: "1", chainId, verifyingContract: c.PetProgression.address },
        types: {
          Playdate: [
            { name: "visitor", type: "address" },
            { name: "visitorPetId", type: "uint256" },
            { name: "hostHouseId", type: "uint256" },
            { name: "day", type: "uint256" },
            { name: "expiry", type: "uint256" },
          ],
        },
        primaryType: "Playdate",
        message: {
          visitor: owner,
          visitorPetId: visitorPet.id,
          hostHouseId: host.house.id,
          day,
          expiry,
        },
      });
      const chain = config.chains.find((x) => x.id === chainId)!;
      await sendAsCaretaker({
        pc,
        chain,
        target: c.PetProgression,
        functionName: "playdate",
        args: [visitorPet.id, host.hostPet.id, host.house.id, expiry, sig],
      });
      await qc.invalidateQueries();
      setPdMsg({
        kind: "ok",
        text: `Playdate erfolgreich! ${visitorPet.name} & ${host.hostPet.name} erhalten je +30 XP + Freundschafts-Souvenir!`,
      });
    } catch (e) {
      setPdMsg({ kind: "err", text: friendlyCaretakerError(e) });
    } finally {
      setPdBusy(null);
    }
  }

  return (
    <>
      {grouped.playdateHosts.length > 0 && living.length > 0 && (
        <section className="card highlight stack-sm">
          <div className="row between">
            <strong className="pixel-font small">Soziales NFC-Playdate!</strong>
            <span className="badge ok">+30 XP &amp; Souvenir</span>
          </div>
          {pdBusy && <TxStatus pending={pdBusy} error={null} />}
          {pdMsg && (
            <StatusBanner kind={pdMsg.kind} onClose={() => setPdMsg(null)}>
              {pdMsg.text}
            </StatusBanner>
          )}
          {grouped.playdateHosts.map((host) => (
            <div key={host.house.id.toString()} className="card subtle mb-0 stack-sm">
              <div className="row">
                <img src={host.hostPet.image} alt={host.hostPet.name} width={44} height={44} className="pixel" />
                <div className="grow">
                  <strong className="small">
                    Zu Besuch bei Haus #{host.house.id.toString()} ({host.hostPet.name})
                  </strong>
                  <div className="xs muted">Beide Pets erhalten +30 XP &amp; ein gemeinsames Souvenir-Item!</div>
                </div>
              </div>
              <button
                type="button"
                className="btn primary full small"
                disabled={!!pdBusy}
                onClick={() => doPlaydate(living[0].view, host)}
              >
                Playdate mit {living[0].view.name} starten
              </button>
            </div>
          ))}
        </section>
      )}

      {grouped.houses.map((house) => (
        <HouseGroupCard
          key={house.id.toString()}
          house={house}
          pets={grouped.bundles.filter((b) => b.houseId === house.id)}
          owner={owner}
        />
      ))}

      {grouped.homeless.length > 0 && (
        <section className="house-group">
          <div className="house-group-head">
            <strong className="pixel-font small">Pets ohne Haus ({grouped.homeless.length})</strong>
            <span className="badge danger">Nicht pflegbar</span>
          </div>
          <div className="house-group-body">
            {grouped.homeless.map((b) => (
              <PocketPetCard
                key={b.view.id.toString()}
                bundle={b}
                owner={owner}
                houseId={0n}
                scanKey={null}
                targets={grouped.targets}
              />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/** KI-Taktikkampf-Tab fuer die Handy-App (Caretaker zahlt kleine Kampf-Gebuehr direkt aus Pflege-Guthaben) */
function OwnerBattleView({ owner }: { owner: Address }) {
  const { data: ids } = useMyPets(owner);
  const { data: pets } = useChainQuery<PetView[]>(
    ["companionBattlePets", owner, ids?.join(",")],
    async (pc, ct) =>
      (await Promise.all(ids!.map((id) => loadPet(pc, ct, id)))).filter((v): v is PetView => !!v && !v.egg && !v.dead),
    !!ids,
  );
  const [selectedId, setSelectedId] = useState<string>("");
  const [subTab, setSubTab] = useState<"duels" | "bosses">("duels");
  const active = pets?.find((p) => p.id.toString() === selectedId) ?? pets?.[0] ?? null;

  if (!pets) return <p className="muted small">Lade deine Pets…</p>;
  if (!active) return <p className="muted small">Kein lebendes Pet zum Kämpfen verfügbar.</p>;

  return (
    <div className="stack">
      {/* Sauberer Modus-Umschalter: 1v1-Duelle zuerst, dann KI-Bosse */}
      <div className="arena-tabs" role="tablist" aria-label="Kampf-Modus">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "duels"}
          className={`arena-tab ${subTab === "duels" ? "active" : ""}`}
          onClick={() => setSubTab("duels")}
        >
          <PixelIcon name="duel" size={16} />
          <span>1v1-Duelle</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "bosses"}
          className={`arena-tab ${subTab === "bosses" ? "active" : ""}`}
          onClick={() => setSubTab("bosses")}
        >
          <PixelIcon name="sword" size={16} />
          <span>PvE-Bosse</span>
        </button>
      </div>

      {subTab === "bosses" ? (
        <section className="card stack-sm">
          {pets.length > 1 && (
            <div className="row wrap" style={{ gap: 6 }}>
              {pets.map((p) => (
                <button
                  key={p.id.toString()}
                  type="button"
                  className={`duel-pet-pill ${p.id === active.id ? "active" : ""}`}
                  onClick={() => setSelectedId(p.id.toString())}
                >
                  <img src={p.image} alt={p.name} className="pixel" width={20} height={20} />
                  <span>{p.name}</span>
                  <span className="xs muted">Lv {Number(p.pet.level)}</span>
                </button>
              ))}
            </div>
          )}
          <BattleArena pet={active} owner={owner} mode="caretaker" />
        </section>
      ) : (
        <section className="card stack-sm">
          <DuelPanel pet={active} pets={pets} onSelectPet={setSelectedId} owner={owner} mode="caretaker" />
        </section>
      )}
    </div>
  );
}

/** Liste aller eigenen Haeuser fuer den NFC-Tab (inkl. Entsperrt-Status) */
function NfcHousesList({ owners, scanTick }: { owners: Address[]; scanTick: number }) {
  const chainId = useChainId();
  const { data: houses } = useChainQuery(
    ["companionAllHouses", owners.join(","), scanTick],
    async (pc, c) => {
      const seen = new Set<string>();
      const out: HouseView[] = [];
      for (const owner of owners) {
        const logs = await pc.getContractEvents({
          address: c.PetHouse.address,
          abi: c.PetHouse.abi,
          eventName: "Transfer",
          args: { to: owner },
          fromBlock: 0n,
        });
        for (const l of logs) {
          const hid = (l as unknown as { args: { tokenId: bigint } }).args.tokenId;
          const k = hid.toString();
          if (seen.has(k)) continue;
          seen.add(k);
          const h = await loadHouse(pc, c, hid);
          if (h && h.owner.toLowerCase() === owner.toLowerCase()) out.push(h);
        }
      }
      return out.sort((a, b) => {
        const sa = loadScan(chainId, a.id) ? 1 : 0;
        const sb = loadScan(chainId, b.id) ? 1 : 0;
        return sb - sa || Number(a.id - b.id);
      });
    },
    owners.length > 0,
  );

  if (!houses) return <p className="muted small mb-0">Lade deine Häuser…</p>;
  if (houses.length === 0) {
    return <p className="muted small mb-0">Noch keine Häuser in deinem Konto.</p>;
  }
  return (
    <div className="stack-sm">
      {houses.map((h) => {
        const t = tierInfo(h.tier);
        const s = loadScan(chainId, h.id);
        const mins = s ? Math.max(0, Math.ceil((s.expiresAt - Date.now()) / 60000)) : 0;
        return (
          <div key={h.id.toString()} className="card subtle mb-0 stack-sm">
            <div className="row">
              <span style={{ fontSize: "1.45rem" }}>{t.emoji}</span>
              <div>
                <strong className="small">
                  {t.name} #{h.id.toString()}
                </strong>
                <div className="row xs muted">
                  <SlotPips used={h.occupants} total={t.capacity} />
                  <span>
                    {h.occupants}/{t.capacity} belegt
                  </span>
                </div>
              </div>
            </div>
            <div>
              {s ? (
                <span className="badge ok">Entsperrt · {mins}m</span>
              ) : (
                <span className="badge">Bereit zum Scannen</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function Companion() {
  const [identity, setIdentity] = useState(0);
  const me = caretakerAddress();
  void identity;
  const chainId = useChainId();
  const c = useContracts();
  const pair = usePair("phone");
  const [tab, setTab] = useState<TabId>("care");
  const [handySub, setHandySub] = useState<"nfc" | "device">("nfc");
  const [banner, setBanner] = useState<{ kind: "ok" | "warn" | "err" | "info"; text: string } | null>(null);
  const [manual, setManual] = useState("");
  const [scanTick, setScanTick] = useState(0);
  const [copied, setCopied] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const pc = usePublicClient();
  // Turnier-Push: Themen beim Start mit aktuellem Standort erneuern
  useEffect(refreshAlerts, []);
  const { data: bal } = useBalance({ address: me });
  const {
    data: grants,
    error: grantsError,
    refetch,
  } = useChainQuery<Grant[]>(["grants", me], (pc, c) => loadGrants(pc, c, me));

  // Persoenliche Duell-Push-Topics fuer verbundene Konten abonnieren
  useEffect(() => {
    if (grants && grants.length > 0) subscribePlayerTopics(grants.map((g) => g.owner));
  }, [grants]);

  async function pairFromInput() {
    const cleaned = manual.replace(/\s+/g, "").trim();
    try {
      if (/^\d{8}$/.test(cleaned)) {
        const { pair: id } = await claimPairCode(cleaned);
        await register(id);
      } else {
        const id = pairIdFrom(cleaned);
        if (!id || !isPairId(id)) {
          throw new Error("Bitte gib den 8-stelligen Zahlen-Code vom PC ein (oder füge den Kopplungs-Link ein).");
        }
        await register(id);
      }
      setManual("");
    } catch (e) {
      setBanner({ kind: "err", text: (e as Error).message });
    }
  }

  function doLogout() {
    resetCaretakerKey();
    clearPhonePair();
    for (const k of Object.keys(localStorage)) if (k.startsWith("bdl.scan.")) localStorage.removeItem(k);
    setBanner({ kind: "info", text: "Abgemeldet. Du kannst jetzt ein neues Konto verbinden." });
    setConfirmLogout(false);
    setTab("care");
    setIdentity((n) => n + 1);
  }

  async function register(id: string) {
    setPhonePair(id);
    try {
      await phoneRegister(id, me);
      setBanner({
        kind: "ok",
        text: `Mit dem PC verbunden! Prüfe am PC den Code ${fingerprint(me)} und klicke dort auf „Handy freigeben“.`,
      });
    } catch (e) {
      setBanner({
        kind: "err",
        text: `${(e as Error).message}. Bitte am PC einen neuen QR-Code / Code erzeugen.`,
      });
    }
  }

  // Links: NFC-Chip /house/<id>#k=<key> und Kopplungs-QR /phone#p=<id>
  useEffect(() => {
    return onOpenUrl(async (url) => {
      const p = /p=([0-9a-f]{32})/.exec(url.hash);
      if (url.pathname === "/phone" && p) return register(p[1]);
      const h = /^\/house\/(\d+)$/.exec(url.pathname);
      const k = /k=(?:0x)?([0-9a-fA-F]{64})/.exec(url.hash);
      if (!h || !k || !pc || !c) return;
      const houseId = BigInt(h[1]);
      const key = `0x${k[1]}` as const;
      const house = await loadHouse(pc, c, houseId);
      if (!house) {
        setBanner({
          kind: "err",
          text: `Haus #${houseId} existiert auf diesem Netzwerk nicht. Der NFC-Chip gehört evtl. zu einer älteren Test-Version.`,
        });
      } else if (keyAddress(key).toLowerCase() === house.tag.toLowerCase()) {
        saveScan(chainId, houseId, key);
        setScanTick((n) => n + 1);
        setTab("care");
        setBanner({ kind: "ok", text: `Haus #${houseId} entsperrt! Du kannst jetzt 15 Minuten lang pflegen.` });
      } else {
        setBanner({
          kind: "err",
          text: `Dieser NFC-Chip passt nicht zu Haus #${houseId}. Bitte wende dich an den Haus-Besitzer oder Admin.`,
        });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pc, c, chainId]);

  // Countdown aktualisieren
  useEffect(() => {
    const t = setInterval(() => setScanTick((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);

  // Waehrend des Wartens auf PC-Freigabe automatisch alle 5s neu pruefen
  useEffect(() => {
    if (!pair || (grants && grants.length > 0)) return;
    const t = setInterval(() => refetch(), 5000);
    return () => clearInterval(t);
  }, [pair, grants, refetch]);

  const scans = listScans(chainId);
  const connected = !!grants && grants.length > 0;
  const lowGas = connected && bal !== undefined && bal.value < 500_000_000_000_000n; // < 0.0005 ETH

  return (
    <div className="app companion-shell">
      <header className="topbar">
        <span className="logo">
          <PixelIcon name="egg" size={20} />
          <span>BDL Pets</span>
        </span>
        <span className={`badge ${connected ? "ok" : "gold"} row`}>
          {connected ? (
            <>
              <PixelIcon name="phone" size={12} /> Code {fingerprint(me)}
            </>
          ) : (
            "Nicht verbunden"
          )}
        </span>
      </header>

      <main>
        {banner && (
          <div className="companion-sticky-notif">
            <StatusBanner kind={banner.kind} onClose={() => setBanner(null)}>
              {banner.text}
            </StatusBanner>
          </div>
        )}

        <IosHints />

        {lowGas && (
          <StatusBanner kind="warn">
            <strong>Pflege-Guthaben fast leer!</strong> Öffne am PC „Handy bereit“ und lade etwas Test-ETH nach.
          </StatusBanner>
        )}

        {!c ? (
          <StatusBanner kind="err">Auf diesem Netzwerk (Chain {chainId}) ist BDL Pets nicht verfügbar.</StatusBanner>
        ) : grantsError && !grants ? (
          <section className="card warn">
            <p className="small">Keine Verbindung zum Server. Prüfe dein Internet / WLAN.</p>
            <button className="btn primary small" onClick={() => refetch()}>
              Nochmal versuchen
            </button>
          </section>
        ) : !grants ? (
          <section className="card" style={{ textAlign: "center", padding: 28 }}>
            <div style={{ fontSize: "2rem" }}></div>
            <p className="muted small mb-0">Verbinde mit BDL Pets…</p>
          </section>
        ) : !connected ? (
          /* -------------------- Gefuehrtes Onboarding (noch nicht gekoppelt) -------------------- */
          <section className="card hero stack">
            <div className="row">
              <img
                src="/gallery/01.svg"
                alt="BDL Pet"
                width={58}
                height={58}
                className="pixel"
                style={{ borderRadius: 6, border: "2px solid var(--accent)", background: "#131026" }}
              />
              <div>
                <h2 style={{ margin: 0, color: "var(--accent)" }}>Handy verbinden</h2>
                <div className="xs muted">Einmal einrichten – danach 30 Tage einfach pflegen!</div>
              </div>
            </div>

            {pair && (
              <StatusBanner kind="info">
                <strong>Warte auf Bestätigung am PC…</strong>
                <div className="xs mt-1">
                  Prüfe am PC, ob dort der Code <strong>{fingerprint(me)}</strong> steht, und klicke auf{" "}
                  <strong>„Handy jetzt freigeben“</strong>.
                </div>
                <button className="btn secondary small mt-1" onClick={() => refetch()}>
                  Status jetzt prüfen
                </button>
              </StatusBanner>
            )}

            <div className="card subtle mb-0" style={{ textAlign: "center" }}>
              <div className="xs muted">Dein Sicherheits-Code für den PC:</div>
              <div style={{ margin: "8px 0" }}>
                <span className="code-display">{fingerprint(me)}</span>
              </div>
              <div className="xs muted">Diesen Code zeigst du in Schritt 3 mit dem PC ab.</div>
            </div>

            <div className="stack-sm">
              <div className="onboarding-step">
                <span className="step-num">1</span>
                <div className="small">
                  Öffne BDL Pets am <strong>PC</strong> und klicke oben auf <strong>„Handy koppeln“</strong>.
                </div>
              </div>
              <div className="onboarding-step">
                <span className="step-num">2</span>
                <div className="small">
                  <strong>QR-Code</strong> mit der Kamera scannen – <em>oder</em> den <strong>8-stelligen Code</strong>{" "}
                  vom PC hier unten eintippen:
                </div>
              </div>
            </div>

            <div className="stack-sm">
              <input
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                placeholder="8-stelliger Code (z.B. 1234 5678)"
                inputMode="numeric"
                style={{ fontSize: "1.1rem", textAlign: "center", letterSpacing: "0.1em" }}
              />
              <button className="btn primary full" disabled={!manual.trim()} onClick={pairFromInput}>
                Mit PC verbinden
              </button>
            </div>
          </section>
        ) : (
          /* -------------------- Haupt-App mit 3 klaren Tabs -------------------- */
          <>
            {tab === "care" && (
              <div>
                {grants.map((g) => (
                  <OwnerCareView key={g.owner} owner={g.owner} scanTick={scanTick} />
                ))}
              </div>
            )}

            {tab === "battle" && (
              <div className="stack">
                {grants.map((g) => (
                  <OwnerBattleView key={g.owner} owner={g.owner} />
                ))}
              </div>
            )}

            {tab === "settings" && (
              <div className="stack">
                <div className="row wrap" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className={`chip ${handySub === "nfc" ? "active" : ""}`}
                    onClick={() => setHandySub("nfc")}
                  >
                    <PixelIcon name="nfc" size={14} /> NFC &amp; Häuser ({scans.length})
                  </button>
                  <button
                    type="button"
                    className={`chip ${handySub === "device" ? "active" : ""}`}
                    onClick={() => setHandySub("device")}
                  >
                    <PixelIcon name="gear" size={14} /> Gerät &amp; Push
                  </button>
                </div>

                {handySub === "nfc" ? (
                  <>
                    <section className="card highlight">
                      <h3>NFC-Chip scannen</h3>
                      <p className="small mb-0">
                        Halte einfach {isWebCompanion() ? <>den <strong>oberen Rand deines iPhones</strong></> : <>die <strong>Rückseite deines Handys</strong></>} an den NFC-Sticker unter deinem 3D-Haus.
                        {isWebCompanion() && " Tippe dann auf die Mitteilung, die erscheint."}
                        {" "}Die App erkennt das Haus automatisch und schaltet die Pflege für <strong>15 Minuten</strong> frei.
                      </p>
                    </section>

                    <section className="card">
                      <h3>Aktive Scans ({scans.length})</h3>
                      {scans.length === 0 ? (
                        <p className="muted small mb-0">
                          Gerade ist kein Haus entsperrt. Halte dein Handy an ein 3D-Haus, um loszulegen!
                        </p>
                      ) : (
                        <div className="stack-sm">
                          {scans.map((s) => {
                            const exp = loadScan(chainId, s.houseId)?.expiresAt ?? 0;
                            const mins = Math.max(0, Math.ceil((exp - Date.now()) / 60000));
                            const pct = Math.max(4, Math.min(100, Math.round(((exp - Date.now()) / (SCAN_TTL_MIN * 60000)) * 100)));
                            return (
                              <div key={s.houseId.toString()} className="card subtle mb-0">
                                <div className="row between small">
                                  <strong>Haus #{s.houseId.toString()}</strong>
                                  <span className="badge ok">noch {mins} min</span>
                                </div>
                                <div className="bar mt-1">
                                  <div style={{ width: `${pct}%`, backgroundColor: "var(--ok)" }} />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                    <section className="card">
                      <h3>Deine Häuser</h3>
                      <NfcHousesList owners={grants.map((g) => g.owner)} scanTick={scanTick} />
                    </section>
                  </>
                ) : (
                  <>
                    <section className="card">
                      <h3>Verbundene Konten</h3>
                      {grants.map((g) => {
                        const days = Math.max(0, Math.ceil((g.until * 1000 - Date.now()) / 86_400_000));
                        return (
                          <div key={g.owner} className="card subtle mb-0 row between wrap">
                            <div>
                              <div className="small">
                                <strong>Konto {short(g.owner)}</strong>
                              </div>
                              <div className="xs muted">
                                Freigegeben bis {new Date(g.until * 1000).toLocaleDateString("de-CH")}
                              </div>
                            </div>
                            <span className={`badge ${days <= 3 ? "danger" : "ok"}`}>noch {days} Tage</span>
                          </div>
                        );
                      })}
                    </section>

                    <section className="card">
                      <h3>Pflege-Guthaben</h3>
                      <div className="row between">
                        <span className="small">Aktuelles Guthaben:</span>
                        <strong className={`pixel-font ${lowGas ? "warn-text" : "ok-text"}`}>
                          {bal ? `${Number(formatEther(bal.value)).toFixed(4)} ETH` : "…"}
                        </strong>
                      </div>
                      <p className="xs muted mt-1 mb-0">
                        Damit zahlt die App automatisch die kleinen Pflege- &amp; Kampf-Gebühren. Zum Aufladen am PC oben
                        auf „Handy“ klicken.
                      </p>
                    </section>

                    <TurnierAlarmCard owners={grants.map((g) => g.owner)} />

                    <section className="card">
                      <h3>Dieses Gerät</h3>
                      <p className="xs muted">
                        Dieses Handy darf <strong>nur deine Pets pflegen, kämpfen &amp; ein-/ausziehen</strong> – es kann
                        nichts verkaufen oder übertragen.
                      </p>
                      <div className="row between small">
                        <span>Geräte-Code:</span>
                        <strong>{fingerprint(me)}</strong>
                      </div>
                      <div className="row between wrap xs muted mt-1">
                        <code>{short(me)}</code>
                        <button
                          type="button"
                          className="btn ghost small"
                          onClick={() => {
                            navigator.clipboard?.writeText(me);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 2000);
                          }}
                        >
                          {copied ? "Kopiert" : "Adresse kopieren"}
                        </button>
                      </div>

                      <details className="tech-box">
                        <summary>Weiteres Konto koppeln / Abmelden</summary>
                        <div className="stack-sm">
                          <div className="row">
                            <input
                              className="grow"
                              value={manual}
                              onChange={(e) => setManual(e.target.value)}
                              placeholder="8-stelliger Code vom PC"
                            />
                            <button className="btn secondary small" disabled={!manual.trim()} onClick={pairFromInput}>
                              Koppeln
                            </button>
                          </div>

                          {!confirmLogout ? (
                            <button className="btn danger small" onClick={() => setConfirmLogout(true)}>
                              Handy abmelden
                            </button>
                          ) : (
                            <div className="card warn mb-0 stack-sm">
                              <span className="xs">
                                Wirklich abmelden? Das Handy bekommt einen neuen Schlüssel und muss danach am PC neu
                                freigegeben werden.
                              </span>
                              <div className="row wrap">
                                <button className="btn danger small" onClick={doLogout}>
                                  Ja, abmelden
                                </button>
                                <button className="btn ghost small" onClick={() => setConfirmLogout(false)}>
                                  Abbrechen
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </details>
                    </section>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {connected && (
        <nav className="bottom-nav" aria-label="App-Navigation">
          <button
            type="button"
            className={`bottom-nav-btn ${tab === "care" ? "active" : ""}`}
            onClick={() => setTab("care")}
          >
            <PixelIcon name="paw" size={20} />
            <span>Pflege</span>
          </button>
          <button
            type="button"
            className={`bottom-nav-btn ${tab === "battle" ? "active" : ""}`}
            onClick={() => setTab("battle")}
          >
            <PixelIcon name="sword" size={20} />
            <span>Kampf</span>
          </button>
          <button
            type="button"
            className={`bottom-nav-btn ${tab === "settings" ? "active" : ""}`}
            onClick={() => setTab("settings")}
          >
            <PixelIcon name="gear" size={20} />
            <span>Handy {scans.length > 0 ? `(${scans.length})` : ""}</span>
          </button>
        </nav>
      )}
    </div>
  );
}

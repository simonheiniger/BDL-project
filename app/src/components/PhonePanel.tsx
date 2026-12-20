import { createContext, useContext, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { useAccount, usePublicClient } from "wagmi";
import { formatEther, parseEther, type Address } from "viem";
import { useContracts } from "../contracts";
import { friendlyError, useChainQuery, useTx } from "../hooks";
import { Modal, StatusBanner, TxStatus, short } from "./common";
import { APK_URL } from "./AppGate";
import { clearPcPair, newPcPair, pairUrl, requestPairCode, usePair, usePhoneStatus } from "../relay";

const GRANT_DAYS = 30n;
const GAS_PRESETS = ["0", "0.01", "0.05"] as const;

const PhoneModalCtx = createContext<() => void>(() => {});
export const useOpenPhoneModal = () => useContext(PhoneModalCtx);

/** Findet on-chain das zuletzt aktiv freigegebene Handy dieses Accounts (funktioniert auch nach Browser-/PC-Wechsel!) */
export function useActiveCaretaker() {
  const { address } = useAccount();
  return useChainQuery<{ phone: Address; until: number } | null>(
    ["activeCaretaker", address],
    async (pc, c) => {
      const logs = await pc.getContractEvents({
        address: c.PetNFT.address,
        abi: c.PetNFT.abi,
        eventName: "CaretakerSet",
        args: { owner: address },
        fromBlock: 0n,
      });
      const seen = new Set<string>();
      const candidates: Address[] = [];
      for (let i = logs.length - 1; i >= 0; i--) {
        const who = (logs[i] as unknown as { args: { caretaker: Address } }).args.caretaker;
        const low = who.toLowerCase();
        if (!seen.has(low)) {
          seen.add(low);
          candidates.push(who);
        }
      }
      const now = Math.floor(Date.now() / 1000);
      for (const phone of candidates) {
        const until = Number(
          (await pc.readContract({
            address: c.PetNFT.address,
            abi: c.PetNFT.abi,
            functionName: "caretakerUntil",
            args: [address, phone],
          })) as bigint,
        );
        if (until > now) return { phone, until };
      }
      return null;
    },
    !!address,
  );
}

/** Liest on-chain ob der aktuell gekoppelte Caretaker aktiv ist + Restlaufzeit + Guthaben */
function useCaretakerInfo(phone: Address | null) {
  const { address } = useAccount();
  const { data: until } = useChainQuery(
    ["caretaker", address, phone],
    async (pc, c) =>
      Number((await pc.readContract({ ...c.PetNFT, functionName: "caretakerUntil", args: [address, phone] })) as bigint),
    !!address && !!phone,
  );
  const { data: bal } = useChainQuery(["caretakerBal", phone], (pc) => pc.getBalance({ address: phone! }), !!phone);
  const active = !!until && until * 1000 > Date.now();
  const daysLeft = until ? Math.max(0, Math.ceil((until * 1000 - Date.now()) / 86_400_000)) : 0;
  return { until, bal, active, daysLeft };
}

/** Schritt 3 / Verwaltung: Handy pruefen, freigeben & Guthaben nachladen */
function CaretakerAuth({ phone, onChangePhone }: { phone: Address; onChangePhone: () => void }) {
  const c = useContracts();
  const pc = usePublicClient();
  const tx = useTx();
  const [gas, setGas] = useState("0"); // Gebuehren zahlt die Gas-Tankstelle (api/gas.ts)
  const [customGas, setCustomGas] = useState(false);
  const { until, bal, active, daysLeft } = useCaretakerInfo(phone);

  const code = phone.slice(2, 6).toUpperCase();
  let gasWei: bigint | null = null;
  try {
    gasWei = parseEther(gas || "0");
  } catch {
    gasWei = null;
  }

  async function authorize() {
    if (!c || !pc || gasWei === null) return;
    const label = active ? "Verlängerung & Aufladung" : "Handy-Freigabe";
    tx.setError(null);
    tx.setPending(label);
    let now: bigint;
    try {
      now = (await pc.getBlock()).timestamp;
    } catch (e) {
      tx.setPending(null);
      tx.setError(friendlyError(e));
      return;
    }
    await tx.send(label, {
      ...c.PetNFT,
      functionName: "authorizeCaretaker",
      args: [phone, now + GRANT_DAYS * 86400n],
      value: gasWei,
    });
  }

  return (
    <div className="stack">
      <TxStatus {...tx} />
      {active ? (
        <div className="modal-section ok-section">
          <div className="modal-section-head">
            <span className="modal-section-title" style={{ color: "#c8ffd6" }}>
              Handy verbunden
            </span>
            <span className="badge ok">Startklar</span>
          </div>
          <div className="phone-kpi-grid">
            <div className="phone-kpi">
              <span className="phone-kpi-label">Gültig bis</span>
              <span className="phone-kpi-val">{new Date((until ?? 0) * 1000).toLocaleDateString("de-CH")}</span>
              <span className="xs" style={{ color: "#b6f7c6" }}>
                noch {daysLeft} Tage aktiv
              </span>
            </div>
            <div className="phone-kpi">
              <span className="phone-kpi-label">Pflege-Guthaben</span>
              <span className="phone-kpi-val">
                {bal !== undefined ? `${Number(formatEther(bal)).toFixed(4)} ETH` : "…"}
              </span>
              <span className="xs" style={{ color: "#b6f7c6" }}>
                direkt auf dem Handy
              </span>
            </div>
          </div>
          <p className="xs mb-0" style={{ color: "#c8ffd6" }}>
            Halte dein Handy einfach an ein 3D-Haus, um deine Pets dort zu füttern & pflegen.
          </p>
        </div>
      ) : (
        <div className="modal-section highlight-section">
          <div className="modal-section-head">
            <span className="modal-section-title" style={{ color: "var(--accent)" }}>
              Schritt 3: Code vergleichen
            </span>
          </div>
          <p className="small muted mb-0">
            Dein Handy hat sich gemeldet! Schau auf dein Handy-Display – steht dort genau dieser 4-stellige Code?
          </p>
          <div style={{ textAlign: "center", margin: "6px 0" }}>
            <span className="code-display">{code}</span>
          </div>
          <p className="xs muted mb-0">
            Dein Handy darf danach 30 Tage lang <strong>nur deine Pets pflegen & ein-/ausziehen</strong> – es kann nichts
            verkaufen oder verschenken.
          </p>
        </div>
      )}

      <div className="modal-section">
        <div className="modal-section-head">
          <span className="modal-section-title">
            {active ? "30 Tage verlängern" : "Extra-Guthaben (optional)"}
          </span>
          <span className="badge">{gas || "0"} ETH</span>
        </div>
        <p className="xs muted mb-0">
          Pflege-Gebühren übernimmt die BDL-Tankstelle automatisch – du musst nichts mitschicken. ETH nur für Duelle mit
          Einsatz am Handy. Achtung: Guthaben auf dem Handy geht verloren, wenn die App deinstalliert wird.
        </p>
        <div className="seg-grid">
          {GAS_PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              className={`seg-btn ${!customGas && gas === p ? "active" : ""}`}
              onClick={() => {
                setCustomGas(false);
                setGas(p);
              }}
            >
              {p === "0" ? "Keins" : `${p} ETH`}
            </button>
          ))}
          <button
            type="button"
            className={`seg-btn ${customGas ? "active" : ""}`}
            onClick={() => setCustomGas(true)}
          >
            Eigener
          </button>
        </div>
        {customGas && (
          <div className="row" style={{ gap: 8 }}>
            <input
              value={gas}
              onChange={(e) => setGas(e.target.value)}
              style={{ width: "8rem" }}
              inputMode="decimal"
              aria-label="Eigenes Guthaben in ETH"
            />
            <span className="xs muted">Test-ETH</span>
          </div>
        )}
        <button className="btn primary full" disabled={!c || !!tx.pending || gasWei === null} onClick={authorize}>
          {active ? (gasWei ? "+30 Tage verlängern + aufladen" : "+30 Tage verlängern") : "Code stimmt – Handy freigeben"}
        </button>
      </div>

      <details className="tech-box">
        <summary>Weitere Optionen (Handy wechseln / entfernen)</summary>
        <p className="xs muted mt-1">
          Geräte-Code: <strong>{code}</strong> · Handy-Adresse: <code>{short(phone)}</code>
        </p>
        {bal !== undefined && bal >= 100_000_000_000_000n && (
          <p className="xs warn-text">
            Auf diesem Handy liegen noch {Number(formatEther(bal)).toFixed(4)} ETH. Vor dem Wechsel in der Handy-App unter
            „Handy → Gerät &amp; Push → Pflege-Guthaben“ zurücksenden – sonst gehen sie mit dem alten Handy verloren.
          </p>
        )}
        <div className="row wrap">
          <button className="btn small" onClick={onChangePhone}>
            Anderes Handy koppeln
          </button>
          {active && (
            <button
              className="btn danger small"
              disabled={!c || !!tx.pending}
              onClick={() => tx.send("Handy-Freigabe widerrufen", { ...c!.PetNFT, functionName: "revokeCaretaker", args: [phone] })}
            >
              Freigabe beenden
            </button>
          )}
          <button className="btn ghost small" onClick={clearPcPair}>
            Verbindung zurücksetzen
          </button>
        </div>
      </details>
    </div>
  );
}

/** Gefuehrter 3-Schritt-Assistent fuer PC <-> Handy (Android-App bzw. iPhone in Safari) */
export function PhoneWizard({ houseId }: { houseId?: bigint }) {
  const pair = usePair("pc");
  const st = usePhoneStatus();
  const { data: onChainActive } = useActiveCaretaker();
  const [pairingNew, setPairingNew] = useState(false);
  const [step, setStep] = useState<1 | 2>(pair ? 2 : 1);
  const [qrPair, setQrPair] = useState<string | null>(null);
  const [qrApk, setQrApk] = useState<string | null>(null);
  const [code, setCode] = useState<{ pair: string; code: string; until: number } | null>(null);
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);
  const codeReqFor = useRef<string | null>(null);
  const [, tick] = useState(0);

  const apkFullUrl = `${location.origin}${APK_URL}`;
  const effectivePhone: Address | null = st.caretaker ?? (!pairingNew ? onChainActive?.phone ?? null : null);
  const { active: isAuthorized } = useCaretakerInfo(effectivePhone);
  const activeStep: 1 | 2 | 3 = effectivePhone ? 3 : step === 2 && pair ? 2 : 1;

  // APK-QR erzeugen fuer Schritt 1
  useEffect(() => {
    QRCode.toDataURL(apkFullUrl, { margin: 1, width: 180 }).then(setQrApk, () => setQrApk(null));
  }, [apkFullUrl]);

  // Kopplungs-QR erzeugen fuer Schritt 2
  useEffect(() => {
    if (!pair) return setQrPair(null);
    QRCode.toDataURL(pairUrl(pair), { margin: 1, width: 200 }).then(setQrPair, () => setQrPair(null));
  }, [pair]);

  // Countdown tick
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // 8-stelligen Code in Schritt 2 automatisch anfordern (via Ref ohne Cleanup-Race)
  useEffect(() => {
    if (activeStep !== 2 || !pair) return;
    if (code && code.pair === pair && code.until > Date.now()) return;
    if (codeReqFor.current === pair) return;
    codeReqFor.current = pair;
    setCodeErr(null);
    setCodeBusy(true);
    requestPairCode(pair)
      .then((r) => {
        setCode({ pair, code: r.code, until: Date.now() + r.ttl * 1000 });
      })
      .catch((e) => {
        setCodeErr((e as Error).message);
      })
      .finally(() => {
        setCodeBusy(false);
      });
  }, [activeStep, pair, code]);

  // Wenn ein neues Handy ueber den Relay reinkommt, pairingNew wieder beenden
  useEffect(() => {
    if (st.caretaker) setPairingNew(false);
  }, [st.caretaker]);

  async function refreshCode() {
    if (!pair) return;
    codeReqFor.current = pair;
    setCodeErr(null);
    setCodeBusy(true);
    try {
      const r = await requestPairCode(pair);
      setCode({ pair, code: r.code, until: Date.now() + r.ttl * 1000 });
    } catch (e) {
      setCodeErr((e as Error).message);
    } finally {
      setCodeBusy(false);
    }
  }

  function startConnectStep() {
    if (!pair) newPcPair();
    codeReqFor.current = null;
    setCodeErr(null);
    setStep(2);
  }

  function pairAnother() {
    setPairingNew(true);
    codeReqFor.current = null;
    setCode(null);
    setCodeErr(null);
    newPcPair();
    setStep(2);
  }

  const hasHouse = houseId !== undefined && st.houses.includes(Number(houseId));
  const validCode = code && code.pair === pair && code.until > Date.now() ? code : null;
  const codeLeft = validCode ? Math.max(0, Math.ceil((validCode.until - Date.now()) / 1000)) : 0;

  return (
    <div className="stack">
      <div className="stepper">
        <div className={`step-item ${activeStep === 1 ? "active" : "done"}`}>
          <span className="step-num">{activeStep > 1 ? "" : "1"}</span>
          <span>App holen</span>
        </div>
        <div className={`step-item ${activeStep === 2 ? "active" : activeStep > 2 ? "done" : ""}`}>
          <span className="step-num">{activeStep > 2 ? "" : "2"}</span>
          <span>Verbinden</span>
        </div>
        <div className={`step-item ${activeStep === 3 ? (isAuthorized ? "done" : "active") : ""}`}>
          <span className="step-num">{activeStep === 3 && isAuthorized ? "" : "3"}</span>
          <span>Freigeben</span>
        </div>
      </div>

      {activeStep === 3 && effectivePhone ? (
        <CaretakerAuth phone={effectivePhone} onChangePhone={pairAnother} />
      ) : activeStep === 1 ? (
        <div className="stack">
          <p className="small mb-0">
            Mit der <strong>BDL Pets Handy-App</strong> hältst du einfach dein Handy ans 3D-Haus und pflegst deine Pets
            mit einem Tipp – ganz ohne MetaMask am Handy.
          </p>
          <div className="modal-section">
            <div className="modal-section-head">
              <span className="modal-section-title">iPhone</span>
            </div>
            <p className="xs muted mb-0">
              Kein Download nötig – BDL Pets läuft direkt in Safari. Geh gleich weiter zu Schritt 2 und scanne den
              Kopplungs-QR mit der iPhone-Kamera. Für App-Icon &amp; Push-Nachrichten danach in Safari auf{" "}
              <strong>Teilen → „Zum Home-Bildschirm“</strong> tippen.
            </p>
          </div>
          <div className="modal-section">
            <div className="modal-section-head">
              <span className="modal-section-title">Android: App herunterladen</span>
            </div>
            <div className="row wrap start">
              {qrApk && (
                <img
                  src={qrApk}
                  alt="QR-Code zum App-Download"
                  width={148}
                  height={148}
                  style={{ background: "#fff", borderRadius: 6, padding: 4, border: "2px solid var(--line-bright)" }}
                />
              )}
              <div className="grow stack-sm">
                <p className="xs muted mb-0">
                  Scanne den QR-Code mit deiner Handy-Kamera (oder lade die Datei herunter) und installiere die App.
                </p>
                <div className="row wrap mt-1">
                  <a className="btn secondary small" href={APK_URL} download="bdl-pets.apk">
                    APK direkt laden
                  </a>
                </div>
              </div>
            </div>
          </div>
          <button className="btn primary full" onClick={startConnectStep}>
            App installiert / iPhone → Weiter zu Schritt 2
          </button>
        </div>
      ) : (
        <div className="stack">
          {st.online && (
            <StatusBanner kind="ok">
              Handy im Browser verbunden!
              {houseId !== undefined &&
                (hasHouse ? ` Haus #${houseId} ist gescannt – du kannst jetzt pflegen.` : ` Scanne jetzt den Chip von Haus #${houseId}.`)}
            </StatusBanner>
          )}
          <p className="small mb-0">
            Öffne die <strong>BDL Pets App</strong> auf deinem Handy. Verbinde sie auf eine dieser zwei Arten:
          </p>
          <div className="grid-2">
            <div className="modal-section" style={{ alignItems: "center", textAlign: "center" }}>
              <div className="modal-section-title" style={{ color: "var(--accent)" }}>
                Option A: QR scannen
              </div>
              {qrPair && (
                <img
                  src={qrPair}
                  alt="QR-Code zum Koppeln"
                  width={175}
                  height={175}
                  style={{ background: "#fff", borderRadius: 6, padding: 4, border: "2px solid var(--line-bright)" }}
                />
              )}
              <p className="xs muted mb-0">Mit der normalen Handy-Kamera scannen – öffnet die App.</p>
            </div>
            <div className="modal-section" style={{ justifyContent: "center", alignItems: "center", textAlign: "center" }}>
              <div className="modal-section-title" style={{ color: "var(--accent2)" }}>
                Option B: 8-stelliger Code
              </div>
              {validCode ? (
                <>
                  <div className="code-display" style={{ fontSize: "1.35rem", letterSpacing: "0.14em" }}>
                    {validCode.code.slice(0, 4)} {validCode.code.slice(4)}
                  </div>
                  <div className="xs muted">Gültig noch {codeLeft} Sekunden</div>
                </>
              ) : (
                <button className="btn secondary" disabled={codeBusy} onClick={refreshCode}>
                  {codeBusy ? "Erzeuge Code…" : "Neuen Code holen"}
                </button>
              )}
              {codeErr && <div className="xs warn-text">{codeErr}</div>}
              <p className="xs muted mb-0">In der App auf „Handy verbinden“ den Code eintippen.</p>
            </div>
          </div>
          <div className="row between wrap">
            <button className="btn ghost small" onClick={() => setStep(1)}>
              ← App-Download anzeigen
            </button>
            <span className="xs muted">Warte automatisch auf dein Handy…</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** Kompakter Status-Chip fuer Header & Hausseite: erkennt lokale Kopplung UND on-chain aktive Handys */
export function PhoneStatusChip({ onClick, houseId }: { onClick: () => void; houseId?: bigint }) {
  const st = usePhoneStatus();
  const { data: onChainActive } = useActiveCaretaker();
  const targetPhone = st.caretaker ?? onChainActive?.phone ?? null;
  const { active, daysLeft } = useCaretakerInfo(targetPhone);
  const scannedThis = houseId !== undefined && st.houses.includes(Number(houseId));

  if (targetPhone && active) {
    return (
      <button type="button" className="status-pill ok" onClick={onClick} title="Handy-Verbindung verwalten">
        <span>Handy bereit</span>
        <span className="xs">({daysLeft}d)</span>
      </button>
    );
  }
  if (st.caretaker && !active) {
    return (
      <button type="button" className="status-pill warn" onClick={onClick}>
        Handy freigeben!
      </button>
    );
  }
  if (st.online) {
    return (
      <button type="button" className="status-pill ok" onClick={onClick}>
        {scannedThis ? `Haus #${houseId} gescannt` : "Handy aktiv"}
      </button>
    );
  }
  return (
    <button type="button" className="status-pill" onClick={onClick}>
      Handy koppeln
    </button>
  );
}

/** Provider + globales Modal, damit jede Seite mit 1 Klick den Handy-Assistenten oeffnen kann */
export function PhoneModalProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <PhoneModalCtx.Provider value={() => setOpen(true)}>
      {children}
      <Modal open={open} title="Handy mit PC verbinden" onClose={() => setOpen(false)}>
        <PhoneWizard />
      </Modal>
    </PhoneModalCtx.Provider>
  );
}

/** Optional eingebettete Kurz-Karte */
export function PhonePanel({ houseId }: { houseId?: bigint }) {
  const openModal = useOpenPhoneModal();
  return (
    <section className="card row between wrap">
      <div className="grow">
        <strong className="pixel-font small">Handy-App zum Pflegen</strong>
        <p className="xs muted mb-0">Scanne dein 3D-Haus mit dem Handy, um deine Pets zu füttern und zu trainieren.</p>
      </div>
      <PhoneStatusChip onClick={openModal} houseId={houseId} />
    </section>
  );
}

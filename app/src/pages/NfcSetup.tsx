import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Chip, chipUrl, newChip, nfcSupported, parseWriteLink, readChip, writeChip, metamaskLink, hasWallet } from "../nfc";
import { StatusBanner } from "../components/common";

export default function NfcSetup() {
  const [params] = useSearchParams();
  const [houseId, setHouseId] = useState(params.get("house") ?? "");
  const [lock, setLock] = useState(false);
  const [chip, setChip] = useState<Chip | null>(null);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "err" | "busy"; text: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const supported = nfcSupported();
  const [job, setJob] = useState<{ url: string; houseId: string } | null>(null);

  useEffect(() => {
    const w = parseWriteLink(location.hash);
    if (w) {
      setJob(w);
      history.replaceState(null, "", location.pathname);
    }
  }, []);
  const idOk = /^[1-9]\d{0,9}$/.test(houseId);
  const statusRef = useRef<HTMLDivElement>(null);

  // Meldung sichtbar machen (auf dem Handy liegt sie sonst oft unterhalb des Bildschirms)
  useEffect(() => {
    if (status) statusRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [status]);

  /**
   * Schreiben + Bestaetigung. write() kehrt erst zurueck, wenn der Chip die Daten angenommen hat -> das ist die
   * Bestaetigung. Die Kontrolle per Lesen ist optional: Android meldet einen Sticker nur beim erneuten Heranhalten,
   * darum wartet sie hoechstens 8 s und blockiert nie.
   */
  async function writeAndConfirm(url: string, ok: string, verify: (back: string) => boolean) {
    abort.current?.abort();
    const ctl = (abort.current = new AbortController());
    setStatus({ kind: "busy", text: "📡 Halte jetzt den NFC-Sticker an die Rückseite deines Handys…" });
    try {
      await writeChip(url, { lock, signal: ctl.signal });
    } catch (e) {
      const err = e as Error;
      setStatus({ kind: "err", text: err.name === "AbortError" ? "Abgebrochen." : `Schreiben fehlgeschlagen: ${err.message}` });
      ctl.abort();
      return false;
    }
    navigator.vibrate?.(200);
    setStatus({ kind: "ok", text: `✅ ${ok} Zur Kontrolle kannst du den Sticker noch einmal kurz ans Handy halten.` });
    const timer = setTimeout(() => ctl.abort(), 8000);
    readChip(ctl.signal)
      .then((back) => {
        if (verify(back)) {
          navigator.vibrate?.([80, 60, 80]);
          setStatus({ kind: "ok", text: `✅ ${ok} Kontrolle bestanden – der Sticker ist geprüft.` });
        } else {
          setStatus({ kind: "err", text: "Kontrolle fehlgeschlagen: Der Sticker enthält nicht die erwartete URL. Bitte nochmal beschreiben." });
        }
      })
      .catch(() => {
        /* keine Kontrolle (Zeit abgelaufen) -> Schreiben war trotzdem erfolgreich */
      })
      .finally(() => {
        clearTimeout(timer);
        ctl.abort();
      });
    return true;
  }

  async function writeJob() {
    if (!job) return;
    await writeAndConfirm(
      job.url,
      `Sticker für Haus #${job.houseId} ist beschrieben! Am PC jetzt auf „✔ Chip ist beschrieben“ klicken.`,
      (back) => back === job.url,
    );
  }

  async function program() {
    const next = newChip();
    setChip(null);
    const done = await writeAndConfirm(chipUrl(houseId, next.key), "Sticker programmiert! Jetzt weiter zu Schritt 3 unten.", (back) =>
      back.includes(next.key.slice(2)),
    );
    if (done) setChip(next);
  }

  const setTagLink = chip ? `${location.origin}/house/${houseId}?settag=${chip.address}` : "";

  if (job) {
    return (
      <>
        <h2>📡 NFC-Chip für Haus #{job.houseId} beschreiben</h2>
        <section className="card stack">
          {!supported && (
            <StatusBanner kind="err">
              Dieser Browser unterstützt kein NFC-Schreiben. Bitte öffne diesen Link in <strong>Chrome auf Android</strong>{" "}
              mit eingeschaltetem NFC.
            </StatusBanner>
          )}
          <p className="small mb-0">
            Lege einen leeren NFC-Sticker (NTAG213/215/216) bereit, tippe auf <strong>„Chip beschreiben“</strong> und
            halte ihn an die Handy-Rückseite.
          </p>
          <label className="row small">
            <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} /> Chip danach dauerhaft
            sperren (nicht mehr überschreibbar)
          </label>
          <div className="row wrap">
            <button className="btn primary" disabled={!supported || status?.kind === "busy"} onClick={writeJob}>
              📡 Chip beschreiben
            </button>
            {status?.kind === "busy" && (
              <button className="btn ghost small" onClick={() => abort.current?.abort()}>
                Abbrechen
              </button>
            )}
          </div>
          {status && (
            <div ref={statusRef}>
              <StatusBanner kind={status.kind === "err" ? "err" : status.kind === "ok" ? "ok" : "info"}>
                {status.text}
              </StatusBanner>
            </div>
          )}
        </section>
      </>
    );
  }

  return (
    <>
      <div className="breadcrumb">
        <Link to="/">← Zurück zur Übersicht</Link>
      </div>
      <h2>📡 NFC-Chip neu programmieren</h2>
      <section className="card stack">
        {!supported && (
          <StatusBanner kind="warn">
            Dieser Browser kann keine NFC-Chips beschreiben. Dafür brauchst du <strong>Chrome auf Android</strong> mit
            aktiviertem NFC (über HTTPS). Alternativ kannst du die App „NFC Tools“ verwenden.
          </StatusBanner>
        )}
        <div className="stack-sm">
          <div className="onboarding-step">
            <span className="step-num">1</span>
            <div className="small">Haus-Nummer eingeben (z. B. <code>1</code>).</div>
          </div>
          <div className="onboarding-step">
            <span className="step-num">2</span>
            <div className="small">„Chip programmieren“ tippen und den Sticker an die Handy-Rückseite halten.</div>
          </div>
          <div className="onboarding-step">
            <span className="step-num">3</span>
            <div className="small">Danach auf der Haus-Seite „Neuen Chip übernehmen“ bestätigen.</div>
          </div>
        </div>

        <label className="row wrap">
          <strong>Haus #</strong>
          <input
            inputMode="numeric"
            value={houseId}
            onChange={(e) => setHouseId(e.target.value.trim())}
            placeholder="z.B. 1"
            style={{ width: "6.5rem" }}
          />
        </label>
        <label className="row small">
          <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} /> Chip danach sperren
          (kann dann nie wieder überschrieben werden)
        </label>
        <div className="row wrap">
          <button className="btn primary" disabled={!supported || !idOk || status?.kind === "busy"} onClick={program}>
            📡 Chip programmieren
          </button>
          {status?.kind === "busy" && (
            <button className="btn ghost small" onClick={() => abort.current?.abort()}>
              Abbrechen
            </button>
          )}
        </div>
        {status && (
          <div ref={statusRef}>
            <StatusBanner kind={status.kind === "err" ? "err" : status.kind === "ok" ? "ok" : "info"}>
              {status.text}
            </StatusBanner>
          </div>
        )}
      </section>

      {chip && (
        <section className="card highlight stack-sm">
          <h3 style={{ margin: 0 }}>Schritt 3: Neuen Chip im Haus aktivieren</h3>
          <p className="small mb-0">
            Wichtig: Öffne jetzt deine Haus-Seite und klicke dort auf <strong>„Neuen Chip übernehmen“</strong>, damit der
            Chip für Haus #{houseId} akzeptiert wird.
          </p>
          <div className="row wrap">
            {hasWallet() ? (
              <Link className="btn primary" to={`/house/${houseId}?settag=${chip.address}`}>
                🏠 Haus #{houseId} öffnen
              </Link>
            ) : (
              <a className="btn primary" href={metamaskLink(setTagLink)}>
                🦊 In MetaMask öffnen
              </a>
            )}
            <button
              className="btn secondary small"
              onClick={() => {
                navigator.clipboard?.writeText(setTagLink);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? "✔ Kopiert!" : "📋 Link kopieren"}
            </button>
          </div>
          <p className="xs muted mb-0">Chip-Adresse: <code>{chip.address}</code></p>
        </section>
      )}
    </>
  );
}

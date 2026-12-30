import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { useChainId } from "wagmi";
import { Share } from "@capacitor/share";
import type { Address, Hex } from "viem";
import { API_BASE, isNative } from "../native";
import { inviteAdminMessage, inviteLink } from "../invite";
import { IS_LIVE } from "../wagmi";
import { StatusBanner, short } from "./common";

type Invite = { code: string; usedBy: Address | null };
type Auth = { signer: Address; until: number; sig: Hex };

const shareText = "Komm zu BDL Pets! Mit diesem Link bekommst du Startguthaben. Am besten am PC mit MetaMask öffnen:";

/** Neue Einladung: Link teilen, kopieren oder per QR zeigen */
function FreshInvite({ code }: { code: string }) {
  const url = inviteLink(code);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    QRCode.toDataURL(url, { margin: 1, width: 200 }).then(setQr, () => setQr(null));
  }, [url]);
  const canShare = isNative || typeof navigator.share === "function";

  async function share() {
    try {
      if (isNative) await Share.share({ title: "BDL Pets", text: shareText, url, dialogTitle: "Einladung teilen" });
      else await navigator.share({ title: "BDL Pets", text: shareText, url });
    } catch {
      /* Teilen abgebrochen */
    }
  }

  return (
    <div className="card highlight mb-0 stack-sm">
      <strong>Einladung bereit</strong>
      <code>{url}</code>
      <div className="row wrap">
        {canShare && (
          <button type="button" className="btn primary small" onClick={share}>
            Teilen
          </button>
        )}
        <button
          type="button"
          className={`btn small ${canShare ? "secondary" : "primary"}`}
          onClick={() => {
            void navigator.clipboard?.writeText(url).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            });
          }}
        >
          {copied ? "Link kopiert!" : "Link kopieren"}
        </button>
      </div>
      {qr && (
        <img src={qr} alt="QR-Code mit Einladungslink" width={150} height={150} style={{ background: "#fff", borderRadius: 6, padding: 4 }} />
      )}
    </div>
  );
}

/** Freunde einladen (nur Besitzer der Contracts, am PC per Wallet oder mit dem freigegebenen Handy). Server: api/gas.ts */
export function InviteManager({ signer, sign }: { signer: Address; sign: (message: string) => Promise<Hex> }) {
  const chainId = useChainId();
  const auth = useRef<Auth | null>(null); // Unterschrift gilt 1 Stunde, nur im Speicher
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!IS_LIVE) return null;

  async function run(op: "inviteCreate" | "inviteList") {
    setBusy(true);
    setErr(null);
    try {
      const now = Math.floor(Date.now() / 1000);
      if (!auth.current || auth.current.signer !== signer || auth.current.until < now + 60) {
        const until = now + 3600;
        auth.current = { signer, until, sig: await sign(inviteAdminMessage(chainId, until)) };
      }
      const r = await fetch(`${API_BASE}/api/gas`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op, ...auth.current }),
      });
      const j = (await r.json().catch(() => ({}))) as { code?: string; invites?: Invite[]; error?: string };
      if (!r.ok) throw new Error(j.error ?? `Fehler ${r.status}`);
      setInvites(j.invites ?? []);
      if (op === "inviteCreate") setFresh(j.code ?? null);
    } catch (e) {
      const rejected = (e as { name?: string }).name === "UserRejectedRequestError" || /user rejected|denied/i.test((e as Error).message);
      setErr(rejected ? "Unterschrift abgelehnt – keine Einladung erstellt." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack-sm">
      <h3 style={{ margin: 0 }}>Freund einladen</h3>
      <p className="muted xs mb-0">
        Jede Einladung gilt einmal und bringt Startguthaben aus deiner Tankstelle. Ein Haus bekommt dein Freund separat von dir.
      </p>
      {err && (
        <StatusBanner kind="err" onClose={() => setErr(null)}>
          {err}
        </StatusBanner>
      )}
      <div className="row wrap">
        <button type="button" className="btn primary small" disabled={busy} onClick={() => run("inviteCreate")}>
          {busy ? "Moment…" : "Neue Einladung"}
        </button>
        <button type="button" className="btn ghost small" disabled={busy} onClick={() => run("inviteList")}>
          {invites ? "Aktualisieren" : "Bisherige anzeigen"}
        </button>
      </div>
      {fresh && <FreshInvite code={fresh} />}
      {invites?.length === 0 && <p className="muted small mb-0">Noch keine Einladungen erstellt.</p>}
      {invites?.map((i) => (
        <div key={i.code} className="row between wrap small">
          <code>{i.code}</code>
          {i.usedBy ? (
            <span className="ok-text xs">Eingelöst von {short(i.usedBy)}</span>
          ) : (
            <button type="button" className="btn ghost small" disabled={fresh === i.code} onClick={() => setFresh(i.code)}>
              Offen · zeigen
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

/** Einladungslink am Handy geoeffnet: Einloesen geht nur mit Wallet */
export function InviteOnPhone({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  if (!code) return null;
  return (
    <div className="card highlight stack-sm">
      <strong>Du bist eingeladen!</strong>
      <span className="small">
        Öffne diesen Link am <strong>PC mit MetaMask</strong> (oder im Browser der MetaMask-App), um dein Startguthaben zu holen. Die
        Handy-App brauchst du erst danach.
      </span>
      <code>{inviteLink(code)}</code>
      <button
        type="button"
        className="btn primary small"
        onClick={() => {
          void navigator.clipboard?.writeText(inviteLink(code)).then(() => setCopied(true));
        }}
      >
        {copied ? "Link kopiert!" : "Link kopieren"}
      </button>
    </div>
  );
}

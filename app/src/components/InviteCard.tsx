import { useState } from "react";
import { useAccount, useBalance, useChainId } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import { parseEther } from "viem";
import { IS_LIVE } from "../wagmi";
import { API_BASE } from "../native";
import { StatusBanner } from "./common";

const KEY = "bdl.invite";
const LOW = parseEther("0.00005");

/** Code aus dem Einladungslink (/?invite=BDL-…) merken, bis die Wallet verbunden ist */
export function savedInvite(): string {
  try {
    const url = new URL(location.href);
    const fromUrl = url.searchParams.get("invite");
    if (fromUrl) {
      localStorage.setItem(KEY, fromUrl.slice(0, 40));
      url.searchParams.delete("invite");
      history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

/** Startguthaben per Einladungscode (api/gas.ts). Sichtbar mit Einladungslink oder solange die Wallet fast leer ist. */
export function InviteCard() {
  const { address } = useAccount();
  const chainId = useChainId();
  const qc = useQueryClient();
  const { data: bal } = useBalance({ address, chainId });
  const [code, setCode] = useState(savedInvite);
  const [linked] = useState(() => !!code);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  if (!IS_LIVE || !address) return null;
  const done = msg?.kind === "ok";
  if (!done && !linked && (!bal || bal.value >= LOW)) return null;

  async function redeem() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`${API_BASE}/api/gas`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "invite", code, address }),
      });
      const j = (await r.json().catch(() => ({}))) as { amount?: string; error?: string };
      if (!r.ok) throw new Error(j.error ?? `Fehler ${r.status}`);
      try {
        localStorage.removeItem(KEY);
      } catch {
        /* privater Modus */
      }
      setMsg({ kind: "ok", text: `Willkommen! ${j.amount} Test-ETH Startguthaben sind in deiner Wallet.` });
      void qc.invalidateQueries();
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card highlight stack-sm">
      {msg && (
        <StatusBanner kind={msg.kind} onClose={() => setMsg(null)}>
          {msg.text}
        </StatusBanner>
      )}
      {!done && (
        <>
          <strong>Startguthaben holen</strong>
          <div className="small muted">Löse deinen Einladungscode ein und erhalte gratis Test-ETH zum Spielen.</div>
          <div className="row wrap">
            <input
              className="grow"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="BDL-1-XXXXXXXXXX"
              aria-label="Einladungscode"
              autoCapitalize="characters"
              spellCheck={false}
            />
            <button className="btn primary" disabled={busy || !code.trim()} onClick={redeem}>
              {busy ? "Wird eingelöst…" : "Einlösen"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

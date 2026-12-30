import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import { useAccount, useChainId, usePublicClient, useSignMessage } from "wagmi";
import type { Address, Hex } from "viem";
import { isAddress, parseEventLogs } from "viem";
import { HOUSE_TIERS, useContracts } from "../contracts";
import { loadHouse, useChainQuery, useMaxLevel, useTx } from "../hooks";
import { SlotPips, StatusBanner, TxStatus, short, tierInfo } from "../components/common";
import { HouseSprite } from "../components/HouseSprites";
import { chipUrl, newChip, writeLink } from "../nfc";
import { InviteManager } from "../components/InviteManager";

const KEY = "bdl.admin.chips";

type Pending = { houseId: string; tier: number; to: Address; key: Hex; chain: number };

const load = (): Pending[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
};
const save = (list: Pending[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* privater Modus */
  }
};

function ChipJob({ p, onDone }: { p: Pending; onDone: () => void }) {
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmDone, setConfirmDone] = useState(false);
  const url = chipUrl(p.houseId, p.key);
  useEffect(() => {
    QRCode.toDataURL(writeLink(url), { margin: 1, width: 200 }).then(setQr, () => setQr(null));
  }, [url]);
  return (
    <div className="card highlight">
      <div className="row between wrap" style={{ marginBottom: 8 }}>
        <strong className="pixel-font small row" style={{ gap: 6 }}>
          <HouseSprite tier={p.tier} size={26} /> {tierInfo(p.tier).name} #{p.houseId}
        </strong>
        <span className="muted xs">Besitzer: {short(p.to)}</span>
      </div>
      <div className="row wrap start">
        {qr && (
          <img
            src={qr}
            alt="QR zum Beschreiben des Chips"
            width={155}
            height={155}
            style={{ background: "#fff", borderRadius: 6, padding: 4 }}
          />
        )}
        <div className="grow stack-sm">
          <p className="small mb-0">
            <strong>Schritt 2: NFC-Sticker beschreiben</strong>
            <br />
            Scanne den QR-Code mit <strong>Chrome auf Android</strong> (NFC an), tippe auf „Chip beschreiben“ und halte
            den leeren Sticker an die Handy-Rückseite.
          </p>
          <div className="row wrap">
            <button
              className="btn secondary small"
              onClick={() => {
                navigator.clipboard?.writeText(url);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? "URL kopiert!" : "URL kopieren"}
            </button>
            {!confirmDone ? (
              <button className="btn primary small" onClick={() => setConfirmDone(true)}>
                Chip ist beschrieben
              </button>
            ) : (
              <div className="row wrap">
                <span className="xs warn-text">Schlüssel vom PC löschen?</span>
                <button className="btn danger small" onClick={onDone}>
                  Ja, fertig
                </button>
                <button className="btn ghost small" onClick={() => setConfirmDone(false)}>
                  Abbrechen
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Admin() {
  const c = useContracts();
  const pc = usePublicClient();
  const { address } = useAccount();
  const chainId = useChainId();
  const tx = useTx();
  const { signMessageAsync } = useSignMessage();
  const [tier, setTier] = useState(0);
  const [count, setCount] = useState(1);
  const [to, setTo] = useState("");
  const [pending, setPending] = useState<Pending[]>(load);
  const [busy, setBusy] = useState(false);

  const { data: owner } = useChainQuery(
    ["houseOwner"],
    async (pc, c) => (await pc.readContract({ ...c.PetHouse, functionName: "owner" })) as Address,
  );
  const { data: houses } = useChainQuery(["allHouses"], async (pc, c) => {
    const next = (await pc.readContract({ ...c.PetHouse, functionName: "nextHouseId" })) as bigint;
    const list = await Promise.all(Array.from({ length: Number(next) - 1 }, (_, i) => loadHouse(pc, c, BigInt(i + 1))));
    return list.filter((h) => !!h);
  });

  const isOwner = !!address && !!owner && address.toLowerCase() === owner.toLowerCase();
  const { data: isMinter } = useChainQuery(
    ["isMinter", address],
    async (pc, c) => (await pc.readContract({ ...c.PetHouse, functionName: "canMint", args: [address] })) as boolean,
    !!address,
  );
  const isDev = !!isMinter;
  const { data: minters } = useChainQuery(["minters"], async (pc, c) => {
    const log = [...new Set((await pc.readContract({ ...c.PetHouse, functionName: "minterLog" })) as Address[])];
    const on = await Promise.all(log.map((a) => pc.readContract({ ...c.PetHouse, functionName: "minters", args: [a] }) as Promise<boolean>));
    return log.filter((_, i) => on[i]);
  });
  const [newAdmin, setNewAdmin] = useState("");
  const { data: maxLevelInfo } = useMaxLevel();
  const [maxLevelInput, setMaxLevelInput] = useState("");
  const parsedMaxLevel = Number(maxLevelInput);
  const maxLevelValid = Number.isInteger(parsedMaxLevel) && parsedMaxLevel >= 2 && parsedMaxLevel <= 500;
  const recipient = (to || address || "") as string;
  const recipientOk = isAddress(recipient);
  const mine = pending.filter((p) => p.chain === chainId);

  async function mint() {
    if (!c || !pc || !recipientOk) return;
    setBusy(true);
    try {
      let list = load();
      for (let i = 0; i < count; i++) {
        const chip = newChip();
        const houseId = (await pc.readContract({ ...c.PetHouse, functionName: "nextHouseId" })) as bigint;
        const entry: Pending = { houseId: houseId.toString(), tier, to: recipient as Address, key: chip.key, chain: chainId };
        list = [...list, entry];
        save(list);
        setPending(list);
        const rc = await tx.send(`Haus #${houseId} geprägt`, {
          ...c.PetHouse,
          functionName: "mintHouse",
          args: [recipient, tier, chip.address],
        });
        if (!rc) {
          const next = (await pc.readContract({ ...c.PetHouse, functionName: "nextHouseId" })) as bigint;
          if (next <= houseId) {
            list = list.filter((p) => p !== entry);
            save(list);
            setPending(list);
          }
          break;
        }
        const minted = parseEventLogs({ abi: c.PetHouse.abi, eventName: "HouseMinted", logs: rc.logs }).find(
          (l) => (l.args as { tag?: string }).tag?.toLowerCase() === chip.address.toLowerCase(),
        );
        const realId = (minted?.args as { houseId?: bigint } | undefined)?.houseId;
        if (realId !== undefined && realId.toString() !== entry.houseId) {
          list = list.map((p) => (p === entry ? { ...p, houseId: realId.toString() } : p));
          save(list);
          setPending(list);
        }
      }
    } finally {
      setBusy(false);
    }
  }

  function csv() {
    const rows = [
      "houseId,tier,owner,url",
      ...mine.map((p) => `${p.houseId},${tierInfo(p.tier).name},${p.to},${chipUrl(p.houseId, p.key)}`),
    ];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([rows.join("\n")], { type: "text/csv" }));
    a.download = `houses-${chainId}.csv`;
    a.click();
  }

  if (!c) return <StatusBanner kind="err">Auf dieser Chain ist nichts deployt.</StatusBanner>;
  return (
    <>
      <h2>Admin-Werkzeug: Häuser & Chips</h2>
      <TxStatus {...tx} />
      {!address && <StatusBanner kind="warn">Bitte verbinde deinen Admin-Account in MetaMask.</StatusBanner>}
      {address && !isDev && (
        <StatusBanner kind="warn">
          Nur der Owner ({owner ? short(owner) : "…"}) und freigegebene Admins dürfen neue Häuser prägen. Dein Account{" "}
          {short(address)} hat nur Lesezugriff auf die Übersicht unten.
        </StatusBanner>
      )}

      {isOwner && address && <InviteManager signer={address} sign={(message) => signMessageAsync({ message })} />}

      {isDev && (
        <section className="card stack">
          <h3 style={{ margin: 0 }}>Schritt 1: Neues Haus prägen</h3>
          <div className="stack-sm">
            <span className="small">Haus-Stufe wählen</span>
            <div className="house-tier-grid">
              {HOUSE_TIERS.map((t, i) => (
                <button
                  key={t.name}
                  type="button"
                  className={`house-tier-card ${tier === i ? "active" : ""}`}
                  onClick={() => setTier(i)}
                >
                  <HouseSprite tier={i} size={56} />
                  <strong className="pixel-font" style={{ fontSize: "0.7rem" }}>
                    {t.name}
                  </strong>
                  <span className="xs muted">
                    {t.capacity} {t.capacity === 1 ? "Platz" : "Plätze"} · −{t.decay}/Tag
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="row wrap">
            <label className="small">
              Anzahl
              <input
                type="number"
                min={1}
                max={10}
                value={count}
                onChange={(e) => setCount(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                style={{ width: "5rem", display: "block", marginTop: 5 }}
              />
            </label>
          </div>
          <label className="small">
            Empfänger-Adresse (leer lassen = eigene Adresse)
            <input
              className="block-input"
              value={to}
              onChange={(e) => setTo(e.target.value.trim())}
              placeholder={address}
            />
          </label>
          {!recipientOk && <p className="xs warn-text mb-0">Ungültige Wallet-Adresse.</p>}
          <button className="btn primary" disabled={busy || !!tx.pending || !recipientOk} onClick={mint}>
            {count === 1 ? "Haus prägen" : `${count} Häuser prägen`}
          </button>
        </section>
      )}

      {mine.length > 0 && (
        <section style={{ marginBottom: 18 }}>
          <div className="row between wrap" style={{ marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Offene NFC-Chips ({mine.length})</h3>
            <button className="btn secondary small" onClick={csv}>
              Backup als CSV
            </button>
          </div>
          <p className="muted xs">
            Die geheimen Chip-Schlüssel liegen nur lokal in diesem Browser. Nach dem Beschreiben jedes Stickers auf „
            Chip ist beschrieben“ klicken.
          </p>
          {mine.map((p) => (
            <ChipJob
              key={p.houseId}
              p={p}
              onDone={() => {
                const rest = load().filter((x) => !(x.houseId === p.houseId && x.chain === p.chain));
                save(rest);
                setPending(rest);
              }}
            />
          ))}
        </section>
      )}

      {isOwner && (
        <section className="card stack-sm">
          <h3 style={{ margin: 0 }}>Max-Level einstellen</h3>
          <p className="muted xs mb-0">
            Aktuelles Max-Level: <strong>Level {maxLevelInfo?.maxLevel ?? 50}</strong>.
            {maxLevelInfo?.configurable
              ? " Kann jederzeit ohne Migration angepasst werden (2–500)."
              : " Hinweis: Auf dem aktuell deployten PetNFT-Contract ist noch Level 50 fest eincompiliert – nach dem einmaligen PetNFT-Upgrade kann es hier jederzeit geändert werden."}
          </p>
          {maxLevelInfo?.configurable && (
            <div className="row wrap mt-1">
              <input
                type="number"
                min={2}
                max={500}
                value={maxLevelInput}
                onChange={(e) => setMaxLevelInput(e.target.value)}
                placeholder={String(maxLevelInfo.maxLevel)}
                style={{ width: "7rem" }}
              />
              <button
                className="btn secondary"
                disabled={!!tx.pending || !maxLevelValid || parsedMaxLevel === maxLevelInfo.maxLevel}
                onClick={async () => {
                  if (
                    await tx.send(`Max-Level auf ${parsedMaxLevel} gesetzt`, {
                      ...c.PetNFT,
                      functionName: "setMaxLevel",
                      args: [parsedMaxLevel],
                    })
                  ) {
                    setMaxLevelInput("");
                  }
                }}
              >
                Max-Level speichern
              </button>
            </div>
          )}
        </section>
      )}

      {isOwner && (
        <section className="card stack-sm">
          <h3 style={{ margin: 0 }}>Weitere Admins verwalten</h3>
          <p className="muted xs mb-0">Admins dürfen Häuser prägen, aber keine weiteren Admins ernennen.</p>
          {minters?.length === 0 && <p className="muted small">Keine weiteren Admins eingetragen.</p>}
          {minters?.map((a) => (
            <div key={a} className="row between wrap small card subtle mb-0">
              <code>{a}</code>
              <button
                className="btn danger small"
                disabled={!!tx.pending}
                onClick={() => tx.send("Admin entfernt", { ...c.PetHouse, functionName: "setMinter", args: [a, false] })}
              >
                Entfernen
              </button>
            </div>
          ))}
          <div className="row wrap mt-1">
            <input
              className="grow"
              value={newAdmin}
              onChange={(e) => setNewAdmin(e.target.value.trim())}
              placeholder="0x… Adresse des Teammitglieds"
            />
            <button
              className="btn secondary"
              disabled={!!tx.pending || !isAddress(newAdmin)}
              onClick={async () => {
                if (await tx.send("Admin hinzugefügt", { ...c.PetHouse, functionName: "setMinter", args: [newAdmin, true] }))
                  setNewAdmin("");
              }}
            >
              Admin hinzufügen
            </button>
          </div>
        </section>
      )}

      <section className="card">
        <h3>Alle Häuser ({houses?.length ?? 0})</h3>
        {houses?.length === 0 ? (
          <p className="muted small mb-0">Noch keine Häuser geprägt.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Haus</th>
                  <th>Besitzer</th>
                  <th>Belegung</th>
                  <th>Chip</th>
                </tr>
              </thead>
              <tbody>
                {houses?.map((h) => {
                  const t = tierInfo(h!.tier);
                  return (
                    <tr key={h!.id.toString()}>
                      <td>
                        <Link to={`/house/${h!.id}`}>
                          {t.emoji} {t.name} #{h!.id.toString()}
                        </Link>
                      </td>
                      <td>
                        <code>{short(h!.owner)}</code>
                      </td>
                      <td>
                        <SlotPips used={h!.occupants} total={t.capacity} />{" "}
                        <span className="xs muted">
                          {h!.occupants}/{t.capacity}
                        </span>
                      </td>
                      <td>
                        <code>{short(h!.tag)}</code>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

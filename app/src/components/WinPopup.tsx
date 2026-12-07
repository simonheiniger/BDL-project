import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAccount, useChainId } from "wagmi";
import { formatEther } from "viem";
import { certificateWithName, loadPet, prettyDe, useChainQuery, useMyPets } from "../hooks";
import { Confetti } from "./Loot";
import { NftCard } from "./common";

type Win = { tid: bigint; petId: bigint; challenge: number; trophyId: bigint };

const seenKey = (chainId: number, me: string) => `arena-wins-seen:${chainId}:${me.toLowerCase()}`;

function loadSeen(key: string): string[] | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as string[]) : null;
  } catch {
    return [];
  }
}
function saveSeen(key: string, ids: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    /* privater Modus: Popup kommt dann evtl. nochmal */
  }
}

/**
 * Sieger-Popup: erscheint auf jeder Seite, sobald eines deiner Pets ein Turnier gewonnen hat (Arena-Event Settled).
 * Jeder Sieg wird pro Browser nur einmal gefeiert. Beim allerersten Besuch nur der neueste Sieg, aeltere gelten als gesehen.
 */
export function WinPopup() {
  const { address } = useAccount();
  const chainId = useChainId();
  const { data: myPetIds } = useMyPets();
  const [open, setOpen] = useState<Win | null>(null);

  const { data: wins } = useChainQuery(
    ["arenaWins", myPetIds?.join(",")],
    async (pc, c) => {
      const mine = new Set(myPetIds!.map(String));
      const logs = await pc.getContractEvents({ ...c.Arena, eventName: "Settled", fromBlock: 0n });
      return logs
        .map((l) => {
          const a = (l as unknown as { args: { id: bigint; winnerPet: bigint; challenge: number; trophyId: bigint } }).args;
          return { tid: a.id, petId: a.winnerPet, challenge: Number(a.challenge), trophyId: a.trophyId };
        })
        .filter((w) => mine.has(w.petId.toString()));
    },
    !!myPetIds && myPetIds.length > 0,
  );

  useEffect(() => {
    if (!wins || !address || open) return;
    const key = seenKey(chainId, address);
    const seen = loadSeen(key);
    const unseen = wins.filter((w) => !seen?.includes(w.tid.toString()));
    if (unseen.length === 0) return;
    const newest = unseen[unseen.length - 1];
    // aeltere ungesehene Siege nicht alle nacheinander aufpoppen lassen
    saveSeen(key, [...(seen ?? []), ...unseen.filter((w) => w !== newest).map((w) => w.tid.toString())]);
    setOpen(newest);
  }, [wins, address, chainId, open]);

  const close = () => {
    if (open && address) {
      const key = seenKey(chainId, address);
      saveSeen(key, [...(loadSeen(key) ?? []), open.tid.toString()]);
    }
    setOpen(null);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return open ? <WinDialog win={open} onClose={close} /> : null;
}

function WinDialog({ win, onClose }: { win: Win; onClose: () => void }) {
  const { data } = useChainQuery(
    ["arenaWin", win.tid.toString()],
    async (pc, c) => {
      const [view, t, entries, ch, svg] = await Promise.all([
        loadPet(pc, c, win.petId),
        pc.readContract({ ...c.Arena, functionName: "tournaments", args: [win.tid] }) as Promise<readonly unknown[]>,
        pc.readContract({ ...c.Arena, functionName: "getEntries", args: [win.tid] }) as Promise<readonly unknown[]>,
        pc.readContract({ ...c.Arena, functionName: "getChallenge", args: [BigInt(win.challenge)] }) as Promise<
          readonly [string, readonly number[]]
        >,
        (pc.readContract({ ...c.Trophy, functionName: "svg", args: [win.trophyId] }) as Promise<string>).catch(() => null),
      ]);
      const prize = ((t[3] as bigint) * BigInt(entries.length) * 7000n) / 10_000n;
      const trophy = svg ? `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}` : null;
      return { view, prize, entrants: entries.length, discipline: prettyDe(ch[0]), trophy };
    },
    true,
    { perBlock: false },
  );

  return (
    <div className="modal-backdrop win-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Turnier gewonnen">
      <div className="modal-panel win-panel" onClick={(e) => e.stopPropagation()}>
        <Confetti color="#f6c177" count={80} />
        <div className="win-rays" aria-hidden />
        <div className="win-trophy" aria-hidden>
          🏆
        </div>
        <h2 className="win-title">Gewonnen!</h2>
        <p className="win-sub">
          <strong>{data?.view?.name ?? `Pet #${win.petId}`}</strong> hat Turnier #{win.tid.toString()}
          {data ? (
            <>
              {" "}
              in der Disziplin <strong>{data.discipline}</strong> gegen {data.entrants - 1} Gegner gewonnen!
            </>
          ) : (
            " gewonnen!"
          )}
        </p>

        <div className="win-body">
          {data?.view && <NftCard view={data.view} link={false} />}
          {data?.trophy && (
            <img
              className="win-cert"
              src={data.view ? certificateWithName(data.trophy, win.petId, data.view.name, win.trophyId) : data.trophy}
              alt="Siegerurkunde"
            />
          )}
        </div>

        <div className="win-rewards">
          <span className="badge gold">📜 Siegerurkunde</span>
          {data && data.prize > 0n && <span className="badge ok">💰 {formatEther(data.prize)} ETH Preisgeld</span>}
        </div>
        <p className="xs muted mb-0">Urkunde und Preisgeld liegen im Rucksack deines Pets.</p>

        <div className="row wrap" style={{ justifyContent: "center", marginTop: 12 }}>
          <Link className="btn primary" to={`/pet/${win.petId}`} onClick={onClose}>
            🎒 Zum Rucksack
          </Link>
          <button className="btn ghost" onClick={onClose}>
            Weiter
          </button>
        </div>
      </div>
    </div>
  );
}

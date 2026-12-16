import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useChainId, usePublicClient } from "wagmi";
import { formatEther, parseEther, type Address } from "viem";
import { useContracts } from "../contracts";
import { config } from "../wagmi";
import { loadPet, useChainQuery, useTx, type PetView } from "../hooks";
import { sendAsCaretaker } from "../caretaker";
import { API_BASE } from "../native";
import { Modal, StatusBanner, TxStatus, short } from "./common";
import { PixelIcon, type PixelIconName } from "./PixelIcons";
import { sfx } from "../sfx";
import {
  ArcadeHud,
  TimberGame,
  PunchGame,
  CookGame,
  FishGame,
  JumpGame,
  CrossyGame,
  WarioGame,
} from "./NewMiniGames";
import { MoorhuhnGame } from "./MoorhuhnGame";
import { HexFlowGame } from "./HexFlowGame";

type DuelRow = {
  id: bigint;
  creator: Address;
  creatorPet: bigint;
  challenger: Address;
  challengerPet: bigint;
  gameKind: number;
  stake: bigint;
  createdAt: number;
  seedHash: `0x${string}`;
  status: number;
  winnerPet: bigint;
};

const STAKE_PRESETS = ["0", "0.001", "0.005", "0.01"] as const;
const DUEL_GAMES: { id: number; icon: PixelIconName; title: string; stat: string; desc: string }[] = [
  { id: 0, icon: "bolt", title: "Reflex-Matrix", stat: "AGI", desc: "15s Ziel-Raster auf demselben Seed – höchste Trefferzahl gewinnt!" },
  { id: 1, icon: "lock", title: "Zahlen-Code Blitz", stat: "INT", desc: "Knacke denselben 4-stelligen Geheimcode schneller & in weniger Zügen!" },
  { id: 2, icon: "sword", title: "Timber-Pet", stat: "STR", desc: "25s Holzhacken auf demselben Baum – mit Gold-Stämmen, Eis-Bonus & Fieber!" },
  { id: 3, icon: "flame", title: "Sandsack-Kombo", stat: "STR", desc: "25s Schlag-Kombos & roter Konter-Block auf identischer Sequenz!" },
  { id: 4, icon: "apple", title: "Snack-Koch", stat: "VIT", desc: "32s Bestellungen & VIP-Gold-Menüs schneller nachbauen!" },
  { id: 5, icon: "star", title: "Pet-Angeln", stat: "VIT", desc: "32s Fang-Duell mit 5 Fisch-Arten – wer zieht mehr Punkte an Land?" },
  { id: 6, icon: "wing", title: "Wolken-Hüpfer", stat: "AGI", desc: "30s Doodle-Jump auf denselben Wolken & Sprungfedern!" },
  { id: 7, icon: "bolt", title: "Crossy-Pet", stat: "AGI", desc: "35s über dieselben Straßen, Flüsse & Gold-Münzen hüpfen!" },
  { id: 8, icon: "brain", title: "Wario-Blitz", stat: "INT", desc: "10 blitzschnelle Mikrospiele aus 8 Variationen auf demselben Seed!" },
  { id: 9, icon: "chicken", title: "Moorhuhn-Jagd", stat: "AGI", desc: "60s schottische Moorhuhn-Jagd auf identischem Seed – wer trifft mehr?" },
  { id: 10, icon: "puzzle", title: "Hex-Flow", stat: "INT", desc: "60s Flow-Free-Hexes auf identischen Sechseck-Boards – verbinde alle Farben ohne Kreuzung!" },
];

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Schnelles, 100% deterministisches 15s-Reflex-Duell auf gemeinsamem Seed */
function ReflexDuelGame({ seed, onDone }: { seed: string; onDone: (score: number) => void }) {
  const sequence = useMemo(() => {
    let x = hashStr(seed) || 1;
    const out: number[] = [];
    for (let i = 0; i < 60; i++) {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      out.push(x % 9);
    }
    return out;
  }, [seed]);

  const [step, setStep] = useState(0);
  const [hits, setHits] = useState(0);
  const [misses, setMisses] = useState(0);
  const [left, setLeft] = useState(15);
  const scoreRef = useRef(0);
  const doneRef = useRef(false);
  scoreRef.current = Math.max(0, hits * 10 - misses * 5);

  useEffect(() => {
    const t = setInterval(() => setLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (left > 0 || doneRef.current) return;
    doneRef.current = true;
    onDone(scoreRef.current);
  }, [left, onDone]);

  const target = sequence[step % sequence.length];

  function tap(idx: number) {
    if (left <= 0) return;
    if (idx === target) {
      sfx.coin();
      setHits((h) => h + 1);
      setStep((s) => s + 1);
    } else {
      sfx.miss();
      setMisses((m) => m + 1);
    }
  }

  return (
    <div className="arc-cabinet">
      <ArcadeHud
        title="REFLEX-DUELL"
        extra={misses > 0 ? `${misses} MISS` : undefined}
        timer={`${left}s`}
        score={Math.max(0, hits * 10 - misses * 5)}
      />
      <div className="reflex-grid arc-screen">
        {Array.from({ length: 9 }, (_, i) => (
          <button
            key={i}
            type="button"
            className={`reflex-cell arc-ctrl ${i === target ? "target" : ""}`}
            onPointerDown={(e) => {
              e.preventDefault();
              tap(i);
            }}
          >
            {i === target ? <PixelIcon name="bolt" size={44} /> : "·"}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Schnelles 4-Ziffern-Code-Duell auf gemeinsamem Seed */
function CodeDuelGame({ seed, onDone }: { seed: string; onDone: (score: number) => void }) {
  const secret = useMemo(() => {
    let x = hashStr(`${seed}:code`) || 7;
    const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const out: number[] = [];
    for (let i = 0; i < 4; i++) {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      const idx = x % digits.length;
      out.push(digits.splice(idx, 1)[0]);
    }
    return out;
  }, [seed]);

  const [input, setInput] = useState("");
  const [guesses, setGuesses] = useState<{ g: string; exact: number; near: number }[]>([]);
  const [startMs] = useState(() => Date.now());

  function submit() {
    const clean = input.replace(/\D/g, "").slice(0, 4);
    if (clean.length !== 4) return;
    const arr = clean.split("").map(Number);
    let exact = 0;
    let near = 0;
    for (let i = 0; i < 4; i++) {
      if (arr[i] === secret[i]) exact++;
      else if (secret.includes(arr[i])) near++;
    }
    const next = [...guesses, { g: clean, exact, near }];
    setGuesses(next);
    setInput("");
    if (exact === 4) {
      sfx.win();
      const sec = Math.max(1, Math.floor((Date.now() - startMs) / 1000));
      const score = Math.max(50, 1000 - (next.length - 1) * 120 - sec * 3);
      onDone(score);
    } else if (next.length >= 6) {
      sfx.miss();
      onDone(exact * 40 + near * 15);
    } else {
      sfx.tap();
    }
  }

  return (
    <div className="arc-cabinet">
      <ArcadeHud
        title="CODE-DUELL"
        timer={`${Math.min(6, guesses.length + 1)}/6`}
        score={guesses.length}
        scoreLabel="VERSUCHE"
      />
      <div className="xs muted" style={{ textAlign: "center" }}>
        Errate die 4 verschiedenen Ziffern:
      </div>
      <div className="row">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
          placeholder="1234"
          inputMode="numeric"
          className="grow code-duel-input"
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
        <button type="button" className="btn primary arc-ctrl" style={{ minHeight: 48 }} onClick={submit} disabled={input.length !== 4}>
          PRÜFEN
        </button>
      </div>
      {guesses.map((x, i) => (
        <div key={i} className="row between small code-duel-row">
          <code className="pixel-font" style={{ fontSize: "0.95rem", letterSpacing: "0.18em" }}>{x.g}</code>
          <span>
            <strong style={{ color: "var(--ok)" }}>{x.exact} richtig</strong> ·{" "}
            <strong style={{ color: "var(--accent)" }}>{x.near} falsche Stelle</strong>
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Wiederverwendbares 1v1-Skill-Duell-Panel – laeuft am PC (MetaMask) und auf dem Handy (Caretaker).
 */
export function DuelPanel({
  pet,
  pets,
  onSelectPet,
  owner,
  mode,
  initialTarget = "",
  initialTargetName = "",
}: {
  pet: PetView;
  pets?: PetView[];
  onSelectPet?: (id: string) => void;
  owner: Address;
  mode: "wallet" | "caretaker";
  initialTarget?: string;
  initialTargetName?: string;
}) {
  const c = useContracts();
  const pc = usePublicClient();
  const chainId = useChainId();
  const qc = useQueryClient();
  const tx = useTx();

  const [targetAddress, setTargetAddress] = useState(initialTarget);
  const [targetName, setTargetName] = useState(initialTargetName);
  const [gameKind, setGameKind] = useState<number>(0);
  const [stakeStr, setStakeStr] = useState("0.001");
  const [listFilter, setListFilter] = useState<"open" | "all">("open");
  const [busy, setBusy] = useState<string | null>(null);
  const [info, setInfo] = useState<{ kind: "ok" | "err" | "info"; text: string } | null>(null);
  const [playModal, setPlayModal] = useState<{
    role: "creator" | "challenger";
    duelId: bigint;
    seed: string;
    seedHash: `0x${string}`;
    gameKind: number;
    petId: bigint;
  } | null>(null);

  const { data: opponents } = useChainQuery<{ owner: Address; petName: string; level: number; petId: bigint }[]>(
    ["duelOpponents", owner],
    async (client, ct) => {
      const total = Number((await client.readContract({ ...ct.PetNFT, functionName: "totalMinted" })) as bigint);
      const ids = Array.from({ length: total }, (_, i) => BigInt(i + 1));
      const out: { owner: Address; petName: string; level: number; petId: bigint }[] = [];
      for (let i = 0; i < ids.length; i += 20) {
        const chunk = await Promise.all(ids.slice(i, i + 20).map((id) => loadPet(client, ct, id)));
        for (const p of chunk) {
          if (!p || p.egg || p.dead) continue;
          if (p.owner.toLowerCase() === owner.toLowerCase()) continue;
          out.push({ owner: p.owner, petName: p.name, level: Number(p.pet.level), petId: p.id });
        }
      }
      return out.sort((a, b) => b.level - a.level);
    },
    !!c,
  );

  const { data: duelData, refetch: refetchDuels } = useChainQuery(
    ["duelsList", owner],
    async (client, ct) => {
      if (!ct.PetProgression)
        return {
          list: [] as DuelRow[],
          pending: 0n,
          meta: {} as Record<string, { targetAddress: string | null; targetName: string | null; creatorName: string | null }>,
          petNames: {} as Record<string, string>,
        };
      const count = Number((await client.readContract({ ...ct.PetProgression, functionName: "duelCount" })) as bigint);
      const list: DuelRow[] = [];
      for (let i = count; i >= Math.max(1, count - 29); i--) {
        const d = (await client.readContract({
          ...ct.PetProgression,
          functionName: "duels",
          args: [BigInt(i)],
        })) as readonly [Address, bigint, Address, bigint, number, bigint, bigint, `0x${string}`, number, bigint];
        list.push({
          id: BigInt(i),
          creator: d[0],
          creatorPet: d[1],
          challenger: d[2],
          challengerPet: d[3],
          gameKind: Number(d[4]),
          stake: d[5],
          createdAt: Number(d[6]),
          seedHash: d[7],
          status: Number(d[8]),
          winnerPet: d[9],
        });
      }
      const pend = (await client.readContract({ ...ct.PetProgression, functionName: "pending", args: [owner] })) as bigint;
      let meta: Record<string, { targetAddress: string | null; targetName: string | null; creatorName: string | null }> = {};
      if (list.length > 0) {
        const mr = await fetch(`${API_BASE}/api/duel`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: "meta", chainId, duelIds: list.map((x) => x.id.toString()) }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        if (mr?.meta) meta = mr.meta;
      }
      // Namen der Sieger-Pets fuer abgeschlossene Duelle laden (gecached ueber loadPet)
      const winnerIds = [...new Set(list.filter((x) => x.status === 3 && x.winnerPet > 0n).map((x) => x.winnerPet.toString()))];
      const petNames: Record<string, string> = {};
      if (winnerIds.length > 0) {
        const loaded = await Promise.all(winnerIds.map((id) => loadPet(client, ct, BigInt(id)).catch(() => null)));
        loaded.forEach((p, idx) => {
          if (p?.name) petNames[winnerIds[idx]] = p.name;
        });
      }
      return { list, pending: pend, meta, petNames };
    },
    !!c,
  );

  async function execWrite(
    label: string,
    functionName: "createDuel" | "joinDuel" | "settleDuel" | "cancelDuel",
    args: readonly unknown[],
    value?: bigint,
  ): Promise<boolean> {
    if (!c?.PetProgression || !pc) return false;
    if (mode === "caretaker") {
      setBusy(label);
      try {
        const chain = config.chains.find((x) => x.id === chainId)!;
        await sendAsCaretaker({ pc, chain, target: c.PetProgression, functionName, args, value });
        await qc.invalidateQueries();
        return true;
      } finally {
        setBusy(null);
      }
    }
    const rc = await tx.send(label, { ...c.PetProgression, functionName, args, ...(value ? { value } : {}) });
    return !!rc;
  }

  async function createNewDuel() {
    if (!c?.PetProgression) return;
    setInfo(null);
    let stakeWei: bigint;
    try {
      stakeWei = parseEther(stakeStr || "0");
    } catch {
      setInfo({ kind: "err", text: "Ungültiger Einsatz (z. B. 0.001)." });
      return;
    }
    if (mode === "caretaker" && stakeWei > parseEther("0.05")) {
      setInfo({ kind: "err", text: "Auf dem Handy gilt ein Sicherheitslimit von max. 0.05 ETH Einsatz." });
      return;
    }
    try {
      const prep = await fetch(`${API_BASE}/api/duel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "prepare" }),
      });
      const pj = await prep.json();
      if (!prep.ok) throw new Error(pj.error);

      const ok = await execWrite("1v1-Duell erstellen", "createDuel", [pet.id, gameKind, pj.seedHash], stakeWei);
      if (!ok) return;

      const updated = await refetchDuels();
      const newest = updated.data?.list.find((x) => x.seedHash === pj.seedHash);
      const duelId = newest?.id ?? (updated.data?.list[0]?.id ?? 1n);
      setPlayModal({ role: "creator", duelId, seed: pj.seed, seedHash: pj.seedHash, gameKind, petId: pet.id });
    } catch (e) {
      setInfo({ kind: "err", text: (e as Error).message });
    }
  }

  async function joinExistingDuel(d: DuelRow) {
    if (!c?.PetProgression) return;
    setInfo(null);
    try {
      const seedRes = await fetch(`${API_BASE}/api/duel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "getSeed", chainId, duelId: d.id.toString() }),
      });
      const sj = await seedRes.json();
      if (!seedRes.ok) throw new Error(sj.error);

      const ok = await execWrite(`Duell #${d.id} annehmen`, "joinDuel", [d.id, pet.id], d.stake);
      if (!ok) return;

      setPlayModal({
        role: "challenger",
        duelId: d.id,
        seed: sj.seed,
        seedHash: d.seedHash,
        gameKind: d.gameKind,
        petId: pet.id,
      });
    } catch (e) {
      setInfo({ kind: "err", text: (e as Error).message });
    }
  }

  async function onPlayDone(score: number) {
    if (!playModal || !c?.PetProgression) return;
    const pm = playModal;
    setPlayModal(null);
    try {
      if (pm.role === "creator") {
        const res = await fetch(`${API_BASE}/api/duel`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            op: "submitCreator",
            chainId,
            duelId: pm.duelId.toString(),
            seedHash: pm.seedHash,
            gameKind: pm.gameKind,
            creatorPet: pm.petId.toString(),
            creatorAddress: owner,
            creatorName: pet.name,
            targetAddress: targetAddress.trim() || null,
            targetName: targetName.trim() || null,
            stakeEth: stakeStr || "0",
            score,
          }),
        });
        if (!res.ok) throw new Error((await res.json()).error);
        setInfo({
          kind: "ok",
          text: targetAddress.trim()
            ? `Dein Lauf für Duell #${pm.duelId} (Score: ${score}) wurde gespeichert & ${targetName || short(targetAddress)} wurde per Push benachrichtigt!`
            : `Dein Lauf für Duell #${pm.duelId} (Score: ${score}) wurde gespeichert! Jetzt kann ein Gegner antreten.`,
        });
      } else {
        const res = await fetch(`${API_BASE}/api/duel`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            op: "finishChallenger",
            chainId,
            duelId: pm.duelId.toString(),
            challengerPet: pm.petId.toString(),
            score,
          }),
        });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error);
        if (j.settlement) {
          const p = j.settlement.payload;
          await execWrite(`Duell #${pm.duelId} auswerten`, "settleDuel", [
            BigInt(p.duelId),
            BigInt(p.winnerPet),
            p.winnerXp,
            p.loserXp,
            p.focusStat,
            BigInt(p.expiry),
            j.settlement.sig,
          ]);
        }
        const iWon = j.winnerPet === pm.petId.toString();
        setInfo({
          kind: iWon ? "ok" : "info",
          text: iWon
            ? `Du hast Duell #${pm.duelId} gewonnen! (${j.challengerScore} vs. ${j.creatorScore}) · +${j.winnerXp} XP & Pot!`
            : `Duell #${pm.duelId} beendet (${j.challengerScore} vs. ${j.creatorScore}). Du erhältst +${j.loserXp} Trainings-XP!`,
        });
      }
      refetchDuels();
    } catch (e) {
      setInfo({ kind: "err", text: (e as Error).message });
    }
  }

  if (!c?.PetProgression) {
    return (
      <StatusBanner kind="info">
        Der <strong>PetProgression</strong>-Contract ist auf diesem Netzwerk noch nicht aktiv.
      </StatusBanner>
    );
  }

  const allDuels = duelData?.list ?? [];
  const openDuels = allDuels.filter((d) => d.status === 1 || d.status === 2);
  const shownDuels = listFilter === "open" ? openDuels : allDuels;
  const working = !!busy || !!tx.pending;

  return (
    <div className="stack">
      {mode === "wallet" && <TxStatus {...tx} />}
      {mode === "caretaker" && busy && <TxStatus pending={busy} error={null} />}
      {info && (
        <StatusBanner kind={info.kind} onClose={() => setInfo(null)}>
          {info.text}
        </StatusBanner>
      )}

      {duelData && duelData.pending > 0n && (
        <StatusBanner kind="ok">
          <div className="row between wrap">
            <span>
              Du hast <strong>{formatEther(duelData.pending)} ETH</strong> Duell-Gewinne zum Abholen!
            </span>
            {mode === "wallet" ? (
              <button
                type="button"
                className="btn primary small"
                disabled={working}
                onClick={() =>
                  tx.send("Gewinn auszahlen", { ...c.PetProgression!, functionName: "withdraw" }).then(() => refetchDuels())
                }
              >
                Auszahlen
              </button>
            ) : (
              <span className="xs">Am PC unter „Kämpfe“ auszahlen</span>
            )}
          </div>
        </StatusBanner>
      )}

      {/* Aktives Duell-Pet immer klar sichtbar */}
      <div className="duel-pet-banner">
        <div className="row" style={{ gap: 10 }}>
          <img src={pet.image} alt={pet.name} className="duel-pet-thumb pixel" />
          <div>
            <div className="xs muted">Du trittst im 1v1 an mit:</div>
            <div className="row" style={{ gap: 6 }}>
              <strong className="pixel-font" style={{ fontSize: "0.8rem" }}>
                {pet.name}
              </strong>
              <span className="badge gold">Lv {Number(pet.pet.level)}</span>
            </div>
          </div>
        </div>
        {pets && pets.length > 1 && onSelectPet && (
          <div className="row wrap" style={{ gap: 6 }}>
            {pets.map((p) => (
              <button
                key={p.id.toString()}
                type="button"
                className={`duel-pet-pill ${p.id === pet.id ? "active" : ""}`}
                onClick={() => onSelectPet(p.id.toString())}
              >
                <img src={p.image} alt={p.name} className="pixel" width={20} height={20} />
                <span>{p.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Offene Herausforderungen direkt sichtbar */}
      <div className="stack-sm">
        <div className="row between wrap">
          <strong className="small row">
            <PixelIcon name="scroll" size={16} /> Offene 1v1-Herausforderungen
          </strong>
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className={`chip small ${listFilter === "open" ? "active" : ""}`}
              onClick={() => setListFilter("open")}
            >
              Offen ({openDuels.length})
            </button>
            <button
              type="button"
              className={`chip small ${listFilter === "all" ? "active" : ""}`}
              onClick={() => setListFilter("all")}
            >
              Alle ({allDuels.length})
            </button>
          </div>
        </div>

        {shownDuels.length === 0 ? (
          <div className="duel-empty">
            {listFilter === "open" ? "Gerade keine offenen Duelle – starte einfach unten eine neue Herausforderung!" : "Noch keine Duelle."}
          </div>
        ) : (
          <div className="duel-list">
            {shownDuels.map((d) => {
              const mine = owner.toLowerCase() === d.creator.toLowerCase();
              const g = DUEL_GAMES[d.gameKind] ?? DUEL_GAMES[0];
              const m = duelData?.meta[d.id.toString()];
              const targetedToMe = !!m?.targetAddress && m.targetAddress.toLowerCase() === owner.toLowerCase();
              const targetedToOther = !!m?.targetAddress && !targetedToMe && !mine;
              return (
                <div
                  key={d.id.toString()}
                  className={`duel-row-card ${targetedToMe && d.status === 1 ? "targeted" : ""}`}
                >
                  <div className="row" style={{ gap: 10 }}>
                    <span className="duel-game-ico">
                      <PixelIcon name={g.icon} size={22} />
                    </span>
                    <div>
                      <div className="row wrap" style={{ gap: 6 }}>
                        <strong className="small">
                          {g.title} <span className="muted xs">#{d.id.toString()}</span>
                        </strong>
                        <span className="badge gold">{d.stake === 0n ? "Gratis" : `${formatEther(d.stake)} ETH`}</span>
                        {targetedToMe && d.status === 1 && <span className="badge ok">An dich!</span>}
                        {m?.targetAddress && mine && d.status === 1 && (
                          <span className="badge cyan">An {m.targetName || short(m.targetAddress)}</span>
                        )}
                      </div>
                      <div className="xs muted">
                        Herausforderer: <strong>{m?.creatorName ?? `Pet #${d.creatorPet.toString()}`}</strong> ({short(d.creator)})
                      </div>
                    </div>
                  </div>
                  {d.status === 1 ? (
                    mine ? (
                      <button
                        type="button"
                        className="btn ghost small"
                        disabled={working}
                        onClick={() => execWrite("Duell abbrechen", "cancelDuel", [d.id]).then(() => refetchDuels())}
                      >
                        Abbrechen
                      </button>
                    ) : targetedToOther ? (
                      <span className="badge">Reserviert für {m?.targetName || short(m!.targetAddress!)}</span>
                    ) : (
                      <button
                        type="button"
                        className="btn primary small duel-accept-btn"
                        disabled={working}
                        onClick={() => joinExistingDuel(d)}
                      >
                        <img src={pet.image} alt="" className="pixel" width={20} height={20} />
                        <span>
                          Mit {pet.name} annehmen ({d.stake === 0n ? "Gratis" : `${formatEther(d.stake)} ETH`})
                        </span>
                      </button>
                    )
                  ) : d.status === 3 ? (
                    (() => {
                      const wId = d.winnerPet.toString();
                      const winnerOwner =
                        d.winnerPet === d.creatorPet
                          ? d.creator
                          : d.winnerPet === d.challengerPet
                            ? d.challenger
                            : null;
                      const iWon = !!winnerOwner && winnerOwner.toLowerCase() === owner.toLowerCase();
                      const wName = duelData?.petNames[wId];
                      const wLabel = wName ? (wName.includes(`#${wId}`) ? wName : `${wName} #${wId}`) : `Pet #${wId}`;
                      return <span className={`badge ${iWon ? "ok" : "danger"}`}>Sieger: {wLabel}</span>;
                    })()
                  ) : d.status === 4 ? (
                    <span className="badge">Abgebrochen</span>
                  ) : (
                    <span className="badge cyan">Läuft…</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Neues 1v1-Duell erstellen */}
      <div className="duel-create-box stack-sm">
        <div className="row between wrap">
          <strong className="small row">
            <PixelIcon name="duel" size={18} /> Neues 1v1-Duell starten
          </strong>
          <span className="xs muted">{DUEL_GAMES[gameKind].desc}</span>
        </div>

        <div className="duel-game-grid">
          {DUEL_GAMES.map((g) => (
            <button
              key={g.id}
              type="button"
              className={`duel-game-tile ${gameKind === g.id ? "active" : ""}`}
              onClick={() => setGameKind(g.id)}
            >
              <PixelIcon name={g.icon} size={20} />
              <span className="duel-game-tile-name">{g.title}</span>
              <span className="duel-game-tile-stat">+{g.stat}</span>
            </button>
          ))}
        </div>

        <div className="duel-form-grid">
          <div className="duel-form-field">
            <span className="xs muted">Einsatz</span>
            <div className="row wrap" style={{ gap: 6 }}>
              {STAKE_PRESETS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`chip small ${stakeStr === s ? "active" : ""}`}
                  onClick={() => setStakeStr(s)}
                >
                  {s === "0" ? "Gratis" : `${s} ETH`}
                </button>
              ))}
              <input
                value={stakeStr}
                onChange={(e) => setStakeStr(e.target.value)}
                style={{ width: "5.2rem" }}
                inputMode="decimal"
                aria-label="Eigener Einsatz in ETH"
              />
            </div>
          </div>

          <div className="duel-form-field">
            <span className="xs muted">Gegner</span>
            <div className="row wrap" style={{ gap: 6 }}>
              <select
                value={
                  opponents?.some((o) => o.owner.toLowerCase() === targetAddress.toLowerCase())
                    ? `${targetAddress.toLowerCase()}|${targetName}`
                    : ""
                }
                onChange={(e) => {
                  const v = e.target.value;
                  if (!v) {
                    setTargetAddress("");
                    setTargetName("");
                  } else {
                    const [addr, nm] = v.split("|");
                    setTargetAddress(addr);
                    setTargetName(nm ?? "");
                  }
                }}
                style={{ minWidth: 180, flex: "1 1 180px" }}
              >
                <option value="">Offen für alle Spieler</option>
                {opponents?.map((o) => (
                  <option key={`${o.petId}`} value={`${o.owner.toLowerCase()}|${o.petName}`}>
                    {o.petName} (Lv {o.level} · {short(o.owner)})
                  </option>
                ))}
              </select>
              {mode === "wallet" && (
                <input
                  value={targetAddress}
                  onChange={(e) => {
                    setTargetAddress(e.target.value);
                    setTargetName("");
                  }}
                  placeholder="oder 0x… Adresse"
                  style={{ flex: "1 1 150px" }}
                />
              )}
            </div>
          </div>
        </div>

        {targetAddress.trim() && (
          <div className="xs" style={{ color: "var(--accent)" }}>
            Gezielte Herausforderung an <strong>{targetName || short(targetAddress)}</strong> (Push aufs Handy!)
          </div>
        )}

        <button type="button" className="btn primary full duel-start-btn" disabled={working} onClick={createNewDuel}>
          <img src={pet.image} alt="" className="pixel" width={22} height={22} />
          <span>
            Mit {pet.name} herausfordern &amp; spielen ({stakeStr === "0" || !stakeStr ? "Gratis" : `${stakeStr} ETH`})
          </span>
        </button>
      </div>

      <Modal
        open={!!playModal}
        title={`1v1-Duell: ${playModal ? (DUEL_GAMES[playModal.gameKind]?.title ?? "Dein Lauf") : ""}`}
        onClose={() => setPlayModal(null)}
      >
        <div className="duel-modal-pet">
          <img src={pet.image} alt={pet.name} className="pixel" width={28} height={28} />
          <span className="xs">
            Dein Kämpfer: <strong>{pet.name}</strong> (Lv {Number(pet.pet.level)})
          </span>
        </div>
        {playModal &&
          (playModal.gameKind === 1 ? (
            <CodeDuelGame seed={playModal.seed} onDone={onPlayDone} />
          ) : playModal.gameKind === 2 ? (
            <TimberGame seed={playModal.seed} onDone={onPlayDone} />
          ) : playModal.gameKind === 3 ? (
            <PunchGame seed={playModal.seed} onDone={onPlayDone} />
          ) : playModal.gameKind === 4 ? (
            <CookGame seed={playModal.seed} onDone={onPlayDone} />
          ) : playModal.gameKind === 5 ? (
            <FishGame seed={playModal.seed} onDone={onPlayDone} />
          ) : playModal.gameKind === 6 ? (
            <JumpGame seed={playModal.seed} onDone={onPlayDone} />
          ) : playModal.gameKind === 7 ? (
            <CrossyGame seed={playModal.seed} onDone={onPlayDone} />
          ) : playModal.gameKind === 8 ? (
            <WarioGame seed={playModal.seed} onDone={onPlayDone} />
          ) : playModal.gameKind === 9 ? (
            <MoorhuhnGame seed={playModal.seed} onDone={onPlayDone} />
          ) : playModal.gameKind === 10 ? (
            <HexFlowGame seed={playModal.seed} onDone={onPlayDone} />
          ) : (
            <ReflexDuelGame seed={playModal.seed} onDone={onPlayDone} />
          ))}
      </Modal>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAccount, useChainId } from "wagmi";
import { formatEther, parseEther, type Address } from "viem";
import { useContracts } from "../contracts";
import { loadPet, useChainQuery, useMyPets, useTx, type PetView } from "../hooks";
import { Modal, PetSelect, StatusBanner, TxStatus, short } from "../components/common";
import { BattleArena } from "../components/BattleArena";
import { PixelIcon, type PixelIconName } from "../components/PixelIcons";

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
const DUEL_GAMES: { id: 0 | 1; icon: PixelIconName; title: string; desc: string }[] = [
  { id: 0, icon: "bolt", title: "Reflex-Matrix", desc: "15s Ziel-Raster auf demselben Seed – höchste Trefferzahl gewinnt!" },
  { id: 1, icon: "lock", title: "Zahlen-Code Blitz", desc: "Knacke denselben 4-stelligen Geheimcode schneller & in weniger Zügen!" },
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
      setHits((h) => h + 1);
      setStep((s) => s + 1);
    } else {
      setMisses((m) => m + 1);
    }
  }

  return (
    <div className="stack-sm">
      <div className="row between small">
        <strong>{left}s</strong>
        <span>
          Treffer: <strong>{hits}</strong> · Fehler: <strong>{misses}</strong>
        </span>
      </div>
      <div className="reflex-grid">
        {Array.from({ length: 9 }, (_, i) => (
          <button
            key={i}
            type="button"
            className={`reflex-cell ${i === target ? "target" : ""}`}
            onClick={() => tap(i)}
          >
            {i === target ? <PixelIcon name="bolt" size={26} /> : "·"}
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
      const sec = Math.max(1, Math.floor((Date.now() - startMs) / 1000));
      const score = Math.max(50, 1000 - (next.length - 1) * 120 - sec * 3);
      onDone(score);
    } else if (next.length >= 6) {
      onDone(exact * 40 + near * 15);
    }
  }

  return (
    <div className="stack-sm">
      <div className="xs muted">Errate die 4 verschiedenen Ziffern (Versuch {guesses.length + 1}/6):</div>
      <div className="row">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
          placeholder="z.B. 1234"
          inputMode="numeric"
          className="grow"
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
        <button type="button" className="btn primary small" onClick={submit} disabled={input.length !== 4}>
          Prüfen
        </button>
      </div>
      {guesses.map((x, i) => (
        <div key={i} className="row between xs">
          <code>{x.g}</code>
          <span>
            <strong style={{ color: "var(--ok)" }}>{x.exact} richtig</strong> ·{" "}
            <strong style={{ color: "var(--accent)" }}>{x.near} falsche Stelle</strong>
          </span>
        </div>
      ))}
    </div>
  );
}

export default function Duelle() {
  const [search] = useSearchParams();
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const c = useContracts();
  const tx = useTx();
  const [tab, setTab] = useState<"battle" | "duel">(() => (search.get("tab") === "duel" || search.has("target") ? "duel" : "battle"));
  const [targetAddress, setTargetAddress] = useState<string>(() => search.get("target") ?? "");
  const [targetName, setTargetName] = useState<string>(() => search.get("targetName") ?? "");

  const { data: myIds } = useMyPets();
  const { data: myPets } = useChainQuery<PetView[]>(
    ["duelMyPets", myIds?.join(",")],
    async (pc, ct) =>
      (await Promise.all(myIds!.map((id) => loadPet(pc, ct, id)))).filter((v): v is PetView => !!v && !v.egg && !v.dead),
    !!myIds,
  );
  const [petId, setPetId] = useState<string>("");
  const activePet = useMemo(
    () => myPets?.find((p) => p.id.toString() === petId) ?? myPets?.[0] ?? null,
    [myPets, petId],
  );

  // Alle verfuegbaren Gegner-Pets/Spieler von der Chain laden (fuer einfache Auswahl ohne Adresse tippen zu muessen)
  const { data: opponents } = useChainQuery<{ owner: Address; petName: string; level: number; petId: bigint }[]>(
    ["duelOpponents", address],
    async (pc, ct) => {
      const total = Number((await pc.readContract({ ...ct.PetNFT, functionName: "totalMinted" })) as bigint);
      const ids = Array.from({ length: total }, (_, i) => BigInt(i + 1));
      const out: { owner: Address; petName: string; level: number; petId: bigint }[] = [];
      for (let i = 0; i < ids.length; i += 20) {
        const chunk = await Promise.all(ids.slice(i, i + 20).map((id) => loadPet(pc, ct, id)));
        for (const p of chunk) {
          if (!p || p.egg || p.dead) continue;
          if (address && p.owner.toLowerCase() === address.toLowerCase()) continue;
          out.push({ owner: p.owner, petName: p.name, level: Number(p.pet.level), petId: p.id });
        }
      }
      return out.sort((a, b) => b.level - a.level);
    },
    !!c && tab === "duel",
  );

  // Offene & abgeschlossene Duelle laden (falls PetProgression deployed)
  const { data: duelData, refetch: refetchDuels } = useChainQuery(
    ["duelsList", address],
    async (pc, ct) => {
      if (!ct.PetProgression)
        return {
          list: [] as DuelRow[],
          pending: 0n,
          meta: {} as Record<string, { targetAddress: string | null; targetName: string | null; creatorName: string | null }>,
        };
      const count = Number((await pc.readContract({ ...ct.PetProgression, functionName: "duelCount" })) as bigint);
      const list: DuelRow[] = [];
      for (let i = count; i >= Math.max(1, count - 29); i--) {
        const d = (await pc.readContract({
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
      const pend = address
        ? ((await pc.readContract({ ...ct.PetProgression, functionName: "pending", args: [address] })) as bigint)
        : 0n;
      let meta: Record<string, { targetAddress: string | null; targetName: string | null; creatorName: string | null }> = {};
      if (list.length > 0) {
        const mr = await fetch("/api/duel", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: "meta", chainId, duelIds: list.map((x) => x.id.toString()) }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        if (mr?.meta) meta = mr.meta;
      }
      return { list, pending: pend, meta };
    },
    !!c,
  );

  const [gameKind, setGameKind] = useState<0 | 1>(0);
  const [stakeStr, setStakeStr] = useState("0.001");
  const [info, setInfo] = useState<{ kind: "ok" | "err" | "info"; text: string } | null>(null);
  const [playModal, setPlayModal] = useState<{
    role: "creator" | "challenger";
    duelId: bigint;
    seed: string;
    seedHash: `0x${string}`;
    gameKind: number;
    petId: bigint;
  } | null>(null);

  async function createNewDuel() {
    if (!c?.PetProgression || !activePet) return;
    setInfo(null);
    let stakeWei: bigint;
    try {
      stakeWei = parseEther(stakeStr || "0");
    } catch {
      setInfo({ kind: "err", text: "Ungültiger Einsatz (z. B. 0.001)." });
      return;
    }
    try {
      const prep = await fetch("/api/duel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "prepare" }),
      });
      const pj = await prep.json();
      if (!prep.ok) throw new Error(pj.error);

      const rc = await tx.send("1v1-Duell erstellen", {
        ...c.PetProgression,
        functionName: "createDuel",
        args: [activePet.id, gameKind, pj.seedHash],
        value: stakeWei,
      });
      if (!rc) return;

      const updated = await refetchDuels();
      const newest = updated.data?.list.find((x) => x.seedHash === pj.seedHash);
      const duelId = newest?.id ?? BigInt((updated.data?.list[0]?.id ?? 1n));
      setPlayModal({ role: "creator", duelId, seed: pj.seed, seedHash: pj.seedHash, gameKind, petId: activePet.id });
    } catch (e) {
      setInfo({ kind: "err", text: (e as Error).message });
    }
  }

  async function joinExistingDuel(d: DuelRow) {
    if (!c?.PetProgression || !activePet) return;
    setInfo(null);
    try {
      const seedRes = await fetch("/api/duel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "getSeed", chainId, duelId: d.id.toString() }),
      });
      const sj = await seedRes.json();
      if (!seedRes.ok) throw new Error(sj.error);

      const rc = await tx.send(`Duell #${d.id} annehmen`, {
        ...c.PetProgression,
        functionName: "joinDuel",
        args: [d.id, activePet.id],
        value: d.stake,
      });
      if (!rc) return;

      setPlayModal({
        role: "challenger",
        duelId: d.id,
        seed: sj.seed,
        seedHash: d.seedHash,
        gameKind: d.gameKind,
        petId: activePet.id,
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
        const res = await fetch("/api/duel", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            op: "submitCreator",
            chainId,
            duelId: pm.duelId.toString(),
            seedHash: pm.seedHash,
            gameKind: pm.gameKind,
            creatorPet: pm.petId.toString(),
            creatorAddress: address,
            creatorName: activePet?.name ?? `Pet #${pm.petId}`,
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
            ? `✅ Dein Lauf für Duell #${pm.duelId} (Score: ${score}) wurde gespeichert & ${targetName || short(targetAddress)} wurde per Push benachrichtigt!`
            : `✅ Dein Lauf für Duell #${pm.duelId} (Score: ${score}) wurde gespeichert! Jetzt kann ein Gegner antreten.`,
        });
      } else {
        const res = await fetch("/api/duel", {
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
          await tx.send(`Duell #${pm.duelId} auswerten`, {
            ...c.PetProgression,
            functionName: "settleDuel",
            args: [
              BigInt(p.duelId),
              BigInt(p.winnerPet),
              p.winnerXp,
              p.loserXp,
              p.focusStat,
              BigInt(p.expiry),
              j.settlement.sig,
            ],
          });
        }
        const iWon = j.winnerPet === pm.petId.toString();
        setInfo({
          kind: iWon ? "ok" : "info",
          text: iWon
            ? `🏆 Du hast Duell #${pm.duelId} gewonnen! (${j.challengerScore} vs. ${j.creatorScore}) · +${j.winnerXp} XP & Pot!`
            : `Duell #${pm.duelId} beendet (${j.challengerScore} vs. ${j.creatorScore}). Du erhältst +${j.loserXp} Trainings-XP!`,
        });
      }
      refetchDuels();
    } catch (e) {
      setInfo({ kind: "err", text: (e as Error).message });
    }
  }

  return (
    <div className="stack">
      <section className="card hero">
        <h2 style={{ margin: 0 }} className="row" >
          <PixelIcon name="sword" size={22} /> Taktik-Kämpfe &amp; 1v1-Skill-Duelle
        </h2>
        <p className="small muted mb-0">
          Level dein Pet mit echtem Können: Besiege KI-Bosse (PC &amp; Handy) oder fordere andere Spieler mit
          wählbarem Einsatz auf demselben Seed heraus!
        </p>
        <div className="row wrap mt-2" style={{ gap: 8 }}>
          <button type="button" className={`chip ${tab === "battle" ? "active" : ""}`} onClick={() => setTab("battle")}>
            <PixelIcon name="sword" size={14} /> KI-Boss-Kämpfe (PvE)
          </button>
          <button type="button" className={`chip ${tab === "duel" ? "active" : ""}`} onClick={() => setTab("duel")}>
            <PixelIcon name="target" size={14} /> 1v1-Skill-Duelle (PvP)
          </button>
        </div>
      </section>

      <TxStatus {...tx} />
      {info && (
        <StatusBanner kind={info.kind} onClose={() => setInfo(null)}>
          {info.text}
        </StatusBanner>
      )}

      {!isConnected ? (
        <section className="card">
          <p className="small muted mb-0">Verbinde oben deine Wallet, um ein Pet für Kämpfe &amp; Duelle auszuwählen.</p>
        </section>
      ) : !activePet ? (
        <section className="card">
          <p className="small muted mb-0">Du hast aktuell kein lebendes, geschlüpftes Pet.</p>
        </section>
      ) : (
        <>
          <section className="card row between wrap">
            <strong className="small">Aktives Pet:</strong>
            <PetSelect
              pets={myPets ?? []}
              value={activePet.id.toString()}
              onChange={(v) => setPetId(v)}
            />
          </section>

          {tab === "battle" && address && (
            <section className="card">
              <h3 style={{ marginTop: 0 }} className="row">
                <PixelIcon name="sword" size={18} /> Taktik-Kampf gegen KI-Bosse
              </h3>
              <BattleArena pet={activePet} owner={address} mode="wallet" />
            </section>
          )}

          {tab === "duel" && (
            <div className="stack">
              {!c?.PetProgression ? (
                <StatusBanner kind="info">
                  Der <strong>PetProgression</strong>-Contract ist auf diesem Netzwerk noch nicht deployed. Nach dem
                  Deploy (`deploy-progression.ts`) sind 1v1-Duelle mit ETH-Einsatz hier sofort aktiv!
                </StatusBanner>
              ) : (
                <>
                  {duelData && duelData.pending > 0n && (
                    <StatusBanner kind="ok">
                      <div className="row between wrap">
                        <span>
                          💰 Du hast <strong>{formatEther(duelData.pending)} ETH</strong> Duell-Gewinne zum Abholen!
                        </span>
                        <button
                          type="button"
                          className="btn primary small"
                          disabled={!!tx.pending}
                          onClick={() =>
                            tx.send("Gewinn auszahlen", { ...c.PetProgression!, functionName: "withdraw" }).then(() => refetchDuels())
                          }
                        >
                          💸 Auszahlen
                        </button>
                      </div>
                    </StatusBanner>
                  )}

                  <section className="card stack-sm">
                    <h3 style={{ margin: 0 }} className="row">
                      <PixelIcon name="target" size={18} /> Neues 1v1-Duell erstellen
                    </h3>
                    <div className="row wrap" style={{ gap: 8 }}>
                      {DUEL_GAMES.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          className={`chip ${gameKind === g.id ? "active" : ""}`}
                          onClick={() => setGameKind(g.id)}
                        >
                          <PixelIcon name={g.icon} size={14} /> {g.title}
                        </button>
                      ))}
                    </div>
                    <p className="xs muted mb-0">{DUEL_GAMES[gameKind].desc}</p>

                    <div className="row wrap" style={{ gap: 8 }}>
                      <span className="xs muted">Einsatz:</span>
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
                        style={{ width: "6.5rem" }}
                        inputMode="decimal"
                        aria-label="Eigener Einsatz in ETH"
                      />
                    </div>
                    <div className="row wrap" style={{ gap: 8 }}>
                      <span className="xs muted">Gegner:</span>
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
                        style={{ minWidth: 220 }}
                      >
                        <option value="">Offen für alle Spieler</option>
                        {opponents?.map((o) => (
                          <option key={`${o.petId}`} value={`${o.owner.toLowerCase()}|${o.petName}`}>
                            {o.petName} (Lv {o.level} · {short(o.owner)})
                          </option>
                        ))}
                      </select>
                      <input
                        value={targetAddress}
                        onChange={(e) => {
                          setTargetAddress(e.target.value);
                          setTargetName("");
                        }}
                        placeholder="oder 0x… Wallet-Adresse"
                        style={{ flex: "1 1 200px" }}
                      />
                    </div>
                    {targetAddress.trim() && (
                      <div className="xs" style={{ color: "var(--accent)" }}>
                        Gezielte Herausforderung an <strong>{targetName || short(targetAddress)}</strong> – erhält eine
                        Push-Benachrichtigung auf dem Handy!
                      </div>
                    )}

                    <button type="button" className="btn primary" disabled={!!tx.pending} onClick={createNewDuel}>
                      Herausforderung erstellen &amp; meinen Lauf spielen ({stakeStr || "0"} ETH)
                    </button>
                  </section>

                  <section className="card stack-sm">
                    <h3 style={{ margin: 0 }} className="row">
                      <PixelIcon name="scroll" size={18} /> Offene &amp; letzte Duelle
                    </h3>
                    {!duelData || duelData.list.length === 0 ? (
                      <p className="xs muted mb-0">Noch keine 1v1-Duelle – erstelle das erste oben!</p>
                    ) : (
                      duelData.list.map((d) => {
                        const mine = address?.toLowerCase() === d.creator.toLowerCase();
                        const g = DUEL_GAMES[d.gameKind] ?? DUEL_GAMES[0];
                        const m = duelData.meta[d.id.toString()];
                        const targetedToMe = !!m?.targetAddress && !!address && m.targetAddress.toLowerCase() === address.toLowerCase();
                        const targetedToOther = !!m?.targetAddress && !targetedToMe && !mine;
                        return (
                          <div
                            key={d.id.toString()}
                            className={`card ${targetedToMe && d.status === 1 ? "highlight" : "subtle"} mb-0 row between wrap`}
                          >
                            <div>
                              <div className="row wrap" style={{ gap: 6 }}>
                                <strong className="small row">
                                  #{d.id.toString()} · <PixelIcon name={g.icon} size={14} /> {g.title}
                                </strong>
                                {targetedToMe && d.status === 1 && <span className="badge ok">An dich!</span>}
                                {m?.targetAddress && mine && d.status === 1 && (
                                  <span className="badge cyan">An {m.targetName || short(m.targetAddress)}</span>
                                )}
                              </div>
                              <div className="xs muted">
                                Einsatz: <strong>{d.stake === 0n ? "Gratis" : `${formatEther(d.stake)} ETH`}</strong> ·{" "}
                                {m?.creatorName ?? `Pet #${d.creatorPet.toString()}`} ({short(d.creator)})
                              </div>
                            </div>
                            {d.status === 1 ? (
                              mine ? (
                                <button
                                  type="button"
                                  className="btn ghost small"
                                  disabled={!!tx.pending}
                                  onClick={() =>
                                    tx
                                      .send("Duell abbrechen", {
                                        ...c.PetProgression!,
                                        functionName: "cancelDuel",
                                        args: [d.id],
                                      })
                                      .then(() => refetchDuels())
                                  }
                                >
                                  Abbrechen
                                </button>
                              ) : targetedToOther ? (
                                <span className="badge">Reserviert für {m?.targetName || short(m!.targetAddress!)}</span>
                              ) : (
                                <button
                                  type="button"
                                  className="btn primary small"
                                  disabled={!!tx.pending}
                                  onClick={() => joinExistingDuel(d)}
                                >
                                  Annehmen ({d.stake === 0n ? "Gratis" : `${formatEther(d.stake)} ETH`})
                                </button>
                              )
                            ) : d.status === 3 ? (
                              <span className="badge ok">Sieger: Pet #{d.winnerPet.toString()}</span>
                            ) : d.status === 4 ? (
                              <span className="badge">Abgebrochen</span>
                            ) : (
                              <span className="badge cyan">Läuft…</span>
                            )}
                          </div>
                        );
                      })
                    )}
                  </section>
                </>
              )}
            </div>
          )}
        </>
      )}

      <Modal open={!!playModal} title="🥊 1v1-Skill-Duell – Dein Lauf!" onClose={() => setPlayModal(null)}>
        {playModal &&
          (playModal.gameKind === 1 ? (
            <CodeDuelGame seed={playModal.seed} onDone={onPlayDone} />
          ) : (
            <ReflexDuelGame seed={playModal.seed} onDone={onPlayDone} />
          ))}
      </Modal>
    </div>
  );
}

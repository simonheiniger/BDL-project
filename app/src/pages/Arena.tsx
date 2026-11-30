import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAccount } from "wagmi";
import { formatEther, type Address } from "viem";
import { STAT_NAMES, useContracts, zoneString } from "../contracts";
import { winProbabilities } from "../gamemath";
import { loadPet, prettyDe, useChainQuery, useMyPets, useTx } from "../hooks";
import { PetMiniCard, StatusBanner, TxStatus, formatDuration, short } from "../components/common";

const CHECKIN_URL = import.meta.env.VITE_CHECKIN_URL ?? `http://${location.hostname}:8787`;
const STATUS_LABEL = ["–", "🟢 Offen", "⏳ Läuft", "🏆 Entschieden", "↩️ Erstattet"];
const ZHAW = { lat: 47.4973, lon: 8.7293 };
const ALLOW_FALLBACK = import.meta.env.DEV;

type Entry = { petId: bigint; player: Address; stats: readonly number[]; level: number };
type T = {
  id: bigint;
  zone: string;
  start: number;
  end: number;
  entryFee: bigint;
  host: Address;
  status: number;
  challenge: number;
  winnerPet: bigint;
  entries: Entry[];
};

function getPosition(): Promise<{ lat: number; lon: number; real: boolean } | null> {
  const fallback = ALLOW_FALLBACK ? { ...ZHAW, real: false } : null;
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(fallback);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, real: true }),
      () => resolve(fallback),
      { timeout: 10000, enableHighAccuracy: true },
    );
  });
}

export default function Arena() {
  const { address } = useAccount();
  const c = useContracts();
  const { data: myPetIds } = useMyPets();
  const { data: myPetViews } = useChainQuery(
    ["arenaMyPets", myPetIds?.join(",")],
    async (pc, c) => (await Promise.all(myPetIds!.map((id) => loadPet(pc, c, id)))).filter((v) => v !== null),
    !!myPetIds,
  );
  const tx = useTx();
  const [petFor, setPetFor] = useState<Record<string, string>>({});
  const [info, setInfo] = useState<{ kind: "info" | "ok" | "err"; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const { data, isLoading } = useChainQuery(["arena"], async (pc, c) => {
    const n = Number(await pc.readContract({ ...c.Arena, functionName: "tournamentCount" }));
    const nCh = Number(await pc.readContract({ ...c.Arena, functionName: "challengeCount" }));
    const challenges = [];
    for (let i = 0; i < nCh; i++) {
      const [name, weights] = (await pc.readContract({ ...c.Arena, functionName: "getChallenge", args: [BigInt(i)] })) as [
        string,
        readonly number[],
      ];
      challenges.push({ name: prettyDe(name), weights: weights.map(Number) });
    }
    const list: T[] = [];
    const seenPets = new Set<string>();
    for (let i = n; i >= 1; i--) {
      const t = (await pc.readContract({ ...c.Arena, functionName: "tournaments", args: [BigInt(i)] })) as readonly unknown[];
      const entries = (await pc.readContract({ ...c.Arena, functionName: "getEntries", args: [BigInt(i)] })) as Entry[];
      entries.forEach((e) => seenPets.add(e.petId.toString()));
      list.push({
        id: BigInt(i),
        zone: zoneString(t[0] as string),
        start: Number(t[1]),
        end: Number(t[2]),
        entryFee: t[3] as bigint,
        host: t[6] as Address,
        status: Number(t[8]),
        challenge: Number(t[9]),
        winnerPet: t[10] as bigint,
        entries: entries.map((e) => ({ ...e, stats: e.stats.map(Number), level: Number(e.level) })),
      });
    }
    const petNames: Record<string, string> = {};
    await Promise.all(
      [...seenPets].map(async (pid) => {
        const v = await loadPet(pc, c, BigInt(pid)).catch(() => null);
        if (v) petNames[pid] = v.name;
      }),
    );
    const block = await pc.getBlock();
    return { list, challenges, petNames, now: Number(block.timestamp) };
  });

  const { data: pending } = useChainQuery(
    ["arenaPending", address],
    (pc, c) => pc.readContract({ ...c.Arena, functionName: "pending", args: [address] }) as Promise<bigint>,
    !!address,
  );

  async function join(t: T) {
    const petId = petFor[t.id.toString()] ?? myPetViews?.[0]?.id.toString();
    if (!petId || !c || !address) return;
    setInfo({ kind: "info", text: "📍 Dein Standort wird geprüft – bitte im Browser erlauben, falls gefragt…" });
    const pos = await getPosition();
    if (!pos) {
      setInfo({
        kind: "err",
        text: "📍 Standort-Freigabe nötig: Turniere finden in einer bestimmten Region statt. Bitte erlaube den Standort im Browser und versuche es erneut.",
      });
      return;
    }
    let res: Response;
    try {
      res = await fetch(`${CHECKIN_URL}/checkin`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ player: address, petId: Number(petId), tournamentId: Number(t.id), lat: pos.lat, lon: pos.lon }),
      });
    } catch {
      setInfo({ kind: "err", text: "Check-in-Server ist gerade nicht erreichbar. Bitte später nochmal versuchen." });
      return;
    }
    const body = await res.json();
    if (!res.ok) {
      setInfo({ kind: "err", text: `Standort-Check fehlgeschlagen: ${body.error}` });
      return;
    }
    setInfo({
      kind: "ok",
      text: `✅ Standort bestätigt (Zone ${body.zone}${pos.real ? "" : " · Demo-Standort"}) – bestätige jetzt die Anmeldung in MetaMask!`,
    });
    await tx.send(`Für Turnier #${t.id} angemeldet`, {
      ...c.Arena,
      functionName: "join",
      args: [t.id, BigInt(petId), BigInt(body.expiry), body.signature],
      value: t.entryFee,
    });
  }

  return (
    <>
      <h2>⚔️ Arena – Regionale Turniere</h2>
      <p className="muted small">
        Tritt mit deinem Pet gegen andere Spieler aus deiner Umgebung an! Die Disziplin wird erst am Ende ausgelost –
        stärkere Werte erhöhen deine Gewinnchance, aber auch kleinere Pets haben eine Chance auf den Pokal!
      </p>

      <TxStatus {...tx} />
      {info && (
        <StatusBanner kind={info.kind} onClose={() => setInfo(null)}>
          {info.text}
        </StatusBanner>
      )}

      {c && pending !== undefined && pending > 0n && (
        <div className="card ok-card row between wrap">
          <div>
            <strong>💰 Arena-Guthaben bereit: {formatEther(pending)} ETH</strong>
            <div className="xs muted">Erstattungen oder Host-Belohnung abholen</div>
          </div>
          <button
            className="btn primary small"
            disabled={!!tx.pending}
            onClick={() => tx.send("Arena-Guthaben ausgezahlt", { ...c.Arena, functionName: "withdraw" })}
          >
            💸 Auszahlen
          </button>
        </div>
      )}

      {isLoading && <p className="muted small">Lade Turniere…</p>}
      {!isLoading && data?.list.length === 0 && (
        <StatusBanner kind="info">Gerade laufen noch keine Turniere. Schau bald wieder vorbei!</StatusBanner>
      )}
      {!isLoading &&
        data &&
        data.list.length > 0 &&
        !data.list.some((t) => {
          const nowSec = Math.max(data.now, Math.floor(nowMs / 1000));
          return t.status === 1 && nowSec >= t.start && nowSec <= t.end;
        }) && (
          <StatusBanner kind="info">
            <strong>⏰ Aktuell ist kein Turnier zur Anmeldung offen.</strong> Sobald ein Veranstalter ein neues Turnier
            startet, kannst du hier direkt dein Pet anmelden!
          </StatusBanner>
        )}

      {data?.list.map((t) => {
        const nowSec = Math.max(data.now, Math.floor(nowMs / 1000));
        const upcoming = t.status === 1 && nowSec < t.start;
        const expired = t.status === 1 && nowSec > t.end;
        const open = t.status === 1 && !upcoming && !expired;
        const leftSec = Math.max(0, t.end - nowSec);
        const joined = t.entries.some((e) => e.player.toLowerCase() === address?.toLowerCase());
        const pool = t.entryFee * BigInt(t.entries.length);
        const selId = petFor[t.id.toString()] ?? myPetViews?.[0]?.id.toString() ?? "";

        const badge = upcoming
          ? { cls: "cyan", text: "🕒 Startet bald" }
          : expired
            ? { cls: "", text: "⏰ Abgelaufen" }
            : { cls: `s${t.status}`, text: STATUS_LABEL[t.status] ?? "–" };

        return (
          <section key={t.id.toString()} className={`card ${open ? "highlight" : ""}`}>
            <div className="row between wrap">
              <div>
                <h3 style={{ margin: 0 }}>
                  🏟️ Turnier #{t.id.toString()} · Standort-Zone <code>{t.zone}</code>
                </h3>
                <div className="xs muted mt-1">
                  {new Date(t.start * 1000).toLocaleString("de-CH")} – {new Date(t.end * 1000).toLocaleString("de-CH")}
                  {open && leftSec > 0 && (
                    <strong style={{ color: "var(--accent)", marginLeft: 8 }}>
                      · ⏳ noch {formatDuration(leftSec)}
                    </strong>
                  )}
                </div>
              </div>
              <span className={`badge ${badge.cls}`}>{badge.text}</span>
            </div>

            <div className="row wrap mt-2">
              <span className="badge">🎟️ Startgeld: {formatEther(t.entryFee)} ETH</span>
              <span className="badge gold">🏆 Preispool: {formatEther(pool)} ETH</span>
              <span className="badge">👥 {t.entries.length} Teilnehmer</span>
              <span className="xs muted">70 % Sieger-Pet · 20 % Host ({short(t.host)}) · 10 % Kasse</span>
            </div>

            {expired && (
              <p className="xs muted mt-2 mb-0">
                ⏰ Anmeldefrist ist abgelaufen
                {t.entries.length === 0 ? " (keine Teilnehmer)." : " – wartet auf Auslosung durch den Veranstalter."}
              </p>
            )}
            {upcoming && (
              <p className="xs muted mt-2 mb-0">
                🕒 Anmeldung öffnet am {new Date(t.start * 1000).toLocaleString("de-CH")}.
              </p>
            )}

            {t.status === 3 && (
              <div className="mt-2">
                <StatusBanner kind="ok">
                  👑 <strong>Sieger:</strong>{" "}
                  <Link to={`/pet/${t.winnerPet}`}>
                    {data.petNames[t.winnerPet.toString()] ?? `Pet #${t.winnerPet.toString()}`}
                  </Link>{" "}
                  in der Disziplin <strong>{data.challenges[t.challenge]?.name}</strong>!
                </StatusBanner>
              </div>
            )}

            {t.entries.length > 0 && (
              <div className="table-wrap mt-2">
                <table>
                  <thead>
                    <tr>
                      <th>Teilnehmer</th>
                      <th>Level</th>
                      {data.challenges.map((ch) => (
                        <th key={ch.name} title={`Gewichtung ${STAT_NAMES.join("/")}: ${ch.weights.join("/")}`}>
                          {ch.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {t.entries.map((e, i) => {
                      const isWinner = t.status === 3 && e.petId === t.winnerPet;
                      const isMine = e.player.toLowerCase() === address?.toLowerCase();
                      const label = data.petNames[e.petId.toString()] ?? `Pet #${e.petId.toString()}`;
                      return (
                        <tr key={e.petId.toString()} className={isWinner ? "winner" : isMine ? "mine" : ""}>
                          <td>
                            {isWinner && "👑 "}
                            <Link to={`/pet/${e.petId}`}>{label}</Link>
                            {isMine && <span className="badge cyan" style={{ marginLeft: 6 }}>Du</span>}
                          </td>
                          <td>Lv {e.level}</td>
                          {data.challenges.map((ch) => (
                            <td key={ch.name}>{(winProbabilities(t.entries, ch.weights)[i] * 100).toFixed(1)}%</td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {open && address && !joined && (myPetViews?.length ?? 0) > 0 && (
              <div className="card subtle mt-2 mb-0 stack-sm">
                <strong className="small">🐾 Welches Pet soll antreten?</strong>
                <div className="pet-picker">
                  {myPetViews!.map((v) => {
                    const idStr = v.id.toString();
                    const topIdx = v.pet.stats.reduce(
                      (best, val, idx, arr) => (Number(val) > Number(arr[best]) ? idx : best),
                      0,
                    );
                    return (
                      <PetMiniCard
                        key={idStr}
                        view={v}
                        selected={selId === idStr}
                        subtitle={`Stärke: ${STAT_NAMES[topIdx]} ${Number(v.pet.stats[topIdx])}`}
                        onClick={() => setPetFor({ ...petFor, [t.id.toString()]: idStr })}
                      />
                    );
                  })}
                </div>
                <button className="btn primary" disabled={!!tx.pending || !selId} onClick={() => join(t)}>
                  📍 Standort prüfen & anmelden ({formatEther(t.entryFee)} ETH)
                </button>
              </div>
            )}

            {joined && t.status === 1 && (
              <div className="mt-2">
                <StatusBanner kind="ok">
                  ✅ Du bist für dieses Turnier angemeldet! Sobald die Zeit abläuft, wird der Sieger ausgelost.
                </StatusBanner>
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}

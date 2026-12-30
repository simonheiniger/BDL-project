import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAccount, useChainId, usePublicClient } from "wagmi";
import { useTranslation } from "react-i18next";
import { WeeklyChallenge } from "../components/WeeklyChallenge";
import { BattleArena } from "../components/BattleArena";
import { PixelIcon } from "../components/PixelIcons";
import {
  encodeAbiParameters,
  formatEther,
  keccak256,
  parseEther,
  parseEventLogs,
  stringToHex,
  type Address,
  type Hex,
} from "viem";
import { STAT_NAMES, useContracts, zoneString } from "../contracts";
import { winProbabilities } from "../gamemath";
import { loadPet, prettyDe, useChainQuery, useMyPets, usePreferredPetId, useTx, type PetView } from "../hooks";
import { Modal, PetMiniCard, StatusBanner, TxStatus, formatDuration, short } from "../components/common";
import { encodeGeohash } from "../../api/_geohash";
import { API_BASE } from "../native";
import { useSettle } from "../components/AutoSettle";

const CHECKIN_URL = import.meta.env.VITE_CHECKIN_URL ?? `http://${location.hostname}:8787`;
const STATUS_LABEL = ["–", "Offen", "Auslosung", "Entschieden", "Erstattet"];
const ZHAW = { lat: 47.4973, lon: 8.7293 };
const ALLOW_FALLBACK = import.meta.env.DEV;
const REVEAL_WINDOW = 200;
const SEED_STORAGE_KEY = "bdl.arena.seeds";

const ZONE_PRESETS = [
  { code: "u0qnnw", icon: "", title: "ZHAW Winterthur", sub: "Campus · ~1 km" },
  { code: "u0qn", icon: "", title: "Winterthur", sub: "Grossraum · ~40 km" },
  { code: "u0q", icon: "", title: "Region Zürich", sub: "Ostschweiz · ~150 km" },
] as const;

const DURATION_PRESETS = [
  { min: 15, label: "15 Min" },
  { min: 60, label: "1 Std" },
  { min: 240, label: "4 Std" },
  { min: 1440, label: "24 Std" },
  { min: 10080, label: "7 Tage" },
] as const;

const FEE_PRESETS = [
  { val: "0", label: "Gratis" },
  { val: "0.00001", label: "0.00001 ETH" },
  { val: "0.0001", label: "0.0001 ETH" },
] as const;

type Entry = { petId: bigint; player: Address; stats: readonly number[]; level: number };
type T = {
  id: bigint;
  zone: string;
  start: number;
  end: number;
  entryFee: bigint;
  organizer: Address;
  host: Address;
  closeBlock: number;
  status: number;
  challenge: number;
  winnerPet: bigint;
  entries: Entry[];
};

function loadSeeds(): Record<string, Hex> {
  try {
    return JSON.parse(localStorage.getItem(SEED_STORAGE_KEY) ?? "{}") as Record<string, Hex>;
  } catch {
    return {};
  }
}
function saveSeed(chainId: number, tid: bigint, seed: Hex) {
  try {
    const all = loadSeeds();
    all[`${chainId}:${tid}`] = seed;
    localStorage.setItem(SEED_STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* privater Modus */
  }
}
function randomSeed(): Hex {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
function commitOf(seed: Hex): Hex {
  return keccak256(encodeAbiParameters([{ type: "bytes32" }], [seed]));
}

/** Seed beim Server hinterlegen, damit der Bot nach Anmeldeschluss auslosen kann (api/_tournament.ts) */
async function uploadSeed(chainId: number, id: string, seed: Hex): Promise<boolean> {
  return fetch(`${API_BASE}/api/reveal`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "seed", id, seed, chainId }),
  }).then((r) => r.ok, () => false);
}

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

/** Wettkampf-Bereich: Wochen-Challenge (Koennen, Rangliste) und Events vor Ort (bisherige Standort-Turniere) */
export default function Arena() {
  const { t } = useTranslation("compete");
  const { address } = useAccount();
  const { data: ids } = useMyPets();
  const { data: pets } = useChainQuery(
    ["competePets", ids?.join(",")],
    async (pc, c) =>
      (await Promise.all(ids!.map((id) => loadPet(pc, c, id)))).filter((v): v is PetView => !!v && !v.egg && !v.dead),
    !!ids,
  );
  const [petId, setPetId] = usePreferredPetId();
  const [tab, setTab] = useState<"weekly" | "endless" | "events">("weekly");
  const pet = pets?.find((p) => p.id.toString() === petId) ?? pets?.[0];

  return (
    <div className="stack">
      <div className="arena-tabs arena-tabs-3" role="tablist">
        {(["weekly", "endless", "events"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={`arena-tab ${tab === k ? "active" : ""}`}
            onClick={() => setTab(k)}
          >
            <PixelIcon name={k === "weekly" ? "trophy" : k === "endless" ? "sword" : "pin"} size={16} />
            <span>{t(`tabs.${k}`)}</span>
          </button>
        ))}
      </div>

      {tab === "events" ? (
        <ArenaEvents />
      ) : !address ? (
        <p className="muted small">{t("weekly.connect")}</p>
      ) : pets && pet ? (
        <>
          {pets.length > 1 && (
            <div className="gm-pet-strip">
              {pets.map((p) => (
                <button
                  key={p.id.toString()}
                  type="button"
                  className={`gm-pet-pill ${p.id === pet.id ? "active" : ""}`}
                  onClick={() => setPetId(p.id.toString())}
                >
                  <img src={p.image} alt={p.name} className="pixel" width={24} height={24} />
                  <div className="gm-pet-pill-txt">
                    <strong>{p.name}</strong>
                  </div>
                </button>
              ))}
            </div>
          )}
          {tab === "weekly" ? (
            <WeeklyChallenge owner={address} pet={pet} pets={pets} mode="wallet" />
          ) : (
            <BattleArena pet={pet} owner={address} mode="wallet" />
          )}
        </>
      ) : (
        <p className="muted small">{t(pets ? "weekly.noPet" : "weekly.loading")}</p>
      )}
    </div>
  );
}

/** Events vor Ort: regionale Turniere mit Standort-Check-in (Arena-Contract) */
function ArenaEvents() {
  const { address } = useAccount();
  const chainId = useChainId();
  const pc = usePublicClient();
  const c = useContracts();
  const { data: myPetIds } = useMyPets();
  const { data: myPetViews } = useChainQuery(
    ["arenaMyPets", myPetIds?.join(",")],
    // Eier (noch ohne Stats) koennen nicht antreten
    async (pc, c) => (await Promise.all(myPetIds!.map((id) => loadPet(pc, c, id)))).filter((v): v is PetView => v !== null && !v.egg),
    !!myPetIds,
  );
  const tx = useTx();
  const [preferredPetId, setPreferredPetId] = usePreferredPetId();
  const [petFor, setPetFor] = useState<Record<string, string>>({});
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [info, setInfo] = useState<{ kind: "info" | "ok" | "err"; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [seeds, setSeeds] = useState<Record<string, Hex>>(loadSeeds);
  const [manualSeed, setManualSeed] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"open" | "past" | "all">("open");

  // Modal: Neues Turnier eroeffnen
  const [createOpen, setCreateOpen] = useState(false);
  const [zoneMode, setZoneMode] = useState<"preset" | "gps">("preset");
  const [zoneCode, setZoneCode] = useState("u0qnnw");
  const [zonePrecision, setZonePrecision] = useState<4 | 5 | 6>(5);
  const [gpsPos, setGpsPos] = useState<{ lat: number; lon: number } | null>(null);
  const [locBusy, setLocBusy] = useState(false);
  const [minutes, setMinutes] = useState(60);
  const [customDuration, setCustomDuration] = useState(false);
  const [feeStr, setFeeStr] = useState("0.00001");
  const [customFee, setCustomFee] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const { data, isLoading } = useChainQuery(["arena"], async (pc, c) => {
    const [n, nCh] = (
      await Promise.all([
        pc.readContract({ ...c.Arena, functionName: "tournamentCount" }),
        pc.readContract({ ...c.Arena, functionName: "challengeCount" }),
      ])
    ).map(Number);
    const challenges = (
      await Promise.all(
        Array.from(
          { length: nCh },
          (_, i) =>
            pc.readContract({ ...c.Arena, functionName: "getChallenge", args: [BigInt(i)] }) as Promise<
              [string, readonly number[]]
            >,
        ),
      )
    ).map(([name, weights]) => ({ name: prettyDe(name), weights: weights.map(Number) }));
    const ids = Array.from({ length: n }, (_, k) => BigInt(n - k)); // neueste zuerst
    const raw = await Promise.all(
      ids.map((id) =>
        Promise.all([
          pc.readContract({ ...c.Arena, functionName: "tournaments", args: [id] }) as Promise<readonly unknown[]>,
          pc.readContract({ ...c.Arena, functionName: "getEntries", args: [id] }) as Promise<Entry[]>,
        ]),
      ),
    );
    const list: T[] = [];
    const seenPets = new Set<string>();
    for (const [k, [t, entries]] of raw.entries()) {
      const i = ids[k];
      entries.forEach((e) => seenPets.add(e.petId.toString()));
      list.push({
        id: i,
        zone: zoneString(t[0] as string),
        start: Number(t[1]),
        end: Number(t[2]),
        entryFee: t[3] as bigint,
        organizer: t[5] as Address,
        host: t[6] as Address,
        closeBlock: Number(t[7]),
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
    return { list, challenges, petNames, now: Number(block.timestamp), blockNumber: Number(block.number) };
  });

  // Seeds nachreichen, falls das beim Eroeffnen nicht geklappt hat (z.B. Tab zu frueh geschlossen)
  const unsettled = (data?.list ?? []).filter((t) => t.status < 3 && seeds[`${chainId}:${t.id}`]).map((t) => t.id.toString()).join(",");
  const [seedsReady, setSeedsReady] = useState(false);
  useEffect(() => {
    if (!data) return;
    let on = true;
    void Promise.all(unsettled.split(",").filter(Boolean).map((id) => uploadSeed(chainId, id, seeds[`${chainId}:${id}`]))).then(
      () => on && setSeedsReady(true),
    );
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainId, unsettled, !!data]);
  // Laeuft die Frist ab, waehrend die Seite offen ist: sofort auslosen lassen
  const due = seedsReady
    ? (data?.list ?? []).filter((t) => t.entries.length > 0 && (t.status === 2 || (t.status === 1 && nowMs / 1000 > t.end + 5)))
    : [];
  useSettle(due.map((t) => t.id.toString()));

  const { data: pending } = useChainQuery(
    ["arenaPending", address],
    (pc, c) => pc.readContract({ ...c.Arena, functionName: "pending", args: [address] }) as Promise<bigint>,
    !!address,
  );

  async function pickMyLocation(prec = zonePrecision) {
    setZoneMode("gps");
    if (gpsPos) {
      setZoneCode(encodeGeohash(gpsPos.lat, gpsPos.lon, prec));
      return;
    }
    setLocBusy(true);
    const pos = await getPosition();
    setLocBusy(false);
    if (!pos) {
      setInfo({
        kind: "err",
        text: "Standort konnte nicht ermittelt werden. Bitte erlaube den Standort im Browser oder wähle eine fertige Region.",
      });
      setZoneMode("preset");
      return;
    }
    setGpsPos({ lat: pos.lat, lon: pos.lon });
    setZoneCode(encodeGeohash(pos.lat, pos.lon, prec));
  }

  async function createTournament() {
    if (!c || !pc || !address) return;
    const cleanZone = zoneCode.trim().toLowerCase();
    if (!/^[0-9b-hjkmnp-z]{2,8}$/.test(cleanZone)) {
      setInfo({ kind: "err", text: "Ungültiger Zonen-Code (2–8 Zeichen, z. B. u0qnnw)." });
      return;
    }
    let feeWei: bigint;
    try {
      feeWei = parseEther(feeStr || "0");
    } catch {
      setInfo({ kind: "err", text: "Ungültiges Startgeld (bitte eine Zahl wie 0.00001 eingeben)." });
      return;
    }
    const mins = Math.max(2, Math.min(43200, Math.floor(minutes) || 60));
    const seed = randomSeed();
    const block = await pc.getBlock();
    const chainNow = Number(block.timestamp);
    const wallNow = Math.floor(Date.now() / 1000);
    // Sofort offen fuer sowohl Chain-Zeit als auch echte Uhrzeit
    const start = BigInt(Math.min(chainNow, wallNow));
    const end = BigInt(Math.max(chainNow, wallNow) + mins * 60);
    const zoneBytes = stringToHex(cleanZone, { size: 8 });

    const rc = await tx.send("Neues Turnier eröffnet", {
      ...c.Arena,
      functionName: "createTournament",
      args: [zoneBytes, start, end, feeWei, commitOf(seed), address],
    });
    if (!rc) return;

    const created = parseEventLogs({ abi: c.Arena.abi, eventName: "TournamentCreated", logs: rc.logs })[0];
    const tid = (created?.args as { id?: bigint } | undefined)?.id;
    if (tid !== undefined) {
      // Push an die Handy-Apps (Firebase); Fehler hier blockieren das Turnier nicht
      fetch(`${API_BASE}/api/notify-tournament`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ txHash: rc.transactionHash }),
      }).catch(() => {});
      saveSeed(chainId, tid, seed);
      setSeeds(loadSeeds());
      const stored = await uploadSeed(chainId, tid.toString(), seed);
      setInfo({
        kind: "ok",
        text: `Turnier #${tid} in Zone ${cleanZone} ist jetzt offen! ${
          stored
            ? "Der Sieger wird nach Anmeldeschluss automatisch ausgelost."
            : "Automatische Auslosung gerade nicht möglich – der geheime Seed liegt in diesem Browser, bitte nach Anmeldeschluss selbst auslosen."
        }`,
      });
    }
    setCreateOpen(false);
  }

  async function revealTournament(t: T, rawSeed: string) {
    if (!c) return;
    const s = rawSeed.trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(s)) {
      setInfo({ kind: "err", text: "Ungültiger Auslosungs-Seed (muss mit 0x beginnen und 66 Zeichen lang sein)." });
      return;
    }
    await tx.send(`Turnier #${t.id} ausgelost!`, {
      ...c.Arena,
      functionName: "reveal",
      args: [t.id, s as Hex],
    });
  }

  async function join(t: T) {
    const defaultPetId = myPetViews?.some((v) => v.id.toString() === preferredPetId)
      ? preferredPetId
      : myPetViews?.[0]?.id.toString();
    const petId = petFor[t.id.toString()] ?? defaultPetId;
    if (!petId || !c || !pc || !address || joiningId) return;
    setJoiningId(t.id.toString());
    try {
      // Vorab on-chain pruefen, ob Wallet bereits angemeldet ist (verhindert doppelte MetaMask-Popups)
      const already = (await pc
        .readContract({ ...c.Arena, functionName: "playerJoined", args: [t.id, address] })
        .catch(() => false)) as boolean;
      if (already) {
        setInfo({
          kind: "ok",
          text: "Du bist bei diesem Turnier bereits angemeldet! (Max. 1 Pet pro Wallet.)",
        });
        return;
      }
      setInfo({ kind: "info", text: "Dein Standort wird geprüft – bitte im Browser erlauben, falls gefragt…" });
      const pos = await getPosition();
      if (!pos) {
        setInfo({
          kind: "err",
          text: "Standort-Freigabe nötig: Turniere finden in einer bestimmten Region statt. Bitte erlaube den Standort im Browser und versuche es erneut.",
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
        text: `Standort bestätigt (Zone ${body.zone}${pos.real ? "" : " · Demo-Standort"}) – bestätige jetzt die Anmeldung in MetaMask!`,
      });
      await tx.send(`Für Turnier #${t.id} angemeldet`, {
        ...c.Arena,
        functionName: "join",
        args: [t.id, BigInt(petId), BigInt(body.expiry), body.signature],
        value: t.entryFee,
      });
    } finally {
      setJoiningId(null);
    }
  }

  const nowSecAll = data ? Math.max(data.now, Math.floor(nowMs / 1000)) : Math.floor(nowMs / 1000);
  const isOpenOrActive = (t: T) => (t.status === 1 && nowSecAll <= t.end) || t.status === 2;
  const openList = data ? data.list.filter(isOpenOrActive) : [];
  const pastList = data ? data.list.filter((t) => !isOpenOrActive(t)) : [];
  const shownList = filter === "open" ? openList : filter === "past" ? pastList : (data?.list ?? []);

  return (
    <>
      <div className="row between wrap" style={{ marginBottom: 8 }}>
        <div>
          <h2 style={{ marginBottom: 2 }}>Events vor Ort – Regionale Turniere</h2>
          <p className="muted small mb-0">
            Tritt mit deinem Pet gegen andere Spieler aus deiner Umgebung an – oder eröffne selbst ein Turnier als
            Veranstalter!
          </p>
        </div>
        {address && c && (
          <button className="btn primary" onClick={() => setCreateOpen(true)}>
            Turnier eröffnen
          </button>
        )}
      </div>

      <TxStatus {...tx} />
      {info && (
        <StatusBanner kind={info.kind} onClose={() => setInfo(null)}>
          {info.text}
        </StatusBanner>
      )}

      {c && pending !== undefined && pending > 0n && (
        <div className="card ok-card row between wrap">
          <div>
            <strong>Arena-Guthaben bereit: {formatEther(pending)} ETH</strong>
            <div className="xs muted">Erstattungen oder Veranstalter-Anteil (20 %) abholen</div>
          </div>
          <button
            className="btn primary small"
            disabled={!!tx.pending}
            onClick={() => tx.send("Arena-Guthaben ausgezahlt", { ...c.Arena, functionName: "withdraw" })}
          >
            Auszahlen
          </button>
        </div>
      )}

      {isLoading && <p className="muted small">Lade Turniere…</p>}
      {!isLoading && data?.list.length === 0 && (
        <StatusBanner kind="info">
          Noch keine Turniere vorhanden. Klicke oben rechts auf <strong>„Turnier eröffnen“</strong>, um das erste zu
          starten!
        </StatusBanner>
      )}
      {!isLoading && data && data.list.length > 0 && (
        <div className="row wrap mb-2" style={{ gap: 8 }}>
          <button
            type="button"
            className={`chip ${filter === "open" ? "active" : ""}`}
            onClick={() => setFilter("open")}
          >
            Offene ({openList.length})
          </button>
          <button
            type="button"
            className={`chip ${filter === "past" ? "active" : ""}`}
            onClick={() => setFilter("past")}
          >
            Vergangene ({pastList.length})
          </button>
          <button
            type="button"
            className={`chip ${filter === "all" ? "active" : ""}`}
            onClick={() => setFilter("all")}
          >
            Alle ({data.list.length})
          </button>
        </div>
      )}

      {!isLoading && data && filter === "open" && openList.length === 0 && (
        <StatusBanner kind="info">
          <div className="row between wrap">
            <span>
              <strong>Aktuell ist kein Turnier zur Anmeldung offen.</strong> Starte selbst ein neues oder schau dir
              vergangene Turniere an!
            </span>
            <div className="row wrap" style={{ gap: 8 }}>
              {pastList.length > 0 && (
                <button type="button" className="btn ghost small" onClick={() => setFilter("past")}>
                  Vergangene ({pastList.length})
                </button>
              )}
              {address && c && (
                <button className="btn primary small" onClick={() => setCreateOpen(true)}>
                  Jetzt Turnier eröffnen
                </button>
              )}
            </div>
          </div>
        </StatusBanner>
      )}

      {!isLoading && data && filter === "past" && pastList.length === 0 && (
        <section className="card">
          <p className="muted small mb-0">Noch keine vergangenen Turniere vorhanden.</p>
        </section>
      )}

      {data &&
        shownList.map((t) => {
        const nowSec = Math.max(data.now, Math.floor(nowMs / 1000));
        const upcoming = t.status === 1 && nowSec < t.start;
        const expired = t.status === 1 && nowSec > t.end;
        const open = t.status === 1 && !upcoming && !expired;
        const leftSec = Math.max(0, t.end - nowSec);
        const joined = t.entries.some((e) => e.player.toLowerCase() === address?.toLowerCase());
        const isOrganizer = !!address && t.organizer.toLowerCase() === address.toLowerCase();
        const savedSeed = seeds[`${chainId}:${t.id}`];
        const canRefund = t.status === 2 && data.blockNumber > t.closeBlock + REVEAL_WINDOW;
        const pool = t.entryFee * BigInt(t.entries.length);
        const defaultPetId = myPetViews?.some((v) => v.id.toString() === preferredPetId)
          ? preferredPetId
          : myPetViews?.[0]?.id.toString() ?? "";
        const selId = petFor[t.id.toString()] ?? defaultPetId;

        const badge = upcoming
          ? { cls: "cyan", text: "Startet bald" }
          : expired
            ? { cls: "", text: "Abgelaufen" }
            : { cls: `s${t.status}`, text: STATUS_LABEL[t.status] ?? "–" };

        return (
          <section key={t.id.toString()} className={`card ${open ? "highlight" : ""}`}>
            <div className="row between wrap">
              <div>
                <h3 style={{ margin: 0 }}>
                  Turnier #{t.id.toString()} · Standort-Zone <code>{t.zone}</code>
                </h3>
                <div className="xs muted mt-1">
                  {new Date(t.start * 1000).toLocaleString("de-CH")} – {new Date(t.end * 1000).toLocaleString("de-CH")}
                  {open && leftSec > 0 && (
                    <strong style={{ color: "var(--accent)", marginLeft: 8 }}>
                      · noch {formatDuration(leftSec)}
                    </strong>
                  )}
                </div>
              </div>
              <div className="row wrap">
                {isOrganizer && <span className="badge cyan">Veranstalter: Du</span>}
                <span className={`badge ${badge.cls}`}>{badge.text}</span>
              </div>
            </div>

            <div className="row wrap mt-2">
              <span className="badge">Startgeld: {formatEther(t.entryFee)} ETH</span>
              <span className="badge gold">Preispool: {formatEther(pool)} ETH</span>
              <span className="badge">{t.entries.length} Teilnehmer</span>
              <span className="xs muted">70 % Sieger-Pet · 20 % Host ({short(t.host)}) · 10 % Kasse</span>
            </div>

            {/* Veranstalter-Steuerung: Schliessen -> Auslosen */}
            {expired && address && c && (
              <div className="card subtle mt-2 mb-0 row between wrap">
                <div className="small">
                  <strong>Anmeldefrist abgelaufen</strong>
                  <div className="xs muted">
                    {t.entries.length === 0
                      ? "Es hat sich niemand angemeldet."
                      : savedSeed
                        ? "Der Sieger wird automatisch ausgelost, das dauert meist unter einer Minute. Klappt es nicht, kannst du hier selbst auslosen (1/2)."
                        : "Der Sieger wird automatisch ausgelost, das dauert meist unter einer Minute."}
                  </div>
                </div>
                {(savedSeed || isOrganizer) && t.entries.length > 0 && (
                  <button
                    className="btn primary small"
                    disabled={!!tx.pending}
                    onClick={() => tx.send(`Anmeldung für Turnier #${t.id} geschlossen`, { ...c.Arena, functionName: "close", args: [t.id] })}
                  >
                    1/2 Anmeldung schliessen
                  </button>
                )}
              </div>
            )}

            {t.status === 2 && address && c && (
              <div className="card highlight mt-2 mb-0 stack-sm">
                <strong className="small">Schritt 2/2: Sieger auslosen</strong>
                {savedSeed ? (
                  <div className="row between wrap">
                    <span className="xs muted">
                      Der geheime Auslosungs-Seed liegt in deinem Browser bereit. Ein Klick lost Disziplin & Sieger aus!
                    </span>
                    <button
                      className="btn primary small"
                      disabled={!!tx.pending}
                      onClick={() => revealTournament(t, savedSeed)}
                    >
                      Sieger jetzt auslosen
                    </button>
                  </div>
                ) : (
                  <div className="stack-sm">
                    <span className="xs muted">
                      Du hast den Auslosungs-Seed nicht in diesem Browser gespeichert. Falls du ein Backup hast, füge es
                      hier ein:
                    </span>
                    <div className="row wrap">
                      <input
                        className="grow"
                        value={manualSeed[t.id.toString()] ?? ""}
                        onChange={(e) => setManualSeed({ ...manualSeed, [t.id.toString()]: e.target.value })}
                        placeholder="0x… (66 Zeichen Backup-Seed)"
                      />
                      <button
                        className="btn primary small"
                        disabled={!!tx.pending || !(manualSeed[t.id.toString()] ?? "").trim()}
                        onClick={() => revealTournament(t, manualSeed[t.id.toString()] ?? "")}
                      >
                        Auslosen
                      </button>
                    </div>
                  </div>
                )}
                {canRefund && (
                  <div className="row between wrap mt-1">
                    <span className="xs warn-text">Auslosungsfenster abgelaufen – Startgelder können erstattet werden.</span>
                    <button
                      className="btn secondary small"
                      disabled={!!tx.pending}
                      onClick={() => tx.send("Rückerstattung ausgelöst", { ...c.Arena, functionName: "refund", args: [t.id] })}
                    >
                      Startgelder erstatten
                    </button>
                  </div>
                )}
              </div>
            )}

            {savedSeed && t.status < 3 && (
              <div className="mt-1">
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={() => {
                    navigator.clipboard?.writeText(savedSeed);
                    setCopiedId(t.id.toString());
                    setTimeout(() => setCopiedId(null), 2000);
                  }}
                >
                  {copiedId === t.id.toString() ? "Auslosungs-Seed kopiert!" : "Auslosungs-Seed als Backup kopieren"}
                </button>
              </div>
            )}

            {upcoming && (
              <p className="xs muted mt-2 mb-0">
                Anmeldung öffnet am {new Date(t.start * 1000).toLocaleString("de-CH")}.
              </p>
            )}

            {t.status === 3 && myPetIds?.some((p) => p === t.winnerPet) && (
              <div className="mt-2 arena-mywin">
                <span className="arena-mywin-cup" aria-hidden>
                  
                </span>
                <div>
                  <div className="pixel-font small">Dein Pet hat gewonnen!</div>
                  <div className="xs">
                    <Link to={`/pet/${t.winnerPet}`}>
                      {data.petNames[t.winnerPet.toString()] ?? `Pet #${t.winnerPet.toString()}`}
                    </Link>{" "}
                    siegt in <strong>{data.challenges[t.challenge]?.name}</strong> · Urkunde & Preisgeld im Rucksack
                  </div>
                </div>
              </div>
            )}
            {t.status === 3 && !myPetIds?.some((p) => p === t.winnerPet) && (
              <div className="mt-2">
                <StatusBanner kind="ok">
                  <strong>Sieger:</strong>{" "}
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
                            {isWinner && ""}
                            <Link to={`/pet/${e.petId}`}>{label}</Link>
                            {isMine && (
                              <span className="badge cyan" style={{ marginLeft: 6 }}>
                                Du
                              </span>
                            )}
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
                <strong className="small">Welches Pet soll antreten?</strong>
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
                        onClick={() => {
                          setPetFor({ ...petFor, [t.id.toString()]: idStr });
                          setPreferredPetId(idStr);
                        }}
                      />
                    );
                  })}
                </div>
                <button
                  className="btn primary"
                  disabled={!!tx.pending || !!joiningId || !selId}
                  onClick={() => join(t)}
                >
                  {joiningId === t.id.toString()
                    ? "Standort wird geprüft…"
                    : `Standort prüfen & anmelden (${formatEther(t.entryFee)} ETH)`}
                </button>
              </div>
            )}

            {joined && t.status === 1 && (
              <div className="mt-2">
                <StatusBanner kind="ok">
                  Du bist für dieses Turnier angemeldet! Sobald die Zeit abläuft, wird der Sieger ausgelost.
                </StatusBanner>
              </div>
            )}
          </section>
        );
      })}

      {/* Modal: Neues Turnier eroeffnen */}
      <Modal open={createOpen} title="Neues Turnier eröffnen" onClose={() => setCreateOpen(false)}>
        {(() => {
          const matchedPreset = ZONE_PRESETS.find((z) => z.code === zoneCode);
          const durLabel =
            DURATION_PRESETS.find((d) => d.min === minutes)?.label ??
            (minutes >= 60 ? `${(minutes / 60).toFixed(minutes % 60 === 0 ? 0 : 1)} Std` : `${minutes} Min`);
          const feeLabel = Number(feeStr || 0) === 0 ? "Gratis" : `${feeStr} ETH`;
          return (
            <div className="stack">
              {/* Schritt 1: Standort */}
              <div className="modal-section">
                <div className="modal-section-head">
                  <span className="modal-section-title">
                    <span className="step-num">1</span>
                    <span>Standort-Region</span>
                  </span>
                  <span className="badge cyan">Zone {zoneCode || "–"}</span>
                </div>
                <p className="xs muted mb-0">Nur Spieler in dieser Umgebung können am Turnier teilnehmen.</p>

                <div className="zone-grid">
                  {ZONE_PRESETS.map((z) => {
                    const active = zoneMode === "preset" && zoneCode === z.code;
                    return (
                      <button
                        key={z.code}
                        type="button"
                        className={`zone-card ${active ? "active" : ""}`}
                        onClick={() => {
                          setZoneMode("preset");
                          setZoneCode(z.code);
                        }}
                      >
                        <span className="zone-ico">{z.icon}</span>
                        <div>
                          <strong>{z.title}</strong>
                          <span className="xs muted">{z.sub}</span>
                        </div>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className={`zone-card ${zoneMode === "gps" ? "active" : ""}`}
                    disabled={locBusy}
                    onClick={() => pickMyLocation()}
                  >
                    <span className="zone-ico"></span>
                    <div>
                      <strong>{locBusy ? "Suche Ort…" : "Mein Standort"}</strong>
                      <span className="xs muted">
                        {zoneMode === "gps" ? `Aktiv · ${zoneCode}` : "Per GPS erkennen"}
                      </span>
                    </div>
                  </button>
                </div>

                {zoneMode === "gps" && (
                  <div className="row between wrap" style={{ paddingTop: 4 }}>
                    <span className="xs muted">Radius um deinen Standort:</span>
                    <div className="row">
                      {(
                        [
                          [6, "~1 km"],
                          [5, "~5 km"],
                          [4, "~40 km"],
                        ] as const
                      ).map(([p, lbl]) => (
                        <button
                          key={p}
                          type="button"
                          className={`chip small ${zonePrecision === p ? "active" : ""}`}
                          onClick={() => {
                            setZonePrecision(p);
                            pickMyLocation(p);
                          }}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <details className="tech-box" style={{ marginTop: 2 }}>
                  <summary>Eigenen Zonen-Code (Geohash) eingeben</summary>
                  <div className="row wrap">
                    <input
                      value={zoneCode}
                      onChange={(e) => {
                        setZoneMode("preset");
                        setZoneCode(e.target.value.trim().toLowerCase());
                      }}
                      placeholder="z.B. u0qnnw"
                      style={{ width: "9rem", fontFamily: "monospace" }}
                      maxLength={8}
                    />
                    <span className="xs muted">2–8 Zeichen (weniger Zeichen = grössere Region)</span>
                  </div>
                </details>
              </div>

              {/* Schritt 2: Dauer */}
              <div className="modal-section">
                <div className="modal-section-head">
                  <span className="modal-section-title">
                    <span className="step-num">2</span>
                    <span>Anmelde-Dauer</span>
                  </span>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() => setCustomDuration((v) => !v)}
                  >
                    {customDuration ? "Schnellwahl" : "Eigene Zeit"}
                  </button>
                </div>

                {!customDuration ? (
                  <div className="seg-grid">
                    {DURATION_PRESETS.map((d) => (
                      <button
                        key={d.min}
                        type="button"
                        className={`seg-btn ${minutes === d.min ? "active" : ""}`}
                        onClick={() => setMinutes(d.min)}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="row">
                    <input
                      type="number"
                      min={2}
                      max={43200}
                      value={minutes}
                      onChange={(e) => setMinutes(Number(e.target.value) || 15)}
                      style={{ width: "7rem" }}
                    />
                    <span className="small muted">Minuten (2 – 43'200)</span>
                  </div>
                )}
              </div>

              {/* Schritt 3: Startgeld & Preispool */}
              <div className="modal-section">
                <div className="modal-section-head">
                  <span className="modal-section-title">
                    <span className="step-num">3</span>
                    <span>Startgeld (Test-ETH)</span>
                  </span>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() => setCustomFee((v) => !v)}
                  >
                    {customFee ? "Schnellwahl" : "Eigener Betrag"}
                  </button>
                </div>

                {!customFee ? (
                  <div className="seg-grid">
                    {FEE_PRESETS.map((f) => (
                      <button
                        key={f.val}
                        type="button"
                        className={`seg-btn ${feeStr === f.val ? "active" : ""}`}
                        onClick={() => setFeeStr(f.val)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="row">
                    <input
                      value={feeStr}
                      onChange={(e) => setFeeStr(e.target.value)}
                      style={{ width: "7rem" }}
                      inputMode="decimal"
                    />
                    <span className="small muted">ETH pro Teilnehmer</span>
                  </div>
                )}

                <div className="stack-sm" style={{ marginTop: 2 }}>
                  <div className="split-bar" aria-label="Preispool-Aufteilung">
                    <span style={{ width: "70%", background: "var(--accent)" }} />
                    <span style={{ width: "20%", background: "var(--accent2)" }} />
                    <span style={{ width: "10%", background: "#c77dff" }} />
                  </div>
                  <div className="split-legend">
                    <span>
                      <span className="split-dot" style={{ background: "var(--accent)" }} />
                      <strong>70 %</strong> Sieger-Pet
                    </span>
                    <span>
                      <span className="split-dot" style={{ background: "var(--accent2)" }} />
                      <strong>20 %</strong> Du (Veranstalter)
                    </span>
                    <span>
                      <span className="split-dot" style={{ background: "#c77dff" }} />
                      <strong>10 %</strong> Kasse
                    </span>
                  </div>
                </div>
              </div>

              {/* Ticket-Vorschau + CTA */}
              <div className="ticket-preview">
                <span>
                  <strong>{matchedPreset ? `${matchedPreset.icon} ${matchedPreset.title}` : `Zone ${zoneCode}`}</strong>
                </span>
                <span className="row" style={{ gap: 12 }}>
                  <span>{durLabel}</span>
                  <span>{feeLabel}</span>
                </span>
              </div>

              <button className="btn primary full" disabled={!!tx.pending || !c} onClick={createTournament}>
                Turnier jetzt eröffnen
              </button>

              <p className="xs muted mb-0" style={{ textAlign: "center" }}>
                Fairer Zufalls-Seed wird automatisch in diesem Browser für die spätere Auslosung gespeichert.
              </p>
            </div>
          );
        })()}
      </Modal>
    </>
  );
}

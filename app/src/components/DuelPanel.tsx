import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useChainId, usePublicClient, useSignMessage } from "wagmi";
import { formatEther, parseEther, parseEventLogs, type Address, type TransactionReceipt } from "viem";
import { useContracts } from "../contracts";
import { config } from "../wagmi";
import { loadPet, useChainQuery, useTx, type PetView } from "../hooks";
import { caretakerKey, sendAsCaretaker } from "../caretaker";
import { privateKeyToAccount } from "viem/accounts";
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
import { ArrowEscapeGame } from "./ArrowEscapeGame";

type DuelMeta = {
  targetAddress: string | null;
  targetName: string | null;
  creatorName: string | null;
  creatorScore?: number;
  challengerScore?: number;
};

/** Gleicher Text wie myScoresMessage in api/duel.ts */
const myScoresMessage = (owner: string, until: number) =>
  `BDL Pets – meine Duell-Punkte anzeigen\nKonto: ${owner.toLowerCase()}\nGültig bis: ${until}`;
type ScoresAuth = { signer: Address; until: number; sig: `0x${string}` };
const AUTH_KEY = (owner: string) => `bdl.myScoresAuth.${owner.toLowerCase()}`;

function loadCachedAuth(owner: string): ScoresAuth | null {
  try {
    const a = JSON.parse(localStorage.getItem(AUTH_KEY(owner)) ?? "null") as ScoresAuth | null;
    return a && a.until > Date.now() / 1000 + 60 ? a : null;
  } catch {
    return null;
  }
}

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
  { id: 6, icon: "wing", title: "Wolken-Hüpfer", stat: "AGI", desc: "Endlos-Doodle-Jump auf denselben Wolken – wer kommt höher?" },
  { id: 7, icon: "bolt", title: "Crossy-Pet", stat: "AGI", desc: "35s über dieselben Straßen, Flüsse & Gold-Münzen hüpfen!" },
  { id: 8, icon: "brain", title: "Wario-Blitz", stat: "INT", desc: "10 blitzschnelle Mikrospiele aus 8 Variationen auf demselben Seed!" },
  { id: 9, icon: "chicken", title: "Moorhuhn-Jagd", stat: "AGI", desc: "60s schottische Moorhuhn-Jagd auf identischem Seed – wer trifft mehr?" },
  { id: 10, icon: "puzzle", title: "Hex-Flow", stat: "INT", desc: "60s Flow-Free-Hexes auf identischen Sechseck-Boards – verbinde alle Farben ohne Kreuzung!" },
  { id: 11, icon: "arrowRight", title: "Pfeil-Flucht", stat: "INT", desc: "60s Arrow-Escape auf identischen Pfeil-Rätseln – befreie alle Pfeile ohne Herzen zu verlieren!" },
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

  const [flowStep, setFlowStep] = useState<"hub" | "game" | "stake">(initialTarget ? "game" : "hub");
  const [targetAddress, setTargetAddress] = useState(initialTarget);
  const [targetName, setTargetName] = useState(initialTargetName);
  const [targetImage, setTargetImage] = useState<string>("");
  const [targetLevel, setTargetLevel] = useState<number | null>(null);
  const [gameKind, setGameKind] = useState<number>(0);
  const [stakeStr, setStakeStr] = useState("0.001");
  const [listFilter, setListFilter] = useState<"open" | "all">("open");
  const [busy, setBusy] = useState<string | null>(null);
  const [info, setInfo] = useState<{ kind: "ok" | "err" | "info"; text: string } | null>(null);

  // Pre-fetched seed fuer 0ms Start-Verzoegerung bei Schritt 2
  const prefetchedSeedRef = useRef<{ seed: string; seedHash: `0x${string}` } | null>(null);
  // Hintergrund-Tx-Promise (im Handy/Caretaker-Modus laeuft createDuel/joinDuel waehrend man schon spielt!)
  const bgTxRef = useRef<Promise<TransactionReceipt | null> | null>(null);

  const [playModal, setPlayModal] = useState<{
    role: "creator" | "challenger";
    duelId: bigint | null;
    seed: string;
    seedHash: `0x${string}`;
    gameKind: number;
    petId: bigint;
    stakeEth: string;
    opponentName?: string;
    opponentImage?: string;
    opponentLevel?: number | null;
  } | null>(null);

  const [resultModal, setResultModal] = useState<{
    role: "creator" | "challenger";
    duelId: string;
    gameKind: number;
    myScore: number;
    oppScore?: number;
    won?: boolean;
    xp?: number;
    stakeEth: string;
    opponentName?: string;
    opponentImage?: string;
    pushSent?: boolean;
  } | null>(null);

  const [highStakeConfirm, setHighStakeConfirm] = useState<DuelRow | null>(null);

  type OpponentView = { owner: Address; petName: string; level: number; petId: bigint; image: string };

  const { data: opponents } = useChainQuery<OpponentView[]>(
    ["duelOpponents", owner],
    async (client, ct) => {
      const total = Number((await client.readContract({ ...ct.PetNFT, functionName: "totalMinted" })) as bigint);
      const ids = Array.from({ length: total }, (_, i) => BigInt(i + 1));
      const out: OpponentView[] = [];
      for (let i = 0; i < ids.length; i += 20) {
        const chunk = await Promise.all(ids.slice(i, i + 20).map((id) => loadPet(client, ct, id)));
        for (const p of chunk) {
          if (!p || p.egg || p.dead) continue;
          if (p.owner.toLowerCase() === owner.toLowerCase()) continue;
          out.push({ owner: p.owner, petName: p.name, level: Number(p.pet.level), petId: p.id, image: p.image });
        }
      }
      return out.sort((a, b) => b.level - a.level);
    },
    !!c,
  );

  // Wenn initialTarget gesetzt war, Bild & Level des Gegners automatisch ergaenzen
  useEffect(() => {
    if (!targetAddress || !opponents?.length) return;
    const match = opponents.find((o) => o.owner.toLowerCase() === targetAddress.toLowerCase());
    if (match) {
      if (!targetName) setTargetName(match.petName);
      if (!targetImage) setTargetImage(match.image);
      if (targetLevel === null) setTargetLevel(match.level);
    }
  }, [opponents, targetAddress, targetName, targetImage, targetLevel]);

  // Seed vorab laden sobald Schritt 2 ("Einsatz & Gegner") geoeffnet ist
  useEffect(() => {
    if (flowStep !== "stake" || prefetchedSeedRef.current) return;
    let cancelled = false;
    fetch(`${API_BASE}/api/duel`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "prepare" }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((pj) => {
        if (!cancelled && pj?.seed && pj?.seedHash) {
          prefetchedSeedRef.current = { seed: pj.seed, seedHash: pj.seedHash };
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [flowStep]);

  const { data: duelData, refetch: refetchDuels } = useChainQuery(
    ["duelsList", owner],
    async (client, ct) => {
      if (!ct.PetProgression)
        return {
          list: [] as DuelRow[],
          pending: 0n,
          meta: {} as Record<string, DuelMeta>,
          petsById: {} as Record<string, { name: string; image: string; level: number }>,
        };
      const count = Number((await client.readContract({ ...ct.PetProgression, functionName: "duelCount" })) as bigint);
      const ids: bigint[] = [];
      for (let i = count; i >= Math.max(1, count - 29); i--) ids.push(BigInt(i));

      // Alle Duelle & Pending-Balance parallel laden (10-20x schneller als sequenziell!)
      const [rawDuels, pend] = await Promise.all([
        Promise.all(
          ids.map((id) =>
            client.readContract({
              ...ct.PetProgression!,
              functionName: "duels",
              args: [id],
            }) as Promise<readonly [Address, bigint, Address, bigint, number, bigint, bigint, `0x${string}`, number, bigint]>,
          ),
        ),
        client.readContract({ ...ct.PetProgression, functionName: "pending", args: [owner] }) as Promise<bigint>,
      ]);

      const list: DuelRow[] = rawDuels.map((d, idx) => ({
        id: ids[idx],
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
      }));

      // Meta + alle beteiligten Pet-Sprites (Herausforderer & Sieger) parallel laden
      const petIdSet = new Set<string>();
      for (const x of list) {
        if (x.creatorPet > 0n) petIdSet.add(x.creatorPet.toString());
        if (x.winnerPet > 0n) petIdSet.add(x.winnerPet.toString());
      }
      const uniquePetIds = [...petIdSet];

      const [mr, loadedPets] = await Promise.all([
        list.length > 0
          ? fetch(`${API_BASE}/api/duel`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ op: "meta", chainId, duelIds: list.map((x) => x.id.toString()) }),
            })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null),
        Promise.all(uniquePetIds.map((id) => loadPet(client, ct, BigInt(id)).catch(() => null))),
      ]);

      const meta: Record<string, DuelMeta> = mr?.meta ?? {};
      const petsById: Record<string, { name: string; image: string; level: number }> = {};
      loadedPets.forEach((p, idx) => {
        if (p) petsById[uniquePetIds[idx]] = { name: p.name, image: p.image, level: Number(p.pet.level) };
      });
      return { list, pending: pend, meta, petsById };
    },
    !!c,
  );

  function extractCreatedDuelId(rc: TransactionReceipt | null): bigint | null {
    if (!rc || !c?.PetProgression) return null;
    try {
      const logs = parseEventLogs({
        abi: c.PetProgression.abi,
        eventName: "DuelCreated",
        logs: rc.logs,
      });
      const first = logs[0] as unknown as { args?: { duelId?: bigint } } | undefined;
      if (first?.args?.duelId !== undefined) return first.args.duelId;
    } catch {
      // Fallback ueber duelCount
    }
    return null;
  }

  async function execWrite(
    label: string,
    functionName: "createDuel" | "joinDuel" | "settleDuel" | "cancelDuel",
    args: readonly unknown[],
    value?: bigint,
    skipInvalidate = false,
  ): Promise<TransactionReceipt | null> {
    if (!c?.PetProgression || !pc) return null;
    if (mode === "caretaker") {
      setBusy(label);
      try {
        const chain = config.chains.find((x) => x.id === chainId)!;
        const rc = await sendAsCaretaker({ pc, chain, target: c.PetProgression, functionName, args, value });
        if (!skipInvalidate) void qc.invalidateQueries();
        return rc;
      } finally {
        setBusy(null);
      }
    }
    return tx.send(label, { ...c.PetProgression, functionName, args, ...(value ? { value } : {}) });
  }

  async function createNewDuel() {
    if (!c?.PetProgression || !pc) return;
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
      // Vorab geladenen Seed nutzen (0ms) oder kurz holen
      let pj = prefetchedSeedRef.current;
      prefetchedSeedRef.current = null;
      if (!pj) {
        const prep = await fetch(`${API_BASE}/api/duel`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: "prepare" }),
        });
        const j = await prep.json();
        if (!prep.ok) throw new Error(j.error);
        pj = { seed: j.seed, seedHash: j.seedHash };
      }

      const oppName = targetName || (targetAddress ? short(targetAddress) : undefined);

      if (mode === "caretaker") {
        // SOFORT-START auf dem Handy: Tx laeuft lautlos im Hintergrund waehrend das Spiel schon offen ist!
        const chain = config.chains.find((x) => x.id === chainId)!;
        const txPromise = sendAsCaretaker({
          pc,
          chain,
          target: c.PetProgression,
          functionName: "createDuel",
          args: [pet.id, gameKind, pj.seedHash],
          value: stakeWei,
        }).catch((err) => {
          setPlayModal(null);
          setInfo({ kind: "err", text: (err as Error).message || "Duell konnte nicht erstellt werden." });
          return null;
        });
        bgTxRef.current = txPromise;
        setFlowStep("hub");
        setPlayModal({
          role: "creator",
          duelId: null,
          seed: pj.seed,
          seedHash: pj.seedHash,
          gameKind,
          petId: pet.id,
          stakeEth: stakeStr || "0",
          opponentName: oppName,
          opponentImage: targetImage || undefined,
          opponentLevel: targetLevel,
        });
        return;
      }

      // PC (MetaMask): erst signieren, dann direkt starten (ohne 30-RPC refetchDuels!)
      const rc = await execWrite("1v1-Duell erstellen", "createDuel", [pet.id, gameKind, pj.seedHash], stakeWei, true);
      if (!rc) return;
      const duelId =
        extractCreatedDuelId(rc) ??
        ((await pc.readContract({ ...c.PetProgression, functionName: "duelCount" })) as bigint);
      setFlowStep("hub");
      setPlayModal({
        role: "creator",
        duelId,
        seed: pj.seed,
        seedHash: pj.seedHash,
        gameKind,
        petId: pet.id,
        stakeEth: stakeStr || "0",
        opponentName: oppName,
        opponentImage: targetImage || undefined,
        opponentLevel: targetLevel,
      });
      void refetchDuels();
    } catch (e) {
      setInfo({ kind: "err", text: (e as Error).message });
    }
  }

  async function joinExistingDuel(d: DuelRow) {
    if (!c?.PetProgression || !pc) return;
    setInfo(null);
    const creatorInfo = duelData?.petsById[d.creatorPet.toString()];
    const m = duelData?.meta[d.id.toString()];
    const oppName = creatorInfo?.name ?? m?.creatorName ?? `Pet #${d.creatorPet.toString()}`;
    const stakeEth = formatEther(d.stake);
    try {
      const seedRes = await fetch(`${API_BASE}/api/duel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "getSeed", chainId, duelId: d.id.toString() }),
      });
      const sj = await seedRes.json();
      if (!seedRes.ok) throw new Error(sj.error);

      if (mode === "caretaker") {
        // SOFORT-START auf dem Handy: joinDuel laeuft im Hintergrund waehrend das Spiel schon offen ist!
        const chain = config.chains.find((x) => x.id === chainId)!;
        const txPromise = sendAsCaretaker({
          pc,
          chain,
          target: c.PetProgression,
          functionName: "joinDuel",
          args: [d.id, pet.id],
          value: d.stake,
        }).catch((err) => {
          setPlayModal(null);
          setInfo({ kind: "err", text: (err as Error).message || "Duell konnte nicht angenommen werden." });
          return null;
        });
        bgTxRef.current = txPromise;
        setPlayModal({
          role: "challenger",
          duelId: d.id,
          seed: sj.seed,
          seedHash: d.seedHash,
          gameKind: d.gameKind,
          petId: pet.id,
          stakeEth,
          opponentName: oppName,
          opponentImage: creatorInfo?.image,
          opponentLevel: creatorInfo?.level ?? null,
        });
        return;
      }

      const rc = await execWrite(`Duell #${d.id} annehmen`, "joinDuel", [d.id, pet.id], d.stake, true);
      if (!rc) return;

      setPlayModal({
        role: "challenger",
        duelId: d.id,
        seed: sj.seed,
        seedHash: d.seedHash,
        gameKind: d.gameKind,
        petId: pet.id,
        stakeEth,
        opponentName: oppName,
        opponentImage: creatorInfo?.image,
        opponentLevel: creatorInfo?.level ?? null,
      });
    } catch (e) {
      setInfo({ kind: "err", text: (e as Error).message });
    }
  }

  async function onPlayDone(score: number) {
    if (!playModal || !c?.PetProgression || !pc) return;
    const pm = playModal;
    setPlayModal(null);
    const pendingBg = bgTxRef.current;
    bgTxRef.current = null;
    try {
      let duelId = pm.duelId;
      if (pendingBg) {
        setBusy("Ergebnis wird gespeichert…");
        const rc = await pendingBg;
        setBusy(null);
        if (!rc) return;
        if (duelId === null) {
          duelId =
            extractCreatedDuelId(rc) ??
            ((await pc.readContract({ ...c.PetProgression, functionName: "duelCount" })) as bigint);
        }
      }
      if (duelId === null) throw new Error("Duell-ID konnte nicht ermittelt werden.");

      if (pm.role === "creator") {
        setBusy("Herausforderung wird gesendet…");
        const res = await fetch(`${API_BASE}/api/duel`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            op: "submitCreator",
            chainId,
            duelId: duelId.toString(),
            seedHash: pm.seedHash,
            gameKind: pm.gameKind,
            creatorPet: pm.petId.toString(),
            creatorAddress: owner,
            creatorName: pet.name,
            targetAddress: targetAddress.trim() || null,
            targetName: targetName.trim() || null,
            stakeEth: pm.stakeEth || "0",
            score,
          }),
        });
        setBusy(null);
        if (!res.ok) throw new Error((await res.json()).error);
        sfx.win();
        setResultModal({
          role: "creator",
          duelId: duelId.toString(),
          gameKind: pm.gameKind,
          myScore: score,
          stakeEth: pm.stakeEth,
          opponentName: pm.opponentName,
          opponentImage: pm.opponentImage,
          pushSent: !!targetAddress.trim(),
        });
      } else {
        setBusy("Duell wird ausgewertet…");
        const res = await fetch(`${API_BASE}/api/duel`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            op: "finishChallenger",
            chainId,
            duelId: duelId.toString(),
            challengerPet: pm.petId.toString(),
            score,
          }),
        });
        const j = await res.json();
        setBusy(null);
        if (!res.ok) throw new Error(j.error);
        if (j.settlement) {
          const p = j.settlement.payload;
          await execWrite(`Duell #${duelId} auswerten`, "settleDuel", [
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
        if (iWon) sfx.win();
        else sfx.miss();
        setResultModal({
          role: "challenger",
          duelId: duelId.toString(),
          gameKind: pm.gameKind,
          myScore: j.challengerScore ?? score,
          oppScore: j.creatorScore,
          won: iWon,
          xp: iWon ? j.winnerXp : j.loserXp,
          stakeEth: pm.stakeEth,
          opponentName: pm.opponentName,
          opponentImage: pm.opponentImage,
        });
      }
      void qc.invalidateQueries();
      void refetchDuels();
    } catch (e) {
      setBusy(null);
      setInfo({ kind: "err", text: (e as Error).message });
    }
  }

  // Eigene Punkte in offenen Duellen: Handy signiert unsichtbar mit seinem Schluessel, PC 1x pro 24 h per Wallet
  const { signMessageAsync } = useSignMessage();
  const [myScores, setMyScores] = useState<Record<string, number>>({});
  const [needScoreSign, setNeedScoreSign] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const myOpenIds = useMemo(
    () =>
      (duelData?.list ?? [])
        .filter((d) => d.status === 1 && d.creator.toLowerCase() === owner.toLowerCase())
        .map((d) => d.id.toString()),
    [duelData, owner],
  );

  async function loadMyScores(interactive: boolean) {
    if (myOpenIds.length === 0) return;
    let auth: ScoresAuth | null = loadCachedAuth(owner);
    if (!auth && mode === "caretaker") {
      const account = privateKeyToAccount(caretakerKey());
      const until = Math.floor(Date.now() / 1000) + 24 * 3600;
      auth = { signer: account.address, until, sig: await account.signMessage({ message: myScoresMessage(owner, until) }) };
    } else if (!auth && interactive) {
      const until = Math.floor(Date.now() / 1000) + 24 * 3600;
      auth = { signer: owner, until, sig: await signMessageAsync({ message: myScoresMessage(owner, until) }) };
    }
    if (!auth) {
      setNeedScoreSign(true);
      return;
    }
    const r = await fetch(`${API_BASE}/api/duel`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "myScores", chainId, owner, duelIds: myOpenIds, ...auth }),
    });
    if (!r.ok) {
      try {
        localStorage.removeItem(AUTH_KEY(owner));
      } catch {
        /* egal */
      }
      setNeedScoreSign(mode === "wallet");
      return;
    }
    try {
      localStorage.setItem(AUTH_KEY(owner), JSON.stringify(auth));
    } catch {
      /* egal */
    }
    setNeedScoreSign(false);
    setMyScores(((await r.json()) as { scores?: Record<string, number> }).scores ?? {});
  }

  useEffect(() => {
    loadMyScores(false).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myOpenIds.join(","), owner, mode, chainId]);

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
  const selectedGame = DUEL_GAMES[gameKind] ?? DUEL_GAMES[0];
  const parsedStakeNum = Number.parseFloat(stakeStr || "0");
  const potLabel = !parsedStakeNum || Number.isNaN(parsedStakeNum) ? "Gratis (nur XP)" : `${(parsedStakeNum * 2).toFixed(parsedStakeNum < 0.01 ? 3 : 2)} ETH Pot`;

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
              <strong>{formatEther(duelData.pending)} ETH</strong> Gewinne abholen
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
              <span className="xs">→ am PC</span>
            )}
          </div>
        </StatusBanner>
      )}

      {/* ==================== HAUPTANSICHT (HUB): SAUBER & AUFGERAEUMT ==================== */}
      {flowStep === "hub" && (
        <>
          {/* Hero-Karte: Aktives Pet + Grosser Herausfordern-Button */}
          <div className="duel-hub-hero">
            <div className="duel-hub-pet">
              <img src={pet.image} alt={pet.name} className="duel-pet-thumb lg pixel" />
              <div>
                <div className="xs muted">Dein Kämpfer</div>
                <div className="row" style={{ gap: 6 }}>
                  <strong className="pixel-font" style={{ fontSize: "0.88rem" }}>
                    {pet.name}
                  </strong>
                  <span className="badge gold">Lv {Number(pet.pet.level)}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              className="btn primary duel-cta-btn"
              disabled={working}
              onClick={() => {
                sfx.tap();
                setFlowStep("game");
              }}
            >
              <PixelIcon name="duel" size={20} />
              <span>Herausfordern</span>
            </button>

            {pets && pets.length > 1 && onSelectPet && (
              <div className="duel-hub-petswitch">
                {pets.map((p) => (
                  <button
                    key={p.id.toString()}
                    type="button"
                    className={`duel-pet-pill ${p.id === pet.id ? "active" : ""}`}
                    onClick={() => onSelectPet(p.id.toString())}
                  >
                    <img src={p.image} alt={p.name} className="pixel" width={18} height={18} />
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Offene Herausforderungen mit Pet-Sprites */}
          <div className="stack-sm">
            <div className="row between wrap">
              <strong className="small row">
                <PixelIcon name="scroll" size={16} /> Herausforderungen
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
                  Verlauf ({allDuels.length})
                </button>
              </div>
            </div>

            {needScoreSign && listFilter === "open" && myOpenIds.length > 0 && (
              <button
                type="button"
                className="btn ghost small"
                onClick={() => loadMyScores(true).catch((e) => setInfo({ kind: "err", text: (e as Error).message }))}
              >
                Meine Punkte anzeigen (1× signieren, 24 h)
              </button>
            )}

            {shownDuels.length === 0 ? (
              <div className="duel-empty">
                {listFilter === "open"
                  ? "Gerade keine offenen Duelle – tippe oben auf „Herausfordern“!"
                  : "Noch keine Duelle gespielt."}
              </div>
            ) : (
              <div className="duel-list">
                {shownDuels.map((d) => {
                  const mine = owner.toLowerCase() === d.creator.toLowerCase();
                  const g = DUEL_GAMES[d.gameKind] ?? DUEL_GAMES[0];
                  const m = duelData?.meta[d.id.toString()];
                  const creatorPetInfo = duelData?.petsById[d.creatorPet.toString()];
                  const targetedToMe = !!m?.targetAddress && m.targetAddress.toLowerCase() === owner.toLowerCase();
                  const targetedToOther = !!m?.targetAddress && !targetedToMe && !mine;
                  const creatorLabel = creatorPetInfo?.name ?? m?.creatorName ?? `Pet #${d.creatorPet.toString()}`;
                  const myScore = myScores[d.id.toString()];
                  const opponentLabel = m?.targetName || (m?.targetAddress ? short(m.targetAddress) : null);
                  const iAmChallenger = d.challenger.toLowerCase() === owner.toLowerCase();
                  const scoreLine =
                    m?.creatorScore !== undefined && m?.challengerScore !== undefined
                      ? iAmChallenger
                        ? `${m.challengerScore} : ${m.creatorScore}`
                        : `${m.creatorScore} : ${m.challengerScore}`
                      : null;
                  const idStr = d.id.toString();
                  return (
                    <div key={idStr} className={`duel-row-card compact ${targetedToMe && d.status === 1 ? "targeted" : ""}`}>
                      {creatorPetInfo?.image ? (
                        <img src={creatorPetInfo.image} alt={creatorLabel} className="duel-row-avatar pixel" />
                      ) : (
                        <span className="duel-game-ico">
                          <PixelIcon name={g.icon} size={22} />
                        </span>
                      )}
                      <div className="duel-row-main">
                        <div className="duel-row-line">
                          <strong className="small">{g.title}</strong>
                          <span className="duel-row-stake">
                            {d.stake === 0n ? "Gratis" : `${formatEther(d.stake)} ETH`}
                          </span>
                          {d.stake > parseEther("0.05") && d.status === 1 && <span className="badge danger">Hoch!</span>}
                          {targetedToMe && d.status === 1 && <span className="badge ok">An dich!</span>}
                        </div>
                        <div className="xs muted duel-row-sub">
                          {creatorLabel}
                          {d.status === 1 && mine
                            ? ` → ${opponentLabel ?? "alle"} · wartet`
                            : creatorPetInfo
                              ? ` · Lv ${creatorPetInfo.level}`
                              : ""}
                        </div>
                      </div>
                      <div className="duel-row-side">
                        {d.status === 1 && mine && myScore !== undefined && (
                          <span className="duel-row-score">Du: {myScore}</span>
                        )}
                        {scoreLine && <span className="duel-row-score">{scoreLine}</span>}
                        {d.status === 1 ? (
                          mine ? (
                            confirmCancel === idStr ? (
                              <button
                                type="button"
                                className="btn danger small"
                                disabled={working}
                                onClick={() => {
                                  setConfirmCancel(null);
                                  execWrite("Duell abbrechen", "cancelDuel", [d.id]).then(() => refetchDuels());
                                }}
                              >
                                Abbrechen?
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="duel-row-x"
                                disabled={working}
                                aria-label="Duell abbrechen"
                                onClick={() => setConfirmCancel(idStr)}
                              >
                                ✕
                              </button>
                            )
                          ) : targetedToOther ? (
                            <span className="badge">Für {m?.targetName || short(m!.targetAddress!)}</span>
                          ) : (
                            <button
                              type="button"
                              className="btn primary small duel-accept-btn"
                              disabled={working}
                              onClick={() => {
                                if (d.stake > parseEther("0.05")) {
                                  sfx.tap();
                                  setHighStakeConfirm(d);
                                } else {
                                  void joinExistingDuel(d);
                                }
                              }}
                            >
                              <PixelIcon name="play" size={14} />
                              <span>Spielen</span>
                            </button>
                          )
                        ) : d.status === 3 ? (
                          (() => {
                            const wId = d.winnerPet.toString();
                            const winnerOwner =
                              d.winnerPet === d.creatorPet ? d.creator : d.winnerPet === d.challengerPet ? d.challenger : null;
                            const iWon = !!winnerOwner && winnerOwner.toLowerCase() === owner.toLowerCase();
                            const wName = duelData?.petsById[wId]?.name;
                            return <span className={`badge ${iWon ? "ok" : "danger"}`}>{iWon ? "Sieg" : `Sieger: ${wName ?? `#${wId}`}`}</span>;
                          })()
                        ) : d.status === 4 ? (
                          <span className="badge">Abgebrochen</span>
                        ) : (
                          <span className="badge cyan">Läuft…</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* ==================== SCHRITT 1: SPIEL WAEHLEN ==================== */}
      {flowStep === "game" && (
        <div className="duel-wizard stack-sm">
          <div className="duel-wizard-head">
            <button
              type="button"
              className="btn ghost small"
              onClick={() => {
                sfx.tap();
                setFlowStep("hub");
              }}
            >
              ← Zurück
            </button>
            <div className="duel-steps">
              <span className="duel-step active">1. Spiel</span>
              <span className="duel-step-sep">›</span>
              <span className="duel-step">2. Einsatz &amp; Start</span>
            </div>
          </div>

          <div className="duel-wizard-title">Welches Spiel willst du spielen?</div>

          <div className="duel-game-grid">
            {DUEL_GAMES.map((g) => (
              <button
                key={g.id}
                type="button"
                className={`duel-game-tile ${gameKind === g.id ? "active" : ""}`}
                onClick={() => {
                  sfx.tap();
                  setGameKind(g.id);
                  setFlowStep("stake");
                }}
              >
                <div className="row between" style={{ width: "100%" }}>
                  <PixelIcon name={g.icon} size={22} />
                  <span className="duel-game-tile-stat">+{g.stat}</span>
                </div>
                <span className="duel-game-tile-name">{g.title}</span>
                <span className="duel-game-tile-desc">{g.desc}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ==================== SCHRITT 2: EINSATZ & GEGNER + VS-BUEHNE ==================== */}
      {flowStep === "stake" && (
        <div className="duel-wizard stack">
          <div className="duel-wizard-head">
            <button
              type="button"
              className="btn ghost small"
              onClick={() => {
                sfx.tap();
                setFlowStep("game");
              }}
            >
              ← Spiel ändern
            </button>
            <div className="duel-steps">
              <span className="duel-step done">1. {selectedGame.title}</span>
              <span className="duel-step-sep">›</span>
              <span className="duel-step active">2. Einsatz &amp; Start</span>
            </div>
          </div>

          {/* Visuelle VS-Matchup-Buehne */}
          <div className="duel-vs-stage">
            <div className="duel-vs-fighter">
              <img src={pet.image} alt={pet.name} className="duel-vs-sprite pixel" />
              <strong className="duel-vs-name">{pet.name}</strong>
              <span className="xs muted">Lv {Number(pet.pet.level)}</span>
            </div>

            <div className="duel-vs-center">
              <span className="duel-vs-badge">VS</span>
              <div className="duel-vs-game">
                <PixelIcon name={selectedGame.icon} size={16} />
                <span>{selectedGame.title}</span>
              </div>
              <span className="badge gold">{potLabel}</span>
            </div>

            <div className="duel-vs-fighter">
              {targetImage ? (
                <img src={targetImage} alt={targetName || "Gegner"} className="duel-vs-sprite pixel" />
              ) : (
                <div className="duel-vs-unknown">
                  <PixelIcon name="question" size={28} />
                </div>
              )}
              <strong className="duel-vs-name">
                {targetName || (targetAddress ? short(targetAddress) : "Alle Spieler")}
              </strong>
              <span className="xs muted">{targetLevel !== null ? `Lv ${targetLevel}` : "Offenes Duell"}</span>
            </div>
          </div>

          {/* Einsatz waehlen */}
          <div className="duel-form-field">
            <div className="row between wrap" style={{ gap: 6 }}>
              <span className="duel-section-label">Wie viel Einsatz?</span>
              {mode === "caretaker" && (
                <span className="xs muted">Max. 0.05 ETH auf dem Handy</span>
              )}
            </div>
            <div className="duel-stake-row">
              {STAKE_PRESETS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`duel-stake-chip ${stakeStr === s ? "active" : ""}`}
                  onClick={() => {
                    sfx.tap();
                    setStakeStr(s);
                  }}
                >
                  {s === "0" ? "Gratis" : `${s} ETH`}
                </button>
              ))}
              <input
                value={stakeStr}
                onChange={(e) => setStakeStr(e.target.value)}
                className="duel-stake-input"
                inputMode="decimal"
                placeholder="ETH"
                aria-label="Eigener Einsatz in ETH"
              />
            </div>
            {mode === "caretaker" && parsedStakeNum > 0.05 && (
              <div className="xs" style={{ color: "var(--danger, #f87171)" }}>
                Auf dem Handy sind beim Herausfordern maximal <strong>0.05 ETH</strong> erlaubt (höhere Herausforderungen kannst du aber annehmen!).
              </div>
            )}
          </div>

          {/* Gegner visuell mit Pet-Sprites waehlen */}
          <div className="duel-form-field">
            <span className="duel-section-label">Wen herausfordern? (optional)</span>
            <div className="duel-opp-strip">
              <button
                type="button"
                className={`duel-opp-card ${!targetAddress ? "active" : ""}`}
                onClick={() => {
                  sfx.tap();
                  setTargetAddress("");
                  setTargetName("");
                  setTargetImage("");
                  setTargetLevel(null);
                }}
              >
                <div className="duel-opp-avatar-any">
                  <PixelIcon name="question" size={20} />
                </div>
                <span className="duel-opp-name">Offen für alle</span>
              </button>
              {opponents?.map((o) => {
                const selected = targetAddress.toLowerCase() === o.owner.toLowerCase() && targetName === o.petName;
                return (
                  <button
                    key={o.petId.toString()}
                    type="button"
                    className={`duel-opp-card ${selected ? "active" : ""}`}
                    onClick={() => {
                      sfx.tap();
                      setTargetAddress(o.owner);
                      setTargetName(o.petName);
                      setTargetImage(o.image);
                      setTargetLevel(o.level);
                    }}
                  >
                    <img src={o.image} alt={o.petName} className="duel-opp-avatar pixel" />
                    <span className="duel-opp-name">{o.petName}</span>
                    <span className="duel-opp-lv">Lv {o.level}</span>
                  </button>
                );
              })}
            </div>
            {mode === "wallet" && (
              <input
                value={targetAddress}
                onChange={(e) => {
                  setTargetAddress(e.target.value);
                  setTargetName("");
                  setTargetImage("");
                  setTargetLevel(null);
                }}
                placeholder="oder 0x… Wallet-Adresse eingeben"
                style={{ marginTop: 4 }}
              />
            )}
          </div>

          <button
            type="button"
            className="btn primary full duel-start-btn lg"
            disabled={working || (mode === "caretaker" && parsedStakeNum > 0.05)}
            onClick={createNewDuel}
          >
            <PixelIcon name="play" size={18} />
            <span>
              Jetzt spielen &amp; herausfordern ({stakeStr === "0" || !stakeStr ? "Gratis" : `${stakeStr} ETH`})
            </span>
          </button>
        </div>
      )}

      {/* ==================== SPIEL-MODAL MIT VS-LEISTE ==================== */}
      <Modal
        open={!!playModal}
        title={`1v1-Duell: ${playModal ? (DUEL_GAMES[playModal.gameKind]?.title ?? "Dein Lauf") : ""}`}
        onClose={() => setPlayModal(null)}
      >
        {playModal && (
          <div className="duel-modal-vs">
            <div className="row" style={{ gap: 6 }}>
              <img src={pet.image} alt={pet.name} className="pixel" width={28} height={28} />
              <strong className="xs">{pet.name}</strong>
            </div>
            <span className="duel-modal-vs-tag">VS</span>
            <div className="row" style={{ gap: 6 }}>
              <strong className="xs">{playModal.opponentName ?? "Offener Gegner"}</strong>
              {playModal.opponentImage ? (
                <img src={playModal.opponentImage} alt="" className="pixel" width={28} height={28} />
              ) : (
                <PixelIcon name="question" size={20} />
              )}
            </div>
          </div>
        )}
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
          ) : playModal.gameKind === 11 ? (
            <ArrowEscapeGame seed={playModal.seed} onDone={onPlayDone} />
          ) : (
            <ReflexDuelGame seed={playModal.seed} onDone={onPlayDone} />
          ))}
      </Modal>

      {/* ==================== VISUELLES VS-ERGEBNIS-MODAL ==================== */}
      <Modal
        open={!!resultModal}
        title={
          resultModal?.role === "creator"
            ? "Herausforderung gestartet!"
            : resultModal?.won
              ? "Duell gewonnen!"
              : "Duell beendet"
        }
        onClose={() => setResultModal(null)}
      >
        {resultModal && (
          <div className={`duel-result-card ${resultModal.role === "challenger" ? (resultModal.won ? "win" : "lose") : "sent"}`}>
            <div className="duel-result-title">
              <PixelIcon
                name={resultModal.role === "creator" ? "duel" : resultModal.won ? "trophy" : "sword"}
                size={28}
              />
              <span>
                {resultModal.role === "creator"
                  ? "SCORE GESETZT!"
                  : resultModal.won
                    ? "★ SIEG! ★"
                    : "KNAPP VERLOREN"}
              </span>
            </div>

            <div className="duel-vs-stage compact">
              <div className="duel-vs-fighter">
                <img src={pet.image} alt={pet.name} className="duel-vs-sprite pixel" />
                <strong className="duel-vs-name">{pet.name}</strong>
                <span className="duel-result-score">{resultModal.myScore}</span>
              </div>

              <div className="duel-vs-center">
                <span className="duel-vs-badge">VS</span>
                <span className="xs muted">{DUEL_GAMES[resultModal.gameKind]?.title}</span>
              </div>

              <div className="duel-vs-fighter">
                {resultModal.opponentImage ? (
                  <img src={resultModal.opponentImage} alt="" className="duel-vs-sprite pixel" />
                ) : (
                  <div className="duel-vs-unknown">
                    <PixelIcon name="question" size={26} />
                  </div>
                )}
                <strong className="duel-vs-name">{resultModal.opponentName ?? "Offener Gegner"}</strong>
                <span className="duel-result-score opp">
                  {resultModal.oppScore !== undefined ? resultModal.oppScore : "…"}
                </span>
              </div>
            </div>

            <p className="small muted" style={{ textAlign: "center", margin: 0 }}>
              {resultModal.role === "creator"
                ? resultModal.pushSent
                  ? `Duell #${resultModal.duelId} ist live – ${resultModal.opponentName} wurde per Push herausgefordert!`
                  : `Duell #${resultModal.duelId} ist offen – jetzt kann jeder deinen Score von ${resultModal.myScore} angreifen!`
                : resultModal.won
                  ? `Stark! Du holst +${resultModal.xp ?? 0} XP${resultModal.stakeEth !== "0" ? ` & den ETH-Pot!` : "!"}`
                  : `Guter Versuch! Du bekommst +${resultModal.xp ?? 0} Trainings-XP.`}
            </p>

            <button type="button" className="btn primary full" onClick={() => setResultModal(null)}>
              Weiter
            </button>
          </div>
        )}
      </Modal>

      {/* ==================== WARNUNG BEI HOHEM EINSATZ (> 0.05 ETH) ==================== */}
      <Modal
        open={!!highStakeConfirm}
        title="Achtung: Hoher Einsatz!"
        onClose={() => setHighStakeConfirm(null)}
      >
        {highStakeConfirm && (
          <div className="stack" style={{ textAlign: "center" }}>
            <div className="row" style={{ justifyContent: "center", gap: 10 }}>
              <PixelIcon name="warn" size={28} />
              <strong className="pixel-font" style={{ color: "#fde047", fontSize: "0.95rem" }}>
                {formatEther(highStakeConfirm.stake)} ETH Einsatz
              </strong>
            </div>
            <p className="small muted mb-0">
              Diese Herausforderung ({DUEL_GAMES[highStakeConfirm.gameKind]?.title ?? "1v1-Duell"}) hat einen{" "}
              <strong>hohen Einsatz über 0.05 ETH</strong>. Bist du sicher, dass du sie mit{" "}
              <strong>{pet.name}</strong> annehmen möchtest?
            </p>
            <div className="row" style={{ gap: 10 }}>
              <button
                type="button"
                className="btn ghost full"
                onClick={() => setHighStakeConfirm(null)}
              >
                Abbrechen
              </button>
              <button
                type="button"
                className="btn primary full"
                onClick={() => {
                  const target = highStakeConfirm;
                  setHighStakeConfirm(null);
                  void joinExistingDuel(target);
                }}
              >
                Ja, annehmen &amp; spielen
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { apiErrorText } from "../i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useChainId, usePublicClient, useSignMessage } from "wagmi";
import { formatEther, parseEther, parseEventLogs, type Address, type TransactionReceipt } from "viem";
import { useContracts } from "../contracts";
import { config } from "../wagmi";
import { friendlyError, loadPet, useChainQuery, useTx, type PetView } from "../hooks";
import { caretakerAddress, caretakerKey, ensureGas, sendAsCaretaker } from "../caretaker";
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
import { codeFeedback } from "../../api/_games";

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
const NICK_KEY = "bdl.player-nicknames.v1";

function loadNicknames(): Record<string, string> {
  try {
    const raw = localStorage.getItem(NICK_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveNicknames(map: Record<string, string>) {
  try {
    localStorage.setItem(NICK_KEY, JSON.stringify(map));
  } catch {
    /* ignorieren */
  }
}

const PLAYER_COLORS = ["#f472b6", "#38bdf8", "#4ade80", "#facc15", "#c084fc", "#fb923c", "#2dd4bf", "#f87171"] as const;
function playerColor(addr: string): string {
  const n = parseInt(addr.slice(2, 6), 16) || 0;
  return PLAYER_COLORS[n % PLAYER_COLORS.length];
}
function playerTag(addr: string): string {
  return addr.slice(2, 6).toUpperCase();
}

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
/** Titel & Beschreibung: locales/<sprache>/duel.json unter games.<id> */
const DUEL_GAMES: { id: number; icon: PixelIconName; stat: string }[] = [
  { id: 0, icon: "bolt", stat: "AGI" },
  { id: 1, icon: "lock", stat: "INT" },
  { id: 2, icon: "sword", stat: "STR" },
  { id: 3, icon: "flame", stat: "STR" },
  { id: 4, icon: "apple", stat: "VIT" },
  { id: 5, icon: "star", stat: "VIT" },
  { id: 6, icon: "wing", stat: "AGI" },
  { id: 7, icon: "bolt", stat: "AGI" },
  { id: 8, icon: "brain", stat: "INT" },
  { id: 9, icon: "chicken", stat: "AGI" },
  { id: 10, icon: "puzzle", stat: "INT" },
  { id: 11, icon: "arrowRight", stat: "INT" },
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
  const { t } = useTranslation("duel");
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
        title={t("reflex.title")}
        extra={misses > 0 ? t("reflex.miss", { count: misses }) : undefined}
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
  const { t } = useTranslation("duel");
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

  const [input, setInput] = useState<number[]>([]);
  const [guesses, setGuesses] = useState<{ digits: number[]; marks: (0 | 1 | 2)[] }[]>([]);
  const [done, setDone] = useState(false);
  const [startMs] = useState(() => Date.now());
  const doneTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (doneTimerRef.current !== null) window.clearTimeout(doneTimerRef.current);
    };
  }, []);

  // Bester bekannter Status je Ziffer fuer die Tastatur (gruen > orange > grau)
  const keyMark = useMemo(() => {
    const m: (0 | 1 | 2 | undefined)[] = Array(10).fill(undefined);
    for (const row of guesses) {
      row.digits.forEach((d, i) => {
        m[d] = Math.max(m[d] ?? 0, row.marks[i]) as 0 | 1 | 2;
      });
    }
    return m;
  }, [guesses]);

  const press = (d: number) => {
    if (done) return;
    sfx.tap();
    setInput((cur) => (cur.length < 4 ? [...cur, d] : cur));
  };

  const back = () => {
    if (done) return;
    sfx.tap();
    setInput((cur) => cur.slice(0, -1));
  };

  function submit() {
    if (done || input.length !== 4) return;
    const marks = codeFeedback(secret, input);
    const exact = marks.filter((m) => m === 2).length;
    const near = marks.filter((m) => m === 1).length;
    const next = [...guesses, { digits: input, marks }];
    setGuesses(next);
    setInput([]);
    if (exact === 4) {
      setDone(true);
      sfx.win();
      const sec = Math.max(1, Math.floor((Date.now() - startMs) / 1000));
      const score = Math.max(50, 1000 - (next.length - 1) * 120 - sec * 3);
      doneTimerRef.current = window.setTimeout(() => onDone(score), 700);
    } else if (next.length >= 6) {
      setDone(true);
      sfx.miss();
      const score = exact * 40 + near * 15;
      doneTimerRef.current = window.setTimeout(() => onDone(score), 900);
    } else {
      sfx.tap();
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (done) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        press(Number(e.key));
      } else if (e.key === "Backspace") {
        e.preventDefault();
        back();
      } else if (e.key === "Enter") {
        e.preventDefault();
        submit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const rows = Array.from({ length: 6 }, (_, r) =>
    r < guesses.length ? guesses[r].digits : r === guesses.length && !done ? input : [],
  );
  const solved = done && guesses.length > 0 && guesses[guesses.length - 1].marks.every((m) => m === 2);

  return (
    <div className="arc-cabinet codegame">
      <ArcadeHud
        title={t("code.title")}
        timer={`${Math.min(6, guesses.length + (done ? 0 : 1))}/6`}
        score={guesses.length}
        scoreLabel={t("code.tries")}
      />
      <div className="code-top">
        <div className="xs muted" style={{ textAlign: "center" }}>
          {t("code.hint")}
        </div>
        <div className="code-legend-row">
          <span><i className="code-dot g" /> {t("code.legendRight")}</span>
          <span><i className="code-dot y" /> {t("code.legendWrongPlace")}</span>
          <span><i className="code-dot n" /> {t("code.legendMiss")}</span>
        </div>
      </div>
      <div className="code-board arc-screen">
        {rows.map((row, r) => (
          <div key={r} className={`code-row ${r === guesses.length && !done ? "current" : ""}`}>
            {Array.from({ length: 4 }, (_, i) => {
              const mark = r < guesses.length ? guesses[r].marks[i] : undefined;
              const cls = mark === 2 ? "g" : mark === 1 ? "y" : mark === 0 ? "n" : row[i] !== undefined ? "filled" : "";
              return (
                <div key={i} className={`code-cell ${cls}`} style={{ animationDelay: `${i * 75}ms` }}>
                  {row[i] ?? ""}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {done && !solved && (
        <p className="small row" style={{ justifyContent: "center", gap: 6, margin: "4px 0" }}>
          <PixelIcon name="lock" size={16} />
          <span>{t("code.secretWas", { code: secret.join(" ") })}</span>
        </p>
      )}
      {!done && (
        <div className="code-pad">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((d) => {
            const m = keyMark[d];
            return (
              <button
                key={d}
                type="button"
                className={`code-key arc-ctrl ${m === 2 ? "g" : m === 1 ? "y" : m === 0 ? "n" : ""}`}
                onClick={() => press(d)}
              >
                {d}
              </button>
            );
          })}
          <button type="button" className="code-key wide arc-ctrl" onClick={back} aria-label={t("code.delete")}>
            <PixelIcon name="arrowLeft" size={16} />
          </button>
          <button type="button" className="code-key wide ok arc-ctrl" onClick={submit} disabled={input.length !== 4}>
            OK
          </button>
        </div>
      )}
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
  const { t } = useTranslation(["duel", "common"]);
  const gameTitle = (id: number) => t(`games.${DUEL_GAMES[id] ? id : 0}.title` as "games.0.title");
  const gameDesc = (id: number) => t(`games.${DUEL_GAMES[id] ? id : 0}.desc` as "games.0.desc");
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
  const [nicknames, setNicknames] = useState<Record<string, string>>(loadNicknames);
  const [nickDraft, setNickDraft] = useState("");

  const nickOf = (addr?: string | null) => (addr ? nicknames[addr.toLowerCase()]?.trim() || "" : "");

  type OpponentPlayer = {
    owner: Address;
    leadPetName: string;
    level: number;
    petId: bigint;
    image: string;
    petNames: string[];
    extraImages: string[];
  };

  const { data: opponents } = useChainQuery<OpponentPlayer[]>(
    ["duelOpponents", owner],
    async (client, ct) => {
      const total = Number((await client.readContract({ ...ct.PetNFT, functionName: "totalMinted" })) as bigint);
      const ids = Array.from({ length: total }, (_, i) => BigInt(i + 1));
      const byOwner = new Map<string, { owner: Address; pets: { name: string; level: number; id: bigint; image: string }[] }>();
      for (let i = 0; i < ids.length; i += 20) {
        const chunk = await Promise.all(ids.slice(i, i + 20).map((id) => loadPet(client, ct, id)));
        for (const p of chunk) {
          if (!p || p.egg || p.dead) continue;
          if (p.owner.toLowerCase() === owner.toLowerCase()) continue;
          const k = p.owner.toLowerCase();
          let entry = byOwner.get(k);
          if (!entry) {
            entry = { owner: p.owner, pets: [] };
            byOwner.set(k, entry);
          }
          entry.pets.push({ name: p.name, level: Number(p.pet.level), id: p.id, image: p.image });
        }
      }
      const out: OpponentPlayer[] = [];
      for (const entry of byOwner.values()) {
        entry.pets.sort((a, b) => b.level - a.level);
        const lead = entry.pets[0];
        out.push({
          owner: entry.owner,
          leadPetName: lead.name,
          level: lead.level,
          petId: lead.id,
          image: lead.image,
          petNames: entry.pets.map((x) => x.name),
          extraImages: entry.pets.slice(1, 3).map((x) => x.image),
        });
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
      if (!targetName) setTargetName(nickOf(match.owner) || match.leadPetName);
      if (!targetImage) setTargetImage(match.image);
      if (targetLevel === null) setTargetLevel(match.level);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opponents, targetAddress, targetName, targetImage, targetLevel]);

  useEffect(() => {
    setNickDraft(nickOf(targetAddress));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetAddress]);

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
      setInfo({ kind: "err", text: t("errors.badStake") });
      return;
    }
    if (mode === "caretaker" && stakeWei > parseEther("0.05")) {
      setInfo({ kind: "err", text: t("errors.phoneLimit") });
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
        if (!prep.ok) throw new Error(apiErrorText(j, t("errors.createFailed")));
        pj = { seed: j.seed, seedHash: j.seedHash };
      }

      const oppName = targetName || (targetAddress ? short(targetAddress) : undefined);

      if (mode === "caretaker") {
        // Vorab pruefen, ob der Handy-Schluessel genug ETH fuer Einsatz + Gas hat (sonst nicht erst das Spiel starten!)
        const chain = config.chains.find((x) => x.id === chainId)!;
        const phoneAddr = caretakerAddress();
        if (stakeWei > 0n) {
          await ensureGas(pc, chain, phoneAddr, stakeWei);
          const bal = await pc.getBalance({ address: phoneAddr });
          if (bal < stakeWei + 150_000_000_000_000n) {
            setInfo({
              kind: "err",
              text: t("errors.phoneLowBalance", {
                have: Number(formatEther(bal)).toFixed(4),
                need: stakeStr || formatEther(stakeWei),
              }),
            });
            return;
          }
        }
        // SOFORT-START auf dem Handy: Tx laeuft lautlos im Hintergrund waehrend das Spiel schon offen ist!
        const txPromise = sendAsCaretaker({
          pc,
          chain,
          target: c.PetProgression,
          functionName: "createDuel",
          args: [pet.id, gameKind, pj.seedHash],
          value: stakeWei,
        }).catch((err) => {
          setPlayModal(null);
          setInfo({ kind: "err", text: friendlyError(err) || t("errors.createFailed") });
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
      const rc = await execWrite(t("tx.create"), "createDuel", [pet.id, gameKind, pj.seedHash], stakeWei, true);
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
      setInfo({ kind: "err", text: friendlyError(e) });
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
      if (!seedRes.ok) throw new Error(apiErrorText(sj, t("errors.joinFailed")));

      if (mode === "caretaker") {
        // Vorab pruefen, ob der Handy-Schluessel genug ETH fuer Einsatz + Gas hat
        const chain = config.chains.find((x) => x.id === chainId)!;
        const phoneAddr = caretakerAddress();
        if (d.stake > 0n) {
          await ensureGas(pc, chain, phoneAddr, d.stake);
          const bal = await pc.getBalance({ address: phoneAddr });
          if (bal < d.stake + 150_000_000_000_000n) {
            setInfo({
              kind: "err",
              text: t("errors.phoneLowBalance", {
                have: Number(formatEther(bal)).toFixed(4),
                need: stakeEth,
              }),
            });
            return;
          }
        }
        // SOFORT-START auf dem Handy: joinDuel laeuft im Hintergrund waehrend das Spiel schon offen ist!
        const txPromise = sendAsCaretaker({
          pc,
          chain,
          target: c.PetProgression,
          functionName: "joinDuel",
          args: [d.id, pet.id],
          value: d.stake,
        }).catch((err) => {
          setPlayModal(null);
          setInfo({ kind: "err", text: friendlyError(err) || t("errors.joinFailed") });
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

      const rc = await execWrite(t("tx.join", { id: d.id.toString() }), "joinDuel", [d.id, pet.id], d.stake, true);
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
      setInfo({ kind: "err", text: friendlyError(e) });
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
        setBusy(t("busy.saving"));
        const rc = await pendingBg;
        setBusy(null);
        if (!rc) return;
        if (duelId === null) {
          duelId =
            extractCreatedDuelId(rc) ??
            ((await pc.readContract({ ...c.PetProgression, functionName: "duelCount" })) as bigint);
        }
      }
      if (duelId === null) throw new Error(t("errors.noDuelId"));

      if (pm.role === "creator") {
        setBusy(t("busy.sending"));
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
        if (!res.ok) throw new Error(apiErrorText(await res.json(), t("errors.createFailed")));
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
        setBusy(t("busy.settling"));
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
        if (!res.ok) throw new Error(apiErrorText(j, t("errors.createFailed")));
        if (j.settlement) {
          const p = j.settlement.payload;
          await execWrite(t("tx.settle", { id: duelId.toString() }), "settleDuel", [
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
      setInfo({ kind: "err", text: friendlyError(e) });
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
        <Trans t={t} i18nKey="errors.noProgression" components={{ b: <strong /> }} />
      </StatusBanner>
    );
  }

  const allDuels = duelData?.list ?? [];
  const openDuels = allDuels.filter((d) => d.status === 1 || d.status === 2);
  const shownDuels = listFilter === "open" ? openDuels : allDuels;
  const working = !!busy || !!tx.pending;
  const selectedGame = DUEL_GAMES[gameKind] ?? DUEL_GAMES[0];
  const parsedStakeNum = Number.parseFloat(stakeStr || "0");
  const potLabel =
    !parsedStakeNum || Number.isNaN(parsedStakeNum)
      ? t("wizard.potFree")
      : t("wizard.pot", { amount: (parsedStakeNum * 2).toFixed(parsedStakeNum < 0.01 ? 3 : 2) });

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
              <Trans t={t} i18nKey="hub.winnings" values={{ amount: formatEther(duelData.pending) }} components={{ b: <strong /> }} />
            </span>
            {mode === "wallet" ? (
              <button
                type="button"
                className="btn primary small"
                disabled={working}
                onClick={() =>
                  tx.send(t("tx.withdraw"), { ...c.PetProgression!, functionName: "withdraw" }).then(() => refetchDuels())
                }
              >
                {t("hub.withdraw")}
              </button>
            ) : (
              <span className="xs">{t("hub.onPc")}</span>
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
                <div className="xs muted">{t("hub.yourFighter")}</div>
                <div className="row" style={{ gap: 6 }}>
                  <strong className="pixel-font" style={{ fontSize: "0.88rem" }}>
                    {pet.name}
                  </strong>
                  <span className="badge gold">{t("common:level", { level: Number(pet.pet.level) })}</span>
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
              <span>{t("hub.challenge")}</span>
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
                <PixelIcon name="scroll" size={16} /> {t("hub.list")}
              </strong>
              <div className="row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className={`chip small ${listFilter === "open" ? "active" : ""}`}
                  onClick={() => setListFilter("open")}
                >
                  {t("hub.open", { count: openDuels.length })}
                </button>
                <button
                  type="button"
                  className={`chip small ${listFilter === "all" ? "active" : ""}`}
                  onClick={() => setListFilter("all")}
                >
                  {t("hub.history", { count: allDuels.length })}
                </button>
              </div>
            </div>

            {needScoreSign && listFilter === "open" && myOpenIds.length > 0 && (
              <button
                type="button"
                className="btn ghost small"
                onClick={() => loadMyScores(true).catch((e) => setInfo({ kind: "err", text: friendlyError(e) }))}
              >
                {t("hub.showScores")}
              </button>
            )}

            {shownDuels.length === 0 ? (
              <div className="duel-empty">
                {listFilter === "open" ? t("hub.emptyOpen") : t("hub.emptyHistory")}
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
                  const creatorPetName = creatorPetInfo?.name ?? m?.creatorName ?? `Pet #${d.creatorPet.toString()}`;
                  const creatorNick = nickOf(d.creator);
                  const creatorLabel = creatorNick ? `${creatorNick} · ${creatorPetName}` : creatorPetName;
                  const myScore = myScores[d.id.toString()];
                  const opponentLabel = nickOf(m?.targetAddress) || m?.targetName || (m?.targetAddress ? short(m.targetAddress) : null);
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
                          <strong className="small">{gameTitle(d.gameKind)}</strong>
                          <span className="duel-row-stake">
                            {d.stake === 0n ? t("common:free") : t("common:eth", { amount: formatEther(d.stake) })}
                          </span>
                          {d.stake > parseEther("0.05") && d.status === 1 && <span className="badge danger">{t("hub.highStake")}</span>}
                          {targetedToMe && d.status === 1 && <span className="badge ok">{t("hub.toYou")}</span>}
                        </div>
                        <div className="xs muted duel-row-sub">
                          {creatorLabel}
                          {d.status === 1 && mine
                            ? t("hub.waiting", { opponent: opponentLabel ?? t("hub.everyone") })
                            : creatorPetInfo
                              ? ` · ${t("common:level", { level: creatorPetInfo.level })}`
                              : ""}
                        </div>
                      </div>
                      <div className="duel-row-side">
                        {d.status === 1 && mine && myScore !== undefined && (
                          <span className="duel-row-score">{t("hub.myScore", { score: myScore })}</span>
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
                                  execWrite(t("tx.cancel"), "cancelDuel", [d.id]).then(() => refetchDuels());
                                }}
                              >
                                {t("hub.cancelConfirm")}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="duel-row-x"
                                disabled={working}
                                aria-label={t("tx.cancel")}
                                onClick={() => setConfirmCancel(idStr)}
                              >
                                ✕
                              </button>
                            )
                          ) : targetedToOther ? (
                            <span className="badge">{t("hub.forOther", { name: m?.targetName || short(m!.targetAddress!) })}</span>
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
                              <span>{t("hub.play")}</span>
                            </button>
                          )
                        ) : d.status === 3 ? (
                          (() => {
                            const wId = d.winnerPet.toString();
                            const winnerOwner =
                              d.winnerPet === d.creatorPet ? d.creator : d.winnerPet === d.challengerPet ? d.challenger : null;
                            const iWon = !!winnerOwner && winnerOwner.toLowerCase() === owner.toLowerCase();
                            const wName = duelData?.petsById[wId]?.name;
                            return <span className={`badge ${iWon ? "ok" : "danger"}`}>{iWon ? t("hub.win") : t("hub.winner", { name: wName ?? `#${wId}` })}</span>;
                          })()
                        ) : d.status === 4 ? (
                          <span className="badge">{t("hub.cancelled")}</span>
                        ) : (
                          <span className="badge cyan">{t("hub.running")}</span>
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
              {t("wizard.back")}
            </button>
            <div className="duel-steps">
              <span className="duel-step active">{t("wizard.stepGame")}</span>
              <span className="duel-step-sep">›</span>
              <span className="duel-step">{t("wizard.stepStake")}</span>
            </div>
          </div>

          <div className="duel-wizard-title">{t("wizard.whichGame")}</div>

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
                <span className="duel-game-tile-name">{gameTitle(g.id)}</span>
                <span className="duel-game-tile-desc">{gameDesc(g.id)}</span>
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
              {t("wizard.changeGame")}
            </button>
            <div className="duel-steps">
              <span className="duel-step done">{t("wizard.stepGameDone", { game: gameTitle(selectedGame.id) })}</span>
              <span className="duel-step-sep">›</span>
              <span className="duel-step active">{t("wizard.stepStake")}</span>
            </div>
          </div>

          {/* Visuelle VS-Matchup-Buehne */}
          <div className="duel-vs-stage">
            <div className="duel-vs-fighter">
              <img src={pet.image} alt={pet.name} className="duel-vs-sprite pixel" />
              <strong className="duel-vs-name">{pet.name}</strong>
              <span className="xs muted">{t("common:level", { level: Number(pet.pet.level) })}</span>
            </div>

            <div className="duel-vs-center">
              <span className="duel-vs-badge">VS</span>
              <div className="duel-vs-game">
                <PixelIcon name={selectedGame.icon} size={16} />
                <span>{gameTitle(selectedGame.id)}</span>
              </div>
              <span className="badge gold">{potLabel}</span>
            </div>

            <div className="duel-vs-fighter">
              {targetImage ? (
                <img src={targetImage} alt={targetName || t("wizard.opponent")} className="duel-vs-sprite pixel" />
              ) : (
                <div className="duel-vs-unknown">
                  <PixelIcon name="question" size={28} />
                </div>
              )}
              <strong className="duel-vs-name">
                {nickOf(targetAddress) || targetName || (targetAddress ? short(targetAddress) : t("wizard.allPlayers"))}
              </strong>
              <span className="xs muted">
                {targetAddress
                  ? `${t("wizard.playerTag", { tag: playerTag(targetAddress) })}${targetLevel !== null ? ` · ${t("common:level", { level: targetLevel })}` : ""}`
                  : t("wizard.openDuel")}
              </span>
            </div>
          </div>

          {/* Optionaler Spitzname fuer ausgewaehlten Gegner (bleibt lokal gespeichert) */}
          {targetAddress && (
            <div className="duel-nick-row">
              <span className="duel-opp-dot" style={{ background: playerColor(targetAddress) }} />
              <input
                value={nickDraft}
                onChange={(e) => setNickDraft(e.target.value)}
                placeholder={t("wizard.nicknamePlaceholder")}
                className="duel-nick-input"
                maxLength={24}
              />
              <button
                type="button"
                className="btn secondary small"
                onClick={() => {
                  const key = targetAddress.toLowerCase();
                  const next = { ...nicknames };
                  const clean = nickDraft.trim();
                  if (clean) next[key] = clean;
                  else delete next[key];
                  saveNicknames(next);
                  setNicknames(next);
                  const match = opponents?.find((o) => o.owner.toLowerCase() === key);
                  setTargetName(clean || match?.leadPetName || "");
                  sfx.tap();
                }}
              >
                {t("wizard.saveNickname")}
              </button>
            </div>
          )}

          {/* Einsatz waehlen */}
          <div className="duel-form-field">
            <div className="row between wrap" style={{ gap: 6 }}>
              <span className="duel-section-label">{t("wizard.howMuch")}</span>
              {mode === "caretaker" && <span className="xs muted">{t("wizard.phoneMax")}</span>}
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
                  {s === "0" ? t("common:free") : t("common:eth", { amount: s })}
                </button>
              ))}
              <input
                value={stakeStr}
                onChange={(e) => setStakeStr(e.target.value)}
                className="duel-stake-input"
                inputMode="decimal"
                placeholder="ETH"
                aria-label={t("wizard.customStake")}
              />
            </div>
            {mode === "caretaker" && parsedStakeNum > 0.05 && (
              <div className="xs" style={{ color: "var(--danger, #f87171)" }}>
                <Trans t={t} i18nKey="wizard.phoneMaxHint" components={{ b: <strong /> }} />
              </div>
            )}
          </div>

          {/* Gegner visuell mit Pet-Sprites waehlen */}
          <div className="duel-form-field">
            <span className="duel-section-label">{t("wizard.whom")}</span>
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
                <span className="duel-opp-name">{t("wizard.openForAll")}</span>
              </button>
              {opponents?.map((o) => {
                const selected = targetAddress.toLowerCase() === o.owner.toLowerCase();
                const nick = nickOf(o.owner);
                const displayName = nick || o.leadPetName;
                const petList = nick
                  ? o.petNames.slice(0, 2).join(", ") + (o.petNames.length > 2 ? ` +${o.petNames.length - 2}` : "")
                  : o.petNames.length > 1
                    ? o.petNames.slice(1, 3).join(", ") + (o.petNames.length > 3 ? ` +${o.petNames.length - 3}` : "")
                    : "";
                return (
                  <button
                    key={o.owner.toLowerCase()}
                    type="button"
                    className={`duel-opp-card ${selected ? "active" : ""}`}
                    onClick={() => {
                      sfx.tap();
                      setTargetAddress(o.owner);
                      setTargetName(displayName);
                      setTargetImage(o.image);
                      setTargetLevel(o.level);
                    }}
                  >
                    <span className="duel-opp-tag">
                      <span className="duel-opp-dot" style={{ background: playerColor(o.owner) }} />
                      {t("common:level", { level: o.level })} · {t("wizard.playerTag", { tag: playerTag(o.owner) })}
                    </span>
                    <div className="duel-opp-avatars">
                      <img src={o.image} alt={displayName} className="duel-opp-avatar pixel" />
                      {o.extraImages.length > 0 && (
                        <div className="duel-opp-minis">
                          {o.extraImages.map((img, i) => (
                            <img key={i} src={img} alt="" className="duel-opp-mini pixel" />
                          ))}
                        </div>
                      )}
                    </div>
                    <span className="duel-opp-name">{displayName}</span>
                    {petList && <span className="duel-opp-lv">{petList}</span>}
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
                placeholder={t("wizard.walletPlaceholder")}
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
              {t("wizard.start", {
                stake: stakeStr === "0" || !stakeStr ? t("common:free") : t("common:eth", { amount: stakeStr }),
              })}
            </span>
          </button>
        </div>
      )}

      {/* ==================== SPIEL-MODAL MIT VS-LEISTE ==================== */}
      <Modal
        open={!!playModal}
        title={t("play.title", { game: playModal ? gameTitle(playModal.gameKind) : t("play.yourRun") })}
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
              <strong className="xs">{playModal.opponentName ?? t("play.openOpponent")}</strong>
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
            ? t("result.titleSent")
            : resultModal?.won
              ? t("result.titleWon")
              : t("result.titleEnded")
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
                  ? t("result.scoreSet")
                  : resultModal.won
                    ? t("result.win")
                    : t("result.lose")}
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
                <span className="xs muted">{gameTitle(resultModal.gameKind)}</span>
              </div>

              <div className="duel-vs-fighter">
                {resultModal.opponentImage ? (
                  <img src={resultModal.opponentImage} alt="" className="duel-vs-sprite pixel" />
                ) : (
                  <div className="duel-vs-unknown">
                    <PixelIcon name="question" size={26} />
                  </div>
                )}
                <strong className="duel-vs-name">{resultModal.opponentName ?? t("play.openOpponent")}</strong>
                <span className="duel-result-score opp">
                  {resultModal.oppScore !== undefined ? resultModal.oppScore : "…"}
                </span>
              </div>
            </div>

            <p className="small muted" style={{ textAlign: "center", margin: 0 }}>
              {resultModal.role === "creator"
                ? resultModal.pushSent
                  ? t("result.livePush", { id: resultModal.duelId, name: resultModal.opponentName })
                  : t("result.liveOpen", { id: resultModal.duelId, score: resultModal.myScore })
                : resultModal.won
                  ? t(resultModal.stakeEth !== "0" ? "result.wonXpPot" : "result.wonXp", { xp: resultModal.xp ?? 0 })
                  : t("result.lostXp", { xp: resultModal.xp ?? 0 })}
            </p>

            <button type="button" className="btn primary full" onClick={() => setResultModal(null)}>
              {t("result.next")}
            </button>
          </div>
        )}
      </Modal>

      {/* ==================== WARNUNG BEI HOHEM EINSATZ (> 0.05 ETH) ==================== */}
      <Modal
        open={!!highStakeConfirm}
        title={t("highStake.title")}
        onClose={() => setHighStakeConfirm(null)}
      >
        {highStakeConfirm && (
          <div className="stack" style={{ textAlign: "center" }}>
            <div className="row" style={{ justifyContent: "center", gap: 10 }}>
              <PixelIcon name="warn" size={28} />
              <strong className="pixel-font" style={{ color: "#fde047", fontSize: "0.95rem" }}>
                {t("highStake.amount", { amount: formatEther(highStakeConfirm.stake) })}
              </strong>
            </div>
            <p className="small muted mb-0">
              <Trans
                t={t}
                i18nKey="highStake.text"
                values={{ game: gameTitle(highStakeConfirm.gameKind), pet: pet.name }}
                components={{ b: <strong /> }}
              />
            </p>
            <div className="row" style={{ gap: 10 }}>
              <button
                type="button"
                className="btn ghost full"
                onClick={() => setHighStakeConfirm(null)}
              >
                {t("common:cancel")}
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
                {t("highStake.accept")}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

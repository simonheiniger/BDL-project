import { useEffect, useMemo, useRef, useState } from "react";
import { useAccount, useChainId, usePublicClient } from "wagmi";
import type { Address } from "viem";
import { useContracts } from "../contracts";
import { MAX_LEVEL, xpToNext } from "../gamemath";
import { friendlyError, loadPet, useChainQuery, useMyPets, useTx } from "../hooks";
import { PetSelect, StatusBanner, TxStatus, XpBar } from "../components/common";
import {
  MEMORY_SYMBOLS,
  RACE,
  FLAPPY,
  flappyStart,
  flappyStep,
  type FlappyPipe,
  SIMON,
  PUZZLE,
  puzzleMove,
  HASH,
  GENESIS,
  blockHash,
  hashBlockText,
  CATCH,
  type CatchDrop,
  SNAKE,
  SNAKE_DX,
  SNAKE_DY,
  snakeInit,
  snakeNextApple,
  WHACK,
  type WhackSpawn,
  G2048,
  g2048Init,
  g2048Step,
  g2048CanMove,
  g2048XpForMax,
} from "../../api/_games";

type Kind =
  | "memory"
  | "quiz"
  | "race"
  | "flappy"
  | "simon"
  | "puzzle"
  | "hash"
  | "catch"
  | "snake"
  | "whack"
  | "g2048";
type Voucher = { player: Address; petId: string; kind: number; xp: number; nonce: string; expiry: string; chainId: number };
type Stored = { v: Voucher; sig: `0x${string}` };

const API = "/api/game";
const GAMES: { id: Kind; icon: string; title: string; desc: string; maxXp: number; focus: string; color: string }[] = [
  { id: "catch", icon: "🍎", title: "Snack-Fänger", desc: "Fange fallende Äpfel & Sterne mit deinem Pet – weiche Bomben aus!", maxXp: 40, focus: "🧠 +INT", color: "#ff9f7f" },
  { id: "snake", icon: "🐍", title: "Pet-Snake", desc: "Der Retro-Klassiker mit deinem Pet – 4 XP pro gesammeltem Apfel!", maxXp: 40, focus: "🧠 +INT", color: "#78e08f" },
  { id: "whack", icon: "🔨", title: "Ziel-Jagd", desc: "Triff auftauchende Bugs & Gold-Coins auf Tempo – Finger weg von Bomben!", maxXp: 40, focus: "🧠 +INT", color: "#ff7597" },
  { id: "g2048", icon: "🔢", title: "2048 Retro", desc: "Schiebe gleiche Zahlen zusammen bis 256+ für volle 40 XP!", maxXp: 40, focus: "🧠 +INT", color: "#f6c177" },
  { id: "race", icon: "🏃", title: "Hürdenlauf", desc: "Spring über Hindernisse – je weiter du kommst, desto mehr XP!", maxXp: 40, focus: "⚡ +AGI", color: "#6ee7b7" },
  { id: "flappy", icon: "🪽", title: "Flappy-Pet", desc: "Fliege mit deinem Pet durch die Lücken – 3 XP pro Röhre.", maxXp: 40, focus: "🧠 +INT", color: "#7fd4e6" },
  { id: "memory", icon: "🧠", title: "Memory", desc: "Finde alle 8 Paare mit möglichst wenigen Zügen.", maxXp: 40, focus: "🧠 +INT", color: "#c77dff" },
  { id: "simon", icon: "🎵", title: "Simon Says", desc: "Merke dir die Farbfolge und tippe sie Runde für Runde nach.", maxXp: 40, focus: "🧠 +INT", color: "#fbbf24" },
  { id: "puzzle", icon: "🧩", title: "Bild-Puzzle", desc: "Schiebe das durcheinandergewürfelte Bild deines Pets zusammen.", maxXp: 40, focus: "🧠 +INT", color: "#f472b6" },
  { id: "quiz", icon: "❓", title: "Quiz", desc: "5 kurze Fragen – 8 XP für jede richtige Antwort.", maxXp: 40, focus: "🧠 +INT", color: "#38bdf8" },
  { id: "hash", icon: "⛏️", title: "Block-Rätsel", desc: "Finde für 3 Blöcke die passende Glückszahl (Mini-Mining).", maxXp: 40, focus: "🧠 +INT", color: "#a5b4fc" },
];

/** Berechnet, welches Level & welche Evolution ein Pet nach +gain XP erreicht */
function simulateXp(level: number, xp: number, gain: number) {
  let lv = level;
  let cur = xp + gain;
  while (lv < MAX_LEVEL && cur >= xpToNext(lv)) {
    cur -= xpToNext(lv);
    lv++;
  }
  const evo =
    level < 2 && lv >= 2
      ? "🐣 Schlüpft zum Baby!"
      : level < 5 && lv >= 5
        ? "✨ Wird erwachsen (Fusion frei!)"
        : level < 15 && lv >= 15
          ? "👑 Wird Legendär!"
          : null;
  return { lv, cur, levelUps: lv - level, evo };
}

async function api(body: unknown) {
  const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? `Fehler ${r.status}`);
  return j;
}

const storeKey = (chainId: number, player?: string) => `game-vouchers:${chainId}:${player?.toLowerCase()}`;

function spriteOnly(image: string): string {
  try {
    const b64 = image.startsWith("data:image/svg+xml;base64,");
    const raw = b64 ? atob(image.split(",")[1]) : decodeURIComponent(image.split(",")[1] ?? "");
    const open = '<g transform="scale(12.5)">';
    const shadow = '<rect x="9" y="29" width="14" height="1" fill="#000" opacity=".18"/>';
    const a = raw.indexOf(open);
    const b = raw.indexOf(shadow);
    const c = raw.lastIndexOf("</g></g></g>");
    if (a < 0 || b < a || c < b) return image;
    const svg = raw.slice(0, a + open.length) + raw.slice(b, c + 12) + "</svg>";
    return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
  } catch {
    return image;
  }
}

function loadStore(key: string): Stored[] {
  try {
    const all = JSON.parse(localStorage.getItem(key) ?? "[]") as Stored[];
    const now = Date.now() / 1000;
    return all.filter((s) => Number(s.v.expiry) > now);
  } catch {
    return [];
  }
}
function saveStore(key: string, list: Stored[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
    window.dispatchEvent(new Event("bdl-vouchers"));
  } catch {
    /* Storage gesperrt */
  }
}

export default function Spiele() {
  const { address } = useAccount();
  const chainId = useChainId();
  const pc = usePublicClient();
  const c = useContracts();
  const tx = useTx();
  const { data: ids } = useMyPets();
  const { data: views } = useChainQuery(
    ["spielePets", ids?.join(",")],
    async (pc, c) => (await Promise.all(ids!.map((id) => loadPet(pc, c, id)))).filter((v) => v !== null),
    !!ids,
  );
  const [petId, setPetId] = useState<string>("");
  const [activeGame, setActiveGame] = useState<Kind | null>(null);
  const [store, setStore] = useState<Stored[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [badVouchers, setBadVouchers] = useState(false);
  const key = storeKey(chainId, address);

  useEffect(() => setStore(loadStore(key)), [key]);
  useEffect(() => {
    if (!petId && views?.length) setPetId(views[0].id.toString());
  }, [views, petId]);

  const pet = views?.find((v) => v.id.toString() === petId);
  const owned = new Set(views?.map((v) => v.id.toString()));
  const claimable = store.filter((s) => owned.has(s.v.petId));
  const pendingXp = claimable.reduce((a, s) => a + s.v.xp, 0);

  const { data: today } = useChainQuery(
    ["gameDay", petId],
    async (pc, c) => {
      const [day, xp] = await Promise.all([
        pc.readContract({ ...c.PetGames, functionName: "dayOf", args: [BigInt(petId)] }) as Promise<bigint>,
        pc.readContract({ ...c.PetGames, functionName: "xpToday", args: [BigInt(petId)] }) as Promise<bigint>,
      ]);
      const block = await pc.getBlock();
      return Number(day) === Math.floor(Number(block.timestamp) / 86400) ? Number(xp) : 0;
    },
    !!petId && !!c?.PetGames.address,
  );

  function addVoucher(v: Voucher, sig: `0x${string}`) {
    const next = [...loadStore(key), { v, sig }];
    saveStore(key, next);
    setStore(next);
  }

  function clearClaimable() {
    const done = new Set(claimable.map((s) => s.v.nonce));
    const rest = loadStore(key).filter((s) => !done.has(s.v.nonce));
    saveStore(key, rest);
    setStore(rest);
    setBadVouchers(false);
    tx.clear();
  }

  async function claim() {
    if (!c || !pc || !address || claimable.length === 0) return;
    setBadVouchers(false);
    // Bereits eingeloeste Gutscheine vorab aussortieren, damit ein einzelner alter Gutschein nicht alles blockiert
    const valid: Stored[] = [];
    for (const s of claimable) {
      const used = (await pc
        .readContract({ ...c.PetGames, functionName: "used", args: [BigInt(s.v.nonce)] })
        .catch(() => false)) as boolean;
      if (!used) valid.push(s);
    }
    if (valid.length !== claimable.length) {
      const validSet = new Set(valid.map((s) => s.v.nonce));
      const cleaned = loadStore(key).filter((s) => !owned.has(s.v.petId) || validSet.has(s.v.nonce));
      saveStore(key, cleaned);
      setStore(cleaned);
    }
    if (valid.length === 0) {
      setMsg("ℹ️ Alle Gutscheine waren bereits eingelöst – Liste wurde aufgeräumt.");
      return;
    }

    const vs = valid.map(({ v }) => ({ ...v, petId: BigInt(v.petId), nonce: BigInt(v.nonce), expiry: BigInt(v.expiry) }));
    const sigs = valid.map((s) => s.sig);
    // Vorab-Simulation: verhindert kryptische MetaMask 21M-Gas-Fehler bei BadSignature (z.B. lokaler Dev-Key)
    try {
      await pc.simulateContract({
        ...c.PetGames,
        functionName: "claim",
        args: [vs, sigs],
        account: address,
      });
    } catch (e) {
      tx.setError(friendlyError(e));
      setBadVouchers(true);
      return;
    }

    const xpSum = valid.reduce((a, s) => a + s.v.xp, 0);
    const ok = await tx.send(`${xpSum} Spiel-XP gutgeschrieben`, {
      ...c.PetGames,
      functionName: "claim",
      args: [vs, sigs],
    });
    if (ok) {
      const done = new Set(valid.map((s) => s.v.nonce));
      const rest = loadStore(key).filter((s) => !done.has(s.v.nonce));
      saveStore(key, rest);
      setStore(rest);
      setMsg(`🎉 ${xpSum} XP wurden gutgeschrieben! (Tageslimit: max. 200 XP pro Pet)`);
    }
  }

  if (!address) return <StatusBanner kind="info">🦊 Verbinde zuerst deine Wallet, um Minispiele zu spielen.</StatusBanner>;
  if (!c?.PetGames.address) return <StatusBanner kind="warn">Auf diesem Netzwerk sind noch keine Spiele verfügbar.</StatusBanner>;
  if (views && views.length === 0) return <StatusBanner kind="info">🥚 Du brauchst zuerst ein Pet auf der Startseite.</StatusBanner>;

  const todayVal = today ?? 0;
  const pct = Math.min(100, Math.round((todayVal / 200) * 100));
  const pendingForPet = Math.min(
    Math.max(0, 200 - todayVal),
    claimable.filter((s) => s.v.petId === petId).reduce((a, s) => a + s.v.xp, 0),
  );
  const sim = pet && pendingForPet > 0 ? simulateXp(Number(pet.pet.level), Number(pet.pet.xp), pendingForPet) : null;
  const currentGame = activeGame ? GAMES.find((g) => g.id === activeGame)! : null;

  return (
    <>
      <div className="row between wrap" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>🕹️ Spielhalle</h2>
        {activeGame && (
          <button className="btn ghost small" onClick={() => setActiveGame(null)}>
            ← Alle Spiele
          </button>
        )}
      </div>

      {/* Knappe 1-Zeilen-Erklaerung statt 3 riesiger Boxen */}
      {!activeGame && (
        <div className="arcade-perks">
          <span>
            🚀 <strong>Bis +200 Gratis-XP/Tag</strong> (schneller schlüpfen & entwickeln)
          </span>
          <span>
            💪 <strong>Trainiert Werte</strong> für die Arena (⚡ AGI / 🧠 INT)
          </span>
          <span>
            🆓 <strong>Ohne NFC-Haus</strong> – Gutscheine gesammelt einlösen
          </span>
        </div>
      )}

      <TxStatus {...tx} />
      {badVouchers && claimable.length > 0 && (
        <StatusBanner kind="warn" onClose={() => setBadVouchers(false)}>
          <div className="row between wrap">
            <span className="small">
              Diese Gutscheine passen nicht zum aktuellen Netzwerk (z. B. lokal ohne Server-Key erspielt). Du kannst sie
              einfach verwerfen und neu spielen:
            </span>
            <button className="btn danger small" onClick={clearClaimable}>
              🗑️ Ungültige Gutscheine leeren
            </button>
          </div>
        </StatusBanner>
      )}
      {msg && (
        <StatusBanner kind="ok" onClose={() => setMsg(null)}>
          {msg}
        </StatusBanner>
      )}

      {/* Kompakte Pet- & Gutschein-Leiste */}
      <section className={`card ${claimable.length > 0 ? "highlight" : ""}`}>
        <div className="row between wrap" style={{ gap: 14 }}>
          {views && views.length > 0 && (
            <PetSelect
              pets={views}
              value={petId}
              onChange={(id) => {
                setPetId(id);
                setActiveGame(null);
              }}
              subtitleOf={(v) => {
                const xp = claimable
                  .filter((s) => s.v.petId === v.id.toString())
                  .reduce((a, s) => a + s.v.xp, 0);
                return xp > 0 ? `🎟️ +${xp} XP` : null;
              }}
            />
          )}

          {pet && (
            <div className="grow stack-sm" style={{ minWidth: 220 }}>
              <XpBar pet={pet.pet} />
              <div className="row between wrap xs">
                <span className="muted">
                  Tageslimit: <strong>{todayVal}/200 XP</strong> ({pct}%)
                </span>
                {sim && (
                  <span className="ok-text">
                    ✨ Nach Einlösen:{" "}
                    {sim.levelUps > 0 ? (
                      <strong>
                        Level {sim.lv}! {sim.evo ?? ""}
                      </strong>
                    ) : (
                      <strong>
                        {sim.cur}/{xpToNext(sim.lv)} XP
                      </strong>
                    )}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="row wrap">
            {claimable.length > 0 ? (
              <button className="btn primary" disabled={!!tx.pending} onClick={claim}>
                🎟️ +{pendingXp} XP einlösen ({claimable.length})
              </button>
            ) : (
              <span className="xs muted">🎟️ Noch keine Gutscheine</span>
            )}
          </div>
        </div>
      </section>

      {/* ENTWEDER Fokus-Ansicht fuer das laufende Spiel ODER einladende Arcade-Lobby */}
      {currentGame && pet ? (
        <GameRound
          key={`${currentGame.id}-${petId}`}
          game={currentGame}
          petId={petId}
          petImage={pet.image}
          player={address}
          chainId={chainId}
          onBack={() => setActiveGame(null)}
          onVoucher={(v, sig) => {
            addVoucher(v, sig);
            setMsg(`🎟️ Stark! +${v.xp} XP Gutschein gesammelt – oben rechts kannst du ihn einlösen.`);
          }}
        />
      ) : (
        <div className="arcade-grid">
          {GAMES.map((g) => (
            <button
              key={g.id}
              type="button"
              className="arcade-card"
              style={{ ["--gcol" as string]: g.color }}
              onClick={() => setActiveGame(g.id)}
            >
              <div className="stack-sm">
                <div className="row between">
                  <div className="row">
                    <span className="arcade-card-icon">{g.icon}</span>
                    <div>
                      <div className="arcade-card-title">{g.title}</div>
                      <div className="xs" style={{ color: "var(--accent)" }}>
                        bis +{g.maxXp} XP
                      </div>
                    </div>
                  </div>
                  <span className="badge">{g.focus}</span>
                </div>
                <span className="arcade-card-desc">{g.desc}</span>
              </div>
              <span className="arcade-play-cta">▶️ Jetzt spielen</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Eine Runde (startet direkt im Fokus-Modus!)

type RoundProps = {
  game: (typeof GAMES)[number];
  petId: string;
  petImage: string;
  player: Address;
  chainId: number;
  onBack: () => void;
  onVoucher: (v: Voucher, sig: `0x${string}`) => void;
};

function GameRound(p: RoundProps) {
  const [round, setRound] = useState<{ token: string; data: Record<string, unknown> } | null>(null);
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function start() {
    setErr(null);
    setResult(null);
    setLoading(true);
    try {
      setRound(await api({ op: "start", kind: p.game.id, petId: p.petId, player: p.player, chainId: p.chainId }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  // Beim Oeffnen eines Spiels direkt starten -> kein Extra-Klick!
  useEffect(() => {
    start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function finish(answer: unknown) {
    if (!round) return;
    try {
      const r = await api({ op: "finish", token: round.token, answer });
      if (r.voucher) {
        p.onVoucher(r.voucher, r.signature);
        setResult({ ok: true, text: `🎉 Geschafft! +${r.result.xp} XP als Gutschein gesammelt.` });
      } else {
        setResult({ ok: false, text: "Knapp daneben – diesmal kein Gutschein. Gleich nochmal versuchen?" });
      }
    } catch (e) {
      setErr((e as Error).message);
    }
    setRound(null);
  }

  return (
    <section className="card game" style={{ borderTop: `4px solid ${p.game.color}` }}>
      <div className="row between wrap" style={{ marginBottom: 12 }}>
        <div className="row">
          <span className="arcade-card-icon" style={{ ["--gcol" as string]: p.game.color }}>
            {p.game.icon}
          </span>
          <div>
            <h3 style={{ margin: 0 }}>{p.game.title}</h3>
            <div className="xs muted">
              {p.game.focus} · bis +{p.game.maxXp} XP
            </div>
          </div>
        </div>
        <div className="row wrap">
          {!round && !loading && (
            <button className="btn primary" onClick={start}>
              🔁 Nochmal spielen
            </button>
          )}
          <button className="btn ghost small" onClick={p.onBack}>
            Anderes Spiel
          </button>
        </div>
      </div>

      {loading && <p className="muted small">⏳ Runde wird vorbereitet…</p>}
      {err && (
        <StatusBanner kind="err" onClose={() => setErr(null)}>
          {err}
        </StatusBanner>
      )}
      {result && <StatusBanner kind={result.ok ? "ok" : "warn"}>{result.text}</StatusBanner>}

      {round && p.game.id === "memory" && <Memory layout={round.data.layout as number[]} onDone={finish} />}
      {round && p.game.id === "quiz" && (
        <Quiz questions={round.data.questions as { q: string; options: string[] }[]} onDone={finish} />
      )}
      {round && p.game.id === "race" && (
        <Race obstacles={round.data.obstacles as number[]} petImage={p.petImage} onDone={finish} />
      )}
      {round && p.game.id === "flappy" && (
        <Flappy pipes={round.data.pipes as FlappyPipe[]} petImage={p.petImage} onDone={finish} />
      )}
      {round && p.game.id === "simon" && <Simon sequence={round.data.sequence as number[]} onDone={finish} />}
      {round && p.game.id === "puzzle" && (
        <Puzzle board={round.data.board as number[]} petImage={p.petImage} onDone={finish} />
      )}
      {round && p.game.id === "hash" && <HashGame txs={round.data.txs as string[]} onDone={finish} />}
      {round && p.game.id === "catch" && (
        <CatchGame drops={round.data.drops as CatchDrop[]} petImage={p.petImage} onDone={finish} />
      )}
      {round && p.game.id === "snake" && (
        <SnakeGame seed={round.data.seed as string} petImage={p.petImage} onDone={finish} />
      )}
      {round && p.game.id === "whack" && <WhackGame spawns={round.data.spawns as WhackSpawn[]} onDone={finish} />}
      {round && p.game.id === "g2048" && <G2048Game seed={round.data.seed as string} onDone={finish} />}
    </section>
  );
}

// ---------------------------------------------------------------- Memory

function Memory({ layout, onDone }: { layout: number[]; onDone: (moves: [number, number][]) => void }) {
  const [open, setOpen] = useState<number[]>([]);
  const [matched, setMatched] = useState<Set<number>>(new Set());
  const [moves, setMoves] = useState<[number, number][]>([]);

  function flip(i: number) {
    if (open.length === 2 || open.includes(i) || matched.has(i)) return;
    const next = [...open, i];
    setOpen(next);
    if (next.length === 2) {
      const [a, b] = next;
      const m: [number, number][] = [...moves, [a, b]];
      setMoves(m);
      const hit = layout[a] === layout[b];
      setTimeout(() => {
        const nm = hit ? new Set([...matched, a, b]) : matched;
        setMatched(nm);
        setOpen([]);
        if (nm.size === 16) onDone(m);
      }, hit ? 250 : 700);
    }
  }

  return (
    <>
      <p className="muted small">
        Paare gefunden: <strong>{matched.size / 2} / 8</strong> · Züge: <strong>{moves.length}</strong>
      </p>
      <div className="memory">
        {layout.map((sym, i) => {
          const shown = open.includes(i) || matched.has(i);
          return (
            <button key={i} className={`mcard ${shown ? "up" : ""} ${matched.has(i) ? "done" : ""}`} onClick={() => flip(i)}>
              {shown ? MEMORY_SYMBOLS[sym] : "?"}
            </button>
          );
        })}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Quiz

function Quiz({ questions, onDone }: { questions: { q: string; options: string[] }[]; onDone: (answers: number[]) => void }) {
  const [answers, setAnswers] = useState<number[]>([]);
  const i = answers.length;
  if (i >= questions.length) return <p className="muted">Antworten werden geprüft …</p>;
  const q = questions[i];
  return (
    <>
      <p className="muted small">
        Frage <strong>{i + 1}</strong> von {questions.length} · 8 XP pro richtiger Antwort
      </p>
      <p style={{ fontSize: "1.05rem" }}>
        <strong>{q.q}</strong>
      </p>
      <div className="quiz">
        {q.options.map((o, k) => (
          <button
            key={k}
            className="btn"
            onClick={() => {
              const next = [...answers, k];
              setAnswers(next);
              if (next.length === questions.length) onDone(next);
            }}
          >
            {o}
          </button>
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Huerdenlauf

function Race({ obstacles, petImage, onDone }: { obstacles: number[]; petImage: string; onDone: (jumps: number[]) => void }) {
  const sprite = useMemo(() => spriteOnly(petImage), [petImage]);
  const [tick, setTick] = useState(0);
  const [running, setRunning] = useState(false);
  const jumps = useRef<number[]>([]);
  const airUntil = useRef(-1);
  const startAt = useRef(0);
  const done = useRef(false);
  const obs = useRef(new Set(obstacles));

  const airborne = (t: number) => jumps.current.some((j) => t > j && t <= j + RACE.jumpTicks);

  function startOrJump() {
    if (done.current) return;
    if (!running) {
      startAt.current = performance.now();
      setRunning(true);
      return;
    }
    const t = Math.floor((performance.now() - startAt.current) / RACE.tickMs);
    if (t > airUntil.current) {
      jumps.current.push(t);
      airUntil.current = t + RACE.jumpTicks;
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.code === "ArrowUp") {
        e.preventDefault();
        startOrJump();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let checked = 0;
    const loop = () => {
      const t = Math.min(RACE.maxTicks, Math.floor((performance.now() - startAt.current) / RACE.tickMs));
      for (; checked <= t && !done.current; checked++) {
        if (checked >= RACE.maxTicks || (obs.current.has(checked) && !airborne(checked))) {
          done.current = true;
          setRunning(false);
          onDone(jumps.current);
          return;
        }
      }
      setTick(t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const lastJump = jumps.current[jumps.current.length - 1] ?? -99;
  const phase = tick > lastJump && tick <= lastJump + RACE.jumpTicks ? (tick - lastJump) / RACE.jumpTicks : 0;
  const lift = phase ? Math.sin(phase * Math.PI) * 60 : 0;
  const PX = 14;

  return (
    <>
      <p className="muted small">Leertaste, Pfeil hoch oder ins Feld tippen = springen. Ziel: 30 Sekunden durchhalten!</p>
      <div className="race" onPointerDown={startOrJump}>
        <img className="runner pixel" src={sprite} style={{ transform: `translateY(${-lift}px)` }} alt="" />
        {obstacles
          .filter((o) => o >= tick - 4 && o <= tick + 60)
          .map((o) => (
            <div key={o} className="hurdle" style={{ left: 60 + (o - tick) * PX }} />
          ))}
        <div className="race-hud">
          {(tick / (1000 / RACE.tickMs)).toFixed(1)}s / {(RACE.maxTicks * RACE.tickMs) / 1000}s
        </div>
        {!running && !done.current && (
          <div className="game-overlay">
            <div>🏃 Tippen oder Leertaste zum Loslaufen!</div>
          </div>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Flappy-Pet

function Flappy({ pipes, petImage, onDone }: { pipes: FlappyPipe[]; petImage: string; onDone: (flaps: number[]) => void }) {
  const sprite = useMemo(() => spriteOnly(petImage), [petImage]);
  const [running, setRunning] = useState(false);
  const [view, setView] = useState({ t: 0, y: 500, vy: 0 });
  const flaps = useRef<number[]>([]);
  const want = useRef(false);
  const startAt = useRef(0);
  const done = useRef(false);

  const startOrFlap = () => {
    if (done.current) return;
    if (!running) {
      startAt.current = performance.now();
      want.current = true;
      setRunning(true);
      return;
    }
    want.current = true;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.code === "ArrowUp") {
        e.preventDefault();
        startOrFlap();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  useEffect(() => {
    if (!running) return;
    const s = flappyStart();
    let next = 0;
    let raf = 0;
    const loop = () => {
      const t = Math.min(FLAPPY.maxTicks, Math.floor((performance.now() - startAt.current) / FLAPPY.tickMs));
      for (; next < t && !done.current; next++) {
        const f = want.current;
        want.current = false;
        if (f) flaps.current.push(next);
        if (flappyStep(s, f, next, pipes) || next + 1 >= FLAPPY.maxTicks) {
          done.current = true;
          setRunning(false);
          onDone(flaps.current);
          return;
        }
      }
      setView({ t: next, y: s.y, vy: s.vy });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const H = 320;
  const k = H / FLAPPY.height;
  const PX = 6;
  const PET_X = 70;
  const passed = pipes.filter((p) => p.t + FLAPPY.pipeHalf < view.t).length;
  return (
    <>
      <p className="muted small">Leertaste, Pfeil hoch oder ins Feld tippen = Flügelschlag. 3 XP pro Röhre!</p>
      <div className="flappy" style={{ height: H }} onPointerDown={startOrFlap}>
        {pipes
          .filter((p) => Math.abs(p.t - view.t) < 120)
          .map((p) => {
            const x = PET_X + (p.t - view.t) * PX - FLAPPY.pipeHalf * PX;
            const w = (2 * FLAPPY.pipeHalf + 1) * PX;
            return (
              <div key={p.t}>
                <div className="pipe" style={{ left: x, width: w, top: 0, height: (p.g - FLAPPY.gapHalf) * k }} />
                <div className="pipe" style={{ left: x, width: w, top: (p.g + FLAPPY.gapHalf) * k, bottom: 0 }} />
              </div>
            );
          })}
        <img
          className="flyer pixel"
          src={sprite}
          alt=""
          style={{ left: PET_X - 22, top: view.y * k - 22, transform: `rotate(${Math.max(-25, Math.min(45, view.vy))}deg)` }}
        />
        <div className="race-hud">
          🪽 {passed} · {((view.t * FLAPPY.tickMs) / 1000).toFixed(1)}s
        </div>
        {!running && !done.current && (
          <div className="game-overlay">
            <div>🪽 Tippen oder Leertaste zum Losfliegen!</div>
          </div>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Simon Says

const SIMON_COLORS = ["#e23d4f", "#5cc45a", "#3f8fd0", "#ffc93c"];

function Simon({ sequence, onDone }: { sequence: number[]; onDone: (attempts: number[][]) => void }) {
  const [round, setRound] = useState(1);
  const [lit, setLit] = useState<number | null>(null);
  const [showing, setShowing] = useState(true);
  const [input, setInput] = useState<number[]>([]);
  const attempts = useRef<number[][]>([]);

  useEffect(() => {
    setShowing(true);
    setInput([]);
    const timers: ReturnType<typeof setTimeout>[] = [];
    sequence.slice(0, round).forEach((c, i) => {
      timers.push(setTimeout(() => setLit(c), 450 + i * SIMON.stepMs));
      timers.push(setTimeout(() => setLit(null), 450 + i * SIMON.stepMs + SIMON.stepMs * 0.7));
    });
    timers.push(setTimeout(() => setShowing(false), 450 + round * SIMON.stepMs));
    return () => timers.forEach(clearTimeout);
  }, [round, sequence]);

  function press(c: number) {
    if (showing) return;
    setLit(c);
    setTimeout(() => setLit(null), 180);
    const next = [...input, c];
    setInput(next);
    const wrong = next[next.length - 1] !== sequence[next.length - 1];
    if (wrong || next.length === round) {
      attempts.current.push(next);
      if (wrong || round === SIMON.maxLen) onDone(attempts.current);
      else setTimeout(() => setRound(round + 1), 500);
    }
  }

  return (
    <>
      <p className="small">
        Runde <strong>{round} / {SIMON.maxLen}</strong> ·{" "}
        <span style={{ color: showing ? "var(--accent)" : "var(--ok)", fontWeight: 700 }}>
          {showing ? "👀 Gut zuschauen …" : `👆 Jetzt du! (${input.length}/${round})`}
        </span>
      </p>
      <div className="simon">
        {SIMON_COLORS.map((col, i) => (
          <button
            key={i}
            className={`simon-pad ${lit === i ? "lit" : ""}`}
            style={{ background: col }}
            disabled={showing}
            onClick={() => press(i)}
            aria-label={`Farbe ${i + 1}`}
          />
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Schiebe-Puzzle

function Puzzle({ board: start, petImage, onDone }: { board: number[]; petImage: string; onDone: (moves: number[]) => void }) {
  const [board, setBoard] = useState(start);
  const moves = useRef<number[]>([]);
  const [count, setCount] = useState(0);
  const [hints, setHints] = useState(true);
  const n = PUZZLE.n;
  const blank = n * n - 1;

  function click(pos: number) {
    const b = [...board];
    if (!puzzleMove(b, pos)) return;
    moves.current.push(pos);
    setCount(moves.current.length);
    setBoard(b);
    if (b.every((v, i) => v === i)) setTimeout(() => onDone(moves.current), 400);
  }

  return (
    <>
      <div className="row between wrap small" style={{ marginBottom: 8 }}>
        <span className="muted">Tippe ein Feld neben dem leeren Platz an. Züge: <strong>{count}</strong></span>
        <label className="row xs">
          <input type="checkbox" checked={hints} onChange={(e) => setHints(e.target.checked)} /> Hilfs-Nummern anzeigen
        </label>
      </div>
      <div className="puzzle">
        {board.map((v, pos) => (
          <button
            key={pos}
            className={`ptile ${v === blank ? "blank" : ""}`}
            onClick={() => click(pos)}
            style={
              v === blank
                ? undefined
                : {
                    backgroundImage: `url("${petImage}")`,
                    backgroundSize: `${n * 100}% ${n * 100}%`,
                    backgroundPosition: `${((v % n) / (n - 1)) * 100}% ${(Math.floor(v / n) / (n - 1)) * 100}%`,
                  }
            }
          >
            {hints && v !== blank && <span>{v + 1}</span>}
          </button>
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Block-Raetsel

function HashGame({ txs, onDone }: { txs: string[]; onDone: (nonces: number[]) => void }) {
  const [nonces, setNonces] = useState<number[]>(() => txs.map(() => 0));
  const [tries, setTries] = useState(0);
  const blocks = useMemo(() => {
    let prev = GENESIS;
    let chainOk = true;
    return txs.map((tx, i) => {
      const hash = blockHash(hashBlockText(i, prev, tx, nonces[i]));
      chainOk = chainOk && hash.startsWith(HASH.prefix);
      const b = { prev, hash, ok: chainOk };
      prev = hash;
      return b;
    });
  }, [txs, nonces]);
  const firstOpen = blocks.findIndex((b) => !b.ok);
  const allOk = firstOpen === -1;

  const set = (i: number, n: number) => {
    setTries((t) => t + 1);
    setNonces((ns) => ns.map((x, k) => (k === i ? Math.max(0, Math.min(HASH.maxNonce, n)) : x)));
  };

  return (
    <>
      <p className="muted small">
        Klicke bei Block #1 so lange auf <strong>+1</strong>, bis der Code unten <strong>grün</strong> wird (mit{" "}
        <code>0x0</code> beginnt). Danach machst du Block #2 und #3 genauso! Versuche: <strong>{tries}</strong>
      </p>
      <div className="chain">
        {blocks.map((b, i) => (
          <div key={i} className={`block ${b.ok ? "ok" : ""} ${i > (allOk ? 99 : firstOpen) ? "locked" : ""}`}>
            <div className="small">
              <strong>Block #{i + 1}</strong> {b.ok ? "✅ Gültig!" : "⛏️ Zahl suchen"}
            </div>
            <div className="xs muted">{txs[i]}</div>
            <div className="row small">
              <button className="btn small" onClick={() => set(i, nonces[i] - 1)}>
                −
              </button>
              <input
                type="number"
                min={0}
                value={nonces[i]}
                onChange={(e) => set(i, Number(e.target.value) || 0)}
                style={{ width: "4.8rem", textAlign: "center" }}
              />
              <button className="btn secondary small" onClick={() => set(i, nonces[i] + 1)}>
                +1
              </button>
            </div>
            <div className="mono xs hash">
              <span className={b.ok ? "good" : "bad"}>{b.hash.slice(0, 3)}</span>
              {b.hash.slice(3, 18)}…
            </div>
          </div>
        ))}
      </div>
      <button className="btn primary" disabled={!allOk} onClick={() => onDone(nonces)}>
        {allOk ? "⛓️ Fertige Kette abgeben!" : "Löse zuerst alle 3 Blöcke…"}
      </button>
    </>
  );
}

// ---------------------------------------------------------------- Snack-Faenger (deterministisch)

function CatchGame({
  drops,
  petImage,
  onDone,
}: {
  drops: CatchDrop[];
  petImage: string;
  onDone: (moves: [number, number][]) => void;
}) {
  const sprite = useMemo(() => spriteOnly(petImage), [petImage]);
  const [running, setRunning] = useState(false);
  const [view, setView] = useState({ t: 0, lane: 2, score: 0, lives: CATCH.lives });
  const laneRef = useRef(2);
  const targetLaneRef = useRef(2);
  const movesRef = useRef<[number, number][]>([]);
  const startAt = useRef(0);
  const done = useRef(false);

  const byTick = useMemo(() => {
    const m = new Map<number, CatchDrop[]>();
    for (const d of drops) {
      const a = m.get(d.t) ?? [];
      a.push(d);
      m.set(d.t, a);
    }
    return m;
  }, [drops]);

  function startIfNeeded() {
    if (!running && !done.current) {
      startAt.current = performance.now();
      setRunning(true);
    }
  }

  function stepDir(delta: -1 | 1) {
    startIfNeeded();
    targetLaneRef.current = Math.max(0, Math.min(CATCH.lanes - 1, targetLaneRef.current + delta));
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA") {
        e.preventDefault();
        stepDir(-1);
      } else if (e.code === "ArrowRight" || e.code === "KeyD") {
        e.preventDefault();
        stepDir(1);
      } else if (e.code === "Space") {
        e.preventDefault();
        startIfNeeded();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  useEffect(() => {
    if (!running) return;
    let next = 0;
    let score = 0;
    let lives = CATCH.lives;
    let raf = 0;
    const loop = () => {
      const t = Math.min(CATCH.maxTicks, Math.floor((performance.now() - startAt.current) / CATCH.tickMs));
      for (; next < t && !done.current; next++) {
        // Max 1 Spur pro Tick in Richtung targetLaneRef -> exakt identisch zur Server-Simulation
        if (laneRef.current !== targetLaneRef.current) {
          laneRef.current += Math.sign(targetLaneRef.current - laneRef.current);
          movesRef.current.push([next, laneRef.current]);
        }
        const list = byTick.get(next);
        if (list) {
          for (const d of list) {
            if (d.lane === laneRef.current) {
              if (d.kind === 0) score += 1;
              else if (d.kind === 1) score += 2;
              else lives -= 1;
            }
          }
        }
        if (lives <= 0 || next + 1 >= CATCH.maxTicks) {
          done.current = true;
          setRunning(false);
          onDone(movesRef.current);
          return;
        }
      }
      setView({ t: next, lane: laneRef.current, score, lives });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const lanePct = (l: number) => ((l + 0.5) / CATCH.lanes) * 100;
  const visible = drops.filter((d) => view.t >= d.t - CATCH.fallTicks && view.t <= d.t);
  const secsLeft = Math.max(0, ((CATCH.maxTicks - view.t) * CATCH.tickMs) / 1000);

  return (
    <>
      <p className="muted small">
        ← / → (oder Spur antippen) bewegt dein Pet. 🍎 = +1 · ⭐ = +2 · 💣 = −1 Leben!
      </p>
      <div
        className="catch-board"
        onPointerDown={(e) => {
          startIfNeeded();
          const r = e.currentTarget.getBoundingClientRect();
          const clicked = Math.min(CATCH.lanes - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * CATCH.lanes)));
          targetLaneRef.current = clicked;
        }}
      >
        {Array.from({ length: CATCH.lanes - 1 }, (_, i) => (
          <div key={i} className="catch-lane-line" style={{ left: `${((i + 1) / CATCH.lanes) * 100}%` }} />
        ))}
        {visible.map((d, idx) => {
          const progress = (view.t - (d.t - CATCH.fallTicks)) / CATCH.fallTicks;
          const top = Math.max(-10, Math.min(248, progress * 244));
          return (
            <div key={`${d.t}-${d.lane}-${idx}`} className="catch-drop" style={{ left: `${lanePct(d.lane)}%`, top }}>
              {d.kind === 0 ? "🍎" : d.kind === 1 ? "⭐" : "💣"}
            </div>
          );
        })}
        <img className="catch-pet pixel" src={sprite} alt="" style={{ left: `${lanePct(view.lane)}%` }} />
        <div className="race-hud">
          🍎 {view.score} · {"❤️".repeat(Math.max(0, view.lives))} · {secsLeft.toFixed(1)}s
        </div>
        {!running && !done.current && (
          <div className="game-overlay">
            <div>🍎 Tippen oder ← / → drücken zum Starten!</div>
          </div>
        )}
      </div>
      <div className="row">
        <button type="button" className="btn secondary" onClick={() => stepDir(-1)}>
          ⬅️ Links
        </button>
        <button type="button" className="btn secondary" onClick={() => stepDir(1)}>
          Rechts ➡️
        </button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Pet-Snake (10x10 deterministisch)

function SnakeGame({
  seed,
  petImage,
  onDone,
}: {
  seed: string;
  petImage: string;
  onDone: (turns: [number, number][]) => void;
}) {
  const sprite = useMemo(() => spriteOnly(petImage), [petImage]);
  const init = useMemo(() => snakeInit(seed), [seed]);
  const [running, setRunning] = useState(false);
  const [view, setView] = useState(() => ({ body: [...init.body], apple: init.apple, eaten: 0 }));
  const stateRef = useRef<{ r: () => number; body: number[]; dir: number; apple: number; step: number; eaten: number } | null>(null);
  const pendingDir = useRef<number | null>(null);
  const turnsRef = useRef<[number, number][]>([]);
  const done = useRef(false);

  if (!stateRef.current) {
    const s = snakeInit(seed);
    stateRef.current = { ...s, step: 0, eaten: 0 };
  }

  function queueDir(d: number) {
    if (done.current) return;
    if (!running) setRunning(true);
    pendingDir.current = d;
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "ArrowUp" || e.code === "KeyW") {
        e.preventDefault();
        queueDir(0);
      } else if (e.code === "ArrowRight" || e.code === "KeyD") {
        e.preventDefault();
        queueDir(1);
      } else if (e.code === "ArrowDown" || e.code === "KeyS") {
        e.preventDefault();
        queueDir(2);
      } else if (e.code === "ArrowLeft" || e.code === "KeyA") {
        e.preventDefault();
        queueDir(3);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      const s = stateRef.current!;
      if (done.current) return;
      const req = pendingDir.current;
      pendingDir.current = null;
      if (req !== null && (req + 2) % 4 !== s.dir) {
        s.dir = req;
        turnsRef.current.push([s.step, req]);
      }
      const head = s.body[0];
      const nx = (head % SNAKE.size) + SNAKE_DX[s.dir];
      const ny = Math.floor(head / SNAKE.size) + SNAKE_DY[s.dir];
      const hitWall = nx < 0 || nx >= SNAKE.size || ny < 0 || ny >= SNAKE.size;
      const next = ny * SNAKE.size + nx;
      const willEat = !hitWall && next === s.apple;
      const checkBody = willEat ? s.body : s.body.slice(0, -1);
      if (hitWall || checkBody.includes(next) || s.step >= SNAKE.maxSteps) {
        done.current = true;
        setRunning(false);
        onDone(turnsRef.current);
        return;
      }
      s.body.unshift(next);
      s.step++;
      if (willEat) {
        s.eaten++;
        s.apple = snakeNextApple(s.r, s.body);
        if (s.apple < 0) {
          done.current = true;
          setRunning(false);
          onDone(turnsRef.current);
          return;
        }
      } else {
        s.body.pop();
      }
      setView({ body: [...s.body], apple: s.apple, eaten: s.eaten });
    }, SNAKE.stepMs);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const bodySet = new Set(view.body.slice(1));
  const head = view.body[0];

  return (
    <>
      <p className="muted small">
        Steuere mit Pfeiltasten / WASD oder dem Steuerkreuz. 🍎 = +4 XP (10 Äpfel = volle 40 XP)! Aktuell:{" "}
        <strong>🍎 {view.eaten} ({Math.min(40, view.eaten * 4)} XP)</strong>
      </p>
      <div className="snake-grid" onPointerDown={() => !running && !done.current && setRunning(true)}>
        {Array.from({ length: SNAKE.size * SNAKE.size }, (_, idx) => {
          const isHead = idx === head;
          const isBody = bodySet.has(idx);
          const isApple = idx === view.apple;
          return (
            <div key={idx} className={`snake-cell ${isHead ? "head" : isBody ? "body" : ""}`}>
              {isHead ? <img src={sprite} alt="" /> : isApple ? "🍎" : ""}
            </div>
          );
        })}
        {!running && !done.current && (
          <div className="game-overlay">
            <div>🐍 Tippen oder Pfeiltaste zum Starten!</div>
          </div>
        )}
      </div>
      <div className="dpad">
        <span />
        <button type="button" className="btn secondary" onClick={() => queueDir(0)} aria-label="Hoch">
          ⬆️
        </button>
        <span />
        <button type="button" className="btn secondary" onClick={() => queueDir(3)} aria-label="Links">
          ⬅️
        </button>
        <button type="button" className="btn secondary" onClick={() => queueDir(2)} aria-label="Runter">
          ⬇️
        </button>
        <button type="button" className="btn secondary" onClick={() => queueDir(1)} aria-label="Rechts">
          ➡️
        </button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Ziel-Jagd / Whack-a-Bug (3x3, 20 s)

function WhackGame({
  spawns,
  onDone,
}: {
  spawns: WhackSpawn[];
  onDone: (hits: [number, number][]) => void;
}) {
  const [running, setRunning] = useState(false);
  const [tick, setTick] = useState(0);
  const [score, setScore] = useState(0);
  const [claimed, setClaimed] = useState<Set<number>>(new Set());
  const hitsRef = useRef<[number, number][]>([]);
  const startAt = useRef(0);
  const done = useRef(false);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      const now = Math.floor((performance.now() - startAt.current) / WHACK.tickMs);
      if (now >= WHACK.maxTicks && !done.current) {
        done.current = true;
        setRunning(false);
        onDone(hitsRef.current);
        return;
      }
      setTick(now);
    }, 50);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  function start() {
    if (running || done.current) return;
    startAt.current = performance.now();
    setRunning(true);
  }

  function bonk(hole: number) {
    if (!running || done.current) return;
    const now = Math.min(WHACK.maxTicks - 1, Math.floor((performance.now() - startAt.current) / WHACK.tickMs));
    hitsRef.current.push([now, hole]);
    const target = spawns.find((s) => !claimed.has(s.id) && s.hole === hole && now >= s.t && now < s.t + s.dur);
    if (!target) return;
    setClaimed((prev) => new Set([...prev, target.id]));
    setScore((sc) => (target.kind === 0 ? sc + 1 : target.kind === 1 ? sc + 2 : Math.max(0, sc - 2)));
  }

  const secsLeft = Math.max(0, ((WHACK.maxTicks - tick) * WHACK.tickMs) / 1000);

  return (
    <>
      <div className="row between wrap small" style={{ marginBottom: 8 }}>
        <span className="muted">👾 Bug = +1 · 🪙 Coin = +2 · 💣 Bombe = −2</span>
        <strong>
          🎯 {score} Punkte · ⏳ {secsLeft.toFixed(1)}s
        </strong>
      </div>
      {!running && !done.current ? (
        <button className="btn primary" onClick={start}>
          🔨 Los geht’s! (20 Sekunden)
        </button>
      ) : (
        <div className="whack-grid">
          {Array.from({ length: WHACK.holes }, (_, hole) => {
            const active = spawns.find((s) => !claimed.has(s.id) && s.hole === hole && tick >= s.t && tick < s.t + s.dur);
            const cls = active
              ? active.kind === 0
                ? "active-good"
                : active.kind === 1
                  ? "active-gold"
                  : "active-bomb"
              : "";
            return (
              <button
                key={hole}
                type="button"
                className={`whack-hole ${cls}`}
                onPointerDown={() => bonk(hole)}
              >
                {active ? (active.kind === 0 ? "👾" : active.kind === 1 ? "🪙" : "💣") : ""}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- 2048 Retro (4x4 deterministisch mit smooth Slide-Animation)

type Tile2048 = { id: number; val: number; row: number; col: number; isNew?: boolean; isMerged?: boolean; dying?: boolean };

function G2048Game({ seed, onDone }: { seed: string; onDone: (moves: number[]) => void }) {
  const stateRef = useRef<{
    r: () => number;
    board: number[];
    grid: (Tile2048 | null)[];
    nextId: number;
    moves: number[];
    score: number;
  } | null>(null);

  if (!stateRef.current) {
    const s = g2048Init(seed);
    let nextId = 1;
    const grid = s.board.map((val, i) =>
      val ? { id: nextId++, val, row: Math.floor(i / 4), col: i % 4, isNew: true } : null,
    );
    stateRef.current = { ...s, grid, nextId, moves: [], score: 0 };
  }

  const [tiles, setTiles] = useState<Tile2048[]>(() => stateRef.current!.grid.filter((t): t is Tile2048 => !!t));
  const [score, setScore] = useState(0);
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const cleanupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submitted = useRef(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => {
      clearInterval(t);
      if (cleanupTimer.current) clearTimeout(cleanupTimer.current);
    };
  }, []);

  function finish() {
    if (submitted.current) return;
    submitted.current = true;
    onDone(stateRef.current!.moves);
  }

  function move(dir: number) {
    if (submitted.current) return;
    const s = stateRef.current!;
    const res = g2048Step(s.r, s.board, dir);
    if (!res.moved) return;

    // Identische 4-Zeilen-Schiebelogik auf den getrackten Tile-IDs fuer fluessige Slide- & Merge-Animation
    const nextGrid: (Tile2048 | null)[] = Array(16).fill(null);
    const dying: Tile2048[] = [];
    for (let k = 0; k < 4; k++) {
      const idxs: number[] = [];
      for (let j = 0; j < 4; j++) {
        if (dir === 3) idxs.push(k * 4 + j);
        else if (dir === 1) idxs.push(k * 4 + (3 - j));
        else if (dir === 0) idxs.push(j * 4 + k);
        else idxs.push((3 - j) * 4 + k);
      }
      const nz = idxs.map((i) => s.grid[i]).filter((t): t is Tile2048 => !!t);
      let outIdx = 0;
      for (let i = 0; i < nz.length; i++) {
        const dest = idxs[outIdx++];
        const row = Math.floor(dest / 4);
        const col = dest % 4;
        if (i + 1 < nz.length && nz[i].val === nz[i + 1].val) {
          dying.push({ ...nz[i], row, col, isNew: false, isMerged: false, dying: true });
          dying.push({ ...nz[i + 1], row, col, isNew: false, isMerged: false, dying: true });
          nextGrid[dest] = { id: s.nextId++, val: nz[i].val * 2, row, col, isMerged: true };
          i++;
        } else {
          nextGrid[dest] = { ...nz[i], row, col, isNew: false, isMerged: false };
        }
      }
    }

    // Neu gespawnte Kachel exakt an der Stelle uebernehmen, die g2048Step erzeugt hat
    for (let p = 0; p < 16; p++) {
      if (!nextGrid[p] && res.board[p] !== 0) {
        nextGrid[p] = { id: s.nextId++, val: res.board[p], row: Math.floor(p / 4), col: p % 4, isNew: true };
      }
    }

    s.board = res.board;
    s.grid = nextGrid;
    s.moves.push(dir);
    s.score += res.gain;

    const live = nextGrid.filter((t): t is Tile2048 => !!t);
    setTiles([...dying, ...live]);
    setScore(s.score);

    if (cleanupTimer.current) clearTimeout(cleanupTimer.current);
    if (dying.length > 0) {
      cleanupTimer.current = setTimeout(() => {
        setTiles((prev) => prev.filter((t) => !t.dying));
      }, 145);
    }

    if (!g2048CanMove(s.board) || s.moves.length >= G2048.maxMoves) {
      setTimeout(finish, 420);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "ArrowUp" || e.code === "KeyW") {
        e.preventDefault();
        move(0);
      } else if (e.code === "ArrowRight" || e.code === "KeyD") {
        e.preventDefault();
        move(1);
      } else if (e.code === "ArrowDown" || e.code === "KeyS") {
        e.preventDefault();
        move(2);
      } else if (e.code === "ArrowLeft" || e.code === "KeyA") {
        e.preventDefault();
        move(3);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const maxTile = Math.max(...stateRef.current!.board);
  const xpNow = g2048XpForMax(maxTile);
  const readyWait = Math.max(0, Math.ceil((G2048.minMs - (now - startedAt)) / 1000));

  return (
    <>
      <div className="row between wrap small" style={{ marginBottom: 8 }}>
        <span className="muted">Pfeiltasten / WASD / Wischen · 16→8 XP · 32→14 · 64→22 · 128→32 · 256+→40 XP</span>
        <strong>
          Punkte: {score} · Beste Zahl: {maxTile} ({xpNow} XP)
        </strong>
      </div>
      <div
        className="g2048-board"
        onPointerDown={(e) => (touchRef.current = { x: e.clientX, y: e.clientY })}
        onPointerUp={(e) => {
          const st = touchRef.current;
          touchRef.current = null;
          if (!st) return;
          const dx = e.clientX - st.x;
          const dy = e.clientY - st.y;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
          if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 1 : 3);
          else move(dy > 0 ? 2 : 0);
        }}
      >
        <div className="g2048-bg">
          {Array.from({ length: 16 }, (_, i) => (
            <div key={i} className="g2048-slot" />
          ))}
        </div>
        <div className="g2048-layer">
          {tiles.map((t) => (
            <div
              key={t.id}
              className={`g2048-tile-wrap ${t.dying ? "dying" : ""} ${t.isMerged ? "merged" : ""}`}
              style={{
                transform: `translate3d(calc(${t.col} * (var(--g2048-tile) + var(--g2048-gap))), calc(${t.row} * (var(--g2048-tile) + var(--g2048-gap))), 0)`,
              }}
            >
              <div className={`g2048-tile v${Math.min(512, t.val)} ${t.isNew ? "is-new" : ""} ${t.isMerged ? "is-merged" : ""}`}>
                {t.val}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="row wrap" style={{ alignItems: "center", gap: 16 }}>
        <div className="dpad" style={{ marginTop: 0 }}>
          <span />
          <button type="button" className="btn secondary" onClick={() => move(0)} aria-label="Hoch">
            ⬆️
          </button>
          <span />
          <button type="button" className="btn secondary" onClick={() => move(3)} aria-label="Links">
            ⬅️
          </button>
          <button type="button" className="btn secondary" onClick={() => move(2)} aria-label="Runter">
            ⬇️
          </button>
          <button type="button" className="btn secondary" onClick={() => move(1)} aria-label="Rechts">
            ➡️
          </button>
        </div>
        <button className="btn primary" disabled={xpNow === 0 || readyWait > 0} onClick={finish}>
          {xpNow === 0
            ? "Erreiche mind. 16 für XP…"
            : readyWait > 0
              ? `⏳ Noch ${readyWait}s… (+${xpNow} XP)`
              : `🏁 Mit +${xpNow} XP abgeben`}
        </button>
      </div>
    </>
  );
}

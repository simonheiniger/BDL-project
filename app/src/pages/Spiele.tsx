import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAccount, useChainId, usePublicClient } from "wagmi";
import type { Address } from "viem";
import { useContracts } from "../contracts";
import { MAX_LEVEL, xpToNext } from "../gamemath";
import { friendlyError, loadPet, useChainQuery, useMyPets, usePreferredPetId, useTx } from "../hooks";
import { PetSelect, StatusBanner, TxStatus, XpBar } from "../components/common";
import { PixelIcon, type PixelIconName } from "../components/PixelIcons";
import { sfx } from "../sfx";
import {
  ArcadeHud,
  ArcadeDpad,
  TimberGame,
  PunchGame,
  CookGame,
  FishGame,
  JumpGame,
  CrossyGame,
  WarioGame,
} from "../components/NewMiniGames";
import { MoorhuhnGame } from "../components/MoorhuhnGame";
import { HexFlowGame } from "../components/HexFlowGame";
import { ArrowEscapeGame } from "../components/ArrowEscapeGame";
import {
  FLAPPY,
  flappyStart,
  flappyStep,
  type FlappyPipe,
  SIMON,
  PUZZLE,
  puzzleMove,
  CATCH,
  type CatchDrop,
  SNAKE,
  SNAKE_DX,
  SNAKE_DY,
  snakeInit,
  snakeNextApple,
  snakeStepMs,
  WHACK,
  type WhackSpawn,
  G2048,
  g2048Init,
  g2048Step,
  g2048CanMove,
  g2048XpForMax,
  TOWER,
  towerBlockX,
  towerDrop,
  towerXp,
  TETRIS,
  TETRIS_SHAPES,
  TETRIS_KICKS,
  tetrisBag,
  tetrisCollides,
  tetrisGhostY,
  tetrisLockAndClear,
  tetrisXp,
  type TetrisPlacement,
  BREAKOUT,
  breakoutInit,
  breakoutStep,
  breakoutXp,
  SPACE,
  spaceInit,
  spaceStep,
  spaceXp,
  MINES,
  minesLayout,
  minesAdjacent,
  minesReveal,
  minesXp,
  CODE,
  CODE_XP,
} from "../../api/_games";

type Kind =
  | "moorhuhn"
  | "hexflow"
  | "arrowescape"
  | "timber"
  | "punch"
  | "cook"
  | "fish"
  | "jump"
  | "crossy"
  | "wario"
  | "tower"
  | "tetris"
  | "breakout"
  | "space"
  | "mines"
  | "memory"
  | "quiz"
  | "flappy"
  | "simon"
  | "puzzle"
  | "catch"
  | "snake"
  | "whack"
  | "g2048"
  | "code";
type Voucher = { player: Address; petId: string; kind: number; xp: number; nonce: string; expiry: string; chainId: number };
type Stored = { v: Voucher; sig: `0x${string}` };

const API = "/api/game";
const GAMES: { id: Kind; icon: PixelIconName; title: string; desc: string; maxXp: number; focus: string; focusIcon: PixelIconName; color: string }[] = [
  { id: "moorhuhn", icon: "chicken", title: "Moorhuhn-Jagd", desc: "Schwenke durchs schottische Hochland, triff fliegende Moorhühner (+5/+10/+25), Gold-Hühner & Geheimnisse!", maxXp: 40, focus: "+AGI", focusIcon: "bolt", color: "#fb923c" },
  { id: "hexflow", icon: "puzzle", title: "Hex-Flow", desc: "Flow-Free auf Sechsecken! Verbinde in 60s alle Farbpaare ohne Kreuzung (+Bonus für 100% Füllung)!", maxXp: 40, focus: "+INT", focusIcon: "brain", color: "#38bdf8" },
  { id: "arrowescape", icon: "arrowRight", title: "Pfeil-Flucht", desc: "Arrow-Escape-Puzzle! Tippe Pfeile mit freiem Weg in der richtigen Reihenfolge aus dem Feld – 3 Herzen, immer neue Levels!", maxXp: 40, focus: "+INT", focusIcon: "brain", color: "#fde047" },
  { id: "timber", icon: "sword", title: "Timber-Pet", desc: "Hacke links/rechts & weiche Ästen aus – mit Gold-Stämmen, Eis-Zeitbonus & Fieber-Modus!", maxXp: 40, focus: "+STR", focusIcon: "sword", color: "#fbbf24" },
  { id: "punch", icon: "flame", title: "Sandsack-Kombo", desc: "Feuere Schlag-Kombos ab & ducke dich bei roten Kontern – je länger die Serie, desto mehr XP!", maxXp: 40, focus: "+STR", focusIcon: "sword", color: "#ff7597" },
  { id: "cook", icon: "apple", title: "Snack-Koch", desc: "Baue Bestellungen aus 6 Pixel-Zutaten nach – VIP-Gold-Menüs geben 2× Punkte & +3s!", maxXp: 40, focus: "+VIT", focusIcon: "heart", color: "#78e08f" },
  { id: "fish", icon: "star", title: "Pet-Angeln", desc: "Halte den Fang-Balken auf 5 verschiedenen Fisch-Arten – vom Karpfen bis zur Schatz-Krabbe!", maxXp: 40, focus: "+VIT", focusIcon: "heart", color: "#38bdf8" },
  { id: "jump", icon: "wing", title: "Wolken-Hüpfer", desc: "Hüpfe über feste, bewegliche, bröselnde & Sprungfeder-Wolken und sammle Sterne!", maxXp: 40, focus: "+AGI", focusIcon: "bolt", color: "#6ee7b7" },
  { id: "crossy", icon: "bolt", title: "Crossy-Pet", desc: "Weiche Autos aus, spring auf Baumstämme im Fluss & sammle Gold-Münzen!", maxXp: 40, focus: "+AGI", focusIcon: "bolt", color: "#f6c177" },
  { id: "wario", icon: "brain", title: "Wario-Blitz", desc: "10 blitzschnelle 3s-Mikrospiele aus 8 Variationen (Rechnen, Stroop, Ausreißer, Speed-Tap)!", maxXp: 40, focus: "+INT", focusIcon: "brain", color: "#c084fc" },
  { id: "tetris", icon: "brick", title: "Pet-Tetris", desc: "Staple fallende Blöcke & räume Reihen ab – 10 Reihen = volle 40 XP!", maxXp: 40, focus: "+INT", focusIcon: "brain", color: "#7fd4e6" },
  { id: "tower", icon: "tower", title: "Pet-Turm", desc: "Tippe im perfekten Moment – 20 Blöcke hoch für volle 40 XP!", maxXp: 40, focus: "+AGI", focusIcon: "bolt", color: "#fbbf24" },
  { id: "breakout", icon: "paddle", title: "Pet-Breakout", desc: "Steuere das Paddle & räume alle 40 Retro-Steine ab für volle 40 XP!", maxXp: 40, focus: "+AGI", focusIcon: "bolt", color: "#ff7597" },
  { id: "space", icon: "rocket", title: "Space-Pet", desc: "Wehre Wellen von Pixel-Aliens & UFOs ab – 40 Punkte = volle 40 XP!", maxXp: 40, focus: "+AGI", focusIcon: "bolt", color: "#a5b4fc" },
  { id: "code", icon: "lock", title: "Zahlen-Code", desc: "Knacke den 4-stelligen Code in 6 Versuchen – Grün = richtige Stelle, Gelb = andere Stelle. Je schneller, desto mehr XP (bis 40)!", maxXp: 40, focus: "+INT", focusIcon: "brain", color: "#78e08f" },
  { id: "mines", icon: "bomb", title: "Minen-Suche", desc: "Decke alle 54 sicheren Felder auf – ohne eine der 10 Bomben zu treffen!", maxXp: 40, focus: "+INT", focusIcon: "brain", color: "#94a3b8" },
  { id: "g2048", icon: "grid", title: "2048 Retro", desc: "Schiebe gleiche Zahlen zusammen bis 512+ für volle 40 XP!", maxXp: 40, focus: "+INT", focusIcon: "brain", color: "#f6c177" },
  { id: "snake", icon: "snake", title: "Pet-Snake", desc: "Der Retro-Klassiker mit deinem Pet – 20 Äpfel = volle 40 XP!", maxXp: 40, focus: "+AGI", focusIcon: "bolt", color: "#78e08f" },
  { id: "catch", icon: "apple", title: "Snack-Fänger", desc: "Fange fallende Äpfel & Sterne – 27 Punkte in 35s für volle 40 XP!", maxXp: 40, focus: "+AGI", focusIcon: "bolt", color: "#ff9f7f" },
  { id: "whack", icon: "hammer", title: "Ziel-Jagd", desc: "Triff Bugs & Gold-Coins auf Tempo – 20 Punkte = volle 40 XP!", maxXp: 40, focus: "+AGI", focusIcon: "bolt", color: "#f472b6" },
  { id: "flappy", icon: "wing", title: "Flappy-Pet", desc: "Fliege mit deinem Pet durch die Lücken – 16 Röhren = volle 40 XP!", maxXp: 40, focus: "+AGI", focusIcon: "bolt", color: "#6ee7b7" },
  { id: "memory", icon: "brain", title: "Memory", desc: "Finde alle 8 Paare mit möglichst wenigen Fehlversuchen.", maxXp: 40, focus: "+INT", focusIcon: "brain", color: "#c77dff" },
  { id: "simon", icon: "music", title: "Simon Says", desc: "Merke dir bis zu 14 Farbschritte in Folge für volle 40 XP!", maxXp: 40, focus: "+INT", focusIcon: "brain", color: "#fde047" },
  { id: "puzzle", icon: "puzzle", title: "Bild-Puzzle", desc: "Löse das Pet-Bild in höchstens 28 Zügen für volle 40 XP!", maxXp: 40, focus: "+INT", focusIcon: "brain", color: "#f9a8d4" },
  { id: "quiz", icon: "question", title: "Quiz", desc: "8 kurze Fragen – 5 XP für jede richtige Antwort.", maxXp: 40, focus: "+INT", focusIcon: "brain", color: "#38bdf8" },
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
      ? "Schlüpft zum Baby!"
      : level < 5 && lv >= 5
        ? "Wird erwachsen (Fusion frei!)"
        : level < 15 && lv >= 15
          ? "Wird zum Held!"
          : level < 50 && lv >= 50
            ? "Wird Mythisch!"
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
  const [search] = useSearchParams();
  const [petId, setPetId] = usePreferredPetId(search.get("pet") ?? "");
  const [activeGame, setActiveGame] = useState<Kind | null>(null);
  const [statFilter, setStatFilter] = useState<"ALL" | "+STR" | "+VIT" | "+AGI" | "+INT">("ALL");
  const [store, setStore] = useState<Stored[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [badVouchers, setBadVouchers] = useState(false);
  const key = storeKey(chainId, address);

  useEffect(() => setStore(loadStore(key)), [key]);
  useEffect(() => {
    if (!views?.length) return;
    if (!petId || !views.some((v) => v.id.toString() === petId)) {
      setPetId(views[0].id.toString());
    }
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
      setMsg("Alle Gutscheine waren bereits eingelöst – Liste wurde aufgeräumt.");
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
      setMsg(`${xpSum} XP wurden gutgeschrieben! (Tageslimit: max. 200 XP pro Pet)`);
    }
  }

  if (!address) return <StatusBanner kind="info">Verbinde zuerst deine Wallet, um Minispiele zu spielen.</StatusBanner>;
  if (!c?.PetGames.address) return <StatusBanner kind="warn">Auf diesem Netzwerk sind noch keine Spiele verfügbar.</StatusBanner>;
  if (views && views.length === 0) return <StatusBanner kind="info">Du brauchst zuerst ein Pet auf der Startseite.</StatusBanner>;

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
        <h2 style={{ margin: 0 }} className="row">
          <PixelIcon name="gamepad" size={22} /> Spielhalle
        </h2>
        {activeGame && (
          <button className="btn ghost small" onClick={() => setActiveGame(null)}>
            ← Alle Spiele
          </button>
        )}
      </div>

      {/* Knappe 1-Zeilen-Erklaerung statt 3 riesiger Boxen */}
      {!activeGame && (
        <div className="arcade-perks">
          <span className="row">
            <PixelIcon name="rocket" size={14} /> <strong>Bis +200 Gratis-XP/Tag</strong> (schneller schlüpfen &amp; entwickeln)
          </span>
          <span className="row">
            <PixelIcon name="bolt" size={14} /> <strong>Trainiert Werte</strong> für die Arena (AGI / INT)
          </span>
          <span className="row">
            <PixelIcon name="star" size={14} /> <strong>Ohne NFC-Haus</strong> – Gutscheine gesammelt einlösen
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
              Ungültige Gutscheine leeren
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
      {(() => {
        const byPet = new Map<string, { xp: number; count: number; view?: (typeof views extends (infer U)[] | undefined ? U : never) }>();
        for (const s of claimable) {
          const cur = byPet.get(s.v.petId) ?? {
            xp: 0,
            count: 0,
            view: views?.find((v) => v.id.toString() === s.v.petId),
          };
          cur.xp += s.v.xp;
          cur.count += 1;
          byPet.set(s.v.petId, cur);
        }
        const voucherPets = [...byPet.entries()];
        const singleTarget = voucherPets.length === 1 ? voucherPets[0] : null;
        return (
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
                    return xp > 0 ? `+${xp} XP` : null;
                  }}
                />
              )}

              {pet && (
                <div className="grow stack-sm" style={{ minWidth: 220 }}>
                  <XpBar pet={pet.pet} />
                  <div className="row between wrap xs">
                    <span className="muted">
                      Tageslimit ({pet.name}): <strong>{todayVal}/200 XP</strong> ({pct}%)
                    </span>
                    {sim && (
                      <span className="ok-text">
                        Nach Einlösen:{" "}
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
                  <button className="btn primary claim-btn-pet" disabled={!!tx.pending} onClick={claim}>
                    {singleTarget?.[1].view && (
                      <img src={singleTarget[1].view.image} alt="" className="pixel" width={22} height={22} />
                    )}
                    <span>
                      {singleTarget
                        ? `+${pendingXp} XP für ${singleTarget[1].view?.name ?? `Pet #${singleTarget[0]}`} einlösen`
                        : `+${pendingXp} XP einlösen (${voucherPets.length} Pets)`}
                    </span>
                  </button>
                ) : (
                  <span className="xs muted">Noch keine Gutscheine</span>
                )}
              </div>
            </div>

            {voucherPets.length > 0 && (
              <div className="voucher-pet-list">
                <span className="xs muted">Offene Gutscheine:</span>
                {voucherPets.map(([pid, info]) => (
                  <button
                    key={pid}
                    type="button"
                    className={`voucher-pet-chip ${pid === petId ? "active" : ""}`}
                    onClick={() => {
                      setPetId(pid);
                      setActiveGame(null);
                    }}
                    title="Dieses Pet auswählen"
                  >
                    {info.view && <img src={info.view.image} alt="" className="pixel" width={20} height={20} />}
                    <strong>{info.view?.name ?? `Pet #${pid}`}</strong>
                    <span className="voucher-pet-xp">+{info.xp} XP</span>
                    <span className="xs muted">({info.count})</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      })()}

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
          }}
        />
      ) : (
        <div className="stack-sm">
          <div className="row wrap" style={{ gap: 8 }}>
            {(["ALL", "+STR", "+VIT", "+AGI", "+INT"] as const).map((f) => (
              <button
                key={f}
                type="button"
                className={`chip small ${statFilter === f ? "active" : ""}`}
                onClick={() => setStatFilter(f)}
              >
                {f === "ALL" ? `Alle Spiele (${GAMES.length})` : `${f} (${GAMES.filter((g) => g.focus === f).length})`}
              </button>
            ))}
          </div>
          <div className="arcade-grid">
            {GAMES.filter((g) => statFilter === "ALL" || g.focus === statFilter).map((g) => (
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
                    <span className="arcade-card-icon">
                      <PixelIcon name={g.icon} size={28} />
                    </span>
                    <div>
                      <div className="arcade-card-title">{g.title}</div>
                      <div className="xs" style={{ color: "var(--accent)" }}>
                        bis +{g.maxXp} XP
                      </div>
                    </div>
                  </div>
                  <span className="badge row">
                    <PixelIcon name={g.focusIcon} size={12} /> {g.focus}
                  </span>
                </div>
                <span className="arcade-card-desc">{g.desc}</span>
              </div>
              <span className="arcade-play-cta row" style={{ justifyContent: "center" }}>
                <PixelIcon name="play" size={12} /> Jetzt spielen
              </span>
            </button>
          ))}
          </div>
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
  const [codeUnique, setCodeUnique] = useState(false); // Zahlen-Code: alle Ziffern verschieden?
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function start(unique = codeUnique) {
    setErr(null);
    setResult(null);
    setLoading(true);
    try {
      setRound(await api({ op: "start", kind: p.game.id, petId: p.petId, player: p.player, chainId: p.chainId, unique }));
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

  // token: Spiele mit Zwischenschritten (Zahlen-Code) reichen ihren letzten Token ein
  async function finish(answer: unknown, token?: string) {
    if (!round) return;
    try {
      const r = await api({ op: "finish", token: token ?? round.token, answer });
      if (r.voucher) {
        p.onVoucher(r.voucher, r.signature);
        setResult({
          ok: true,
          text: `Stark! +${r.result.xp} XP Gutschein gesammelt – oben rechts kannst du ihn einlösen.`,
        });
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
            <PixelIcon name={p.game.icon} size={26} />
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
            <button className="btn primary" onClick={() => start()}>
              Nochmal spielen
            </button>
          )}
          <button className="btn ghost small" onClick={p.onBack}>
            Anderes Spiel
          </button>
        </div>
      </div>

      {loading && <p className="muted small">Runde wird vorbereitet…</p>}
      {err && (
        <StatusBanner kind="err" onClose={() => setErr(null)}>
          {err}
        </StatusBanner>
      )}
      {result && (
        <StatusBanner kind={result.ok ? "ok" : "warn"} onClose={() => setResult(null)}>
          {result.text}
        </StatusBanner>
      )}

      {round && p.game.id === "memory" && <Memory layout={round.data.layout as number[]} onDone={finish} />}
      {round && p.game.id === "quiz" && (
        <Quiz questions={round.data.questions as QuizQuestion[]} onDone={finish} />
      )}
      {round && p.game.id === "flappy" && (
        <Flappy pipes={round.data.pipes as FlappyPipe[]} petImage={p.petImage} onDone={finish} />
      )}
      {round && p.game.id === "simon" && <Simon sequence={round.data.sequence as number[]} onDone={finish} />}
      {round && p.game.id === "puzzle" && (
        <Puzzle board={round.data.board as number[]} petImage={p.petImage} onDone={finish} />
      )}
      {round && p.game.id === "catch" && (
        <CatchGame drops={round.data.drops as CatchDrop[]} petImage={p.petImage} onDone={finish} />
      )}
      {round && p.game.id === "snake" && (
        <SnakeGame seed={round.data.seed as string} petImage={p.petImage} onDone={finish} />
      )}
      {round && p.game.id === "whack" && <WhackGame spawns={round.data.spawns as WhackSpawn[]} onDone={finish} />}
      {round && p.game.id === "g2048" && <G2048Game seed={round.data.seed as string} onDone={finish} />}
      {round && p.game.id === "tower" && (
        <TowerGame seed={round.data.seed as string} petImage={p.petImage} onDone={finish} />
      )}
      {round && p.game.id === "tetris" && (
        <TetrisGame seed={round.data.seed as string} petImage={p.petImage} onDone={finish} />
      )}
      {round && p.game.id === "breakout" && (
        <BreakoutGame seed={round.data.seed as string} petImage={p.petImage} onDone={finish} />
      )}
      {round && p.game.id === "space" && (
        <SpaceGame seed={round.data.seed as string} petImage={p.petImage} onDone={finish} />
      )}
      {round && p.game.id === "mines" && <MinesGame seed={round.data.seed as string} onDone={finish} />}
      {round && p.game.id === "timber" && <TimberGame seed={round.data.seed as string} onDone={(score) => finish({ score })} />}
      {round && p.game.id === "punch" && <PunchGame seed={round.data.seed as string} onDone={(score) => finish({ score })} />}
      {round && p.game.id === "cook" && <CookGame seed={round.data.seed as string} onDone={(score) => finish({ score })} />}
      {round && p.game.id === "fish" && <FishGame seed={round.data.seed as string} onDone={(score) => finish({ score })} />}
      {round && p.game.id === "jump" && <JumpGame seed={round.data.seed as string} onDone={(score) => finish({ score })} />}
      {round && p.game.id === "crossy" && <CrossyGame seed={round.data.seed as string} onDone={(score) => finish({ score })} />}
      {round && p.game.id === "wario" && <WarioGame seed={round.data.seed as string} onDone={(score) => finish({ score })} />}
      {round && p.game.id === "moorhuhn" && <MoorhuhnGame seed={round.data.seed as string} onDone={(score) => finish({ score })} />}
      {round && p.game.id === "hexflow" && <HexFlowGame seed={round.data.seed as string} onDone={(score) => finish({ score })} />}
      {round && p.game.id === "arrowescape" && <ArrowEscapeGame seed={round.data.seed as string} onDone={(score) => finish({ score })} />}
      {round && p.game.id === "code" && (
        <CodeGame
          key={round.token}
          token={round.token}
          unique={codeUnique}
          onMode={(u) => {
            setCodeUnique(u);
            start(u);
          }}
          onDone={(token) => finish(null, token)}
        />
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Memory

const MEMORY_ICONS: PixelIconName[] = ["cat", "fox", "rabbit", "bear", "frog", "dragon", "giraffe", "elephant"];

function Memory({ layout, onDone }: { layout: number[]; onDone: (moves: [number, number][]) => void }) {
  const [open, setOpen] = useState<number[]>([]);
  const [matched, setMatched] = useState<Set<number>>(new Set());
  const [moves, setMoves] = useState<[number, number][]>([]);

  function flip(i: number) {
    if (open.length === 2 || open.includes(i) || matched.has(i)) return;
    sfx.tap();
    const next = [...open, i];
    setOpen(next);
    if (next.length === 2) {
      const [a, b] = next;
      const m: [number, number][] = [...moves, [a, b]];
      setMoves(m);
      const hit = layout[a] === layout[b];
      if (hit) sfx.coin();
      setTimeout(() => {
        const nm = hit ? new Set([...matched, a, b]) : matched;
        setMatched(nm);
        setOpen([]);
        if (nm.size === 16) {
          sfx.win();
          onDone(m);
        }
      }, hit ? 250 : 700);
    }
  }

  return (
    <div className="arc-cabinet">
      <ArcadeHud
        title="MEMORY"
        extra={`${moves.length} ZÜGE`}
        score={`${matched.size / 2}/8`}
        scoreLabel="PAARE"
      />
      <div className="memory arc-screen">
        {layout.map((sym, i) => {
          const shown = open.includes(i) || matched.has(i);
          const icon = MEMORY_ICONS[sym % MEMORY_ICONS.length];
          return (
            <button
              key={i}
              type="button"
              className={`mcard ${shown ? "up" : ""} ${matched.has(i) ? "done" : ""}`}
              onPointerDown={(e) => {
                e.preventDefault();
                flip(i);
              }}
            >
              {shown ? <PixelIcon name={icon} size={34} /> : <span className="mcard-q">?</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Quiz

type QuizQuestion = { q: string; options: string[]; answer?: number; why?: string };

/** Nach jeder Antwort: richtig/falsch + Erklaerung, dann weiter. Gezaehlt wird nur, was der Server nachrechnet. */
function Quiz({ questions, onDone }: { questions: QuizQuestion[]; onDone: (answers: number[]) => void }) {
  const [answers, setAnswers] = useState<number[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const i = answers.length;
  const score = answers.filter((a, k) => a === questions[k].answer).length;
  if (i >= questions.length) {
    return (
      <div className="arc-cabinet">
        <ArcadeHud title="PET-QUIZ" score={score * 5} scoreLabel="XP" />
        <p className="muted small" style={{ textAlign: "center", margin: "12px 0" }}>
          {score} von {questions.length} richtig – Antworten werden geprüft …
        </p>
      </div>
    );
  }
  const q = questions[i];
  const known = q.answer !== undefined;
  const next = (k: number) => {
    const all = [...answers, k];
    setPicked(null);
    setAnswers(all);
    if (all.length === questions.length) {
      sfx.win();
      onDone(all);
    }
  };
  const choose = (k: number) => {
    if (known) {
      if (k === q.answer) sfx.coin();
      else sfx.miss();
      setPicked(k);
    } else {
      sfx.tap();
      next(k);
    }
  };
  const pct = Math.round(((i + (picked !== null ? 1 : 0)) / questions.length) * 100);
  return (
    <div className="arc-cabinet">
      <ArcadeHud
        title="PET-QUIZ"
        timer={`${i + 1}/${questions.length}`}
        score={score * 5}
        scoreLabel="XP"
      />
      <div className="diner-goal-bar">
        <div className="diner-goal-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="quiz-question-box">
        <strong>{q.q}</strong>
      </div>
      <div className="quiz">
        {q.options.map((o, k) => {
          const state =
            picked === null || !known ? "" : k === q.answer ? "quiz-right" : k === picked ? "quiz-wrong" : "quiz-dim";
          return (
            <button
              key={k}
              type="button"
              className={`btn arc-ctrl ${state}`}
              disabled={picked !== null}
              onClick={() => choose(k)}
            >
              <span className="row" style={{ gap: 8 }}>
                {state === "quiz-right" && <PixelIcon name="check" size={16} />}
                {state === "quiz-wrong" && <PixelIcon name="cross" size={16} />}
                <span>{o}</span>
              </span>
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <div className={`quiz-feedback ${picked === q.answer ? "ok" : "bad"}`} role="status">
          <strong className="row" style={{ gap: 6 }}>
            <PixelIcon name={picked === q.answer ? "check" : "cross"} size={16} />
            {picked === q.answer ? "Richtig! +5 XP" : "Leider falsch"}
          </strong>
          {q.why && <p className="small mb-0">{q.why}</p>}
          <button type="button" className="btn primary small arc-ctrl" autoFocus onClick={() => next(picked)}>
            {i + 1 < questions.length ? "Nächste Frage →" : "Auswerten"}
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Huerdenlauf

// ---------------------------------------------------------------- Flappy-Pet

function Flappy({ pipes, petImage, onDone }: { pipes: FlappyPipe[]; petImage: string; onDone: (flaps: number[]) => void }) {
  const sprite = useMemo(() => spriteOnly(petImage), [petImage]);
  const [running, setRunning] = useState(false);
  const [view, setView] = useState({ t: 0, y: 500, vy: 0 });
  const flaps = useRef<number[]>([]);
  const want = useRef(false);
  const startAt = useRef(0);
  const done = useRef(false);
  const passedRef = useRef(0);

  const startOrFlap = () => {
    if (done.current) return;
    sfx.jump();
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
          sfx.miss();
          setRunning(false);
          onDone(flaps.current);
          return;
        }
      }
      const pNow = pipes.filter((p) => p.t + FLAPPY.pipeHalf < next).length;
      if (pNow > passedRef.current) {
        passedRef.current = pNow;
        sfx.coin();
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
    <div className="arc-cabinet">
      <ArcadeHud
        title="FLAPPY-PET"
        timer={`${((view.t * FLAPPY.tickMs) / 1000).toFixed(1)}s`}
        score={passed}
        scoreLabel="RÖHREN"
      />
      <div className="flappy arc-screen" style={{ height: H }} onPointerDown={startOrFlap}>
        <div className="flappy-clouds" aria-hidden="true" />
        {pipes
          .filter((p) => Math.abs(p.t - view.t) < 120)
          .map((p) => {
            const x = PET_X + (p.t - view.t) * PX - FLAPPY.pipeHalf * PX;
            const w = (2 * FLAPPY.pipeHalf + 1) * PX;
            return (
              <div key={p.t}>
                <div className="pipe pipe-top" style={{ left: x, width: w, top: 0, height: (p.g - FLAPPY.gapHalf) * k }} />
                <div className="pipe pipe-bot" style={{ left: x, width: w, top: (p.g + FLAPPY.gapHalf) * k, bottom: 0 }} />
              </div>
            );
          })}
        <img
          className="flyer pixel"
          src={sprite}
          alt=""
          style={{ left: PET_X - 22, top: view.y * k - 22, transform: `rotate(${Math.max(-25, Math.min(45, view.vy))}deg)` }}
        />
        <div className="flappy-ground" aria-hidden="true" />
        {!running && !done.current && (
          <div className="game-overlay">
            <div className="row" style={{ gap: 8 }}>
              <PixelIcon name="wing" size={20} /> Tippen oder Leertaste zum Losfliegen!
            </div>
          </div>
        )}
      </div>
      <div className="xs muted" style={{ textAlign: "center" }}>
        Leertaste, Pfeil hoch oder antippen = Flügelschlag · 16 Röhren = 40 XP
      </div>
    </div>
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
      timers.push(
        setTimeout(() => {
          setLit(c);
          sfx.simon(c);
        }, 450 + i * SIMON.stepMs),
      );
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
    if (wrong) sfx.miss();
    else sfx.simon(c);
    if (wrong || next.length === round) {
      attempts.current.push(next);
      if (wrong || round === SIMON.maxLen) {
        if (!wrong) sfx.win();
        onDone(attempts.current);
      } else {
        setTimeout(() => setRound(round + 1), 500);
      }
    }
  }

  return (
    <div className="arc-cabinet">
      <ArcadeHud
        title="SIMON SAYS"
        extra={showing ? "ZUSCHAUEN" : `DU (${input.length}/${round})`}
        score={`${round}/${SIMON.maxLen}`}
        scoreLabel="RUNDE"
      />
      <div className="simon arc-screen">
        {SIMON_COLORS.map((col, i) => (
          <button
            key={i}
            type="button"
            className={`simon-pad ${lit === i ? "lit" : ""}`}
            style={{ background: col }}
            disabled={showing}
            onPointerDown={(e) => {
              e.preventDefault();
              press(i);
            }}
            aria-label={`Farbe ${i + 1}`}
          />
        ))}
      </div>
      <div className="xs muted" style={{ textAlign: "center" }}>
        Merke dir die Leuchtfolge · 14 Schritte = volle 40 XP
      </div>
    </div>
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
    sfx.tap();
    moves.current.push(pos);
    setCount(moves.current.length);
    setBoard(b);
    if (b.every((v, i) => v === i)) {
      sfx.win();
      setTimeout(() => onDone(moves.current), 400);
    }
  }

  return (
    <div className="arc-cabinet">
      <ArcadeHud title="BILD-PUZZLE" extra="ZIEL ≤28" score={count} scoreLabel="ZÜGE" />
      <div className="puzzle arc-screen">
        {board.map((v, pos) => (
          <button
            key={pos}
            type="button"
            className={`ptile ${v === blank ? "blank" : ""}`}
            onPointerDown={(e) => {
              e.preventDefault();
              click(pos);
            }}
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
      <div className="row between wrap xs muted">
        <span>Tippe ein Feld neben dem leeren Platz an.</span>
        <label className="row xs" style={{ cursor: "pointer" }}>
          <input type="checkbox" checked={hints} onChange={(e) => setHints(e.target.checked)} /> Nummern
        </label>
      </div>
    </div>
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
  const [pops, setPops] = useState<{ id: number; lane: number; text: string; kind: "ok" | "gold" | "bad" | "miss" }[]>([]);
  const [petFx, setPetFx] = useState<"ok" | "gold" | "bad" | null>(null);
  const popIdRef = useRef(1);
  const laneRef = useRef(2);
  const targetLaneRef = useRef(2);
  const movesRef = useRef<[number, number][]>([]);
  const startAt = useRef(0);
  const done = useRef(false);

  function addPop(lane: number, text: string, kind: "ok" | "gold" | "bad" | "miss") {
    const id = popIdRef.current++;
    setPops((prev) => [...prev.slice(-6), { id, lane, text, kind }]);
    window.setTimeout(() => setPops((prev) => prev.filter((p) => p.id !== id)), 520);
    if (kind !== "miss") {
      setPetFx(kind);
      window.setTimeout(() => setPetFx((cur) => (cur === kind ? null : cur)), 260);
    }
  }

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
              if (d.kind === 0) {
                score += 1;
                sfx.coin();
                addPop(d.lane, "+1", "ok");
              } else if (d.kind === 1) {
                score += 2;
                sfx.catch();
                addPop(d.lane, "+2 ★", "gold");
              } else {
                lives -= 1;
                sfx.miss();
                addPop(d.lane, "BOOM!", "bad");
              }
            } else if (d.kind !== 2) {
              addPop(d.lane, "✕", "miss");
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
    <div className="arc-cabinet">
      <ArcadeHud
        title="SNACK-FÄNGER"
        lives={view.lives}
        maxLives={CATCH.lives}
        timer={`${secsLeft.toFixed(1)}s`}
        score={view.score}
      />
      <div className="arc-legend xs muted">
        <span className="row" style={{ gap: 4 }}>
          <PixelIcon name="apple" size={14} /> +1
        </span>
        <span className="row" style={{ gap: 4 }}>
          <PixelIcon name="star" size={14} /> +2
        </span>
        <span className="row" style={{ gap: 4 }}>
          <PixelIcon name="bomb" size={14} /> −1 Leben
        </span>
      </div>
      <div
        className={`catch-board arc-screen ${petFx === "bad" ? "hit-bad" : ""}`}
        onPointerDown={(e) => {
          startIfNeeded();
          const r = e.currentTarget.getBoundingClientRect();
          const clicked = Math.min(CATCH.lanes - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * CATCH.lanes)));
          targetLaneRef.current = clicked;
        }}
      >
        <div
          className="catch-lane-active"
          style={{ left: `${(view.lane / CATCH.lanes) * 100}%`, width: `${100 / CATCH.lanes}%` }}
          aria-hidden="true"
        />
        {Array.from({ length: CATCH.lanes - 1 }, (_, i) => (
          <div key={i} className="catch-lane-line" style={{ left: `${((i + 1) / CATCH.lanes) * 100}%` }} />
        ))}
        {visible.map((d, idx) => {
          const progress = (view.t - (d.t - CATCH.fallTicks)) / CATCH.fallTicks;
          const top = Math.max(-10, Math.min(248, progress * 244));
          const icon: PixelIconName = d.kind === 0 ? "apple" : d.kind === 1 ? "star" : "bomb";
          return (
            <div key={`${d.t}-${d.lane}-${idx}`} className={`catch-drop kind-${d.kind}`} style={{ left: `${lanePct(d.lane)}%`, top }}>
              <PixelIcon name={icon} size={30} />
            </div>
          );
        })}
        {pops.map((p) => (
          <div key={p.id} className={`catch-pop ${p.kind}`} style={{ left: `${lanePct(p.lane)}%` }}>
            {p.text}
          </div>
        ))}
        <img
          className={`catch-pet pixel ${petFx ? `fx-${petFx}` : ""}`}
          src={sprite}
          alt=""
          style={{ left: `${lanePct(view.lane)}%` }}
        />
        <div className="catch-ground" aria-hidden="true" />
        {!running && !done.current && (
          <div className="game-overlay">
            <div className="row" style={{ gap: 8 }}>
              <PixelIcon name="apple" size={20} /> Tippen oder ← / → zum Starten!
            </div>
          </div>
        )}
      </div>
      <div className="row" style={{ gap: 10 }}>
        <button
          type="button"
          className="btn secondary arc-ctrl grow row"
          style={{ justifyContent: "center", gap: 6 }}
          onPointerDown={(e) => {
            e.preventDefault();
            stepDir(-1);
          }}
        >
          <PixelIcon name="arrowLeft" size={18} /> LINKS
        </button>
        <button
          type="button"
          className="btn secondary arc-ctrl grow row"
          style={{ justifyContent: "center", gap: 6 }}
          onPointerDown={(e) => {
            e.preventDefault();
            stepDir(1);
          }}
        >
          RECHTS <PixelIcon name="arrowRight" size={18} />
        </button>
      </div>
    </div>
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
  const swipeRef = useRef<{ x: number; y: number } | null>(null);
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
    let timer = 0;
    const tick = () => {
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
        sfx.miss();
        setRunning(false);
        onDone(turnsRef.current);
        return;
      }
      s.body.unshift(next);
      s.step++;
      if (willEat) {
        s.eaten++;
        sfx.coin();
        s.apple = snakeNextApple(s.r, s.body);
        if (s.apple < 0) {
          done.current = true;
          sfx.win();
          setRunning(false);
          onDone(turnsRef.current);
          return;
        }
      } else {
        s.body.pop();
      }
      setView({ body: [...s.body], apple: s.apple, eaten: s.eaten });
      timer = window.setTimeout(tick, snakeStepMs(s.eaten));
    };
    timer = window.setTimeout(tick, snakeStepMs(stateRef.current!.eaten));
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const bodySet = new Set(view.body.slice(1));
  const head = view.body[0];
  const speedMult = (SNAKE.stepMs / snakeStepMs(view.eaten)).toFixed(1);

  return (
    <div className="arc-cabinet">
      <ArcadeHud
        title="PET-SNAKE"
        extra={`${speedMult}×`}
        timer={`+${Math.min(40, view.eaten * 2)} XP`}
        score={view.eaten}
        scoreLabel="ÄPFEL"
      />
      <div
        className="snake-grid arc-screen"
        style={{ touchAction: "none" }}
        onPointerDown={(e) => {
          swipeRef.current = { x: e.clientX, y: e.clientY };
          if (!running && !done.current) setRunning(true);
        }}
        onPointerUp={(e) => {
          const st = swipeRef.current;
          swipeRef.current = null;
          if (!st) return;
          const dx = e.clientX - st.x;
          const dy = e.clientY - st.y;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
          if (Math.abs(dx) > Math.abs(dy)) queueDir(dx > 0 ? 1 : 3);
          else queueDir(dy > 0 ? 2 : 0);
        }}
      >
        {Array.from({ length: SNAKE.size * SNAKE.size }, (_, idx) => {
          const isHead = idx === head;
          const isBody = bodySet.has(idx);
          const isApple = idx === view.apple;
          const r = Math.floor(idx / SNAKE.size);
          const c = idx % SNAKE.size;
          const checker = (r + c) % 2 === 0 ? "even" : "odd";
          return (
            <div key={idx} className={`snake-cell ${checker} ${isHead ? "head" : isBody ? "body" : ""} ${isApple ? "apple" : ""}`}>
              {isHead ? (
                <img src={sprite} className="pixel" alt="" />
              ) : isApple ? (
                <span className="snake-apple">
                  <PixelIcon name="apple" size={22} />
                </span>
              ) : null}
            </div>
          );
        })}
        {!running && !done.current && (
          <div className="game-overlay">
            <div className="row" style={{ gap: 8 }}>
              <PixelIcon name="snake" size={20} /> Tippen, Wischen oder Pfeiltaste!
            </div>
          </div>
        )}
      </div>
      <ArcadeDpad onDir={(d) => queueDir(d)} />
    </div>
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
  const [flash, setFlash] = useState<{ hole: number; text: string; bad?: boolean } | null>(null);
  const hitsRef = useRef<[number, number][]>([]);
  const startAt = useRef(0);
  const done = useRef(false);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      const now = Math.floor((performance.now() - startAt.current) / WHACK.tickMs);
      if (now >= WHACK.maxTicks && !done.current) {
        done.current = true;
        sfx.win();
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
    sfx.tap();
    startAt.current = performance.now();
    setRunning(true);
  }

  function bonk(hole: number) {
    if (!running || done.current) return;
    const now = Math.min(WHACK.maxTicks - 1, Math.floor((performance.now() - startAt.current) / WHACK.tickMs));
    hitsRef.current.push([now, hole]);
    const target = spawns.find((s) => !claimed.has(s.id) && s.hole === hole && now >= s.t && now < s.t + s.dur);
    if (!target) {
      sfx.tap();
      return;
    }
    setClaimed((prev) => new Set([...prev, target.id]));
    if (target.kind === 0) {
      sfx.punch();
      setScore((sc) => sc + 1);
      setFlash({ hole, text: "+1" });
    } else if (target.kind === 1) {
      sfx.coin();
      setScore((sc) => sc + 2);
      setFlash({ hole, text: "+2" });
    } else {
      sfx.miss();
      setScore((sc) => Math.max(0, sc - 2));
      setFlash({ hole, text: "-2", bad: true });
    }
    window.setTimeout(() => setFlash((f) => (f && f.hole === hole ? null : f)), 320);
  }

  const secsLeft = Math.max(0, ((WHACK.maxTicks - tick) * WHACK.tickMs) / 1000);

  return (
    <div className="arc-cabinet">
      <ArcadeHud title="ZIEL-JAGD" timer={`${secsLeft.toFixed(1)}s`} score={score} />
      <div className="arc-legend xs muted">
        <span className="row" style={{ gap: 4 }}>
          <PixelIcon name="bug" size={14} /> +1
        </span>
        <span className="row" style={{ gap: 4 }}>
          <PixelIcon name="coin" size={14} /> +2
        </span>
        <span className="row" style={{ gap: 4 }}>
          <PixelIcon name="bomb" size={14} /> −2
        </span>
      </div>
      <div className="whack-stage arc-screen">
        <div className="whack-grid">
          {Array.from({ length: WHACK.holes }, (_, hole) => {
            const active = running
              ? spawns.find((s) => !claimed.has(s.id) && s.hole === hole && tick >= s.t && tick < s.t + s.dur)
              : undefined;
            const cls = active
              ? active.kind === 0
                ? "active-good"
                : active.kind === 1
                  ? "active-gold"
                  : "active-bomb"
              : "";
            const icon: PixelIconName | null = active ? (active.kind === 0 ? "bug" : active.kind === 1 ? "coin" : "bomb") : null;
            const hitPop = flash && flash.hole === hole ? flash : null;
            return (
              <button
                key={hole}
                type="button"
                className={`whack-hole ${cls}`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  if (!running && !done.current) start();
                  else bonk(hole);
                }}
              >
                {icon && (
                  <span className={`whack-pop kind-${active!.kind}`}>
                    <PixelIcon name={icon} size={54} />
                  </span>
                )}
                {hitPop && <span className={`whack-float ${hitPop.bad ? "bad" : ""}`}>{hitPop.text}</span>}
              </button>
            );
          })}
        </div>
        {!running && !done.current && (
          <div className="game-overlay" onPointerDown={start}>
            <div className="row" style={{ gap: 8 }}>
              <PixelIcon name="hammer" size={20} /> Tippen zum Starten ({Math.round((WHACK.maxTicks * WHACK.tickMs) / 1000)}s)!
            </div>
          </div>
        )}
      </div>
    </div>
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
    <div className="arc-cabinet">
      <ArcadeHud
        title="2048 RETRO"
        extra={`MAX ${maxTile}`}
        timer={`+${xpNow} XP`}
        score={score}
      />
      <div
        className="g2048-board arc-screen"
        style={{ touchAction: "none" }}
        onPointerDown={(e) => (touchRef.current = { x: e.clientX, y: e.clientY })}
        onPointerUp={(e) => {
          const st = touchRef.current;
          touchRef.current = null;
          if (!st) return;
          const dx = e.clientX - st.x;
          const dy = e.clientY - st.y;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
          sfx.hop();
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
      <div className="row between wrap" style={{ alignItems: "center", gap: 12 }}>
        <ArcadeDpad
          onDir={(d) => {
            sfx.hop();
            move(d);
          }}
        />
        <button
          type="button"
          className="btn primary arc-ctrl row"
          style={{ gap: 6 }}
          disabled={xpNow === 0 || readyWait > 0}
          onClick={finish}
        >
          <PixelIcon name="finish" size={16} />
          {xpNow === 0
            ? "Mind. 32 für XP…"
            : readyWait > 0
              ? `Noch ${readyWait}s… (+${xpNow} XP)`
              : `+${xpNow} XP abgeben`}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Pet-Turm (Tower Stack)

const TOWER_COLORS = ["#ff7597", "#ff9f7f", "#f6c177", "#78e08f", "#7fd4e6", "#a5b4fc", "#c77dff"];

function TowerGame({
  seed: _seed,
  petImage,
  onDone,
}: {
  seed: string;
  petImage: string;
  onDone: (dropTicks: number[]) => void;
}) {
  const sprite = useMemo(() => spriteOnly(petImage), [petImage]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const petImgRef = useRef<HTMLImageElement | null>(null);
  const [running, setRunning] = useState(false);
  const [hud, setHud] = useState({ stacked: 0, perfects: 0, combo: 0, xp: 0 });
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const stateRef = useRef({
    stack: [{ x: TOWER.baseX, w: TOWER.baseW, color: "#6d5b97" }],
    dropTicks: [] as number[],
    combo: 0,
    perfects: 0,
    levelStartMs: 0,
    camY: 0,
    petHop: 0,
    debris: [] as { x: number; y: number; w: number; vy: number; color: string; alpha: number }[],
    popups: [] as { text: string; x: number; y: number; life: number; color: string }[],
    done: false,
  });

  useEffect(() => {
    const img = new Image();
    img.src = sprite;
    img.onload = () => (petImgRef.current = img);
  }, [sprite]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running]);

  const submitNow = (ticks: number[], delayMs = 0) => {
    const s = stateRef.current;
    s.done = true;
    setRunning(false);
    const totalTicks = ticks.reduce((a, b) => a + b, 0);
    const minNeeded = Math.max(2100, totalTicks * TOWER.tickMs * 0.78);
    const elapsed = Date.now() - (startedAt || Date.now());
    const wait = Math.max(delayMs, minNeeded - elapsed);
    window.setTimeout(() => onDone(ticks), Math.max(0, wait));
  };

  const drop = () => {
    const s = stateRef.current;
    if (s.done) return;
    if (!running) {
      s.levelStartMs = performance.now();
      setStartedAt(Date.now());
      setRunning(true);
      return;
    }
    const level = s.dropTicks.length;
    const prev = s.stack[s.stack.length - 1];
    const t = Math.max(1, Math.min(TOWER.maxTickPerLevel, Math.floor((performance.now() - s.levelStartMs) / TOWER.tickMs)));
    s.dropTicks.push(t);
    const res = towerDrop(prev.x, prev.w, level, t, s.combo);
    const color = TOWER_COLORS[level % TOWER_COLORS.length];
    const blockH = 22;
    const blockY = 300 - (level + 1) * blockH;

    if (!res.hit) {
      s.debris.push({ x: res.curX, y: blockY, w: prev.w, vy: 1, color, alpha: 1 });
      submitNow([...s.dropTicks], 450);
      return;
    }

    if (!res.perfect) {
      if (res.curX < prev.x) {
        s.debris.push({ x: res.curX, y: blockY, w: prev.x - res.curX, vy: 0.5, color, alpha: 1 });
      } else if (res.curX + prev.w > prev.x + prev.w) {
        const cutStart = prev.x + prev.w;
        s.debris.push({ x: cutStart, y: blockY, w: res.curX + prev.w - cutStart, vy: 0.5, color, alpha: 1 });
      }
    } else {
      s.perfects++;
      s.popups.push({
        text: res.combo >= 2 ? `PERFEKT x${res.combo}!` : "PERFEKT!",
        x: res.x + res.w / 2,
        y: blockY - 8,
        life: 40,
        color: "#f6c177",
      });
    }

    s.combo = res.combo;
    s.stack.push({ x: res.x, w: res.w, color });
    s.petHop = 1;
    s.levelStartMs = performance.now();
    const stacked = s.stack.length - 1;
    const xp = towerXp(stacked, s.perfects);
    setHud({ stacked, perfects: s.perfects, combo: s.combo, xp });

    if (s.dropTicks.length >= TOWER.maxLevels) {
      submitNow([...s.dropTicks], 350);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.code === "Enter" || e.code === "ArrowDown") {
        e.preventDefault();
        drop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  useEffect(() => {
    let raf = 0;
    const blockH = 22;
    const draw = () => {
      const cvs = canvasRef.current;
      if (cvs) {
        const ctx = cvs.getContext("2d");
        if (ctx) {
          const s = stateRef.current;
          ctx.imageSmoothingEnabled = false;
          const W = TOWER.width;
          const H = 360;

          // Hintergrund (Nachthimmel)
          const grad = ctx.createLinearGradient(0, 0, 0, H);
          grad.addColorStop(0, "#100c20");
          grad.addColorStop(1, "#1e1638");
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, W, H);

          // Sterne
          ctx.fillStyle = "rgba(255,255,255,0.35)";
          for (let i = 0; i < 22; i++) {
            const sx = (i * 53 + 17) % W;
            const sy = ((i * 71 + 11) % (H - 60)) + 8;
            ctx.fillRect(sx, sy, 2, 2);
          }

          // Sanfte Kamera nach oben
          const targetCam = Math.max(0, (s.stack.length - 6) * blockH);
          s.camY += (targetCam - s.camY) * 0.14;

          ctx.save();
          ctx.translate(0, s.camY);

          // Boden
          ctx.fillStyle = "#2d234a";
          ctx.fillRect(0, 322, W, 80);
          ctx.fillStyle = "#53447c";
          ctx.fillRect(0, 322, W, 3);

          // Gestapelte Bloecke
          s.stack.forEach((b, i) => {
            const by = 300 - i * blockH;
            ctx.fillStyle = b.color;
            ctx.fillRect(b.x, by, b.w, blockH - 2);
            ctx.fillStyle = "rgba(255,255,255,0.28)";
            ctx.fillRect(b.x, by, b.w, 3);
            ctx.fillStyle = "rgba(0,0,0,0.28)";
            ctx.fillRect(b.x, by + blockH - 5, b.w, 3);
          });

          // Pet jubelt auf dem obersten Block
          const top = s.stack[s.stack.length - 1];
          const topY = 300 - (s.stack.length - 1) * blockH;
          if (s.petHop > 0) s.petHop = Math.max(0, s.petHop - 0.08);
          const hopOffset = Math.sin(s.petHop * Math.PI) * 14;
          if (petImgRef.current) {
            const ps = 38;
            ctx.drawImage(petImgRef.current, top.x + top.w / 2 - ps / 2, topY - ps + 4 - hopOffset, ps, ps);
          }

          // Schwingender Block
          if (running && !s.done) {
            const level = s.dropTicks.length;
            const t = Math.max(1, Math.min(TOWER.maxTickPerLevel, Math.floor((performance.now() - s.levelStartMs) / TOWER.tickMs)));
            const mx = towerBlockX(level, t, top.w);
            const my = 300 - (level + 1) * blockH;
            const col = TOWER_COLORS[level % TOWER_COLORS.length];
            ctx.fillStyle = col;
            ctx.fillRect(mx, my, top.w, blockH - 2);
            ctx.fillStyle = "rgba(255,255,255,0.38)";
            ctx.fillRect(mx, my, top.w, 3);
            ctx.strokeStyle = "#fff";
            ctx.lineWidth = 1.5;
            ctx.strokeRect(mx + 0.5, my + 0.5, top.w - 1, blockH - 3);
          }

          // Herunterfallende Ueberhaenge
          s.debris = s.debris.filter((d) => d.alpha > 0.04);
          for (const d of s.debris) {
            d.vy += 0.35;
            d.y += d.vy;
            d.alpha *= 0.94;
            ctx.globalAlpha = d.alpha;
            ctx.fillStyle = d.color;
            ctx.fillRect(d.x, d.y, d.w, blockH - 2);
            ctx.globalAlpha = 1;
          }

          // Perfekt-Popups
          s.popups = s.popups.filter((p) => p.life > 0);
          for (const p of s.popups) {
            p.life--;
            p.y -= 0.7;
            ctx.globalAlpha = Math.min(1, p.life / 18);
            ctx.fillStyle = p.color;
            ctx.font = "bold 12px Silkscreen, monospace";
            ctx.textAlign = "center";
            ctx.fillText(p.text, p.x, p.y);
            ctx.globalAlpha = 1;
          }

          ctx.restore();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [running]);

  const readyWait = running ? Math.max(0, Math.ceil((2100 - (now - startedAt)) / 1000)) : 0;

  return (
    <div className="arc-cabinet">
      <ArcadeHud
        title="PET-TURM"
        extra={hud.perfects > 0 ? `★ ${hud.perfects}` : undefined}
        timer={`+${hud.xp} XP`}
        score={hud.stacked}
        scoreLabel="BLÖCKE"
      />
      <div
        className="canvas-stage arc-screen"
        style={{ maxWidth: 320 }}
        onPointerDown={(e) => {
          e.preventDefault();
          sfx.tap();
          drop();
        }}
      >
        <canvas ref={canvasRef} width={TOWER.width} height={360} className="retro-canvas" />
        {!running && !stateRef.current.done && (
          <div className="game-overlay">
            <div className="row" style={{ gap: 8 }}>
              <PixelIcon name="tower" size={20} /> Tippen oder Leertaste zum Starten!
            </div>
          </div>
        )}
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <button
          type="button"
          className="btn secondary arc-ctrl grow row"
          style={{ justifyContent: "center", gap: 6 }}
          onPointerDown={(e) => {
            e.preventDefault();
            sfx.tap();
            drop();
          }}
          disabled={stateRef.current.done}
        >
          <PixelIcon name="brick" size={16} /> BLOCK ABSETZEN
        </button>
        {hud.xp > 0 && running && (
          <button
            type="button"
            className="btn primary arc-ctrl row"
            style={{ gap: 6 }}
            disabled={readyWait > 0}
            onClick={() => submitNow([...stateRef.current.dropTicks])}
          >
            <PixelIcon name="finish" size={15} />
            {readyWait > 0 ? `Noch ${readyWait}s…` : `+${hud.xp} XP`}
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Pet-Tetris (10x18 Retro)

const TETRIS_COLORS = ["", "#5ce1e6", "#f6c177", "#c77dff", "#78e08f", "#ff7597", "#60a5fa", "#ff9f7f"];

function TetrisGame({
  seed,
  petImage,
  onDone,
}: {
  seed: string;
  petImage: string;
  onDone: (placements: TetrisPlacement[]) => void;
}) {
  const sprite = useMemo(() => spriteOnly(petImage), [petImage]);
  const bag = useMemo(() => tetrisBag(seed, TETRIS.maxPieces + 5), [seed]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nextCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [running, setRunning] = useState(false);
  const [hud, setHud] = useState({ lines: 0, placed: 0, score: 0, xp: 0, level: 1, nextPiece: bag[1] ?? 0 });
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const g = useRef({
    board: Array(TETRIS.cols * TETRIS.rows).fill(0) as number[],
    bagIdx: 0,
    piece: bag[0],
    rot: 0,
    x: 3,
    y: 0,
    lines: 0,
    score: 0,
    placements: [] as TetrisPlacement[],
    lastFallMs: 0,
    lockStartMs: 0,
    lockResets: 0,
    flashRows: [] as number[],
    flashUntil: 0,
    done: false,
  });

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running]);

  const finishGame = () => {
    const s = g.current;
    if (s.done) return;
    s.done = true;
    setRunning(false);
    const minNeeded = Math.max(TETRIS.minMs + 150, s.placements.length * 290);
    const elapsed = Date.now() - (startedAt || Date.now());
    const wait = Math.max(0, minNeeded - elapsed);
    window.setTimeout(() => onDone([...s.placements]), wait);
  };

  const ensureStarted = () => {
    if (!running && !g.current.done) {
      g.current.lastFallMs = performance.now();
      setStartedAt(Date.now());
      setRunning(true);
    }
  };

  const lockCurrent = () => {
    const s = g.current;
    if (s.done) return;
    // Sicherstellen, dass der Stein wirklich aufliegt
    const gy = tetrisGhostY(s.board, s.piece, s.rot, s.x, s.y);
    s.y = gy;
    s.placements.push({ rot: s.rot & 3, x: s.x, y: s.y });
    const res = tetrisLockAndClear(s.board, s.piece, s.rot, s.x, s.y);
    s.board = res.board;
    if (res.cleared > 0) {
      s.flashRows = res.clearedRows;
      s.flashUntil = performance.now() + 140;
    }
    const linePts = [0, 100, 300, 500, 800];
    s.lines += res.cleared;
    s.score += (linePts[res.cleared] ?? 800) + 10;

    s.bagIdx++;
    const xp = tetrisXp(s.lines, s.placements.length);
    const elapsedSec = startedAt ? Math.max(0, (Date.now() - startedAt) / 1000) : 0;
    const level = 1 + Math.floor(s.lines / 2) + Math.floor(s.placements.length / 8) + Math.floor(elapsedSec / 25);
    setHud({
      lines: s.lines,
      placed: s.placements.length,
      score: s.score,
      xp,
      level,
      nextPiece: bag[s.bagIdx + 1] ?? 0,
    });

    if (s.placements.length >= TETRIS.maxPieces) {
      finishGame();
      return;
    }

    s.piece = bag[s.bagIdx];
    s.rot = 0;
    s.x = 3;
    s.y = 0;
    s.lockStartMs = 0;
    s.lockResets = 0;
    s.lastFallMs = performance.now();

    if (tetrisCollides(s.board, s.piece, 0, 3, 0)) {
      finishGame();
    }
  };

  const tryMove = (dx: number, dy: number) => {
    ensureStarted();
    const s = g.current;
    if (s.done) return false;
    if (!tetrisCollides(s.board, s.piece, s.rot, s.x + dx, s.y + dy)) {
      s.x += dx;
      s.y += dy;
      if (dy > 0) s.lastFallMs = performance.now();
      if (dx !== 0 && s.lockStartMs > 0 && s.lockResets < 6) {
        s.lockStartMs = performance.now();
        s.lockResets++;
      }
      return true;
    }
    return false;
  };

  const tryRotate = (dir: 1 | 3 = 1) => {
    ensureStarted();
    const s = g.current;
    if (s.done) return;
    const nr = (s.rot + dir) & 3;
    for (const kx of TETRIS_KICKS) {
      if (!tetrisCollides(s.board, s.piece, nr, s.x + kx, s.y)) {
        s.rot = nr;
        s.x += kx;
        if (s.lockStartMs > 0 && s.lockResets < 6) {
          s.lockStartMs = performance.now();
          s.lockResets++;
        }
        return;
      }
    }
  };

  const hardDrop = () => {
    ensureStarted();
    const s = g.current;
    if (s.done) return;
    s.y = tetrisGhostY(s.board, s.piece, s.rot, s.x, s.y);
    lockCurrent();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA") {
        e.preventDefault();
        tryMove(-1, 0);
      } else if (e.code === "ArrowRight" || e.code === "KeyD") {
        e.preventDefault();
        tryMove(1, 0);
      } else if (e.code === "ArrowDown" || e.code === "KeyS") {
        e.preventDefault();
        tryMove(0, 1);
      } else if (e.code === "ArrowUp" || e.code === "KeyW" || e.code === "KeyX") {
        e.preventDefault();
        tryRotate(1);
      } else if (e.code === "KeyZ") {
        e.preventDefault();
        tryRotate(3);
      } else if (e.code === "Space") {
        e.preventDefault();
        hardDrop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  // Vorschau fuer naechsten Stein zeichnen
  useEffect(() => {
    const cvs = nextCanvasRef.current;
    if (!cvs) return;
    const ctx = cvs.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, cvs.width, cvs.height);
    const cells = TETRIS_SHAPES[hud.nextPiece]?.[0] ?? [];
    const col = TETRIS_COLORS[hud.nextPiece + 1];
    const cs = 16;
    for (const [dx, dy] of cells) {
      const px = 8 + dx * cs;
      const py = 14 + dy * cs;
      ctx.fillStyle = col;
      ctx.fillRect(px + 1, py + 1, cs - 2, cs - 2);
      ctx.fillStyle = "rgba(255,255,255,0.32)";
      ctx.fillRect(px + 1, py + 1, cs - 2, 3);
    }
  }, [hud.nextPiece]);

  // Haupt-Loop (Gravitation + Zeichnen)
  useEffect(() => {
    let raf = 0;
    const CS = 24;
    const drawCell = (ctx: CanvasRenderingContext2D, cx: number, cy: number, color: string) => {
      const px = cx * CS;
      const py = cy * CS;
      ctx.fillStyle = color;
      ctx.fillRect(px + 1, py + 1, CS - 2, CS - 2);
      ctx.fillStyle = "rgba(255,255,255,0.32)";
      ctx.fillRect(px + 1, py + 1, CS - 2, 4);
      ctx.fillStyle = "rgba(0,0,0,0.28)";
      ctx.fillRect(px + 1, py + CS - 5, CS - 2, 4);
    };

    const loop = () => {
      const s = g.current;
      const tNow = performance.now();

      if (running && !s.done) {
        const elapsedSec = startedAt ? Math.max(0, (Date.now() - startedAt) / 1000) : 0;
        const level = 1 + Math.floor(s.lines / 2) + Math.floor(s.placements.length / 8) + Math.floor(elapsedSec / 25);
        const fallMs = Math.max(95, Math.round(620 * Math.pow(0.83, level - 1)));
        const onFloor = tetrisCollides(s.board, s.piece, s.rot, s.x, s.y + 1);
        if (onFloor) {
          if (s.lockStartMs === 0) s.lockStartMs = tNow;
          else if (tNow - s.lockStartMs >= Math.max(240, 380 - (level - 1) * 14)) lockCurrent();
        } else {
          s.lockStartMs = 0;
          if (tNow - s.lastFallMs >= fallMs) {
            s.y++;
            s.lastFallMs = tNow;
          }
        }
      }

      const cvs = canvasRef.current;
      if (cvs) {
        const ctx = cvs.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#100c20";
          ctx.fillRect(0, 0, TETRIS.cols * CS, TETRIS.rows * CS);

          // Dezentes Gitter
          ctx.strokeStyle = "rgba(255,255,255,0.05)";
          ctx.lineWidth = 1;
          for (let c = 1; c < TETRIS.cols; c++) {
            ctx.beginPath();
            ctx.moveTo(c * CS, 0);
            ctx.lineTo(c * CS, TETRIS.rows * CS);
            ctx.stroke();
          }
          for (let r = 1; r < TETRIS.rows; r++) {
            ctx.beginPath();
            ctx.moveTo(0, r * CS);
            ctx.lineTo(TETRIS.cols * CS, r * CS);
            ctx.stroke();
          }

          // Feste Bloecke
          for (let row = 0; row < TETRIS.rows; row++) {
            for (let col = 0; col < TETRIS.cols; col++) {
              const v = s.board[row * TETRIS.cols + col];
              if (v > 0) drawCell(ctx, col, row, TETRIS_COLORS[v]);
            }
          }

          // Linien-Flash
          if (tNow < s.flashUntil) {
            ctx.fillStyle = "rgba(255,255,255,0.45)";
            for (const row of s.flashRows) ctx.fillRect(0, row * CS, TETRIS.cols * CS, CS);
          }

          // Ghost-Piece + Aktueller Stein
          if (!s.done) {
            const gy = tetrisGhostY(s.board, s.piece, s.rot, s.x, s.y);
            const cells = TETRIS_SHAPES[s.piece][s.rot & 3];
            const col = TETRIS_COLORS[s.piece + 1];
            ctx.strokeStyle = col;
            ctx.globalAlpha = 0.4;
            ctx.lineWidth = 2;
            for (const [dx, dy] of cells) {
              ctx.strokeRect((s.x + dx) * CS + 3, (gy + dy) * CS + 3, CS - 6, CS - 6);
            }
            ctx.globalAlpha = 1;
            for (const [dx, dy] of cells) {
              drawCell(ctx, s.x + dx, s.y + dy, col);
            }
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const minNeededMs = Math.max(TETRIS.minMs, hud.placed * 290);
  const readyWait = running ? Math.max(0, Math.ceil((minNeededMs - (now - startedAt)) / 1000)) : 0;
  const elapsedSec = running && startedAt ? Math.max(0, (now - startedAt) / 1000) : 0;
  const liveLevel = 1 + Math.floor(hud.lines / 2) + Math.floor(hud.placed / 8) + Math.floor(elapsedSec / 25);
  const liveFallMs = Math.max(95, Math.round(620 * Math.pow(0.83, liveLevel - 1)));
  const tempoMult = (620 / liveFallMs).toFixed(1);

  return (
    <div className="arc-cabinet arc-cabinet-wide">
      <ArcadeHud
        title="PET-TETRIS"
        extra={`LV.${liveLevel} · ${tempoMult}×`}
        timer={`+${hud.xp} XP`}
        score={hud.lines}
        scoreLabel="REIHEN"
      />
      <div className="tetris-wrap">
        <div className="canvas-stage arc-screen" style={{ width: 244 }} onPointerDown={ensureStarted}>
          <canvas ref={canvasRef} width={240} height={432} className="retro-canvas" />
          {!running && !g.current.done && (
            <div className="game-overlay">
              <div className="row" style={{ gap: 8 }}>
                <PixelIcon name="brick" size={20} /> Tippen oder Pfeiltaste zum Starten!
              </div>
            </div>
          )}
        </div>
        <div className="tetris-side">
          <div className="tetris-panel">
            <div className="xs muted pixel-font" style={{ fontSize: "0.55rem" }}>NÄCHSTER</div>
            <canvas ref={nextCanvasRef} width={80} height={64} />
          </div>
          <div className="tetris-panel">
            <img src={sprite} className="pixel" alt="" style={{ width: 54, height: 54, objectFit: "contain" }} />
            <div className="xs muted">
              Level {liveLevel} · {tempoMult}×
            </div>
            <strong>+{hud.xp} XP</strong>
          </div>
          <div className="tetris-panel xs">
            <div>
              Reihen: <strong>{hud.lines}</strong>
            </div>
            <div>
              Steine: <strong>{hud.placed}</strong>
            </div>
          </div>
          <button
            type="button"
            className="btn primary small arc-ctrl row"
            style={{ justifyContent: "center", gap: 5 }}
            disabled={hud.xp === 0 || readyWait > 0 || g.current.done}
            onClick={finishGame}
          >
            {hud.xp > 0 && readyWait === 0 && <PixelIcon name="finish" size={14} />}
            {hud.xp === 0
              ? "Reihen räumen…"
              : readyWait > 0
                ? `${readyWait}s…`
                : `+${hud.xp} XP`}
          </button>
        </div>
      </div>
      <div className="tetris-controls">
        <button
          type="button"
          className="btn secondary arc-ctrl"
          aria-label="Links"
          onPointerDown={(e) => {
            e.preventDefault();
            sfx.tap();
            tryMove(-1, 0);
          }}
        >
          <PixelIcon name="arrowLeft" size={18} />
        </button>
        <button
          type="button"
          className="btn secondary arc-ctrl row"
          style={{ justifyContent: "center", gap: 4 }}
          onPointerDown={(e) => {
            e.preventDefault();
            sfx.rotate();
            tryRotate(1);
          }}
        >
          <PixelIcon name="rotate" size={16} /> DREHEN
        </button>
        <button
          type="button"
          className="btn secondary arc-ctrl"
          aria-label="Rechts"
          onPointerDown={(e) => {
            e.preventDefault();
            sfx.tap();
            tryMove(1, 0);
          }}
        >
          <PixelIcon name="arrowRight" size={18} />
        </button>
        <button
          type="button"
          className="btn secondary arc-ctrl"
          aria-label="Runter"
          onPointerDown={(e) => {
            e.preventDefault();
            sfx.tap();
            tryMove(0, 1);
          }}
        >
          <PixelIcon name="arrowDown" size={18} />
        </button>
        <button
          type="button"
          className="btn primary arc-ctrl row"
          style={{ justifyContent: "center", gap: 4 }}
          onPointerDown={(e) => {
            e.preventDefault();
            sfx.chop();
            hardDrop();
          }}
        >
          <PixelIcon name="dropDown" size={16} /> FALL
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Pet-Breakout (Brick Breaker)

const BRICK_ROW_COLORS = ["#ff7597", "#ff9f7f", "#f6c177", "#78e08f", "#7fd4e6"];

function BreakoutGame({
  seed,
  petImage,
  onDone,
}: {
  seed: string;
  petImage: string;
  onDone: (answer: { moves: [number, number][]; endTick: number }) => void;
}) {
  const sprite = useMemo(() => spriteOnly(petImage), [petImage]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const petImgRef = useRef<HTMLImageElement | null>(null);
  const [running, setRunning] = useState(false);
  const [hud, setHud] = useState({ broken: 0, score: 0, lives: BREAKOUT.lives, xp: 0 });
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const simRef = useRef(breakoutInit(seed));
  const targetXRef = useRef(simRef.current.paddleX);
  const lastLoggedX = useRef(Math.round(simRef.current.paddleX));
  const movesRef = useRef<[number, number][]>([]);
  const keysRef = useRef({ left: false, right: false });
  const startMsRef = useRef(0);
  const submittedRef = useRef(false);
  const fxRef = useRef({
    trail: [] as { x: number; y: number }[],
    particles: [] as { x: number; y: number; vx: number; vy: number; color: string; life: number }[],
  });

  useEffect(() => {
    const img = new Image();
    img.src = sprite;
    img.onload = () => (petImgRef.current = img);
  }, [sprite]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running]);

  const finishGame = () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setRunning(false);
    const s = simRef.current;
    const minNeeded = Math.max(2600, s.tick * BREAKOUT.tickMs * 0.78);
    const elapsed = Date.now() - (startedAt || Date.now());
    const wait = Math.max(0, minNeeded - elapsed);
    const payload = { moves: [...movesRef.current], endTick: s.tick };
    window.setTimeout(() => onDone(payload), wait);
  };

  const startIfNeeded = () => {
    if (!running && !submittedRef.current) {
      startMsRef.current = performance.now();
      setStartedAt(Date.now());
      setRunning(true);
    }
  };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA") {
        e.preventDefault();
        keysRef.current.left = true;
        startIfNeeded();
      } else if (e.code === "ArrowRight" || e.code === "KeyD") {
        e.preventDefault();
        keysRef.current.right = true;
        startIfNeeded();
      } else if (e.code === "Space") {
        e.preventDefault();
        startIfNeeded();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA") keysRef.current.left = false;
      if (e.code === "ArrowRight" || e.code === "KeyD") keysRef.current.right = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const setPointerTarget = (clientX: number) => {
    const cvs = canvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const lx = ((clientX - rect.left) / rect.width) * BREAKOUT.w;
    targetXRef.current = Math.max(0, Math.min(BREAKOUT.w - BREAKOUT.paddleW, lx - BREAKOUT.paddleW / 2));
  };

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const s = simRef.current;
      if (running && !submittedRef.current) {
        const wantedTick = Math.min(BREAKOUT.maxTicks, Math.floor((performance.now() - startMsRef.current) / BREAKOUT.tickMs));
        while (s.tick < wantedTick && !s.done) {
          if (keysRef.current.left) targetXRef.current = Math.max(0, targetXRef.current - BREAKOUT.paddleSpeed);
          if (keysRef.current.right)
            targetXRef.current = Math.min(BREAKOUT.w - BREAKOUT.paddleW, targetXRef.current + BREAKOUT.paddleSpeed);
          const rx = Math.round(targetXRef.current);
          if (rx !== lastLoggedX.current) {
            movesRef.current.push([s.tick, rx]);
            lastLoggedX.current = rx;
          }
          breakoutStep(s, lastLoggedX.current);
          if (s.lastHit) {
            const col = s.lastHit.bonus ? "#fde047" : BRICK_ROW_COLORS[s.lastHit.row % BRICK_ROW_COLORS.length];
            for (let i = 0; i < 8; i++) {
              const a = (Math.PI * 2 * i) / 8;
              fxRef.current.particles.push({
                x: s.lastHit.x,
                y: s.lastHit.y,
                vx: Math.cos(a) * (1.5 + (i % 3) * 0.7),
                vy: Math.sin(a) * (1.5 + (i % 2) * 0.8),
                color: col,
                life: 18,
              });
            }
          }
          fxRef.current.trail.push({ x: s.ballX, y: s.ballY });
          if (fxRef.current.trail.length > 6) fxRef.current.trail.shift();
        }
        setHud({ broken: s.broken, score: s.score, lives: s.lives, xp: breakoutXp(s.score, s.won) });
        if (s.done) finishGame();
      }

      const cvs = canvasRef.current;
      if (cvs) {
        const ctx = cvs.getContext("2d");
        if (ctx) {
          ctx.imageSmoothingEnabled = false;
          ctx.fillStyle = "#100c20";
          ctx.fillRect(0, 0, BREAKOUT.w, BREAKOUT.h);

          // Steine
          for (const b of s.bricks) {
            if (b.hp <= 0) continue;
            const col = BRICK_ROW_COLORS[b.row % BRICK_ROW_COLORS.length];
            ctx.fillStyle = col;
            ctx.fillRect(b.x, b.y, BREAKOUT.brickW, BREAKOUT.brickH);
            ctx.fillStyle = "rgba(255,255,255,0.32)";
            ctx.fillRect(b.x, b.y, BREAKOUT.brickW, 3);
            ctx.fillStyle = "rgba(0,0,0,0.28)";
            ctx.fillRect(b.x, b.y + BREAKOUT.brickH - 3, BREAKOUT.brickW, 3);
            if (b.maxHp === 2 && b.hp === 2) {
              ctx.strokeStyle = "#fff";
              ctx.lineWidth = 1.5;
              ctx.strokeRect(b.x + 1, b.y + 1, BREAKOUT.brickW - 2, BREAKOUT.brickH - 2);
            }
            if (b.bonus) {
              ctx.fillStyle = "#100c20";
              ctx.font = "bold 11px monospace";
              ctx.textAlign = "center";
              ctx.fillText("★", b.x + BREAKOUT.brickW / 2, b.y + 13);
            }
          }

          // Partikel
          fxRef.current.particles = fxRef.current.particles.filter((p) => p.life > 0);
          for (const p of fxRef.current.particles) {
            p.x += p.vx;
            p.y += p.vy;
            p.life--;
            ctx.globalAlpha = p.life / 18;
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
            ctx.globalAlpha = 1;
          }

          // Ball-Spur + Ball
          fxRef.current.trail.forEach((pt, i) => {
            ctx.globalAlpha = ((i + 1) / fxRef.current.trail.length) * 0.35;
            ctx.fillStyle = "#f6c177";
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, BREAKOUT.ballR - 1, 0, Math.PI * 2);
            ctx.fill();
          });
          ctx.globalAlpha = 1;
          ctx.fillStyle = "#fff7d6";
          ctx.beginPath();
          ctx.arc(s.ballX, s.ballY, BREAKOUT.ballR, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#f6c177";
          ctx.lineWidth = 2;
          ctx.stroke();

          // Paddle + Pet
          ctx.fillStyle = "#7fd4e6";
          ctx.fillRect(s.paddleX, BREAKOUT.paddleY, BREAKOUT.paddleW, BREAKOUT.paddleH);
          ctx.fillStyle = "#fff";
          ctx.fillRect(s.paddleX + 4, BREAKOUT.paddleY + 2, BREAKOUT.paddleW - 8, 3);
          if (petImgRef.current) {
            ctx.drawImage(petImgRef.current, s.paddleX + BREAKOUT.paddleW / 2 - 14, BREAKOUT.paddleY + 8, 28, 28);
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const readyWait = running ? Math.max(0, Math.ceil((2600 - (now - startedAt)) / 1000)) : 0;

  return (
    <div className="arc-cabinet">
      <ArcadeHud
        title="PET-BREAKOUT"
        lives={hud.lives}
        maxLives={3}
        timer={`+${hud.xp} XP`}
        score={`${hud.broken}/40`}
        scoreLabel="STEINE"
      />
      <div
        className="canvas-stage arc-screen"
        style={{ maxWidth: 340, touchAction: "none" }}
        onPointerDown={(e) => {
          setPointerTarget(e.clientX);
          startIfNeeded();
        }}
        onPointerMove={(e) => {
          if (running || e.buttons > 0) setPointerTarget(e.clientX);
        }}
      >
        <canvas ref={canvasRef} width={BREAKOUT.w} height={BREAKOUT.h} className="retro-canvas" />
        {!running && !submittedRef.current && (
          <div className="game-overlay">
            <div className="row" style={{ gap: 8 }}>
              <PixelIcon name="paddle" size={20} /> Tippen oder Pfeiltaste zum Starten!
            </div>
          </div>
        )}
      </div>
      <div className="xs muted" style={{ textAlign: "center" }}>
        Maus / Finger ziehen oder ←/→ · ★-Steine bringen doppelte Punkte
      </div>
      {hud.xp > 0 && running && (
        <div className="row" style={{ justifyContent: "center" }}>
          <button
            type="button"
            className="btn primary arc-ctrl row"
            style={{ gap: 6 }}
            disabled={readyWait > 0}
            onClick={finishGame}
          >
            <PixelIcon name="finish" size={16} />
            {readyWait > 0 ? `Noch ${readyWait}s…` : `Mit +${hud.xp} XP abgeben`}
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Space-Pet (Pixel Invaders)

const ALIEN_PIXELS: string[][] = [
  ["..X..X..", ".XXXXXX.", "XX.XX.XX", "XXXXXXXX", ".X.XX.X."],
  ["X..XX..X", ".XXXXXX.", "XX.XX.XX", "XXXXXXXX", "X..XX..X"],
  ["..XXXX..", ".XXXXXX.", "XX.XX.XX", ".XXXXXX.", "X.X..X.X"],
];

function SpaceGame({
  seed,
  petImage,
  onDone,
}: {
  seed: string;
  petImage: string;
  onDone: (answer: { moves: [number, number][]; endTick: number }) => void;
}) {
  const sprite = useMemo(() => spriteOnly(petImage), [petImage]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const petImgRef = useRef<HTMLImageElement | null>(null);
  const [running, setRunning] = useState(false);
  const [hud, setHud] = useState({ kills: 0, ufos: 0, wave: 1, lives: SPACE.lives, xp: 0 });
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const simRef = useRef(spaceInit(seed));
  const targetXRef = useRef(simRef.current.shipX);
  const lastLoggedX = useRef(Math.round(simRef.current.shipX));
  const movesRef = useRef<[number, number][]>([]);
  const keysRef = useRef({ left: false, right: false });
  const startMsRef = useRef(0);
  const submittedRef = useRef(false);
  const explosionsRef = useRef<{ x: number; y: number; vx: number; vy: number; color: string; life: number }[]>([]);

  useEffect(() => {
    const img = new Image();
    img.src = sprite;
    img.onload = () => (petImgRef.current = img);
  }, [sprite]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running]);

  const finishGame = () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setRunning(false);
    const s = simRef.current;
    const minNeeded = Math.max(2600, s.tick * SPACE.tickMs * 0.78);
    const elapsed = Date.now() - (startedAt || Date.now());
    const wait = Math.max(0, minNeeded - elapsed);
    const payload = { moves: [...movesRef.current], endTick: s.tick };
    window.setTimeout(() => onDone(payload), wait);
  };

  const startIfNeeded = () => {
    if (!running && !submittedRef.current) {
      startMsRef.current = performance.now();
      setStartedAt(Date.now());
      setRunning(true);
    }
  };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA") {
        e.preventDefault();
        keysRef.current.left = true;
        startIfNeeded();
      } else if (e.code === "ArrowRight" || e.code === "KeyD") {
        e.preventDefault();
        keysRef.current.right = true;
        startIfNeeded();
      } else if (e.code === "Space") {
        e.preventDefault();
        startIfNeeded();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA") keysRef.current.left = false;
      if (e.code === "ArrowRight" || e.code === "KeyD") keysRef.current.right = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const setPointerTarget = (clientX: number) => {
    const cvs = canvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const lx = ((clientX - rect.left) / rect.width) * SPACE.w;
    targetXRef.current = Math.max(8, Math.min(SPACE.w - SPACE.shipW - 8, lx - SPACE.shipW / 2));
  };

  useEffect(() => {
    let raf = 0;
    const alienCols = ["#ff7597", "#c77dff", "#78e08f"];
    const loop = () => {
      const s = simRef.current;
      if (running && !submittedRef.current) {
        const wantedTick = Math.min(SPACE.maxTicks, Math.floor((performance.now() - startMsRef.current) / SPACE.tickMs));
        while (s.tick < wantedTick && !s.done) {
          if (keysRef.current.left) targetXRef.current = Math.max(8, targetXRef.current - SPACE.shipSpeed);
          if (keysRef.current.right)
            targetXRef.current = Math.min(SPACE.w - SPACE.shipW - 8, targetXRef.current + SPACE.shipSpeed);
          const rx = Math.round(targetXRef.current);
          if (rx !== lastLoggedX.current) {
            movesRef.current.push([s.tick, rx]);
            lastLoggedX.current = rx;
          }
          spaceStep(s, lastLoggedX.current);
          for (const ev of s.hitEvents) {
            for (let i = 0; i < 8; i++) {
              const a = (Math.PI * 2 * i) / 8;
              explosionsRef.current.push({
                x: ev.x,
                y: ev.y,
                vx: Math.cos(a) * (1.6 + (i % 3) * 0.6),
                vy: Math.sin(a) * (1.6 + (i % 2) * 0.6),
                color: ev.color,
                life: 16,
              });
            }
          }
        }
        setHud({ kills: s.kills, ufos: s.ufos, wave: s.wave, lives: s.lives, xp: spaceXp(s.kills, s.ufos) });
        if (s.done) finishGame();
      }

      const cvs = canvasRef.current;
      if (cvs) {
        const ctx = cvs.getContext("2d");
        if (ctx) {
          ctx.imageSmoothingEnabled = false;
          ctx.fillStyle = "#0b0818";
          ctx.fillRect(0, 0, SPACE.w, SPACE.h);

          // Sternenhimmel
          for (let i = 0; i < 32; i++) {
            const sx = (i * 47 + 13) % SPACE.w;
            const sy = ((i * 67 + Math.floor(s.tick * 0.6)) % SPACE.h);
            ctx.fillStyle = i % 3 === 0 ? "rgba(127,212,230,0.45)" : "rgba(255,255,255,0.28)";
            ctx.fillRect(sx, sy, 2, 2);
          }

          // Bonus-UFO
          if (s.ufo) {
            ctx.fillStyle = "#f6c177";
            ctx.fillRect(s.ufo.x - 14, s.ufo.y - 4, 28, 8);
            ctx.fillStyle = "#7fd4e6";
            ctx.fillRect(s.ufo.x - 7, s.ufo.y - 9, 14, 5);
            ctx.fillStyle = "#ff7597";
            ctx.fillRect(s.ufo.x - 10, s.ufo.y - 1, 4, 2);
            ctx.fillRect(s.ufo.x - 2, s.ufo.y - 1, 4, 2);
            ctx.fillRect(s.ufo.x + 6, s.ufo.y - 1, 4, 2);
          }

          // Aliens (Pixel-Art-Invaders)
          const wobble = Math.floor(s.tick / 18) % 2;
          for (const a of s.aliens) {
            if (a.hp <= 0) continue;
            const pat = ALIEN_PIXELS[a.kind % ALIEN_PIXELS.length];
            ctx.fillStyle = a.hp >= 2 ? "#f6c177" : alienCols[a.kind % alienCols.length];
            const pxW = 3.2;
            const pxH = 3.2;
            pat.forEach((rowStr, r) => {
              for (let c = 0; c < rowStr.length; c++) {
                if (rowStr[c] === "X") {
                  const dy = r === 4 && wobble === 1 ? -1.5 : 0;
                  ctx.fillRect(a.x + 1 + c * pxW, a.y + 2 + r * pxH + dy, pxW, pxH);
                }
              }
            });
          }

          // Schuesse
          for (const b of s.bullets) {
            if (!b.enemy) {
              ctx.fillStyle = "#7fd4e6";
              ctx.fillRect(b.x - 2, b.y - 6, 4, 12);
              ctx.fillStyle = "#fff";
              ctx.fillRect(b.x - 1, b.y - 4, 2, 6);
            } else {
              ctx.fillStyle = "#ff7597";
              ctx.fillRect(b.x - 2.5, b.y - 5, 5, 10);
              ctx.fillStyle = "#fde047";
              ctx.fillRect(b.x - 1, b.y - 3, 2, 6);
            }
          }

          // Explosionen
          explosionsRef.current = explosionsRef.current.filter((p) => p.life > 0);
          for (const p of explosionsRef.current) {
            p.x += p.vx;
            p.y += p.vy;
            p.life--;
            ctx.globalAlpha = p.life / 16;
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
            ctx.globalAlpha = 1;
          }

          // Pet-Raumschiff
          const blink = s.invuln > 0 && Math.floor(s.invuln / 4) % 2 === 0;
          if (!blink) {
            const sx = s.shipX;
            const sy = SPACE.shipY;
            // Fluegel & Kanone
            ctx.fillStyle = "#7fd4e6";
            ctx.fillRect(sx + SPACE.shipW / 2 - 2, sy - 6, 4, 8);
            ctx.fillStyle = "#a5b4fc";
            ctx.fillRect(sx, sy + 12, SPACE.shipW, 10);
            ctx.fillStyle = "#f6c177";
            ctx.fillRect(sx + 5, sy + 22, 6, 4);
            ctx.fillRect(sx + SPACE.shipW - 11, sy + 22, 6, 4);
            if (petImgRef.current) {
              ctx.drawImage(petImgRef.current, sx + 2, sy - 4, SPACE.shipW - 4, SPACE.shipW - 4);
            }
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const readyWait = running ? Math.max(0, Math.ceil((2600 - (now - startedAt)) / 1000)) : 0;

  return (
    <div className="arc-cabinet">
      <ArcadeHud
        title="SPACE-PET"
        extra={`WELLE ${hud.wave}`}
        lives={hud.lives}
        maxLives={3}
        timer={`+${hud.xp} XP`}
        score={hud.kills}
        scoreLabel="HITS"
      />
      <div
        className="canvas-stage arc-screen"
        style={{ maxWidth: 340, touchAction: "none" }}
        onPointerDown={(e) => {
          setPointerTarget(e.clientX);
          startIfNeeded();
        }}
        onPointerMove={(e) => {
          if (running || e.buttons > 0) setPointerTarget(e.clientX);
        }}
      >
        <canvas ref={canvasRef} width={SPACE.w} height={SPACE.h} className="retro-canvas" />
        {!running && !submittedRef.current && (
          <div className="game-overlay">
            <div className="row" style={{ gap: 8 }}>
              <PixelIcon name="rocket" size={20} /> Tippen oder Pfeiltaste zum Abheben!
            </div>
          </div>
        )}
      </div>
      <div className="xs muted" style={{ textAlign: "center" }}>
        Maus / Finger ziehen oder ←/→ · Auto-Laser · +3 XP pro UFO
      </div>
      {hud.xp > 0 && running && (
        <div className="row" style={{ justifyContent: "center" }}>
          <button
            type="button"
            className="btn primary arc-ctrl row"
            style={{ gap: 6 }}
            disabled={readyWait > 0}
            onClick={finishGame}
          >
            <PixelIcon name="finish" size={16} />
            {readyWait > 0 ? `Noch ${readyWait}s…` : `Mit +${hud.xp} XP abgeben`}
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Minen-Suche (8x8 Minesweeper)

function MinesGame({ seed, onDone }: { seed: string; onDone: (clicks: number[]) => void }) {
  const [mines, setMines] = useState<boolean[] | null>(null);
  const [adj, setAdj] = useState<number[] | null>(null);
  const [revealed, setRevealed] = useState<boolean[]>(() => Array(MINES.n * MINES.n).fill(false));
  const [flagged, setFlagged] = useState<boolean[]>(() => Array(MINES.n * MINES.n).fill(false));
  const [flagMode, setFlagMode] = useState(false);
  const [clicks, setClicks] = useState<number[]>([]);
  const [status, setStatus] = useState<"play" | "won" | "boom">("play");
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const submitted = useRef(false);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const safeRevealed = useMemo(
    () => revealed.reduce((acc, r, i) => acc + (r && !(mines && mines[i]) ? 1 : 0), 0),
    [revealed, mines],
  );
  const flagCount = useMemo(() => flagged.filter(Boolean).length, [flagged]);
  const xpNow = minesXp(safeRevealed, status === "won");
  const minNeeded = Math.max(MINES.minMs, clicks.length * 230);
  const readyWait = Math.max(0, Math.ceil((minNeeded - (now - startedAt)) / 1000));

  const submitClicks = (cls: number[], delay = 0) => {
    if (submitted.current) return;
    submitted.current = true;
    const wait = Math.max(delay, Math.max(MINES.minMs + 150, cls.length * 240) - (Date.now() - startedAt));
    window.setTimeout(() => onDone(cls), Math.max(0, wait));
  };

  const toggleFlag = (idx: number) => {
    if (status !== "play" || revealed[idx]) return;
    setFlagged((prev) => prev.map((f, i) => (i === idx ? !f : f)));
  };

  const openCell = (idx: number) => {
    if (status !== "play" || revealed[idx]) return;
    if (flagMode) {
      toggleFlag(idx);
      return;
    }
    if (flagged[idx]) return;

    let m = mines;
    let a = adj;
    if (!m || !a) {
      m = minesLayout(seed, idx);
      a = minesAdjacent(m);
      setMines(m);
      setAdj(a);
    }

    const nextRev = [...revealed];
    const step = minesReveal(m, a, nextRev, idx);
    const nextClicks = [...clicks, idx];
    setRevealed(nextRev);
    setClicks(nextClicks);

    if (step.hitMine) {
      sfx.miss();
      setStatus("boom");
      submitClicks(nextClicks, 950);
      return;
    }
    sfx.tap();
    const totalSafe = nextRev.reduce((acc, r, i) => acc + (r && !m![i] ? 1 : 0), 0);
    if (totalSafe >= MINES.safe) {
      sfx.win();
      setStatus("won");
      submitClicks(nextClicks, 500);
    }
  };

  return (
    <div className="arc-cabinet">
      <ArcadeHud
        title="MINEN-SUCHE"
        extra={`${Math.max(0, MINES.count - flagCount)} BOMBEN`}
        timer={`+${xpNow} XP`}
        score={`${safeRevealed}/${MINES.safe}`}
        scoreLabel="FREI"
      />
      <div className="row wrap" style={{ gap: 8 }}>
        <button
          type="button"
          className={`btn small arc-ctrl row ${!flagMode ? "primary" : "ghost"}`}
          style={{ gap: 5 }}
          onClick={() => {
            sfx.tap();
            setFlagMode(false);
          }}
        >
          <PixelIcon name="pickaxe" size={14} /> AUFDECKEN
        </button>
        <button
          type="button"
          className={`btn small arc-ctrl row ${flagMode ? "primary" : "ghost"}`}
          style={{ gap: 5 }}
          onClick={() => {
            sfx.tap();
            setFlagMode(true);
          }}
        >
          <PixelIcon name="flag" size={14} /> FLAGGE
        </button>
        {status === "play" && xpNow > 0 && (
          <button
            type="button"
            className="btn secondary small arc-ctrl row"
            style={{ gap: 5 }}
            disabled={readyWait > 0}
            onClick={() => submitClicks(clicks)}
          >
            <PixelIcon name="finish" size={14} />
            {readyWait > 0 ? `${readyWait}s…` : `+${xpNow} XP`}
          </button>
        )}
      </div>
      <div className="mines-grid arc-screen">
        {Array.from({ length: MINES.n * MINES.n }, (_, i) => {
          const isMine = mines ? mines[i] : false;
          const isOpen = revealed[i] || (status === "boom" && isMine);
          const isFlag = !isOpen && flagged[i];
          const num = adj ? adj[i] : 0;
          const boomHit = status === "boom" && isMine && revealed[i];
          return (
            <button
              key={i}
              type="button"
              className={`mine-cell ${isOpen ? "open" : ""} ${boomHit ? "boom" : ""} ${num > 0 && isOpen ? `n${num}` : ""}`}
              onClick={() => openCell(i)}
              onContextMenu={(e) => {
                e.preventDefault();
                sfx.tap();
                toggleFlag(i);
              }}
            >
              {isOpen ? (
                isMine ? (
                  <PixelIcon name="bomb" size={18} />
                ) : num > 0 ? (
                  num
                ) : null
              ) : isFlag ? (
                <PixelIcon name="flag" size={18} />
              ) : null}
            </button>
          );
        })}
      </div>
      <div className="xs muted" style={{ textAlign: "center" }}>
        Erster Klick ist immer sicher · Rechtsklick oder Flaggen-Modus markiert Bomben
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Zahlen-Code (Wordle mit Zahlen)

type CodeMark = 0 | 1 | 2; // 0 grau (nicht im Code), 1 gelb (andere Stelle), 2 gruen (richtige Stelle)

function CodeGame({
  token: startToken,
  unique,
  onMode,
  onDone,
}: {
  token: string;
  unique: boolean;
  onMode: (unique: boolean) => void;
  onDone: (token: string) => void;
}) {
  const [token, setToken] = useState(startToken);
  const [guesses, setGuesses] = useState<number[][]>([]);
  const [feedback, setFeedback] = useState<CodeMark[][]>([]);
  const [input, setInput] = useState<number[]>([]);
  const [secret, setSecret] = useState<number[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [startedAt] = useState(() => Date.now());
  const [waitS, setWaitS] = useState(0);
  const done = secret !== null;
  const solved = done && feedback.length > 0 && feedback[feedback.length - 1].every((f) => f === 2);

  // bester bekannter Status je Ziffer fuer die Tastatur (gruen > gelb > grau)
  const keyMark = useMemo(() => {
    const m: (CodeMark | undefined)[] = Array(10).fill(undefined);
    guesses.forEach((g, r) => g.forEach((d, i) => (m[d] = Math.max(m[d] ?? 0, feedback[r][i]) as CodeMark)));
    return m;
  }, [guesses, feedback]);

  async function submit() {
    if (busy || done || input.length !== CODE.len) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api({ op: "guess", token, guess: input });
      setToken(r.token);
      setGuesses(r.guesses);
      setFeedback(r.feedback);
      setInput([]);
      if (r.done) {
        const didSolve = r.feedback.length > 0 && r.feedback[r.feedback.length - 1].every((f: CodeMark) => f === 2);
        if (didSolve) sfx.win();
        else sfx.miss();
        setSecret(r.secret);
        // Server verlangt eine Mindestdauer pro Runde -> bei sehr schnellem Treffer kurz warten
        const wait = Math.max(0, CODE.minMs + 300 - (Date.now() - startedAt));
        setWaitS(Math.ceil(wait / 1000));
        window.setTimeout(() => onDone(r.token), wait);
      } else {
        sfx.tap();
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const press = (d: number) => {
    if (!done) {
      sfx.tap();
      setInput((cur) => (cur.length < CODE.len ? [...cur, d] : cur));
    }
  };
  const back = () => {
    if (!done) {
      sfx.tap();
      setInput((cur) => cur.slice(0, -1));
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) press(Number(e.key));
      else if (e.key === "Backspace") back();
      else if (e.key === "Enter") submit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (waitS <= 0) return;
    const id = window.setTimeout(() => setWaitS((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [waitS]);

  const rows = Array.from({ length: CODE.maxGuesses }, (_, r) =>
    r < guesses.length ? guesses[r] : r === guesses.length && !done ? input : [],
  );

  return (
    <div className="arc-cabinet codegame">
      <ArcadeHud
        title="ZAHLEN-CODE"
        timer={`${Math.min(CODE.maxGuesses, guesses.length + (done ? 0 : 1))}/${CODE.maxGuesses}`}
        score={done ? (solved ? CODE_XP[guesses.length - 1] : 0) : CODE_XP[guesses.length]}
        scoreLabel="XP"
      />
      <div className="code-top">
        <label className={`code-switch ${guesses.length > 0 ? "locked" : ""}`} title={guesses.length > 0 ? "Modus ist für diese Runde fest" : ""}>
          <input
            type="checkbox"
            checked={!unique}
            disabled={guesses.length > 0 || busy}
            onChange={(e) => onMode(!e.target.checked)}
          />
          <span className="code-switch-track">
            <span className="code-switch-thumb" />
          </span>
          <span className="row" style={{ gap: 4 }}>
            Doppelte Ziffern {!unique ? "erlaubt" : "aus"}
            {guesses.length > 0 && <PixelIcon name="lock" size={12} />}
          </span>
        </label>
        <div className="code-legend-row">
          <span><i className="code-dot g" /> richtig</span>
          <span><i className="code-dot y" /> falscher Platz</span>
          <span><i className="code-dot n" /> nicht im Code</span>
        </div>
      </div>
      <div className="code-board arc-screen">
        {rows.map((row, r) => (
          <div key={r} className={`code-row ${r === guesses.length && !done ? "current" : ""}`}>
            {Array.from({ length: CODE.len }, (_, i) => {
              const mark = r < feedback.length ? feedback[r][i] : undefined;
              const cls = mark === 2 ? "g" : mark === 1 ? "y" : mark === 0 ? "n" : row[i] !== undefined ? "filled" : "";
              return (
                <div key={i} className={`code-cell ${cls}`} style={{ animationDelay: `${i * 90}ms` }}>
                  {row[i] ?? ""}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {done && (
        <p className="small row" style={{ justifyContent: "center", gap: 6, margin: "4px 0" }}>
          <PixelIcon name={solved ? "trophy" : "lock"} size={16} />
          {solved ? (
            <>
              Geknackt im {guesses.length}. Versuch – <strong>+{CODE_XP[guesses.length - 1]} XP</strong>
            </>
          ) : (
            <>
              Der Code war <strong className="pixel-font">{secret!.join(" ")}</strong>
            </>
          )}
          {waitS > 0 && <span className="muted xs"> · wird geprüft… {waitS}s</span>}
        </p>
      )}
      {err && <p className="small" style={{ color: "var(--danger)", textAlign: "center" }}>{err}</p>}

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
          <button type="button" className="code-key wide arc-ctrl" onClick={back} aria-label="Löschen">
            <PixelIcon name="arrowLeft" size={16} />
          </button>
          <button type="button" className="code-key wide ok arc-ctrl" onClick={submit} disabled={busy || input.length !== CODE.len}>
            {busy ? "…" : "OK"}
          </button>
        </div>
      )}
    </div>
  );
}

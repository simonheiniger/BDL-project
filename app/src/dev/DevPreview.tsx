// Lokale Dev-Vorschau (http://localhost:5173/dev.html): Pet mit beliebigen Items vom echten On-Chain-Renderer zeichnen
// und das Boss-Spiel ohne Wallet, Gebuehr oder Server starten. Wird nicht deployed (nur index.html ist Build-Einstieg).
import { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { createPublicClient, http, type Abi, type Address } from "viem";
import deployments from "../contracts/deployments.json";
import abis from "../contracts/abis.json";
import { VampireBossArena } from "../components/VampireBossArena";
import { HexFlowGame } from "../components/HexFlowGame";
import { JumpGame, type NewGameProps } from "../components/NewMiniGames";
import { MemoryRouter } from "react-router-dom";
import { PackReveal } from "../components/PackReveal";
import { RARITY } from "../contracts";
import type { PetView } from "../hooks";
import type { BossDifficulty } from "../../api/_battle";
import "../i18n";
import "../styles.css";

// Lokaler Node (npx hardhat node + scripts/deploy.ts)
const CHAIN = "31337";
const RPC = import.meta.env.VITE_LOCAL_RPC_URL ?? "http://127.0.0.1:8545";
const renderer = {
  address: (deployments as Record<string, Record<string, string>>)[CHAIN].PetRenderer as Address,
  abi: (abis as Record<string, unknown>).PetRenderer as Abi,
};
const client = createPublicClient({ transport: http(RPC) });

// Sprite-IDs wie in contracts/contracts/pixel/SpriteCosmetics.sol (1..32 PetNFT-Slots, 33..61 Kleiderschrank)
const ITEMS = [
  "Zylinder", "Sonnenbrille", "Krone", "Schal", "Fluegel", "Schleife", "Baseballcap", "Stirnband", "Fliege", "Halsband",
  "Ohrblume", "Partyhut", "Wollmuetze", "Nerdbrille", "Piratenhut", "Kopfhoerer", "Monokel", "Cowboyhut", "Zauberhut",
  "Bandana", "Herzbrille", "Matrosenmuetze", "Kochmuetze", "Goldkette", "Wikingerhelm", "Ritterhelm", "Umhang",
  "Astronautenhelm", "Teufelshoerner", "Heiligenschein", "Drachenfluegel", "Diamantkrone", "T-Shirt", "Hoodie",
  "Latzhose", "Fussballtrikot", "Weihnachtspulli", "Lederjacke", "Tutu", "Ritterruestung", "Krawatte", "Medaille",
  "Sheriffstern", "Rettungsring", "Rucksack", "Gitarre", "Bienenfluegel", "Schwert", "Jetpack", "Herz-Brosche",
  "Gold-Kompass", "Blitz-Abzeichen", "Diamant-Orden", "Bogen & Koecher", "Skateboard", "Zauberstab",
  "Schmetterlingsfluegel", "Phoenix-Fluegel", "Ninja-Anzug", "Zauberer-Robe", "Astronauten-Anzug",
];
const PET_ITEMS = ITEMS.slice(0, 32).map((n, i) => ({ id: i + 1, n }));
const WEAR_ITEMS = ITEMS.slice(32).map((n, i) => ({ id: i + 33, n }));

// Minispiele mit (seed, onDone) direkt startbar; Ergebnis landet in der Seite statt beim Server
const GAMES: { id: string; title: string; C: (p: NewGameProps) => React.ReactElement }[] = [
  { id: "hexflow", title: "Hex-Flow", C: HexFlowGame },
  { id: "jump", title: "Wolken-Huepfer", C: JumpGame },
];

// crypto.randomUUID gibt es nur in sicheren Kontexten -> fehlt in der Dev-APK (http://<LAN-IP>)
const randomSeed = () => Math.random().toString(36).slice(2);

const randomDna = () =>
  BigInt(`0x${Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("")}`);

function DevPreview() {
  const [dna, setDna] = useState(randomDna);
  const [level, setLevel] = useState(20);
  const [head, setHead] = useState(28); // Astronautenhelm
  const [cloth, setCloth] = useState(61); // Astronauten-Anzug
  const [image, setImage] = useState<string>();
  const [error, setError] = useState<string>();
  const [boss, setBoss] = useState<BossDifficulty | null>(null);
  const [endless, setEndless] = useState(false);
  const [game, setGame] = useState<{ id: string; seed: string } | null>(null);
  const [pack, setPack] = useState<{ tier: number; n: number } | null>(null);
  const [lastResult, setLastResult] = useState<string>();

  useEffect(() => {
    let stale = false;
    const pet = {
      stats: [10, 10, 10, 10], focus: [0, 0, 0, 0], level, xp: 0, lastAction: 0n, dayStart: 0n,
      actionsToday: 0, fusionCount: 0, generation: 0, equipped: 0, dna,
    };
    const items = BigInt(head) | (BigInt(cloth) << 32n);
    setError(undefined);
    client
      .readContract({ ...renderer, functionName: "svg", args: [pet, items] })
      .then((svg) => {
        if (!stale) setImage(`data:image/svg+xml;base64,${btoa(svg as string)}`);
      })
      .catch((e: Error) => !stale && setError(e.message));
    return () => {
      stale = true;
    };
  }, [dna, level, head, cloth]);

  if (boss !== null) {
    return (
      <VampireBossArena
        difficulty={boss}
        petName="Dev-Pet"
        petImage={image}
        petStats={[30, 30, 30, 30]}
        petMaxHp={300}
        bossMaxHp={2000}
        equipCount={2}
        endless={endless}
        onFinish={(p) => {
          console.log("Boss-Ergebnis", p);
          setBoss(null);
        }}
        onCancel={() => setBoss(null)}
      />
    );
  }

  if (game) {
    const G = GAMES.find((g) => g.id === game.id)!;
    return (
      <div style={{ padding: 12, display: "grid", gap: 8 }}>
        <button className="btn ghost small" onClick={() => setGame(null)}>← Zurueck</button>
        <G.C
          key={game.seed}
          seed={game.seed}
          onDone={(r) => {
            setLastResult(`${G.title}: ${JSON.stringify(r)}`);
            setGame(null);
          }}
        />
      </div>
    );
  }

  return (
    <div style={{ padding: 16, maxWidth: 720, margin: "0 auto", display: "grid", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2>Dev-Vorschau</h2>
        <a className="btn ghost small" href="/">Zur App</a>
      </div>
      <h3>Minispiele</h3>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {GAMES.map((g) => (
          <button key={g.id} className="btn primary" onClick={() => setGame({ id: g.id, seed: randomSeed() })}>
            {g.title}
          </button>
        ))}
      </div>
      {lastResult && <div className="muted">Letztes Ergebnis: {lastResult}</div>}
      <h3>Ei-Pack</h3>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {RARITY.map((r, i) => (
          <button key={r.name} className="btn primary" disabled={!image} onClick={() => setPack((p) => ({ tier: i, n: (p?.n ?? 0) + 1 }))}>
            Pack {r.name}
          </button>
        ))}
      </div>
      {pack && image && (
        <MemoryRouter>
          <div className="hatch-reveal" style={{ "--rar": RARITY[pack.tier].color } as React.CSSProperties}>
            <div className="hatch-tier pixel-font">{RARITY[pack.tier].name}!</div>
            <PackReveal
              key={pack.n}
              tier={pack.tier}
              pet={{
                id: 1n, owner: "0x0", account: "0x0", name: "Mochi", kind: "Cyan-Fuchs", image, named: false, egg: false, dead: false, worn: 0,
                attrs: { Seltenheit: RARITY[pack.tier].name, Stufe: "Baby" },
                pet: { stats: [10, 10, 10, 10], focus: [0, 0, 0, 0], level: 1, xp: 0, generation: 0, fusionCount: 0, dna } as unknown as PetView["pet"],
              }}
            />
          </div>
        </MemoryRouter>
      )}
      <h3>Pet & Boss</h3>
      <label>
        Kopf/Gesicht/Hals/Ruecken:{" "}
        <select value={head} onChange={(e) => setHead(Number(e.target.value))}>
          <option value={0}>– keins –</option>
          {PET_ITEMS.map((i) => <option key={i.id} value={i.id}>{i.id} {i.n}</option>)}
        </select>
      </label>
      <label>
        Kleiderschrank:{" "}
        <select value={cloth} onChange={(e) => setCloth(Number(e.target.value))}>
          <option value={0}>– keins –</option>
          {WEAR_ITEMS.map((i) => <option key={i.id} value={i.id}>{i.id} {i.n}</option>)}
        </select>
      </label>
      <label>
        Level: <input type="number" min={1} max={50} value={level} onChange={(e) => setLevel(Number(e.target.value) || 1)} />
      </label>
      <button className="btn" onClick={() => setDna(randomDna())}>Neue zufaellige DNA</button>
      {error && <pre style={{ color: "#f87171", whiteSpace: "pre-wrap" }}>{error}</pre>}
      {image && <img src={image} width={256} height={256} alt="Pet" style={{ imageRendering: "pixelated" }} />}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {([0, 1, 2, 3] as BossDifficulty[]).map((d) => (
          <button
            key={d}
            className="btn primary"
            disabled={!image}
            onClick={() => {
              setEndless(false);
              setBoss(d);
            }}
          >
            Boss {d} starten
          </button>
        ))}
        <button
          className="btn primary"
          disabled={!image}
          onClick={() => {
            setEndless(true);
            setBoss(0);
          }}
        >
          Endlos starten
        </button>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(<DevPreview />);

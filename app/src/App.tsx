import { lazy, Suspense, useEffect, useState } from "react";
import { NavLink, Route, Routes, useLocation } from "react-router-dom";
import { useAccount, useChainId, useConnect, useDisconnect, useSwitchChain, useBalance } from "wagmi";
import { formatEther } from "viem";
import { useContracts } from "./contracts";
import { config, local, demoWallet } from "./wagmi";
import { useChainQuery } from "./hooks";
import Home from "./pages/Home";
import PhonePage, { PhoneSigner } from "./pages/Phone";
import { getPhonePair } from "./relay";
import { hasWallet, isMobile, metamaskLink } from "./nfc";
import { isNative, isWebCompanion } from "./native";
import { AppGate } from "./components/AppGate";
import { WinPopup } from "./components/WinPopup";
import { PhoneModalProvider, PhoneStatusChip, useOpenPhoneModal } from "./components/PhonePanel";
import { Modal, PageSkeleton } from "./components/common";
import { PixelIcon, type PixelIconName } from "./components/PixelIcons";
import { sfx } from "./sfx";

// Code-Splitting: schwere Seiten erst bei Bedarf laden + per Hover vorladen
const loadPetPage = () => import("./pages/PetPage");
const loadFusion = () => import("./pages/Fusion");
const loadMarket = () => import("./pages/Market");
const loadBoxen = () => import("./pages/Boxen");
const loadArena = () => import("./pages/Arena");
const loadGalerie = () => import("./pages/Galerie");
const loadSpiele = () => import("./pages/Spiele");
const loadRanking = () => import("./pages/Ranking");
const loadDuelle = () => import("./pages/Duelle");
const loadSeasonPass = () => import("./pages/SeasonPass");
const loadHousePage = () => import("./pages/House");
const loadNfcSetup = () => import("./pages/NfcSetup");
const loadAdmin = () => import("./pages/Admin");
const loadCompanion = () => import("./companion/Companion");

const PetPage = lazy(loadPetPage);
const Fusion = lazy(loadFusion);
const Market = lazy(loadMarket);
const Boxen = lazy(loadBoxen);
const Arena = lazy(loadArena);
const Galerie = lazy(loadGalerie);
const Spiele = lazy(loadSpiele);
const Ranking = lazy(loadRanking);
const Duelle = lazy(loadDuelle);
const SeasonPass = lazy(loadSeasonPass);
const HousePage = lazy(loadHousePage);
const NfcSetup = lazy(loadNfcSetup);
const Admin = lazy(loadAdmin);
const Companion = lazy(loadCompanion);

const ROUTE_PRELOAD: Record<string, () => Promise<unknown>> = {
  "/fusion": loadFusion,
  "/spiele": loadSpiele,
  "/duelle": loadDuelle,
  "/arena": loadArena,
  "/market": loadMarket,
  "/boxen": loadBoxen,
  "/season-pass": loadSeasonPass,
  "/ranking": loadRanking,
  "/galerie": loadGalerie,
  "/admin": loadAdmin,
};

const prefetchedRoutes = new Set<string>();
export function prefetchRoute(path: string) {
  if (prefetchedRoutes.has(path)) return;
  const loader = ROUTE_PRELOAD[path];
  if (loader) {
    prefetchedRoutes.add(path);
    void loader();
  }
}

export function prefetchPetPage() {
  if (prefetchedRoutes.has("/pet")) return;
  prefetchedRoutes.add("/pet");
  void loadPetPage();
}

/** Zaehlt lokal gespeicherte, noch gueltige Spiel-Gutscheine fuer die Nav-Badge */
function useVoucherCount(): number {
  const { address } = useAccount();
  const chainId = useChainId();
  const [count, setCount] = useState(0);

  useEffect(() => {
    const read = () => {
      if (!address) return setCount(0);
      try {
        const raw = localStorage.getItem(`game-vouchers:${chainId}:${address.toLowerCase()}`);
        const list = JSON.parse(raw ?? "[]") as { v?: { expiry?: string } }[];
        const now = Date.now() / 1000;
        setCount(list.filter((s) => Number(s.v?.expiry ?? 0) > now).length);
      } catch {
        setCount(0);
      }
    };
    read();
    const t = setInterval(read, 2500);
    window.addEventListener("storage", read);
    window.addEventListener("bdl-vouchers", read);
    return () => {
      clearInterval(t);
      window.removeEventListener("storage", read);
      window.removeEventListener("bdl-vouchers", read);
    };
  }, [address, chainId]);

  return count;
}

function Wallet() {
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { data: bal } = useBalance({ address });
  if (!isConnected) {
    if (isMobile() && !hasWallet() && !getPhonePair()) {
      return (
        <a className="btn primary small" href={metamaskLink()}>
          <PixelIcon name="fox" size={14} /> In MetaMask öffnen
        </a>
      );
    }
    if (isMobile() && !hasWallet()) {
      return (
        <NavLink className="btn secondary small" to="/phone">
          <PixelIcon name="phone" size={14} /> Handy-Modus
        </NavLink>
      );
    }
    return (
      <div className="row">
        <button className="btn primary small" disabled={isPending} onClick={() => connect({ connector: connectors[0] })}>
          <PixelIcon name="fox" size={14} /> Verbinden
        </button>
        {import.meta.env.VITE_DEFAULT_CHAIN !== "24888" && (
          <button
            className="btn ghost small"
            disabled={isPending}
            title="Test-Account (nur auf lokalem Hardhat-Server)"
            onClick={() => {
              demoWallet.set(true);
              connect({ connector: connectors[1], chainId: local.id });
            }}
          >
            Demo
          </button>
        )}
      </div>
    );
  }
  return (
    <button
      className="wallet"
      onClick={() => {
        demoWallet.set(false);
        disconnect();
      }}
      title="Klicken zum Abmelden"
    >
      <PixelIcon name="fox" size={14} /> {address!.slice(0, 6)}…{address!.slice(-4)}
      {bal && <span className="muted"> · {Number(formatEther(bal.value)).toFixed(3)} ETH</span>}
    </button>
  );
}

function ChainGuard() {
  const chainId = useChainId();
  const contracts = useContracts();
  const { chainId: walletChain, isConnected } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const [err, setErr] = useState<string | null>(null);
  const appChain = config.chains.find((c) => c.id === chainId);

  async function doSwitch(targetId: number) {
    setErr(null);
    const eth = (window as unknown as { ethereum?: { request: (a: unknown) => Promise<unknown> } }).ethereum;
    const hexId = `0x${targetId.toString(16)}`;
    try {
      if (eth) {
        try {
          await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
          return;
        } catch (switchErr) {
          const code = (switchErr as { code?: number; data?: { originalError?: { code?: number } } })?.code ??
            (switchErr as { data?: { originalError?: { code?: number } } })?.data?.originalError?.code;
          if (code === 4001) throw switchErr; // User hat abgelehnt
          // Chain unbekannt (4902) -> automatisch hinzufuegen (mit HTTPS-Proxy auf Vercel!)
          const target = config.chains.find((c) => c.id === targetId);
          const rpcUrl =
            targetId === 24888 && location.protocol === "https:"
              ? `${location.origin}/api/rpc`
              : target?.rpcUrls.default.http[0] ?? "http://185.48.228.49:8545";
          await eth.request({
            method: "wallet_addEthereumChain",
            params: [
              {
                chainId: hexId,
                chainName: targetId === 24888 ? "BDL-Test" : target?.name ?? `Chain ${targetId}`,
                nativeCurrency: { name: "Test-Ether", symbol: "ETH", decimals: 18 },
                rpcUrls: [rpcUrl],
              },
            ],
          });
          return;
        }
      }
      await switchChainAsync({ chainId: targetId as (typeof config.chains)[number]["id"] });
    } catch (e) {
      setErr((e as Error)?.message || "Netzwerkwechsel fehlgeschlagen – bitte direkt in MetaMask wechseln.");
    }
  }

  if (isConnected && walletChain !== chainId) {
    return (
      <div className="card warn stack-sm">
        <div className="row between wrap">
          <div className="grow">
            <strong>Falsches Netzwerk in MetaMask</strong>
            <div className="small">
              Bitte wechsle zu <strong>{appChain?.name ?? `Chain ${chainId}`}</strong>, damit deine Aktionen ankommen.
            </div>
          </div>
          <button className="btn primary small" onClick={() => doSwitch(chainId)}>
            Jetzt wechseln
          </button>
        </div>
        {err && <div className="xs warn-text">{err}</div>}
      </div>
    );
  }
  if (contracts) return null;
  return (
    <div className="card warn stack-sm">
      <div className="row between wrap">
        <span>Auf diesem Netzwerk läuft BDL Pets nicht. Bitte wechseln:</span>
        <div className="row wrap">
          {config.chains.map((c) => (
            <button key={c.id} className="btn primary small" onClick={() => doSwitch(c.id)}>
              {c.name}
            </button>
          ))}
        </div>
      </div>
      {err && <div className="xs warn-text">{err}</div>}
    </div>
  );
}

function HelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} title="So funktioniert BDL Pets" onClose={onClose}>
      <div className="stack">
        <div className="guide-grid" style={{ margin: 0 }}>
          <div className="guide-card">
            <div className="guide-icon"><PixelIcon name="house" size={22} /></div>
            <strong>1. Haus &amp; Pet</strong>
            <p>Jedes Pet braucht ein 3D-gedrucktes Haus mit NFC-Chip. Grössere Häuser haben mehr Plätze und halten dein Pet länger gut gelaunt.</p>
          </div>
          <div className="guide-card">
            <div className="guide-icon"><PixelIcon name="phone" size={22} /></div>
            <strong>2. Mit Handy pflegen</strong>
            <p>Verbinde einmalig die Android-App mit deinem PC. Halte danach dein Handy ans 3D-Haus und füttere oder trainiere deine Pets!</p>
          </div>
          <div className="guide-card">
            <div className="guide-icon"><PixelIcon name="gamepad" size={22} /></div>
            <strong>3. Minispiele &amp; XP</strong>
            <p>Spiele kostenlos Minispiele für XP-Gutscheine. Sammle mehrere Gutscheine und löse sie zusammen mit einem Klick ein.</p>
          </div>
          <div className="guide-card">
            <div className="guide-icon"><PixelIcon name="dna" size={22} /></div>
            <strong>4. Fusion &amp; Arena</strong>
            <p>Ab Level 5 kannst du 2 Pets zu einem stärkeren (oder seltenen Mischling!) verschmelzen und in regionalen Turnieren antreten.</p>
          </div>
        </div>
        <div className="card subtle mb-0">
          <strong className="small">Gut zu wissen</strong>
          <ul className="xs muted" style={{ paddingLeft: 18, margin: "6px 0 0" }}>
            <li>Hier wird nur mit kostenlosem <strong>Test-ETH</strong> gespielt – niemals echtes Geld benutzen!</li>
            <li>Jedes Pet hat seinen eigenen Rucksack: Hüte, Trophäen und Preisgeld gehören dem Pet und ziehen beim Verkauf automatisch mit.</li>
            <li>Wenn ein Button grau ist, steht direkt daneben, was noch fehlt (z. B. NFC-Scan oder Cooldown).</li>
          </ul>
        </div>
        <button className="btn primary full" onClick={onClose}>
          Alles klar!
        </button>
      </div>
    </Modal>
  );
}

function Shell() {
  const { address, isConnected } = useAccount();
  const { pathname } = useLocation();
  const openPhone = useOpenPhoneModal();
  const [helpOpen, setHelpOpen] = useState(false);
  const vouchers = useVoucherCount();

  // Admin-Tab automatisch einblenden, wenn verbundene Wallet Haeuser praegen darf
  const { data: isAdmin } = useChainQuery(
    ["canMintNav", address],
    async (pc, c) => (await pc.readContract({ ...c.PetHouse, functionName: "canMint", args: [address] })) as boolean,
    !!address,
    { staleTime: 10 * 60_000, persistKey: address ? `canMint:${address.toLowerCase()}` : undefined, persistMaxAgeMs: 60 * 60_000 },
  );

  const isPetsGroup = pathname === "/" || pathname.startsWith("/pet/") || pathname.startsWith("/house/") || pathname === "/fusion";
  const isBattleGroup = pathname === "/duelle" || pathname === "/arena";
  const isShopGroup = pathname === "/market" || pathname === "/boxen";
  const isProgressGroup = pathname === "/season-pass" || pathname === "/ranking" || pathname === "/galerie";

  const subLinks: { to: string; label: string; icon: PixelIconName; end?: boolean }[] = isPetsGroup
    ? [
        { to: "/", label: "Meine Pets & Häuser", icon: "paw", end: true },
        { to: "/fusion", label: "Fusion (2 → 1)", icon: "dna" },
      ]
    : isBattleGroup
      ? [
          { to: "/duelle", label: "PvE-Bosse & 1v1-Duelle", icon: "sword" },
          { to: "/arena", label: "Regionale Turniere", icon: "crown" },
        ]
      : isShopGroup
        ? [
            { to: "/market", label: "Marktplatz", icon: "shop" },
            { to: "/boxen", label: "Mystery-Boxen", icon: "gift" },
          ]
        : isProgressGroup
          ? [
              { to: "/season-pass", label: "Season Pass", icon: "star" },
              { to: "/ranking", label: "Rangliste", icon: "trophy" },
              { to: "/galerie", label: "Pet-Galerie", icon: "gallery" },
            ]
          : [];

  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/" className="logo">
          <PixelIcon name="egg" size={20} />
          <span>BDL Pets</span>
        </NavLink>
        <div className="header-actions">
          <button
            type="button"
            className="btn ghost small"
            onClick={() => {
              sfx.tap();
              setHelpOpen(true);
            }}
            title="Kurzanleitung öffnen"
          >
            <PixelIcon name="question" size={14} /> Hilfe
          </button>
          {isConnected && !isMobile() && <PhoneStatusChip onClick={openPhone} />}
          <Wallet />
        </div>
      </header>

      <nav className="mainnav" aria-label="Hauptnavigation">
        <NavLink to="/" end className={isPetsGroup ? "active" : undefined} onClick={() => sfx.tap()}>
          <PixelIcon name="paw" size={15} /> Pets
        </NavLink>
        <NavLink to="/spiele" onPointerEnter={() => prefetchRoute("/spiele")} onClick={() => sfx.tap()}>
          <PixelIcon name="gamepad" size={15} /> Spiele {vouchers > 0 && <span className="nav-badge">{vouchers}</span>}
        </NavLink>
        <NavLink to="/duelle" className={isBattleGroup ? "active" : undefined} onPointerEnter={() => prefetchRoute("/duelle")} onClick={() => sfx.tap()}>
          <PixelIcon name="sword" size={15} /> Kampf
        </NavLink>
        <NavLink to="/market" className={isShopGroup ? "active" : undefined} onPointerEnter={() => prefetchRoute("/market")} onClick={() => sfx.tap()}>
          <PixelIcon name="shop" size={15} /> Shop
        </NavLink>
        <NavLink to="/season-pass" className={isProgressGroup ? "active" : undefined} onPointerEnter={() => prefetchRoute("/season-pass")} onClick={() => sfx.tap()}>
          <PixelIcon name="trophy" size={15} /> Fortschritt
        </NavLink>
        {isAdmin && (
          <NavLink to="/admin" onPointerEnter={() => prefetchRoute("/admin")} onClick={() => sfx.tap()}>
            <PixelIcon name="wrench" size={15} /> Admin
          </NavLink>
        )}
      </nav>

      {subLinks.length > 0 && (
        <div className="subnav-wrap">
          <nav className="subnav" aria-label="Unterbereich">
            {subLinks.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onPointerEnter={() => prefetchRoute(item.to)}
                onClick={() => sfx.tap()}
              >
                <PixelIcon name={item.icon} size={16} />
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
      )}

      <PhoneSigner />

      <main>
        <ChainGuard />
        <Suspense fallback={<PageSkeleton />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/pet/:id" element={<PetPage />} />
            <Route path="/house/:id" element={<HousePage />} />
            <Route path="/nfc" element={<NfcSetup />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/phone" element={<PhonePage />} />
            <Route path="/fusion" element={<Fusion />} />
            <Route path="/market" element={<Market />} />
            <Route path="/boxen" element={<Boxen />} />
            <Route path="/arena" element={<Arena />} />
            <Route path="/duelle" element={<Duelle />} />
            <Route path="/season-pass" element={<SeasonPass />} />
            <Route path="/ranking" element={<Ranking />} />
            <Route path="/galerie" element={<Galerie />} />
            <Route path="/spiele" element={<Spiele />} />
            {import.meta.env.DEV && <Route path="/companion" element={<Companion />} />}
          </Routes>
        </Suspense>
      </main>

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <WinPopup />
    </div>
  );
}

export default function App() {
  const devCompanion = import.meta.env.DEV && new URLSearchParams(location.search).get("companion") === "1";
  if (isNative || devCompanion || isWebCompanion()) {
    return (
      <Suspense fallback={<PageSkeleton />}>
        <Companion />
      </Suspense>
    );
  }
  return (
    <AppGate>
      <PhoneModalProvider>
        <Shell />
      </PhoneModalProvider>
    </AppGate>
  );
}

import { useEffect, useState } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import { useAccount, useChainId, useConnect, useDisconnect, useSwitchChain, useBalance } from "wagmi";
import { formatEther } from "viem";
import { useContracts } from "./contracts";
import { config, local, demoWallet } from "./wagmi";
import { useChainQuery } from "./hooks";
import Home from "./pages/Home";
import PetPage from "./pages/PetPage";
import Fusion from "./pages/Fusion";
import Market from "./pages/Market";
import Boxen from "./pages/Boxen";
import Arena from "./pages/Arena";
import Galerie from "./pages/Galerie";
import Spiele from "./pages/Spiele";
import Ranking from "./pages/Ranking";
import Duelle from "./pages/Duelle";
import SeasonPass from "./pages/SeasonPass";
import HousePage from "./pages/House";
import NfcSetup from "./pages/NfcSetup";
import Admin from "./pages/Admin";
import PhonePage, { PhoneSigner } from "./pages/Phone";
import { getPhonePair } from "./relay";
import { hasWallet, isMobile, metamaskLink } from "./nfc";
import Companion from "./companion/Companion";
import { isNative, isWebCompanion } from "./native";
import { AppGate } from "./components/AppGate";
import { WinPopup } from "./components/WinPopup";
import { PhoneModalProvider, PhoneStatusChip, useOpenPhoneModal } from "./components/PhonePanel";
import { Modal } from "./components/common";
import { PixelIcon } from "./components/PixelIcons";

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
            <div className="guide-icon"></div>
            <strong>1. Haus & Pet</strong>
            <p>Jedes Pet braucht ein 3D-gedrucktes Haus mit NFC-Chip. Grössere Häuser haben mehr Plätze und halten dein Pet länger gut gelaunt.</p>
          </div>
          <div className="guide-card">
            <div className="guide-icon"></div>
            <strong>2. Mit Handy pflegen</strong>
            <p>Verbinde einmalig die Android-App mit deinem PC. Halte danach dein Handy ans 3D-Haus und füttere oder trainiere deine Pets!</p>
          </div>
          <div className="guide-card">
            <div className="guide-icon"></div>
            <strong>3. Minispiele & XP</strong>
            <p>Spiele kostenlos Minispiele für XP-Gutscheine. Sammle mehrere Gutscheine und löse sie zusammen mit einem Klick ein.</p>
          </div>
          <div className="guide-card">
            <div className="guide-icon"></div>
            <strong>4. Fusion & Arena</strong>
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
  const openPhone = useOpenPhoneModal();
  const [helpOpen, setHelpOpen] = useState(false);
  const vouchers = useVoucherCount();

  // Admin-Tab automatisch einblenden, wenn verbundene Wallet Haeuser praegen darf
  const { data: isAdmin } = useChainQuery(
    ["canMintNav", address],
    async (pc, c) => (await pc.readContract({ ...c.PetHouse, functionName: "canMint", args: [address] })) as boolean,
    !!address,
  );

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
            onClick={() => setHelpOpen(true)}
            title="Kurzanleitung öffnen"
          >
            <PixelIcon name="question" size={14} /> Hilfe
          </button>
          {isConnected && !isMobile() && <PhoneStatusChip onClick={openPhone} />}
          <Wallet />
        </div>
      </header>

      <nav className="mainnav" aria-label="Hauptnavigation">
        <NavLink to="/" end>
          <PixelIcon name="paw" size={14} /> Pets
        </NavLink>
        <NavLink to="/spiele">
          <PixelIcon name="gamepad" size={14} /> Spiele {vouchers > 0 && <span className="nav-badge">{vouchers}</span>}
        </NavLink>
        <NavLink to="/fusion">
          <PixelIcon name="dna" size={14} /> Fusion
        </NavLink>
        <NavLink to="/boxen">
          <PixelIcon name="gift" size={14} /> Boxen
        </NavLink>
        <NavLink to="/market">
          <PixelIcon name="shop" size={14} /> Markt
        </NavLink>
        <NavLink to="/arena">
          <PixelIcon name="crown" size={14} /> Arena
        </NavLink>
        <NavLink to="/duelle">
          <PixelIcon name="sword" size={14} /> Kämpfe
        </NavLink>
        <NavLink to="/season-pass">
          <PixelIcon name="star" size={14} /> Season Pass
        </NavLink>
        <NavLink to="/ranking">
          <PixelIcon name="trophy" size={14} /> Rangliste
        </NavLink>
        <NavLink to="/galerie">
          <PixelIcon name="gallery" size={14} /> Galerie
        </NavLink>
        {isAdmin && (
          <NavLink to="/admin">
            <PixelIcon name="wrench" size={14} /> Admin
          </NavLink>
        )}
      </nav>

      <PhoneSigner />

      <main>
        <ChainGuard />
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
      </main>

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <WinPopup />
    </div>
  );
}

export default function App() {
  const devCompanion = import.meta.env.DEV && new URLSearchParams(location.search).get("companion") === "1";
  if (isNative || devCompanion || isWebCompanion()) return <Companion />;
  return (
    <AppGate>
      <PhoneModalProvider>
        <Shell />
      </PhoneModalProvider>
    </AppGate>
  );
}

import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";

/** Laeuft die Web-App gerade in der Handy-App (Capacitor)? */
export const isNative = Capacitor.isNativePlatform();

/** Schaltet auf dem Handy (Android-APK oder Browser-Fullscreen) ins Querformat und danach wieder zurueck */
export function setLandscapeMode(enable: boolean): void {
  const bdlOri = (window as unknown as { BdlOrientation?: { setLandscape: () => void; setAuto: () => void } }).BdlOrientation;
  if (bdlOri) {
    try {
      if (enable) bdlOri.setLandscape();
      else bdlOri.setAuto();
      return;
    } catch {
      /* Fallback */
    }
  }
  try {
    const ori = screen.orientation as unknown as { lock?: (m: string) => Promise<void>; unlock?: () => void };
    if (enable) ori?.lock?.("landscape")?.catch(() => {});
    else ori?.unlock?.();
  } catch {
    /* Nicht von allen Browsern unterstuetzt */
  }
}

/**
 * iPhone/iPad ohne Wallet-Browser: Es gibt keine iOS-App, darum laeuft der Handy-Teil (Companion) direkt in Safari.
 * Das iPhone liest den NFC-Chip selbst und oeffnet dessen URL in Safari -> Companion wertet sie aus.
 */
export const isWebCompanion = (): boolean => {
  if (isNative) return false;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return ios && !(window as unknown as { ethereum?: unknown }).ethereum;
};

/** Basis-URL der Vercel-Functions (/api/relay, /api/rpc). Im Browser leer = gleiche Origin. */
export const API_BASE: string = ((import.meta.env?.VITE_API_BASE as string | undefined) ?? "").replace(/\/$/, "");

/**
 * Links, die die App oeffnen: NFC-Chip (https://<app>/house/<id>#k=...) und Kopplungs-QR (https://<app>/phone#p=...).
 * Liefert auch den Link, mit dem die App gestartet wurde.
 */
let launchHandled = false; // Startlink nur einmal pro App-Prozess auswerten (nicht bei jedem Re-Render)

export function onOpenUrl(cb: (url: URL) => void): () => void {
  const handle = (raw: string) => {
    try {
      cb(new URL(raw));
    } catch {
      /* kein gueltiger Link */
    }
  };
  if (!isNative) {
    // Browser (iPhone): der Link ist die aktuelle Seite. Danach Schluessel/Code aus Adresszeile und Verlauf entfernen.
    const fromLocation = () => {
      if (!/[#&](k|p)=/.test(location.hash)) return;
      const raw = location.href;
      history.replaceState(null, "", "/");
      handle(raw);
    };
    if (!launchHandled) {
      launchHandled = true;
      fromLocation();
    }
    window.addEventListener("hashchange", fromLocation);
    return () => window.removeEventListener("hashchange", fromLocation);
  }
  if (!launchHandled) {
    launchHandled = true;
    CapApp.getLaunchUrl().then((l) => l?.url && handle(l.url)).catch(() => {});
  }
  const sub = CapApp.addListener("appUrlOpen", (e) => handle(e.url));
  return () => {
    sub.then((s) => s.remove()).catch(() => {});
  };
}

import { FirebaseMessaging, Importance } from "@capacitor-firebase/messaging";
import { getApps, initializeApp } from "firebase/app";
import { getMessaging, getToken } from "firebase/messaging";
import { encodeGeohash } from "../../api/_geohash";
import { API_BASE, isNative } from "../native";

/**
 * Turnier- & Duell-Benachrichtigungen:
 * - Android-App (isNative): @capacitor-firebase/messaging (native Topics)
 * - iOS Safari PWA (ab iOS 16.4+ ueber "Zum Home-Bildschirm") & Web-Browser:
 *   Firebase Web Messaging + Service Worker (/firebase-messaging-sw.js) + Server-Topic-Abo (/api/notify-tournament)
 */
export type AlertMode = "all" | "near" | "off";

const MODE_KEY = "bdl-turnier-alarm";
const ZONE_KEY = "bdl-turnier-zone";
const WEB_TOKEN_KEY = "bdl-web-fcm-token";
const ALL_TOPIC = "turniere-alle";

const FIREBASE_WEB_CONFIG = {
  apiKey: "AIzaSyAPhgm9r5RgNP1sYTyDhWXuC43SGE2PP7c",
  authDomain: "bdl-pets.firebaseapp.com",
  projectId: "bdl-pets",
  storageBucket: "bdl-pets.firebasestorage.app",
  messagingSenderId: "994389502139",
  appId: "1:994389502139:web:50cc53c617f20d1734219e",
};

const WEB_VAPID_KEY =
  "BPFScDy0sEdLs4zT4W0nkzp0Nx-DOUePzTkOKsGYlmitKchqx_LV1NpEuWJr_DUObicrK1b8-ylc9p_vg75UyTM";

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* ohne Speicher: Einstellung gilt nur bis zum Neustart */
  }
};

export const getAlertMode = (): AlertMode => (read(MODE_KEY) as AlertMode | null) ?? (isNative ? "all" : "off");
export const getAlertZone = (): string | null => read(ZONE_KEY);

export function isWebPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  );
}

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  return !!(navigator as unknown as { standalone?: boolean }).standalone || window.matchMedia("(display-mode: standalone)").matches;
}

function myCell(): Promise<string | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(encodeGeohash(p.coords.latitude, p.coords.longitude, 4)),
      () => resolve(null),
      { timeout: 10000, maximumAge: 30 * 60_000 },
    );
  });
}

async function getWebFcmToken(requestPermission: boolean): Promise<string | null> {
  if (!isWebPushSupported()) return null;
  let perm = Notification.permission;
  if (perm === "default" && requestPermission) {
    perm = await Notification.requestPermission();
  }
  if (perm !== "granted") {
    if (requestPermission) {
      throw new Error(
        isIosDevice() && !isStandalonePwa()
          ? "Auf dem iPhone funktionieren Push-Meldungen nur über „Teilen → Zum Home-Bildschirm“!"
          : "Benachrichtigungen wurden im Browser blockiert. Bitte in den Einstellungen erlauben.",
      );
    }
    return null;
  }

  const reg = await navigator.serviceWorker.register("/firebase-messaging-sw.js", {
    scope: "/firebase-cloud-messaging-push-scope",
  });
  await navigator.serviceWorker.ready;

  const app = getApps().length > 0 ? getApps()[0] : initializeApp(FIREBASE_WEB_CONFIG);
  const messaging = getMessaging(app);
  const token = await getToken(messaging, {
    vapidKey: WEB_VAPID_KEY,
    serviceWorkerRegistration: reg,
  });
  if (token) write(WEB_TOKEN_KEY, token);
  return token || null;
}

async function webTopicOp(op: "subscribe" | "unsubscribe", fcmToken: string, topics: string[]) {
  if (topics.length === 0) return;
  const res = await fetch(`${API_BASE}/api/notify-tournament`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, fcmToken, topics }),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error((j as { error?: string }).error || `Push-Abo fehlgeschlagen (${res.status})`);
  }
}

/**
 * Einstellung anwenden: Berechtigung holen, Zone bestimmen, Themen an-/abmelden.
 * Funktioniert sowohl in der Android-APK (nativ) als auch in der iOS Safari PWA / im Browser (Web-Push).
 */
export async function applyAlertMode(mode: AlertMode, silent = false): Promise<string | null> {
  const oldZone = getAlertZone();

  if (isNative) {
    if (mode === "off") {
      await FirebaseMessaging.unsubscribeFromTopic({ topic: ALL_TOPIC }).catch(() => {});
      if (oldZone) {
        await FirebaseMessaging.unsubscribeFromTopic({ topic: `zone-${oldZone}` }).catch(() => {});
        if (oldZone.length >= 4) await FirebaseMessaging.unsubscribeFromTopic({ topic: `zone-${oldZone.slice(0, 3)}` }).catch(() => {});
      }
      write(MODE_KEY, mode);
      return oldZone;
    }

    let perm = await FirebaseMessaging.checkPermissions();
    if (perm.receive !== "granted") perm = await FirebaseMessaging.requestPermissions();
    if (perm.receive !== "granted") throw new Error("Benachrichtigungen sind in den Android-Einstellungen blockiert.");
    await FirebaseMessaging.createChannel({
      id: "turniere",
      name: "Turniere",
      description: "Neue Turniere in der Arena",
      importance: Importance.High,
    }).catch(() => {});

    const zone = (await myCell()) ?? oldZone;
    if (oldZone && oldZone !== zone) {
      await FirebaseMessaging.unsubscribeFromTopic({ topic: `zone-${oldZone}` }).catch(() => {});
      if (oldZone.length >= 4 && oldZone.slice(0, 3) !== zone?.slice(0, 3)) {
        await FirebaseMessaging.unsubscribeFromTopic({ topic: `zone-${oldZone.slice(0, 3)}` }).catch(() => {});
      }
    }
    if (zone) {
      await FirebaseMessaging.subscribeToTopic({ topic: `zone-${zone}` });
      if (zone.length >= 4) await FirebaseMessaging.subscribeToTopic({ topic: `zone-${zone.slice(0, 3)}` }).catch(() => {});
    }
    if (mode === "all") await FirebaseMessaging.subscribeToTopic({ topic: ALL_TOPIC });
    else await FirebaseMessaging.unsubscribeFromTopic({ topic: ALL_TOPIC }).catch(() => {});
    write(MODE_KEY, mode);
    write(ZONE_KEY, zone);
    return zone;
  }

  // ===== WEB-PUSH (iOS Safari Home-Screen PWA & Desktop-Browser) =====
  if (!isWebPushSupported()) {
    if (!silent) {
      throw new Error(
        isIosDevice()
          ? "Bitte füge BDL Pets zuerst über „Teilen → Zum Home-Bildschirm“ hinzu und öffne die App von dort – dann funktionieren iOS-Benachrichtigungen!"
          : "Dein Browser unterstützt keine Web-Push-Benachrichtigungen.",
      );
    }
    return null;
  }

  if (mode === "off") {
    const savedToken = read(WEB_TOKEN_KEY);
    if (savedToken) {
      const toRemove = [ALL_TOPIC];
      if (oldZone) {
        toRemove.push(`zone-${oldZone}`);
        if (oldZone.length >= 4) toRemove.push(`zone-${oldZone.slice(0, 3)}`);
      }
      await webTopicOp("unsubscribe", savedToken, toRemove).catch(() => {});
    }
    write(MODE_KEY, mode);
    return oldZone;
  }

  const fcmToken = await getWebFcmToken(!silent);
  if (!fcmToken) return oldZone;

  const zone = (await myCell()) ?? oldZone;
  const toRemove: string[] = [];
  const toAdd: string[] = [];

  if (oldZone && oldZone !== zone) {
    toRemove.push(`zone-${oldZone}`);
    if (oldZone.length >= 4 && oldZone.slice(0, 3) !== zone?.slice(0, 3)) {
      toRemove.push(`zone-${oldZone.slice(0, 3)}`);
    }
  }
  if (zone) {
    toAdd.push(`zone-${zone}`);
    if (zone.length >= 4) toAdd.push(`zone-${zone.slice(0, 3)}`);
  }
  if (mode === "all") toAdd.push(ALL_TOPIC);
  else toRemove.push(ALL_TOPIC);

  if (toRemove.length > 0) await webTopicOp("unsubscribe", fcmToken, toRemove).catch(() => {});
  if (toAdd.length > 0) await webTopicOp("subscribe", fcmToken, toAdd);

  write(MODE_KEY, mode);
  write(ZONE_KEY, zone);
  return zone;
}

/** Beim App-Start: gespeicherte Einstellung mit aktuellem Standort erneuern (auf Web nur wenn schon erlaubt!) */
export function refreshAlerts(): void {
  const mode = getAlertMode();
  if (isNative) {
    applyAlertMode(mode, true).catch(() => {});
  } else if (mode !== "off" && isWebPushSupported() && Notification.permission === "granted") {
    applyAlertMode(mode, true).catch(() => {});
  }
}

/** Abonniert persoenliche Push-Topics fuer verbundene Wallets (z.B. gezielte 1v1-Duell-Herausforderungen) */
export async function subscribePlayerTopics(owners: string[]): Promise<void> {
  if (owners.length === 0) return;
  const validTopics = owners
    .map((o) => o.toLowerCase())
    .filter((clean) => /^0x[0-9a-f]{40}$/.test(clean))
    .map((clean) => `player-${clean}`);
  if (validTopics.length === 0) return;

  if (isNative) {
    try {
      const perm = await FirebaseMessaging.checkPermissions();
      if (perm.receive !== "granted") return;
      for (const topic of validTopics) {
        await FirebaseMessaging.subscribeToTopic({ topic }).catch(() => {});
      }
    } catch {
      /* still ignorieren */
    }
    return;
  }

  // Web-Push (iOS PWA / Browser): nur still abonnieren, wenn Permission bereits erteilt wurde
  if (isWebPushSupported() && Notification.permission === "granted") {
    try {
      const fcmToken = await getWebFcmToken(false);
      if (fcmToken) await webTopicOp("subscribe", fcmToken, validTopics);
    } catch {
      /* still ignorieren */
    }
  }
}

import { FirebaseMessaging, Importance } from "@capacitor-firebase/messaging";
import { encodeGeohash } from "../../api/_geohash";
import { isNative } from "../native";

/**
 * Turnier-Benachrichtigungen der Handy-App (Firebase Cloud Messaging, nur Android-App).
 * Die App meldet sich bei Themen an, der Server (api/notify-tournament.ts) sendet an diese Themen:
 *   zone-<4 Zeichen Geohash>  -> Turniere in der eigenen ~20-40-km-Zelle ("Alle" und "Nur in der Naehe")
 *   turniere-alle             -> alle uebrigen Turniere (nur "Alle")
 * Die Zone stammt vom Standort beim letzten Oeffnen der App (kein Hintergrund-GPS).
 */
export type AlertMode = "all" | "near" | "off";

const MODE_KEY = "bdl-turnier-alarm";
const ZONE_KEY = "bdl-turnier-zone";
const ALL_TOPIC = "turniere-alle";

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

/** Standard "Alle", damit die Demo ohne Einstellen funktioniert */
export const getAlertMode = (): AlertMode => (read(MODE_KEY) as AlertMode | null) ?? "all";
export const getAlertZone = (): string | null => read(ZONE_KEY);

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

/**
 * Einstellung anwenden: Berechtigung holen, Zone bestimmen, Themen an-/abmelden.
 * @returns Zone (oder null ohne Standort) – wirft, wenn Benachrichtigungen nicht erlaubt sind
 */
export async function applyAlertMode(mode: AlertMode): Promise<string | null> {
  if (!isNative) return null;
  const oldZone = getAlertZone();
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
    // Auch 3-Zeichen-Region abonnieren (z.B. u0q = Region Zuerich), damit "Nur in der Naehe" regionale Turniere erhaelt
    if (zone.length >= 4) await FirebaseMessaging.subscribeToTopic({ topic: `zone-${zone.slice(0, 3)}` }).catch(() => {});
  }
  if (mode === "all") await FirebaseMessaging.subscribeToTopic({ topic: ALL_TOPIC });
  else await FirebaseMessaging.unsubscribeFromTopic({ topic: ALL_TOPIC }).catch(() => {});
  write(MODE_KEY, mode);
  write(ZONE_KEY, zone);
  return zone;
}

/** Beim App-Start: gespeicherte Einstellung mit aktuellem Standort erneuern (Fehler still ignorieren) */
export function refreshAlerts(): void {
  if (!isNative) return;
  applyAlertMode(getAlertMode()).catch(() => {});
}

/** Abonniert persoenliche Push-Topics fuer verbundene Wallets (z.B. gezielte 1v1-Duell-Herausforderungen) */
export async function subscribePlayerTopics(owners: string[]): Promise<void> {
  if (!isNative || owners.length === 0) return;
  try {
    const perm = await FirebaseMessaging.checkPermissions();
    if (perm.receive !== "granted") return;
    for (const o of owners) {
      const clean = o.toLowerCase();
      if (/^0x[0-9a-f]{40}$/.test(clean)) {
        await FirebaseMessaging.subscribeToTopic({ topic: `player-${clean}` }).catch(() => {});
      }
    }
  } catch {
    /* still ignorieren */
  }
}

import { short } from "./components/common";

export const PLAYER_NICK_KEY = "bdl.player-nicknames.v1";

export function loadPlayerNicknames(): Record<string, string> {
  try {
    const raw = localStorage.getItem(PLAYER_NICK_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function savePlayerNicknames(map: Record<string, string>) {
  try {
    localStorage.setItem(PLAYER_NICK_KEY, JSON.stringify(map));
  } catch {
    /* ignorieren */
  }
}

/** Gibt den lokal gemerkten Spielernamen zurueck (falls gespeichert), sonst die gekuerzte Adresse. */
export function getPlayerName(addr?: string | null): string {
  if (!addr) return "";
  const nick = loadPlayerNicknames()[addr.toLowerCase()]?.trim();
  return nick || short(addr);
}

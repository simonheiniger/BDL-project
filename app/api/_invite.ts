// Einladungscodes: BDL-<Nummer>-<Pruefteil>. Der Pruefteil ist ein HMAC der Nummer, es muss also keine Code-Liste
// gespeichert werden; nur eingeloeste Nummern merkt sich der Speicher (api/gas.ts).
// Codes erzeugen: scripts/invite-codes.ts
import { createHmac, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // ohne I, L, O, 0, 1 (Verwechslung beim Abtippen)
const LEN = 10;

export function makeInvite(secret: string, n: number): string {
  const mac = createHmac("sha256", secret).update(`bdl-invite:${n}`).digest();
  let check = "";
  for (let i = 0; i < LEN; i++) check += ALPHABET[mac.readUInt16BE(i * 2) % ALPHABET.length];
  return `BDL-${n}-${check}`;
}

/** Nummer eines gueltigen Codes, sonst null */
export function readInvite(secret: string, code: string): number | null {
  const m = /^BDL-(\d{1,6})-([A-Z2-9]{10})$/.exec(code.trim().toUpperCase());
  if (!m) return null;
  const n = Number(m[1]);
  const a = Buffer.from(makeInvite(secret, n));
  const b = Buffer.from(`BDL-${n}-${m[2]}`);
  return a.length === b.length && timingSafeEqual(a, b) ? n : null;
}

/** Codes aus der App zaehlen ab hier; darunter bleibt Platz fuer scripts/invite-codes.ts */
export const APP_START = 1000;

/** Unterschrift fuer "Einladungen verwalten" (gleich wie src/invite.ts) */
export const inviteAdminMessage = (chainId: number, until: number) =>
  `BDL Pets – Einladungen verwalten\nNetz: ${chainId}\nGültig bis: ${until}`;

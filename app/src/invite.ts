import { API_BASE, isNative } from "./native";

const KEY = "bdl.invite";

/** Code aus dem Einladungslink (/?invite=BDL-…) merken, bis die Wallet verbunden ist */
export function savedInvite(): string {
  try {
    const url = new URL(location.href);
    const fromUrl = url.searchParams.get("invite");
    if (fromUrl) {
      localStorage.setItem(KEY, fromUrl.slice(0, 40));
      url.searchParams.delete("invite");
      history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function clearInvite() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* privater Modus */
  }
}

/** In der Handy-App ist die eigene Adresse https://localhost -> dort die oeffentliche Domain nehmen */
export const inviteLink = (code: string) => `${isNative ? API_BASE : location.origin}/?invite=${encodeURIComponent(code)}`;

/** Muss mit api/_invite.ts uebereinstimmen */
export const inviteAdminMessage = (chainId: number, until: number) =>
  `BDL Pets – Einladungen verwalten\nNetz: ${chainId}\nGültig bis: ${until}`;

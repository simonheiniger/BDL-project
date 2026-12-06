import { API_BASE } from "./native";

export type RevealResult = { hash: string | null; tier?: number; itemId?: number; rarity?: number };

/**
 * 2. Schritt des Commit-Reveal ueber den Server (api/reveal.ts): Der Bot sendet hatch/open und bezahlt das Gas,
 * der Spieler bestaetigt in MetaMask nur den Kauf. Zufall = Hash des Kauf-Blocks, der Bot kann nichts aendern.
 * Wirft bei Fehler -> Aufrufer faellt auf die Wallet-Transaktion zurueck.
 */
export async function revealViaBot(kind: "egg" | "box" | "box2", id: bigint, chainId: number): Promise<RevealResult> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetch(`${API_BASE}/api/reveal`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, id: id.toString(), chainId }),
    });
    const body = (await r.json().catch(() => ({}))) as RevealResult & { error?: string; retry?: boolean };
    if (r.ok) return body;
    // Paralleler Reveal war schneller -> nochmal fragen, dann liefert der Server das Ergebnis-Event
    if (!body.retry) throw new Error(body.error ?? `reveal ${r.status}`);
  }
  throw new Error("reveal: kein Ergebnis");
}

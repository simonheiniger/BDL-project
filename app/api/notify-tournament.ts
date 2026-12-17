// Push-Benachrichtigung fuer neue Turniere (Firebase Cloud Messaging, HTTP v1 API – ohne firebase-admin).
// Die Web-App ruft diese Function nach Arena.createTournament mit dem Transaktions-Hash auf. Wir lesen das
// TournamentCreated-Event selbst aus der Chain (nichts vom Aufrufer wird geglaubt) und senden an zwei FCM-Themen:
//   zone-<4 Zeichen Geohash>  -> "Turnier in deiner Naehe!"   (Handys in dieser ~20-40-km-Zelle)
//   turniere-alle (ohne Zone) -> "Neues Turnier"              (Handys mit Einstellung "Alle")
// Die Handy-App meldet sich selbst bei den Themen an (src/companion/turnierPush.ts); der Server speichert nichts.
//
// Env: FIREBASE_SERVICE_ACCOUNT (JSON des Dienstkontos), optional BDL_RPC_URL
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { createPublicClient, decodeEventLog, hexToString, http, isHash, parseAbiItem, type Address } from "viem";

const RPC_URL = process.env.BDL_RPC_URL ?? "http://185.48.228.49:8545";
const CHAIN_ID = 24888;
const MAX_AGE_S = 15 * 60; // nur frische Turniere melden -> alte Hashes koennen keine Nachrichten ausloesen

const deployments = JSON.parse(readFileSync(new URL("../src/contracts/deployments.json", import.meta.url), "utf8"));
const ARENA = (deployments[String(CHAIN_ID)]?.Arena as Address | undefined)?.toLowerCase();

const createdEvent = parseAbiItem(
  "event TournamentCreated(uint256 indexed id, bytes8 zone, uint64 start, uint64 end, uint96 entryFee, address host)",
);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

/** OAuth-Token fuer FCM: JWT mit dem Dienstkonto-Schluessel signieren und bei Google eintauschen */
async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const sig = createSign("RSA-SHA256").update(`${head}.${claim}`).sign(sa.private_key, "base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${sig}` }),
  });
  const body = (await res.json()) as { access_token?: string; error?: string };
  if (!body.access_token) throw new Error(`Google-Token: ${body.error ?? res.status}`);
  return body.access_token;
}

async function send(sa: ServiceAccount, token: string, target: { topic: string } | { condition: string }, title: string, body: string, tag: string) {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        ...target,
        notification: { title, body },
        // gleicher Tag -> doppelte Aufrufe ersetzen die Meldung statt eine zweite anzuzeigen
        android: { priority: "high", notification: { tag, channel_id: "turniere" } },
        webpush: {
          headers: { Urgency: "high" },
          notification: { title, body, icon: "/apple-touch-icon.png", badge: "/apple-touch-icon.png", tag },
          fcm_options: { link: "/" },
        },
      },
    }),
  });
  if (!res.ok) throw new Error(`FCM ${res.status}: ${await res.text()}`);
}

const ALLOWED_TOPIC = /^(turniere-alle|zone-[0-9b-hjkmnp-z]{2,4}|player-0x[0-9a-f]{40})$/;

/** Web-FCM-Token (iOS Safari PWA & Browser) bei einem oder mehreren FCM-Topics an-/abmelden */
async function manageWebTopics(
  oauthToken: string,
  op: "subscribe" | "unsubscribe",
  fcmToken: string,
  topics: string[],
) {
  const url =
    op === "subscribe"
      ? "https://iid.googleapis.com/iid/v1:batchAdd"
      : "https://iid.googleapis.com/iid/v1:batchRemove";
  const validTopics = topics.filter((t) => ALLOWED_TOPIC.test(t)).slice(0, 10);
  for (const topic of validTopics) {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${oauthToken}`,
        access_token_auth: "true",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        to: `/topics/${topic}`,
        registration_tokens: [fcmToken],
      }),
    });
    if (!res.ok) throw new Error(`IID ${op} ${topic} (${res.status}): ${await res.text()}`);
  }
}

const fmt = (sec: number) =>
  new Date(sec * 1000).toLocaleString("de-CH", { timeZone: "Europe/Zurich", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export async function POST(request: Request): Promise<Response> {
  const rawSa = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!rawSa) return json({ error: "Push nicht konfiguriert (FIREBASE_SERVICE_ACCOUNT fehlt)" }, 500);
  if (!ARENA) return json({ error: "kein Arena-Deployment fuer chainId 24888" }, 500);
  let sa: ServiceAccount;
  try {
    sa = JSON.parse(rawSa);
  } catch {
    return json({ error: "FIREBASE_SERVICE_ACCOUNT ist kein gueltiges JSON" }, 500);
  }

  let payload: { txHash?: string; op?: string; fcmToken?: string; topics?: string[] };
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    return json({ error: "invalid json" }, 400);
  }

  // Web-Push (iOS Safari PWA / Browser): Topic-Abo fuer Web-FCM-Token verwalten
  if (payload.op === "subscribe" || payload.op === "unsubscribe") {
    const fcmToken = typeof payload.fcmToken === "string" ? payload.fcmToken.trim() : "";
    const topics = Array.isArray(payload.topics) ? payload.topics.filter((x): x is string => typeof x === "string") : [];
    if (fcmToken.length < 20 || topics.length === 0) return json({ error: "fcmToken und topics erforderlich" }, 400);
    try {
      const oauth = await accessToken(sa);
      await manageWebTopics(oauth, payload.op, fcmToken, topics);
      return json({ ok: true });
    } catch (e) {
      return json({ error: (e as Error).message }, 502);
    }
  }

  const txHash = payload.txHash;
  if (!txHash || !isHash(txHash)) return json({ error: "txHash erforderlich" }, 400);

  const client = createPublicClient({ transport: http(RPC_URL) });
  const receipt = await client.getTransactionReceipt({ hash: txHash }).catch(() => null);
  if (!receipt || receipt.status !== "success") return json({ error: "Transaktion nicht gefunden oder fehlgeschlagen" }, 404);

  const log = receipt.logs.find((l) => l.address.toLowerCase() === ARENA);
  if (!log) return json({ error: "keine Arena-Transaktion" }, 400);
  let ev;
  try {
    ev = decodeEventLog({ abi: [createdEvent], data: log.data, topics: log.topics });
  } catch {
    return json({ error: "kein TournamentCreated-Event" }, 400);
  }
  const block = await client.getBlock({ blockNumber: receipt.blockNumber });
  if (Date.now() / 1000 - Number(block.timestamp) > MAX_AGE_S) return json({ error: "Turnier zu alt fuer eine Benachrichtigung" }, 409);

  const id = ev.args.id.toString();
  const zone = hexToString(ev.args.zone).replace(/\0+$/, "");
  const cell = zone.toLowerCase().slice(0, 4).replace(/[^0-9b-hjkmnp-z]/g, "");
  if (cell.length < 2) return json({ error: `ungueltige Zone ${zone}` }, 400);
  const text = `Turnier #${id} · Zone ${zone} · Start ${fmt(Number(ev.args.start))}`;
  const tag = `turnier-${id}`;

  try {
    const token = await accessToken(sa);
    await send(sa, token, { topic: `zone-${cell}` }, "🏟️ Turnier in deiner Nähe!", text, tag);
    await send(sa, token, { condition: `'turniere-alle' in topics && !('zone-${cell}' in topics)` }, "🏟️ Neues Turnier", text, tag);
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
  return json({ ok: true, id, zone });
}

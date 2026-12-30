// Gemeinsamer Speicher fuer Ranglisten: Upstash Redis / Vercel KV (REST-Pipeline).
// Env: UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (oder KV_REST_API_URL + KV_REST_API_TOKEN).
// Ohne Env: In-Memory (nur lokale Entwicklung, auf Vercel nicht verlaesslich).
// Unterstuetzt nur, was die Ranglisten brauchen: ZADD (GT), ZREVRANGE WITHSCORES, ZREVRANK, ZSCORE, SET NX EX, GET, INCR, DEL, EXPIRE.

type Cmd = (string | number)[];

const URL_ = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;

/** false: auf Vercel ohne Redis – jede Instanz haette ihren eigenen, fluechtigen Speicher */
export const kvPersistent = !!(URL_ && TOKEN) || !process.env.VERCEL;

const zsets = new Map<string, Map<string, number>>();
const strings = new Map<string, string>();

const sortedDesc = (key: string) => [...(zsets.get(key) ?? new Map()).entries()].sort((a, b) => b[1] - a[1]);

function memRun(cmd: Cmd): unknown {
  const [op, key, ...rest] = cmd.map(String);
  switch (op) {
    case "ZADD": {
      const gt = rest[0] === "GT";
      const [score, member] = gt ? rest.slice(1) : rest;
      const z = zsets.get(key) ?? new Map<string, number>();
      const cur = z.get(member);
      if (!gt || cur === undefined || Number(score) > cur) z.set(member, Number(score));
      zsets.set(key, z);
      return 1;
    }
    case "ZREVRANGE": {
      const list = sortedDesc(key).slice(Number(rest[0]), Number(rest[1]) + 1);
      return rest[2] === "WITHSCORES" ? list.flatMap(([m, s]) => [m, String(s)]) : list.map(([m]) => m);
    }
    case "ZREVRANK": {
      const i = sortedDesc(key).findIndex(([m]) => m === rest[0]);
      return i < 0 ? null : i;
    }
    case "ZSCORE": {
      const s = zsets.get(key)?.get(rest[0]);
      return s === undefined ? null : String(s);
    }
    case "ZCARD":
      return zsets.get(key)?.size ?? 0;
    case "SET": {
      if (rest.includes("NX") && strings.has(key)) return null;
      strings.set(key, rest[0]);
      return "OK";
    }
    case "GET":
      return strings.get(key) ?? null;
    case "DEL": {
      const had = strings.delete(key) || zsets.delete(key);
      return had ? 1 : 0;
    }
    case "INCR": {
      const n = Number(strings.get(key) ?? 0) + 1;
      strings.set(key, String(n));
      return n;
    }
    case "EXPIRE":
      return 1;
    default:
      throw new Error(`unsupported ${op}`);
  }
}

/** Mehrere Befehle in einem Aufruf ausfuehren, Ergebnisse in gleicher Reihenfolge */
export async function kv(cmds: Cmd[]): Promise<unknown[]> {
  if (cmds.length === 0) return []; // Upstash lehnt eine leere Pipeline mit 400 ab
  if (!URL_ || !TOKEN) return cmds.map(memRun);
  const r = await fetch(`${URL_}/pipeline`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error(`store ${r.status}`);
  const out = (await r.json()) as { result?: unknown; error?: string }[];
  return out.map((o) => {
    if (o.error) throw new Error(o.error);
    return o.result;
  });
}

/** ZREVRANGE ... WITHSCORES -> [{ member, score }] */
export function pairs(flat: unknown): { member: string; score: number }[] {
  const a = (flat as string[]) ?? [];
  const out: { member: string; score: number }[] = [];
  for (let i = 0; i + 1 < a.length; i += 2) out.push({ member: a[i], score: Number(a[i + 1]) });
  return out;
}

import { useEffect } from "react";
import { useChainId } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import { useChainQuery } from "../hooks";
import { API_BASE } from "../native";

const RETRY_MS = 60_000;
const lastTry = new Map<string, number>();

/** Auslosung beim Server anstossen (api/reveal.ts); der prueft selbst, ob das Turnier wirklich faellig ist */
export function useSettle(ids: string[]) {
  const chainId = useChainId();
  const qc = useQueryClient();
  const key = ids.join(",");
  useEffect(() => {
    for (const id of key ? key.split(",") : []) {
      const k = `${chainId}:${id}`;
      if (Date.now() - (lastTry.get(k) ?? 0) < RETRY_MS) continue;
      lastTry.set(k, Date.now());
      void fetch(`${API_BASE}/api/reveal`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "tournament", id, chainId }),
      })
        .then((r) => (r.ok ? (r.json() as Promise<{ status?: string }>) : null))
        .then((r) => {
          if (r?.status === "settled" || r?.status === "refunded") void qc.invalidateQueries({ queryKey: [chainId] });
        })
        .catch(() => {});
    }
  }, [chainId, key, qc]);
}

/** Auf jeder Seite: abgelaufene Turniere auslosen lassen. So braucht es keinen dauernd laufenden Server. */
export function AutoSettle() {
  const { data } = useChainQuery(["arenaDue"], async (pc, c) => {
    const n = Number((await pc.readContract({ ...c.Arena, functionName: "tournamentCount" })) as bigint);
    const ids = Array.from({ length: n }, (_, i) => BigInt(i + 1)).slice(-50);
    const rows = (await Promise.all(
      ids.map((id) => pc.readContract({ ...c.Arena, functionName: "tournaments", args: [id] })),
    )) as (readonly unknown[])[];
    const now = Date.now() / 1000 - 5;
    return ids.filter((_, i) => Number(rows[i][8]) === 2 || (Number(rows[i][8]) === 1 && Number(rows[i][2]) < now)).map(String);
  });
  useSettle(data ?? []);
  return null;
}

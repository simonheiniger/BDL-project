// Pet-Metadaten (tokenURI) mit geteiltem CDN-Cache.
// tokenURI rendert die Pixel-Art on-chain (~0.4 s pro Pet, der Kurs-Node arbeitet seriell). Ohne Cache zahlt das
// jeder Besucher selbst. Hier rendert der erste Besucher, alle weiteren bekommen das Ergebnis vom Vercel-CDN.
// Die URL enthaelt den Aussehens-Schluessel k (DNA, Level, angezogene Items, ...): aendert sich das Pet, aendert
// sich die URL -> Antwort darf "fuer immer" gecacht werden.

import { readFileSync } from "node:fs";
import { createPublicClient, http, type Abi, type Address } from "viem";

const UPSTREAM = process.env.BDL_RPC_URL ?? "http://185.48.228.49:8545";
const CHAIN = "24888";
const deployments = JSON.parse(readFileSync(new URL("../src/contracts/deployments.json", import.meta.url), "utf8"));
const abis = JSON.parse(readFileSync(new URL("../src/contracts/abis.json", import.meta.url), "utf8")) as Record<string, Abi>;
const dep = deployments[CHAIN] ?? {};
const pets = dep.PetNFT as Address | undefined;
const renderer = dep.PetRenderer as Address | undefined;
const wardrobe = dep.Wardrobe as Address | undefined;
const pc = createPublicClient({ transport: http(UPSTREAM, { timeout: 20_000 }) });

const CORS = { "access-control-allow-origin": "*" };
const json = (body: unknown, status: number, cache: string) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": cache, ...CORS },
  });

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  const k = url.searchParams.get("k") ?? "";
  if (!pets || !renderer || !/^\d{1,9}$/.test(id) || k.length > 400) return json({ error: "bad request" }, 400, "no-store");
  try {
    // k muss exakt dem aktuellen Zustand entsprechen (gleiches Format wie petMeta in src/hooks.ts),
    // sonst koennte jemand ein altes Bild unter einem kuenftigen Schluessel in den Cache legen
    const [pet, worn] = await Promise.all([
      pc.readContract({ address: pets, abi: abis.PetNFT, functionName: "getPet", args: [BigInt(id)] } as never) as Promise<{
        dna: bigint;
        level: number;
        generation: number;
        equipped: number;
      }>,
      wardrobe
        ? (pc.readContract({ address: wardrobe, abi: abis.Wardrobe, functionName: "equipped", args: [BigInt(id)] } as never) as Promise<number>)
        : 0,
    ]);
    const expected = `petmeta2:${renderer}:${pets}:${id}:${pet.dna}:${pet.level}:${pet.generation}:${pet.equipped}:${Number(worn)}`;
    if (k !== expected) return json({ error: "stale key" }, 409, "no-store");
    const uri = (await pc.readContract({ address: pets, abi: abis.PetNFT, functionName: "tokenURI", args: [BigInt(id)] } as never)) as string;
    const body = Buffer.from(uri.split(",")[1] ?? "", "base64").toString("utf8");
    JSON.parse(body); // nur gueltiges JSON cachen
    return json(body, 200, "public, max-age=31536000, s-maxage=31536000, immutable");
  } catch (e) {
    return json({ error: (e as Error).message.slice(0, 200) }, 502, "no-store");
  }
}

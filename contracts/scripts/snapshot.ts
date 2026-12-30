import { ethers } from "hardhat";
import fs from "fs";
import type { Snapshot } from "./migrate";

/** Snapshot-Datei von scripts/migrate.ts laden; OWNER_MAP=0xAlt=0xNeu,... ersetzt Besitzer (verlorene Wallets) */
export function readSnapshot(file: string): Snapshot {
  const snap = JSON.parse(fs.readFileSync(file, "utf8")) as Snapshot;
  const map = new Map<string, string>();
  for (const pair of (process.env.OWNER_MAP ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
    const [from, to] = pair.split("=").map((x) => ethers.getAddress(x.trim()));
    map.set(from, to);
  }
  const owner = (a: string) => map.get(ethers.getAddress(a)) ?? a;
  for (const list of [snap.pets, snap.houses, snap.walletItems, snap.caretakers]) for (const x of list) x.owner = owner(x.owner);
  snap.minters = snap.minters.map(owner);
  // Seit dem Ausfall der alten Chain konnte niemand pflegen -> lebende Pets starten satt.
  // Schon verhungerte (level 0) bleiben, wie sie waren.
  for (const s of snap.pets) if (Number(s.pet[2]) > 0) s.mood = 100;
  console.log(`Snapshot aus Datei: ${file} (${snap.pets.length} Pets, ${snap.houses.length} Haeuser)`);
  for (const [from, to] of map) console.log(`  Besitzer ${from} -> ${to}`);
  return snap;
}

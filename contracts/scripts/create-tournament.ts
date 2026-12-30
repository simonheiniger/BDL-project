import { ethers } from "hardhat";
import fs from "fs";
import path from "path";
import { load, zone, commitOf, SEED_DIR } from "./lib";

/**
 * Turnier anlegen. Seed wird lokal geheim gespeichert, nur der Hash geht on-chain (Commit).
 *
 *   ZONE=u0qnnw MINUTES=30 FEE=0.001 npx hardhat run scripts/create-tournament.ts --network localhost
 *
 * Auf dem Kurs-Netz werden danach die Handy-Apps per Push benachrichtigt (APP_URL, Standard: Live-App).
 */
async function main() {
  const { arena, chainId } = await load();
  const [organizer] = await ethers.getSigners();
  const geohash = process.env.ZONE ?? "u0qnnw"; // ZHAW Winterthur (Technikumstrasse)
  const minutes = BigInt(process.env.MINUTES ?? "30");
  const fee = ethers.parseEther(process.env.FEE ?? "0.00001");
  const host = process.env.HOST ?? organizer.address;

  const seed = ethers.hexlify(ethers.randomBytes(32));
  const now = BigInt((await ethers.provider.getBlock("latest"))!.timestamp);
  const rc = await (await arena.createTournament(zone(geohash), now, now + minutes * 60n, fee, commitOf(seed), host)).wait();
  const tid = await arena.tournamentCount();

  fs.mkdirSync(SEED_DIR, { recursive: true });
  fs.writeFileSync(path.join(SEED_DIR, `${chainId}-${tid}.txt`), seed);
  console.log(`Turnier #${tid} in Zone ${geohash}, ${minutes} min, Fee ${ethers.formatEther(fee)} ETH (tx ${rc!.hash})`);
  console.log(`Seed geheim gespeichert in seeds/${chainId}-${tid}.txt`);

  if (chainId === 84532n) {
    const app = process.env.APP_URL ?? "https://bdl-project.vercel.app";
    const res = await fetch(`${app}/api/notify-tournament`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ txHash: rc!.hash }),
    }).catch((e: Error) => ({ ok: false, text: async () => e.message }));
    console.log(res.ok ? "Push an die Handy-Apps gesendet" : `Push fehlgeschlagen: ${await res.text()}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

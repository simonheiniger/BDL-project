import { ethers } from "hardhat";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { WARDROBE_ITEMS } from "./items";

/**
 * Fuegt alle neuen Items aus WARDROBE_ITEMS zu Cosmetics2 hinzu und aktualisiert die Geschenkbox-Pools (GiftBoxes2).
 * Idempotent: ueberspringt bereits existierende Item-IDs.
 *
 *   npx hardhat run scripts/add-wardrobe-items.ts --network baseSepolia
 */
async function main() {
  const net = await ethers.provider.getNetwork();
  const chainId = String(net.chainId);
  const dep = JSON.parse(readFileSync(resolve(__dirname, "../../app/src/contracts/deployments.json"), "utf8"))[chainId];
  if (!dep?.Cosmetics2 || !dep?.GiftBoxes2) throw new Error(`Kein Cosmetics2/GiftBoxes2 fuer Chain ${chainId}`);

  const c2 = await ethers.getContractAt("Cosmetics", dep.Cosmetics2);
  const g2 = await ethers.getContractAt("GiftBoxes", dep.GiftBoxes2);
  const existing = Number(await c2.itemCount());
  console.log(`Cosmetics2 (${dep.Cosmetics2}) hat aktuell ${existing} Items, Ziel: ${WARDROBE_ITEMS.length}`);

  for (let i = existing; i < WARDROBE_ITEMS.length; i++) {
    const [name, price, supply, rarity, slot] = WARDROBE_ITEMS[i];
    await (await c2.addItem(name, ethers.parseEther(price), supply, rarity, rarity >= 2, slot)).wait();
    console.log(`  +${i + 1}: ${name} (Seltenheit ${rarity}, Slot ${slot}, Preis ${price} ETH)`);
  }

  await (await g2.syncPools()).wait();
  console.log("GiftBoxes2.syncPools() ausgefuehrt – alle neuen Items sind sofort im Shop & in den Boxen!");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

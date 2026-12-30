import { ethers } from "hardhat";
import { load } from "./lib";
import { updateAppFiles } from "./renderer";

/**
 * Neuen Marketplace (mit Kaufangeboten / Offers) deployen, ohne Pets oder Haeuser zu migrieren.
 * Aktualisiert deployments.json + abis.json automatisch.
 *
 *   npx hardhat run scripts/deploy-marketplace.ts --network baseSepolia
 */
async function main() {
  const { pets, chainId } = await load();
  const market = await ethers.deployContract("Marketplace", [await pets.getAddress()]);
  await market.waitForDeployment();
  const addr = await market.getAddress();
  console.log(`  Marketplace      ${addr}`);
  await updateAppFiles(chainId, { Marketplace: addr });
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

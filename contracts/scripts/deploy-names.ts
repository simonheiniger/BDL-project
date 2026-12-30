import { ethers } from "hardhat";
import { load } from "./lib";
import { updateAppFiles } from "./renderer";

/**
 * Rufnamen auf einem bestehenden Deployment nachruesten (ohne Migration der Pets):
 *   PetNames neben dem laufenden PetNFT deployen und in deployments.json + abis.json eintragen.
 *
 *   npx hardhat run scripts/deploy-names.ts --network baseSepolia
 */
async function main() {
  const { pets, chainId } = await load();
  const names = await ethers.deployContract("PetNames", [await pets.getAddress()]);
  await names.waitForDeployment();
  console.log(`  PetNames         ${await names.getAddress()}`);
  await updateAppFiles(chainId, { PetNames: await names.getAddress() });
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

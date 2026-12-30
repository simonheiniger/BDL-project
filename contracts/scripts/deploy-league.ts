import { ethers } from "hardhat";
import { load } from "./lib";
import { updateAppFiles } from "./renderer";

/**
 * Wochen-Liga (Preisgeld-Pot + soulbound Wochen-Trophaeen) neben dem laufenden Deployment nachruesten:
 *   npx hardhat run scripts/deploy-league.ts --network baseSepolia
 * Signer = Spiele-Server (GAME_ADDRESS, gleicher Schluessel wie PetGames/PetProgression).
 */
async function main() {
  const { pets, chainId } = await load();
  const signer = process.env.GAME_ADDRESS;
  if (!signer) throw new Error("GAME_ADDRESS fehlt (Adresse des Spiele-Server-Schluessels)");
  const league = await ethers.deployContract("WeeklyLeague", [await pets.getAddress(), signer]);
  await league.waitForDeployment();
  console.log(`  WeeklyLeague     ${await league.getAddress()}  (signer ${signer}, Woche ${await league.currentWeek()})`);
  await updateAppFiles(chainId, { WeeklyLeague: await league.getAddress() });
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

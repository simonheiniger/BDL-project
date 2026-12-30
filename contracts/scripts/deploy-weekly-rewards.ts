import { ethers } from "hardhat";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Deployed WeeklyRewards modular an bestehende Contracts (KEINE Migration von PetNFT/PetProgression noetig!):
 *   npx hardhat run scripts/deploy-weekly-rewards.ts --network baseSepolia
 *
 * Setzt:
 *   - PetNFT.setGameContract(weeklyRewards, true)
 *   - Aktualisiert app/src/contracts/deployments.json und app/src/contracts/abis.json
 */
async function main() {
  const [deployer] = await ethers.getSigners();
  const net = await ethers.provider.getNetwork();
  const chainId = String(net.chainId);

  const depPath = resolve(__dirname, "../../app/src/contracts/deployments.json");
  const abiPath = resolve(__dirname, "../../app/src/contracts/abis.json");
  const deployments = JSON.parse(readFileSync(depPath, "utf8"));
  const abis = JSON.parse(readFileSync(abiPath, "utf8"));
  const d = deployments[chainId];
  if (!d?.PetNFT) throw new Error(`Kein Deployment fuer Chain ${chainId} gefunden`);

  const oldGames = await ethers.getContractAt("PetGames", d.PetGames);
  const signerAddr: string = process.env.GAME_SIGNER ?? process.env.GAME_ADDRESS ?? (await oldGames.signer());

  console.log(`Deploye WeeklyRewards auf Chain ${chainId} mit Deployer ${deployer.address} (Signer: ${signerAddr})…`);
  const F = await ethers.getContractFactory("WeeklyRewards");
  const wr = await F.deploy(d.PetNFT, signerAddr);
  await wr.waitForDeployment();
  const wrAddr = await wr.getAddress();
  console.log("WeeklyRewards deployed:", wrAddr);

  const petNft = await ethers.getContractAt("PetNFT", d.PetNFT);
  await (await petNft.setGameContract(wrAddr, true)).wait();
  console.log("PetNFT.setGameContract ->", wrAddr, "freigeschaltet");

  d.WeeklyRewards = wrAddr;
  writeFileSync(depPath, JSON.stringify(deployments, null, 2));

  const artifact = JSON.parse(
    readFileSync(resolve(__dirname, "../artifacts/contracts/WeeklyRewards.sol/WeeklyRewards.json"), "utf8"),
  );
  abis.WeeklyRewards = artifact.abi;
  writeFileSync(abiPath, JSON.stringify(abis, null, 2));
  console.log("deployments.json & abis.json aktualisiert.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

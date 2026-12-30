import { ethers } from "hardhat";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Deployed PetProgression modular an bestehende Contracts (KEINE Migration von PetNFT/PetHouse noetig!):
 *   npx hardhat run scripts/deploy-progression.ts --network baseSepolia
 *
 * Setzt:
 *   - PetNFT.setGames(progression)
 *   - Cosmetics2.setMinter(progression, true)
 *   - Legt exklusive Belohnungs-Items in Cosmetics2 an (falls nicht gesetzt)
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
  if (!d?.PetNFT || !d?.PetHouse) throw new Error(`Kein Deployment fuer Chain ${chainId} gefunden`);

  const oldGames = await ethers.getContractAt("PetGames", d.PetGames);
  const signerAddr: string = process.env.GAME_SIGNER ?? (await oldGames.signer());
  const cosmetics2Addr: string = d.Cosmetics2 ?? ethers.ZeroAddress;

  console.log(`Deploye PetProgression auf Chain ${chainId} mit Deployer ${deployer.address} (Signer: ${signerAddr})…`);
  const F = await ethers.getContractFactory("PetProgression");
  const prog = await F.deploy(d.PetNFT, d.PetHouse, cosmetics2Addr, signerAddr);
  await prog.waitForDeployment();
  const progAddr = await prog.getAddress();
  console.log("PetProgression deployed:", progAddr);

  const petNft = await ethers.getContractAt("PetNFT", d.PetNFT);
  const currentGames: string = await petNft.games();
  if (currentGames === ethers.ZeroAddress) {
    await (await petNft.setGames(progAddr)).wait();
    console.log("PetNFT.setGames ->", progAddr);
    d.PetGames = progAddr;
  } else {
    try {
      await (await petNft.setGameContract(progAddr, true)).wait();
      console.log("PetNFT.setGameContract ->", progAddr, "freigeschaltet (zusätzlich zu", currentGames + ")");
    } catch {
      console.log("PetNFT.games bereits gesetzt:", currentGames, "(altes PetNFT ohne setGameContract)");
    }
  }

  if (cosmetics2Addr !== ethers.ZeroAddress) {
    const c2 = await ethers.getContractAt("Cosmetics", cosmetics2Addr);
    await (await c2.setMinter(progAddr, true)).wait();
    // Verwende vorhandene Anstecker-Items (Slot 1 = Anstecker in Cosmetics2) oder lege neue exklusive Items an
    const countBefore = Number(await c2.itemCount());
    // 10 = Medaille, 11 = Sheriffstern (bereits in Cosmetics2 vorhanden) – ansonsten neue exklusive BoxOnly-Items
    const streakItem = countBefore >= 10 ? 10 : 0;
    const playdateItem = countBefore >= 11 ? 11 : 0;
    const milestoneItems: [number, number, number, number] =
      countBefore >= 11 ? [10, 11, 10, 11] : [0, 0, 0, 0];
    await (await prog.setRewardItems(cosmetics2Addr, streakItem, playdateItem, milestoneItems)).wait();
    console.log("Cosmetics2 Minter + Reward-Items gesetzt:", { streakItem, playdateItem, milestoneItems });
  }

  d.PetProgression = progAddr;
  writeFileSync(depPath, JSON.stringify(deployments, null, 2));

  const artifact = JSON.parse(
    readFileSync(resolve(__dirname, "../artifacts/contracts/PetProgression.sol/PetProgression.json"), "utf8"),
  );
  abis.PetProgression = artifact.abi;
  writeFileSync(abiPath, JSON.stringify(abis, null, 2));
  console.log("deployments.json & abis.json aktualisiert.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

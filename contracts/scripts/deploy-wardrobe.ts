import { ethers } from "hardhat";
import { load } from "./lib";
import { deployWardrobeSuite } from "./wardrobe";
import { upgradeRenderer, updateAppFiles } from "./renderer";

/**
 * Kleiderschrank auf einem bestehenden Deployment nachruesten (ohne Migration der Pets):
 *   Cosmetics2 + 17 Items, Wardrobe, GiftBoxes2 + Boxen, dann neuer Renderer, der den Kleiderschrank mitzeichnet.
 *
 *   npx hardhat run scripts/deploy-wardrobe.ts --network baseSepolia
 */
async function main() {
  const { pets, chainId } = await load();
  const deploy = async (name: string, args: unknown[] = []) => {
    const c = await ethers.deployContract(name, args);
    await c.waitForDeployment();
    console.log(`  ${name.padEnd(16)} ${await c.getAddress()}`);
    return c;
  };
  const { cosmetics2, wardrobe, gifts2 } = await deployWardrobeSuite(deploy, await pets.getAddress());
  const rendererAddrs = await upgradeRenderer(pets, await wardrobe.getAddress());
  await updateAppFiles(chainId, {
    Cosmetics2: await cosmetics2.getAddress(),
    Wardrobe: await wardrobe.getAddress(),
    GiftBoxes2: await gifts2.getAddress(),
    ...rendererAddrs,
  });
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

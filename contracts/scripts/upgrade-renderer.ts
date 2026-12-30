import fs from "fs";
import path from "path";
import { load } from "./lib";
import { upgradeRenderer, updateAppFiles } from "./renderer";

/**
 * Neue Kunst ohne Neu-Deploy der Pets: PetDecor + Sprites + PetFur + PetWear + PetRenderer deployen und per
 * PetNFT.setRenderer() umschalten. DNA, Stats, Besitz und Inventar bleiben unveraendert.
 * Braucht den Kleiderschrank (Wardrobe) aus deployments.json – auf einem alten Stand zuerst deploy-wardrobe.ts.
 *
 *   npx hardhat run scripts/upgrade-renderer.ts --network baseSepolia
 */
async function main() {
  const { pets, chainId } = await load();
  const dep = JSON.parse(fs.readFileSync(path.join(__dirname, "../../app/src/contracts/deployments.json"), "utf8"))[
    chainId.toString()
  ];
  if (!dep.Wardrobe) throw new Error("Kein Wardrobe-Deployment – zuerst scripts/deploy-wardrobe.ts ausfuehren");
  await updateAppFiles(chainId, await upgradeRenderer(pets, dep.Wardrobe));
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

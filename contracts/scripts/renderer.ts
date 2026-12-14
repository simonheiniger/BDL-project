import { ethers, artifacts } from "hardhat";
import fs from "fs";
import path from "path";
import { ARTIFACT } from "./deploy";

const DEP_FILE = path.join(__dirname, "../../app/src/contracts/deployments.json");

/**
 * Renderer-Paket neu deployen (PetDecor, Sprites, PetFur, PetWear, PetRenderer) und per PetNFT.setRenderer()
 * umschalten. DNA, Stats, Besitz und Inventar bleiben unveraendert.
 */
export async function upgradeRenderer(pets: any, wardrobe: string) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const decor = await ethers.deployContract("PetDecor");
  const bodies = await ethers.deployContract("SpriteBodies", [await (await ethers.deployContract("SpriteBodies2")).getAddress()]);
  const extras = await ethers.deployContract("SpriteExtras");
  const spriteCosmetics = await ethers.deployContract("SpriteCosmetics");
  const fur = await ethers.deployContract("PetFur");
  const wear = await ethers.deployContract("PetWear");
  await Promise.all([decor, bodies, extras, spriteCosmetics, fur, wear].map((c) => c.waitForDeployment()));
  const renderer = await ethers.deployContract("PetRenderer", [
    await decor.getAddress(),
    await bodies.getAddress(),
    await extras.getAddress(),
    await spriteCosmetics.getAddress(),
    await fur.getAddress(),
    await wear.getAddress(),
    wardrobe,
  ]);
  await renderer.waitForDeployment();
  const old = await pets.renderer();
  await (await pets.setRenderer(await renderer.getAddress())).wait();
  console.log(`Renderer ${old} -> ${await renderer.getAddress()}`);
  return { PetRenderer: await renderer.getAddress(), PetFur: await fur.getAddress(), PetWear: await wear.getAddress() };
}

/** Adressen in deployments.json ergaenzen und die zugehoerigen ABIs in abis.json schreiben */
export async function updateAppFiles(chainId: bigint, addresses: Record<string, string>) {
  const all = JSON.parse(fs.readFileSync(DEP_FILE, "utf8"));
  Object.assign(all[chainId.toString()], addresses);
  fs.writeFileSync(DEP_FILE, JSON.stringify(all, null, 2));
  const abiFile = path.join(path.dirname(DEP_FILE), "abis.json");
  const abis = JSON.parse(fs.readFileSync(abiFile, "utf8"));
  for (const name of Object.keys(addresses)) {
    if (name === "PetFur" || name === "PetWear") continue; // App liest diese nicht direkt
    abis[name] = (await artifacts.readArtifact(ARTIFACT[name] ?? name)).abi;
  }
  fs.writeFileSync(abiFile, JSON.stringify(abis, null, 2));
  console.log("deployments.json + abis.json aktualisiert");
}

import { ethers } from "hardhat";
import type { BaseContract } from "ethers";
import { WARDROBE_ITEMS, WARDROBE_BOXES } from "./items";

type Deploy = (name: string, args?: unknown[]) => Promise<BaseContract>;

/**
 * Kleiderschrank-Paket neben einem bestehenden PetNFT deployen:
 *   Cosmetics2 (zweite Instanz des Cosmetics-Contracts mit den neuen Items), Wardrobe (3 Slots pro Pet),
 *   GiftBoxes2 (zweite Box-Reihe, Minter auf Cosmetics2).
 * Danach braucht es einen PetRenderer mit der Wardrobe-Adresse (deploy.ts bzw. upgrade-renderer.ts).
 */
export async function deployWardrobeSuite(deploy: Deploy, petsAddress: string) {
  const cosmetics2 = await deploy("Cosmetics", ["https://bdl-pets.local/wardrobe/{id}.json"]);
  const any = (c: unknown) => c as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const [name, price, supply, rarity, slot] of WARDROBE_ITEMS) {
    await (await any(cosmetics2).addItem(name, ethers.parseEther(price), supply, rarity, rarity >= 2, slot)).wait();
  }
  const wardrobe = await deploy("Wardrobe", [petsAddress, await cosmetics2.getAddress()]);
  const gifts2 = await deploy("GiftBoxes", [petsAddress, await cosmetics2.getAddress()]);
  await (await any(cosmetics2).setMinter(await gifts2.getAddress(), true)).wait();
  await (await any(gifts2).syncPools()).wait();
  for (const [name, price, odds] of WARDROBE_BOXES) {
    await (await any(gifts2).addBox(name, ethers.parseEther(price), odds)).wait();
  }
  return { cosmetics2, wardrobe, gifts2 };
}

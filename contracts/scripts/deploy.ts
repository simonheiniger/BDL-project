import { deployWardrobeSuite } from "./wardrobe";
import { ethers, network, artifacts } from "hardhat";
import fs from "fs";
import path from "path";

/**
 * Deployt alle Contracts und schreibt Adressen + ABIs nach app/src/contracts/ (fuer das Frontend).
 *
 *   npx hardhat run scripts/deploy.ts --network localhost
 *   npx hardhat run scripts/deploy.ts --network baseSepolia
 *
 * Env (optional):
 *   COOLDOWN       Sekunden zwischen Aktionen   (Default 0 = Demo; Produktion 14400 = 4h)
 *   MAX_PER_DAY    Aktionen pro Tag             (Default 1000 = Demo; Produktion 6)
 *   CHECKIN_ADDRESS Adresse des Check-in-Signers (Default: Hardhat-Account #5, nur lokal!)
 */
const HARDHAT_ACCOUNT_5 = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc";
const HARDHAT_ACCOUNT_6 = "0x976EA74026E726554dB657fA54763abd0C3a0aa9"; // lokaler Spiele-Signer (oeffentlicher Testkey!)
const OUT_DIR = path.join(__dirname, "../../app/src/contracts");

/** Alle Contracts deployen und verknuepfen (auch von scripts/migrate.ts genutzt). Gibt die Contracts zurueck. */
export async function deploySuite() {
  const [deployer] = await ethers.getSigners();
  const { chainId } = await ethers.provider.getNetwork();
  const cooldown = BigInt(process.env.COOLDOWN ?? "0");
  const maxPerDay = BigInt(process.env.MAX_PER_DAY ?? "1000");
  // Echte Signer-Keys (contracts/.env) nur auf dem Testnetz; lokal signieren die Dev-Server mit den Hardhat-Testkeys
  const live = network.name === "baseSepolia";
  const checkinSigner = (live && process.env.CHECKIN_ADDRESS) || HARDHAT_ACCOUNT_5;
  const gameSigner = (live && process.env.GAME_ADDRESS) || HARDHAT_ACCOUNT_6;
  console.log(`Deploy auf ${network.name} (chainId ${chainId}) als ${deployer.address}`);
  console.log(`cooldown=${cooldown}s maxPerDay=${maxPerDay} checkinSigner=${checkinSigner}`);

  const deploy = async (name: string, args: unknown[] = []) => {
    const c = await ethers.deployContract(name, args);
    await c.waitForDeployment();
    console.log(`  ${name.padEnd(16)} ${await c.getAddress()}`);
    return c;
  };

  const registry = await deploy("ERC6551Registry");
  const accountImpl = await deploy("PetAccount");
  const pets = await deploy("PetNFT", [
    await registry.getAddress(),
    await accountImpl.getAddress(),
    ethers.parseEther("0.0001"),
    cooldown,
    maxPerDay,
  ]);
  const names = await deploy("PetNames", [await pets.getAddress()]);
  const decor = await deploy("PetDecor");
  const bodies = await deploy("SpriteBodies", [await (await deploy("SpriteBodies2")).getAddress()]);
  const extras = await deploy("SpriteExtras");
  const spriteCosmetics = await deploy("SpriteCosmetics");
  const fur = await deploy("PetFur");
  const wear = await deploy("PetWear");
  // Kleiderschrank: zweiter Cosmetics-Contract + Wardrobe + zweite Box-Reihe (Renderer liest Wardrobe)
  const { cosmetics2, wardrobe, gifts2 } = await deployWardrobeSuite(deploy, await pets.getAddress());
  const renderer = await deploy("PetRenderer", [
    await decor.getAddress(),
    await bodies.getAddress(),
    await extras.getAddress(),
    await spriteCosmetics.getAddress(),
    await fur.getAddress(),
    await wear.getAddress(),
    await wardrobe.getAddress(),
  ]);
  const cosmetics = await deploy("Cosmetics", ["https://bdl-pets.local/cosmetics/{id}.json"]);
  const trophy = await deploy("Trophy");
  const arena = await deploy("Arena", [await pets.getAddress(), await trophy.getAddress(), checkinSigner]);
  const market = await deploy("Marketplace", [await pets.getAddress()]);
  const houses = await deploy("PetHouse");

  await (await (pets as any).setGameContracts(await cosmetics.getAddress(), await trophy.getAddress())).wait();
  await (await (houses as any).setPets(await pets.getAddress())).wait();
  await (await (pets as any).setHouses(await houses.getAddress())).wait();
  // Optional: weitere Haus-Minter (z.B. Teampartner), kommagetrennt. Spaeter auch ueber /admin verwaltbar.
  for (const m of (process.env.HOUSE_MINTERS ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
    await (await (houses as any).setMinter(m, true)).wait();
    console.log("  Haus-Minter:", m);
  }
  // Minispiele: Gutscheine signiert der Spiele-Server (GAME_ADDRESS = eigener Key, nie der Deploy-Key)
  const games = await deploy("PetGames", [await pets.getAddress(), gameSigner]);
  await (await (pets as any).setGames(await games.getAddress())).wait();
  await (await (pets as any).setWardrobe(await wardrobe.getAddress())).wait();
  await (await (pets as any).setRenderer(await renderer.getAddress())).wait();
  await (await (trophy as any).setRoles(await arena.getAddress(), await pets.getAddress())).wait();

  // Reihenfolge = Item-ID 1..32; SpriteCosmetics.cosmetic(id) zeichnet genau diese Items (art/build-sprites.mjs)
  // Seltenheit 0 Common, 1 Rare, 2 Epic, 3 Legendary. Epic/Legendary gibt es nur aus Geschenkboxen.
  // Slot: wo das Item sitzt; pro Slot traegt ein Pet ein Item, alle vier gleichzeitig
  const C = 0, R = 1, E = 2, L = 3;
  const KOPF = 0, GESICHT = 1, HALS = 2, RUECKEN = 3; // Slot 2 heisst in der App "Koerper"
  const shop: [string, string, number, number, number][] = [
    ["Zylinder", "0.00002", 1000, C, KOPF],
    ["Sonnenbrille", "0.00001", 1000, C, GESICHT],
    ["Krone", "0", 100, E, KOPF],
    ["Schal", "0.00001", 1000, C, HALS],
    ["Fluegel", "0", 25, L, RUECKEN],
    ["Schleife", "0.00001", 1000, C, KOPF],
    ["Baseballcap", "0.00001", 1000, C, KOPF],
    ["Stirnband", "0.00001", 1000, C, KOPF],
    ["Fliege", "0.00001", 1000, C, HALS],
    ["Halsband", "0.00001", 1000, C, HALS],
    ["Ohrblume", "0.00001", 1000, C, KOPF],
    ["Partyhut", "0.00002", 1000, C, KOPF],
    ["Wollmuetze", "0.00002", 1000, C, KOPF],
    ["Nerdbrille", "0.00002", 1000, C, GESICHT],
    ["Piratenhut", "0.00005", 300, R, KOPF],
    ["Kopfhoerer", "0.00005", 300, R, KOPF],
    ["Monokel", "0.00005", 300, R, GESICHT],
    ["Cowboyhut", "0.00005", 300, R, KOPF],
    ["Zauberhut", "0.00005", 300, R, KOPF],
    ["Bandana", "0.00004", 300, R, KOPF],
    ["Herzbrille", "0.00004", 300, R, GESICHT],
    ["Matrosenmuetze", "0.00004", 300, R, KOPF],
    ["Kochmuetze", "0.00004", 300, R, KOPF],
    ["Goldkette", "0.00006", 300, R, HALS],
    ["Wikingerhelm", "0", 100, E, KOPF],
    ["Ritterhelm", "0", 100, E, KOPF],
    ["Umhang", "0", 100, E, RUECKEN],
    ["Astronautenhelm", "0", 100, E, KOPF],
    ["Teufelshoerner", "0", 100, E, KOPF],
    ["Heiligenschein", "0", 25, L, KOPF],
    ["Drachenfluegel", "0", 25, L, RUECKEN],
    ["Diamantkrone", "0", 25, L, KOPF],
  ];
  for (const [name, price, supply, rarity, slot] of shop) {
    await (await (cosmetics as any).addItem(name, ethers.parseEther(price), supply, rarity, rarity >= E, slot)).wait();
  }

  // Geschenkboxen: Chancen in Basispunkten (Common, Rare, Epic, Legendary)
  const gifts = await deploy("GiftBoxes", [await pets.getAddress(), await cosmetics.getAddress()]);
  await (await (cosmetics as any).setMinter(await gifts.getAddress(), true)).wait();
  await (await (gifts as any).syncPools()).wait();
  const boxes: [string, string, [number, number, number, number]][] = [
    ["Spielzeugkiste", "0.00001", [7000, 2200, 700, 100]],
    ["Modebox", "0.00003", [4500, 3500, 1600, 400]],
    ["Koenigsschatz", "0.0001", [1500, 4000, 3300, 1200]],
  ];
  for (const [name, price, odds] of boxes) {
    await (await (gifts as any).addBox(name, ethers.parseEther(price), odds)).wait();
  }

  const addresses = {
    ERC6551Registry: await registry.getAddress(),
    PetAccount: await accountImpl.getAddress(),
    PetNFT: await pets.getAddress(),
    PetRenderer: await renderer.getAddress(),
    Cosmetics: await cosmetics.getAddress(),
    Trophy: await trophy.getAddress(),
    Arena: await arena.getAddress(),
    Marketplace: await market.getAddress(),
    PetHouse: await houses.getAddress(),
    PetGames: await games.getAddress(),
    GiftBoxes: await gifts.getAddress(),
    Cosmetics2: await cosmetics2.getAddress(),
    Wardrobe: await wardrobe.getAddress(),
    GiftBoxes2: await gifts2.getAddress(),
    PetNames: await names.getAddress(),
  };
  return { addresses, chainId, pets, houses, cosmetics, trophy, gifts, names };
}

/** Adressen + ABIs fuer das Frontend nach app/src/contracts/ schreiben */
/** Zweite Instanzen nutzen den Code (und die ABI) eines bestehenden Contracts */
export const ARTIFACT: Record<string, string> = { Cosmetics2: "Cosmetics", GiftBoxes2: "GiftBoxes" };

export async function writeAppFiles(chainId: bigint, addresses: Record<string, string>) {
  // Adressen pro chainId sammeln (lokal + Kurs-Testnetz koennen parallel existieren)
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const depFile = path.join(OUT_DIR, "deployments.json");
  const all = fs.existsSync(depFile) ? JSON.parse(fs.readFileSync(depFile, "utf8")) : {};
  all[chainId.toString()] = { network: network.name, deployedAt: new Date().toISOString(), ...addresses };
  fs.writeFileSync(depFile, JSON.stringify(all, null, 2));

  const abis: Record<string, unknown> = {};
  for (const name of Object.keys(addresses)) abis[name] = (await artifacts.readArtifact(ARTIFACT[name] ?? name)).abi;
  fs.writeFileSync(path.join(OUT_DIR, "abis.json"), JSON.stringify(abis, null, 2));
  console.log(`-> ${path.relative(process.cwd(), depFile)} + abis.json geschrieben`);
}

async function main() {
  const { addresses, chainId } = await deploySuite();
  await writeAppFiles(chainId, addresses);
}

// Nur direkt ausgefuehrt deployen, nicht beim Import aus migrate.ts
if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}

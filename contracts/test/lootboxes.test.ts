import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, mine } from "@nomicfoundation/hardhat-network-helpers";
import { deployAll, mintEgg, mintPet, care, mintHouse } from "./fixture";

const fast = () => deployAll();
const decodeUri = (uri: string) => JSON.parse(Buffer.from(uri.split(",")[1], "base64").toString());

describe("Ei kaufen + Ausbruethen (Commit-Reveal)", () => {
  it("Ei ist ungeschluepft: keine DNA, Pflege/Anziehen/Fusion gesperrt, Bild = Mystery-Ei", async () => {
    const { pets, alice } = await loadFixture(fast);
    const { id } = await mintEgg(pets, alice);
    expect(await pets.eggBlock(id)).to.be.gt(0n);
    expect((await pets.getPet(id)).dna).to.equal(0n);
    await expect(care(pets, alice, id)).to.be.revertedWithCustomError(pets, "NotHatched");
    await expect(pets.connect(alice).equip(id, 0)).to.be.revertedWithCustomError(pets, "NotHatched");
    expect(decodeUri(await pets.tokenURI(id)).name).to.equal(`Mystery-Ei #${id}`);
  });

  it("Ausbruethen erst ab dem naechsten Block, nur einmal; danach normal pflegbar", async () => {
    const { pets, alice, bob } = await loadFixture(fast);
    const house = await mintHouseFor(pets, alice.address);
    await ethers.provider.send("evm_setAutomine", [false]);
    const buy = await pets.connect(alice).mint(house, { value: ethers.parseEther("0.01"), gasLimit: 3_000_000 });
    const early = await pets.connect(alice).hatch(1n, { gasLimit: 3_000_000 });
    await mine(1);
    await ethers.provider.send("evm_setAutomine", [true]);
    await buy.wait();
    // gleicher Block wie der Kauf -> TooEarly
    const failed = await early.wait().then(() => false, () => true);
    expect(failed).to.equal(true);
    expect(await pets.eggBlock(1n)).to.be.gt(0n);
    // jeder darf ausbruethen (Ergebnis haengt nicht vom Aufrufer ab)
    await expect(pets.connect(bob).hatch(1n)).to.emit(pets, "Hatched");
    await expect(pets.connect(alice).hatch(1n)).to.be.revertedWithCustomError(pets, "AlreadyHatched");
    expect((await pets.getPet(1n)).dna).to.not.equal(0n);
    await expect(care(pets, alice, 1n)).to.emit(pets, "Interacted");
  });

  it("gewuerfelte Seltenheit stimmt mit dem Bild ueberein, Verteilung plausibel", async () => {
    const { pets, alice, renderer } = await loadFixture(fast);
    const houses = await ethers.getContractAt("PetHouse", await pets.houses());
    const counts = [0, 0, 0, 0];
    let house = 0n;
    for (let i = 0; i < 60; i++) {
      if (i % 5 === 0) house = await mintHouseFor(pets, alice.address);
      const { id, tier } = await mintPet(pets, alice, house);
      counts[tier]++;
      const p = await pets.getPet(id);
      expect(await renderer.tierOf(p.dna)).to.equal(tier);
      for (const s of p.stats) expect(s).to.be.within(5n, 15n);
      // reinrassig bleibt
      const g = (k: bigint) => (p.dna >> (16n * k)) & 0xffffn;
      expect(g(2n)).to.equal(g(1n));
      expect(g(7n)).to.equal(g(1n));
      const seltenheit = decodeUri(await pets.tokenURI(id)).attributes.find((a: any) => a.trait_type === "Seltenheit").value;
      expect(seltenheit).to.equal(["Common", "Rare", "Epic", "Legendary"][tier]);
    }
    expect(counts[0]).to.be.gt(counts[3]); // Common deutlich haeufiger als Legendary
    void houses;
  });

  it("nach > 256 Bloecken: neu scharf stellen statt Null-Zufall", async () => {
    const { pets, alice } = await loadFixture(fast);
    const { id } = await mintEgg(pets, alice);
    await mine(300);
    await expect(pets.hatch(id)).to.emit(pets, "HatchRearmed");
    expect((await pets.getPet(id)).dna).to.equal(0n);
    await expect(pets.hatch(id)).to.emit(pets, "Hatched");
  });

  it("Odds summieren sich auf 100 %", async () => {
    const { pets } = await loadFixture(fast);
    const o = await pets.hatchOdds();
    expect(o.reduce((a, b) => a + b, 0n)).to.equal(10_000n);
  });
});

describe("Geschenkboxen", () => {
  it("kaufen -> oeffnen: Item landet im Rucksack des Pets", async () => {
    const { pets, alice, gifts, cosmetics } = await loadFixture(fast);
    const { id, account } = await mintPet(pets, alice);
    await expect(gifts.connect(alice).buy(1, id, { value: 1n })).to.be.revertedWithCustomError(gifts, "WrongPayment");
    await expect(gifts.connect(alice).buy(1, id, { value: ethers.parseEther("0.001") })).to.emit(gifts, "BoxBought");
    expect(await gifts.ticketsOf(alice.address)).to.deep.equal([1n]);
    const rc = await (await gifts.open(1)).wait();
    const ev = rc!.logs.map((l) => gifts.interface.parseLog(l)).find((e) => e?.name === "BoxOpened")!;
    const itemId = ev.args.itemId as bigint;
    expect(itemId).to.be.gt(0n);
    expect(await cosmetics.balanceOf(account, itemId)).to.equal(1n);
    const [, , , , rarity] = await cosmetics.items(itemId);
    expect(rarity).to.equal(ev.args.rarity);
    await expect(gifts.open(1)).to.be.revertedWithCustomError(gifts, "AlreadyOpened");
  });

  it("nur fuer eigene Pets, nicht im gleichen Block oeffnen, Re-Arm nach 256 Bloecken", async () => {
    const { pets, alice, bob, gifts } = await loadFixture(fast);
    const { id } = await mintPet(pets, alice);
    await expect(gifts.connect(bob).buy(1, id, { value: ethers.parseEther("0.001") })).to.be.revertedWithCustomError(gifts, "NotPetOwner");
    await gifts.connect(alice).buy(1, id, { value: ethers.parseEther("0.001") });
    await mine(300);
    await expect(gifts.open(1)).to.emit(gifts, "BoxRearmed");
    await expect(gifts.open(1)).to.emit(gifts, "BoxOpened");
  });

  it("Box-Only-Items nicht direkt kaufbar, mintTo nur fuer Minter", async () => {
    const { pets, alice, cosmetics } = await loadFixture(fast);
    const { account } = await mintPet(pets, alice);
    await expect(cosmetics.connect(alice).buy(4, 1, account, { value: 0n })).to.be.revertedWithCustomError(cosmetics, "BoxOnly");
    await expect(cosmetics.connect(alice).mintTo(account, 1)).to.be.revertedWithCustomError(cosmetics, "NotMinter");
  });

  it("ausverkaufte Seltenheit -> naechstes verfuegbares Item (tiefere Stufe)", async () => {
    const { pets, alice, gifts, cosmetics, deployer } = await loadFixture(fast);
    const { id, account } = await mintPet(pets, alice);
    // Box, die immer Legendary wuerfelt; Heiligenschein (5 Stueck) leerkaufen
    await gifts.addBox("Nur Legendary", 0n, [0, 0, 0, 10_000]);
    await cosmetics.setMinter(deployer.address, true);
    for (let i = 0; i < 5; i++) await cosmetics.mintTo(account, 4);
    const openOne = async (ticket: number) => {
      await gifts.connect(alice).buy(2, id);
      const rc = await (await gifts.open(ticket)).wait();
      return rc!.logs.map((l) => gifts.interface.parseLog(l)).find((e) => e?.name === "BoxOpened")!.args;
    };
    // gleiche Seltenheit zuerst: Fluegel (Legendary)
    let ev = await openOne(1);
    expect([ev.rarity, ev.itemId]).to.deep.equal([3n, 5n]);
    // Fluegel auch leer -> eine Stufe tiefer: Krone (Epic)
    for (let i = 0; i < 9; i++) await cosmetics.mintTo(account, 5);
    ev = await openOne(2);
    expect([ev.rarity, ev.itemId]).to.deep.equal([2n, 3n]);
  });

  it("falsche Odds werden abgelehnt", async () => {
    const { gifts } = await loadFixture(fast);
    await expect(gifts.addBox("x", 1n, [5000, 0, 0, 0])).to.be.revertedWithCustomError(gifts, "BadOdds");
  });
});

describe("Renderer: alle 32 Accessoires", () => {
  it("jedes Item rendert, Rueckseiten-Items und Brillen korrekt markiert", async () => {
    const sc = await ethers.deployContract("SpriteCosmetics");
    const decor = await ethers.deployContract("PetDecor");
    const bodies = await ethers.deployContract("SpriteBodies");
    const extras = await ethers.deployContract("SpriteExtras");
    const r = await ethers.deployContract("PetRenderer", [await decor.getAddress(), await bodies.getAddress(), await extras.getAddress(), await sc.getAddress(), await (await ethers.deployContract("PetFur")).getAddress()]);
    const pet = { stats: [5, 5, 5, 5], focus: [0, 0, 0, 0], level: 8, xp: 0, lastAction: 0, dayStart: 0, actionsToday: 0, fusionCount: 0, generation: 1, equipped: 0, dna: 12345n };
    const plain = await r.svg(pet, 0);
    const SLOT: Record<number, number> = { 2: 1, 14: 1, 17: 1, 21: 1, 4: 2, 9: 2, 10: 2, 24: 2, 5: 3, 27: 3, 31: 3 };
    for (let i = 1; i <= 32; i++) {
      expect((await sc.cosmetic(i)).length).to.be.gt(2);
      const svg = await r.svg(pet, BigInt(i) << BigInt(8 * (SLOT[i] ?? 0)));
      expect(svg).to.not.equal(plain);
    }
    expect(await sc.isBack(5)).to.equal(true);
    expect(await sc.isBack(27)).to.equal(true);
    expect(await sc.isBack(31)).to.equal(true);
    expect(await sc.isBack(1)).to.equal(false);
    expect(await sc.coversEyes(2)).to.equal(true);
    expect(await sc.coversEyes(14)).to.equal(false);
  });
});

async function mintHouseFor(pets: Awaited<ReturnType<typeof deployAll>>["pets"], to: string) {
  return mintHouse(await ethers.getContractAt("PetHouse", await pets.houses()), to);
}

describe("Freilassen", () => {
  it("Pet wird verbrannt, Hausplatz frei, Accessoires + ETH gehen an den Besitzer", async () => {
    const { pets, cosmetics, houses, alice, bob } = await deployAll();
    const { id, account, houseId } = await mintPet(pets, alice);
    await cosmetics.connect(alice).buy(1, 2, account, { value: ethers.parseEther("0.002") });
    await alice.sendTransaction({ to: account, value: ethers.parseEther("0.5") });
    const occBefore = (await houses.houses(houseId)).occupants;

    await expect(pets.connect(bob).release(id)).to.be.revertedWithCustomError(pets, "NotPetOwner");
    const balBefore = await ethers.provider.getBalance(alice.address);
    await expect(pets.connect(alice).release(id)).to.emit(pets, "Released").withArgs(id, alice.address);

    expect(await pets.exists(id)).to.equal(false);
    expect((await houses.houses(houseId)).occupants).to.equal(occBefore - 1n);
    expect(await houses.houseOf(id)).to.equal(0n);
    expect(await cosmetics.balanceOf(alice.address, 1)).to.equal(2n);
    expect(await ethers.provider.getBalance(alice.address)).to.be.gt(balBefore);
  });

  it("auch ungeschluepfte Eier lassen sich freilassen", async () => {
    const { pets, alice } = await deployAll();
    const { id } = await mintEgg(pets, alice);
    await pets.connect(alice).release(id);
    expect(await pets.exists(id)).to.equal(false);
    expect(await pets.eggBlock(id)).to.equal(0n);
  });
});

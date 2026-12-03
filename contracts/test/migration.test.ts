import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import { deployAll, care, tagWallet } from "./fixture";

const fast = () => deployAll();
const PET = {
  stats: [12, 9, 30, 7],
  focus: [1, 0, 2, 0],
  level: 6,
  xp: 40,
  lastAction: 0,
  dayStart: 0,
  actionsToday: 0,
  fusionCount: 1,
  generation: 2,
  equipped: 1, // Zylinder im Kopf-Slot
  dna: 0x1234_5678_9abc_def0n,
};

describe("Umzug (Migration) vom alten Contract", () => {
  it("Haus + Pet mit gleicher Nummer, gleichem Chip und gleichen Werten; Pflege per altem Chip-Schluessel klappt", async () => {
    const { pets, houses, alice, cosmetics } = await loadFixture(fast);
    // Haus #7 mit dem Chip, den sonst houseId 7 haette (NFC-Sticker unveraendert)
    await houses.importHouse(7, alice.address, 4, tagWallet(7n).address, 3);
    expect(await houses.nextHouseId()).to.equal(8n);
    expect((await houses.houses(7)).nonce).to.equal(3n);

    await pets.importPet(alice.address, 5, PET);
    await houses.importResident(5, 7, 60);
    const p = await pets.getPet(5);
    expect(p.level).to.equal(6n);
    expect(p.dna).to.equal(PET.dna);
    expect(p.stats).to.deep.equal([12n, 9n, 30n, 7n]);
    expect(await pets.ownerOf(5)).to.equal(alice.address);
    expect(await houses.houseOf(5)).to.equal(7n);
    expect(await houses.moodOf(5)).to.be.within(59n, 60n);
    expect(await pets.eggBlock(5)).to.equal(0n); // gilt als geschluepft

    // Accessoire nachpraegen, angezogenes Item bleibt sichtbar
    await cosmetics.setMinter((await ethers.getSigners())[0].address, true);
    await cosmetics.mintTo(await pets.accountOf(5), 1);
    expect(await pets.tokenURI(5)).to.be.a("string");

    await expect(care(pets, alice, 5n)).to.emit(pets, "Interacted");

    // neue Pets bekommen danach hoehere Nummern
    const rc = await (await pets.connect(alice).mint(7, { value: ethers.parseEther("0.01") })).wait();
    const ev = rc!.logs.map((l) => pets.interface.parseLog(l)).find((e) => e?.name === "Minted")!;
    expect(ev.args.petId).to.equal(6n);
  });

  it("Pet ohne Haus behaelt eingefrorene Laune; Handy-Freigabe und Urkunde werden uebernommen", async () => {
    const { pets, houses, trophy, alice, bob } = await loadFixture(fast);
    await pets.importPet(alice.address, 3, PET);
    await houses.importResident(3, 0, 35);
    expect(await houses.moodOf(3)).to.equal(35n);
    await pets.importCaretaker(alice.address, bob.address, 4_000_000_000n);
    expect(await pets.isCaretaker(alice.address, bob.address)).to.equal(true);
    const acc = await pets.accountOf(3);
    await trophy.importTrophy(acc, [2, ethers.zeroPadBytes(ethers.toUtf8Bytes("u0q"), 8), 1_796_292_150, 7]);
    const meta = JSON.parse(Buffer.from((await trophy.tokenURI(1)).split(",")[1], "base64").toString());
    expect(meta.image).to.match(/^data:image\/svg\+xml;base64,/);
    expect(meta.attributes.find((a: any) => a.trait_type === "Pet").value).to.equal(3);
    expect(Buffer.from(meta.image.split(",")[1], "base64").toString()).to.contain("3.12.2026");
  });

  it("nur Owner, und nach closeMigration fuer immer gesperrt", async () => {
    const { pets, houses, trophy, alice } = await loadFixture(fast);
    await expect(pets.connect(alice).importPet(alice.address, 9, PET)).to.be.revertedWithCustomError(pets, "OwnableUnauthorizedAccount");
    await expect(houses.connect(alice).importHouse(9, alice.address, 0, alice.address, 0)).to.be.revertedWithCustomError(
      houses,
      "OwnableUnauthorizedAccount",
    );
    await pets.closeMigration();
    await houses.closeMigration();
    await trophy.closeMigration();
    await expect(pets.importPet(alice.address, 9, PET)).to.be.revertedWithCustomError(pets, "MigrationClosed");
    await expect(pets.importCaretaker(alice.address, alice.address, 1)).to.be.revertedWithCustomError(pets, "MigrationClosed");
    await expect(houses.importHouse(9, alice.address, 0, alice.address, 0)).to.be.revertedWithCustomError(houses, "MigrationClosed");
    await expect(houses.importResident(1, 0, 1)).to.be.revertedWithCustomError(houses, "MigrationClosed");
    await expect(trophy.importTrophy(alice.address, [1, ethers.ZeroHash.slice(0, 18), 1, 1])).to.be.revertedWithCustomError(
      trophy,
      "MigrationClosed",
    );
  });
});

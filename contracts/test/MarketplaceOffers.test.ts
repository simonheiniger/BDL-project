import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { deployAll, mintPet } from "./fixture";

describe("Marketplace: Kaufangebote (Offers)", () => {
  it("Angebot abgeben -> Besitzer nimmt an (inkl. 2.5 % Fee, Listing-Cleanup & Caretaker)", async () => {
    const f = await deployAll();
    const pet = await mintPet(f.pets, f.alice);
    const tba = await ethers.getContractAt("PetAccount", pet.account);
    const st = await tba.state();
    const price = ethers.parseEther("0.1");

    // Alice darf sich selbst kein Angebot machen
    await expect(
      f.market.connect(f.alice).makeOffer(pet.id, st, 86400, { value: price }),
    ).to.be.revertedWithCustomError(f.market, "SelfOffer");

    // Bob macht Angebot ueber sein freigegebenes Handy (Caretaker)
    const until = (await time.latest()) + 3600;
    await f.pets.connect(f.bob).authorizeCaretaker(f.carol.address, until);
    await f.market.connect(f.carol).makeOfferFor(pet.id, st, 86400, f.bob.address, { value: price });

    const offer = await f.market.offers(1);
    expect(offer.buyer).to.equal(f.bob.address);
    expect(offer.amount).to.equal(price);
    expect(offer.active).to.equal(true);

    // Alice gibt Marktplatz frei und nimmt an
    await f.pets.connect(f.alice).approve(await f.market.getAddress(), pet.id);
    await f.market.connect(f.alice).acceptOffer(1);

    expect(await f.pets.ownerOf(pet.id)).to.equal(f.bob.address);
    expect((await f.market.offers(1)).active).to.equal(false);
    expect(await f.market.pending(f.alice.address)).to.equal((price * 9750n) / 10000n);
    expect(await f.market.pending(await f.market.owner())).to.equal((price * 250n) / 10000n);
  });

  it("Bieter kann Angebot stornieren und bekommt 100 % ETH sofort zurueck", async () => {
    const f = await deployAll();
    const pet = await mintPet(f.pets, f.alice);
    const tba = await ethers.getContractAt("PetAccount", pet.account);
    const st = await tba.state();
    const price = ethers.parseEther("0.05");

    await f.market.connect(f.bob).makeOffer(pet.id, st, 86400, { value: price });
    const before = await ethers.provider.getBalance(f.bob.address);
    const tx = await f.market.connect(f.bob).cancelOffer(1);
    const rc = await tx.wait();
    const gas = rc!.gasUsed * rc!.gasPrice;
    const after = await ethers.provider.getBalance(f.bob.address);
    expect(after - before + gas).to.equal(price);
    expect((await f.market.offers(1)).active).to.equal(false);
  });

  it("Schutz gegen Inventar-Drain und abgelaufene Angebote", async () => {
    const f = await deployAll();
    const pet = await mintPet(f.pets, f.alice);
    await f.cosmetics.connect(f.alice).buy(1, 2, pet.account, { value: ethers.parseEther("0.002") });
    const tba = await ethers.getContractAt("PetAccount", pet.account);
    const st = await tba.state();

    await f.market.connect(f.bob).makeOffer(pet.id, st, 3600, { value: ethers.parseEther("0.02") });
    await f.pets.connect(f.alice).approve(await f.market.getAddress(), pet.id);

    // Alice zieht heimlich ein Item ab -> state steigt -> acceptOffer revertiert
    const data = f.cosmetics.interface.encodeFunctionData("safeTransferFrom", [
      pet.account,
      f.alice.address,
      1,
      1,
      "0x",
    ]);
    await tba.connect(f.alice).execute(await f.cosmetics.getAddress(), 0, data, 0);
    await expect(f.market.connect(f.alice).acceptOffer(1)).to.be.revertedWithCustomError(
      f.market,
      "InventoryChanged",
    );

    // Neues Angebot mit neuem State laeuft nach 1 Stunde ab
    const st2 = await tba.state();
    await f.market.connect(f.bob).makeOffer(pet.id, st2, 3600, { value: ethers.parseEther("0.02") });
    await time.increase(3601);
    await expect(f.market.connect(f.alice).acceptOffer(2)).to.be.revertedWithCustomError(
      f.market,
      "OfferExpired",
    );
  });
});

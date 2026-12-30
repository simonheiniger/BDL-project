import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";

const WEEK = 7 * 24 * 3600;
const EPOCH = 1767571200;
const FEE = ethers.parseEther("0.00001");

describe("WeeklyLeague", function () {
  async function deployFixture() {
    const [owner, alice, bob, carol, phone, signer, stranger] = await ethers.getSigners();
    const pets = await ethers.deployContract("MockLeaguePets");
    const reject = await ethers.deployContract("RejectEth");
    // Pet 1/2/3 gehoeren alice/bob/carol; TBA = eigene Adresse (EOA nimmt ETH an), Pet 4 hat ein TBA, das ETH ablehnt
    const tba = (await ethers.getSigners()).slice(10, 14);
    await pets.setPet(1, alice.address, tba[0].address);
    await pets.setPet(2, bob.address, tba[1].address);
    await pets.setPet(3, carol.address, tba[2].address);
    await pets.setPet(4, carol.address, await reject.getAddress());
    await pets.setCaretaker(alice.address, phone.address, true);
    const league = await ethers.deployContract("WeeklyLeague", [await pets.getAddress(), signer.address]);
    // mitten in einer kuenftigen Woche W (die Test-Chain startet bei der echten Uhrzeit)
    const W = Math.floor(((await time.latest()) - EPOCH) / WEEK) + 2;
    await time.increaseTo(EPOCH + W * WEEK + 3600);
    return { league, pets, owner, alice, bob, carol, phone, signer, stranger, tba, W };
  }

  async function signSettlement(league: any, signer: any, week: number, game: number, trophy: number[], potPets: number[]) {
    const domain = {
      name: "BDL Weekly League",
      version: "1",
      chainId: (await ethers.provider.getNetwork()).chainId,
      verifyingContract: await league.getAddress(),
    };
    const types = {
      Settlement: [
        { name: "week", type: "uint256" },
        { name: "game", type: "uint8" },
        { name: "trophy1", type: "uint256" },
        { name: "trophy2", type: "uint256" },
        { name: "trophy3", type: "uint256" },
        { name: "pot1", type: "uint256" },
        { name: "pot2", type: "uint256" },
        { name: "pot3", type: "uint256" },
      ],
    };
    return signer.signTypedData(domain, types, {
      week,
      game,
      trophy1: trophy[0],
      trophy2: trophy[1],
      trophy3: trophy[2],
      pot1: potPets[0],
      pot2: potPets[1],
      pot3: potPets[2],
    });
  }

  it("rechnet die Woche wie der Server (api/_challenge.ts)", async function () {
    const { league, W } = await loadFixture(deployFixture);
    expect(await league.currentWeek()).to.equal(BigInt(W));
  });

  it("Startgeld: Besitzer und freigegebenes Handy duerfen, Fremde nicht; 10 % Plattform", async function () {
    const { league, alice, bob, phone, stranger, owner, W } = await loadFixture(deployFixture);
    await expect(league.connect(stranger).enter(1, { value: FEE })).to.be.revertedWithCustomError(league, "NotPetOwner");
    await expect(league.connect(alice).enter(1, { value: FEE / 2n })).to.be.revertedWithCustomError(league, "WrongFee");
    await league.connect(phone).enter(1, { value: FEE }); // Handy von alice
    await expect(league.connect(alice).enter(1, { value: FEE })).to.be.revertedWithCustomError(league, "AlreadyEntered");
    await league.connect(bob).enter(2, { value: FEE });
    expect(await league.pot(W)).to.equal((FEE * 2n * 9n) / 10n);
    expect(await league.pending(owner.address)).to.equal((FEE * 2n) / 10n);
    expect(await league.entrants(W)).to.equal(2n);
  });

  it("Abschluss: Trophaeen an Top 3, Pot 50/30/20 an zahlende Pets ins TBA, Rest in laufende Woche", async function () {
    const { league, alice, bob, carol, signer, stranger, tba, W } = await loadFixture(deployFixture);
    await league.connect(alice).enter(1, { value: FEE });
    await league.connect(bob).enter(2, { value: FEE });
    const total = await league.pot(W);
    await expect(
      league.settle(W, 1, [3, 1, 2], [1, 2, 0], await signSettlement(league, signer, W, 1, [3, 1, 2], [1, 2, 0])),
    ).to.be.revertedWithCustomError(league, "WeekNotOver");

    await time.increaseTo(EPOCH + (W + 1) * WEEK + 60);
    const sig = await signSettlement(league, signer, W, 1, [3, 1, 2], [1, 2, 0]);
    // falsche Daten zur Signatur -> abgelehnt
    await expect(league.settle(W, 1, [1, 3, 2], [1, 2, 0], sig)).to.be.revertedWithCustomError(league, "BadSignature");

    const before1 = await ethers.provider.getBalance(tba[0].address);
    const before2 = await ethers.provider.getBalance(tba[1].address);
    await league.connect(stranger).settle(W, 1, [3, 1, 2], [1, 2, 0], sig); // jeder darf abschliessen
    expect((await ethers.provider.getBalance(tba[0].address)) - before1).to.equal((total * 50n) / 100n);
    expect((await ethers.provider.getBalance(tba[1].address)) - before2).to.equal((total * 30n) / 100n);
    expect(await league.pot(W + 1)).to.equal(total - (total * 80n) / 100n); // 20 % ohne 3. zahlendes Pet
    await expect(league.connect(stranger).settle(W, 1, [3, 1, 2], [1, 2, 0], sig)).to.be.revertedWithCustomError(
      league,
      "AlreadySettled",
    );

    // Trophaeen im TBA, Platz 1 = Pet 3 (carol)
    expect(await league.ownerOf(1)).to.equal(tba[2].address);
    const w = await league.wins(1);
    expect(w.rank).to.equal(1n);
    expect(w.week).to.equal(BigInt(W));
    expect(w.petId).to.equal(3n);
    expect(await league.tokenURI(1)).to.match(/^data:application\/json;base64,/);
    expect(await league.locked(1)).to.equal(true);
    void carol;
  });

  it("Pet ohne Startgeld bekommt keinen Pot-Anteil; TBA lehnt ab -> Auszahlung an Besitzer (pull)", async function () {
    const { league, carol, signer, W } = await loadFixture(deployFixture);
    await league.connect(carol).enter(4, { value: FEE }); // Pet 4: TBA nimmt kein ETH
    const total = await league.pot(W);
    await time.increaseTo(EPOCH + (W + 1) * WEEK + 60);
    // Pet 2 hat nicht bezahlt -> sein Anteil rollt weiter
    await league.settle(W, 0, [4, 0, 0], [4, 2, 0], await signSettlement(league, signer, W, 0, [4, 0, 0], [4, 2, 0]));
    expect(await league.pending(carol.address)).to.equal((total * 50n) / 100n);
    expect(await league.pot(W + 1)).to.equal(total - (total * 50n) / 100n);
    const before = await ethers.provider.getBalance(carol.address);
    const rc = await (await league.connect(carol).withdraw()).wait();
    const gas = rc!.gasUsed * rc!.gasPrice;
    expect((await ethers.provider.getBalance(carol.address)) + gas - before).to.equal((total * 50n) / 100n);
  });

  it("Trophaeen sind soulbound", async function () {
    const { league, signer, tba, alice, W } = await loadFixture(deployFixture);
    await time.increaseTo(EPOCH + (W + 1) * WEEK + 60);
    await league.settle(W, 0, [1, 0, 0], [0, 0, 0], await signSettlement(league, signer, W, 0, [1, 0, 0], [0, 0, 0]));
    const holder = await ethers.getImpersonatedSigner(tba[0].address);
    await expect(league.connect(holder).transferFrom(tba[0].address, alice.address, 1)).to.be.revertedWithCustomError(
      league,
      "Soulbound",
    );
  });

  it("Pot-Schalter: aus -> kein Startgeld moeglich; nur Owner; Gebuehr gedeckelt", async function () {
    const { league, alice, owner } = await loadFixture(deployFixture);
    await expect(league.connect(alice).setPotEnabled(false)).to.be.revertedWithCustomError(league, "OwnableUnauthorizedAccount");
    await league.connect(owner).setPotEnabled(false);
    await expect(league.connect(alice).enter(1, { value: FEE })).to.be.revertedWithCustomError(league, "PotDisabled");
    await expect(league.setEntryFee(ethers.parseEther("1"))).to.be.revertedWithCustomError(league, "FeeTooHigh");
  });
});

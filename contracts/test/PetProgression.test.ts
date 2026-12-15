import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";

describe("PetProgression", function () {
  async function deployFixture() {
    const [owner, alice, bob, caretaker, gameSigner, houseTagAlice, houseTagBob] = await ethers.getSigners();

    const Registry = await ethers.getContractFactory("ERC6551Registry");
    const registry = await Registry.deploy();
    const PetAccount = await ethers.getContractFactory("PetAccount");
    const accImpl = await PetAccount.deploy();

    const PetHouse = await ethers.getContractFactory("PetHouse");
    const houses = await PetHouse.deploy();

    const Cosmetics = await ethers.getContractFactory("Cosmetics");
    const cosmetics = await Cosmetics.deploy("https://example.com/{id}");
    const cosmetics2 = await Cosmetics.deploy("https://example.com/2/{id}");
    await cosmetics2.addItem("Freundschafts-Anstecker", 0, 10000, 2, true, 1); // id 1
    await cosmetics2.addItem("Streak-Stern", 0, 10000, 2, true, 1); // id 2
    await cosmetics2.addItem("Meilenstein-Orden", 0, 10000, 3, true, 1); // id 3

    const Trophy = await ethers.getContractFactory("Trophy");
    const trophy = await Trophy.deploy();

    const PetNFT = await ethers.getContractFactory("PetNFT");
    const pets = await PetNFT.deploy(
      await registry.getAddress(),
      await accImpl.getAddress(),
      0,
      0,
      10,
    );
    await pets.setHouses(await houses.getAddress());
    await houses.setPets(await pets.getAddress());
    await pets.setGameContracts(await cosmetics.getAddress(), await trophy.getAddress());

    const Prog = await ethers.getContractFactory("PetProgression");
    const prog = await Prog.deploy(
      await pets.getAddress(),
      await houses.getAddress(),
      await cosmetics2.getAddress(),
      gameSigner.address,
    );
    await pets.setGames(await prog.getAddress());
    await cosmetics2.setMinter(await prog.getAddress(), true);
    await prog.setRewardItems(await cosmetics2.getAddress(), 2, 1, [3, 3, 3, 3]);

    // Haeuser & Pets ueber import (schnell ohne Renderer-Abhaengigkeit)
    await houses.importHouse(1, alice.address, 2, houseTagAlice.address, 0);
    await houses.importHouse(2, bob.address, 2, houseTagBob.address, 0);

    const dna = 123456789n;
    const basePet = {
      dna,
      level: 5,
      xp: 0,
      stats: [20, 20, 20, 20] as [number, number, number, number],
      focus: [0, 0, 0, 0] as [number, number, number, number],
      lastAction: 0,
      dayStart: 0,
      actionsToday: 0,
      generation: 1,
      fusionCount: 0,
      equipped: 0,
    };
    await pets.importPet(alice.address, 1, basePet);
    await houses.importResident(1, 1, 100);
    await pets.importPet(bob.address, 2, basePet);
    await houses.importResident(2, 2, 100);

    const now = await time.latest();
    await pets.connect(alice).authorizeCaretaker(caretaker.address, now + 86400 * 30);

    const chainId = (await ethers.provider.getNetwork()).chainId;
    const domain = {
      name: "BDL Pet Games",
      version: "1",
      chainId,
      verifyingContract: await prog.getAddress(),
    };

    return {
      owner,
      alice,
      bob,
      caretaker,
      gameSigner,
      houseTagAlice,
      houseTagBob,
      pets,
      houses,
      cosmetics2,
      prog,
      domain,
    };
  }

  it("erlaubt PvE-Taktikkampf mit ETH-Gebuehr auch ueber Handy-Caretaker und zaehlt Siege", async function () {
    const { alice, caretaker, gameSigner, pets, prog, domain } = await deployFixture();
    const expiry = BigInt((await time.latest()) + 3600);
    const r = {
      player: alice.address,
      petId: 1n,
      difficulty: 1,
      won: true,
      xp: 60,
      focusStat: 0,
      nonce: 1001n,
      expiry,
    };
    const types = {
      BattleResult: [
        { name: "player", type: "address" },
        { name: "petId", type: "uint256" },
        { name: "difficulty", type: "uint8" },
        { name: "won", type: "bool" },
        { name: "xp", type: "uint16" },
        { name: "focusStat", type: "uint8" },
        { name: "nonce", type: "uint256" },
        { name: "expiry", type: "uint64" },
      ],
    };
    const sig = await gameSigner.signTypedData(domain, types, r);
    const fee = await prog.battleFee(1);

    await expect(prog.connect(caretaker).claimBattle(r, sig, { value: fee - 1n })).to.be.revertedWithCustomError(
      prog,
      "WrongPayment",
    );

    await prog.connect(caretaker).claimBattle(r, sig, { value: fee });
    expect(await prog.pveWins(1)).to.equal(1);
    expect(await prog.streak(1)).to.equal(1);
    const p = await pets.getPet(1);
    expect(p.xp).to.equal(60);
  });

  it("fuehrt Async-1v1-Duell mit waehlbarem Einsatz durch und zahlt 95 % an Gewinner", async function () {
    const { alice, bob, gameSigner, prog, domain } = await deployFixture();
    const stake = ethers.parseEther("0.01");
    const seedHash = ethers.keccak256(ethers.toUtf8Bytes("seed-1"));

    await prog.connect(alice).createDuel(1, 1, seedHash, { value: stake });
    await prog.connect(bob).joinDuel(1, 2, { value: stake });

    const expiry = BigInt((await time.latest()) + 3600);
    const types = {
      DuelSettlement: [
        { name: "duelId", type: "uint256" },
        { name: "winnerPet", type: "uint256" },
        { name: "winnerXp", type: "uint16" },
        { name: "loserXp", type: "uint16" },
        { name: "focusStat", type: "uint8" },
        { name: "expiry", type: "uint64" },
      ],
    };
    const payload = { duelId: 1n, winnerPet: 2n, winnerXp: 80, loserXp: 20, focusStat: 1, expiry };
    const sig = await gameSigner.signTypedData(domain, types, payload);

    await prog.connect(bob).settleDuel(1, 2, 80, 20, 1, expiry, sig);
    expect(await prog.pvpWins(2)).to.equal(1);
    expect(await prog.pending(bob.address)).to.equal(ethers.parseEther("0.019"));
    expect(await prog.treasury()).to.equal(ethers.parseEther("0.001"));
  });

  it("belohnt Level-Meilenstein Lv 5 einmalig mit Item im TBA", async function () {
    const { alice, pets, cosmetics2, prog } = await deployFixture();
    await prog.connect(alice).claimMilestone(1, 0); // Lv 5
    const tba = await pets.accountOf(1);
    expect(await cosmetics2.balanceOf(tba, 3)).to.equal(1);
    await expect(prog.connect(alice).claimMilestone(1, 0)).to.be.revertedWithCustomError(prog, "AlreadyUsed");
    await expect(prog.connect(alice).claimMilestone(1, 1)).to.be.revertedWithCustomError(prog, "NotEligible"); // Lv 15
  });

  it("fuehrt soziales NFC-Playdate an fremdem Haus durch (+XP & Souvenir fuer beide Pets)", async function () {
    const { alice, caretaker, houseTagBob, pets, cosmetics2, prog, domain } = await deployFixture();
    const now = await time.latest();
    const day = BigInt(Math.floor(now / 86400));
    const expiry = BigInt(now + 1800);

    const types = {
      Playdate: [
        { name: "visitor", type: "address" },
        { name: "visitorPetId", type: "uint256" },
        { name: "hostHouseId", type: "uint256" },
        { name: "day", type: "uint256" },
        { name: "expiry", type: "uint256" },
      ],
    };
    const sig = await houseTagBob.signTypedData(domain, types, {
      visitor: alice.address,
      visitorPetId: 1n,
      hostHouseId: 2n,
      day,
      expiry,
    });

    await prog.connect(caretaker).playdate(1, 2, 2, expiry, sig);
    expect(await prog.playdateCount(1)).to.equal(1);
    expect(await prog.playdateCount(2)).to.equal(1);
    expect(await cosmetics2.balanceOf(await pets.accountOf(1), 1)).to.equal(1);
    expect(await cosmetics2.balanceOf(await pets.accountOf(2), 1)).to.equal(1);

    // Am selben Tag nicht noch einmal
    await expect(prog.connect(caretaker).playdate(1, 2, 2, expiry, sig)).to.be.revertedWithCustomError(
      prog,
      "AlreadyDoneToday",
    );
  });
});

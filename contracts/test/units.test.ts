import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time, mine } from "@nomicfoundation/hardhat-network-helpers";
import {
  deployAll,
  mintPet,
  mintEgg,
  interactN,
  care,
  signScan,
  mintHouse,
  tagWallet,
  signCheckIn,
  runTournament,
  commitOf,
  seedOf,
  zone,
  ref,
} from "./fixture";

const fast = () => deployAll();
const decodeUri = (uri: string) => JSON.parse(Buffer.from(uri.split(",")[1], "base64").toString());
const attrs = (json: any) => Object.fromEntries(json.attributes.map((a: any) => [a.trait_type, a.value]));
const prod = () => deployAll(180n, 1n);

describe("ERC-6551: Registry + PetAccount", () => {
  it("Mint erzeugt TBA an deterministischer Adresse, gebunden an das Pet", async () => {
    const { pets, alice } = await loadFixture(fast);
    const { id, account } = await mintPet(pets, alice);
    expect(await pets.accountOf(id)).to.equal(account);

    const acc = await ethers.getContractAt("PetAccount", account);
    const [chainId, tokenContract, tokenId] = await acc.token();
    expect(chainId).to.equal(31337n);
    expect(tokenContract).to.equal(await pets.getAddress());
    expect(tokenId).to.equal(id);
    expect(await acc.owner()).to.equal(alice.address);
  });

  it("Nur NFT-Owner darf execute(); state zaehlt hoch", async () => {
    const { pets, alice, bob } = await loadFixture(fast);
    const { account } = await mintPet(pets, alice);
    const acc = await ethers.getContractAt("PetAccount", account);
    await alice.sendTransaction({ to: account, value: ethers.parseEther("1") });

    await expect(acc.connect(bob).execute(bob.address, 1n, "0x", 0)).to.be.revertedWithCustomError(acc, "NotAuthorized");
    await expect(acc.connect(alice).execute(bob.address, 1n, "0x", 0)).to.changeEtherBalance(bob, 1n);
    expect(await acc.state()).to.equal(1n);
  });

  it("Kontrolle wechselt mit dem NFT", async () => {
    const { pets, alice, bob } = await loadFixture(fast);
    const { id, account } = await mintPet(pets, alice);
    const acc = await ethers.getContractAt("PetAccount", account);
    await pets.connect(alice).transferFrom(alice.address, bob.address, id);
    expect(await acc.owner()).to.equal(bob.address);
    await expect(acc.connect(alice).execute(alice.address, 0n, "0x", 0)).to.be.revertedWithCustomError(acc, "NotAuthorized");
  });

  it("approve/setApprovalForAll aus dem TBA gesperrt", async () => {
    const { pets, cosmetics, alice, bob } = await loadFixture(fast);
    const { account } = await mintPet(pets, alice);
    const acc = await ethers.getContractAt("PetAccount", account);
    const data = cosmetics.interface.encodeFunctionData("setApprovalForAll", [bob.address, true]);
    await expect(acc.connect(alice).execute(await cosmetics.getAddress(), 0n, data, 0)).to.be.revertedWithCustomError(
      acc,
      "ApprovalsDisabled",
    );
  });

  it("Pet kann nicht in die eigene Wallet transferiert werden (Ownership-Zyklus)", async () => {
    const { pets, alice } = await loadFixture(fast);
    const { id, account } = await mintPet(pets, alice);
    await expect(pets.connect(alice).transferFrom(alice.address, account, id)).to.be.revertedWithCustomError(
      pets,
      "SelfOwnership",
    );
  });

  it("sweepTo nur durch PetNFT", async () => {
    const { pets, cosmetics, alice } = await loadFixture(fast);
    const { account } = await mintPet(pets, alice);
    const acc = await ethers.getContractAt("PetAccount", account);
    await expect(acc.connect(alice).sweepTo(alice.address, await cosmetics.getAddress(), 32)).to.be.revertedWithCustomError(
      acc,
      "NotAuthorized",
    );
  });
});

describe("PetNFT: Mint + Pflege-Loop", () => {
  it("Mint-Preis wird erzwungen, Start-Stats 5..15, Level 1", async () => {
    const { pets, alice } = await loadFixture(fast);
    await expect(pets.connect(alice).mint(1n, { value: 1n })).to.be.revertedWithCustomError(pets, "WrongPayment");
    const { id } = await mintPet(pets, alice);
    const p = await pets.getPet(id);
    expect(p.level).to.equal(1n);
    for (const s of p.stats) {
      expect(s).to.be.gte(5n);
      expect(s).to.be.lte(15n);
    }
  });

  it("XP-Kurve: 42 Aktionen -> Lv4, 43 Aktionen (860 XP >= 850) -> Lv5", async () => {
    const { pets, alice } = await loadFixture(fast);
    const { id } = await mintPet(pets, alice);
    const need = [1n, 2n, 3n, 4n].map(ref.xpToNext);
    expect(need).to.deep.equal([50n, 141n, 259n, 400n]);
    await interactN(pets, alice, id, 42);
    expect((await pets.getPet(id)).level).to.equal(4n);
    await interactN(pets, alice, id, 1);
    const p = await pets.getPet(id);
    expect(p.level).to.equal(5n);
    expect(p.xp).to.equal(860n - 850n);
  });

  it("Level-Up: alle Stats +1, Fokus-Stat +3", async () => {
    const { pets, alice } = await loadFixture(fast);
    const { id } = await mintPet(pets, alice);
    const before = (await pets.getPet(id)).stats;
    await interactN(pets, alice, id, 3, 0); // 60 XP Train -> Lv2, Fokus STR
    const after = (await pets.getPet(id)).stats;
    expect(after[0] - before[0]).to.equal(3n);
    expect(after[1] - before[1]).to.equal(1n);
    expect(after[2] - before[2]).to.equal(1n);
    expect(after[3] - before[3]).to.equal(1n);
  });

  it("Nur Owner darf pflegen", async () => {
    const { pets, alice, bob } = await loadFixture(fast);
    const { id } = await mintPet(pets, alice);
    await expect(care(pets, bob, id, 0)).to.be.revertedWithCustomError(pets, "NotPetOwner");
  });

  it("Pflege: jede Aktion 1x/Tag, Cooldown 5s (Lv1) bis 180s (Lv50), kostet Gebuehr", async () => {
    const { pets, alice } = await loadFixture(prod);
    const { id } = await mintPet(pets, alice);
    expect(await pets.cooldownFor(1)).to.equal(5n);
    expect(await pets.cooldownFor(50)).to.equal(180n);
    await expect(pets.connect(alice).interact(id, 3, 0, "0x")).to.be.revertedWithCustomError(pets, "WrongPayment");
    await care(pets, alice, id, 3);
    await expect(care(pets, alice, id, 0)).to.be.revertedWithCustomError(pets, "Cooldown");
    await time.increase(6);
    await expect(care(pets, alice, id, 3)).to.be.revertedWithCustomError(pets, "DailyLimit");
    for (const a of [0, 1, 2]) {
      await care(pets, alice, id, a);
      await time.increase(10);
    }
    expect((await pets.doneToday(id)).map(Number)).to.deep.equal([1, 1, 1, 1]);
    await time.increase(86400);
    await care(pets, alice, id, 3);
  });

  it("Pflegeprodukt verkuerzt den Cooldown auf 1/4 und wird nur verbraucht, wenn es hilft", async () => {
    const { pets, alice } = await loadFixture(prod);
    const { id } = await mintPet(pets, alice);
    await expect(pets.connect(alice).buyProducts(2, { value: 1 })).to.be.revertedWithCustomError(pets, "WrongPayment");
    await pets.connect(alice).buyProducts(2, { value: 2n * (await pets.productPrice()) });
    await care(pets, alice, id, 3);
    await time.increase(5); // Cooldown 5s vorbei -> kein Produkt noetig
    await care(pets, alice, id, 0);
    expect(await pets.careProducts(alice.address)).to.equal(2n);
    // Lv1-Cooldown 5s / 4 = 1s -> sofort mit Produkt moeglich (naechster Block >= +1s)
    await care(pets, alice, id, 1);
    expect(await pets.careProducts(alice.address)).to.equal(1n);
  });

  it("tokenURI: gueltiges on-chain JSON mit Traits, Stufe Ei bei Lv 1", async () => {
    const { pets, alice } = await loadFixture(fast);
    const { id } = await mintPet(pets, alice);
    const json = decodeUri(await pets.tokenURI(id));
    expect(json.name).to.match(new RegExp(`-.+ #${id}$`));
    expect(json.image).to.match(/^data:image\/svg\+xml;base64,/);
    const attr = Object.fromEntries(json.attributes.map((a: any) => [a.trait_type, a.value]));
    expect(attr.Stufe).to.equal("Ei");
    expect(attr.Level).to.equal(1);
    expect(["Common", "Rare", "Epic", "Legendary"]).to.include(attr.Seltenheit);
  });

  it("Spezies-Zuordnung: 15 Basis-Arten + 2 x 8 neue aus den gewoehnlichen Arten", async () => {
    const { renderer } = await loadFixture(fast);
    const CUM = [9, 18, 27, 35, 42, 46, 51, 57, 62, 67, 75, 82, 88, 94, 100];
    const COMMON = [0, 1, 2, 3, 10, 11, 12];
    for (let r = 0; r < 100; r++) {
      const base = CUM.findIndex((c) => r < c);
      // (g / 100) % 20 >= 10: immer die Basis-Art
      expect(await renderer.speciesOf(r + 1500)).to.equal(BigInt(base));
      // (g / 100) % 20 < 5 bzw. 5..9: gewoehnliche Basis-Arten werden zu Art 15 bzw. 23 + (g / 2000) % 8, seltene bleiben
      for (const k of [0, 3, 7]) {
        expect(await renderer.speciesOf(2000 * k + r)).to.equal(BigInt(COMMON.includes(base) ? 15 + k : base));
        expect(await renderer.speciesOf(2000 * k + 500 + r)).to.equal(BigInt(COMMON.includes(base) ? 23 + k : base));
      }
    }
  });

  it("Neue Arten: ~28 % aller Gene, Seltenheit haengt nur an der Basis-Art", async () => {
    const { renderer } = await loadFixture(fast);
    let fresh = 0;
    for (let g = 0; g < 65536; g += 97) if ((await renderer.speciesOf(g)) >= 15n) fresh++;
    expect(fresh / Math.ceil(65536 / 97)).to.be.within(0.24, 0.32);
    // Spezies-Gene auf eine nie umgeleitete Variante (g % 100 + 1500) setzen -> gleiche Seltenheit wie vorher
    const unmoved = (dna: bigint) =>
      [1n, 2n, 7n].reduce((d, k) => (d & ~(0xffffn << (16n * k))) | ((((d >> (16n * k)) & 0xffffn) % 100n + 1500n) << (16n * k)), dna);
    for (let i = 0; i < 40; i++) {
      const dna = BigInt(ethers.keccak256(ethers.toUtf8Bytes(`neu-${i}`)));
      expect(await renderer.tierOf(dna)).to.equal(await renderer.tierOf(unmoved(dna)));
    }
  });

  it("Alle 31 Arten (auch Mischlinge) erzeugen wohlgeformtes SVG", async () => {
    const { renderer } = await loadFixture(fast);
    const ks = [0, 1, 2, 3, 4, 5, 6, 7];
    const SP = [...[0, 9, 18, 27, 35, 42, 46, 51, 57, 62, 67, 75, 82, 88, 94].map((v) => v + 1500), ...ks.map((k) => 2000 * k), ...ks.map((k) => 2000 * k + 500)];
    const base = { stats: [10, 10, 10, 10], focus: [0, 0, 0, 0], level: 20, xp: 0, lastAction: 0, dayStart: 0, actionsToday: 0, fusionCount: 0, generation: 1, equipped: 0 };
    for (let i = 0; i < SP.length; i++) {
      const j = (i + 7) % SP.length; // fremde Ohren/Schwanz -> Mischling
      for (const [ears, tail] of [[i, i], [j, j]]) {
        const dna = (BigInt(SP[i]) << 16n) | (BigInt(SP[ears]) << 32n) | (BigInt(SP[tail]) << 112n);
        const svg = await renderer.svg({ ...base, dna }, 0);
        expect(svg.startsWith("<svg") && svg.endsWith("</svg>")).to.equal(true);
        expect(svg).to.not.include('""'); // kaputte Attribute
        expect(svg).to.not.include('class="c0"'); // durchsichtige Pixel duerfen nie gezeichnet werden
        expect((svg.match(/<g[ >]/g) ?? []).length).to.equal((svg.match(/<\/g>/g) ?? []).length);
      }
    }
  });

  it("Rendern bleibt deutlich unter dem Node-Gaslimit (30 M) – Worst Case", async () => {
    const { renderer } = await loadFixture(fast);
    const SP = [...[0, 9, 18, 27, 35, 42, 46, 51, 57, 62, 67, 75, 82, 88, 94].map((v) => v + 500), ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => 2000 * k)];
    const base = { stats: [10, 10, 10, 10], focus: [0, 0, 0, 0], level: 20, xp: 0, lastAction: 0, dayStart: 0, actionsToday: 0, fusionCount: 0, generation: 2, equipped: 0 };
    for (let sp = 0; sp < SP.length; sp++) {
      const dna = [93, SP[sp], SP[sp], 3, 1, 2, 2, SP[sp]].reduce((a, v, i) => a | (BigInt(v) << BigInt(16 * i)), 0n);
      // alle 4 Slots belegt: Diamantkrone, Herzbrille, Goldkette, Drachenfluegel
      const items = 32n | (21n << 8n) | (24n << 16n) | (31n << 24n);
      const names = ["Diamantkrone", "Herzbrille", "Goldkette", "Drachenfluegel"];
      expect(await renderer.tokenURI.estimateGas(1, { ...base, dna }, items, names)).to.be.lt(15_000_000n);
    }
  });

  it("Upgrade: neuer Renderer per setRenderer, Pets/DNA bleiben unveraendert", async () => {
    const { pets, alice } = await loadFixture(fast);
    const { id } = await mintPet(pets, alice);
    const dnaBefore = (await pets.getPet(id)).dna;
    const decor = await ethers.deployContract("PetDecor");
    const bodies = await ethers.deployContract("SpriteBodies", [await (await ethers.deployContract("SpriteBodies2")).getAddress()]);
    const extras = await ethers.deployContract("SpriteExtras");
    const sc = await ethers.deployContract("SpriteCosmetics");
    const r2 = await ethers.deployContract("PetRenderer", [await decor.getAddress(), await bodies.getAddress(), await extras.getAddress(), await sc.getAddress(), await (await ethers.deployContract("PetFur")).getAddress(), await (await ethers.deployContract("PetWear")).getAddress(), ethers.ZeroAddress]);
    await pets.setRenderer(await r2.getAddress());
    expect((await pets.getPet(id)).dna).to.equal(dnaBefore);
    expect(decodeUri(await pets.tokenURI(id)).name).to.match(/#1$/);
  });

  it("Fell: Gene 8..15 machen das Bild einzigartig, Seltenheit bleibt gleich", async () => {
    const { renderer } = await loadFixture(fast);
    const low = BigInt(ethers.keccak256(ethers.toUtf8Bytes("fell"))) & ((1n << 128n) - 1n);
    const pet = (dna: bigint) => ({ stats: [5, 5, 5, 5], focus: [0, 0, 0, 0], level: 5, xp: 0, lastAction: 0, dayStart: 0, actionsToday: 0, fusionCount: 0, generation: 1, equipped: 0, dna });
    const svgs = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const dna = ((BigInt(ethers.keccak256(ethers.toUtf8Bytes(`hoch-${i}`))) & ((1n << 128n) - 1n)) << 128n) | low;
      expect(await renderer.tierOf(dna)).to.equal(await renderer.tierOf(low));
      svgs.add(await renderer.svg(pet(dna), 0));
    }
    expect(svgs.size).to.equal(6);
  });

  it("Mint ist reinrassig: Ohren- und Schwanz-Gen = Spezies-Gen", async () => {
    const { pets, alice } = await loadFixture(fast);
    for (let i = 0; i < 5; i++) {
      const { id } = await mintPet(pets, alice);
      const dna = (await pets.getPet(id)).dna;
      const g = (k: bigint) => (dna >> (16n * k)) & 0xffffn;
      expect(g(2n)).to.equal(g(1n));
      expect(g(7n)).to.equal(g(1n));
      expect(attrs(decodeUri(await pets.tokenURI(id))).Rasse).to.equal("Reinrassig");
    }
  });

  it("Stufen: Ei, Baby ab Lv 2, Erwachsen ab 5, Held ab 15, Mythisch ab 50", async () => {
    const { renderer } = await loadFixture(fast);
    const stage = async (lv: number) => (await renderer.look(123456789n, lv)).stage;
    expect([await stage(1), await stage(2), await stage(5), await stage(14), await stage(15), await stage(49), await stage(50)]).to.deep.equal([
      0n, 1n, 2n, 2n, 3n, 3n, 4n,
    ]);
  });

  it("Evolution: Baby ab Lv 2, Erwachsen ab Lv 5", async () => {
    const { pets, alice } = await loadFixture(fast);
    const { id } = await mintPet(pets, alice);
    await interactN(pets, alice, id, 3);
    expect(attrs(decodeUri(await pets.tokenURI(id))).Stufe).to.equal("Baby");
    await interactN(pets, alice, id, 40);
    expect(attrs(decodeUri(await pets.tokenURI(id))).Stufe).to.equal("Erwachsen");
  });
});

describe("Cosmetics on-chain anziehen", () => {
  it("equip nur mit Item im TBA; erscheint in tokenURI, verschwindet wenn Item weg", async () => {
    const { pets, cosmetics, alice } = await loadFixture(fast);
    const { id, account } = await mintPet(pets, alice);
    await expect(pets.connect(alice).equip(id, 3)).to.be.revertedWithCustomError(pets, "ItemNotOwned");
    await cosmetics.connect(alice).buy(3, 1, account, { value: ethers.parseEther("0.02") });
    await pets.connect(alice).equip(id, 3);
    expect(attrs(decodeUri(await pets.tokenURI(id))).Kopf).to.equal("Krone");

    const acc = await ethers.getContractAt("PetAccount", account);
    const data = cosmetics.interface.encodeFunctionData("safeTransferFrom", [account, alice.address, 3n, 1n, "0x"]);
    await acc.connect(alice).execute(await cosmetics.getAddress(), 0n, data, 0);
    expect(attrs(decodeUri(await pets.tokenURI(id))).Kopf).to.equal("Keins");
  });

  it("4 Slots gleichzeitig: Kopf, Gesicht, Ruecken; gleicher Slot ersetzt, unequip leert", async () => {
    const { pets, cosmetics, alice } = await loadFixture(fast);
    const { id, account } = await mintPet(pets, alice);
    await cosmetics.connect(alice).buy(1, 1, account, { value: ethers.parseEther("0.001") }); // Zylinder, Kopf
    await cosmetics.connect(alice).buy(2, 1, account, { value: ethers.parseEther("0.002") }); // Sonnenbrille, Gesicht
    await cosmetics.connect(alice).buy(3, 1, account, { value: ethers.parseEther("0.02") }); // Krone, Kopf
    await cosmetics.connect(alice).buy(5, 1, account, { value: ethers.parseEther("0.05") }); // Fluegel, Ruecken
    await pets.connect(alice).equip(id, 1);
    await pets.connect(alice).equip(id, 2);
    await expect(pets.connect(alice).equip(id, 5)).to.emit(pets, "Equipped").withArgs(id, 3, 5);
    let a = attrs(decodeUri(await pets.tokenURI(id)));
    expect([a.Kopf, a.Gesicht, a.Hals, a.Ruecken]).to.deep.equal(["Zylinder", "Sonnenbrille", "Keins", "Fluegel"]);
    expect((await pets.getPet(id)).equipped).to.equal(1n | (2n << 8n) | (5n << 24n));

    await pets.connect(alice).equip(id, 3); // Krone ersetzt Zylinder
    await pets.connect(alice).unequip(id, 1); // Brille ab
    a = attrs(decodeUri(await pets.tokenURI(id)));
    expect([a.Kopf, a.Gesicht, a.Ruecken]).to.deep.equal(["Krone", "Keins", "Fluegel"]);
    await expect(pets.connect(alice).equip(id, 0)).to.be.revertedWithCustomError(pets, "ItemNotOwned");
  });

  it("Nur Owner darf anziehen", async () => {
    const { pets, alice, bob } = await loadFixture(fast);
    const { id } = await mintPet(pets, alice);
    await expect(pets.connect(bob).equip(id, 0)).to.be.revertedWithCustomError(pets, "NotPetOwner");
  });

  it("Renderer nur durch Owner austauschbar", async () => {
    const { pets, alice } = await loadFixture(fast);
    await expect(pets.connect(alice).setRenderer(alice.address)).to.be.revertedWithCustomError(pets, "OwnableUnauthorizedAccount");
  });
});

describe("Cosmetics", () => {
  it("Kauf direkt ins TBA, Preis + MaxSupply erzwungen", async () => {
    const { pets, cosmetics, alice } = await loadFixture(fast);
    const { account } = await mintPet(pets, alice);
    await cosmetics.connect(alice).buy(2, 2, account, { value: ethers.parseEther("0.004") });
    expect(await cosmetics.balanceOf(account, 2)).to.equal(2n);
    await expect(cosmetics.connect(alice).buy(2, 1, account, { value: ethers.parseEther("0.002") })).to.be.revertedWithCustomError(
      cosmetics,
      "SoldOut",
    );
    await expect(cosmetics.connect(alice).buy(1, 1, account, { value: 1n })).to.be.revertedWithCustomError(
      cosmetics,
      "WrongPayment",
    );
  });
});

describe("Arena", () => {
  async function setup() {
    const f = await deployAll();
    const a = await mintPet(f.pets, f.alice);
    const b = await mintPet(f.pets, f.bob);
    return { ...f, a, b };
  }

  it("Gewinner bekommt Soulbound-Trophy + 70 % Pool im TBA; Host 20 %, Treasury 10 %", async () => {
    const { arena, trophy, checkin, host, alice, bob, deployer, a, b } = await loadFixture(setup);
    const { settled } = await runTournament(arena, checkin, host, [
      { who: alice, petId: a.id },
      { who: bob, petId: b.id },
    ]);
    const winnerAcc = settled!.winnerPet === a.id ? a.account : b.account;
    expect(await trophy.balanceOf(winnerAcc)).to.equal(1n);
    expect(await ethers.provider.getBalance(winnerAcc)).to.equal(ethers.parseEther("0.014"));
    expect(await arena.pending(host.address)).to.equal(ethers.parseEther("0.004"));
    expect(await arena.pending(deployer.address)).to.equal(ethers.parseEther("0.002"));
    expect(await trophy.locked(1)).to.equal(true);
  });

  it("Falsche / fremde Check-in-Signatur wird abgelehnt", async () => {
    const { arena, host, alice, bob, a } = await loadFixture(setup);
    const now = BigInt(await time.latest());
    await arena.createTournament(zone("u0qj8b"), now, now + 3600n, 0, commitOf(seedOf("x")), host.address);
    const sig = await signCheckIn(arena, bob, alice.address, a.id, 1n, now + 600n); // bob ist nicht der Signer
    await expect(arena.connect(alice).join(1, a.id, now + 600n, sig)).to.be.revertedWithCustomError(arena, "BadSignature");
  });

  it("Signatur ist an Spieler gebunden (kein Weiterreichen)", async () => {
    const { arena, host, checkin, alice, bob, a, b } = await loadFixture(setup);
    const now = BigInt(await time.latest());
    await arena.createTournament(zone("u0qj8b"), now, now + 3600n, 0, commitOf(seedOf("x")), host.address);
    const sig = await signCheckIn(arena, checkin, alice.address, a.id, 1n, now + 600n);
    await expect(arena.connect(bob).join(1, b.id, now + 600n, sig)).to.be.revertedWithCustomError(arena, "BadSignature");
  });

  it("Reveal mit falschem Seed scheitert; ohne Reveal -> Refund nach Fenster", async () => {
    const { arena, host, checkin, alice, a } = await loadFixture(setup);
    const now = BigInt(await time.latest());
    const fee = ethers.parseEther("0.01");
    await arena.createTournament(zone("u0qj8b"), now, now + 3600n, fee, commitOf(seedOf("richtig")), host.address);
    const sig = await signCheckIn(arena, checkin, alice.address, a.id, 1n, now + 600n);
    await arena.connect(alice).join(1, a.id, now + 600n, sig, { value: fee });
    await time.increase(3601);
    await arena.close(1);
    await mine(1);
    await expect(arena.reveal(1, seedOf("falsch"))).to.be.revertedWithCustomError(arena, "BadReveal");
    await expect(arena.refund(1)).to.be.revertedWithCustomError(arena, "NotInWindow");
    await mine(200);
    await arena.refund(1);
    expect(await arena.pending(alice.address)).to.equal(fee);
    await expect(arena.connect(alice).withdraw()).to.changeEtherBalance(alice, fee);
  });

  it("Doppelte Anmeldung (gleicher Spieler) verboten", async () => {
    const { arena, host, checkin, alice, pets, a } = await loadFixture(setup);
    const a2 = await mintPet(pets, alice);
    const now = BigInt(await time.latest());
    await arena.createTournament(zone("u0qj8b"), now, now + 3600n, 0, commitOf(seedOf("x")), host.address);
    await arena.connect(alice).join(1, a.id, now + 600n, await signCheckIn(arena, checkin, alice.address, a.id, 1n, now + 600n));
    await expect(
      arena.connect(alice).join(1, a2.id, now + 600n, await signCheckIn(arena, checkin, alice.address, a2.id, 1n, now + 600n)),
    ).to.be.revertedWithCustomError(arena, "AlreadyJoined");
  });

  it("Trophy ist soulbound (kein Transfer aus dem TBA)", async () => {
    const { arena, trophy, checkin, host, alice, bob, a, b } = await loadFixture(setup);
    const { settled } = await runTournament(arena, checkin, host, [
      { who: alice, petId: a.id },
      { who: bob, petId: b.id },
    ]);
    const [winner, winAcc] = settled!.winnerPet === a.id ? [alice, a.account] : [bob, b.account];
    const acc = await ethers.getContractAt("PetAccount", winAcc);
    const data = trophy.interface.encodeFunctionData("transferFrom", [winAcc, winner.address, 1n]);
    await expect(acc.connect(winner).execute(await trophy.getAddress(), 0n, data, 0)).to.be.revertedWithCustomError(
      trophy,
      "Soulbound",
    );
  });
});

describe("Arena: Skalierung", () => {
  it("Worst Case: 32 Teilnehmer, Reveal-Gas bleibt unter 2M", async () => {
    const f = await deployAll();
    const signers = (await ethers.getSigners()).slice(6, 38);
    const players = [];
    for (const s of signers) players.push({ who: s, petId: (await mintPet(f.pets, s)).id });
    const now = BigInt(await time.latest());
    await f.arena.createTournament(zone("u0qj8b"), now, now + 3600n, 0, commitOf(seedOf("big")), f.host.address);
    for (const p of players) {
      const sig = await signCheckIn(f.arena, f.checkin, p.who.address, p.petId, 1n, now + 600n);
      await f.arena.connect(p.who).join(1, p.petId, now + 600n, sig);
    }
    await time.increase(3601);
    await f.arena.close(1);
    await mine(1);
    const rc = await (await f.arena.reveal(1, seedOf("big"))).wait();
    console.log(`      reveal gas (32 entrants): ${rc!.gasUsed}`);
    expect(rc!.gasUsed).to.be.lt(2_000_000n);
  });
});

describe("Fusion 2 -> 1", () => {
  it("Kein XP-Exploit: Fusion vernichtet immer Wert (asymmetrisch Lv-hoch + Lv5)", async () => {
    const { pets, alice } = await loadFixture(fast);
    const a = await mintPet(pets, alice);
    const b = await mintPet(pets, alice);
    await interactN(pets, alice, a.id, 300);
    await interactN(pets, alice, b.id, 43);
    const ta = ref.totalXp((await pets.getPet(a.id)).level, (await pets.getPet(a.id)).xp);
    const tb = ref.totalXp((await pets.getPet(b.id)).level, (await pets.getPet(b.id)).xp);
    await pets.connect(alice).fuse(a.id, b.id);
    const k = await pets.getPet(a.id);
    const tk = ref.totalXp(k.level, k.xp);
    expect(tk).to.equal(ta + tb / 2n);
    expect(tk).to.be.lt(ta + tb);
  });

  it("Level < 5 oder fremdes Pet -> verboten", async () => {
    const { pets, alice, bob } = await loadFixture(fast);
    const a = await mintPet(pets, alice);
    const b = await mintPet(pets, alice);
    const c = await mintPet(pets, bob);
    await expect(pets.connect(alice).fuse(a.id, b.id)).to.be.revertedWithCustomError(pets, "FusionNotAllowed");
    await interactN(pets, alice, a.id, 43);
    await interactN(pets, bob, c.id, 43);
    await expect(pets.connect(alice).fuse(a.id, c.id)).to.be.revertedWithCustomError(pets, "NotPetOwner");
    await expect(pets.connect(alice).fuse(a.id, a.id)).to.be.revertedWithCustomError(pets, "FusionNotAllowed");
  });

  it("Stats/Level gemaess Formel, Burn, fusionCount/generation", async () => {
    const { pets, alice } = await loadFixture(fast);
    const a = await mintPet(pets, alice);
    const b = await mintPet(pets, alice);
    await interactN(pets, alice, a.id, 43, 0);
    await interactN(pets, alice, b.id, 80, 2);
    const pa = await pets.getPet(a.id);
    const pb = await pets.getPet(b.id);
    await pets.connect(alice).fuse(a.id, b.id);
    const pk = await pets.getPet(a.id);

    for (let i = 0; i < 4; i++) expect(pk.stats[i]).to.equal(ref.fuseStat(pa.stats[i], pb.stats[i], 0n));
    const [lvl, rem] = ref.levelFromXp(ref.totalXp(pa.level, pa.xp) + ref.totalXp(pb.level, pb.xp) / 2n);
    expect(pk.level).to.equal(lvl);
    expect(pk.xp).to.equal(rem);
    expect(lvl).to.be.gt(pa.level); // 80 + 21.5 Aktionen -> Level-Boost
    expect(pk.fusionCount).to.equal(1n);
    expect(pk.generation).to.equal(2n);
    // Gen-Vererbung: jedes 16-Bit-Gen stammt von A, B oder ist eine Mutation; Bits ueber den Genen bleiben von A
    const mask = (1n << 128n) - 1n;
    expect(pk.dna >> 128n).to.equal(pa.dna >> 128n);
    let fromA = 0, fromB = 0;
    for (let i = 0n; i < 8n; i++) {
      const g = (x: bigint) => (x >> (16n * i)) & 0xffffn;
      if (g(pk.dna) === g(pa.dna)) fromA++;
      else if (g(pk.dna) === g(pb.dna)) fromB++;
    }
    expect(fromA + fromB).to.be.gte(5); // max. wenige Mutationen
    expect(pk.dna & mask).to.not.equal(0n);
    expect(await pets.exists(b.id)).to.equal(false);
    await expect(pets.ownerOf(b.id)).to.be.revertedWithCustomError(pets, "ERC721NonexistentToken");
  });
});

describe("Marketplace", () => {
  async function listed() {
    const f = await deployAll();
    const a = await mintPet(f.pets, f.alice);
    await f.cosmetics.connect(f.alice).buy(1, 3, a.account, { value: ethers.parseEther("0.003") });
    await f.pets.connect(f.alice).approve(await f.market.getAddress(), a.id);
    await f.market.connect(f.alice).list(a.id, ethers.parseEther("1"));
    return { ...f, a };
  }

  it("Kauf: Pet + gesamtes TBA-Inventar wechseln zum Kaeufer, 2.5 % Fee", async () => {
    const { market, pets, cosmetics, alice, bob, deployer, a } = await loadFixture(listed);
    await market.connect(bob).buy(a.id, 0n, { value: ethers.parseEther("1") });
    expect(await pets.ownerOf(a.id)).to.equal(bob.address);
    const acc = await ethers.getContractAt("PetAccount", a.account);
    expect(await acc.owner()).to.equal(bob.address);
    expect(await cosmetics.balanceOf(a.account, 1)).to.equal(3n); // Inventar ist mitgewandert
    expect(await market.pending(alice.address)).to.equal(ethers.parseEther("0.975"));
    expect(await market.pending(deployer.address)).to.equal(ethers.parseEther("0.025"));
  });

  it("Drain-before-sale: Verkaeufer leert TBA nach Listing -> Kauf revertiert", async () => {
    const { market, cosmetics, alice, bob, a } = await loadFixture(listed);
    const acc = await ethers.getContractAt("PetAccount", a.account);
    const data = cosmetics.interface.encodeFunctionData("safeTransferFrom", [a.account, alice.address, 1n, 3n, "0x"]);
    await acc.connect(alice).execute(await cosmetics.getAddress(), 0n, data, 0);
    await expect(market.connect(bob).buy(a.id, 0n, { value: ethers.parseEther("1") })).to.be.revertedWithCustomError(
      market,
      "InventoryChanged",
    );
  });

  it("Re-Listing nach Drain: Kaeufer mit altem expectedState geschuetzt", async () => {
    const { market, cosmetics, alice, bob, a } = await loadFixture(listed);
    const acc = await ethers.getContractAt("PetAccount", a.account);
    const data = cosmetics.interface.encodeFunctionData("safeTransferFrom", [a.account, alice.address, 1n, 3n, "0x"]);
    await acc.connect(alice).execute(await cosmetics.getAddress(), 0n, data, 0);
    await market.connect(alice).list(a.id, ethers.parseEther("1"));
    await expect(market.connect(bob).buy(a.id, 0n, { value: ethers.parseEther("1") })).to.be.revertedWithCustomError(
      market,
      "InventoryChanged",
    );
  });
});

describe("PetHouse: NFC-Haus, Kapazitaet, Zufriedenheit", () => {
  it("Mint nur mit eigenem Haus mit freiem Platz (Huette = 1 Platz)", async () => {
    const { pets, houses, alice, bob } = await loadFixture(fast);
    const hut = await mintHouse(houses, alice.address, 0);
    await mintPet(pets, alice, hut);
    await expect(pets.connect(alice).mint(hut, { value: ethers.parseEther("0.01") })).to.be.revertedWithCustomError(
      houses,
      "HouseFull",
    );
    // fremdes Haus
    await expect(pets.connect(bob).mint(hut, { value: ethers.parseEther("0.01") })).to.be.revertedWithCustomError(
      houses,
      "NotHouseOwner",
    );
    // Stufe bestimmt die Plaetze: Villa = 5
    const villa = await mintHouse(houses, alice.address, 4);
    for (let i = 0; i < 5; i++) await mintPet(pets, alice, villa);
    await expect(pets.connect(alice).mint(villa, { value: ethers.parseEther("0.01") })).to.be.revertedWithCustomError(
      houses,
      "HouseFull",
    );
    expect((await houses.houses(villa)).occupants).to.equal(5n);
  });

  it("Pflegen ohne gueltigen Scan scheitert (falscher Schluessel, abgelaufen, Replay, fremder Spieler)", async () => {
    const { pets, houses, alice, bob } = await loadFixture(fast);
    const { id } = await mintPet(pets, alice);

    // Signatur mit falschem Schluessel (z.B. kopierte/erfundene URL)
    const bad = await signScan(houses, alice.address, id);
    const forged = ethers.hexlify(ethers.randomBytes(65));
    await expect(pets.connect(alice).interact(id, 3, bad.expiry, forged, { value: await pets.careFee() })).to.be.reverted;

    // abgelaufen
    const old = await signScan(houses, alice.address, id, 10);
    await time.increase(60);
    await expect(pets.connect(alice).interact(id, 3, old.expiry, old.sig, { value: await pets.careFee() })).to.be.revertedWithCustomError(
      houses,
      "ScanExpired",
    );

    // Replay: gleiche Signatur nur einmal
    const ok = await signScan(houses, alice.address, id);
    await pets.connect(alice).interact(id, 3, ok.expiry, ok.sig, { value: await pets.careFee() });
    await expect(pets.connect(alice).interact(id, 3, ok.expiry, ok.sig, { value: await pets.careFee() })).to.be.revertedWithCustomError(
      houses,
      "BadScan",
    );

    // Signatur an Spieler gebunden: Bob kann Alices Scan nicht benutzen
    const forAlice = await signScan(houses, alice.address, id);
    await expect(pets.connect(bob).interact(id, 3, forAlice.expiry, forAlice.sig, { value: await pets.careFee() })).to.be.revertedWithCustomError(
      pets,
      "NotPetOwner",
    );
  });

  it("Nicht untergebrachtes Pet laesst sich nicht pflegen (Auszug), nach Einzug wieder", async () => {
    const { pets, houses, alice } = await loadFixture(fast);
    const { id, houseId } = await mintPet(pets, alice);
    await houses.connect(alice).moveOut(id);
    expect(await houses.houseOf(id)).to.equal(0n);
    await expect(care(pets, alice, id)).to.be.revertedWithCustomError(houses, "NotHoused");
    await houses.connect(alice).moveIn(id, houseId);
    await care(pets, alice, id);
    expect((await pets.getPet(id)).xp).to.equal(20n);
  });

  it("Zufriedenheit sinkt je nach Stufe: Huette schnell, Villa langsam", async () => {
    const { pets, houses, alice } = await loadFixture(fast);
    const hut = await mintPet(pets, alice, await mintHouse(houses, alice.address, 0));
    const villa = await mintPet(pets, alice, await mintHouse(houses, alice.address, 4));
    expect(await houses.moodOf(hut.id)).to.equal(100n);
    await time.increase(86400); // 1 Tag
    const mh = await houses.moodOf(hut.id);
    const mv = await houses.moodOf(villa.id);
    expect(mh).to.be.closeTo(60n, 1n); // -40/Tag
    expect(mv).to.be.closeTo(94n, 1n); // -6/Tag
    await time.increase(3 * 86400);
    expect(await houses.moodOf(hut.id)).to.equal(0n);
    expect(await houses.moodOf(villa.id)).to.be.closeTo(76n, 1n); // 4 Tage * 6
  });

  it("Vernachlaessigtes Pet bekommt weniger XP, Pflege hebt die Zufriedenheit; Haus gibt nie > 100 %", async () => {
    const { pets, houses, alice } = await loadFixture(fast);
    const { id } = await mintPet(pets, alice, await mintHouse(houses, alice.address, 0));
    await care(pets, alice, id); // Mood 100 -> volle 20 XP
    expect((await pets.getPet(id)).xp).to.equal(20n);
    await time.increase(3 * 86400); // Mood 0
    await care(pets, alice, id); // 50 % -> +10
    expect((await pets.getPet(id)).xp).to.equal(30n);
    expect(await houses.moodOf(id)).to.be.closeTo(25n, 1n); // +25 pro Pflege
  });

  it("Ohne Haus sinkt die Zufriedenheit wie in der Huette; Umziehen verschluckt keinen Verfall", async () => {
    const { pets, houses, alice } = await loadFixture(fast);
    const villa = await mintHouse(houses, alice.address, 4);
    const { id } = await mintPet(pets, alice, villa);
    await time.increase(86400); // Villa: -6 -> ~94
    await houses.connect(alice).moveOut(id);
    expect(await houses.moodOf(id)).to.be.closeTo(94n, 1n);
    await time.increase(86400); // draussen: -40 -> ~54
    expect(await houses.moodOf(id)).to.be.closeTo(54n, 1n);
    await houses.connect(alice).moveIn(id, villa);
    expect(await houses.moodOf(id)).to.be.closeTo(54n, 1n);
    await time.increase(86400); // wieder Villa-Rate
    expect(await houses.moodOf(id)).to.be.closeTo(48n, 1n);
  });

  it("Verkauf des Pets raeumt den Platz; Kaeufer braucht ein eigenes Haus", async () => {
    const { pets, houses, alice, bob } = await loadFixture(fast);
    const hut = await mintHouse(houses, alice.address, 0);
    const { id } = await mintPet(pets, alice, hut);
    await pets.connect(alice).transferFrom(alice.address, bob.address, id);
    expect((await houses.houses(hut)).occupants).to.equal(0n);
    expect(await houses.houseOf(id)).to.equal(0n);
    await expect(care(pets, bob, id)).to.be.revertedWithCustomError(houses, "NotHoused");
    await expect(houses.connect(bob).moveIn(id, hut)).to.be.revertedWithCustomError(houses, "NotHouseOwner");
    const bobHouse = await mintHouse(houses, bob.address, 1);
    await houses.connect(bob).moveIn(id, bobHouse);
    await care(pets, bob, id);
  });

  it("Haus nur uebertragbar wenn leer; neuer Besitzer kann Chip neu programmieren", async () => {
    const { pets, houses, alice, bob } = await loadFixture(fast);
    const hut = await mintHouse(houses, alice.address, 0);
    const { id } = await mintPet(pets, alice, hut);
    await expect(houses.connect(alice).transferFrom(alice.address, bob.address, hut)).to.be.revertedWithCustomError(
      houses,
      "HouseNotEmpty",
    );
    await houses.connect(alice).moveOut(id);
    await houses.connect(alice).transferFrom(alice.address, bob.address, hut);
    await expect(houses.connect(alice).setTag(hut, alice.address)).to.be.revertedWithCustomError(houses, "NotHouseOwner");
    // alter Schluessel gilt weiter, bis der neue Besitzer ihn tauscht
    const fresh = ethers.Wallet.createRandom();
    await houses.connect(bob).setTag(hut, fresh.address);
    await expect(houses.connect(bob).moveIn(id, hut)).to.be.revertedWithCustomError(houses, "NotPetOwner");
    expect((await houses.houses(hut)).tag).to.equal(fresh.address);
    expect(tagWallet(hut).address).to.not.equal(fresh.address);
  });

  it("Fusion gibt den Platz des verbrannten Pets frei", async () => {
    const { pets, houses, alice } = await loadFixture(fast);
    const house = await mintHouse(houses, alice.address, 1); // 2 Plaetze
    const a = await mintPet(pets, alice, house);
    const b = await mintPet(pets, alice, house);
    await interactN(pets, alice, a.id, 43);
    await interactN(pets, alice, b.id, 43);
    expect((await houses.houses(house)).occupants).to.equal(2n);
    await pets.connect(alice).fuse(a.id, b.id);
    expect((await houses.houses(house)).occupants).to.equal(1n);
    await mintPet(pets, alice, house); // Platz wieder frei
  });
});

describe("Caretaker (Handy-App darf nur pflegen)", () => {
  const caretakerSetup = async () => {
    const f = await loadFixture(fast);
    const phone = ethers.Wallet.createRandom().connect(ethers.provider);
    const until = BigInt(await time.latest()) + 30n * 86400n;
    return { ...f, phone, until };
  };
  const careAs = async (pets: any, houses: any, phone: any, owner: string, id: bigint) => {
    const { expiry, sig } = await signScan(houses, owner, id);
    return pets.connect(phone).interact(id, 3, expiry, sig, { value: await pets.careFee() });
  };

  it("Besitzer berechtigt Handy-Schluessel und schickt Gas mit; Handy pflegt, Scan bleibt Pflicht", async () => {
    const { pets, houses, alice, phone, until } = await caretakerSetup();
    const { id } = await mintPet(pets, alice);
    await expect(
      pets.connect(alice).authorizeCaretaker(phone.address, until, { value: ethers.parseEther("0.5") }),
    ).to.emit(pets, "CaretakerSet");
    expect(await ethers.provider.getBalance(phone.address)).to.equal(ethers.parseEther("0.5"));
    expect(await pets.isCaretaker(alice.address, phone.address)).to.equal(true);

    await expect(careAs(pets, houses, phone, alice.address, id)).to.emit(pets, "Interacted");
    // ohne gueltigen Chip-Scan geht es auch fuer den Caretaker nicht
    await expect(pets.connect(phone).interact(id, 3, until, ethers.hexlify(ethers.randomBytes(65)), { value: await pets.careFee() })).to.be.reverted;
  });

  it("Caretaker darf nichts ausser pflegen (kein Transfer, keine Fusion, keine neue Berechtigung)", async () => {
    const { pets, alice, bob, phone, until } = await caretakerSetup();
    const a = await mintPet(pets, alice);
    const b = await mintPet(pets, alice);
    await pets.connect(alice).authorizeCaretaker(phone.address, until, { value: ethers.parseEther("0.5") });
    await expect(pets.connect(phone).transferFrom(alice.address, bob.address, a.id)).to.be.reverted;
    await expect(pets.connect(phone).fuse(a.id, b.id)).to.be.reverted;
    // fremde Pets kann der Caretaker von Alice nicht pflegen
    const { id } = await mintPet(pets, bob);
    const houses = await ethers.getContractAt("PetHouse", await pets.houses());
    await expect(careAs(pets, houses, phone, bob.address, id)).to.be.revertedWithCustomError(pets, "NotPetOwner");
  });

  it("laeuft ab, kann widerrufen werden und endet beim Verkauf des Pets", async () => {
    const { pets, houses, alice, bob, phone, until } = await caretakerSetup();
    const { id } = await mintPet(pets, alice);
    await pets.connect(alice).authorizeCaretaker(phone.address, until, { value: ethers.parseEther("0.5") });
    await (await careAs(pets, houses, phone, alice.address, id)).wait();

    await pets.connect(alice).revokeCaretaker(phone.address);
    await expect(careAs(pets, houses, phone, alice.address, id)).to.be.revertedWithCustomError(pets, "NotPetOwner");

    await pets.connect(alice).authorizeCaretaker(phone.address, until);
    await time.increaseTo(until + 1n);
    await expect(careAs(pets, houses, phone, alice.address, id)).to.be.revertedWithCustomError(pets, "NotPetOwner");

    // Verkauf: Berechtigung gehoert Alice, nicht dem Pet (frisches Pet, das erste ist inzwischen verhungert)
    const { id: id2 } = await mintPet(pets, alice);
    const now = BigInt(await time.latest());
    await pets.connect(alice).authorizeCaretaker(phone.address, now + 86400n);
    await pets.connect(alice).transferFrom(alice.address, bob.address, id2);
    const h2 = await mintHouse(houses, bob.address);
    await houses.connect(bob).moveIn(id2, h2);
    await expect(careAs(pets, houses, phone, bob.address, id2)).to.be.revertedWithCustomError(pets, "NotPetOwner");
  });

  it("prueft Parameter (Nulladresse, selbst, Vergangenheit, > 90 Tage)", async () => {
    const { pets, alice, phone } = await caretakerSetup();
    const now = BigInt(await time.latest());
    await expect(pets.connect(alice).authorizeCaretaker(ethers.ZeroAddress, now + 100n)).to.be.revertedWithCustomError(pets, "InvalidCaretaker");
    await expect(pets.connect(alice).authorizeCaretaker(alice.address, now + 100n)).to.be.revertedWithCustomError(pets, "InvalidCaretaker");
    await expect(pets.connect(alice).authorizeCaretaker(phone.address, now - 1n)).to.be.revertedWithCustomError(pets, "InvalidExpiry");
    await expect(pets.connect(alice).authorizeCaretaker(phone.address, now + 91n * 86400n)).to.be.revertedWithCustomError(pets, "InvalidExpiry");
  });
});

describe("Caretaker: Ein-/Auslagern (Handy-App)", () => {
  it("Caretaker darf Pets aus- und einziehen lassen; Fremde und abgelaufene Caretaker nicht", async () => {
    const { pets, houses, alice, bob } = await loadFixture(fast);
    const phone = ethers.Wallet.createRandom().connect(ethers.provider);
    const stranger = ethers.Wallet.createRandom().connect(ethers.provider);
    await alice.sendTransaction({ to: phone.address, value: ethers.parseEther("1") });
    await alice.sendTransaction({ to: stranger.address, value: ethers.parseEther("1") });
    const h1 = await mintHouse(houses, alice.address, 1);
    const { id } = await mintPet(pets, alice, h1);

    // ohne Berechtigung: nein
    await expect(houses.connect(phone).moveOut(id)).to.be.revertedWithCustomError(houses, "NotPetOwner");

    const until = BigInt(await time.latest()) + 30n * 86400n;
    await pets.connect(alice).authorizeCaretaker(phone.address, until);
    await houses.connect(phone).moveOut(id);
    expect(await houses.houseOf(id)).to.equal(0n);
    await expect(houses.connect(stranger).moveIn(id, h1)).to.be.revertedWithCustomError(houses, "NotPetOwner");

    // einziehen: nur in Haeuser desselben Besitzers
    const bobHouse = await mintHouse(houses, bob.address, 1);
    await expect(houses.connect(phone).moveIn(id, bobHouse)).to.be.revertedWithCustomError(houses, "NotHouseOwner");
    await houses.connect(phone).moveIn(id, h1);
    expect(await houses.houseOf(id)).to.equal(h1);

    // abgelaufen
    await time.increaseTo(until + 1n);
    await expect(houses.connect(phone).moveOut(id)).to.be.revertedWithCustomError(houses, "NotPetOwner");
    // Besitzer selbst kann weiterhin
    await houses.connect(alice).moveOut(id);
  });
});

describe("PetHouse: Admin-Rolle (Minter)", () => {
  it("nur Owner und eingetragene Minter praegen Haeuser; Minter koennen keine Admins ernennen", async () => {
    const { houses, deployer, alice, bob } = await loadFixture(fast);
    const tag = ethers.Wallet.createRandom().address;

    await expect(houses.connect(alice).mintHouse(alice.address, 0, tag)).to.be.revertedWithCustomError(houses, "NotMinter");
    expect(await houses.canMint(alice.address)).to.equal(false);
    expect(await houses.canMint(deployer.address)).to.equal(true);

    // nur der Owner ernennt
    await expect(houses.connect(alice).setMinter(alice.address, true)).to.be.revertedWithCustomError(houses, "OwnableUnauthorizedAccount");
    await expect(houses.connect(deployer).setMinter(alice.address, true)).to.emit(houses, "MinterSet").withArgs(alice.address, true);

    await houses.connect(alice).mintHouse(bob.address, 2, tag);
    expect(await houses.ownerOf(1n)).to.equal(bob.address);
    expect((await houses.houses(1n)).tier).to.equal(2n);

    // Minter ernennt keine weiteren
    await expect(houses.connect(alice).setMinter(bob.address, true)).to.be.revertedWithCustomError(houses, "OwnableUnauthorizedAccount");

    // Entzug wirkt sofort; Owner behaelt das Recht
    await houses.connect(deployer).setMinter(alice.address, false);
    await expect(houses.connect(alice).mintHouse(alice.address, 0, tag)).to.be.revertedWithCustomError(houses, "NotMinter");
    await houses.connect(deployer).mintHouse(deployer.address, 0, tag);
  });
});

describe("Hungern: Level-Verlust bei 0 % Zufriedenheit, danach Tod", () => {
  const DAY = 86400;
  /** Pet in einer Huette (-40/Tag) auf Level 3 bringen; danach ist die Zufriedenheit 100 */
  async function level3() {
    const f = await loadFixture(fast);
    const hut = await mintHouse(f.houses, f.alice.address, 0);
    const { id } = await mintPet(f.pets, f.alice, hut);
    await interactN(f.pets, f.alice, id, 11);
    const p = await f.pets.getPet(id);
    expect(p.level).to.equal(3n);
    return { ...f, id, hut, start: p };
  }
  /** Zeitpunkt, an dem die Zufriedenheit 0 erreicht */
  async function toZero(houses: any, id: bigint) {
    await time.increase(3 * DAY); // Huette: 100 -> 0 nach 2,5 Tagen
    const z = await houses.zeroSince(id);
    expect(z).to.be.greaterThan(0n);
    return z as bigint;
  }

  it("verliert pro vollem Tag auf 0 % ein Level (Stats -1) und verhungert nach Level 1", async () => {
    const { pets, houses, id, start } = await level3();
    const z = await toZero(houses, id);
    await time.increaseTo(z + BigInt(DAY) - 10n);
    expect((await pets.getPet(id)).level).to.equal(3n);
    let [lost, dead, next] = await pets.starvation(id);
    expect([lost, dead, next]).to.deep.equal([0n, false, z + BigInt(DAY)]);

    await time.increaseTo(z + BigInt(DAY));
    const p = await pets.getPet(id);
    expect(p.level).to.equal(2n);
    expect(p.xp).to.equal(0n);
    for (let i = 0; i < 4; i++) expect(p.stats[i]).to.equal(start.stats[i] - 1n);

    await time.increaseTo(z + 2n * BigInt(DAY));
    expect((await pets.getPet(id)).level).to.equal(1n);
    await time.increaseTo(z + 3n * BigInt(DAY));
    [lost, dead, next] = await pets.starvation(id);
    expect(dead).to.equal(true);
    expect(next).to.equal(0n);
    expect((await pets.getPet(id)).level).to.equal(0n);
    const json = decodeUri(await pets.tokenURI(id));
    expect(attrs(json).Status).to.equal("Verhungert");
  });

  it("Pflege stoppt das Hungern; verlorene Level bleiben, spaeteres Hungern zaehlt neu", async () => {
    const { pets, houses, alice, id } = await level3();
    const z = await toZero(houses, id);
    await time.increaseTo(z + BigInt(DAY) + BigInt(DAY / 2)); // 1,5 Tage auf 0 -> 1 Level weg
    await expect(care(pets, alice, id)).to.emit(pets, "Starved").withArgs(id, 1n, 2n);
    expect(await houses.zeroSince(id)).to.equal(0n);
    expect((await pets.getPet(id)).level).to.equal(2n);

    // Laune 25 -> 0 nach ~15 h, dann erst nach einem vollen Tag auf 0 der naechste Verlust
    await time.increase(15 * 3600 + 60);
    const z2 = await houses.zeroSince(id);
    expect(z2).to.be.greaterThan(z);
    await time.increaseTo(z2 + BigInt(DAY) - 10n);
    expect((await pets.getPet(id)).level).to.equal(2n);
    await time.increaseTo(z2 + BigInt(DAY));
    expect((await pets.getPet(id)).level).to.equal(1n);
  });

  it("Umziehen setzt die Hunger-Uhr nicht zurueck", async () => {
    const { pets, houses, alice, id } = await level3();
    const z = await toZero(houses, id);
    await houses.connect(alice).moveOut(id);
    expect(await houses.zeroSince(id)).to.equal(z);
    const villa = await mintHouse(houses, alice.address, 4);
    await houses.connect(alice).moveIn(id, villa);
    expect(await houses.zeroSince(id)).to.equal(z);
    await time.increaseTo(z + BigInt(DAY));
    expect((await pets.getPet(id)).level).to.equal(2n);
  });

  it("Verhungertes Pet: keine Pflege, kein Transfer, keine Fusion; Freilassen geht", async () => {
    const { pets, houses, alice, bob, id } = await level3();
    const z = await toZero(houses, id);
    await time.increaseTo(z + 3n * BigInt(DAY));
    await expect(care(pets, alice, id)).to.be.revertedWithCustomError(pets, "PetDead");
    await expect(pets.connect(alice).transferFrom(alice.address, bob.address, id)).to.be.revertedWithCustomError(
      pets,
      "PetDead",
    );
    await expect(pets.connect(alice).release(id)).to.emit(pets, "Released");
    expect(await houses.houseOf(id)).to.equal(0n);
  });

  it("Freilassen eines verhungerten Pets: Rucksack verfaellt (Strafe), Hausplatz wird frei", async () => {
    const { pets, houses, cosmetics, alice, id, hut } = await level3();
    const account = await pets.accountOf(id);
    await cosmetics.connect(alice).buy(1, 2, account, { value: ethers.parseEther("0.002") });
    await alice.sendTransaction({ to: account, value: ethers.parseEther("0.5") });
    const z = await toZero(houses, id);
    await time.increaseTo(z + 3n * BigInt(DAY)); // nur "lazy" tot -> release muss selbst festschreiben
    const occBefore = (await houses.houses(hut)).occupants;

    // vorher herausholen geht nicht: Rucksack-Wallet ist gesperrt, solange das Pet tot ist
    const acc = await ethers.getContractAt("PetAccount", account);
    await expect(acc.connect(alice).execute(alice.address, ethers.parseEther("0.5"), "0x", 0)).to.be.revertedWithCustomError(
      acc,
      "PetDead",
    );

    await expect(pets.connect(alice).release(id)).to.emit(pets, "Released");
    expect(await pets.exists(id)).to.equal(false);
    expect((await houses.houses(hut)).occupants).to.equal(occBefore - 1n);
    expect(await cosmetics.balanceOf(alice.address, 1)).to.equal(0n);
    expect(await cosmetics.balanceOf(account, 1)).to.equal(2n);
    expect(await ethers.provider.getBalance(account)).to.equal(ethers.parseEther("0.5"));
  });

  it("Eier hungern nicht; nach dem Schluepfen startet das Pet satt", async () => {
    const { pets, houses, alice } = await loadFixture(fast);
    const hut = await mintHouse(houses, alice.address, 0);
    const egg = await mintEgg(pets, alice, hut);
    await time.increase(10 * DAY);
    const [lost, dead] = await pets.starvation(egg.id);
    expect([lost, dead]).to.deep.equal([0n, false]);
    await pets.connect(alice).hatch(egg.id);
    expect(await houses.moodOf(egg.id)).to.equal(100n);
    expect((await pets.getPet(egg.id)).level).to.equal(1n);
  });

  it("Wiederbeleben: totes Pet kommt fuer 0.0005 ETH als Baby mit voller Laune zurueck", async () => {
    const { pets, houses, alice, bob, deployer, id } = await level3();
    const price = await pets.revivePrice();
    expect(price).to.equal(ethers.parseEther("0.0005"));
    // lebend -> nichts wiederzubeleben
    await expect(pets.connect(alice).revive(id, { value: price })).to.be.revertedWithCustomError(pets, "NotDead");

    const z = await toZero(houses, id);
    await time.increaseTo(z + 3n * BigInt(DAY)); // nur "lazy" tot, noch nicht festgeschrieben
    expect((await pets.starvation(id))[1]).to.equal(true);
    await expect(pets.connect(bob).revive(id, { value: price })).to.be.revertedWithCustomError(pets, "NotPetOwner");
    await expect(pets.connect(alice).revive(id, { value: price - 1n })).to.be.revertedWithCustomError(pets, "WrongPayment");

    const deadPet = await pets.getPet(id);
    const before = await ethers.provider.getBalance(await pets.getAddress());
    await expect(pets.connect(alice).revive(id, { value: price })).to.emit(pets, "Revived").withArgs(id, alice.address);
    expect(await ethers.provider.getBalance(await pets.getAddress())).to.equal(before + price);

    const p = await pets.getPet(id);
    expect(p.level).to.equal(2n);
    expect(p.xp).to.equal(0n);
    for (let i = 0; i < 4; i++) expect(p.stats[i]).to.equal(deadPet.stats[i]); // Stats wie beim Tod
    expect(await houses.moodOf(id)).to.equal(100n);
    const [lost, dead] = await pets.starvation(id);
    expect([lost, dead]).to.deep.equal([0n, false]);
    expect(attrs(decodeUri(await pets.tokenURI(id))).Status).to.equal(undefined);

    // lebt wieder: Rucksack, Pflege und Transfer gehen, zweites Wiederbeleben nicht
    const acc = await ethers.getContractAt("PetAccount", await pets.accountOf(id));
    await alice.sendTransaction({ to: await acc.getAddress(), value: 1n });
    await acc.connect(alice).execute(alice.address, 1n, "0x", 0);
    await care(pets, alice, id);
    await expect(pets.connect(alice).revive(id, { value: price })).to.be.revertedWithCustomError(pets, "NotDead");
    await pets.connect(alice).transferFrom(alice.address, bob.address, id);

    // Preis ist ohne Neu-Deploy einstellbar, aber nur vom Owner
    await expect(pets.connect(alice).setRevivePrice(1n)).to.be.revertedWithCustomError(pets, "OwnableUnauthorizedAccount");
    await expect(pets.connect(deployer).setRevivePrice(ethers.parseEther("5"))).to.emit(pets, "RevivePriceChanged");
    expect(await pets.revivePrice()).to.equal(ethers.parseEther("5"));
  });
});

describe("PetNames: Zufallsname, einmal eigener Name", () => {
  async function setup() {
    const f = await loadFixture(fast);
    const names = await ethers.deployContract("PetNames", [await f.pets.getAddress()]);
    return { ...f, names };
  }

  it("Zufallsname ab Nummer; Besitzer benennt genau einmal, Name bleibt nach Verkauf", async () => {
    const { pets, names, alice, bob } = await setup();
    const { id } = await mintPet(pets, alice);
    const random = await names.nameOf(id);
    expect(random).to.equal(await names.defaultName(id));
    expect(await names.isNamed(id)).to.equal(false);

    await expect(names.connect(bob).setName(id, "Bello")).to.be.revertedWithCustomError(names, "NotPetOwner");
    await expect(names.connect(alice).setName(id, "Grüni der Zweite")).to.emit(names, "Named");
    expect(await names.nameOf(id)).to.equal("Grüni der Zweite");
    await expect(names.connect(alice).setName(id, "Anders")).to.be.revertedWithCustomError(names, "AlreadyNamed");

    await pets.connect(alice).transferFrom(alice.address, bob.address, id);
    expect(await names.nameOf(id)).to.equal("Grüni der Zweite");
    await expect(names.connect(bob).setName(id, "Neu")).to.be.revertedWithCustomError(names, "AlreadyNamed");
  });

  it("Eier koennen noch nicht benannt werden; ungueltige Namen werden abgelehnt", async () => {
    const { pets, names, alice } = await setup();
    const egg = await mintEgg(pets, alice);
    await expect(names.connect(alice).setName(egg.id, "Ei")).to.be.revertedWithCustomError(names, "NotHatched");
    const { id } = await mintPet(pets, alice);
    for (const bad of ["", " Bello", "Bello ", "Bel  lo", "x".repeat(25), "<script>", "Bello!", "😀"]) {
      await expect(names.connect(alice).setName(id, bad)).to.be.revertedWithCustomError(names, "InvalidName");
    }
    expect(await names.validName("Max-Moritz 2")).to.equal(true);
  });
});

describe("Seltener Schnee-Hintergrund", () => {
  // Gen 6 = Hintergrund (16 Bit ab Bit 96). Kleine Werte behalten ihren alten Hintergrund (gene % 6).
  const withBg = (dna: bigint, v: bigint) => (dna & ~(0xffffn << 96n)) | (v << 96n);

  it("5 % Schnee, alle anderen Pets behalten ihren Hintergrund", async () => {
    const { renderer } = await loadFixture(fast);
    let snow = 0;
    for (let v = 0n; v < 1200n; v++) {
      const l = await renderer.look(withBg(0n, v), 1);
      if (l.bg === 6n) snow++;
      else expect(l.bg).to.equal(v % 6n);
    }
    expect(snow).to.equal(60); // 5 %
  });

  it("Schnee zaehlt zur Seltenheit und steht in den Metadaten", async () => {
    const { pets, renderer, alice } = await loadFixture(fast);
    const plain = await renderer.look(withBg(0n, 1n), 1);
    const snowy = await renderer.look(withBg(0n, 114n), 1); // 114 / 6 = 19 -> Schnee
    expect(snowy.bg).to.equal(6n);
    expect(plain.tier).to.equal(0n);
    expect(snowy.tier).to.equal(1n); // +2 Punkte -> mindestens Rare
    const { id } = await mintPet(pets, alice);
    expect(attrs(decodeUri(await pets.tokenURI(id))).Hintergrund).to.be.a("string");
  });
});

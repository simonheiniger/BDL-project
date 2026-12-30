import { expect } from "chai";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { deployAll } from "./fixture";

const fast = () => deployAll();
const UNTIL = 4_000_000_000n;

describe("Listen ohne Event-Suche (oeffentliche RPCs begrenzen eth_getLogs)", () => {
  it("caretakersOf: Verlaengern erzeugt kein Duplikat, Widerruf bleibt gelistet aber ungueltig", async () => {
    const { pets, alice, bob } = await loadFixture(fast);
    const soon = BigInt(await time.latest()) + 7n * 86_400n;
    expect(await pets.caretakersOf(alice.address)).to.deep.equal([]);
    await pets.connect(alice).authorizeCaretaker(bob.address, soon);
    await pets.connect(alice).authorizeCaretaker(bob.address, soon + 60n);
    expect(await pets.caretakersOf(alice.address)).to.deep.equal([bob.address]);
    await pets.connect(alice).revokeCaretaker(bob.address);
    expect(await pets.caretakersOf(alice.address)).to.deep.equal([bob.address]);
    expect(await pets.isCaretaker(alice.address, bob.address)).to.equal(false);
  });

  it("importierte Handy-Freigaben und Haus-Minter sind auffindbar", async () => {
    const { pets, houses, alice, bob } = await loadFixture(fast);
    await pets.importCaretaker(alice.address, bob.address, UNTIL);
    expect(await pets.caretakersOf(alice.address)).to.deep.equal([bob.address]);
    const before = [...(await houses.minterLog())];
    await houses.setMinter(bob.address, true);
    await houses.setMinter(bob.address, true);
    expect(await houses.minterLog()).to.deep.equal([...before, bob.address]);
  });
});

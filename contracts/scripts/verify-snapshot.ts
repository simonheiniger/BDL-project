import { ethers } from "hardhat";
import fs from "fs";
import path from "path";
import { readSnapshot } from "./snapshot";

/**
 * Soll/Ist-Vergleich nach dem Import aus einer Datei (nur lesend):
 *   SNAPSHOT=seeds/migration-24888-<zeit>.json npx hardhat run scripts/verify-snapshot.ts --network localhost
 * Direkt nach dem Import ausfuehren: danach veraendern Pflege und Hunger die Werte.
 */
async function main() {
  if (!process.env.SNAPSHOT) throw new Error("SNAPSHOT fehlt");
  const snap = readSnapshot(process.env.SNAPSHOT);
  const { chainId } = await ethers.provider.getNetwork();
  const dep = JSON.parse(fs.readFileSync(path.join(__dirname, "../../app/src/contracts/deployments.json"), "utf8"))[String(chainId)];
  const at = (name: string, addr: string) => ethers.getContractAt(name, addr) as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const pets = await at("PetNFT", dep.PetNFT);
  const houses = await at("PetHouse", dep.PetHouse);
  const cos = await at("Cosmetics", dep.Cosmetics);
  const cos2 = await at("Cosmetics", dep.Cosmetics2);
  const wardrobe = await at("Wardrobe", dep.Wardrobe);
  const names = await at("PetNames", dep.PetNames);
  const trophy = await at("Trophy", dep.Trophy);

  let checks = 0;
  let errors = 0;
  const eq = (what: string, got: unknown, want: unknown) => {
    checks++;
    if (String(got).toLowerCase() === String(want).toLowerCase()) return;
    errors++;
    console.log(`  ✗ ${what}: ist ${got}, soll ${want}`);
  };

  for (const h of snap.houses) {
    const x = await houses.houses(h.id);
    eq(`Haus #${h.id} Besitzer`, await houses.ownerOf(h.id), h.owner);
    eq(`Haus #${h.id} Stufe`, x.tier, h.tier);
    eq(`Haus #${h.id} Chip`, x.tag, h.tag);
    eq(`Haus #${h.id} Nonce`, x.nonce, h.nonce);
  }

  const account = new Map<string, string>();
  const nItems = Number(await cos.itemCount());
  const nItems2 = Number(await cos2.itemCount());
  for (const s of snap.pets) {
    const acc: string = await pets.accountOf(s.id);
    account.set(s.oldAccount.toLowerCase(), acc);
    eq(`Pet #${s.id} Besitzer`, await pets.ownerOf(s.id), s.owner);
    eq(`Pet #${s.id} Werte`, (await pets.getPet(s.id)).toArray(true).flat(), s.pet.flat());
    eq(`Pet #${s.id} Haus`, await houses.houseOf(s.id), s.houseId);
    const mood = Number(await houses.moodOf(s.id)); // sinkt mit der Zeit
    eq(`Pet #${s.id} Zufriedenheit (${mood}/${s.mood})`, mood <= s.mood && mood >= s.mood - 2, true);
    for (const [c, n, items, label] of [
      [cos, nItems, s.items, "Item"],
      [cos2, nItems2, s.items2, "Kleid"],
    ] as const) {
      const want = new Map<number, number>(items);
      for (let i = 1; i <= n; i++) eq(`Pet #${s.id} ${label} ${i}`, await c.balanceOf(acc, i), want.get(i) ?? 0);
    }
    eq(`Pet #${s.id} Outfit`, await wardrobe.equipped(s.id), s.worn);
    eq(`Pet #${s.id} Name`, (await names.isNamed(s.id)) ? await names.nameOf(s.id) : null, s.name);
    // Bild muss sich zeichnen lassen
    const meta = JSON.parse(Buffer.from((await pets.tokenURI(s.id)).split(",")[1], "base64").toString());
    eq(`Pet #${s.id} Bild`, String(meta.image).startsWith("data:image/svg+xml"), true);
  }
  const petIds = snap.pets.map((s) => Number(s.id));
  eq("Hoechste Pet-Nummer", await pets.totalMinted(), Math.max(...petIds));

  for (const w of snap.walletItems) eq(`Wallet ${w.owner} Item ${w.id}`, await (w.source === 1 ? cos : cos2).balanceOf(w.owner, w.id), w.amount);

  eq("Anzahl Urkunden", await trophy.totalSupply(), snap.trophies.length);
  // Nummern werden neu vergeben (gleiche Reihenfolge)
  for (let k = 0; k < Math.min(snap.trophies.length, Number(await trophy.totalSupply())); k++) {
    const t = snap.trophies[k];
    const id = await trophy.tokenByIndex(k);
    const i = await trophy.info(id);
    eq(`Urkunde ${k} Pet`, await trophy.ownerOf(id), account.get(t.ownerAccount.toLowerCase()));
    eq(`Urkunde ${k} Daten`, [i.tournamentId, i.zone, i.timestamp, i.entrants], [t.tournamentId, t.zone, t.timestamp, t.entrants]);
  }

  const now = (await ethers.provider.getBlock("latest"))!.timestamp;
  for (const c of snap.caretakers.filter((x) => Number(x.until) > now))
    eq(`Handy ${c.caretaker}`, await pets.caretakerUntil(c.owner, c.caretaker), c.until);
  for (const m of snap.minters) eq(`Minter ${m}`, await houses.minters(m), true);
  for (const [n, c] of Object.entries({ pets, houses, trophy, names, wardrobe })) eq(`${n} Import gesperrt`, await c.migrationClosed(), true);

  console.log(errors ? `✗ ${errors} von ${checks} Pruefungen fehlgeschlagen` : `✓ alle ${checks} Pruefungen bestanden`);
  if (errors) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

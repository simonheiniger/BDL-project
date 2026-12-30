/**
 * Accessoires des Kleiderschranks (zweiter Cosmetics-Contract, IDs 1..17, Reihenfolge = ID).
 * Der erste Cosmetics-Contract ist auf 32 Items begrenzt und im PetNFT fest verdrahtet; neue Items liegen darum hier.
 * Sprite in SpriteCosmetics = ID + 32 (art/build-sprites.mjs). Kleidung (T-Shirt bis Lederjacke, Ritterruestung)
 * faerbt PetWear auf den Koerper, der Rest sind Sprites.
 * Slot im Kleiderschrank (Wardrobe): 0 Kleidung, 1 Anstecker, 2 Ausruestung (Ruecken).
 */
const C = 0, R = 1, E = 2, L = 3;
const KLEIDUNG = 0, ANSTECKER = 1, AUSRUESTUNG = 2;

/** [Name, Preis in ETH, MaxSupply, Seltenheit, Slot]; Epic/Legendary nur aus Geschenkboxen */
export const WARDROBE_ITEMS: [string, string, number, number, number][] = [
  ["T-Shirt", "0.00001", 1000, C, KLEIDUNG], // 1 (Sprite 33)
  ["Hoodie", "0.00002", 1000, C, KLEIDUNG], // 2
  ["Latzhose", "0.00004", 300, R, KLEIDUNG], // 3
  ["Fussballtrikot", "0.00005", 300, R, KLEIDUNG], // 4
  ["Weihnachtspulli", "0.00005", 300, R, KLEIDUNG], // 5
  ["Lederjacke", "0", 100, E, KLEIDUNG], // 6
  ["Tutu", "0.00004", 300, R, KLEIDUNG], // 7
  ["Ritterruestung", "0", 100, E, KLEIDUNG], // 8
  ["Krawatte", "0.00001", 1000, C, ANSTECKER], // 9
  ["Medaille", "0.00005", 300, R, ANSTECKER], // 10
  ["Sheriffstern", "0.00004", 300, R, ANSTECKER], // 11
  ["Rettungsring", "0.00002", 1000, C, ANSTECKER], // 12
  ["Rucksack", "0.00002", 1000, C, AUSRUESTUNG], // 13
  ["Gitarre", "0.00006", 300, R, AUSRUESTUNG], // 14
  ["Bienenfluegel", "0.00005", 300, R, AUSRUESTUNG], // 15
  ["Schwert", "0", 100, E, AUSRUESTUNG], // 16
  ["Jetpack", "0", 25, L, AUSRUESTUNG], // 17
  ["Herz-Brosche", "0.00001", 1000, C, ANSTECKER], // 18 (Sprite 50)
  ["Gold-Kompass", "0.00004", 300, R, ANSTECKER], // 19 (Sprite 51)
  ["Blitz-Abzeichen", "0", 100, E, ANSTECKER], // 20 (Sprite 52)
  ["Diamant-Orden", "0", 25, L, ANSTECKER], // 21 (Sprite 53)
  ["Bogen & Koecher", "0.00005", 300, R, AUSRUESTUNG], // 22 (Sprite 54)
  ["Skateboard", "0.00005", 300, R, AUSRUESTUNG], // 23 (Sprite 55)
  ["Zauberstab", "0", 100, E, AUSRUESTUNG], // 24 (Sprite 56)
  ["Schmetterlingsfluegel", "0", 100, E, AUSRUESTUNG], // 25 (Sprite 57)
  ["Phoenix-Fluegel", "0", 25, L, AUSRUESTUNG], // 26 (Sprite 58)
  ["Ninja-Anzug", "0.00006", 300, R, KLEIDUNG], // 27 (Sprite 59)
  ["Zauberer-Robe", "0", 100, E, KLEIDUNG], // 28 (Sprite 60)
  ["Astronauten-Anzug", "0", 25, L, KLEIDUNG], // 29 (Sprite 61)
];

/** Zweite Box-Reihe (GiftBoxes2) mit den Kleiderschrank-Items: [Name, Preis, Chancen Common/Rare/Epic/Legendary] */
export const WARDROBE_BOXES: [string, string, [number, number, number, number]][] = [
  ["Kleiderkiste", "0.00002", [6500, 2800, 600, 100]],
  ["Abenteuerpaket", "0.00006", [3000, 4000, 2400, 600]],
];

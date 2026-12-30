# BDL Pets – Phygitales Web3-Tamagotchi

Bonus-Projekt im Modul *Blockchains & Distributed Ledger Technologie* (ZHAW, HS 2026)
Team: **Simon Heiniger** (heinisi5) · **Noel Wangler** (wanglnoe)

BDL Pets verbindet ein digitales Haustier auf der Blockchain mit einem **physischen, 3D-gedruckten Haus mit NFC-Chip**.
Jedes Pet ist ein ERC-721-NFT mit **eigener Wallet (ERC-6551)**: Accessoires, Siegerurkunden und Preisgeld gehören dem
Pet und wechseln beim Verkauf automatisch mit. Gepflegt wird nur, wer das Handy an den Chip seines Hauses hält.
Bild und Eigenschaften werden **vollständig on-chain** aus der DNA erzeugt.

---

## Links

| | |
|---|---|
| **Live-App** | https://bdl-project.vercel.app |
| **Android-App (APK)** | https://bdl-project.vercel.app/bdl-pets.apk |
| **iPhone** | keine App nötig – Kopplungs-QR mit der Kamera scannen, läuft in Safari |
| **Pet-Galerie** | https://bdl-project.vercel.app/galerie |
| **Quellcode** | https://github.com/simonheiniger/BDL-project |
| **Präsentation** | `docs/praesentation/index.html` (siehe unten) |
| **Blockchain** | Base Sepolia (öffentliches Testnetz), chainId `84532`, RPC `https://sepolia.base.org` |

---

## Anleitung: Live ausprobieren (ca. 5 Minuten)

Es muss **nichts installiert oder konfiguriert** werden ausser MetaMask.

1. **MetaMask** im Browser (Chrome/Firefox/Brave) installieren und einen Test-Account anlegen
   (oder einen neuen Account mit etwas Test-ETH versorgen).
2. https://bdl-project.vercel.app öffnen → **„Wallet verbinden“**. Die App schlägt das Netz *Base Sepolia* selbst vor;
   manuell: Netzwerkname `Base Sepolia`, RPC `https://sepolia.base.org`, Chain-ID `84532`, Symbol `ETH`.
3. **Ohne eigenes Haus** sichtbar: Galerie, Marktplatz, Arena (Turniere, Sieger), Minispiele-Übersicht.
4. **Eigenes Pet:** Pets können nur in einem freien Platz eines Hauses entstehen (das Haus ist das physische Objekt).
   → Gerne prägen wir Ihnen ein Haus auf Ihre Adresse – kurze Nachricht mit der Wallet-Adresse genügt.
   Danach: **„🥚 Ei kaufen“** (0.0001 ETH) → **Glücksrad drehen** → Pet schlüpft mit zufälliger Seltenheit.
5. **Pflegen** (Pet-Seite → „❤️ Pflegen“) braucht einen NFC-Scan des Hauses. Ohne physischen Chip:
   Handy koppeln (siehe nächster Abschnitt) oder die Demo in unserer Präsentation ansehen.
6. Weiteres zum Ausprobieren: **Minispiele** (z. B. Quiz mit Erklärungen, XP per signiertem Gutschein),
   **Marktplatz** (Pet inkl. Rucksack kaufen/verkaufen), **Fusion** (2 Pets ab Level 5 → 1 stärkeres),
   **Arena** (Turnier mit Standort-Check-in), **Geschenkboxen**, **Umbenennen** (einmal pro Pet).

### Handy koppeln (NFC-Pflege)
1. PC: **„📱 Handy koppeln“** → QR-Code erscheint.
2. **Android:** APK installieren (Link oben) und QR scannen. **iPhone:** QR mit der Kamera scannen (öffnet Safari).
3. PC: angezeigten Code vergleichen → **„Handy freigeben“** (eine MetaMask-Bestätigung, sendet etwas Gas-ETH mit).
4. Handy an den NFC-Chip des Hauses halten → Haus ist 15 Minuten entsperrt → im Handy pflegen.

Das Handy erhält einen eigenen Schlüssel, der **nur pflegen** darf (`authorizeCaretaker`, max. 90 Tage, widerrufbar).

---

## Was das Projekt kann

| Bereich | Umsetzung |
|---|---|
| **Pet = NFT mit Wallet** | ERC-721 + ERC-6551 Token Bound Account: Rucksack mit Accessoires (ERC-1155), Urkunden, ETH |
| **On-chain Pixel-Art** | `PetRenderer` zeichnet SVG + Metadaten aus der DNA (15 Arten, Farben inkl. Gold/Galaxie, Fell, Muster, 7 Hintergründe inkl. seltenem Schnee, 5 Evolutionsstufen) |
| **Physische Häuser** | `PetHouse` (ERC-721): 5 Stufen Hütte → Villa (Plätze, Launen-Verfall), NFC-Chip signiert jede Pflege (EIP-712) |
| **Pflege & Hunger** | XP-Kurve, Cooldown, Tageslimit. Laune sinkt täglich; bei 0 % verliert das Pet **1 Level pro Tag** und verhungert nach Level 1 (lazy berechnet, kein Cron) |
| **Ei & Zufall** | Commit-Reveal über den Blockhash des Kaufblocks, Glücksrad zeigt die on-chain gewürfelte Seltenheit |
| **Marktplatz** | Pet inkl. komplettem Rucksack; Schutz gegen „Drain-before-Sale“ (Front-Running) |
| **Fusion** | 2 → 1: Rucksack + Urkunden migrieren, Stats mit abnehmendem Bonus, DNA-Mischung mit Mutation, Burn |
| **Arena** | Regionale Turniere: Geohash-Check-in (GPS bleibt off-chain), Commit-Reveal, gewichtete Ziehung, Soulbound-Urkunde |
| **Minispiele** | 14 Spiele; Server spielt Eingaben nach und signiert XP-Gutscheine, Contract deckelt XP pro Tag |
| **Handy** | Android-App (Capacitor) bzw. iPhone in Safari; Caretaker-Delegation nur für Pflege |
| **Namen** | Zufallsname ab Schlüpfen, einmal pro Pet frei umbenennbar (`PetNames`) |

Contract-Adressen: `app/src/contracts/deployments.json`, Schlüssel `84532` (deployt am 30. Dezember 2026 mit `COOLDOWN=14400 MAX_PER_DAY=6`; `24888` = altes, zurückgesetztes Kurs-Testnetz) – z. B. PetNFT
`0x71C38C1E2F9EF2702012fee341aC400365087871`.

---

## Projektstruktur

| Ordner | Inhalt |
|---|---|
| `contracts/` | Solidity 0.8.24 (Hardhat, OpenZeppelin 5): PetNFT, PetAccount (ERC-6551), PetRenderer + Sprites, PetHouse, Cosmetics, Wardrobe, Trophy, Arena, Marketplace, GiftBoxes, PetGames, PetNames, GameMath · Tests · Deploy-/Migrationsskripte |
| `app/` | Web-App (Vite, React, wagmi/viem) · `app/api/` Vercel-Functions (RPC-Proxy, Bild-Cache, Check-in, Spiele, Reveal-Bot, Relay) · `app/android/` Handy-App |
| `checkin/` | Check-in-Service für lokale Entwicklung (Geohash, EIP-712) |
| `sim/` | Balancing-Simulation (XP-Kurve, Gewinnchancen, Fusion) |
| `hardware/` | 3D-Modelle der 5 Häuser (OpenSCAD) |
| `docs/praesentation/` | Präsentation |
| `ENTWICKLUNG.md` | Technische Details: Deploy, NFC-Chips programmieren, Admin-Werkzeug, Vercel-Setup |

---

## Lokal starten (optional)

Voraussetzung: **Node.js ≥ 20.19**. Läuft komplett lokal mit einer Hardhat-Chain – keine Schlüssel nötig.

```bash
# Abhängigkeiten
(cd contracts && npm i) && (cd checkin && npm i) && (cd app && npm i)

# Terminal 1: lokale Chain
cd contracts && npx hardhat node

# Terminal 2: Contracts + Demo-Daten
cd contracts
npx hardhat run scripts/deploy.ts --network localhost      # schreibt Adressen nach app/src/contracts/
npx hardhat run scripts/seed-demo.ts --network localhost   # Demo-Pets
cd ../checkin && npm start                                 # Check-in-Service

# Terminal 3: App
cd app && npm run dev                                      # http://localhost:5173 → „Demo-Wallet“
```

Gegen Base Sepolia statt lokal: `cd app && npm run dev:base` (Login mit MetaMask).

### Tests

```bash
cd contracts && npx hardhat test     # 108 Tests: Einheiten, E2E, Migration, Hunger, Namen, Gas mit 32 Turnier-Teilnehmern
cd checkin && npm test               # Geohash
node sim/balance-sim.mjs             # Balancing-Tabellen
```

---

## Konfiguration

Für das Ausprobieren der Live-App ist **keine Konfiguration nötig**. Nur für einen eigenen Deploy:

| Datei / Variable | Zweck |
|---|---|
| `contracts/.env` (Vorlage `.env.example`) | `BASE_RPC_URL` (optional), `PRIVATE_KEY` eines Test-Accounts für Deploy/Migration |
| `app/.env.production` | Produktionswerte der App (Testnetz, Lesen über `/api/rpc`) – im Repo |
| Vercel-Env `CHECKIN_PRIVATE_KEY`, `GAME_PRIVATE_KEY`, `REVEAL_PRIVATE_KEY` | Eigene Schlüssel für Check-in, Spiele-Gutscheine und Reveal-Bot (nie der Deploy-Key) |
| Vercel-Env Upstash/KV-Redis | Speicher für die Handy-Kopplung (`/api/relay`) |

Schlüssel sind **nicht** im Repository. Im Code stehen nur die öffentlich bekannten Hardhat-Test-Schlüssel für die lokale
Entwicklung. Details: `ENTWICKLUNG.md`.

---

## Präsentation öffnen

`docs/praesentation/index.html` direkt im Browser öffnen (Pfeiltasten zum Blättern).
Mit `python3 docs/praesentation/serve.py` läuft sie unter http://localhost:8000 inkl. Button für die Handy-Spiegelung
(scrcpy). `checkliste.html` ist unsere Demo-Checkliste.

---

## Sicherheit & bekannte Grenzen (kurz)

- **Orakel mit Obergrenzen:** Spiele-Server (max. 40 XP/Gutschein, 200 XP/Tag/Pet), Check-in-Dienst (bestimmt nie den
  Sieger), NFC-Chip (nur für den Hausbesitzer gültig, Einmal-Nonce, ≤ 1 h).
- **Reentrancy/Front-Running/Replay:** `nonReentrant` + Pull-Payments, `expectedState` beim Kauf, EIP-712 mit Nonce
  und Ablaufzeit.
- **Zufall:** Blockhash/Commit-Reveal – auf einem Testnetz ausreichend, im Mainnet wäre Chainlink VRF nötig.
- **Admin:** Owner kann Aussehen, Gebühren und Signer ändern, aber nie Pets, Items oder Spielerguthaben.
  Nächster Schritt: Multisig/Timelock.
- **Privacy:** Kein GPS on-chain (nur Geohash-Zone); NFC-Schlüssel nur im URL-Fragment. Pet-Namen sind öffentlich.
- **Testnetz-Eigenheit:** Die Kurs-Chain erzeugt nur bei Transaktionen Blöcke und ihre Uhr läuft vor; die App rechnet
  deshalb mit der Zeit des nächsten Blocks.

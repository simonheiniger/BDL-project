# BDL Pets – Präsentations- & Vorbereitungsleitfaden

> **Kurs:** Blockchains & Distributed Ledger Technologie (ZHAW, HS 2026)  
> **Abgabe (Moodle):** Montag, 7.12. · **Präsentation:** 7.12. oder 14.12. (ab 17:30 Uhr)  
> **Format:** **10 Min. Präsentation** + **10 Min. Feedback-/Fragerunde** · 1–2 Slides optional  
> **Live-App:** `https://bdl-project.vercel.app` · **Netz:** BDL Kurs-Testnetz (`chainId 24888`, RPC `http://185.48.228.49:8545`)

---

## 1. Ablaufplan für die 10-Minuten-Präsentation

Der Dozent will keine Marketing-Show, sondern **Probleme, Knackpunkte, Designentscheidungen und eine laufende Live-Demo**.

| Zeit | Abschnitt | Inhalt / Fokus |
|---|---|---|
| **0:00 – 1:15** | **1. Problemstellung & Idee** | Was bei klassischen Web2-Spielen & einfachen NFT-Projekten fehlt – und was *BDL Pets* (Phygital Web3-Tamagotchi) anders macht. |
| **1:15 – 4:15** | **2. Hauptschwierigkeiten / Knackpunkte** | Die 4–5 spannendsten technischen Hürden & unsere Lösungen (ERC-6551 Sicherheit, On-Chain-Art unter 24 KB, Fusions-Exploit aus der Simulation, Geofencing + Commit-Reveal, NFC + Android-Caretaker-App, off-chain Minispiele). |
| **4:15 – 8:30** | **3. Live-Demo der DApp** | Durchlauf am echten Produkt: Pet + TBA → NFC-Haus & Handy-App → Minispiel + Gutschein einlösen → Fusion / Arena / Marktplatz. |
| **8:30 – 10:00** | **4. Zielvergleich & Next Steps** | Was ursprünglich geplant war vs. was wir erreicht (und übertroffen) haben + ehrliche Grenzen & nächste Schritte. |

### Vorschlag für 2 optionale Slides (kompakt & visuell)

- **Slide 1 – Problem, Konzept & Architektur:**
  - *Links:* Problem (statische NFTs, Server-Abhängigkeit, MetaMask-Reibung, Pay-to-Win) → Lösung (*BDL Pets*: Pet = NFT mit eigener Wallet + physisches 3D-NFC-Haus).
  - *Rechts:* Architektur-Diagramm (`PetNFT` ↔ `ERC-6551 TBA` [Cosmetics, Soulbound Trophies, ETH], `PetHouse` + NFC/Android-App, `PetGames` EIP-712 Gutscheine, `Arena` Geofence + Commit-Reveal, `Marketplace`).
- **Slide 2 – Die 5 grössten Knackpunkte & Lösungen (plus Zielvergleich):**
  1. **ERC-6551 Sicherheit:** Drain-before-Sale-Schutz via `state()` + gesperrte Approvals; Migration *vor* `_burn()`.
  2. **On-Chain Pixel-Art:** 15 Spezies, 4-Bit-Palette, 4 Contracts (< 24 KB EIP-170), Gas von 16M → 11M optimiert.
  3. **Balancing & Fusions-Exploit:** Simulation fand Wertschöpfung (−11 % Burn) → Umstellung auf XP-Formel + Diminishing Returns.
  4. **Phygital & UX:** NFC-Signatur + `Caretaker`-Delegation (30 Tage, Least Privilege) in eigener Android-App; 14 off-chain Minispiele mit gebündeltem EIP-712 `claim()`.
  5. **Privacy & Zufall:** Standort bleibt off-chain (Geohash + EIP-712 Check-in), Commit-Reveal + `blockhash` (wie RANDAO).

---

## 2. Problemstellung, die wir gelöst haben

### Ausgangslage (Warum ist das schwer?)
1. **Klassische Spiele (Web2):** Spielfortschritt, Items und Trophäen liegen in der Datenbank eines Betreibers – kein echtes Eigentum, kein offener Handel, Regeln sind eine Blackbox (z. B. verstecktes Pay-to-Win).
2. **Typische Web3-NFTs:** Meist nur statische Bilder auf IPFS ohne echtes Gameplay. Zubehör gehört der Spieler-Wallet statt dem Charakter, Trophäen lassen sich handeln (Prestigeverlust), und **jede kleine Aktion erfordert eine MetaMask-Bestätigung + Gas** (katastrophale UX).
3. **Brücke in die reale Welt (Phygital):** Wie verknüpft man ein physisches Objekt (3D-gedrucktes Haus) und lokale Treffpunkte (Arena-Turniere) mit Smart Contracts – ohne GPS-Daten öffentlich auf die Blockchain zu schreiben und ohne dass das Handy die Haupt-Wallet braucht?

### Unsere Lösung: BDL Pets
Ein **phygitales Web3-Tamagotchi**, bei dem jedes Pet ein **ERC-721-NFT mit eigener Smart-Contract-Wallet (ERC-6551 Token Bound Account)** ist:
- **Alles gehört dem Pet:** Cosmetics (ERC-1155), Soulbound-Siegerurkunden (ERC-5192) und Turnier-Preisgeld liegen im TBA des Pets und wechseln beim Verkauf automatisch mit.
- **100 % On-Chain-Grafik:** Pixel-Art-SVG (15 Spezies, 10 Farben, 4 Evolutionsstufen, getragene Cosmetics) wird live aus der DNA im Smart Contract gerendert – kein IPFS, kein Bild-Server.
- **Physische 3D-Häuser mit NFC + Android Companion-App:** Pets wohnen in 3D-gedruckten Häusern (5 Stufen); gepflegt wird per NFC-Scan am Handy über eine eingeschränkte 30-Tage-`Caretaker`-Rolle – ohne MetaMask am Handy.
- **14 server-geprüfte Retro-Minispiele:** Off-chain kostenlos spielbar, über signierte EIP-712-Gutscheine gebündelt in einer einzigen Transaktion einlösbar.
- **Regionale Geofencing-Arena:** Standorte bleiben privat (nur Geohash-Zone on-chain), fairer Zufall über Commit-Reveal + Blockhash, verifizierbares No-Pay-to-Win.

---

## 3. Hauptschwierigkeiten / Knackpunkte & unsere Lösungen

> **Tipp für die Präsentation:** Wähle für die 3 Minuten im Vortrag die **4–5 stärksten Knackpunkte** aus (z. B. 1, 2, 3, 4 und 6) – alle anderen hast du als Ass im Ärmel für die Q&A-Runde!

### Knackpunkt 1: ERC-6551 Sicherheit (Drain-before-Sale, Fusion & Self-Ownership)
- **Problem A – Front-Running („Drain-before-Sale“):** Ein Verkäufer listet ein Pet mit wertvollen Cosmetics und ETH im TBA. Sobald ein Käufer `buy()` sendet, zieht der Verkäufer kurz vorher per Front-Running alles aus dem TBA ab – der Käufer kauft eine leere Hülle.
  - **Lösung:** Jede ausgehende Transaktion aus `PetAccount` erhöht einen Zähler `state`. `Marketplace` speichert beim Listing den `state`, und der Käufer übergibt den gesehenen `state` – hat sich etwas bewegt, revertiert der Kauf. Zusätzlich sind `approve` / `setApprovalForAll` im TBA gesperrt, sonst könnte ein externer Operator Assets abziehen, ohne `state` zu erhöhen.
- **Problem B – Reihenfolge bei der 2→1 Fusion:** Wird das zweite Pet zuerst verbrannt (`_burn`), hat sein TBA keinen Owner mehr (`ownerOf` revertiert) – alle Cosmetics, ETH und Trophäen wären für immer eingefroren!
  - **Lösung:** Strenge Reihenfolge in `PetNFT.fuse()` (`nonReentrant`): 1. Checks → 2. `PetAccount(burnTBA).sweepTo(keepTBA)` (Cosmetics + ETH, Least Privilege: PetNFT darf kein beliebiges `execute`) → 3. `Trophy.migrate(burnTBA, keepTBA)` (einzige Ausnahme der Soulbound-Sperre) → 4. Stats/XP/DNA neu berechnen → 5. `_burn(burnId)`.
- **Problem C – Self-Ownership:** Schickt jemand Pet #1 an seine eigene TBA-Adresse, gehört es sich selbst – niemand kann je wieder signieren.
  - **Lösung:** `PetNFT` blockiert Transfers in die eigene TBA (`SelfOwnership`). *(Ehrliche Grenze: tiefere Zyklen A→TBA(B) & B→TBA(A) sind ein bekanntes ERC-6551-Grundproblem.)*

### Knackpunkt 2: 100 % On-Chain Pixel-Art unter dem 24-KB- & Gas-Limit
- **Problem:** Ein Solidity-Contract darf maximal **24 KB Bytecode** gross sein (EIP-170). 15 animierte Spezies mit Ohren, Schwänzen, Augen, Mustern, Hintergründen und Cosmetics als SVG-Strings sprengen sowohl die 24 KB als auch das RPC-Read-Gas-Limit (30M).
- **Lösung:**
  - **4-Bit-Pixelformat:** 2 Pixel pro Byte (16 Farb-Indizes statt voller RGB-Strings → ~14 KB für alle 15 Spezies). Die echten Farben werden erst beim Rendern aus dem Farb-Gen eingesetzt.
  - **Modularisierung in 4 Contracts:** `PetRenderer` (~19 KB), `SpriteBodies` (~11 KB), `SpriteExtras` (~2 KB), `PetDecor` (~7 KB) – erzeugt durch ein Build-Script (`contracts/art/build-sprites.mjs`) mit identischen Kopf-/Augen-Ankern, sodass Mischlinge (z. B. Katze mit Drachenhörnern) und Cosmetics immer pixelgenau sitzen.
  - **Gas-Optimierung:** Wortweises Kopieren statt Byte-für-Byte senkte `tokenURI` im Worst Case von ~16M auf **~11M Gas** (automatischer Test prüft `< 15M`).
  - **Live-Cosmetic-Prüfung:** `tokenURI` prüft on-chain, ob das angezogene Cosmetic noch im TBA liegt – wird es verkauft, verschwindet es sofort aus dem Bild.

### Knackpunkt 3: Balancing-Exploit bei der Fusion (durch Simulation gefunden!)
- **Problem:** Unsere erste Fusions-Formel war level-basiert (`Level' = max + floor(min/4)`). Unsere Simulation (`sim/balance-sim.mjs`) deckte einen **kritischen Ökonomie-Exploit** auf:
  - Ein Level-20-Pet + ein billiges Level-5-„Futter-Pet“ ergab Level 21 = **−11 % XP-Vernichtung**, also **Wertschöpfung aus dem Nichts**! Leveln über Futter-Pets wäre ~5× schneller gewesen als reguläre Pflege.
- **Lösung:** Umstellung auf **XP-basierte Fusion** (`XP' = XP_keep + 50 % · XP_burn`), **Diminishing Returns** auf den Stat-Bonus (`+30 % / (1 + fusionCount)`) und `fusionCount' = max(beide) + 1`, damit man den Zähler nicht über ein frisches Pet „waschen“ kann. Ergebnis: Jede Fusion vernichtet Wert (Token-Sink, ~58 % Burn-Rate nach 1 Jahr laut Simulation), bleibt aber wegen besserer Stats, Breeding-Mischlingen und 1-Pet-pro-Turnier-Regel attraktiv.

### Knackpunkt 4: Physisches 3D-Haus (NFC) & Pflege ohne MetaMask am Handy
- **Problem:** Wenn Spieler ihr Pet nur nach einem physischen NFC-Scan am 3D-Haus pflegen können, brauchen sie am Handy einen einfachen Workflow – aber niemand will seinen Haupt-Private-Key (MetaMask-Seed) auf eine Handy-App kopieren oder am Handy jede Pflege-Transaktion durch MetaMask klicken.
- **Lösung:**
  - **Zweistufige Hardware-Bindung (`PetHouse`):** Jedes 3D-gedruckte Haus (5 OpenSCAD-Stufen, 27-mm-NFC-Ausnehmung) ist ein ERC-721 mit hinterlegter Chip-Adresse. Der NFC-Sticker speichert `/house/<id>#k=<ChipKey>` im URL-Fragment (`#` wird nie an Server gesendet!). Die App signiert pro Pflege ein EIP-712 `Scan(player, petId, houseId, nonce, expiry)`.
  - **`Caretaker`-Delegation (Least Privilege):** Die Android-Companion-App (Capacitor 6) erzeugt lokal einen eigenen Wegwerf-Schlüssel. Am PC koppelt man per QR-Code oder 8-stelligem Code (über `/api/relay`), vergleicht einen 4-stelligen Sicherheitscode und bestätigt **einmal pro Monat** `PetNFT.authorizeCaretaker(handy, +30 Tage)` (schickt etwas Test-ETH für Gas mit).
  - **Sicherheit:** Das Handy darf **ausschliesslich** `interact`, `moveIn` und `moveOut` aufrufen – niemals verkaufen, transferieren oder fusionieren. Widerruf jederzeit möglich (`revokeCaretaker`), und bei Pet-Verkauf automatisch ungültig.
  - **Android App Links:** Über `/.well-known/assetlinks.json` (SHA-256 des APK-Zertifikats) öffnet das Handy beim NFC-Scan direkt unsere App statt den Browser.

### Knackpunkt 5: Regionale Geofencing-Arena – Datenschutz & fairer Zufall
- **Problem A – Privacy:** GPS-Koordinaten auf einer öffentlichen, unveränderlichen Blockchain wären ein dauerhaftes Bewegungsprofil.
  - **Lösung:** Standort geht **nie** on-chain. Der Check-in-Service (`api/checkin.ts`) prüft den **Geohash-Präfix** (z. B. `u0qnnw` ≈ 1,2 × 0,6 km rund um die ZHAW), speichert keine Koordinaten und stellt eine 10-Minuten-EIP-712-Signatur aus, gebunden an `(player, petId, tournamentId, expiry)`.
- **Problem B – Manipulierbarer Zufall:** `block.prevrandao` oder `blockhash` allein kann vom Block-Proposer beeinflusst werden; ein zentraler Seed allein vom Veranstalter.
  - **Lösung – Commit-Reveal + Blockhash (wie Ethereum RANDAO):**
    1. Beim Erstellen committet der Organizer `keccak256(seed)` (im Browser erzeugt & gesichert).
    2. Nach Anmeldeschluss fixiert `close()` den `closeBlock` (dessen Hash beim Commit unbekannt war).
    3. `reveal(seed)` kombiniert `keccak256(seed, blockhash(closeBlock), tournamentId)` und lost erst dann **Disziplin** (Sprint/Kraftprobe/Rätsel/Ausdauer → kein Meta-Gaming vorab!) und **Sieger** (gewichtete Lotterie mit Floor `C = 2000`, damit Neulinge realistische Chancen behalten).
    4. *Ehrliche Grenze:* Das Last-Revealer-Problem bleibt – bricht der Organizer ab, können alle nach 200 Blöcken per `refund()` ihr Startgeld zurückholen (kein Gewinn für den Organizer).

### Knackpunkt 6: 14 Minispiele – Leveln ohne Transaktion pro Runde & Anti-Cheat
- **Problem:** Jede einzelne Spielrunde on-chain zu speichern wäre langsam und teuer; andererseits darf der Server einer vom Browser gemeldeten Punktzahl niemals blind vertrauen.
- **Lösung:**
  - **Zustandslose Runden-Tokens (AES-256-GCM):** Server gibt verschlüsseltes Token + Seed aus (keine Datenbank nötig, Seed bei Quiz geheim).
  - **Deterministisches Nachspielen (`app/api/_games.ts`):** Derselbe Code läuft im Browser und auf dem Server (`api/game.ts`). Der Server spielt alle Eingaben nach (Züge, Sprung-/Tick-Zeitpunkte, BFS-Erreichbarkeit jedes Steins bei Pet-Tetris, fixe Physik-Ticks bei Breakout/Space-Pet/Flappy, garantierter sicherer Erstklick bei Minen-Suche) + Mindestspielzeit-Prüfung.
  - **Gebündeltes Einlösen (`PetGames.claim`):** Beliebig viele EIP-712-Gutscheine werden in **einer** Transaktion eingelöst. On-chain-Grenzen: Nonce gegen Doppel-Einlösen, max. 40 XP/Gutschein, **max. 200 Spiel-XP pro Pet und Tag** (Spiele ergänzen die Haus-Pflege, ersetzen sie nicht).
  - **Erweiterung ohne Redeploy:** Wir konnten die Spielhalle auf 14 Spiele ausbauen und sauber 7× `+AGI` / 7× `+INT` verteilen, ohne `PetGames.sol` neu zu deployen (nutzt das bestehende `kind == 2 ? AGI : INT` im Contract).

### Knackpunkt 7: Reale Betriebs-Hürden (Vercel, Testnetz & Browser)
*(Kurz erwähnen – zeigt echte Engineering-Praxis!)*
- **Mixed Content (HTTPS → HTTP):** Vercel läuft auf HTTPS, das ZHAW-Testnetz auf HTTP → Browser blockieren direkte Reads. Lösung: Whitelisted Read-Only-Proxy `/api/rpc` (max. 50 Batch-Calls, 64 KB), während MetaMask-Transaktionen direkt ans Testnetz gehen.
- **PWA-Cache-Falle:** Alte Service-Worker lieferten nach Deploys veraltete `index.html` mit gelöschten JS-Hashes (leerer Bildschirm). Lösung: `selfDestroying: true` + Ausschluss von `/assets/` im SPA-Rewrite.
- **Automining-Uhr des Kurs-Testnetzes:** Bleibt das Testnetz tagelang ohne Blöcke, springt `block.timestamp` bei der nächsten Transaktion schlagartig nach vorn (sichtbar am Mood-Decay).
- **MetaMask Blockaid False Positive:** Neue `*.vercel.app`-dApps mit Delegations-Calls (`authorizeCaretaker`) wurden pauschal geflaggt → offizieller False-Positive-Report eingereicht.

---

## 4. Live-Demo-Drehbuch (ca. 4–5 Minuten)

### Checkliste 30 Minuten vor der Präsentation
- [ ] Laptop im WLAN, Browser auf **`https://bdl-project.vercel.app`**, MetaMask entsperrt auf **BDL-Test (`chainId 24888`)**.
- [ ] Genug Test-ETH auf PC-Wallet **und** auf der gekoppelten Android-App (`0.05+ ETH`).
- [ ] Mindestens **2 Pets ≥ Level 5** (für eine echte Live-Fusion, oder 1 Ei + 1 erwachsenes Pet zum Herzeigen).
- [ ] **3D-gedrucktes Haus mit NFC-Chip** griffbereit + Android-Handy mit installierter **BDL Pets APK** (bereits gekoppelt & 30 Tage freigegeben).
- [ ] **Offenes Arena-Turnier** vorbereitet (oder live im Browser ein 5-Minuten-Turnier für die ZHAW-Zone `u0qnnw` eröffnen!).
- [ ] **Plan B:** Falls das Kurs-Testnetz oder WLAN unerwartet hängt, lokal im Terminal vorbereiten (`hardhat node` + `deploy` + `seed-demo`), oder ein 60-Sekunden-Backup-Screencast der NFC-Pflege.

### Schritt-für-Schritt-Choreografie (4–5 Min.)
1. **Startseite & Pet-Detail (45 Sek.):**
   - Zeige die eigene Pet-Sammlung (on-chain Pixel-Art-SVG, Seltenheit, Evolutionsstufe, Zufriedenheit).
   - Öffne ein Pet → zeige seine **eigene ERC-6551 Wallet (TBA-Adresse)**, **Cosmetics** (Item kaufen/anziehen → erscheint sofort live im on-chain SVG!) und **Soulbound-Trophäen**.
2. **Phygital: 3D-Haus + NFC + Android-App (60 Sek.):**
   - Halte das physische 3D-gedruckte Haus hoch & scanne den NFC-Chip mit dem Android-Handy.
   - Die **BDL Pets App** öffnet sich automatisch (App Link), schaltet das Haus für 15 Min. frei → einmal **Füttern/Trainieren** direkt am Handy (**ohne MetaMask!**) → sofort sichtbar auf dem PC (XP & Fokus-Stat steigen).
   - Kurz erklären: „Das Handy ist nur als 30-Tage-Caretaker freigegeben – es kann niemals Pets verkaufen.“
3. **Spielhalle – Off-Chain spielen, gebündelt claimen (45 Sek.):**
   - Kurz die 14 Retro-Spiele zeigen (7× `+AGI`, 7× `+INT`), z. B. 15 Sekunden **Pet-Turm** oder **2048** anspielen → Gutschein landet oben rechts → **1 Klick „Einlösen“** (`PetGames.claim`) → XP + Level-Up-Vorschau live!
4. **Fusion 2→1 (45 Sek.):**
   - Zeige die Fusions-Vorschau (Drag & Drop zweier Lv-5-Pets): Vorschau zeigt XP-Übertrag, Stat-Bonus mit Diminishing Returns, **Mischlings-Breeding** (Ohren/Schwanz) und dass Cosmetics/Trophäen/ETH vor dem Burn ins Ziel-TBA wandern.
5. **Arena-Turnier & Marktplatz (45 Sek.):**
   - Kurz das offene Turnier (Zone `u0qnnw`, Gewinnwahrscheinlichkeiten je Challenge, Organizer-Modal `➕ Turnier eröffnen` & Commit-Reveal-Ablauf) sowie den **Marktplatz** (mit Drain-before-Sale-Schutz) + **Galerie** (`/galerie`) zeigen.

---

## 5. Abgleich mit den 4 Bewertungskriterien

### (a) Funktionale Korrektheit
- **59/59 automatisierte Hardhat-Tests** bestehen (`cd contracts && npx hardhat test`): decken ERC-6551 TBA, Drain-before-Sale, Self-Ownership, Fusion + Inventar-/Trophäen-Migration, PetHouse + NFC-Signatur + Caretaker-Rechte, PetGames-Gutscheine + Tageslimit, Arena Commit-Reveal + Refund, 32-Teilnehmer-Gas-Test (~633k Gas) und Render-Gas-Limit (< 15M) ab.
- **Check-in-Tests** (`cd checkin && npm test`: Geohash-Zellenprüfung) & **deterministische Spiel-Simulations-Tests** für alle Minispiel-Engines.
- **Balance-Simulation** (`node sim/balance-sim.mjs`): 10 000 Monte-Carlo-Turniere (Abweichung < 0,5 Prozentpunkte), XP-Kurven-, Fusions- und Supply-Simulation.
- **End-to-End ausführbar** auf dem öffentlichen Deployment (`https://bdl-project.vercel.app`) gegen das ZHAW-Kurs-Testnetz (`24888`) inkl. lauffähiger Android-APK (`bdl-pets.apk`).

### (b) Geplante Funktionalität & Schwierigkeitsgrad
Hohe technische Tiefe über fast alle Themen des BDL-Moduls:
- **Token-Standards:** ERC-721 (`PetNFT`, `PetHouse`), ERC-1155 (`Cosmetics`), ERC-6551 + ERC-1167 Proxies (`ERC6551Registry`, `PetAccount`), ERC-5192 Soulbound (`Trophy`).
- **Kryptografie & Off-Chain-Brücken:** EIP-712 strukturierte Signaturen an **3 Stellen** (NFC-Scan, Geofence-Check-in, Spiel-Gutscheine), Commit-Reveal + Blockhash (RANDAO-Prinzip), AES-256-GCM zustandslose Tokens.
- **Full-Stack & Hardware:** 11+ Solidity-Contracts, React/Vite/wagmi-PWA, Vercel Serverless APIs, Capacitor Android-App mit App Links, parametrische OpenSCAD-3D-Modelle (5 Hausstufen).

### (c) Erreichte Funktionalität vs. ursprüngliche Zielsetzung

| Bereich | Ursprüngliche Zielsetzung (MVP) | Tatsächlich erreicht | Status |
|---|---|---|---|
| **Pet-NFT + TBA (ERC-6551)** | Eigenes Pet mit TBA, Cosmetics, Soulbound-Trophäen | Vollständig on-chain inkl. `sweepTo`, `Trophy.migrate`, Drain-before-Sale-Schutz, `SelfOwnership`-Guard | **100 % erfüllt** |
| **On-Chain Grafik** | 6 Tierarten, einfach generierte Optik | **15 animierte Pixel-Art-Spezies**, 10 Farben, Mischlings-Breeding, 4 Evolutionsstufen, live geprüfte Cosmetics (< 11M Gas) | **Übertroffen** |
| **Physische Komponente** | Einfacher NFC-Link pro Pet (Erlebnis-MVP) | **5-Stufen-3D-Häuser (`PetHouse` ERC-721)**, kryptografische NFC-Signaturpflicht, **eigene Android-App** mit `Caretaker`-Delegation, **Admin-NFC-Provisioning (`/admin`)** | **Stark übertroffen** |
| **Gameplay & Leveln** | On-chain Pflege + 3 einfache Minispiele | On-chain Pflege + **14 server-geprüfte Retro-Minispiele** (7× AGI, 7× INT, progressive Schwierigkeit, gebündeltes `claim()`) | **Stark übertroffen** |
| **Fusion 2→1** | Level-/Stat-Fusion + Burn | Exploit per Simulation behoben → XP-Formel, Diminishing Returns, Gen-Mischung + Mutation | **100 % erfüllt + gehärtet** |
| **Geofencing-Arena** | Turniere per CLI-Skript erstellen & auslosen | Vollständiges **Browser-Organizer-UI** (GPS/Preset-Zonen, lokales Seed-Backup, `close` / `reveal` / `refund`) + Check-in-API | **Übertroffen** |
| **Marktplatz & UX** | Einfache Entwickler-UI | Durchgängiger **Retro-Pixel-Art-Look**, Drag-&-Drop-Fusion, geführter 3-Schritt-Handy-Assistent, deutsche Fehlermeldungen | **Übertroffen** |
| **Bewusste Next Steps** | *(Abgrenzung von Anfang an)* | Account Abstraction (ERC-4337), Chainlink VRF, Merkle-Turniere (> 32 Teilnehmer), NTAG 424 DNA (CMAC), Deploy auf L2 (Base) | **Klar abgegrenzt** |

### (d) Klarheit der Erklärungen & Design-Q&A
→ Siehe Abschnitt 6 unten: Alle Designentscheidungen im Format **Entscheidung → Begründung → Alternative / Ehrliche Grenze**.

---

## 6. Designentscheidungen & Q&A-Spickzettel (für die 10-Minuten-Fragerunde)

> **Goldene Regel für die Q&A:** Erst in 1–2 Sätzen klar antworten, dann kurz den Trade-off oder die ehrliche Grenze nennen. Dozenten lieben es, wenn man **Vertrauensannahmen und Grenzen offen benennt**, statt alles schönzureden!

### A. Grundsatzfrage: Warum überhaupt Blockchain?
- **Warum braucht das Spiel eine Blockchain?**
  - **Echtes Eigentum & offener Handel:** Pets, Häuser und Items gehören dem Spieler – handelbar ohne Plattform-Erlaubnis.
  - **Fälschungssichere Historie:** Soulbound-Trophäen beweisen echte Turniersiege dauerhaft on-chain.
  - **Prüfbare Fairness:** No-Pay-to-Win (`GameMath` bekommt nie Cosmetics als Input), Fusions-Formel und Gewinnwahrscheinlichkeiten sind im öffentlichen Code verifizierbar.
  - *Ehrliche Grenze:* Einzelne Pflege-Aktionen on-chain kosten Gas – deshalb haben wir als zweiten Weg off-chain Minispiele mit gebündeltem `claim()` eingebaut; produktiv würde man auf einer L2 (Base/Polygon) laufen.

### B. Standards & Smart-Contract-Architektur
- **Warum ERC-6551 (TBA) statt eines Inventar-Mappings im `PetNFT`?**
  - Ein TBA ist eine echte Wallet und kann *beliebige* Standards (ERC-20, ERC-721, ERC-1155, ETH) halten – auch künftige fremde Items. Ein Mapping würde nur unsere eigenen Items kennen und beim Verkauf nicht automatisch kompatibel mit externen Marktplätzen sein.
- **Warum eine eigene `ERC6551Registry` statt der kanonischen?**
  - Das ZHAW-Kurs-Testnetz (`24888`) hat keine vorinstallierte kanonische Registry. Unsere Implementierung ist logisch identisch zur EIP-6551 (CREATE2 + ERC-1167 Minimal Proxy ~173 Byte pro TBA).
- **Warum liegen Stats im `PetNFT` statt im TBA?**
  - Die Spiellogik braucht eine autoritative Quelle, die nur `PetNFT` ändern darf. Da Stats an der `tokenId` hängen, wechseln sie beim Verkauf automatisch mit.
- **Warum ERC-1155 für Cosmetics, aber ERC-5192 Soulbound für Trophäen?**
  - Cosmetics gibt es vielfach pro Item-ID → ERC-1155 spart Gas und erlaubt Batch-Transfer bei Fusion (`safeBatchTransferFrom`). Trophäen repräsentieren Leistung – wären sie handelbar, könnte man Prestige einfach kaufen.
- **Warum ist `PetNFT` nicht `ERC721Enumerable`, `Trophy` aber schon?**
  - `Enumerable` verteuert jeden NFT-Transfer deutlich. Für `PetNFT` reicht Event-Indexing (`Transfer`) im Frontend. Bei `Trophy` muss `migrate()` bei der Fusion aber on-chain alle Trophäen eines TBA aufzählen können.
- **Warum `evmVersion: "paris"` im Hardhat-Config?**
  - Verhindert den `PUSH0`-Opcode (Shanghai), damit alle Contracts zuverlässig auf dem älteren Hardhat-Node des Kurs-Testnetzes laufen.

### C. Sicherheit
- **Wie schützt ihr gegen „Drain-before-Sale“ (Front-Running am Marktplatz)?**
  - `PetAccount` zählt einen `state`-Counter bei jedem Abfluss hoch. Käufer übergeben den im UI gesehenen `state` an `Marketplace.buy()` → ändert der Verkäufer vorher das Inventar, revertiert der Kauf. Und `approve`/`setApprovalForAll` sind im TBA gesperrt, damit kein Operator den Zähler umgehen kann.
- **Warum `sweepTo()` statt dem `PetNFT` generelles `execute()` zu geben?**
  - **Least Privilege:** `PetNFT` darf bei Fusion nur das gesamte Inventar an ein anderes TBA verschieben, niemals beliebige Fremd-Calls aus Spielerkonten ausführen.
- **Was ist mit Reentrancy?**
  - Alle kritischen Funktionen (`fuse`, `reveal`, `buy`, `withdraw`) nutzen `ReentrancyGuard` (`nonReentrant`) + Pull-Payment-Muster (`pending[addr]`) für Auszahlungen (Ausnahme: Preisgeld direkt ins eigene TBA).
- **Warum Stats-Snapshot beim Turnier-Join?**
  - Verhindert, dass Spieler nach Anmeldung noch schnell leveln oder fusionieren. Wird ein angemeldetes Pet vor Turnierende verbrannt, zählt es beim Reveal mit Power 0.
- **Wer darf physische Häuser minten?**
  - Owner von `PetHouse` + dedizierte Minter (`setMinter`), die keine weiteren Minter ernennen dürfen – so können Teammitglieder Chips programmieren, ohne den Deploy-Key zu teilen. Bewusst einfaches Mapping statt schwerem `AccessControl` (spart Bytecode).

### D. On-Chain-Art & Rendering
- **Warum 100 % on-chain SVG statt IPFS?**
  - Kein externer Pinning-Dienst, der ausfallen kann, und das Bild reagiert **live** auf Zustand (Level-Evolution, getragenes Cosmetic). Bei IPFS müsste ein Server nach jedem Level-Up neue Metadaten pinnen.
- **Warum ist der Renderer über `setRenderer()` austauschbar?**
  - Ermöglichte uns den Ausbau von 6 auf 15 Spezies ohne Datenmigration (DNA/Stats/Besitz unverändert). *Ehrlicher Trade-off:* Der Owner kann die Optik ändern (nie aber Stats/Besitz). Produktiv würde man `setRenderer` nach Launch einfrieren oder Versionierung pro Mint-Epoche einbauen.
- **Ist `tokenURI` on-chain nicht zu teuer?**
  - `tokenURI` ist `view` (kostet 0 Gas für Nutzer), muss aber unter dem Node-Read-Gas-Limit (30M) bleiben. Durch 4-Bit-Sprites + wortweises Kopieren liegt der Worst Case bei ~11M Gas (getestet `< 15M`).

### E. Zufall, Balancing & Ökonomie
- **Warum Commit-Reveal + Blockhash statt nur `prevrandao` oder Chainlink VRF?**
  - Chainlink VRF existiert auf dem Kurs-Testnetz nicht. `prevrandao`/`blockhash` allein kann vom Block-Proposer manipuliert werden. Commit-Reveal + `blockhash(closeBlock)` trennt die Entropie (gleiches Prinzip wie **RANDAO** aus dem Kurs). *Schwäche:* Last-Revealer-Problem → gemildert durch `refund()` (Organizer hat keinen finanziellen Gewinn durch Abbruch); produktiv Kaution oder VRF.
- **Warum erst beim Reveal die Challenge auslosen?**
  - Sonst würde jeder gezielt nur das passende Stat-Pet anmelden (Meta-Gaming) → vielseitiges Training und verschiedene Pets bleiben sinnvoll.
- **Warum der Floor `C = 2000` in der Turnierformel?**
  - Ohne Floor gewinnt Lv 20 gegen Lv 1 zu 87 %, mit Floor zu 75 %. Neulinge behalten eine realistische Chance (Retention), während hohes Level trotzdem ein klarer Vorteil bleibt.
- **Warum XP-Kurve `50 · L^1.5`?**
  - Linear wäre zu schnell „durchgespielt“, quadratisch würde Gelegenheitsspieler ab Lv 10 abhängen. Exponent 1.5 gibt schnellen Einstieg (Lv 5 Fusionsreife in ~1 Woche) und echten Langzeitwert bei hohen Leveln.

### F. Physische Häuser, NFC & Android-App
- **Kann man einen NTAG213-NFC-Sticker nicht einfach kopieren?**
  - **Ja – ehrlich zugegeben!** Ein NTAG213 ist statisch kopierbar. Im Projekt ist er geschützt dadurch, dass nur der **Haus-Owner** (bzw. dessen Caretaker) pflegen darf und `setTag()` einen verlorenen/kopierten Chip sofort rotieren kann. *Next Step für echte Fälschungssicherheit:* **NTAG 424 DNA** mit dynamischem SUN/CMAC pro Scan.
- **Was passiert, wenn mein Handy gestohlen wird?**
  - Der Angreifer hat **keinen** Zugriff auf die Haupt-Wallet und kann keine Pets/Häuser verkaufen oder transferieren – der Caretaker darf nur pflegen und ein-/ausziehen, läuft nach 30 Tagen ab und lässt sich am PC mit einem Klick (`revokeCaretaker`) sofort sperren.
- **Warum braucht das Handy Test-ETH?**
  - Weil das Kurs-Netz keinen ERC-4337 Paymaster hat, signiert und zahlt der Caretaker-Key seine eigenen Pflege-Transaktionen direkt ans Kurs-Testnetz (ein paar Cent Test-ETH reichen für Hunderte Aktionen). Produktiv ersetzt ein Paymaster das komplett (gasless).

### G. Minispiele & Geofencing (Orakel-Vertrauensannahmen)
- **Sind Check-in-Service und Spiele-Server nicht zentralisierte Orakel?**
  - **Ja – bewusste pragmatische Entscheidung.** Smart Contracts können weder GPS messen noch 60-FPS-Tetris ausführen.
  - **Schadensbegrenzung:** Separate Keys (`CHECKIN_PRIVATE_KEY`, `GAME_PRIVATE_KEY` – nie der Deploy-Key!), zustandslose Server ohne Datenspeicherung, deterministisches Nachspielen statt Vertrauen auf Browser-Scores, und **harte On-Chain-Caps** (`MAX_XP_PER_VOUCHER = 40`, `MAX_XP_PER_DAY = 200`, Nonce gegen Replay).
  - *Härtung als Next Step:* Rotierende Venue-QR/NFC-Tags gegen GPS-Spoofing, m-of-n Signer-Netzwerk.

---

### H. Die 3 Standard-Reviewer-Fragen – unsere Antworten
*(Genau diese 3 Fragen stellen die Reviewer erfahrungsgemäss. Stand nach Migration 7.12.2026: Hunger, PetNames, iPhone-Companion.)*

**1. Orakel & Vertrauen – „Wo vertraut euer Contract Daten von aussen, und wie begrenzt er den Schaden?“**

| Externe Quelle | Wirkung on-chain | Worst Case | On-Chain-Schadensbegrenzung |
|---|---|---|---|
| Spiele-Server (`GAME_PRIVATE_KEY`) | XP-Gutscheine (`PetGames.claim`) | Unbegrenzt Gutscheine | `MAX_XP_PER_VOUCHER = 40`, `MAX_XP_PER_DAY = 200` pro Pet, `used[nonce]`, Ablaufzeit; kein Zugriff auf Besitz/ETH/Items; Signer austauschbar |
| Check-in-Dienst (`CHECKIN_PRIVATE_KEY`) | Turnier-Anmeldung nur in der Zone | Anmelden von überall | Sieger nicht beeinflussbar (Commit-Reveal), `MAX_ENTRANTS = 32`, Startgebühr, 1× pro Pet/Turnier; Signer austauschbar |
| NFC-Chip (physischer Schlüssel) | Pflege nur nach Scan (`PetHouse.scan`) | Chip-Key geleakt | Wertlos für Fremde: Scanner muss **Hausbesitzer** sein; Nonce + max. 1 h gültig; `setTag` rotiert den Chip |
| Turnier-Organizer (Seed) | Disziplin + Sieger | Seed zurückhalten | Seed per Commit fixiert → nichts wählbar; nach `REVEAL_WINDOW` (200 Blöcke) `refund()` für alle |

Ohne Schreibrechte: RPC-Proxy, Bild-CDN-Cache (`/api/meta`, prüft den Pet-Zustand serverseitig), Kopplungs-Relay – können nur die *Anzeige* fälschen; `Marketplace.buy(expectedState)` schützt den Käufer trotzdem. Handy-Caretaker: nur `interact`/`moveIn`/`moveOut`, ≤ 90 Tage, endet beim Verkauf.

**2. Sicherheit & Edge Cases – „Front-Running, Reentrancy, Replay, Timestamp, Admin-Key?“**
- **Front-Running:** Markt → `expectedState` (Drain-before-Sale). Zufall bei Ei/Box → Blockhash des Kauf-Blocks (beim Kauf unbekannt, Ergebnis fix; jeder darf öffnen, Nicht-Öffnen bringt nichts).
- **Reentrancy:** `nonReentrant` auf `fuse`, `release`, `buy`, `withdraw`, `reveal`, Box-`open`; Pull-Payments (`pending[]`); Fusion: erst Rucksack migrieren, dann burnen.
- **Replay:** EIP-712 (Domain mit chainId + Contract-Adresse) überall; Gutscheine `used[nonce]`; NFC-Scan `nonce++` + Ablauf; Check-in an Spieler + Pet + Turnier gebunden.
- **Block-Timestamp:** Laune, Hunger, Cooldowns rechnen in Stunden/Tagen → Sekunden-Manipulation irrelevant. *Ehrlich:* Kurs-Testnetz minet nur bei Transaktionen (Zeit springt); `blockhash` könnte der einzige Node-Betreiber beeinflussen → im Mainnet Chainlink VRF.
- **Admin-Key verloren:** Spiel läuft weiter, nur Renderer/Gebühren/Signer/Minter nicht mehr änderbar. **Gestohlen:** Aussehen, Gebühren, Signer (XP bleibt gedeckelt), gesammelte Gebühren – aber **nie** Pets, Items, Level oder Spieler-Guthaben. Import-Funktionen nach Migration für immer gesperrt (`closeMigration`). Nächster Schritt: Multisig/Timelock.
- **Spielregeln:** Pflege nur mit NFC-Scan des eigenen Hauses + Cooldown + Tageslimit; Mint nur in freie Hausplätze (Pet-Menge = gedruckte Häuser); Urkunden soulbound; Hunger wird *vor* dem Scan festgeschrieben, Umziehen setzt die Hunger-Uhr nicht zurück (Test); verhungerte Pets nicht übertragbar.

**3. Skalierung, Gas & Privacy – „1 000+ Einträge? Personendaten auf dem Ledger?“**
- **Keine Schleife über alle Nutzer:** Arena-Reveal O(N) mit N ≤ 32 (darüber Merkle-Variante), Rucksack-Sweep fix 32 Items, Fusion/DNA 4–8 Durchläufe, Häuser ≤ 5 Plätze. Einzig `Trophy.migrate` wächst mit den Siegen *eines* Pets.
- **Lazy Evaluation statt Cron:** Laune und Hunger werden in O(1) aus der Zeit berechnet und erst bei der nächsten Aktion festgeschrieben – kein Keeper muss 1 000 Pets täglich anstossen.
- **Engpass off-chain:** Eigene Pets via Event-Logs ab Block 0 → bei 1 000+ ein Indexer (The Graph). On-Chain-Rendering ~0,4 s/Pet (view, kein Gas) → CDN-Cache. Gas sparen: `claim()` bündelt Gutscheine, `balanceOfBatch`.
- **Privacy:** GPS nie on-chain – nur Geohash-Zone (z. B. `u0qn`, einige km) + Zeit eines Siegs (ehrlich: dauerhaft mit der Adresse verknüpft). NFC-Key nur im URL-Fragment `#k=` (geht nie an einen Server, wird aus Adresszeile/Verlauf gelöscht), on-chain nur die Adresse. **Pet-Namen** sind frei, öffentlich und permanent → Warnhinweis im Dialog „keine echten Namen“. Adressen pseudonym, aber alle Aktionen verknüpfbar.

## 7. Spickzettel für eure Reviewer-Rolle (am anderen Präsentationstag!)

> **Bewertungskriterien Reviewer-Rolle:**  
> **(a) Anzahl Fragen: maximal 3!** *(Lieber 3 gestochen scharfe Fragen als 6 oberflächliche – nie mehr als 3 stellen!)*  
> **(b) Detailgrad der Fragen:** Konkret auf deren Smart Contract, Datenfluss, Sicherheits- oder Vertrauensannahme beziehen – nicht „Warum habt ihr React genommen?“.  
> **(c) Vorschläge für nächste Schritte:** Immer 1–2 konkrete, technisch fundierte Verbesserungen mitgeben!

### Bewährtes Schema für eure 3 Reviewer-Fragen
Wählt während der Präsentation der anderen Gruppe **genau 3 Fragen** aus diesen Kategorien (je nachdem, was bei der Gruppe am spannendsten / verwundbarsten ist):

1. **Frage 1 – Vertrauensannahmen & Off-Chain/Orakel-Brücke:**
   - *„An welcher Stelle vertraut euer Smart Contract Daten von aussen (Server, Frontend, Nutzer-Input)? Was passiert im Worst Case, wenn dieser Server kompromittiert wird oder falsche Daten liefert – und wie begrenzt euer Contract den Schaden?“*
2. **Frage 2 – Sicherheit, Angriffsvektoren & Edge Cases:**
   - *„Habt ihr geprüft, was bei [Front-Running / Reentrancy / doppeltem Einlösen / Block-Timestamp-Manipulation / Zugriffskontrolle auf Admin-Funktionen] passiert? Wie stellt der Contract sicher, dass [konkrete Regel der Gruppe] nicht umgangen werden kann?“*
3. **Frage 3 – Skalierbarkeit, Gas-Kosten & Privacy:**
   - *„Wie verhält sich eure Lösung bei 1 000+ Nutzern (z. B. Schleifen über dynamische Arrays on-chain, Speicherwachstum, Gas-Limit) – und liegen bei euch eventuell personenbezogene Daten dauerhaft öffentlich auf dem Ledger?“*

### Fragenkatalog nach Projekt-Typ (daraus die 3 schärfsten wählen)
**Passt fast immer:**
- **Orakel:** „Welche Daten kommen von ausserhalb der Chain – und was verhindert der Contract noch, wenn diese Quelle lügt?“
- **Admin:** „Was kann jemand mit eurem gestohlenen Owner-Key anrichten – und was passiert, wenn ihr ihn verliert?“
- **Warum Blockchain:** „Welches Problem löst die Chain, das eine Datenbank nicht löst? Wem müsste man sonst vertrauen?“
- **Privacy:** „Liegen Namen, Mails, Standorte oder Noten dauerhaft on-chain? (Auch ein Hash ist rückrechenbar, wenn die Eingabe erratbar ist.)“
- **Skalierung:** „Gibt es Schleifen über Arrays, die mit der Nutzerzahl wachsen – was passiert bei 1 000+ Einträgen?“

| Projekt-Typ | Starke Fragen |
|---|---|
| **Token / DeFi / Zahlungen** | Push (`transfer` in Schleife) oder Pull-Payment – was, wenn ein Empfänger ablehnt? · Saldo *vor* dem `call` auf 0 (Reentrancy)? · Woher kommt der Preis – per Flash-Loan manipulierbar? |
| **Marktplatz / Auktion** | Was verhindert Front-Running beim Bieten (Commit-Reveal)? · Kann der Verkäufer das NFT/den Inhalt nach dem Listing noch ändern? · Wie kommt der Überbotene an sein Geld? |
| **Voting / DAO** | Sybil: Mehrfach abstimmen mit mehreren Wallets? · Token kaufen, abstimmen, verkaufen – gibt es einen Snapshot? · Sind Stimmen während der Wahl sichtbar? |
| **Lotterie / Spiel / Zufall** | Woher kommt der Zufall (`block.timestamp`/`blockhash` beeinflussbar → VRF/Commit-Reveal)? · Kann ein Spieler bei schlechtem Ergebnis abbrechen? · Was hält Bots ab? |
| **Zertifikate / Identität / Lieferkette** | Wer darf ausstellen, wie wird widerrufen? · Garantiert die Chain nur Unveränderbarkeit oder auch *Korrektheit* (Garbage in, garbage out)? · Übertragbar = verkäuflich – Soulbound? |
| **Signaturen / Off-Chain-Daten** | Replay-Schutz (Nonce, Ablauf, chainId/EIP-712)? · Server-Key geleakt – gibt es ein Limit pro Tag/Transaktion? |

> **Tipp:** Die stärkste Frage nennt eine **konkrete Funktion** aus deren Code – z. B. *„In eurem `withdraw()`: wird der Saldo vor oder nach dem `call` auf 0 gesetzt?“* Während der Live-Demo auf Funktionsnamen und Admin-Buttons achten.

### Starke Vorschläge für „Nächste Schritte“ (Kriterium c)
Passend zum Projekt der anderen Gruppe 1–2 konkrete Ideen nennen:
- **UX / Onboarding:** Account Abstraction (ERC-4337 + Paymaster) für gasless Transaktionen oder Session-Keys / Delegations-Rolle für häufige Aktionen.
- **Skalierung:** Off-Chain-Bündelung mit **EIP-712-Signaturen** oder **Merkle-Proofs** statt teurer On-Chain-Schleifen (`O(N)` → `O(log N)`), oder Migration auf eine L2 (Base/Arbitrum).
- **Sicherheit / Dezentralisierung:** Pull-Payments statt Push, Timelock/Multisig für Admin-Rechte, Commit-Reveal oder Chainlink VRF für fälschungssicheren Zufall, oder Hardening eines einzelnen Orakels durch m-of-n Signer.
- **Privacy:** Nur Hashes/Commitments oder Grob-Zonen on-chain speichern, Rohdaten off-chain halten (oder ZK-Proofs als langfristige Perspektive).

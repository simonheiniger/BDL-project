# Präsentationsplan: BDL Pets

Rahmen: 10 Minuten Vortrag, 10 Minuten Feedback. Erlaubt sind 1–2 Slides. Bewertet werden (a) Korrektheit, (b) Ziel und Schwierigkeit, (c) erreichtes Ziel gegenüber dem Plan, (d) Klarheit und Antworten auf Fragen zum Design. Die Demo trägt also (a) und (c), die Fragenrunde trägt (d).

## Zeitplan (10 Minuten)

| Min. | Teil | Wer | Inhalt |
|---|---|---|---|
| 0:00–1:30 | Slide 1: Problem und Idee | Person A | Was ist das Spiel, warum Blockchain |
| 1:30–3:30 | Slide 2: Knackpunkte | Person A | 4 Probleme und ihre Lösungen |
| 3:30–9:00 | Live-Demo | Person B (klickt), Person A (erklärt) | siehe Demo-Ablauf |
| 9:00–10:00 | Schluss | Person A | Ziel gegenüber erreicht, nächste Schritte |

## Slide 1: Problem und Idee

Titel: **BDL Pets – ein Tamagotchi, dessen Haustier wirklich dir gehört**

- Problem: In Spielen gehören Items dem Betreiber. Handel, Historie und Regeln sind eine Blackbox.
- Lösung: Jedes Pet ist ein ERC-721-NFT mit eigener Wallet (ERC-6551). Cosmetics, Trophäen und Preisgeld liegen im Pet und wechseln beim Verkauf automatisch mit.
- Phygital: Ein 3D-gedrucktes Haus mit NFC-Chip. Gepflegt wird nur nach Scan.
- Bild: Foto des Hauses, daneben ein on-chain gerendertes Pet (Screenshot aus `/galerie`).
- Kleine Architekturskizze: `PetNFT → Registry → PetAccount (TBA) → Cosmetics / Trophy / Arena / Marketplace` (siehe `docs/konzept.md` §2).

## Slide 2: Hauptschwierigkeiten

Vier Knackpunkte, je eine Zeile Problem und eine Zeile Lösung:

1. **Inventar muss mit dem Pet wandern.** ERC-6551-Wallet pro Pet. Bei Fusion zuerst `sweepTo` und `Trophy.migrate`, erst dann `_burn` (sonst wäre das Inventar für immer gesperrt, weil `ownerOf` revertiert).
2. **Käufer wird beim Pet-Verkauf betrogen (Drain-before-sale).** Der Verkäufer leert die Wallet nach dem Anschauen. Lösung: `PetAccount.state()` im Listing, Kauf revertiert bei Änderung; Approvals im TBA gesperrt.
3. **Fairer Zufall und Betrug.** Turnier per Commit-Reveal plus Blockhash. Challenge erst beim Reveal. Minispiele: Server spielt Runden nach, signiert XP-Gutschein (EIP-712), Contract begrenzt auf 200 XP pro Pet und Tag. Standort wird nie on-chain gespeichert, nur als Signatur eines Orakels geprüft.
4. **Bild komplett on-chain und im Bytecode-Limit.** 32×32-Pixel-Art als SVG im Contract, 4 Bit pro Pixel, auf mehrere Contracts verteilt (EIP-170, 24 KB). Aussehen aus 8 DNA-Genen, Mischlinge nur durch Fusion.

Optionaler Bonus (eine Zeile): Die Simulation (`sim/`) hat einen Exploit in unserer ersten Fusionsformel gefunden (−11 % Vernichtung, also Wertschöpfung durch Futter-Pets). Version 2 rechnet über XP statt Level.

## Demo-Ablauf (ca. 5,5 Minuten)

Empfehlung: lokale Hardhat-Chain mit Demo-Wallet, nicht das Kurs-Testnetz. So gibt es kein MetaMask-Popup, kein WLAN-Risiko, und das Turnier lässt sich per `FORCE_END=1` sofort abschliessen. Zusätzlich ein Backup-Bildschirmvideo der ganzen Demo bereithalten.

Vorbereitung (vor dem Vortrag, nicht live): README-Abschnitt „Lokal starten“ komplett durchlaufen. `deploy.ts`, `seed-demo.ts` (3 Pets, zwei auf Lv 5) und `create-tournament.ts` sind erledigt. Check-in-Service mit `DEMO_BYPASS=1` läuft. App offen auf `http://localhost:5173`. Das physische Haus mit Chip liegt auf dem Tisch.

| Min. | Schritt | Seite | Was man sieht | Was man sagt |
|---|---|---|---|---|
| 0:00 | Pet ansehen | `/pet/:id`, `/galerie` | Pixel-Art, Traits, Seltenheit, Evolution | „Das Bild kommt live aus `tokenURI`, kein IPFS, kein Server.“ |
| 0:45 | Ei kaufen und schlüpfen | Startseite | Glücksrad, Kartenreveal | Zufall aus Blockhash des Kaufblocks, Bot zahlt nur Gas und kann das Ergebnis nicht beeinflussen |
| 1:30 | Pflege per NFC | `/house/:id`, Haus in der Hand | Chip scannen (oder Handy-Pairing), füttern | Scan-Signatur (EIP-712) wird gegen die Chip-Adresse geprüft, Haus-Stufe bestimmt Zufriedenheit |
| 2:15 | Minispiel und Claim | `/spiele` | Runde spielen, XP-Gutschein, eine Transaktion | Server prüft nach, Contract begrenzt. Hash-Rätsel = Proof-of-Work zum Anfassen |
| 3:00 | Wardrobe und Pet-Wallet | `/boxen`, Pet-Seite | Box öffnen, Item anziehen, Inhalt der TBA | Item liegt in der Wallet des Pets, wird live im SVG geprüft |
| 3:45 | Fusion 2 → 1 | `/fusion` | Zwei Lv-5-Pets, Mischling, Inventar wandert | Reihenfolge sweep → migrate → burn, Diminishing Returns |
| 4:30 | Turnier | `/arena` | Anmelden (Check-in), Reveal, Gewinner, Trophäe | Commit-Reveal, Trophäe ist Soulbound, Preisgeld fliesst ins TBA |
| 5:15 | Verkauf | `/market` | Pet inkl. Inventar listen und mit zweitem Account (`?demo=2`) kaufen | Drain-before-sale-Schutz, 2,5 % Fee |

Falls die Zeit knapp wird, zuerst streichen: Verkauf, dann Minispiel. Nicht streichen: NFC-Haus (Alleinstellungsmerkmal), Fusion mit Inventar, Turnier.

Reihenfolge der Redeanteile: Das Haus zuerst in die Kamera halten, danach zurück zum Bildschirm. Das gibt Aufmerksamkeit und zeigt „phygital“ ohne Worte.

## Risiken und Notfallplan

| Risiko | Gegenmassnahme |
|---|---|
| NFC-Scan klappt nicht | Handy-Pairing (`/phone`) oder vorbereitetes Video dieses Schritts |
| Chain oder Service startet nicht | Backup-Video der Demo, Screenshots der Slides als Reserve |
| Turnier-Zeitfenster ist abgelaufen | `FORCE_END=1 TID=1 npx hardhat run scripts/settle.ts --network localhost`, vorher neues Turnier mit `MINUTES=60` anlegen |
| Pets nicht mehr auf Lv 5 | `seed-demo.ts` kurz vor dem Vortrag auf frischer Chain laufen lassen |
| WLAN am Veranstaltungsort | Alles lokal, nichts hängt am Kurs-Testnetz. Testnetz nur als Zusatz zeigen („läuft auch auf chainId 24888“) |

## Vorbereitung auf die Feedback-Runde

Die Antworten stehen in `docs/entscheidungen.md`. Jede Person sollte diese Fragen ohne Nachschlagen beantworten können:

1. Warum Blockchain und nicht Datenbank? (Eigentum, öffentliche Historie, prüfbare Regeln. Ehrliche Grenze: Pflege kostet Gas.)
2. Warum ERC-6551 statt Inventar-Mapping?
3. Was passiert beim Last-Revealer-Problem im Turnier? (Refund, kein Vorteil für den Organizer.)
4. Wem muss man vertrauen? (Check-in-Signer und Spiele-Server sind Orakel mit eigenen Keys, nicht dem Deploy-Key.)
5. Wie verhindert ihr Pay-to-Win? (`GameMath` bekommt nie Cosmetics als Input.)
6. Warum kein Standort on-chain? (Datensparsamkeit, permanentes Bewegungsprofil.)
7. Was wäre der nächste Schritt? (ERC-4337 gasless, Chainlink VRF, NTAG 424 DNA, L2.)
8. Gibt es Tests? (31+ Hardhat-Tests inkl. E2E, Gas-Test mit 32 Teilnehmern, Balance-Simulation mit Monte Carlo.)

## Ziel gegenüber erreicht (für den Schluss, Kriterium c)

Vor dem Vortrag gemeinsam ehrlich ausfüllen, damit die Aussage stimmt:

| Geplant | Erreicht | Abweichung |
|---|---|---|
| ERC-721 + ERC-6551, Pflege, XP | ja | |
| Fusion, Cosmetics, Trophäen (Soulbound) | ja | |
| Turnier mit Geofence und Commit-Reveal | ja | Standort-Orakel ist zentral |
| Marktplatz mit Drain-Schutz | ja | |
| Physisches Haus mit NFC | ja | |
| Zusätzlich: Minispiele, Eier, Boxen, Wardrobe, Handy-App | ja | über den ursprünglichen Plan hinaus |

## Abgabe (Moodle, Montag 7.12.)

- Repo-Stand pushen, `README.md` startet die Demo mit den dort genannten Befehlen.
- Prüfen, dass `contracts/.env` und die Chip-Schlüssel (`seeds/*.csv`) nicht im Repo liegen.
- Einmal auf einer frischen Kopie `npm i`, Deploy, Seed, App starten, damit „ausführbar“ (Kriterium a) belegt ist.

# Präsentationsplan: BDL Pets

Rahmen: 10 Minuten Vortrag, 10 Minuten Feedback. Erlaubt sind 1–2 Slides. Bewertet werden (a) Korrektheit, (b) Ziel und Schwierigkeit, (c) erreichtes Ziel gegenüber dem Plan, (d) Klarheit und Antworten auf Fragen zum Design. Die Demo trägt also (a) und (c), die Fragenrunde trägt (d).

## Zeitplan (10 Minuten)

Gleich wie in `skript.md`. Die Slides liegen in `praesentation/index.html` (Pfeiltasten, `F` für Vollbild), die Demo-Checkliste in `praesentation/checkliste.html`.

| Min. | Teil | Wer | Inhalt |
|---|---|---|---|
| 0:00–1:30 | Slide 1: Projekt | Person A | Idee, 15 Arten, drei Spielteile |
| 1:30–4:00 | Slide 2: Feature, Problem, Lösung | Person A | fünf Ketten, je ca. 30 s |
| 4:00–9:00 | Live-Demo | Person B klickt, Person A erzählt | sechs Schritte, siehe unten |
| 9:00–10:00 | Schluss | Person A | geplant gegenüber erreicht, Grenzen |

## Slide 1: Projekt vorstellen

Slogan: „Ein Tamagotchi, das wirklich **dir gehört**. Sammle Items und Trophäen und erschaffe das **wertvollste Tier**.“

- Sechs Beispiel-Tiere aus der Galerie: Wolf, Drache, Löwe, Schildkröte, Pinguin, Elefant.
- Drei Überschriften unten: **Pflegen & leveln**, **Turniere & Fusion**, **Handeln & verkaufen**. Der Sprecher erklärt sie mündlich (Haus mit NFC, Mischlinge und Trophäen, Verkauf samt Wallet).
- Haus mit Chip liegt dabei auf dem Tisch.

## Slide 2: Feature, Problem, Lösung

| Feature | Problem | Lösung |
|---|---|---|
| Pets im Haus auslagern | Browser kann kein NFC | Companion-App mit befristeter Freigabe (`authorizeCaretaker`) |
| Pet samt Inventar verkaufen | Wallet vor dem Kauf geleert | Listing merkt sich `state()`, Kauf schlägt bei Änderung fehl |
| Zwei Pets fusionieren | Inventar geht verloren | Erst `sweepTo` und `migrate`, dann `_burn` |
| Ei kaufen und aufdecken | Zweite Transaktion nötig | Reveal-Bot mit Block-Hash, zahlt Gas, ändert das Ergebnis nicht |
| Läuft auf dem Kurs-Testnetz | Chain wartet auf Tx | Quittung jede Sekunde abfragen, Systemzeit statt Blockzeit |

Weitere Probleme (nur mündlich oder auf Nachfrage): Commit-Reveal im Turnier, Server-geprüfte Minispiele, 24-KB-Limit und Gas beim On-chain-Bild, Fusions-Exploit aus der Simulation. Details in `demo-features.md`.

## Demo-Ablauf (ca. 5 Minuten)

Empfehlung: lokale Hardhat-Chain mit Demo-Wallet, nicht das Kurs-Testnetz. So gibt es kein MetaMask-Popup, kein WLAN-Risiko, und das Turnier lässt sich per `FORCE_END=1` sofort abschliessen. Zusätzlich ein Backup-Bildschirmvideo der ganzen Demo bereithalten.

Vorbereitung (vor dem Vortrag, nicht live): README-Abschnitt „Lokal starten“ komplett durchlaufen. `deploy.ts`, `seed-demo.ts` (3 Pets, zwei auf Lv 5) und `create-tournament.ts` sind erledigt. Check-in-Service mit `DEMO_BYPASS=1` läuft. App offen auf `http://localhost:5173`. Das physische Haus mit Chip liegt auf dem Tisch.

| Min. | Schritt | Seite | Was man sieht | Was man sagt |
|---|---|---|---|---|
| 0:45 | 1. Haus und Tier | `/pet/:id`, Haus in der Hand | Pixel-Art, Traits, Seltenheit | Fünf Haus-Stufen, bessere Häuser geben nie mehr XP. Bild kommt live aus `tokenURI`, kein IPFS |
| 0:45 | 2. Ei kaufen | Startseite | Glücksrad, Kartenreveal | Eine Bestätigung, Zufall aus dem Kaufblock, Bot deckt nur auf |
| 0:45 | 3. Pflege per Scan | `/house/:id`, `/phone` | Chip scannen, füttern, XP steigt | Scan-Signatur (EIP-712) gegen Chip-Adresse, Nonce, Ablauf |
| 0:45 | 4. Fusion | `/fusion` | Zwei Lv-5-Pets, Mischling, Inventar wandert | `sweepTo`, `migrate`, dann `_burn` |
| 1:00 | 5. Turnier | `/arena` | Anmelden, Reveal, Sieger, Trophäe | Standort nie on-chain, Commit-Reveal, Preisgeld ins Pet (70/20/10) |
| 0:45 | 6. Verkauf | `/market`, `?demo=2` | Pet listen, mit Account 2 kaufen | `state()`-Schutz, 2,5 % Fee, alles wandert mit |

Nicht im Zeitplan, nur bei Zeit oder auf Nachfrage: Minispiele und XP-Claim (`/spiele`), Gift-Box und Wardrobe (`/boxen`). Falls es knapp wird, zuerst streichen: Verkauf, Pflege, Ei. Nicht streichen: Haus, Fusion, Turnier.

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

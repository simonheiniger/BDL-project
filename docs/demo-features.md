# Demo-Features: Nutzen, Geschäftsmodell, Transfer

Pro Feature: was der Spieler davon hat, was wir als Betreiber davon haben und wo Werte oder Rechte den Besitzer wechseln. Die Reihenfolge entspricht dem Demo-Ablauf.

Alle Preise sind im Contract einstellbar (`setFees`, `addItem`, `addBox`) und stehen hier nur als Prinzip. Einnahmen landen als Pull-Payment beim Owner (`withdraw`).

## 1. Haus mit NFC-Chip (Pflicht)

| | |
|---|---|
| **Nutzen User** | Das Tier hat ein echtes Zuhause zum Anfassen. Die Haus-Stufe (Hütte bis Villa) bestimmt Plätze und wie lange das Pet zufrieden bleibt. |
| **Nutzen uns** | Das Haus ist das Verkaufsprodukt (Hardware). Die Zahl der Pets ist durch die Zahl gedruckter Häuser begrenzt, das erzeugt Knappheit. Nur Owner und ernannte Minter dürfen Häuser prägen. |
| **Transfer** | Haus ist ein ERC-721. Es ist nur übertragbar, wenn es leer ist. Verkaufte Pets verlassen das Haus automatisch. `setTag` programmiert den Chip für den neuen Besitzer neu. |
| **Technik** | Chip enthält `/house/<id>#k=<Schlüssel>`. Die App signiert jede Pflege (EIP-712), `PetHouse.scan` prüft gegen die Chip-Adresse (Nonce, Ablauf, Spieler gebunden). |

## 2. Pet ansehen: Bild komplett on-chain (Pflicht)

| | |
|---|---|
| **Nutzen User** | Das Bild ist Teil des NFT und kommt von keinem Server. Es verändert sich mit Level, Evolution und getragenen Items. Kein Anbieter kann es abschalten. |
| **Nutzen uns** | Keine Hosting-Kosten für Metadaten, Marktplätze zeigen das Bild automatisch. Seltenheit (Common bis Legendary) erzeugt Sammelwert. Der Renderer ist austauschbar, neue Arten kommen ohne Migration. |
| **Transfer** | Keiner. Reiner Lesezugriff auf `tokenURI`, kostet kein Gas. |
| **Technik** | 32×32-Pixel-Art als SVG, 4 Bit pro Pixel, auf mehrere Contracts verteilt (EIP-170). Aussehen aus 8 DNA-Genen. |

## 3. Ei kaufen und schlüpfen lassen (Pflicht)

| | |
|---|---|
| **Nutzen User** | Einstieg in einem Schritt, eine Bestätigung. Das Glücksrad und der Karten-Reveal machen den Zufall sichtbar. Die Wahrscheinlichkeiten stehen im Contract. |
| **Nutzen uns** | Einnahme pro Ei (`mintPrice`). Das ist der Haupt-Einstieg in die Spielökonomie. |
| **Transfer** | ETH vom Spieler an den PetNFT-Contract (Owner kann abheben). Ein neues Pet entsteht im freien Platz eines Hauses, der Spieler wird Owner. |
| **Technik** | Zufall aus dem Hash des Kaufblocks. Ein Reveal-Bot sendet `hatch` und zahlt das Gas. Er kann das Ergebnis nicht beeinflussen, ohne Bot nimmt die App die eigene Wallet. |

## 4. Pflege per NFC-Scan (Pflicht)

| | |
|---|---|
| **Nutzen User** | Füttern, trainieren, spielen, rätseln bringt XP und Level. Das Profil (STR, AGI, INT, VIT) entsteht durch das eigene Spielverhalten. |
| **Nutzen uns** | Kleine Gebühr pro Pflege (`careFee`) und Pflegeprodukte (`productPrice`) für kürzere Cooldowns. Das ist ein wiederkehrender Umsatz. Cooldown und Tageslimit stoppen Bots. Bessere Häuser geben nie mehr XP, sie sparen nur Aufwand, deshalb gibt es kein Pay-to-Win. |
| **Transfer** | ETH an den Contract pro Aktion. XP und Level werden am NFT gespeichert und wandern beim Verkauf mit. |
| **Technik** | Companion-App: Das Handy hat einen eigenen Schlüssel, der per `authorizeCaretaker` nur `interact` aufrufen darf (30 Tage, widerrufbar, nur für diesen Owner). Der PC koppelt per QR-Code, die Codes werden verglichen. |

## 5. Minispiele und XP-Claim (optional)

| | |
|---|---|
| **Nutzen User** | Leveln ohne Transaktion pro Aktion. Viele Runden spielen und gebündelt mit einer Transaktion einlösen. Das Hash-Rätsel zeigt Proof-of-Work zum Anfassen. |
| **Nutzen uns** | Bindung der Spieler, ergänzt die Pflege, ersetzt sie nicht (200 XP pro Pet und Tag). Wer häufiger spielt, kommt öfter wieder. |
| **Transfer** | Der Server signiert XP-Gutscheine (EIP-712). `PetGames.claim` löst sie ein, jeder Gutschein nur einmal (Nonce), maximal 40 XP. |
| **Technik** | Der Server spielt Runden mit demselben Code nach. Das Runden-Token ist verschlüsselt (AES-GCM), also ohne Datenbank. Der Spiele-Server ist ein Orakel mit eigenem Key. |

## 6. Gift-Box und Wardrobe (optional)

| | |
|---|---|
| **Nutzen User** | Cosmetics in 7 Slots (Hut, Brille, Körper und mehr), sofort im Bild sichtbar. Items sind echte Tokens: handelbar, sammelbar, mit Max-Supply. |
| **Nutzen uns** | Umsatz durch Shop und Boxen, zwei Box-Serien. Kein Einfluss auf Turniere, daher fair. Knappe Items erzeugen Sammelwert. |
| **Transfer** | ETH an den Shop-Contract. Das Item (ERC-1155) wird direkt in die Wallet des Pets gemintet, nicht in die des Spielers. |
| **Technik** | `equip` speichert das getragene Item, `tokenURI` prüft bei jedem Aufruf, ob es noch in der Pet-Wallet liegt. Verkauftes Item verschwindet aus dem Bild. Box: Zufall aus Blockhash plus Bot. Die Pet-Wallet ist ein ERC-6551-Account. |

## 7. Fusion 2 → 1 (Pflicht)

| | |
|---|---|
| **Nutzen User** | Stärkere Stats und Mischlinge, die es nur durch Fusion gibt (zum Beispiel Wolf mit Fuchsohren). Inventar und Trophäen gehen nicht verloren. |
| **Nutzen uns** | Token-Sink: Pro Fusion verschwindet ein Pet und 25 % des XP-Werts. Das stabilisiert den Wert der Pets, trotz laufender Eier-Verkäufe. Die Simulation zeigt, dass die Burn-Rate nach einem Jahr rund 58 % der Mint-Rate erreicht. |
| **Transfer** | Inventar, ETH und Trophäen des verbrannten Pets wandern in die Wallet des behaltenen Pets. |
| **Technik** | Reihenfolge: `sweepTo`, dann `Trophy.migrate`, dann `_burn`. Würde zuerst verbrannt, hätte die Wallet keinen Owner mehr. Formel rechnet über XP statt Level (Exploit der ersten Version, siehe `docs/konzept.md` §1.4). |

## 8. Turnier in der Arena (Pflicht)

| | |
|---|---|
| **Nutzen User** | Regionale Turniere, höheres Level erhöht die Chance, garantiert aber keinen Sieg. Der Sieger bekommt eine Soulbound-Trophäe und Preisgeld. Beides gehört dem Pet. |
| **Nutzen uns** | Startgelder fliessen in einen Pool. 70 % Preisgeld, 20 % Veranstalter (Partner oder Event vor Ort), 10 % Treasury. Veranstalter bringen Spieler und Reichweite. |
| **Transfer** | Startgeld vom Spieler in die Arena. Preisgeld und Trophäe gehen in die Wallet des Sieger-Pets, nicht an den Spieler. Beim Verkauf wechselt der Prestigewert mit. |
| **Technik** | Check-in: Ein Service prüft den Standort (Geohash) und signiert EIP-712, der Standort wird nie on-chain gespeichert. Zufall: Commit-Reveal plus Blockhash, die Challenge wird erst beim Reveal gezogen. Hält der Organizer den Reveal zurück, gibt es einen Refund und keinen Vorteil für ihn. |

## 9. Marktplatz (optional)

| | |
|---|---|
| **Nutzen User** | Pet mitsamt Inventar, Trophäen und Preisgeld verkaufen. Der Käufer sieht vor dem Kauf, was in der Wallet liegt. |
| **Nutzen uns** | 2,5 % Gebühr auf jeden Verkauf (`FEE_BP = 250`). Sekundärmarkt ohne eigenen Aufwand. |
| **Transfer** | Käufer zahlt in den Contract. Verkäufer und Treasury bekommen ihren Anteil als Pull-Payment, das NFT geht an den Käufer. Die Pet-Wallet wechselt automatisch mit. |
| **Technik** | Schutz vor Drain-before-sale: Das Listing speichert `PetAccount.state()`, jeder Abfluss erhöht ihn, der Kauf revertiert bei Änderung (`InventoryChanged`). Approvals im Pet-Account sind gesperrt, damit das lückenlos ist. |

## Geld- und Rechte-Fluss auf einen Blick

| Quelle | Wohin | Wer verdient |
|---|---|---|
| Ei (`mintPrice`) | PetNFT | Betreiber |
| Pflege (`careFee`), Pflegeprodukte | PetNFT | Betreiber |
| Cosmetics und Boxen | Shop-Contracts | Betreiber |
| Startgelder (Turnier) | Arena | 70 % Sieger-Pet, 20 % Veranstalter, 10 % Betreiber |
| Verkauf (Marktplatz) | Marketplace | 2,5 % Betreiber, Rest Verkäufer |
| Haus (Hardware) | ausserhalb der Chain | Betreiber |

Alles, was am Pet hängt (Stats, Level, Items, Trophäen, Guthaben), gehört dem Pet und wechselt beim Verkauf mit. Das ist der Kernnutzen des Spielers und der Grund, warum der Marktplatz funktioniert.

## Ehrliche Grenzen (bei Fragen offen nennen)

- Zentrale Orakel: Check-in-Signer, Spiele-Server und Reveal-Bot. Jeder hat einen eigenen Key mit minimalen Rechten, nicht den Deploy-Key.
- Pflege kostet Gas. Ein kommerzielles Spiel würde batchen oder gasless gehen (ERC-4337).
- Zufall per Blockhash ist kein VRF. Für Turniere gilt Commit-Reveal, produktiv wäre Chainlink VRF besser.
- Das Geschäftsmodell ist ein Konzept, keine geprüfte Kalkulation. Preise im Testnetz sind Platzhalter.

## Weitere Feature → Problem → Lösung (aus Code und Git-History)

Vorschläge für Slide 2 neben dem NFC-Beispiel. Die Commit-Hashes sind zum Nachschlagen.

| Feature | Problem | Lösung | Quelle |
|---|---|---|---|
| Ei und Box kaufen mit einer Bestätigung | Aufdecken braucht eine zweite Transaktion samt Gas, der Zufall darf trotzdem nicht manipulierbar sein | Zufall ist der Hash des Kaufblocks. Ein Reveal-Bot (`api/reveal.ts`) sendet `hatch`/`open` und zahlt das Gas, er kann das Ergebnis nicht beeinflussen. Ohne Bot nimmt die App die eigene Wallet. Boxen, die länger als 256 Blöcke liegen, setzt der Bot neu auf (`blockhash` gilt nur 256 Blöcke) | `a38afdb`, `8b28fc5` |
| Chain, die nur bei Transaktionen Blöcke erzeugt (Kurs-Testnetz) | Drei Hänger: Die App wartete ewig auf eine Quittung, der Bot wartete auf einen Block, der nie kam, und der Scan lief sofort ab, weil der Blockzeitstempel hinterherhinkte | Quittung jede Sekunde direkt abfragen, Reveal ohne Simulation mit festem Gas senden, Ablaufzeit des Scans aus der Systemzeit statt aus dem letzten Block | `cccecb9`, `9809d42`, `338ce76` |
| Pet-Bild komplett on-chain | `tokenURI` brauchte über 30 M Gas (Limit des Nodes) und 0,7 s pro Pet. Die 3D-Version hatte ein WebGL-Limit von rund 16 Kontexten und zwei Darstellungen, die auseinanderlaufen konnten | Pixel-Art als Run-Length-SVG, wortweises Schreiben (30 M auf 11 M Gas, Test fordert unter 15 M). In der App Cache und vorgerenderte Galerie (Pet-Seite 5,9 s auf 0,3 s, Galerie 20 s auf 0,5 s) | `cbedd89`, `5b64790` |
| Leveln über Minispiele | Der Browser ist manipulierbar | Der Server spielt Runden nach und signiert XP-Gutscheine (EIP-712). Der Contract begrenzt auf 40 XP pro Gutschein und 200 XP pro Pet und Tag, jede Nonce nur einmal | `cba5dcc` |
| Jedes Pet sieht anders aus | Die DNA-Gene 8 bis 13 wurden zwar gewürfelt, aber nie gelesen | Neuer `PetFur`-Contract malt Fellzeichnung, Abzeichen und Farbton aus diesen Genen. Per `setRenderer` aktiviert, bestehende Pets bekommen ihr Fell ohne Migration | `0b093a0` |
| Contracts weiterentwickeln | Contracts sind unveränderlich, Spieler dürfen aber nichts verlieren | Austauschbarer Renderer (`setRenderer`) für Aussehen. Für Logikänderungen `migrate.ts`: 24 Pets und 11 Häuser mit Chip-Schlüsseln, Items und Zertifikaten verlustfrei übernommen, danach per `closeMigration()` gesperrt | `e1ea8b5`, `cbedd89` |
| Häuser prägen durch mehrere Personen | Der Deploy-Key darf nicht geteilt werden | Minter-Rolle in `PetHouse` (`setMinter`). Minter prägen nur, ernennen keine weiteren und lassen sich entziehen. Bewusst kein `AccessControl`, weniger Bytecode | `491871f`, `5f521ff` |
| Handy mit dem PC koppeln | Race Condition beim 8-stelligen Kopplungscode | Code-Vergleich auf beiden Geräten, Fix im Relay | `3eb3ba7`, `b4663e1` |
| Neues Spiel-Balancing | Die Simulation fand einen Exploit: Lv 20 plus Futter-Pet ergab −11 % Vernichtung | Fusion rechnet über XP statt Level, jede Fusion vernichtet Wert | `docs/konzept.md` §1.4 |

Empfehlung für Slide 2: NFC-Kette oben lassen, darunter statt drei Code-Snippets die Zeile „Chain mined nur bei Transaktionen“ (drei Bugs, drei Fixes) und „Reveal-Bot“. Beide sind echte Geschichten aus dem Projekt und zeigen Schwierigkeit.

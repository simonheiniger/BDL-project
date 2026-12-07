# Vortragsskript: BDL Pets (10 Minuten)

Zwei Sprecher: **A** erzählt und hält die Slides, **B** bedient die Demo. Der gesprochene Text steht in Anführungszeichen, Regieanweisungen in Klammern. Der Text ist für ca. 130 Wörter pro Minute geschrieben und sollte in freier Sprache gehalten werden, nicht abgelesen.

| Zeit | Teil | Wer |
|---|---|---|
| 0:00–1:30 | Slide 1: Projekt vorstellen | A |
| 1:30–4:00 | Slide 2: Feature, Problem, Lösung | A |
| 4:00–9:00 | Geführte Demo | B klickt, A erzählt |
| 9:00–10:00 | Schluss: geplant gegenüber erreicht | A |

---

## Teil 1: Projekt vorstellen (Slide 1, 1:30)

(Haus mit Chip steht sichtbar auf dem Tisch, Slide 1 ist offen.)

**A:** „Wir stellen euch BDL Pets vor. Die Idee in einem Satz: Ein Tamagotchi, das wirklich dir gehört. Du sammelst Items und Trophäen und erschaffst das wertvollste Tier.

In normalen Spielen gehört dein Tier dem Betreiber. Wenn der Server abgeschaltet wird, ist alles weg. Bei uns ist jedes Tier ein NFT, also ein ERC-721, und es hat eine eigene Wallet, einen sogenannten Token Bound Account nach ERC-6551. Items, Trophäen und Preisgeld liegen im Tier selbst. Wenn du das Tier verkaufst, wechselt alles automatisch mit.

Es gibt 15 Arten, hier seht ihr einige davon. Das Bild kommt nicht von einem Server, sondern wird live im Smart Contract als Pixel-Art erzeugt.

Das Spiel hat drei Teile, die ihr unten seht. Erstens pflegen und leveln: Dafür gibt es dieses Haus hier, 3D-gedruckt, mit NFC-Chip. Gepflegt wird nur nach einem Scan. Zweitens Turniere und Fusion: Zwei Tiere lassen sich zu einem stärkeren Mischling verschmelzen, und in regionalen Turnieren gibt es Trophäen und Preisgeld. Drittens handeln und verkaufen: Das Tier geht samt Wallet und Items über den Marktplatz.

Wo es technisch schwierig wurde, zeigen wir euch auf der nächsten Folie.“

(Weiter zu Slide 2.)

---

## Teil 2: Feature, Problem, Lösung (Slide 2, 2:30)

Pro Zeile ca. 30 Sekunden. Bei Zeitnot die letzte Zeile kürzen oder weglassen.

**A (Zeile 1, NFC):** „Fangen wir mit dem Haus an. Das Feature: Tiere werden im Haus ausgelagert und nur nach einem NFC-Scan gepflegt. Das Problem: Ein Browser kann kein NFC lesen. Auf dem PC gibt es keinen Leser, und auf dem iPhone fehlt Web NFC. Unsere Lösung ist eine Companion-App auf dem Handy. Damit sie nicht unser Hauptschlüssel sein muss, hat sie einen eigenen Schlüssel, den der Besitzer per `authorizeCaretaker` freigibt. Dieser Schlüssel darf nur pflegen, läuft nach 30 Tagen ab und lässt sich jederzeit widerrufen. Und nach einem Verkauf ist er wertlos.“

**A (Zeile 2, Verkauf):** „Zweites Feature: ein Tier samt Inventar verkaufen. Hier gibt es einen Angriff, den man bei ERC-6551 kennen muss: Der Verkäufer zeigt eine volle Wallet, der Käufer klickt auf Kaufen, und im letzten Moment leert der Verkäufer die Wallet. Unsere Lösung: Das Listing merkt sich einen Zähler, den `state()` der Pet-Wallet. Jeder Abfluss erhöht ihn. Hat sich der Zähler seit dem Anschauen verändert, schlägt der Kauf fehl. Damit das lückenlos ist, sind Approvals in der Pet-Wallet gesperrt.“

**A (Zeile 3, Fusion):** „Drittens die Fusion. Wenn zwei Tiere zu einem verschmelzen, wird eines verbrannt. Das Problem ist die Reihenfolge: Würden wir zuerst verbrennen, hätte die Wallet keinen Owner mehr und das Inventar wäre für immer gesperrt. Darum verschieben wir zuerst Items und Trophäen, mit `sweepTo` und `migrate`, und verbrennen erst danach. Übrigens hat unsere Simulation einen Exploit in der ersten Formel gefunden: Ein Level-20-Tier plus ein billiges Futter-Tier ergab mehr XP-Wert als beide zusammen. Jetzt rechnet die Fusion über XP statt über Level.“

**A (Zeile 4, Ei):** „Viertens das Ei. Wer ein Ei kauft, soll nur eine Bestätigung brauchen. Das Problem: Das Aufdecken wäre eine zweite Transaktion mit Gas, und der Zufall muss trotzdem fair bleiben. Wir nehmen den Hash des Kaufblocks als Zufall. Ein Server-Bot sendet das Aufdecken und zahlt das Gas, aber er kann das Ergebnis nicht beeinflussen, weil es schon feststeht.“

**A (Zeile 5, Testnetz):** „Zuletzt eine Sache, die uns viel Zeit gekostet hat: Das Kurs-Testnetz erzeugt nur dann Blöcke, wenn es Transaktionen gibt. Dadurch wartete die App ewig auf Quittungen, der Bot auf einen Block, der nie kam, und der Scan lief sofort ab, weil der Blockzeitstempel hinterherhinkte. Wir fragen Quittungen jetzt jede Sekunde direkt ab und berechnen die Ablaufzeit aus der Systemzeit.

Soweit die Probleme. Jetzt zeigen wir, wie es sich anfühlt.“

---

## Teil 3: Geführte Demo (5:00)

Vorher eingerichtet: lokale Chain läuft, Demo-Daten sind geladen (zwei Tiere auf Level 5), Turnier ist offen, Check-in-Service läuft mit `DEMO_BYPASS=1`. Die App ist offen auf `localhost:5173`, das Haus liegt griffbereit.

### Schritt 1: Haus und Tier (0:45)

**A:** „Wir starten mit dem Haus.“ (Haus in die Kamera halten.) „Es gibt fünf Stufen, von der Hütte bis zur Villa. Die Stufe bestimmt, wie viele Tiere hier wohnen und wie lange sie zufrieden bleiben. Ein besseres Haus gibt aber nie mehr XP, es spart nur Pflegeaufwand. So bleibt es fair.“

(B öffnet die Seite eines Tieres.)

**A:** „Das ist eines unserer Tiere. Alles, was ihr hier seht, kommt live aus dem Contract, über `tokenURI`. Kein IPFS, kein Server. Das Bild verändert sich mit Level und mit den Items, die das Tier trägt.“

### Schritt 2: Ei kaufen (0:45)

(B kauft ein Ei, das Glücksrad dreht, die Karte wird aufgedeckt.)

**A:** „Wir kaufen ein Ei. Ihr seht nur eine Bestätigung. Das Glücksrad zeigt die Seltenheit, und die Wahrscheinlichkeiten stehen im Contract. 55 Prozent Common, 28 Rare, 13 Epic, 4 Legendary. Der Zufall stammt vom Kaufblock, der Bot deckt nur auf.“

Falls das Ei nicht schlüpft oder die Chain hängt: weiter mit Schritt 3, Backup-Video zeigen.

### Schritt 3: Pflege per Scan (0:45)

(B öffnet die Hausseite, hält Chip ans Handy oder nutzt die Handy-Kopplung. Füttern, XP steigt.)

**A:** „Jetzt pflegen wir. Das Handy scannt den Chip und signiert die Aktion mit dem Chip-Schlüssel. Der Contract prüft diese Signatur gegen die Chip-Adresse, dazu Nonce und Ablaufzeit. Ohne den Chip im Haus gibt es keine Pflege. Und jede Aktion bringt XP direkt ins Tier.“

Fallback bei NFC-Problem: Handy-Kopplung über `/phone` oder das Video.

### Schritt 4: Fusion (0:45)

(B öffnet die Fusion, wählt zwei Tiere auf Level 5.)

**A:** „Wir haben zwei Tiere auf Level 5, das ist die Mindestgrenze. Die Vorschau zeigt den Mischling. Gene kommen zufällig von einem Elternteil, deshalb gibt es zum Beispiel einen Wolf mit Fuchsohren. Mischlinge entstehen nur durch Fusion. Wir bestätigen. Das zweite Tier ist verbrannt, seine Items und Trophäen liegen jetzt im Behaltenen.“

(B zeigt die Wallet des Tieres mit dem übernommenen Inventar.)

### Schritt 5: Turnier (1:00)

(B öffnet die Arena und meldet das Tier an. Danach läuft die Auslosung.)

**A:** „Jetzt ein Turnier. Beim Anmelden prüft ein Service den Standort und signiert das Ergebnis. Der Standort selbst wird nie auf die Chain geschrieben, denn ein öffentliches Ledger wäre ein Bewegungsprofil. Der Zufall kommt aus Commit-Reveal plus Blockhash. Die Aufgabe des Turniers wird erst beim Reveal gezogen, sonst würde jeder das passende Tier anmelden.“

(B löst das Turnier auf: `FORCE_END=1`, dann Ergebnis in der App.)

**A:** „Der Sieger bekommt eine Soulbound-Trophäe, die nicht übertragbar ist, und das Preisgeld. Beides geht ins Tier, nicht an den Spieler. Aus dem Pool gehen 70 Prozent an den Sieger, 20 an den Veranstalter und 10 an die Plattform. Hält der Veranstalter den Reveal zurück, gibt es einen Refund für alle und er hat nichts davon.“

### Schritt 6: Verkauf (0:45)

(B listet das Tier im Marktplatz, wechselt zu `?demo=2` und kauft.)

**A:** „Zum Schluss verkaufen wir. Der Käufer sieht, was in der Wallet liegt, und kauft. Auf dem zweiten Account sind jetzt Tier, Trophäe, Preisgeld und alle Items angekommen. Die Plattform nimmt 2,5 Prozent Gebühr. Das ist der Kern der Idee: Ein Tier mit Geschichte hat einen Wert, den man mitverkaufen kann.“

---

## Teil 4: Schluss (1:00)

**A:** „Zusammengefasst: Wir wollten ein Spiel, in dem das Tier dem Spieler wirklich gehört. Das ist uns gelungen. Tier, Wallet, Items, Trophäen, Turniere, Fusion und Marktplatz funktionieren zusammen. Dazu kamen über den Plan hinaus Minispiele mit signierten XP-Gutscheinen, Gift-Boxen und eine Handy-App.

Ehrlich gesagt gibt es Grenzen. Check-in, Spiele-Server und Reveal-Bot sind zentrale Orakel, jedes mit einem eigenen Schlüssel mit minimalen Rechten. Pflege kostet Gas, produktiv würden wir auf ERC-4337 setzen, und statt Blockhash wäre Chainlink VRF besser.

Wir freuen uns auf eure Fragen.“

---

## Notfälle während der Demo

| Problem | Reaktion |
|---|---|
| NFC-Scan klappt nicht | „Das ist die Realität von NFC.“ Handy-Kopplung oder Backup-Video |
| Transaktion hängt | Kurz warten, dann Video des Schritts zeigen, nicht neu starten |
| Turnier abgelaufen | Settle-Skript: `TID=1 FORCE_END=1 npx hardhat run scripts/settle.ts --network localhost` |
| Keine zwei Tiere auf Level 5 | Fusion überspringen, Folie 2 reicht als Erklärung |
| Zeit läuft davon | Streichen in dieser Reihenfolge: Verkauf, Pflege, Ei. Nicht streichen: Haus, Fusion, Turnier |

## Wahrscheinliche Fragen

Antworten stehen in `docs/entscheidungen.md`.

- Warum Blockchain statt Datenbank? Eigentum, öffentliche Historie, prüfbare Regeln. Ehrliche Grenze: Pflege kostet Gas.
- Wem muss man vertrauen? Den drei Orakeln, jeweils mit eigenem Key. Ein Leak erlaubt nur Check-ins, Gutscheine oder Aufdecken zu fälschen, nicht den Deploy-Key-Zugriff.
- Pay-to-Win? `GameMath` bekommt nie Cosmetics als Input, und bessere Häuser geben nie mehr XP.
- Last-Revealer-Problem? Refund an alle, kein Vorteil für den Veranstalter.
- Warum ERC-6551 statt Inventar-Mapping? Beliebige Tokens, auch fremde, und jeder Wallet-Standard funktioniert.
- Wie testet ihr? Hardhat-Tests inklusive E2E und 32-Teilnehmer-Gas-Test, dazu eine Balance-Simulation.

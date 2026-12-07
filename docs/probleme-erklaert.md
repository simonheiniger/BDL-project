# Die Probleme einfach erklärt

Für den Vortrag und die Fragenrunde. Jedes Problem hat drei Teile: Was wollten wir, was ging schief, wie haben wir es gelöst. Dazu ein Bild aus dem Alltag, damit es sich leicht erzählen lässt.

## 1. Das Haus braucht NFC, der Browser kann kein NFC

**Was wir wollten:** Ein Tier wird nur gepflegt, wenn man den Chip im echten Haus scannt. So ist das Haus mehr als Deko.

**Problem:** Die Pflege läuft in einer Web-App am PC. Ein PC hat meistens keinen NFC-Leser, und im Browser auf dem iPhone fehlt Web NFC ganz.

**Lösung:** Eine Handy-App, die den Chip liest. Sie bekommt aber nicht unseren Hauptschlüssel, sondern einen eigenen, der nur eines darf: pflegen. Der Besitzer schaltet ihn per Transaktion frei (`authorizeCaretaker`), er läuft nach 30 Tagen ab und lässt sich jederzeit widerrufen.

**Bild:** Wie ein Zweitschlüssel für die Nachbarin zum Blumengiessen. Er öffnet nur die Wohnungstür, nicht den Tresor, und du kannst ihn zurückfordern.

## 2. Beim Verkauf kann der Verkäufer tricksen

**Was wir wollten:** Ein Tier mit allem, was es trägt und besitzt, verkaufen.

**Problem:** Die Wallet des Tieres gehört dem Verkäufer. Er kann den Käufer eine volle Wallet anschauen lassen und sie im letzten Moment leeren, bevor der Kauf durchgeht. Der Käufer zahlt dann für ein leeres Tier.

**Lösung:** Jede Wallet hat einen Zähler (`state()`), der bei jeder Änderung steigt. Das Angebot merkt sich den Zähler. Kauft jemand, muss er den Zähler mitschicken, den er gesehen hat. Stimmt er nicht mehr, schlägt der Kauf fehl.

**Bild:** Wie ein Siegel auf einer Kiste. Ist es beim Kauf gebrochen, nimmst du die Kiste nicht.

## 3. Bei der Fusion geht das Inventar verloren

**Was wir wollten:** Zwei Tiere zu einem stärkeren verschmelzen. Items und Trophäen sollen nicht verschwinden.

**Problem:** Ein Tier wird dabei verbrannt, also gelöscht. Seine Wallet gehört aber dem Tier. Ist das Tier weg, hat die Wallet keinen Besitzer mehr und niemand kommt je wieder an den Inhalt.

**Lösung:** Die Reihenfolge. Erst alles in die Wallet des behaltenen Tieres verschieben (`sweepTo`, `migrate`), danach erst löschen (`_burn`).

**Bild:** Erst die Möbel aus der Wohnung tragen, dann den Mietvertrag kündigen.

**Bonus:** Unsere Simulation hat gezeigt, dass die erste Fusionsformel ausnutzbar war. Ein hochstufiges Tier plus ein billiges Futter-Tier ergab mehr Wert als beide zusammen. Jetzt rechnet die Fusion über XP statt über das Level.

## 4. Ei und Kiste: zweimal zahlen

**Was wir wollten:** Ein Ei oder eine Kiste kaufen und dann aufmachen, mit Glücksrad und Überraschung.

**Problem:** Das sind zwei Schritte auf der Blockchain: erst kaufen, dann aufdecken. Jeder Schritt ist eine Transaktion, und jede kostet Gebühren (Gas) und braucht eine Bestätigung in der Wallet. Der Spieler müsste also zweimal bestätigen und zweimal zahlen, nur um ein Ei aufzumachen. Aufdecken per Spieler ist ausserdem nicht nötig, das Ergebnis steht schon fest.

**Lösung:** Ein Bot auf unserem Server übernimmt den zweiten Schritt und zahlt das Gas. Der Spieler bestätigt nur den Kauf. Der Bot kann das Ergebnis nicht beeinflussen, weil der Zufall aus dem Hash des Kaufblocks kommt. Der steht beim Kauf schon fest. Fällt der Bot aus, nimmt die App die eigene Wallet des Spielers.

**Bild:** Wie ein Rubbellos, das der Kioskbesitzer für dich freirubbelt. Er sieht nur, was schon daraufsteht, und kann nichts ändern.

**Nebenproblem:** Der Blockhash ist nur für die letzten 256 Blöcke abrufbar. Eine Kiste, die zu lange ungeöffnet liegt, kann der Bot deshalb neu absichern, damit sie sich öffnen lässt.

## 5. Das Testnetz erzeugt nur Blöcke, wenn jemand etwas sendet

**Vorwissen in drei Sätzen:** Eine Blockchain ist eine Kette von Blöcken, und jeder Block trägt einen Zeitstempel. Auf einer normalen Chain kommt alle paar Sekunden ein neuer Block, auch wenn niemand etwas tut. Die Zeit der Chain läuft also immer mit der echten Zeit mit.

**Das Besondere am Kurs-Testnetz:** Es ist ein einfacher Hardhat-Node. Er macht einen neuen Block nur dann, wenn eine Transaktion ankommt. Passiert eine Stunde lang nichts, ist der letzte Block eine Stunde alt, und für die Chain steht die Zeit still. Erst die nächste Transaktion bekommt wieder einen Zeitstempel mit der echten Uhrzeit.

Daraus sind in unserer App drei Fehler entstanden, die auf den ersten Blick nichts miteinander zu tun hatten:

**Fehler A: Die App wartete ewig nach dem Kauf.**
- Ablauf: Du kaufst ein Ei, die App wartet auf die Quittung („Transaktion ist durch“).
- Die Wartefunktion unserer Bibliothek (viem) prüft nur dann erneut, wenn ein neuer Block kommt. Normalerweise ist das alle paar Sekunden. Hier kommt aber kein neuer Block, solange niemand sonst etwas sendet.
- Hatte die erste Prüfung zu früh stattgefunden, wartete die App für immer, obwohl der Kauf längst durch war.
- Lösung: Wir fragen die Quittung selbst jede Sekunde ab (`getTransactionReceipt`), ohne auf einen Block zu warten.

**Fehler B: Der Bot wartete auf einen Block, der nie kam.**
- Der Reveal-Bot deckt das Ei erst auf, wenn der Block des Kaufs „alt genug“ ist. Der Contract verlangt, dass nach dem Kaufblock mindestens ein weiterer Block existiert, weil nur dann der Blockhash bekannt ist.
- Der Bot machte vor dem Senden eine Probeausführung (Simulation). Sie läuft gegen den letzten Block und meldet „zu früh“. Der Block, der das ändern würde, entsteht aber erst durch die Aufdecken-Transaktion selbst.
- Die App fiel dann auf eine zweite Bestätigung in der Wallet zurück, genau das, was wir vermeiden wollten.
- Lösung: Der Bot erkennt, dass die Chain ruht, und sendet ohne Probeausführung mit fest eingestelltem Gas-Limit. Ungenutztes Gas wird nicht berechnet, es kostet also nichts extra. Die Aufdecken-Transaktion landet im nächsten Block und darf das.

**Fehler C: Der Scan war schon beim Absenden abgelaufen.**
- Ein Scan gilt nur eine begrenzte Zeit. Die App signiert ihn mit einer Ablaufzeit: „gültig bis jetzt plus 10 Minuten“.
- „Jetzt“ hatten wir aus dem letzten Block gelesen. War der eine Stunde alt, lag die Ablaufzeit eine Stunde in der Vergangenheit minus 10 Minuten. Der Contract vergleicht mit der Zeit des neuen Blocks, und die ist die echte Uhrzeit. Ergebnis: `ScanExpired`, obwohl der Spieler gerade erst gescannt hatte.
- Lösung: Die App nimmt das Grössere aus Blockzeit und Systemzeit des Geräts (`scanExpiry`), dann plus 10 Minuten.

**Gemeinsame Ursache:** Wir hatten angenommen, dass die Chain eine laufende Uhr ist. Im Testnetz ist sie ein Zähler, der nur bei Transaktionen weitertickt. Darum hängen alle drei Lösungen daran, nicht mehr auf die Chain zu warten und nicht mehr ihre Zeit zu glauben, sondern selbst nachzufragen und die Systemzeit zu nehmen.

**Bild:** Eine Uhr, die nur tickt, wenn man sie anstösst. Wer wartet, bis sie von selbst weiterläuft (A, B), wartet ewig. Wer die Uhrzeit von ihr abliest (C), ist ständig zu spät.

**Wenn jemand fragt, ob das auf einer echten Chain auch passiert:** Nein. Auf Ethereum oder einem L2 kommen immer Blöcke, die Fehler sind eine Eigenheit des Hardhat-Nodes. Die Lösungen schaden dort aber nicht.

## Weitere Probleme

### 6. Turnier: Wer kann das Ergebnis manipulieren?

**Was wir wollten:** Ein Turnier mit Zufallssieger, bei dem ein stärkeres Tier bessere Chancen hat, aber niemand weiss vorher, wer gewinnt.

**Problem:** Irgendwer muss den Zufall liefern. Ist es der Veranstalter, kann er sich den Seed so aussuchen, dass sein Lieblingstier gewinnt. Ist es nur der Blockhash, kann ein Block-Ersteller manchmal beeinflussen, welcher Hash entsteht.

**Lösung:** Zwei Quellen, keine allein ausreichend.
1. Der Veranstalter legt beim Erstellen einen **versiegelten Seed** fest (Hash des Seeds, „Commit“). Danach kann er ihn nicht mehr ändern.
2. Nach Anmeldeschluss wird ein Block festgelegt, dessen Hash beim Commit noch **nicht existierte**. Ihn kannte der Veranstalter also nie.
3. Danach deckt der Veranstalter den Seed auf („Reveal“). Das Ergebnis ist `keccak256(seed, blockhash, turnierId)`.

Zusätzlich wird die **Aufgabe** (Sprint, Kraftprobe, Rätsel, Ausdauer) erst beim Reveal gezogen. Sonst würden alle das Tier anmelden, das zur Aufgabe passt.

**Restrisiko, offen nennen:** Der Veranstalter sieht das Ergebnis, bevor er den Seed aufdeckt, und könnte es zurückhalten, wenn es ihm nicht passt. Darum gibt es nach einer Frist einen **Refund**: Jeder kann auslösen, dass alle ihr Startgeld zurückbekommen. Der Veranstalter hat davon keinen Vorteil. Das ist das „Last-Revealer-Problem“ aus dem Kurs (RANDAO bei Ethereum).

**Bild:** Zwei Leute losen mit einem Kartenspiel. Einer legt vorher einen verschlossenen Umschlag mit seiner Zahl auf den Tisch, der andere mischt danach. Keiner kann das Ergebnis allein bestimmen. Wer den Umschlag nicht öffnet, verliert nur, was er hätte gewinnen können.

### 7. Minispiele: Der Browser lügt

**Was wir wollten:** XP auch durch Minispiele verdienen, viele Runden gratis spielen und gebündelt mit einer einzigen Transaktion einlösen.

**Problem:** Das Spiel läuft im Browser des Spielers. Dort kann er alles ändern, auch die Punktzahl. Ein Spieler könnte sich selbst „1000 XP“ melden.

**Lösung:** Drei Schichten.
1. **Der Server spielt nach.** Der Browser schickt nur die Züge (Memory-Paare, Sprung-Zeitpunkte, Eingaben). Der Server spielt sie mit demselben Code nach und berechnet die XP selbst. Die Antworten des Quiz kennt allein der Server.
2. **Der Server signiert einen Gutschein** (EIP-712) mit eigenem Schlüssel. Der Spieler sammelt Gutscheine und löst sie in einer Transaktion ein (`claim`).
3. **Der Contract begrenzt den Schaden:** jeder Gutschein nur einmal (Nonce), maximal 40 XP pro Gutschein, maximal 200 XP pro Tier und Tag.

**Ehrlich:** Ein Bot könnte ein Spiel trotzdem perfekt spielen, und Quiz-Antworten lassen sich nachschlagen. Die Tagesgrenze sorgt dafür, dass das nur wenig bringt. Die Spiele ergänzen die Pflege am Haus, sie ersetzen sie nicht.

**Kleine Falle:** Bei Flappy-Pet rechnet das Spiel in Ganzzahlen. Browser und Server müssen auf den Bit genau gleich rechnen. Mit Kommazahlen kann eine knappe Runde im Browser klappen und auf dem Server abstürzen.

**Bild:** Beim Schulsport meldet nicht jeder seine Zeit selbst. Der Trainer stoppt mit und stellt die Urkunde aus. Die Urkunde zählt nur einmal, und es gibt eine Obergrenze pro Tag.

### 8. Standort: Ein Contract kennt kein GPS

**Was wir wollten:** Turniere an einem echten Ort. Wer teilnimmt, muss dort sein.

**Problem:** Ein Smart Contract sieht nur, was auf der Blockchain steht. Er kann nicht prüfen, wo ein Handy ist. Und den Standort auf die Chain zu schreiben wäre schlecht: Die Chain ist öffentlich und unveränderlich, das wäre ein dauerhaftes Bewegungsprofil.

**Lösung:** Ein **Check-in-Service** prüft den Standort ausserhalb der Chain (als Geohash, ein Gitterfeld auf der Karte). Liegt der Spieler im Gebiet, signiert der Service eine Bestätigung („Spieler X ist in Zone Y“, EIP-712). Der Contract prüft nur diese Signatur. Der Standort selbst landet nie auf der Chain.

**Ehrlich:** Der Service ist ein zentrales Orakel. Wer seinen Schlüssel hat, kann Check-ins fälschen. Deshalb hat er einen eigenen Schlüssel, nicht den Deploy-Key. Jeder Schlüssel kann nur diesen einen Schaden anrichten. Ein Smart Contract braucht für Dinge der echten Welt immer so einen Zeugen.

**Bild:** Der Türsteher prüft deinen Ausweis und gibt dir ein Band. Der Veranstalter drinnen sieht nur das Band, nicht deinen Ausweis.

### 9. Bild on-chain: zu gross und zu teuer

**Was wir wollten:** Das Bild des Tieres soll Teil des NFT sein und sich mit Level und Items ändern, ohne Server.

**Problem:** Zwei Grenzen.
- Ein Contract darf höchstens 24 KB gross sein (EIP-170). Alle Sprites auf einmal passen nicht hinein.
- Das Bild wird bei jedem Abruf neu zusammengesetzt. Das kostet bei Lesezugriffen kein Geld, muss aber unter dem Gas-Limit des Nodes (30 Mio.) bleiben. Unsere erste Version brauchte im schlechtesten Fall mehr als das.

**Lösung:**
- Pixel-Art in 32×32 mit nur **4 Bit pro Pixel** (16 Farben, die echten Farben setzt erst der Renderer).
- Auf mehrere Contracts verteilt (Renderer, Körper, Extras, Fell, Deko).
- **Wortweise statt Byte für Byte** in den Speicher schreiben. Das senkte den Aufwand von über 30 auf rund 11 Mio. Gas. Ein Test stellt sicher, dass es unter 15 Mio. bleibt.
- In der App: Ergebnisse zwischenspeichern und die Galerie vorrendern. Die Pet-Seite lud damit von 5,9 auf 0,3 Sekunden.

**Bild:** Ein Koffer mit festem Gewichtslimit. Man packt dichter (4 Bit), verteilt auf mehrere Koffer und packt klüger, nicht Stück für Stück.

## Der rote Faden für den Vortrag

Fast alle Probleme haben dieselbe Ursache: Die Blockchain ist unveränderlich und öffentlich, aber sie kennt weder die echte Welt noch Zufall noch Zeit sicher. Deshalb brauchen wir an drei Stellen einen Helfer, nämlich Check-in, Spiele-Server und Reveal-Bot, und sorgen dafür, dass jeder Helfer so wenig Macht wie möglich hat.

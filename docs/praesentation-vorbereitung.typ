#set document(
  title: "BDL Pets – Präsentations- & Vorbereitungsleitfaden",
  author: "BDL Pets Team (ZHAW HS 2026)",
)

// Farben (druckfreundlich, hoher Kontrast, angelehnt an die BDL-Pets-Palette)
#let c-primary = rgb("#2b1e5a")
#let c-accent  = rgb("#c46d17")
#let c-teal    = rgb("#0f766e")
#let c-ok      = rgb("#15803d")
#let c-warn    = rgb("#b45309")
#let c-ink     = rgb("#18181b")
#let c-muted   = rgb("#52525b")
#let c-line    = rgb("#d4d4d8")
#let c-soft    = rgb("#f6f4ff")
#let c-warm    = rgb("#fff8eb")
#let c-mint    = rgb("#effcf4")
#let c-cyan    = rgb("#f0fdfa")

#set page(
  paper: "a4",
  margin: (x: 1.65cm, y: 1.72cm),
  header: context {
    if counter(page).get().first() > 1 [
      #set text(size: 8pt, fill: c-muted)
      BDL Pets · Präsentations- & Q&A-Vorbereitung (ZHAW BDL HS 2026)
      #h(1fr)
      `https://bdl-project.vercel.app`
      #v(-5pt)
      #line(length: 100%, stroke: 0.5pt + c-line)
    ]
  },
  footer: context {
    set text(size: 8pt, fill: c-muted)
    line(length: 100%, stroke: 0.5pt + c-line)
    v(-4pt)
    [Abgabe: Mo 7.12. · Präsentation: 7.12. / 14.12. · 10 Min. Vortrag + 10 Min. Feedback]
    h(1fr)
    [Seite #counter(page).display("1 von 1", both: true)]
  },
)

#set text(
  font: ("Noto Sans", "DejaVu Sans"),
  size: 9.1pt,
  fill: c-ink,
  lang: "de",
  region: "ch",
)
#set par(justify: true, leading: 0.58em, spacing: 0.66em)
#show table: set par(justify: false)
#show raw: set text(font: ("Hack", "DejaVu Sans Mono"), size: 8.3pt, fill: c-primary)
#show raw.where(block: false): box.with(
  fill: rgb("#efeafd"),
  inset: (x: 3.5pt, y: 0.5pt),
  outset: (y: 1.8pt),
  radius: 2.5pt,
)

#set heading(numbering: "1.1")
#show heading.where(level: 1): it => {
  v(10pt, weak: true)
  block(
    width: 100%,
    below: 7pt,
    stroke: (bottom: 1.4pt + c-primary),
    inset: (bottom: 4pt),
    text(size: 13pt, weight: "bold", fill: c-primary, it),
  )
}
#show heading.where(level: 2): it => {
  v(8pt, weak: true)
  block(
    below: 4pt,
    text(size: 10.4pt, weight: "bold", fill: c-teal, it),
  )
}

// Hilfskomponenten
#let callout(title, accent: c-primary, bg: c-soft, body) = block(
  width: 100%,
  fill: bg,
  stroke: (left: 3.2pt + accent, rest: 0.5pt + c-line),
  radius: 3pt,
  inset: (x: 10pt, y: 8pt),
  breakable: false,
)[
  #text(weight: "bold", fill: accent, size: 9.4pt)[#title]
  #v(3pt)
  #body
]

#let badge(label, fg: c-ok, bg: c-mint) = box(
  fill: bg,
  stroke: 0.6pt + fg,
  radius: 3pt,
  inset: (x: 5pt, y: 2pt),
  text(size: 7.6pt, weight: "bold", fill: fg, hyphenate: false, label),
)

#let hurdle(num, title, problem, solution, limit: none) = block(
  width: 100%,
  fill: white,
  stroke: 0.7pt + c-line,
  radius: 4pt,
  inset: 9pt,
  breakable: false,
)[
  #grid(
    columns: (auto, 1fr),
    column-gutter: 7pt,
    align: horizon,
    box(fill: c-primary, radius: 3pt, inset: (x: 6pt, y: 2.5pt), text(fill: white, weight: "bold", size: 8.5pt)[Knackpunkt #num]),
    text(weight: "bold", size: 10pt, fill: c-primary)[#title],
  )
  #v(4pt)
  *Problem:* #problem \
  *Lösung:* #solution
  #if limit != none [
    \ #text(fill: c-muted, size: 8.7pt)[_Ehrliche Grenze / Trade-off:_ #limit]
  ]
]

#let qa(q, short, detail: none) = block(
  width: 100%,
  stroke: (left: 2.5pt + c-teal, rest: 0.4pt + c-line),
  fill: rgb("#fafafa"),
  radius: 3pt,
  inset: (x: 9pt, y: 6.5pt),
  breakable: false,
)[
  #text(weight: "bold", fill: c-primary)[F: #q]
  #v(2pt)
  #short
  #if detail != none [
    #v(2pt)
    #text(size: 8.5pt, fill: c-muted)[_Vertiefung / Grenze:_ #detail]
  ]
]

#let tbl-style(columns, header, ..rows) = table(
  columns: columns,
  inset: (x: 6.5pt, y: 5.5pt),
  stroke: 0.5pt + c-line,
  fill: (_, y) => if y == 0 { c-primary } else if calc.odd(y) { white } else { rgb("#f9f8fe") },
  table.header(..header.map(h => text(fill: white, weight: "bold", size: 8.6pt, h))),
  ..rows,
)

// =========================================================================
// TITELBANNER
// =========================================================================

#block(
  width: 100%,
  fill: c-primary,
  radius: 5pt,
  inset: (x: 16pt, y: 14pt),
)[
  #text(fill: rgb("#f6c177"), size: 8.5pt, weight: "bold", tracking: 0.08em)[
    ZHAW · BLOCKCHAINS & DISTRIBUTED LEDGER TECHNOLOGIE (HS 2026)
  ]
  #v(3pt)
  #text(fill: white, size: 16.5pt, weight: "bold", hyphenate: false)[
    BDL Pets – Präsentations- & Vorbereitungsleitfaden
  ]
  #v(3pt)
  #text(fill: rgb("#ddd6fe"), size: 9.4pt)[
    Phygitales Web3-Tamagotchi · Alle Problemstellungen, Knackpunkte, Architektur- & Designentscheidungen, Live-Demo-Drehbuch, Q&A-Spickzettel und Reviewer-Leitfaden
  ]
  #v(8pt)
  #line(length: 100%, stroke: 0.5pt + rgb("#6d5b97"))
  #v(5pt)
  #grid(
    columns: (auto, 1fr, auto, 1fr, auto),
    align: horizon,
    text(fill: white, size: 8.3pt)[*Format:* 10 Min. Vortrag + 10 Min. Q&A],
    [],
    text(fill: rgb("#f6c177"), size: 8.3pt)[*Live:* bdl-project.vercel.app],
    [],
    text(fill: white, size: 8.3pt)[*Netz:* Kurs-Testnetz (Chain 24888)],
  )
]

#v(4pt)

#callout(
  "Aufgabenstellung laut Moodle (Abgabe Mo 7.12. · Präsentation 7.12. oder 14.12.)",
  accent: c-accent,
  bg: c-warm,
)[
  *1–2 Slides* sind optional. Im Zentrum stehen für alle Gruppen:
  *(1) Problemstellung*, *(2) Hauptschwierigkeiten / Knackpunkte* und *(3) Lösung inkl. Live-Demo*.
  Bewertet werden: *(a)* Funktionale Korrektheit, *(b)* Qualität/Schwierigkeit der Zielsetzung, *(c)* Erreicht vs. geplant, *(d)* Klarheit der Erklärungen & Design-Q&A – plus am zweiten Termin die *Reviewer-Rolle* (max. 3 detaillierte Fragen + Vorschläge für nächste Schritte).
]

// =========================================================================
// 1. ZEITPLAN & SLIDE-KONZEPT
// =========================================================================

= Ablaufplan für die 10-Minuten-Präsentation

#tbl-style(
  (2.4cm, 3.6cm, 1fr),
  ("Zeitfenster", "Abschnitt", "Kernbotschaft & Inhalt"),
  [*0:00 – 1:15*], [*1. Problemstellung & Idee*], [Warum klassische Web2-Spiele & statische Web3-NFTs Schwächen haben – und wie _BDL Pets_ (NFT mit eigener Wallet + physisches 3D-NFC-Haus) diese löst.],
  [*1:15 – 4:15*], [*2. Knackpunkte*], [Die 4–5 stärksten technischen Knackpunkte kurz & prägnant erklären: ERC-6551 Sicherheit, On-Chain-Pixel-Art (< 24 KB), Fusions-Exploit aus der Simulation, NFC + Caretaker-Handy-App, Commit-Reveal mit nur *einem* MetaMask-Popup (Reveal-Bot).],
  [*4:15 – 8:30*], [*3. Live-Demo der DApp*], [Durchlauf live auf `bdl-project.vercel.app` & Android-Handy: Ei kaufen → Glücksrad → Pack-Opening → NFC-Haus scannen & ohne MetaMask pflegen → Minispiel + Gutschein → Geschenkbox öffnen → Fusion → Arena & Marktplatz.],
  [*8:30 – 10:00*], [*4. Zielvergleich & Ausblick*], [Ursprünglicher Plan vs. tatsächlich erreicht (81/81 Tests, 15 Arten, einzigartiges Fell, 49 Accessoires in 7 Slots, 5 Entwicklungsstufen, 14 Spiele, Android-APK) + ehrliche Grenzen & konkrete Next Steps.],
)

== Vorschlag für 2 optionale Slides

#grid(
  columns: (1fr, 1fr),
  column-gutter: 10pt,
  callout("Slide 1 – Problem, Vision & Architektur", accent: c-primary, bg: c-soft)[
    - *Links:* Problem (statische NFTs, Server-Lock-in, Pay-to-Win, Gas-Reibung) → *BDL Pets*: Pet = ERC-721 + eigene ERC-6551 Wallet + 3D-NFC-Haus.
    - *Rechts:* Architektur-Übersicht (Smart Contracts, TBA, Android-Companion, Check-in- & Spiele-Orakel).
  ],
  callout("Slide 2 – Die 5 grössten Knackpunkte & Ergebnis", accent: c-teal, bg: c-cyan)[
    1. *ERC-6551:* Drain-before-Sale (`state()`) & Migration vor `_burn`.
    2. *On-Chain Art:* 15 Arten, 4-Bit-Sprites, 4 Contracts (< 24 KB, 11M Gas).
    3. *Fusion-Exploit:* Per Simulation entdeckt (−11 %) → XP-Formel.
    4. *Phygital + UX:* 30-Tage-`Caretaker` am Handy & 14 EIP-712-Spiele.
    5. *Zufall ohne 2. Popup:* Commit-Reveal (Blockhash) + Reveal-Bot für Ei & Box.
  ],
)

// =========================================================================
// 2. PROBLEMSTELLUNG & ARCHITEKTUR
// =========================================================================

= Problemstellung, die wir gelöst haben

+ *Klassische Spiele (Web2):* Charaktere, Items und Erfolge liegen in einer zentralen Datenbank. Kein echtes Eigentum, kein offener Handel, Spielregeln sind eine Blackbox (z. B. verstecktes Pay-to-Win).
+ *Typische Web3-NFT-Projekte:* Meist nur statische Bilder auf IPFS. Zubehör hängt an der Spieler-Wallet statt am Charakter, Trophäen lassen sich handeln (Prestigeverlust), und *jede kleine Interaktion braucht eine MetaMask-Bestätigung + Gas*.
+ *Brücke zur physischen Welt (Phygital):* Wie verbindet man ein physisches 3D-Objekt (NFC-Haus) und regionale Events (Geofencing-Turniere) mit Smart Contracts – *ohne* Bewegungsdaten öffentlich on-chain zu speichern und *ohne* den Haupt-Private-Key auf das Handy zu legen?

*Unsere Lösung – BDL Pets:* Jedes Pet ist ein *ERC-721-NFT mit eigener Smart-Contract-Wallet (ERC-6551 Token Bound Account)*. Cosmetics (ERC-1155), Soulbound-Siegerurkunden (ERC-5192) und Turnier-Preisgeld gehören direkt dem Pet und wechseln beim Verkauf automatisch mit. Die animierte Pixel-Art entsteht *100 % on-chain* aus der DNA – inklusive einer Fellzeichnung, die jedes Pet einzigartig macht. Pets schlüpfen aus Mystery-Eiern (Glücksrad, fairer Commit-Reveal-Zufall), Accessoires gibt es auch aus Geschenkboxen; gepflegt wird per physischem 3D-NFC-Haus in einer eigenen Android-App (ohne MetaMask), trainiert in 14 server-geprüften Minispielen und gekämpft in regionalen Geofencing-Turnieren.

== Systemarchitektur im Überblick

#block(
  width: 100%,
  fill: c-soft,
  stroke: 0.7pt + c-primary,
  radius: 4pt,
  inset: 9pt,
  breakable: false,
)[
  #set text(size: 8.3pt)
  #grid(
    columns: (1fr, auto, 1fr, auto, 1fr),
    column-gutter: 5pt,
    align: center + horizon,
    box(width: 100%, fill: white, stroke: 0.7pt + c-primary, radius: 3pt, inset: 6pt)[
      *Off-Chain & Phygital* \
      3D-NFC-Haus (`#k=ChipKey`) \
      Android-App (`Caretaker`, 30d) \
      Web-PWA (React + wagmi)
    ],
    text(weight: "bold", fill: c-primary, size: 11pt)[→],
    box(width: 100%, fill: white, stroke: 0.7pt + c-teal, radius: 3pt, inset: 6pt)[
      *Signierende Orakel (Vercel)* \
      `/api/checkin` (Geohash → EIP-712) \
      `/api/game` (14 Spiele → EIP-712) \
      `/api/rpc` (HTTPS Read-Proxy) \
      `/api/relay` (QR/Code-Kopplung) \
      `/api/reveal` (Reveal-Bot, zahlt Gas)
    ],
    text(weight: "bold", fill: c-primary, size: 11pt)[→],
    box(width: 100%, fill: white, stroke: 0.7pt + c-accent, radius: 3pt, inset: 6pt)[
      *Smart Contracts (Chain 24888)* \
      `PetNFT` + `PetRenderer` (+ `PetFur`, 5×) \
      `ERC6551Registry` → `PetAccount` \
      `PetHouse` · `PetGames` \
      `Cosmetics` · `GiftBoxes` · `Trophy` \
      Kleiderschrank: `Wardrobe` + `Cosmetics2` \
      + `GiftBoxes2` (+ `PetWear`) \
      `Arena` · `Market`
    ],
  )
]

// =========================================================================
// 3. HAUPTSCHWIERIGKEITEN / KNACKPUNKTE
// =========================================================================

= Hauptschwierigkeiten / Knackpunkte & Lösungen

#hurdle(
  "1",
  "ERC-6551 Sicherheit: Drain-before-Sale, Fusions-Reihenfolge & Self-Ownership",
  [Bei Token Bound Accounts entstehen drei subtile Sicherheitsrisiken: *(a) Drain-before-Sale:* Ein Verkäufer leert das TBA per Front-Running kurz vor dem Kauf. *(b) Fusion:* Wird das zweite Pet zuerst verbrannt, hat sein TBA keinen Owner mehr – alle Items/ETH sind für immer gesperrt. *(c) Self-Ownership:* Ein Pet in seine eigene Wallet senden sperrt es dauerhaft.],
  [*(a)* Jede Abfluss-Aktion erhöht `PetAccount.state`; der Käufer übergibt den gesehenen `state` an `Marketplace.buy()` – bei jeder Änderung revertiert der Kauf. Zusätzlich sind `approve`/`setApprovalForAll` im TBA gesperrt. *(b)* Strenge Reihenfolge in `fuse()` (`nonReentrant`): `sweepTo(keepTBA)` (Least Privilege, kein generelles `execute`) → `Trophy.migrate()` → Stats/XP/DNA → erst zuletzt `_burn()`. *(c)* `PetNFT` blockiert `SelfOwnership`.],
  limit: [Tiefere Ownership-Zyklen (A in TBA von B, B in TBA von A) sind nicht abgefangen – bekanntes ERC-6551-Problem.],
)

#hurdle(
  "2",
  "100 % On-Chain Pixel-Art unter 24 KB Bytecode (EIP-170) & Read-Gas-Limit",
  [15 animierte Tierarten inkl. Ohren, Schwänzen, Augen, Mustern, Hintergründen und Cosmetics direkt als SVG in Solidity sprengen sowohl das 24-KB-Contract-Limit (EIP-170) als auch das 30M-Read-Gas-Limit des Nodes.],
  [*4-Bit-Pixelformat* (2 Pixel/Byte, 16 Farb-Indizes ≈ 14 KB für alle 15 Arten; Farben kommen erst beim Rendern aus dem Farb-Gen), aufgeteilt auf mehrere Contracts (`PetRenderer` ~22,6 KB, `SpriteBodies`, `SpriteExtras`, `PetDecor` ~9,5 KB, `PetFur` ~9,6 KB für das einzigartige Fell). Build-Script garantiert identische Pixel-Anker (Mischlinge & Cosmetics passen exakt). Wortweises Kopieren drückte `tokenURI` von ~16M auf *~11M Gas* (Test-Grenze 15M). `tokenURI` prüft live, ob das getragene Cosmetic noch im TBA liegt.],
  limit: [Der Renderer ist via `setRenderer()` tauschbar (ermöglichte das Upgrade 6 → 15 Arten); produktiv würde man ihn einfrieren oder versionieren.],
)

#hurdle(
  "3",
  "Fusions-Exploit durch Simulation entdeckt & behoben",
  [Unsere erste Fusions-Formel war level-basiert (`Level' = max + floor(min/4)`). Die Balance-Simulation (`sim/balance-sim.mjs`) zeigte: Ein Lv-20-Pet + ein billiges Lv-5-„Futter-Pet“ ergab Lv 21 = *−11 % XP-Vernichtung* (also Wertschöpfung aus dem Nichts; ~5× schneller als Pflege!).],
  [Umstellung auf *XP-basierte Fusion* (`XP' = XP_keep + 50 % · XP_burn`), *Diminishing Returns* beim Stat-Bonus (`+30 % / (1 + fusionCount)`) und `fusionCount' = max(beide) + 1`, damit man den Zähler nicht über ein frisches Pet zurücksetzen kann. Jede Fusion vernichtet nun garantiert Wert (Token-Sink: ~58 % Burn-Rate nach 1 Jahr) und bleibt wegen Stat-Boosts & Mischlings-Breeding trotzdem attraktiv.],
)

#hurdle(
  "4",
  "Physisches 3D-Haus (NFC) & Pflege am Handy ohne MetaMask",
  [Pflege erfordert einen physischen NFC-Scan am 3D-Haus (`PetHouse`). Gleichzeitig soll niemand seinen MetaMask-Seed aufs Handy kopieren oder pro Fütterung am Handy eine Wallet-App bestätigen müssen.],
  [Der NFC-Chip speichert `/house/<id>#k=<ChipKey>` im URL-Fragment (`#` verlässt nie das Gerät) und signiert pro Pflege ein EIP-712 `Scan(...)`. Für die Android-App (Capacitor 6) delegiert der PC per QR/8-Stellen-Code + 4-Stellen-Sicherheitsvergleich einmal monatlich `PetNFT.authorizeCaretaker(handy, +30d)` inkl. kleinem Gas-Guthaben. Das Handy darf *nur* `interact`, `moveIn`, `moveOut` – niemals verkaufen/transferieren. Android App Links (`assetlinks.json`) öffnen beim Scan direkt die App.],
  limit: [NTAG213-Sticker sind statisch kopierbar (Schutz: nur Haus-Owner darf pflegen + `setTag()` rotiert den Chip). Produktiv: NTAG 424 DNA mit dynamischem CMAC.],
)

#hurdle(
  "5",
  "Geofencing-Arena: Standort-Privacy & manipulierbarer Zufall",
  [GPS-Koordinaten auf einem öffentlichen, unveränderlichen Ledger wären ein dauerhaftes Bewegungsprofil. Und on-chain Zufall aus `blockhash`/`prevrandao` allein ist durch Validatoren manipulierbar.],
  [*Privacy:* Nur der Geohash-Präfix (z. B. `u0qnnw` ≈ 1,2 × 0,6 km) steht on-chain; `api/checkin.ts` prüft den Standort off-chain, speichert nichts und stellt eine 10-Minuten-EIP-712-Signatur aus. *Zufall (Commit-Reveal + Blockhash wie Ethereum RANDAO):* Organizer committet `keccak256(seed)` beim Erstellen → `close()` fixiert `closeBlock` → `reveal(seed)` kombiniert `keccak256(seed, blockhash(closeBlock), id)` und lost erst dann Challenge & Sieger (Floor `C = 2000` hält Neulinge im Spiel; Stats-Snapshot beim Join verhindert Nach-Leveln).],
  limit: [GPS-Spoofing & Last-Revealer-Problem (bei Abbruch gibt es per `refund()` Geld zurück, keinen Gewinn). Produktiv: Venue-NFC/QR + Chainlink VRF / Organizer-Kaution.],
)

#hurdle(
  "6",
  "Leveln ohne Gas pro Runde: 14 server-geprüfte Minispiele",
  [Jede Spielrunde on-chain zu spielen wäre zu langsam/teuer; einfach die Browser-Punktzahl zu akzeptieren wäre trivial manipulierbar.],
  [Zustandslose, AES-256-GCM-verschlüsselte Runden-Tokens (keine DB). Browser & Server (`app/api/_games.ts`) teilen dieselbe deterministische Logik: Der Server spielt alle Eingaben nach (Züge, fixe Physik-Ticks, BFS-Erreichbarkeit bei Pet-Tetris, sicherer Erstklick bei Minen-Suche) + Mindestspielzeit und signiert einen EIP-712-Gutschein. Spieler lösen beliebig viele Gutscheine gebündelt in *einer* Transaktion (`PetGames.claim`) ein. On-chain-Grenzen: Nonce, max. 40 XP/Gutschein, max. 200 Spiel-XP/Pet/Tag. Alle 14 Spiele (7× AGI, 7× INT) liefen *ohne Contract-Redeploy*.],
  limit: [Der Spiele-Server ist ein Orakel (eigener Key `GAME_PRIVATE_KEY`, nie Deploy-Key); das Tageslimit von 200 XP begrenzt den Schaden hart on-chain.],
)

#hurdle(
  "7",
  "Reale Betriebs-Hürden (Vercel, Kurs-Testnetz & Browser-Sicherheit)",
  [Im Live-Einsatz traten typische Praxisfallen auf: HTTPS-Browser blockierten direkte HTTP-Reads ans Kurs-Testnetz (Mixed Content); alte PWA-Service-Worker führten nach Deploys zu leeren Seiten; das Automining-Testnetz lässt `block.timestamp` bei Leerlauf springen; MetaMask/Blockaid flaggte neue `*.vercel.app`-Delegationen.],
  [Whitelisted Read-Only-Proxy `/api/rpc` (max. 50 Batch-Calls, 64 KB; Tx gehen direkt über MetaMask), `selfDestroying` Service-Worker + `/assets/`-Rewrite-Ausschluss, klare UI-Zeitlogik + False-Positive-Meldung bei Blockaid.],
)

#hurdle(
  "8",
  "Fairer Zufall für Eier & Geschenkboxen – trotzdem nur EIN MetaMask-Popup",
  [Seltenheit des Pets und Inhalt der Box müssen zufällig und *unvorhersagbar* sein. Zufall im selben Transaktion (`prevrandao`, `blockhash(n-1)`) ist vorhersagbar: Ein Spieler kann die Transaktion per `eth_call` simulieren und nur abschicken, wenn „Legendary“ herauskommt. Sauberes Commit-Reveal braucht aber *zwei* Transaktionen (Kauf, dann Öffnen) → zwei MetaMask-Popups, das fühlte sich schlecht an.],
  [*Commit-Reveal mit dem Hash des Kauf-Blocks:* `mint()`/`buy()` merken sich nur die Blocknummer. Deren Hash ist beim Signieren unbekannt (die eigene Tx steckt im Block) und danach fix. `hatch()`/`open()` würfeln daraus – und dürfen von *jedem* aufgerufen werden, weil das Ergebnis nicht vom Aufrufer abhängt. Darum schickt ein *Reveal-Bot* (`/api/reveal`, Vercel-Function mit eigenem Key) die zweite Transaktion und zahlt das Gas (~85k Gas fürs Ei, ~121k für die Box). Der Spieler bestätigt nur den Kauf. Fällt der Bot aus, öffnet die App über die eigene Wallet (Fallback). *Kein Contract-Change, kein Redeploy nötig.* Nach > 256 Blöcken ist `blockhash` 0 → der Contract stellt neu scharf (`HatchRearmed`/`BoxRearmed`), der Bot versucht es erneut.],
  limit: [Der Bot ist eine Verfügbarkeits-, *keine* Vertrauensannahme: Er kann das Ergebnis nicht ändern, nur verzögern. Validatoren könnten den Blockhash beeinflussen (auf dem Kurs-Netz irrelevant); produktiv: Chainlink VRF.],
)

#hurdle(
  "9",
  "Jedes Pet einzigartig – ohne Migration und ohne die Seltenheit zu verändern",
  [Pets mit gleicher Art/Farbe/Muster sahen identisch aus; „Punkte“ und „Tigerstreifen“ lagen bei allen Pets exakt gleich (feste Formel). Eine neue DNA-Logik im `PetNFT` hätte Redeploy + Umzug aller Pets bedeutet.],
  [Die DNA hat 16 Gene à 16 Bit, der Renderer nutzte nur die Gene 0–7 – die Gene 8–15 waren aber *immer schon zufällig gesetzt* (DNA = `keccak256`). Ein neuer Contract `PetFur` liest sie: *Fellzeichnung* (Tupfen, Leopard, Kuhflecken, Zebra, Sattel, Scheckig, Sommersprossen), *Abzeichen* (Socken, Augenringe, Blesse, …), *Fleckfarbe* (eigene CSS-Klasse `c15`) und eine *stufenlose Farbton-Verschiebung*; Punkte/Streifen werden pro Pet geseedet. Gemalt wird nur auf Fell-Pixel, Augen & Mund bleiben frei; zu wenig Kontrast → automatisch dunkler Fellton. Seltenheit, Art und Stats hängen nur an den Genen 0–7 → *unverändert*. Ausgerollt per `setRenderer()` – auch bestehende Pets bekamen ihr Fell. Eigener Contract, weil `PetRenderer` mit ~22,6 KB knapp unter dem 24-KB-Limit liegt.],
  limit: [„Praktisch einzigartig“, nicht erzwungen: Bei 128 Zufallsbits sind identische Pets praktisch ausgeschlossen, der Contract prüft es aber nicht (das hätte einen `PetNFT`-Redeploy gebraucht). Fusion mischt nur Gene 0–7 → das Fell erbt das Pet, das bleibt.],
)

#hurdle(
  "10",
  "Die Kurs-Chain erzeugt nur Blöcke, wenn Transaktionen kommen",
  [Der Kurs-Node (Hardhat, Automine) macht nur bei neuen Transaktionen einen Block. Folgen im Betrieb: Der Reveal-Bot wartete auf „den nächsten Block“, der nie kam → zweites MetaMask-Popup. Und viems `waitForTransactionReceipt` prüft nur bei neuen Blöcken → nach einem bestätigten Box-Kauf hing die App.],
  [Der Bot wartet nicht, sondern sendet sofort – *seine eigene Transaktion* landet im nächsten Block, darf also aufdecken (ohne Simulation, festes Gas-Limit). Die App fragt die Quittung jede Sekunde direkt ab (`waitReceipt`), statt auf Blöcke zu warten. Lokal reproduziert, indem der Kauf die letzte Transaktion vor dem Reveal ist.],
  limit: [Lehre: Testnetze mit Automine verhalten sich anders als echte Chains (12-s-Blöcke) – Zeit- und Block-Annahmen immer gegen den Leerlauf-Fall testen.],
)

#hurdle(
  "11",
  "Mehr Accessoires, obwohl der Cosmetics-Contract fest auf 32 Items begrenzt ist",
  [Fast alle 32 Accessoires sassen am Kopf. Neue Körper-Teile scheiterten an zwei festen Grenzen: `Cosmetics.MAX_ITEM_ID = 32` (`addItem` revertiert mit `TooManyItems`) und `PetNFT` kennt den Cosmetics-Contract nur einmal (`setGameContracts` ist nicht wiederholbar). Ein Ausweg wäre Redeploy + Umzug aller Pets gewesen.],
  [*Kleiderschrank statt Migration:* eine *zweite Instanz* des unveränderten Cosmetics-Contracts (`Cosmetics2`, 17 neue Items), ein neuer `Wardrobe`-Contract mit *drei zusätzlichen Slots pro Pet* (Kleidung, Anstecker, Ausrüstung – nur Besitzer, Item muss im Rucksack/TBA liegen) und eine zweite Box-Reihe (`GiftBoxes2`, gleicher Code). Der tauschbare Renderer liest den Kleiderschrank beim Zeichnen mit (`Wardrobe.render`). *Kleidung als Färbung statt Schablone:* `PetWear` färbt nur die Fell-Pixel des Oberkörpers um und übernimmt die Schattierung → ein T-Shirt passt auf alle 15 Körperformen. Die alten 4 Slots bleiben, insgesamt *7 Slots gleichzeitig*.],
  limit: [`fuse()`/`release()` im PetNFT kehren nur den ersten Cosmetics-Contract (`sweepTo`). Die App verschiebt Kleiderschrank-Teile darum vorher selbst per `PetAccount.execute` (1 zusätzliches Popup, nur wenn solche Teile da sind). Der Renderer liegt damit knapp am 24-KB-Limit und wird auf Grösse optimiert (`runs: 1`, betrifft nur `view`-Gas).],
)

// =========================================================================
// 3b. SPIELERLEBNIS
// =========================================================================

= Spielerlebnis: Konzepte & Entscheidungen

#tbl-style(
  (3.3cm, 1fr, 1fr),
  ("Feature", "Was der Spieler erlebt", "Konzept / Entscheidung"),
  [*Ei & Glücksrad*], [Ei kaufen (1 Popup) → Fenster mit Rad → „Rad drehen!“ → Rad bremst auf die Seltenheit (55 % Common, 28 % Rare, 13 % Epic, 4 % Legendary).], [Rad dreht erst auf Klick (Spannung). Zeiger schnippt an Stopper-Stiften mit Klick-Ton, Lauflicht-Lampen, leichtes Überschwingen, Fanfare je Seltenheit. Abbremsen startet erst bei voller Fahrt → kein Ruck. Ton abschaltbar.],
  [*Pack-Opening*], [Nach dem Rad: Folien-Pack in Seltenheitsfarbe → antippen → Pack lädt sich auf, Deckel reisst seitlich ab (Schnipsel, Lichtstrahl), Karte gleitet heraus, Hülle fällt weg, Karte dreht sich auf das Pet.], [Das Pet bleibt im Hintergrund ein Ei, bis das Pack offen ist (sonst sieht man das Ergebnis vor dem Rad – die Listen laden bei jedem Block neu). Legendary: Gold-Blitz, mehr Konfetti.],
  [*Geschenkboxen*], [Box kaufen (1 Popup) → landet bei „Noch ungeöffnet“ → „Öffnen!“ jederzeit ohne Wallet → Walze → Item springt vor Lichtstrahlen heraus.], [Kaufen & Öffnen getrennt: Ergebnis steht ab dem Kauf-Block fest, egal wann geöffnet wird. Epic/Legendary-Items gibt es nur hier; ausverkauft → Geld zurück.],
  [*Seltenheit sichtbar*], [Hover über eine Karte: Common kein Glanz, Rare Lichtreflex, Epic Amethyst-Schimmer mit Lichtstreif, Legendary Regenbogen-Holo + Glitzer + drehender Rand.], [Vorher hatten alle denselben Effekt in anderer Stärke → schwer unterscheidbar. Jetzt eigener Effekt + stärkere Neigung je Seltenheit. Seltenheits-Rahmen steckt zusätzlich im on-chain Bild (sichtbar auf jedem Marktplatz).],
  [*Entwicklungsstufen*], [Ei (Lv 1) · Baby (2) · Erwachsen (5) · *Held* (15, Aura) · *Mythisch* (50, Heiligenschein, Goldlicht, Funken).], [Stufe ab 15 von „Legendär“ in „Held“ umbenannt (Verwechslung mit Seltenheit „Legendary“). Nur Renderer-Upgrade. Lv 100 bewusst nicht: `MAX_LEVEL = 50` ist im `PetNFT` fest → bräuchte Redeploy + Migration.],
  [*Kleiderschrank*], [7 Slots: Kopf, Gesicht, Hals, Rücken + Kleidung, Anstecker, Ausrüstung. 17 neue Teile (T-Shirt … Ritterrüstung, Krawatte, Medaille, Rucksack, Gitarre, Jetpack), zweite Box-Reihe „Kleiderkiste“/„Abenteuerpaket“.], [Additiv statt Umbau: zweiter Shop-Contract + `Wardrobe` statt Migration. Kleidung wird auf das Fell gefärbt (passt jeder Art), Anstecker/Ausrüstung sind Sprites. Epic/Legendary nur aus Boxen.],
  [*Art-Design*], [Schildkröte neu: runder Chibi-Kopf, Waben-Panzer, gelber Bauchpanzer.], [Sprites werden per Script (`art/build-sprites.mjs`) generiert und über Renderer-Upgrade ausgerollt; Iteration mit gerenderten Vorschaubildern.],
)

// =========================================================================
// 4. LIVE-DEMO-DREHBUCH
// =========================================================================

= Live-Demo-Drehbuch (4–5 Minuten)

#callout("Checkliste 30 Minuten vor Präsentationsbeginn", accent: c-ok, bg: c-mint)[
  #grid(
    columns: (1fr, 1fr),
    column-gutter: 10pt,
    [
      ☐ Browser offen auf `https://bdl-project.vercel.app` \
      ☐ MetaMask entsperrt auf *BDL-Test (`chainId 24888`)* \
      ☐ Genug Test-ETH auf PC-Wallet *und* Handy-App \
      ☐ Mindestens 2 Pets ≥ Lv 5 bereit (für Fusions-Vorschau/Demo) \
      ☐ Freier Hausplatz fürs Ei + Reveal-Bot hat ETH (`/api/reveal`)
    ],
    [
      ☐ 3D-gedrucktes NFC-Haus griffbereit am Tisch \
      ☐ Android-Handy mit installierter APK (gekoppelt & 30d aktiv) \
      ☐ Offenes Arena-Turnier in Zone `u0qnnw` (oder live eröffnen) \
      ☐ *Plan B:* Lokaler `hardhat node` / Backup-Screencast bereit
    ],
  )
]

#v(2pt)

#tbl-style(
  (1.5cm, 3.1cm, 1fr),
  ("Dauer", "Station", "Was du zeigst & sagst"),
  [*0:45*], [*0. Ei kaufen & Pack*], [Ei kaufen → *nur ein* MetaMask-Popup → „Rad drehen!“ → Rad bremst auf die Seltenheit → Pack antippen → Karte dreht sich. Sagen: „Zufall = Hash des Kauf-Blocks, die 2. Transaktion schickt unser Bot – er kann nichts manipulieren.“],
  [*0:45*], [*1. Startseite & Pet-TBA*], [Sammlung mit animierter On-Chain-Pixel-Art zeigen (Hover: Effekt je Seltenheit, Fellzeichnung + Fell-ID in den Traits) → ein Pet öffnen → eigene *ERC-6551 TBA-Adresse*, *Cosmetics* (anziehen → erscheint sofort live im on-chain SVG!) & *Soulbound-Trophäen*.],
  [*1:00*], [*2. 3D-Haus & Handy-App*], [Physisches 3D-Haus hochhalten, NFC-Chip mit Android-Handy scannen → App öffnet direkt per App Link → Haus 15 Min. entsperrt → *Füttern/Trainieren ohne MetaMask* → auf dem PC aktualisieren XP & Fokus-Stat sofort.],
  [*0:45*], [*3. Spielhalle (EIP-712)*], [Kurz 14 Retro-Spiele (7× AGI, 7× INT) zeigen → 15 Sek. *Pet-Turm* oder *2048* spielen → Server prüft & signiert Gutschein → oben rechts gebündelt in *1 Transaktion* einlösen (`PetGames.claim`).],
  [*0:30*], [*3b. Geschenkbox*], [Box kaufen → bei „Noch ungeöffnet“ auf „Öffnen!“ → Walze → Item springt vor Lichtstrahlen heraus und liegt im Rucksack (TBA) des Pets.],
  [*0:30*], [*3c. Kleiderschrank*], [Im Rucksack T-Shirt + Krawatte + Gitarre zum Hut anziehen → Bild aktualisiert sich on-chain; zeigen, dass das Shirt bei einer anderen Art genauso sitzt (gefärbt statt Schablone).],
  [*0:45*], [*4. Fusion 2 → 1*], [Drag & Drop zweier Lv-5-Pets: Vorschau zeigt XP-Übertrag (50 %), Stat-Bonus mit Diminishing Returns, *Mischlings-Breeding* (Ohren/Schwanz) und automatische Migration von Cosmetics, Trophäen & ETH vor dem Burn.],
  [*0:45*], [*5. Arena & Marktplatz*], [Offenes Turnier (Geohash-Zone, Gewinnchancen je Challenge, Browser-Modal *„+ Turnier eröffnen“* mit lokalem Seed-Commit) sowie Marktplatz (Drain-before-Sale-Schutz) & `/galerie` zeigen.],
)

// =========================================================================
// 5. BEWERTUNGSKRITERIEN & ZIELVERGLEICH
// =========================================================================

= Abgleich mit den 4 Bewertungskriterien

- *(a) Funktionale Korrektheit:* *81/81 Hardhat-Tests* bestehen (inkl. E2E-Durchlauf, Geschenkboxen, Fell-Einzigartigkeit, Stufengrenzen, Kleiderschrank & Rendering aller 49 Accessoires, Drain-before-Sale, Self-Ownership, Fusion-Migration, Caretaker/NFC, 32-Teilnehmer-Gas-Test ~633k Gas, Render-Gas < 15M), Check-in-Geohash-Tests, deterministische Spiel-Simulationstests und Balance-Simulation (`10 000` Monte-Carlo-Turniere, Abweichung < 0,5 Prozentpunkte). Alles läuft live auf Vercel + Testnetz `24888` + Android-APK.
- *(b) Qualität & Schwierigkeit der Zielsetzung:* Kombiniert nahezu alle Kernkonzepte des BDL-Moduls – ERC-721, ERC-1155, ERC-6551 + ERC-1167 Proxies, ERC-5192 Soulbound, dreifaches EIP-712, Commit-Reveal/RANDAO (Arena, Eier, Boxen) mit Reveal-Bot, Geohash-Orakel, On-Chain-SVG-Rendering, Capacitor-Mobile-App und 3D-Hardware-NFC.
- *(c) Erreichte Funktionalität vs. ursprüngliche Zielsetzung:* Siehe Tabelle unten – alle Kernziele erfüllt und in mehreren Bereichen (On-Chain-Art, Hardware/Android-App, 14 Minispiele, Browser-Turnier-Organizer) deutlich übertroffen.
- *(d) Präsentation & Design-Q&A:* Klare Trennung von On-Chain-Garantien, Off-Chain-Orakeln und bewussten Trade-offs (Abschnitt „Designentscheidungen & Q&A-Spickzettel“).

#v(2pt)

#tbl-style(
  (2.7cm, 4.1cm, 1fr, 2.75cm),
  ("Bereich", "Ursprüngliche Zielsetzung", "Tatsächlich erreicht", "Status"),
  [*Pet-NFT & TBA*], [ERC-721 + ERC-6551 mit Cosmetics & Soulbound-Trophäen], [Vollständig inkl. `sweepTo`, `Trophy.migrate`, Drain-before-Sale-Schutz (`state()`), `SelfOwnership`-Guard], [#badge("100 % erfüllt")],
  [*On-Chain-Grafik*], [6 Tierarten, generierte Grafik], [*15 animierte Pixel-Art-Spezies*, 10 Farben + Farbton-Variation, *einzigartiges Fell* (8 Zeichnungen, 6 Abzeichen, 8 Fleckfarben), Mischlings-Breeding, 5 Stufen bis *Mythisch*, live Cosmetics], [#badge("Übertroffen", fg: c-teal, bg: c-cyan)],
  [*Accessoires*], [32 Items, 4 Slots], [*49 Items in 7 Slots*: Kleiderschrank mit 17 Körper-Teilen (Kleidung passt jeder Art), zweite Box-Reihe, ohne Migration], [#badge("Übertroffen", fg: c-teal, bg: c-cyan)],
  [*Eier & Boxen*], [_(nicht geplant)_], [Mystery-Eier mit Glücksrad + Pack-Opening, 4 Geschenkboxen, fairer Commit-Reveal-Zufall mit *einem* Popup dank Reveal-Bot], [#badge("Zusätzlich", fg: c-primary, bg: c-soft)],
  [*Phygital / NFC*], [Einfacher NFC-Link pro Pet (MVP)], [*5-Stufen-3D-Häuser* (`PetHouse` ERC-721), NFC-Signaturpflicht, *Android-APK* mit 30d-`Caretaker`, `/admin` NFC-Tool], [#badge("Stark übertroffen", fg: c-primary, bg: c-soft)],
  [*Minispiele*], [On-chain Pflege + 3 einfache Spiele], [*14 server-geprüfte Retro-Spiele* (7× AGI, 7× INT, progressive Schwierigkeit), gebündeltes `claim()`], [#badge("Stark übertroffen", fg: c-primary, bg: c-soft)],
  [*Fusion 2 → 1*], [Level-/Stat-Fusion + Burn], [Exploit per Simulation behoben → XP-Formel, Diminishing Returns, Gen-Mischung + Mutation], [#badge("Gehärtet")],
  [*Arena & Markt*], [Turniere per CLI-Skript verwalten], [Browser-Organizer-UI (GPS/Presets, Seed-Backup, `close`/`reveal`/`refund`), Retro-UI, deutsche Fehler], [#badge("Übertroffen", fg: c-teal, bg: c-cyan)],
  [*Next Steps*], [_(Bewusst ausserhalb MVP)_], [ERC-4337 Account Abstraction, Chainlink VRF, Merkle-Turniere (> 32), NTAG 424 DNA (CMAC), L2-Deploy (Base)], [#badge("Abgegrenzt", fg: c-warn, bg: c-warm)],
)

// =========================================================================
// 6. DESIGNENTSCHEIDUNGEN & Q&A-SPICKZETTEL
// =========================================================================

= Designentscheidungen & Q&A-Spickzettel (10-Minuten-Fragerunde)

#callout("Goldene Regel für die Q&A-Runde", accent: c-primary, bg: c-soft)[
  Erst in *1–2 klaren Sätzen* antworten, dann kurz *Alternative + ehrliche Grenze* nennen. Dozenten bewerten es sehr positiv, wenn man Vertrauensannahmen (Orakel, NTAG213, Last-Revealer) transparent erklärt statt schönzureden!
]

== Grundsatz & Token-Standards

#qa(
  "Warum braucht dieses Spiel überhaupt eine Blockchain?",
  [Für *echtes Eigentum* (offener Handel ohne Plattform-Erlaubnis), *fälschungssichere Historie* (Soulbound-Trophäen) und *öffentlich prüfbare Fairness* (No-Pay-to-Win, Fusions- & Gewinnformeln direkt im Contract statt Blackbox).],
  detail: [Pflege-Aktionen on-chain kosten Gas – darum ergänzen unsere off-chain Minispiele mit gebündeltem `claim()` das Gameplay; kommerziell würde man auf einer L2 (z. B. Base) laufen.],
)

#qa(
  "Warum ERC-6551 (Token Bound Account) statt einem einfachen Inventar-Mapping im PetNFT?",
  [Ein TBA ist eine echte Wallet und kann *beliebige* fremde ERC-20/721/1155-Tokens & ETH halten; beim Verkauf geht alles standardkonform mit. Ein Mapping kennt nur eigene Items und ist inkompatibel mit externen Wallets/Marktplätzen.],
  detail: [Eigene `ERC6551Registry`, weil das Kurs-Testnetz keine kanonische hat. Jeder TBA ist ein ERC-1167 Minimal Proxy (~173 Byte) → minimale Deploy-Kosten.],
)

#qa(
  "Warum liegen Stats im PetNFT und nicht im TBA? Warum ERC-1155 vs. Soulbound?",
  [Spiellogik braucht eine autoritative Quelle, die nur `PetNFT` verändern darf – da Stats an der `tokenId` hängen, wechseln sie trotzdem beim Verkauf mit. *ERC-1155* für Cosmetics (viele gleiche Exemplare, Batch-Transfer), *Soulbound (ERC-5192)* für Trophäen (Prestige darf nicht käuflich sein).],
  detail: [`PetNFT` ist bewusst nicht `ERC721Enumerable` (spart Gas bei jedem Transfer; Frontend nutzt Events). `Trophy` ist dagegen Enumerable, weil `migrate()` alle Trophäen aufzählen muss.],
)

== Sicherheit & On-Chain-Art

#qa(
  "Wie verhindert ihr Front-Running (Drain-before-Sale) und Reentrancy?",
  [`PetAccount` inkrementiert `state` bei jedem Abfluss; `Marketplace.buy()` verlangt den vom Käufer gesehenen `state`, und Approvals im TBA sind gesperrt. Alle wertkritischen Funktionen (`fuse`, `reveal`, `buy`, `withdraw`) sind `nonReentrant` + Pull-Payments.],
  detail: [Bei Fusion darf `PetNFT` nur `sweepTo(keepTBA)` aufrufen (Least Privilege) und *muss* vor `_burn()` migrieren, sonst wären Assets dauerhaft gesperrt.],
)

#qa(
  "Warum rendert ihr die Pixel-Art komplett on-chain statt auf IPFS?",
  [Kein externer Dienst, der ausfallen kann, und das Bild reagiert *live* auf Evolution und angezogene Cosmetics (inkl. Live-Check, ob das Item noch im TBA liegt). Durch 4-Bit-Sprites & 4 Contracts bleiben wir unter 24 KB (EIP-170) und bei ~11M Read-Gas (kostenlose `view`-Funktion).],
  detail: [DNA nutzt `blockhash`/`prevrandao` beim Mint – Validator-Manipulation ist akzeptiert, weil Optik keinerlei Turnier-Vorteil gibt. `evmVersion: "paris"` vermeidet `PUSH0` auf dem älteren Kurs-Node.],
)

== Zufall, Balancing & Ökonomie

#qa(
  "Wie sicher ist euer Turnier-Zufall (Commit-Reveal + Blockhash)?",
  [Beim Erstellen committet der Organizer `keccak256(seed)`; `close()` fixiert `closeBlock`, dessen Hash vorher unbekannt war; `reveal(seed)` mischt beides – keine Partei kennt das Ergebnis vorab (gleiches Prinzip wie *Ethereum RANDAO*). Die Challenge wird erst beim Reveal gelost (kein Meta-Gaming).],
  detail: [Schwäche: Last-Revealer-Problem (Organizer könnte Reveal verweigern). Folge ist nur `refund()` aller Startgelder, kein Gewinn für ihn. Produktiv: Kaution oder Chainlink VRF.],
)

#qa(
  "Euer Reveal-Bot schickt Transaktionen für die Spieler – ist das nicht ein zentrales Orakel, das schummeln kann?",
  [Nein: Das Ergebnis steht mit dem Hash des Kauf-Blocks fest, bevor der Bot überhaupt etwas tut, und `hatch()`/`open()` liefern für jeden Aufrufer dasselbe. Der Bot kann nichts wählen, nur verzögern. Fällt er aus, öffnet die App über die eigene Wallet.],
  detail: [Er hat einen eigenen Key mit wenig Test-ETH (Gas). Missbrauch kostet nur Gas für gültige, ungeöffnete Tickets. Status: `GET /api/reveal` zeigt Adresse + Guthaben.],
)

#qa(
  "Warum nicht einfach Zufall in derselben Transaktion – oder gleich Chainlink VRF?",
  [Zufall im selben Tx (`prevrandao`, `blockhash(n-1)`) ist vorab per `eth_call` simulierbar → man kauft nur, wenn Legendary kommt. Chainlink VRF gibt es auf dem Kurs-Netz (Chain 24888) nicht. Commit-Reveal mit Blockhash + Bot ist der beste Kompromiss aus Fairness und UX.],
  detail: [Produktiv auf einer L2: VRF-Callback ersetzt Bot und Blockhash; das Ein-Popup-Erlebnis bleibt gleich.],
)

#qa(
  "Wie stellt ihr sicher, dass Pets einzigartig sind, und warum ändert sich dabei die Seltenheit nicht?",
  [Die Fellzeichnung kommt aus den Genen 8–15 (128 Zufallsbits) – Lage, Grösse, Farbe und Farbton variieren stufenlos. Die Seltenheit berechnet `look()` nur aus den Genen 0–7; die neuen Gene fliessen bewusst *nicht* hinein, sonst hätten bestehende Pets ihre Seltenheit gewechselt.],
  detail: [Ein Test prüft: gleiche Gene 0–7, andere Gene 8–15 → gleiche Seltenheit, anderes Bild. Harte Garantie (Hash-Register gegen Duplikate) wäre möglich, bräuchte aber einen `PetNFT`-Redeploy.],
)

#qa(
  "Warum tauscht ihr den Renderer aus, statt den PetNFT neu zu deployen? Und warum gibt es kein Level 100?",
  [`setRenderer()` ändert nur das Aussehen – DNA, Besitz, Stats und Inventar bleiben unberührt, kein Umzug nötig. So kamen Fell, neue Stufen und die neue Schildkröte live auf alle bestehenden Pets. `MAX_LEVEL = 50` steckt dagegen im `PetNFT` selbst; Level 100 hätte Redeploy + Migration bedeutet – das Risiko war uns die Funktion nicht wert.],
  detail: [Die Migration ist nach `closeMigration()` endgültig gesperrt, damit niemand nachträglich Pets „erfinden“ kann – auch wir nicht.],
)

#qa(
  "Warum ein zweiter Cosmetics-Contract plus Kleiderschrank statt einfach den PetNFT neu zu deployen?",
  [Ein Redeploy hätte alle Pets, Häuser, Items und Urkunden umziehen müssen; Gutscheine, Marktplatz-Angebote und NFT-Importe in MetaMask wären verloren gegangen. Der Kleiderschrank ist rein additiv: bestehende Contracts bleiben unverändert, neue Slots kommen über einen eigenen Contract dazu, den der austauschbare Renderer mitliest.],
  detail: [Preis: `fuse()`/`release()` kennen nur den ersten Cosmetics-Contract → die App holt Kleiderschrank-Teile vorher über die Rucksack-Wallet heraus. Gelernt: Limits und „einmal setzbare“ Adressen früh grosszügig planen.],
)

#qa(
  [Warum die XP-Kurve $50 dot L^(1.5)$, der Floor $C = 2000$ und die XP-basierte Fusion?],
  [Exponent 1,5 gibt schnellen Einstieg (Lv 5 in ~1 Woche) und hohen Langzeitwert. Floor `C = 2000` hält Neulinge im Spiel (Lv 20 vs. Lv 1: 75 % statt 87 % Siegchance). Die XP-basierte Fusion mit Diminishing Returns schloss einen per Simulation entdeckten Exploit (−11 % Burn bei Lv20+Lv5).],
)

== Physische Häuser (NFC), Android-App & Minispiele

#qa(
  "Wie sicher sind NFC-Sticker (NTAG213) und die Handy-App (Caretaker)?",
  [Ein NTAG213 ist statisch kopierbar – im MVP schützt die Owner-Bindung (`PetHouse`) + Chip-Rotation (`setTag`). Am Handy liegt *nie* die Haupt-Wallet: der `Caretaker` darf nur pflegen & ein-/ausziehen, läuft nach 30 Tagen ab und ist sofort widerrufbar (`revokeCaretaker`).],
  detail: [Produktiv: *NTAG 424 DNA* (dynamischer SUN/CMAC pro Scan) + *ERC-4337 Paymaster* für gasless Pflege ohne Test-ETH am Handy.],
)

#qa(
  "Sind Check-in-Service und Spiele-Server nicht zentralisierte Orakel?",
  [Ja – Smart Contracts können weder GPS prüfen noch 60-FPS-Spiele ausführen. Wir minimieren das Risiko durch *separate Keys* (nie Deploy-Key), *zustandslose Server* ohne GPS-Speicherung, *deterministisches Nachspielen* aller Eingaben und *harte On-Chain-Limits* (40 XP/Gutschein, 200 XP/Pet/Tag, Nonce).],
  detail: [Für Turniere > 32 Teilnehmer (~633k Gas on-chain) skaliert das Konzept über off-chain gesammelte Teilnehmer + *Merkle-Root* on-chain (`O(log N)` pro Claim).],
)

// =========================================================================
// 7. SPICKZETTEL FÜR DIE REVIEWER-ROLLE
// =========================================================================

= Spickzettel für eure Reviewer-Rolle (anderer Präsentationstag)

#callout(
  "Bewertungskriterien Reviewer-Rolle: (a) Maximal 3 Fragen · (b) Hoher Detailgrad · (c) Nächste Schritte",
  accent: c-accent,
  bg: c-warm,
)[
  Stellt *höchstens 3 präzise, technisch tiefgehende Fragen* (nie mehr als 3!) und schliesst mit *1–2 konkreten Vorschlägen für nächste Schritte* ab. Hört während der Präsentation gezielt auf Schwachstellen bei *Vertrauensannahmen, Sicherheit, Gas/Skalierung und Privacy*.
]

#v(2pt)

#tbl-style(
  (3.6cm, 1fr),
  ("Fokus-Kategorie", "Konkrete, tiefgehende Fragen (an das jeweilige Projekt anpassen)"),
  [*1. Orakel & Vertrauen*], [_„An welcher Stelle vertraut euer Smart Contract Daten von aussen (Server, API, Frontend)? Was passiert im Worst Case, wenn dieser Server kompromittiert wird oder falsche Daten liefert – und wie begrenzt der Contract den Schaden on-chain?“_],
  [*2. Sicherheit & Edge Cases*], [_„Habt ihr geprüft, was bei [Front-Running / Reentrancy / Replay-Attacken / Block-Timestamp-Manipulation / Admin-Key-Verlust] passiert? Wie stellt der Contract sicher, dass [konkrete Spiel-/Geschäftsregel] nicht umgangen wird?“_],
  [*3. Skalierung, Gas & Privacy*], [_„Wie skaliert eure On-Chain-Logik bei 1 000+ Einträgen (z. B. dynamische Array-Loops vs. Block-Gas-Limit)? Und landen eventuell personenbezogene oder vertrauliche Daten dauerhaft lesbar auf dem öffentlichen Ledger?“_],
)

#v(4pt)
*Baukasten für starke „Nächste Schritte“-Vorschläge (Kriterium c):*
- *UX / Onboarding:* Account Abstraction (ERC-4337 + Paymaster) für gasless UX oder eingeschränkte Session-/Caretaker-Keys statt MetaMask-Popup bei jeder Aktion.
- *Skalierung:* Off-Chain-Bündelung per *EIP-712-Signaturen* oder *Merkle-Proofs* (`O(N)` → `O(log N)`) bzw. Deployment auf einer günstigen L2 (Base, Arbitrum, Polygon).
- *Sicherheit & Dezentralisierung:* Pull-Payments statt Push, Timelock/Multisig für Admin-Rechte, Commit-Reveal oder Chainlink VRF für Zufall, m-of-n Signer statt Einzel-Orakel.
- *Datenschutz:* Rohdaten off-chain halten und nur Hashes/Commitments oder Grob-Zonen on-chain speichern (langfristig Zero-Knowledge-Proofs).

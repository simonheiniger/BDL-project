// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC6551Registry} from "./erc6551/IERC6551.sol";
import {PetAccount} from "./PetAccount.sol";
import {GameMath} from "./lib/GameMath.sol";
import {Pet} from "./lib/PetTypes.sol";

interface ITrophyMigrate {
    function migrate(address from, address to) external;
}

interface IWardrobe {
    function setWornFor(uint256 petId, uint8[3] calldata items3) external;
}

interface ICosmeticsView {
    function balanceOf(address account, uint256 id) external view returns (uint256);
    function items(uint256 id)
        external
        view
        returns (string memory name, uint128 price, uint64 maxSupply, uint64 minted, uint8 rarity, bool boxOnly, uint8 slot);
}

interface IPetHouse {
    function onMint(uint256 petId, uint256 houseId, address minter) external;
    function onPetLeft(uint256 petId) external;
    function scan(uint256 petId, address player, uint256 expiry, bytes calldata sig) external returns (uint256 moodBefore);
    function onHatch(uint256 petId) external;
    function zeroSince(uint256 petId) external view returns (uint64);
}

interface IPetRenderer {
    function tokenURI(uint256 id, Pet memory p, uint256 items, string[4] memory names) external view returns (string memory);
    function tierOf(uint256 dna) external pure returns (uint8);
}

/// @title PetNFT – das Tier selbst (ERC-721) inkl. Stats, XP-Loop und Fusion
/// @notice Jedes Pet bekommt beim Mint eine eigene ERC-6551 Wallet (PetAccount).
/// @dev Stats liegen hier (nicht im TBA): Die Spiellogik braucht eine autoritative Quelle,
///      und da sie an der tokenId haengen, wechseln sie beim Verkauf trotzdem automatisch mit.
contract PetNFT is ERC721, Ownable, ReentrancyGuard {
    /// Reihenfolge = Stat-Index (STR, AGI, INT, VIT)
    enum Action {
        Train,
        Play,
        Puzzle,
        Feed
    }

    uint256 public constant XP_PER_ACTION = 20;
    uint256 public constant MAX_ITEM_ID = 32; // Cosmetics-IDs 1..32 (fuer Inventar-Migration)
    uint256 public constant GENE_SLOTS = 8; // Anzahl 16-Bit-Gene in der DNA (siehe PetRenderer)
    uint256 public constant MUTATION_RATE = 16; // 1/16 Chance pro Gen, bei Fusion neu zu wuerfeln

    IERC6551Registry public immutable registry;
    address public immutable accountImpl;
    uint256 public immutable mintPrice;
    /// @notice Cooldown bei Max-Level in Sekunden; bei Level 1 gilt MIN_COOLDOWN, dazwischen linear. 0 = kein Cooldown (Tests).
    uint256 public immutable cooldown;
    /// @notice Wie oft jede einzelne Pflegeaktion pro Tag erlaubt ist (Produktion: 1).
    uint256 public immutable maxActionsPerDay;
    uint256 public constant MIN_COOLDOWN = 5;
    /// @notice Mit Pflegeprodukt gilt nur noch 1/PRODUCT_SPEEDUP des Cooldowns.
    uint256 public constant PRODUCT_SPEEDUP = 4;

    /// @notice Gebuehr pro Pflegeaktion (wird mit `interact` mitgeschickt, bleibt im Contract)
    uint256 public careFee = 0.000002 ether;
    /// @notice Preis pro Pflegeprodukt
    uint256 public productPrice = 0.00001 ether;
    /// @notice Pflegeprodukte pro Besitzer: eines verkuerzt den Cooldown einer Pflege auf 1/PRODUCT_SPEEDUP
    mapping(address => uint256) public careProducts;
    /// @dev Pflegen pro Aktion im laufenden Tagesfenster (Fenster = Pet.dayStart)
    mapping(uint256 => uint16[4]) private _doneToday;

    address public cosmetics;
    address public trophy;
    /// @notice Bild/Metadaten-Generator. Austauschbar (Kunst kann sich weiterentwickeln, Spielwerte nicht).
    IPetRenderer public renderer;
    /// @notice Haeuser (physische NFC-Haeuser). Pets entstehen nur in freien Plaetzen und werden nur nach Scan gepflegt.
    IPetHouse public houses;
    /// @notice Minispiele (PetGames): darf XP aus eingeloesten Spiel-Gutscheinen gutschreiben.
    address public games;
    /// @notice Weitere berechtigte Spiel-/Progression-Contracts (z.B. PetProgression), vom Owner jederzeit anpassbar.
    mapping(address => bool) public gameContracts;
    address public wardrobe;

    /// @notice Maximal erreichbares Level (vom Owner spaeter ohne Migration anpassbar, Standard: 50)
    uint16 public maxLevel = uint16(GameMath.MAX_LEVEL);

    /// @notice Laengste Laufzeit einer Caretaker-Berechtigung
    uint256 public constant MAX_CARETAKER_TTL = 90 days;
    /// @notice owner -> caretaker -> Ablaufzeit. Der Caretaker (z.B. Handy-App-Schluessel) darf NUR `interact` aufrufen.
    ///         An den Besitzer gebunden: nach einem Verkauf hat der Caretaker beim neuen Besitzer keine Rechte.
    mapping(address => mapping(address => uint64)) public caretakerUntil;
    /// @dev Je freigegebene Handys eines Besitzers (auch widerrufene) -> auffindbar ohne Event-Suche
    mapping(address => address[]) private _caretakers;

    uint256 private _nextId = 1;
    mapping(uint256 => Pet) private _pets;

    /// @notice Umzug vom alten Contract abgeschlossen -> import* gesperrt (einmalig, nicht umkehrbar)
    bool public migrationClosed;

    /// @notice Ungeschluepfte Eier: petId -> Block des Kaufs (Commit). 0 = bereits geschluepft.
    mapping(uint256 => uint64) public eggBlock;

    /// @dev Hungern: bis zu welchem Zeitpunkt verlorene Level schon festgeschrieben sind
    mapping(uint256 => uint64) private _starveMark;

    event Minted(address indexed owner, uint256 indexed petId, address account);
    event Hatched(uint256 indexed petId, uint8 tier, uint256 dna);
    event HatchRearmed(uint256 indexed petId, uint64 blockNumber);
    event Interacted(uint256 indexed petId, Action action, uint256 level, uint256 xp);
    event GameXp(uint256 indexed petId, uint256 amount, uint256 level, uint256 xp);
    event LevelUp(uint256 indexed petId, uint256 newLevel, uint8 focusStat);
    event Released(uint256 indexed petId, address indexed owner);
    event Fused(uint256 indexed keepId, uint256 indexed burnId, uint256 newLevel, uint8 fusionCount);
    event Equipped(uint256 indexed petId, uint8 slot, uint8 itemId);
    event RendererChanged(address renderer);
    event CaretakerSet(address indexed owner, address indexed caretaker, uint64 until);
    event ProductsBought(address indexed buyer, uint256 amount);
    event ProductUsed(address indexed owner, uint256 indexed petId);
    event FeesChanged(uint256 careFee, uint256 productPrice);
    event Starved(uint256 indexed petId, uint256 levelsLost, uint256 newLevel);
    event Died(uint256 indexed petId);
    event Revived(uint256 indexed petId, address indexed owner);
    event RevivePriceChanged(uint256 price);
    event MaxLevelChanged(uint16 newMaxLevel);
    event GameContractSet(address indexed gameContract, bool allowed);

    error WrongPayment();
    error NotPetOwner();
    error Cooldown();
    error DailyLimit();
    error MaxLevel();
    error FusionNotAllowed();
    error SelfOwnership();
    error AlreadyConfigured();
    error ItemNotOwned();
    error HousesNotSet();
    error NotGames();
    error InvalidCaretaker();
    error InvalidExpiry();
    error FundingFailed();
    error NotHatched();
    error AlreadyHatched();
    error TooEarly();
    error MigrationClosed();
    error PetDead();
    error NotDead();
    error InvalidMaxLevel();

    constructor(
        IERC6551Registry registry_,
        address accountImpl_,
        uint256 mintPrice_,
        uint256 cooldown_,
        uint256 maxActionsPerDay_
    ) ERC721("BDL Pet", "BPET") Ownable(msg.sender) {
        registry = registry_;
        accountImpl = accountImpl_;
        mintPrice = mintPrice_;
        cooldown = cooldown_;
        maxActionsPerDay = maxActionsPerDay_;
    }

    /// @notice Einmalig nach Deploy: Cosmetics- und Trophy-Contract verknuepfen.
    function setGameContracts(address cosmetics_, address trophy_) external onlyOwner {
        if (cosmetics != address(0)) revert AlreadyConfigured();
        cosmetics = cosmetics_;
        trophy = trophy_;
    }

    /// @notice Einmalig nach Deploy: Haus-Contract verknuepfen.
    /// @notice Einmalig nach Deploy: Minispiel-Contract verknuepfen.
    function setGames(address games_) external onlyOwner {
        if (games != address(0)) revert AlreadyConfigured();
        games = games_;
        gameContracts[games_] = true;
    }

    /// @notice Spiel-/Progression-Contracts (z.B. PetProgression) fuer gameXp freischalten oder sperren.
    function setGameContract(address gameContract, bool allowed) external onlyOwner {
        gameContracts[gameContract] = allowed;
        emit GameContractSet(gameContract, allowed);
    }

    function setHouses(address houses_) external onlyOwner {
        if (address(houses) != address(0)) revert AlreadyConfigured();
        houses = IPetHouse(houses_);
    }

    function setWardrobe(address wardrobe_) external onlyOwner {
        if (wardrobe != address(0)) revert AlreadyConfigured();
        wardrobe = wardrobe_;
    }

    /// @dev Trust-Trade-off: Owner kann das Aussehen aendern, aber nie Stats, Level oder Besitz.
    function setRenderer(IPetRenderer renderer_) external onlyOwner {
        renderer = renderer_;
        emit RendererChanged(address(renderer_));
    }

    /// @notice Maximal erreichbares Pet-Level anpassen (2..500), ohne bestehende Pets zu migrieren.
    function setMaxLevel(uint16 newMaxLevel) external onlyOwner {
        if (newMaxLevel < 2 || newMaxLevel > 500) revert InvalidMaxLevel();
        maxLevel = newMaxLevel;
        emit MaxLevelChanged(newMaxLevel);
    }

    // ------------------------------------------------------------------ Mint

    /// @notice Ei kaufen (Commit). Das Pet existiert sofort als NFT inkl. Wallet und Hausplatz,
    ///         Aussehen, Seltenheit und Stats entstehen aber erst beim Ausbruethen (`hatch`).
    /// @param houseId Haus des Minters mit freiem Platz: das Pet zieht direkt ein. Ohne freien Platz kein Mint
    ///        -> die Zahl der Pets ist durch die Zahl real gedruckter Haeuser begrenzt.
    /// @notice Ei kaufen (Commit) fuer `to` (erlaubt auch freigegebenen Handy-Caretakern).
    function mintFor(address to, uint256 houseId) external payable returns (uint256 petId) {
        if (to != msg.sender && !isCaretaker(to, msg.sender)) revert NotPetOwner();
        return _mintTo(to, houseId);
    }

    function mint(uint256 houseId) external payable returns (uint256 petId) {
        return _mintTo(msg.sender, houseId);
    }

    function _mintTo(address to, uint256 houseId) internal returns (uint256 petId) {
        if (msg.value != mintPrice) revert WrongPayment();
        if (address(houses) == address(0)) revert HousesNotSet();
        petId = _nextId++;

        Pet storage p = _pets[petId];
        p.level = 1;
        p.generation = 1;
        eggBlock[petId] = uint64(block.number);

        _safeMint(to, petId);
        houses.onMint(petId, houseId, to);
        address acc = registry.createAccount(accountImpl, bytes32(0), block.chainid, address(this), petId);
        emit Minted(to, petId, acc);
    }

    /// @notice Chancen beim Ausbruethen in Basispunkten (Summe 10000): Common, Rare, Epic, Legendary
    function hatchOdds() public pure returns (uint16[4] memory) {
        return [uint16(5500), 2800, 1300, 400];
    }

    /// @notice Ei ausbruethen (Reveal): Seltenheit nach hatchOdds(), dann Stats + DNA passend zur Seltenheit.
    /// @dev Zufall = Hash des Kauf-Blocks. Der war beim Absenden des Kaufs unbekannt -> nicht vorhersagbar,
    ///      und weil das Ergebnis schon feststeht, bringt "nicht ausbruethen" nichts. Jeder darf ausbruethen.
    ///      Nach > 256 Bloecken ist blockhash() 0 -> neu scharf stellen (aktueller Block), nochmal ausbruethen.
    function hatch(uint256 petId) external {
        _requireOwned(petId);
        uint256 commit = eggBlock[petId];
        if (commit == 0) revert AlreadyHatched();
        if (block.number <= commit) revert TooEarly();
        bytes32 bh = blockhash(commit);
        if (bh == bytes32(0)) {
            eggBlock[petId] = uint64(block.number);
            emit HatchRearmed(petId, uint64(block.number));
            return;
        }
        delete eggBlock[petId];
        houses.onHatch(petId); // startet satt: die Zeit als Ei zaehlt nicht zum Hungern

        uint256 rand = uint256(keccak256(abi.encode(bh, petId, address(this))));
        uint256 roll = rand % 10_000;
        uint8 tier;
        uint16[4] memory odds = hatchOdds();
        uint256 acc = odds[0];
        while (tier < 3 && roll >= acc) acc += odds[++tier];

        Pet storage p = _pets[petId];
        for (uint256 i = 0; i < 4; ++i) {
            p.stats[i] = uint16(5 + (rand >> (64 + i * 16)) % 11);
        }
        p.dna = _dnaForTier(rand, tier);
        emit Hatched(petId, tier, p.dna);
    }

    /// @dev Farb-Gen legt die Grund-Seltenheit fest (Gold allein = Legendary), die restlichen Gene werden
    ///      gewuerfelt, bis der Renderer genau diese Seltenheit ergibt. Fallback: neutrale Traits.
    function _dnaForTier(uint256 rand, uint8 tier) internal view returns (uint256 dna) {
        // Farb-Gen (Slot 0, Wert % 100): 0..79 gewoehnlich, 80..91 selten, 92..97 Galaxie, 98..99 Gold
        uint256 lo = tier == 3 ? 98 : tier == 2 ? 92 : tier == 1 ? 80 : 0;
        uint256 span = tier == 3 ? 2 : tier == 2 ? 6 : tier == 1 ? 12 : 80;
        for (uint256 i = 0; i < 24; ++i) {
            dna = _purebred(uint256(keccak256(abi.encode(rand, i))), lo + (rand >> 200) % span);
            if (renderer.tierOf(dna) == tier) return dna;
        }
        // Katze, Kulleraugen, kein Muster -> keine Zusatzpunkte, Seltenheit allein aus der Farbe
        uint256 neutral = (uint256(0xffff) << 16) | (uint256(0xffff) << 48) | (uint256(0xffff) << 80);
        return _purebred(dna & ~neutral, lo + (rand >> 200) % span);
    }

    /// @dev Reinrassig: Ohren- (Slot 2) und Schwanz-Gen (Slot 7) = Spezies-Gen (Slot 1). Mischlinge nur per Fusion.
    function _purebred(uint256 dna, uint256 colorGene) internal pure returns (uint256) {
        uint256 sp = (dna >> 16) & 0xffff;
        dna &= ~(uint256(0xffff) | (uint256(0xffff) << 32) | (uint256(0xffff) << 112));
        return dna | colorGene | (sp << 32) | (sp << 112);
    }

    // ------------------------------------------------------------------ Umzug (einmalig nach Neu-Deploy)

    /// @notice Pet aus dem alten Contract uebernehmen: gleiche Nummer, gleicher Besitzer, gleiche Werte.
    ///         Nur Owner und nur bis `closeMigration` -> danach kann niemand mehr Pets "erfinden".
    function importPet(address to, uint256 petId, Pet calldata p) external onlyOwner {
        if (migrationClosed) revert MigrationClosed();
        _pets[petId] = p;
        if (petId >= _nextId) _nextId = petId + 1;
        _mint(to, petId);
        address acc = registry.createAccount(accountImpl, bytes32(0), block.chainid, address(this), petId);
        emit Minted(to, petId, acc);
    }

    /// @notice Handy-Freigabe (Caretaker) uebernehmen, damit gekoppelte Handys weiter pflegen koennen
    function importCaretaker(address owner_, address caretaker, uint64 until) external onlyOwner {
        if (migrationClosed) revert MigrationClosed();
        _setCaretaker(owner_, caretaker, until);
        emit CaretakerSet(owner_, caretaker, until);
    }

    function closeMigration() external onlyOwner {
        migrationClosed = true;
    }

    function accountOf(uint256 petId) public view returns (address) {
        return registry.account(accountImpl, bytes32(0), block.chainid, address(this), petId);
    }

    /// @notice Aktueller Zustand inkl. Hungern (Level/Stats schon abgezogen). level == 0 -> verhungert.
    function getPet(uint256 petId) external view returns (Pet memory) {
        _requireOwned(petId);
        (uint256 lost,) = _starve(petId);
        return _shrink(_pets[petId], lost);
    }

    function exists(uint256 petId) external view returns (bool) {
        return _ownerOf(petId) != address(0);
    }

    function totalMinted() external view returns (uint256) {
        return _nextId - 1;
    }

    // ------------------------------------------------------------------ Hungern

    /// @notice Hungern: Steht die Zufriedenheit (PetHouse) auf 0, verliert das Pet pro vollem Tag ein Level
    ///         (alle Stats -1). Ist es auf Level 1 und hungert nochmals einen Tag, verhungert es (level 0).
    ///         Jede Pflege (NFC-Scan) hebt die Zufriedenheit und stoppt das Hungern.
    /// @return lost Level, die seit dem letzten Festschreiben verloren gingen
    /// @return dead verhungert
    /// @return nextLossAt Zeitpunkt des naechsten Level-Verlusts (0 = hungert nicht / tot)
    function starvation(uint256 petId) external view returns (uint256 lost, bool dead, uint64 nextLossAt) {
        uint64 from;
        (lost, from) = _starve(petId);
        uint256 level = _pets[petId].level;
        dead = eggBlock[petId] == 0 && (level == 0 || lost >= level);
        if (!dead && from != 0) nextLossAt = from + uint64((lost + 1) * 1 days);
    }

    /// @dev Volle Hungertage seit dem letzten Festschreiben und deren Startzeitpunkt (0 = hungert nicht).
    ///      Lazy: niemand muss eine Transaktion schicken, Views rechnen den Stand aus der Zeit.
    function _starve(uint256 petId) internal view returns (uint256 lost, uint64 from) {
        if (eggBlock[petId] != 0 || _pets[petId].level == 0 || address(houses) == address(0)) return (0, 0);
        uint64 zero = houses.zeroSince(petId);
        if (zero == 0) return (0, 0);
        from = zero > _starveMark[petId] ? zero : _starveMark[petId];
        lost = (block.timestamp - from) / 1 days;
    }

    /// @dev `lost` Level abziehen (Stats je -1, min. 1). Reicht das Level nicht -> level 0 = verhungert.
    function _shrink(Pet memory p, uint256 lost) internal pure returns (Pet memory) {
        if (lost == 0) return p;
        p.level = lost >= p.level ? 0 : uint16(p.level - lost);
        p.xp = 0;
        for (uint256 i = 0; i < 4; ++i) {
            p.stats[i] = p.stats[i] > lost + 1 ? uint16(p.stats[i] - lost) : 1;
        }
        return p;
    }

    /// @dev Hungern festschreiben (vor jeder Aktion, die Level/Stats nutzt oder die Zufriedenheit aendert).
    function _settle(uint256 petId) internal {
        (uint256 lost, uint64 from) = _starve(petId);
        if (lost == 0) return;
        Pet memory p = _shrink(_pets[petId], lost);
        _pets[petId] = p;
        _starveMark[petId] = from + uint64(lost * 1 days);
        if (p.level == 0) emit Died(petId);
        else emit Starved(petId, lost, p.level);
    }

    /// @dev Festschreiben + verhungerte Pets sperren
    function _requireAlive(uint256 petId) internal {
        _settle(petId);
        if (_pets[petId].level == 0) revert PetDead();
    }

    // ------------------------------------------------------------------ Caretaker (Handy-App)

    /// @notice Einen Schluessel (z.B. aus der Handy-App) bis `until` zum Pflegen aller eigenen Pets berechtigen.
    ///         Er darf nur `interact` aufrufen – nie uebertragen, verkaufen, fusionieren oder Items bewegen.
    ///         Gesendetes ETH geht direkt an den Caretaker (Gas fuer die Pflege-Transaktionen).
    function authorizeCaretaker(address caretaker, uint64 until) external payable {
        if (caretaker == address(0) || caretaker == msg.sender) revert InvalidCaretaker();
        if (until <= block.timestamp || until > block.timestamp + MAX_CARETAKER_TTL) revert InvalidExpiry();
        _setCaretaker(msg.sender, caretaker, until);
        emit CaretakerSet(msg.sender, caretaker, until);
        if (msg.value > 0) {
            (bool ok, ) = payable(caretaker).call{value: msg.value}("");
            if (!ok) revert FundingFailed();
        }
    }

    function revokeCaretaker(address caretaker) external {
        delete caretakerUntil[msg.sender][caretaker];
        emit CaretakerSet(msg.sender, caretaker, 0);
    }

    function _setCaretaker(address owner_, address caretaker, uint64 until) private {
        if (caretakerUntil[owner_][caretaker] == 0) _caretakers[owner_].push(caretaker);
        caretakerUntil[owner_][caretaker] = until;
    }

    /// @notice Alle je freigegebenen Handys (Duplikate moeglich); gueltig ist, was `caretakerUntil` sagt
    function caretakersOf(address owner_) external view returns (address[] memory) {
        return _caretakers[owner_];
    }

    function isCaretaker(address owner_, address who) public view returns (bool) {
        return caretakerUntil[owner_][who] > block.timestamp;
    }

    // ------------------------------------------------------------------ Pflege-Loop

    /// @notice Cooldown nach einer Pflege: 5 s bei Level 1, linear bis `cooldown` bei Max-Level.
    function cooldownFor(uint256 level) public view returns (uint256) {
        if (cooldown == 0) return 0;
        uint256 max = cooldown > MIN_COOLDOWN ? cooldown : MIN_COOLDOWN;
        uint256 cap = maxLevel > 1 ? maxLevel : 2;
        uint256 l = level < 1 ? 1 : (level > cap ? cap : level);
        return MIN_COOLDOWN + (max - MIN_COOLDOWN) * (l - 1) / (cap - 1);
    }

    /// @notice Pflegeprodukte kaufen: jedes verkuerzt den Cooldown einer Pflege (wird automatisch verbraucht, wenn es hilft).
    function buyProducts(uint256 amount) external payable {
        if (amount == 0 || msg.value != productPrice * amount) revert WrongPayment();
        careProducts[msg.sender] += amount;
        emit ProductsBought(msg.sender, amount);
    }

    /// @notice Pflegeprodukte fuer `to` kaufen (erlaubt auch freigegebenen Handy-Caretakern).
    function buyProductsFor(address to, uint256 amount) external payable {
        if (to != msg.sender && !isCaretaker(to, msg.sender)) revert NotPetOwner();
        if (amount == 0 || msg.value != productPrice * amount) revert WrongPayment();
        careProducts[to] += amount;
        emit ProductsBought(to, amount);
    }

    function setFees(uint256 careFee_, uint256 productPrice_) external onlyOwner {
        careFee = careFee_;
        productPrice = productPrice_;
        emit FeesChanged(careFee_, productPrice_);
    }

    /// @notice Anzahl Pflegen pro Aktion im laufenden Tagesfenster
    function doneToday(uint256 petId) external view returns (uint16[4] memory d) {
        Pet storage p = _pets[petId];
        if (block.timestamp < p.dayStart + 1 days) d = _doneToday[petId];
    }

    /// @notice Pflegen: +20 XP (skaliert mit Zufriedenheit), zaehlt fuer den Fokus-Stat des naechsten Level-Ups.
    ///         Kostet `careFee`. Jede Aktion nur `maxActionsPerDay` mal pro Tag, dazwischen levelabhaengiger Cooldown.
    /// @param expiry/sig Scan-Beweis: Signatur des NFC-Chips vom Haus, in dem das Pet wohnt (siehe PetHouse.scan)
    function interact(uint256 petId, Action action, uint256 expiry, bytes calldata sig) external payable {
        address petOwner = ownerOf(petId);
        if (petOwner != msg.sender && !isCaretaker(petOwner, msg.sender)) revert NotPetOwner();
        if (msg.value != careFee) revert WrongPayment();
        if (eggBlock[petId] != 0) revert NotHatched();
        _requireAlive(petId); // vor dem Scan: verlorene Hungertage zaehlen, bevor die Pflege das Hungern stoppt
        Pet storage p = _pets[petId];
        // Max-Level: keine XP mehr, aber Pflege bleibt moeglich (sonst wuerde es zwangslaeufig verhungern)

        uint256 cd = cooldownFor(p.level);
        if (block.timestamp < p.lastAction + cd) {
            // Pflegeprodukt: verkuerzter Cooldown, Verbrauch nur wenn es wirklich hilft
            if (careProducts[petOwner] == 0 || block.timestamp < p.lastAction + cd / PRODUCT_SPEEDUP) revert Cooldown();
            careProducts[petOwner]--;
            emit ProductUsed(petOwner, petId);
        }

        if (block.timestamp >= p.dayStart + 1 days) {
            p.dayStart = uint64(block.timestamp);
            p.actionsToday = 0;
            delete _doneToday[petId];
        }
        if (_doneToday[petId][uint8(action)] >= maxActionsPerDay) revert DailyLimit();
        _doneToday[petId][uint8(action)]++;

        // NFC-Scan zwingend. Zufriedenheit (vor dieser Pflege) skaliert den XP-Ertrag: <50 -> 50..100 %, sonst 100 %.
        // Bessere Haeuser geben nie mehr als 100 %, sie halten nur laenger zufrieden (kein Pay-to-Win).
        uint256 mood = houses.scan(petId, petOwner, expiry, sig);
        uint256 gain = XP_PER_ACTION * (mood >= 50 ? 100 : 50 + mood) / 100;

        p.actionsToday++;
        p.lastAction = uint64(block.timestamp);
        p.focus[uint8(action)]++;

        _addXp(petId, p, gain);
        emit Interacted(petId, action, p.level, p.xp);
    }

    /// @dev XP gutschreiben + Level-Ups (gemeinsam fuer Pflege und Minispiele)
    function _addXp(uint256 petId, Pet storage p, uint256 gain) internal {
        uint256 cap = maxLevel;
        uint256 xp = p.xp + gain;
        uint256 level = p.level;
        while (level < cap && xp >= GameMath.xpToNext(level)) {
            xp -= GameMath.xpToNext(level);
            level++;
            _levelUp(petId, p, level);
        }
        p.level = uint16(level);
        p.xp = uint32(level >= cap ? 0 : xp);
    }

    /// @notice XP aus Minispielen (nur PetGames, nach Pruefung von Signatur, Einmaligkeit und Tageslimit).
    /// @param focusStat Stat, auf den das Spiel einzahlt (Memory/Quiz -> INT, Rennen -> AGI)
    function gameXp(uint256 petId, uint256 amount, uint8 focusStat) external {
        if (msg.sender != games && !gameContracts[msg.sender]) revert NotGames();
        _requireOwned(petId);
        if (eggBlock[petId] != 0) revert NotHatched();
        _requireAlive(petId);
        Pet storage p = _pets[petId];
        if (p.level >= maxLevel || amount == 0) return;
        p.focus[focusStat]++;
        _addXp(petId, p, amount);
        emit GameXp(petId, amount, p.level, p.xp);
    }

    /// @dev Alle Stats +1, Fokus-Stat (meistgenutzte Aktion) zusaetzlich +2.
    function _levelUp(uint256 petId, Pet storage p, uint256 newLevel) internal {
        uint8 best;
        for (uint8 i = 1; i < 4; ++i) {
            if (p.focus[i] > p.focus[best]) best = i;
        }
        for (uint256 i = 0; i < 4; ++i) {
            uint256 add = i == best ? 3 : 1;
            p.stats[i] = uint16(_min(p.stats[i] + add, GameMath.STAT_CAP));
            p.focus[i] = 0;
        }
        emit LevelUp(petId, newLevel, best);
    }

    // ------------------------------------------------------------------ Cosmetics anziehen

    /// @notice Cosmetic sichtbar am Pet tragen (on-chain -> erscheint im NFT-Bild auf jedem Marktplatz).
    ///         Jedes Item sitzt in einem Slot (Kopf, Gesicht, Hals, Ruecken); pro Slot eins, alle vier gleichzeitig.
    /// @dev Item muss in der Pet-Wallet liegen. Wird es spaeter entfernt, verschwindet es aus dem Bild
    ///      (tokenURI prueft den Bestand live). Ein anderes Item im selben Slot wird ersetzt.
    function _isOwnerOrCaretaker(address petOwner) internal view returns (bool) {
        return petOwner == msg.sender || isCaretaker(petOwner, msg.sender);
    }

    /// @notice Freigabe fuer Marketplace etc. (erlaubt auch freigegebenen Handy-Caretakern).
    function approveFor(address to, uint256 petId) external {
        address petOwner = ownerOf(petId);
        if (!_isOwnerOrCaretaker(petOwner)) revert NotPetOwner();
        _approve(to, petId, petOwner, true);
    }

    function equip(uint256 petId, uint8 itemId) external {
        if (!_isOwnerOrCaretaker(ownerOf(petId))) revert NotPetOwner();
        if (eggBlock[petId] != 0) revert NotHatched();
        _requireAlive(petId);
        if (ICosmeticsView(cosmetics).balanceOf(accountOf(petId), itemId) == 0) revert ItemNotOwned();
        (,,,,,, uint8 slot) = ICosmeticsView(cosmetics).items(itemId);
        _setSlot(petId, slot, itemId);
    }

    /// @notice Slot leeren (0 Kopf, 1 Gesicht, 2 Hals, 3 Ruecken)
    function unequip(uint256 petId, uint8 slot) external {
        if (!_isOwnerOrCaretaker(ownerOf(petId))) revert NotPetOwner();
        _setSlot(petId, slot & 3, 0);
    }

    /// @notice Alle 7 Outfit-Slots (4x PetNFT + 3x Wardrobe) in einer einzigen Transaktion setzen
    function setOutfit(uint256 petId, uint8[4] calldata items4, uint8[3] calldata items3) external {
        if (!_isOwnerOrCaretaker(ownerOf(petId))) revert NotPetOwner();
        if (eggBlock[petId] != 0) revert NotHatched();
        _requireAlive(petId);
        address acc = accountOf(petId);
        for (uint256 s = 0; s < 4; ++s) {
            uint8 itemId = items4[s];
            if (itemId != 0) {
                if (ICosmeticsView(cosmetics).balanceOf(acc, itemId) == 0) revert ItemNotOwned();
                (,,,,,, uint8 slot) = ICosmeticsView(cosmetics).items(itemId);
                if (slot != s) revert ItemNotOwned();
            }
            _setSlot(petId, uint8(s), itemId);
        }
        if (wardrobe != address(0)) {
            IWardrobe(wardrobe).setWornFor(petId, items3);
        }
    }

    function _setSlot(uint256 petId, uint8 slot, uint8 itemId) internal {
        uint32 shift = uint32(slot) * 8;
        Pet storage p = _pets[petId];
        p.equipped = (p.equipped & ~(uint32(0xff) << shift)) | (uint32(itemId) << shift);
        emit Equipped(petId, slot, itemId);
    }

    // ------------------------------------------------------------------ Fusion 2 -> 1

    /// @notice Verschmilzt `burnId` in `keepId`. Inventar und Trophaeen wandern ins TBA von keepId.
    /// @dev Reihenfolge wichtig: ERST migrieren, DANN burnen. Nach dem Burn hat das TBA von burnId
    ///      keinen Owner mehr -> alles was dann noch drin liegt, waere fuer immer gesperrt.
    function fuse(uint256 keepId, uint256 burnId) external nonReentrant {
        if (keepId == burnId) revert FusionNotAllowed();
        address keepOwner = ownerOf(keepId);
        if (keepOwner != ownerOf(burnId) || !_isOwnerOrCaretaker(keepOwner)) revert NotPetOwner();
        if (eggBlock[keepId] != 0 || eggBlock[burnId] != 0) revert NotHatched();
        _requireAlive(keepId);
        _requireAlive(burnId);
        Pet storage k = _pets[keepId];
        Pet storage b = _pets[burnId];
        if (k.level < GameMath.FUSION_MIN_LEVEL || b.level < GameMath.FUSION_MIN_LEVEL) revert FusionNotAllowed();

        // 1) Inventar-Migration (ERC-6551)
        address keepAcc = accountOf(keepId);
        address burnAcc = accountOf(burnId);
        PetAccount(payable(burnAcc)).sweepTo(keepAcc, cosmetics, MAX_ITEM_ID);
        ITrophyMigrate(trophy).migrate(burnAcc, keepAcc);

        // 2) Vererbung (fusionCount = max beider -> kein "Waschen" ueber frische Pets)
        uint256 fc = k.fusionCount > b.fusionCount ? k.fusionCount : b.fusionCount;
        k.stats = GameMath.fuseStats(k.stats, b.stats, fc);
        (uint256 lvl, uint256 rem) =
            GameMath.fuseXp(GameMath.totalXp(k.level, k.xp), GameMath.totalXp(b.level, b.xp), maxLevel);
        k.level = uint16(lvl);
        k.xp = uint32(rem);
        k.fusionCount = uint8(fc + 1);
        k.generation = (k.generation > b.generation ? k.generation : b.generation) + 1;
        k.focus = [uint8(0), 0, 0, 0];
        k.dna = _mixDna(k.dna, b.dna, keepId, burnId);

        // 3) Burn = Token-Sink
        delete _pets[burnId];
        _burn(burnId);

        emit Fused(keepId, burnId, k.level, k.fusionCount);
    }

    // ------------------------------------------------------------------ Wiederbeleben

    /// @notice Preis fuers Wiederbeleben eines verhungerten Pets (bleibt im Contract, Owner kann abheben)
    uint256 public revivePrice = 0.0005 ether;

    /// @notice Verhungertes Pet zurueckholen: es wacht als Baby (Level 2) mit voller Zufriedenheit auf, die
    ///         Stats bleiben wie beim Tod, die Hunger-Uhr beginnt neu. Nur der Besitzer, nur gegen `revivePrice`.
    function revive(uint256 petId) external payable nonReentrant {
        address petOwner = ownerOf(petId);
        if (!_isOwnerOrCaretaker(petOwner)) revert NotPetOwner();
        _settle(petId);
        Pet storage p = _pets[petId];
        if (p.level != 0) revert NotDead();
        if (msg.value != revivePrice) revert WrongPayment();
        p.level = 2; // Level 1 zeigt der Renderer noch als Ei
        p.xp = 0;
        _starveMark[petId] = uint64(block.timestamp);
        if (address(houses) != address(0)) houses.onHatch(petId);
        emit Revived(petId, petOwner);
    }

    function setRevivePrice(uint256 price) external onlyOwner {
        revivePrice = price;
        emit RevivePriceChanged(price);
    }

    // ------------------------------------------------------------------ Freilassen

    /// @notice Pet endgueltig freilassen (Burn). Der Hausplatz wird frei; Accessoires und ETH aus dem Rucksack
    ///         gehen vorher an den Besitzer. Urkunden sind Soulbound und bleiben im (dann herrenlosen) Rucksack.
    ///         Verhungerte Pets: Strafe fuers Vernachlaessigen -> der Rucksack verfaellt (bleibt herrenlos zurueck).
    function release(uint256 petId) external nonReentrant {
        address petOwner = ownerOf(petId);
        if (!_isOwnerOrCaretaker(petOwner)) revert NotPetOwner();
        _settle(petId);
        bool dead = eggBlock[petId] == 0 && _pets[petId].level == 0;
        if (!dead) PetAccount(payable(accountOf(petId))).sweepTo(petOwner, cosmetics, MAX_ITEM_ID);
        delete _pets[petId];
        delete eggBlock[petId];
        _burn(petId); // _update -> houses.onPetLeft: Platz frei
        emit Released(petId, petOwner);
    }

    // ------------------------------------------------------------------ Admin

    function withdraw(address payable to) external onlyOwner {
        (bool ok,) = to.call{value: address(this).balance}("");
        require(ok, "withdraw failed");
    }

    // ------------------------------------------------------------------ Transfer-Guard

    /// @dev Pet darf nicht in seine eigene Wallet transferiert werden: Owner(TBA) = TBA -> Zyklus,
    ///      niemand koennte je wieder signieren -> Pet + Inventar fuer immer gesperrt.
    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        if (to != address(0) && to == accountOf(tokenId)) revert SelfOwnership();
        // Verhungerte Pets bleiben als Grabstein beim Besitzer: kein Verkauf/Transfer, nur Freilassen (Burn)
        if (to != address(0) && _ownerOf(tokenId) != address(0)) {
            (uint256 lost,) = _starve(tokenId);
            uint256 level = _pets[tokenId].level;
            if (eggBlock[tokenId] == 0 && (level == 0 || lost >= level)) revert PetDead();
        }
        // Verkauf, Transfer oder Burn: Pet verlaesst sein Haus (Platz frei, Kaeufer muss in ein eigenes Haus ziehen)
        if (_ownerOf(tokenId) != address(0)) houses.onPetLeft(tokenId);
        return super._update(to, tokenId, auth);
    }

    // ------------------------------------------------------------------ Genetik

    /// @notice Gen-Vererbung: jedes Gen kommt zufaellig von einem Elternteil, mit 1/16 Mutationschance.
    /// @dev Zufall aus prevrandao/blockhash: beeinflussbar, aber nur fuers Aussehen relevant (nicht fuer Stats).
    function _mixDna(uint256 a, uint256 b, uint256 keepId, uint256 burnId) internal view returns (uint256 child) {
        uint256 r = uint256(keccak256(abi.encode(a, b, keepId, burnId, block.prevrandao, blockhash(block.number - 1))));
        uint256 fresh = uint256(keccak256(abi.encode(r, "mutation")));
        child = a;
        for (uint256 i = 0; i < GENE_SLOTS; ++i) {
            uint256 mask = uint256(0xffff) << (16 * i);
            uint256 pickB = (r >> i) & 1;
            uint256 mutate = (r >> (32 + 4 * i)) % MUTATION_RATE == 0 ? 1 : 0;
            uint256 src = mutate == 1 ? fresh : pickB == 1 ? b : a;
            child = (child & ~mask) | (src & mask);
        }
    }

    // ------------------------------------------------------------------ Metadaten (on-chain)

    function tokenURI(uint256 petId) public view override returns (string memory) {
        _requireOwned(petId);
        (uint256 lost,) = _starve(petId);
        Pet memory p = _shrink(_pets[petId], lost);
        // Nur Items zeigen, die noch im Rucksack liegen
        uint256 visible;
        string[4] memory names;
        address acc = accountOf(petId);
        for (uint256 s = 0; s < 4; ++s) {
            uint256 item = (p.equipped >> (8 * s)) & 0xff;
            if (item == 0 || ICosmeticsView(cosmetics).balanceOf(acc, item) == 0) continue;
            (names[s],,,,,,) = ICosmeticsView(cosmetics).items(item);
            visible |= item << (8 * s);
        }
        return renderer.tokenURI(petId, p, visible, names);
    }

    function _min(uint256 a, uint256 b) private pure returns (uint256) {
        return a < b ? a : b;
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

interface ILeaguePets {
    function ownerOf(uint256 petId) external view returns (address);
    function accountOf(uint256 petId) external view returns (address);
    function isCaretaker(address owner_, address who) external view returns (bool);
}

/// @title WeeklyLeague – Preisgeld-Pot und soulbound Trophaeen fuer die Wochen-Challenge
/// @notice Gespielt wird off-chain (der Server spielt jede Runde nach und fuehrt die Rangliste). On-chain:
///         - enter: Startgeld pro Pet und Woche -> 10 % Plattform, Rest in den Pot der Woche.
///         - settle: nach Wochenende signiert der Server die Top 3 (Trophaeen: Gesamtwertung, Pot: beste zahlende
///           Pets); jeder darf die Transaktion senden. Preisgeld und Trophaeen gehen ins Wallet (TBA) des Pets.
/// @dev Vertrauensannahme wie bei PetGames: der Server-Schluessel bestimmt die Rangliste. Der Pot liegt aber im
///      Contract und kann nur an Pets ausgezahlt werden, die selbst Startgeld bezahlt haben.
///      potEnabled: Geldspiel-Regeln (z. B. CH-Geldspielgesetz) vor echtem Einsatz klaeren -> sonst abschalten.
contract WeeklyLeague is ERC721, EIP712, Ownable, ReentrancyGuard {
    using Strings for uint256;

    /// @notice Woche 0 beginnt Montag, 5. Januar 2026, 00:00 UTC (gleich wie api/_challenge.ts)
    uint256 public constant EPOCH = 1767571200;
    uint256 public constant TREASURY_BP = 1000; // 10 % Plattform
    uint256 public constant MAX_ENTRY_FEE = 0.001 ether;

    bytes32 public constant SETTLE_TYPEHASH = keccak256(
        "Settlement(uint256 week,uint8 game,uint256 trophy1,uint256 trophy2,uint256 trophy3,uint256 pot1,uint256 pot2,uint256 pot3)"
    );

    struct Win {
        uint32 week;
        uint8 rank; // 1..3
        uint8 game; // Index in WEEKLY_GAMES (api/_challenge.ts)
        uint64 petId;
    }

    ILeaguePets public immutable pets;
    address public signer;
    uint256 public entryFee = 0.00001 ether;
    bool public potEnabled = true;

    mapping(uint256 => uint256) public pot; // week -> Preisgeld
    mapping(uint256 => mapping(uint256 => bool)) public entered; // week -> petId -> Startgeld bezahlt
    mapping(uint256 => uint256) public entrants; // week -> Anzahl zahlende Pets
    mapping(uint256 => bool) public settled; // week -> abgeschlossen
    mapping(address => uint256) public pending; // Plattform-Anteil + Auszahlungen, die nicht ins TBA gingen
    mapping(uint256 => Win) public wins; // tokenId -> Trophae
    uint256 private _nextId = 1;

    event Entered(uint256 indexed week, uint256 indexed petId, address indexed payer, uint256 fee);
    event Settled(uint256 indexed week, uint256[3] trophyPets, uint256[3] potPets, uint256[3] prizes, uint256 rolledOver);
    event SignerChanged(address signer);
    /// @dev ERC-5192
    event Locked(uint256 tokenId);

    error PotDisabled();
    error WrongFee();
    error NotPetOwner();
    error AlreadyEntered();
    error WeekNotOver();
    error AlreadySettled();
    error BadSignature();
    error Soulbound();
    error FeeTooHigh();

    constructor(ILeaguePets pets_, address signer_)
        ERC721("BDL Weekly Trophy", "BWEEK")
        EIP712("BDL Weekly League", "1")
        Ownable(msg.sender)
    {
        pets = pets_;
        signer = signer_;
    }

    // ------------------------------------------------------------------ Woche & Startgeld

    function currentWeek() public view returns (uint256) {
        return (block.timestamp - EPOCH) / 7 days;
    }

    /// @notice Startgeld fuer `petId` in der laufenden Woche (Besitzer oder freigegebenes Handy)
    function enter(uint256 petId) external payable {
        if (!potEnabled) revert PotDisabled();
        if (msg.value != entryFee) revert WrongFee();
        address o = pets.ownerOf(petId);
        if (msg.sender != o && !pets.isCaretaker(o, msg.sender)) revert NotPetOwner();
        uint256 week = currentWeek();
        if (entered[week][petId]) revert AlreadyEntered();
        entered[week][petId] = true;
        entrants[week] += 1;
        uint256 cut = (msg.value * TREASURY_BP) / 10_000;
        pending[owner()] += cut;
        pot[week] += msg.value - cut;
        emit Entered(week, petId, msg.sender, msg.value);
    }

    // ------------------------------------------------------------------ Abschluss

    /// @notice Woche abschliessen. trophy*: Top 3 der Gesamtwertung (0 = leer), pot*: beste zahlende Pets (0 = leer).
    function settle(
        uint256 week,
        uint8 game,
        uint256[3] calldata trophyPets,
        uint256[3] calldata potPets,
        bytes calldata sig
    ) external nonReentrant {
        if (week >= currentWeek()) revert WeekNotOver();
        if (settled[week]) revert AlreadySettled();
        bytes32 digest = _hashTypedDataV4(
            keccak256(
                abi.encode(
                    SETTLE_TYPEHASH,
                    week,
                    game,
                    trophyPets[0],
                    trophyPets[1],
                    trophyPets[2],
                    potPets[0],
                    potPets[1],
                    potPets[2]
                )
            )
        );
        if (ECDSA.recover(digest, sig) != signer) revert BadSignature();
        settled[week] = true;

        for (uint256 i = 0; i < 3; ++i) {
            if (trophyPets[i] == 0) continue;
            uint256 id = _nextId++;
            wins[id] = Win(uint32(week), uint8(i + 1), game, uint64(trophyPets[i]));
            _mint(pets.accountOf(trophyPets[i]), id);
            emit Locked(id);
        }

        uint256 total = pot[week];
        pot[week] = 0;
        uint256[3] memory prizes;
        uint256 paid;
        uint16[3] memory split = [uint16(5000), 3000, 2000];
        for (uint256 i = 0; i < 3; ++i) {
            uint256 p = potPets[i];
            if (p == 0 || !entered[week][p]) continue; // nur Pets mit Startgeld
            prizes[i] = (total * split[i]) / 10_000;
            paid += prizes[i];
            _pay(p, prizes[i]);
        }
        // Nicht vergebene Anteile (zu wenige zahlende Pets) gehen in den Pot der laufenden Woche
        uint256 rest = total - paid;
        if (rest > 0) pot[currentWeek()] += rest;
        emit Settled(week, trophyPets, potPets, prizes, rest);
    }

    /// @dev Preisgeld ins TBA des Pets (bleibt beim Pet, auch nach Verkauf); scheitert das, an den Besitzer (pull)
    function _pay(uint256 petId, uint256 amount) internal {
        if (amount == 0) return;
        (bool ok,) = pets.accountOf(petId).call{value: amount}("");
        if (!ok) pending[pets.ownerOf(petId)] += amount;
    }

    function withdraw() external nonReentrant {
        uint256 amt = pending[msg.sender];
        pending[msg.sender] = 0;
        (bool ok,) = msg.sender.call{value: amt}("");
        require(ok, "withdraw failed");
    }

    // ------------------------------------------------------------------ Admin

    function setSigner(address s) external onlyOwner {
        signer = s;
        emit SignerChanged(s);
    }

    function setEntryFee(uint256 fee) external onlyOwner {
        if (fee > MAX_ENTRY_FEE) revert FeeTooHigh();
        entryFee = fee;
    }

    /// @notice Preisgeld-Pot an/aus (z. B. aus rechtlichen Gruenden). Trophaeen und Abschluss laufen weiter.
    function setPotEnabled(bool on) external onlyOwner {
        potEnabled = on;
    }

    // ------------------------------------------------------------------ Soulbound-Trophaeen

    /// @dev ERC-5192: immer gesperrt
    function locked(uint256 tokenId) external view returns (bool) {
        _requireOwned(tokenId);
        return true;
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        if (_ownerOf(tokenId) != address(0)) revert Soulbound();
        return super._update(to, tokenId, auth);
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        Win memory w = wins[id];
        string memory json = string.concat(
            '{"name":"Wochen-Trophae #',
            id.toString(),
            '","description":"Platz ',
            uint256(w.rank).toString(),
            " der BDL-Pets-Wochen-Challenge (Woche ",
            uint256(w.week).toString(),
            ')","image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(svg(id))),
            '","attributes":[{"trait_type":"Platz","value":',
            uint256(w.rank).toString(),
            '},{"trait_type":"Woche","value":',
            uint256(w.week).toString(),
            '},{"trait_type":"Spiel","value":',
            uint256(w.game).toString(),
            '},{"trait_type":"Pet","value":',
            uint256(w.petId).toString(),
            "}]}"
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    /// @notice Pixel-Pokal in Gold / Silber / Bronze mit Platz und Woche
    function svg(uint256 id) public view returns (string memory) {
        Win memory w = wins[id];
        string memory c = w.rank == 1 ? "#fbbf24" : w.rank == 2 ? "#cbd5e1" : "#d97706";
        string memory d = w.rank == 1 ? "#b45309" : w.rank == 2 ? "#64748b" : "#92400e";
        return string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" shape-rendering="crispEdges">',
            '<rect width="32" height="32" fill="#1b1534"/>',
            '<rect x="9" y="5" width="14" height="10" fill="', c, '"/>',
            '<rect x="6" y="6" width="3" height="5" fill="', c, '"/><rect x="23" y="6" width="3" height="5" fill="', c, '"/>',
            '<rect x="11" y="15" width="10" height="3" fill="', d, '"/><rect x="14" y="18" width="4" height="4" fill="', c, '"/>',
            '<rect x="10" y="22" width="12" height="3" fill="', d, '"/>',
            '<text x="16" y="13" font-size="7" text-anchor="middle" fill="#1b1534" font-family="monospace">',
            uint256(w.rank).toString(),
            '</text><text x="16" y="30" font-size="4" text-anchor="middle" fill="#e2e8f0" font-family="monospace">W',
            uint256(w.week).toString(),
            "</text></svg>"
        );
    }

    receive() external payable {
        pot[currentWeek()] += msg.value; // Spenden/Sponsoring landen im laufenden Pot
    }
}

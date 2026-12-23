// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

interface IPetNFTNames {
    function ownerOf(uint256 petId) external view returns (address);
    function isCaretaker(address owner_, address who) external view returns (bool);
    function eggBlock(uint256 petId) external view returns (uint64);
}

/// @title PetNames – Rufnamen fuer Pets
/// @notice Jedes Pet hat ab dem Schluepfen einen zufaelligen Rufnamen (aus der Pet-Nummer abgeleitet, kein Gas).
///         Der Besitzer darf ihn genau einmal gratis durch einen eigenen Namen ersetzen. Der Name bleibt beim Pet,
///         auch nach einem Verkauf.
/// @dev Eigener Contract neben PetNFT: laesst sich ohne Migration nachruesten. Der automatische Name im NFT-Bild
///      (Farbe-Art #ID, PetRenderer) bleibt bestehen und zeigt weiterhin Art und Nummer.
contract PetNames is Ownable {
    uint256 public constant MAX_BYTES = 24;

    IPetNFTNames public immutable pets;
    mapping(uint256 => string) private _custom;

    /// @notice Umzug vom alten Contract abgeschlossen -> importName gesperrt (einmalig, nicht umkehrbar)
    bool public migrationClosed;

    event Named(uint256 indexed petId, string name, address indexed by);

    error NotPetOwner();
    error NotHatched();
    error AlreadyNamed();
    error InvalidName();
    error MigrationClosed();

    constructor(address pets_) Ownable(msg.sender) {
        pets = IPetNFTNames(pets_);
    }

    /// @notice Eigenen Namen vergeben – Besitzer oder Handy-Caretaker, nur einmal pro Pet, erst nach dem Schluepfen.
    function setName(uint256 petId, string calldata name) external {
        address petOwner = pets.ownerOf(petId);
        if (petOwner != msg.sender && !pets.isCaretaker(petOwner, msg.sender)) revert NotPetOwner();
        if (pets.eggBlock(petId) != 0) revert NotHatched();
        if (bytes(_custom[petId]).length != 0) revert AlreadyNamed();
        if (!validName(name)) revert InvalidName();
        _custom[petId] = name;
        emit Named(petId, name, petOwner);
    }

    /// @notice Rufname: eigener Name, sonst der Zufallsname
    function nameOf(uint256 petId) external view returns (string memory) {
        string memory n = _custom[petId];
        return bytes(n).length != 0 ? n : defaultName(petId);
    }

    /// @notice true, wenn der Besitzer seinen einmaligen Namen schon vergeben hat
    function isNamed(uint256 petId) external view returns (bool) {
        return bytes(_custom[petId]).length != 0;
    }

    /// @notice Zufallsname aus der Pet-Nummer (deterministisch: gleiche Nummer -> gleicher Name, ohne Speicher/Gas)
    function defaultName(uint256 petId) public pure returns (string memory) {
        string[48] memory n = [
            "Mochi", "Pixel", "Bello", "Luna", "Nugget", "Kruemel", "Tofu", "Wuschel",
            "Flocke", "Keks", "Muffin", "Socke", "Bobo", "Nala", "Fussel", "Bruno",
            "Lilo", "Momo", "Coco", "Hugo", "Frieda", "Pumpkin", "Biscuit", "Zuri",
            "Kiwi", "Sushi", "Bean", "Paprika", "Ginger", "Pepper", "Olive", "Mango",
            "Waffel", "Brezel", "Toast", "Noodle", "Bubbles", "Sprout", "Pebble", "Comet",
            "Nova", "Ziggy", "Fluff", "Rolo", "Pippa", "Taco", "Yuki", "Milo"
        ];
        return n[uint256(keccak256(abi.encode("bdl-pet-name", petId))) % 48];
    }

    /// @notice Erlaubt: 1..24 Bytes, Buchstaben, Ziffern, Leerzeichen, Bindestrich, Umlaute (äöüÄÖÜß).
    ///         Kein Leerzeichen am Anfang/Ende und keine doppelten Leerzeichen.
    function validName(string calldata name) public pure returns (bool) {
        bytes calldata b = bytes(name);
        if (b.length == 0 || b.length > MAX_BYTES || b[0] == " " || b[b.length - 1] == " ") return false;
        for (uint256 i = 0; i < b.length; ++i) {
            bytes1 c = b[i];
            if ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c == "-") continue;
            if (c == " ") {
                if (b[i - 1] == " ") return false;
                continue;
            }
            // UTF-8 Umlaute: 0xC3 + (A4 ä, B6 ö, BC ü, 84 Ä, 96 Ö, 9C Ü, 9F ß)
            if (c == 0xC3 && i + 1 < b.length) {
                bytes1 d = b[i + 1];
                if (d == 0xA4 || d == 0xB6 || d == 0xBC || d == 0x84 || d == 0x96 || d == 0x9C || d == 0x9F) {
                    ++i;
                    continue;
                }
            }
            return false;
        }
        return true;
    }

    // ------------------------------------------------------------------ Umzug (einmalig nach Neu-Deploy)

    function importName(uint256 petId, string calldata name) external onlyOwner {
        if (migrationClosed) revert MigrationClosed();
        _custom[petId] = name;
    }

    function closeMigration() external onlyOwner {
        migrationClosed = true;
    }
}

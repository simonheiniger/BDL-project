// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

interface IPetsForWardrobe {
    function ownerOf(uint256 petId) external view returns (address);
    function isCaretaker(address owner_, address who) external view returns (bool);
    function accountOf(uint256 petId) external view returns (address);
    function exists(uint256 petId) external view returns (bool);
}

interface ICosmeticsForWardrobe {
    function balanceOf(address account, uint256 id) external view returns (uint256);
    function items(uint256 id)
        external
        view
        returns (string memory name, uint128 price, uint64 maxSupply, uint64 minted, uint8 rarity, bool boxOnly, uint8 slot);
}

/// @title Wardrobe – Kleiderschrank: drei zusaetzliche Slots fuer Koerper-Accessoires
/// @notice Der erste Cosmetics-Contract ist auf 32 Items begrenzt und im PetNFT fest verdrahtet. Neue Accessoires liegen
///         darum in einem zweiten Cosmetics-Contract; was ein Pet davon traegt, merkt sich dieser Kleiderschrank:
///         Slot 0 Kleidung, 1 Anstecker, 2 Ausruestung (Ruecken). Die vier alten Slots im PetNFT bleiben unveraendert.
/// @dev Wie im PetNFT gilt: Nur der Pet-Besitzer zieht an, und sichtbar ist nur, was noch im Rucksack (TBA) liegt.
///      PetRenderer liest `visibleOf` beim Zeichnen.
contract Wardrobe is Ownable {
    IPetsForWardrobe public immutable pets;
    ICosmeticsForWardrobe public immutable cosmetics;

    /// @dev 3 Slots a 8 Bit: Item-ID im zweiten Cosmetics-Contract, 0 = leer
    mapping(uint256 => uint24) public equipped;

    /// @notice Umzug vom alten Contract abgeschlossen -> importEquipped gesperrt (einmalig, nicht umkehrbar)
    bool public migrationClosed;

    event Worn(uint256 indexed petId, uint8 slot, uint8 itemId);

    error NotPetOwner();
    error ItemNotOwned();
    error BadSlot();
    error MigrationClosed();

    constructor(IPetsForWardrobe pets_, ICosmeticsForWardrobe cosmetics_) Ownable(msg.sender) {
        pets = pets_;
        cosmetics = cosmetics_;
    }

    /// @notice Getragene Outfits aus dem alten Kleiderschrank uebernehmen (nur Owner, nur bis closeMigration)
    function importEquipped(uint256 petId, uint24 worn) external onlyOwner {
        if (migrationClosed) revert MigrationClosed();
        equipped[petId] = worn;
    }

    function closeMigration() external onlyOwner {
        migrationClosed = true;
    }

    function _allowed(uint256 petId) internal view returns (bool) {
        address o = pets.ownerOf(petId);
        return o == msg.sender || pets.isCaretaker(o, msg.sender);
    }

    /// @notice Item anziehen; ein anderes Item im selben Slot wird ersetzt
    function equip(uint256 petId, uint8 itemId) external {
        if (!_allowed(petId)) revert NotPetOwner();
        if (cosmetics.balanceOf(pets.accountOf(petId), itemId) == 0) revert ItemNotOwned();
        (,,,,,, uint8 slot) = cosmetics.items(itemId);
        if (slot > 2) revert BadSlot();
        _set(petId, slot, itemId);
    }

    /// @notice Slot leeren (0 Kleidung, 1 Anstecker, 2 Ausruestung)
    function unequip(uint256 petId, uint8 slot) external {
        if (!_allowed(petId)) revert NotPetOwner();
        if (slot > 2) revert BadSlot();
        _set(petId, slot, 0);
    }

    /// @notice Alle 3 Kleiderschrank-Slots in einem Aufruf setzen (auch ueber PetNFT.setOutfit fuer 1-Tx-Outfitwechsel)
    function setWornFor(uint256 petId, uint8[3] calldata items3) external {
        if (msg.sender != address(pets) && !_allowed(petId)) revert NotPetOwner();
        address acc = pets.accountOf(petId);
        for (uint256 s = 0; s < 3; ++s) {
            uint8 itemId = items3[s];
            if (itemId != 0) {
                if (cosmetics.balanceOf(acc, itemId) == 0) revert ItemNotOwned();
                (,,,,,, uint8 slot) = cosmetics.items(itemId);
                if (slot != s) revert BadSlot();
            }
            _set(petId, uint8(s), itemId);
        }
    }

    /// @notice Getragene Items, die noch im Rucksack liegen (3 Slots a 8 Bit)
    function visibleOf(uint256 petId) external view returns (uint24 out) {
        uint24 e = equipped[petId];
        if (e == 0 || !pets.exists(petId)) return 0;
        address acc = pets.accountOf(petId);
        for (uint256 s = 0; s < 3; ++s) {
            uint256 id = (uint256(e) >> (8 * s)) & 0xff;
            if (id != 0 && cosmetics.balanceOf(acc, id) > 0) out |= uint24(id << (8 * s));
        }
    }

    /// @notice Fuer PetRenderer: sichtbare Items als Sprite-Index (Item-ID + 32, 3 Slots a 8 Bit) und die
    ///         Metadaten-Fragmente "Kleidung", "Anstecker", "Ausruestung" (JSON mit Komma am Ende)
    function render(uint256 petId) external view returns (uint256 sprites, string memory attrs) {
        uint24 w = this.visibleOf(petId);
        string[3] memory label = ["Kleidung", "Anstecker", "Ausruestung"];
        for (uint256 s = 0; s < 3; ++s) {
            uint256 id = (uint256(w) >> (8 * s)) & 0xff;
            string memory name = "Keins";
            if (id != 0) {
                sprites |= (id + 32) << (8 * s);
                (name,,,,,,) = cosmetics.items(id);
            }
            attrs = string.concat(attrs, '{"trait_type":"', label[s], '","value":"', name, '"},');
        }
    }

    function _set(uint256 petId, uint8 slot, uint8 itemId) internal {
        uint24 shift = uint24(slot) * 8;
        equipped[petId] = (equipped[petId] & ~(uint24(0xff) << shift)) | (uint24(itemId) << shift);
        emit Worn(petId, slot, itemId);
    }
}

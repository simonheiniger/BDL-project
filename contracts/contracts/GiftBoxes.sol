// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IPetsForBoxes {
    function ownerOf(uint256 petId) external view returns (address);
    function isCaretaker(address owner_, address who) external view returns (bool);
    function exists(uint256 petId) external view returns (bool);
    function accountOf(uint256 petId) external view returns (address);
}

interface ICosmeticsForBoxes {
    function itemCount() external view returns (uint256);
    function items(uint256 id)
        external
        view
        returns (string memory name, uint128 price, uint64 maxSupply, uint64 minted, uint8 rarity, bool boxOnly, uint8 slot);
    function remaining(uint256 id) external view returns (uint256);
    function mintTo(address to, uint256 id) external;
}

/// @title GiftBoxes – Geschenkboxen mit zufaelligem Accessoire (Commit-Reveal)
/// @notice Ablauf: `buy` (bezahlen, Commit auf den aktuellen Block) -> `open` (ab dem naechsten Block):
///         Seltenheit nach den Chancen der Box, dann ein zufaelliges Item dieser Seltenheit ins Pet-TBA.
/// @dev Zufall = Hash des Kauf-Blocks: beim Kauf unbekannt, danach fix. Wer nicht oeffnet, aendert nichts
///      am Ergebnis (jeder darf oeffnen). Nach > 256 Bloecken wird neu scharf gestellt (blockhash() = 0).
contract GiftBoxes is Ownable, ReentrancyGuard {
    struct Box {
        string name;
        uint128 price;
        bool active;
    }

    struct Ticket {
        address buyer;
        uint64 commitBlock;
        uint32 boxId;
        bool opened;
        uint256 petId;
    }

    IPetsForBoxes public immutable pets;
    ICosmeticsForBoxes public immutable cosmetics;

    mapping(uint256 => Box) public boxes;
    mapping(uint256 => uint16[4]) private _odds; // Basispunkte je Seltenheit, Summe 10000
    uint256 public boxCount;

    mapping(uint256 => Ticket) public tickets;
    mapping(address => uint256[]) private _ticketsOf;
    uint256 public ticketCount;

    /// @dev Item-IDs je Seltenheit (Cache aus Cosmetics, per `syncPools` aktualisiert)
    uint8[][4] private _pools;

    event BoxAdded(uint256 indexed boxId, string name, uint256 price);
    event BoxBought(uint256 indexed ticketId, address indexed buyer, uint256 indexed petId, uint256 boxId);
    event BoxOpened(uint256 indexed ticketId, uint256 indexed petId, uint256 itemId, uint8 rarity);
    event BoxRearmed(uint256 indexed ticketId, uint64 blockNumber);

    error UnknownBox();
    error WrongPayment();
    error NotPetOwner();
    error AlreadyOpened();
    error TooEarly();
    error BadOdds();
    error RefundFailed();

    constructor(IPetsForBoxes pets_, ICosmeticsForBoxes cosmetics_) Ownable(msg.sender) {
        pets = pets_;
        cosmetics = cosmetics_;
    }

    // ------------------------------------------------------------------ Admin

    function addBox(string calldata name, uint128 price, uint16[4] calldata odds) external onlyOwner returns (uint256 id) {
        if (uint256(odds[0]) + odds[1] + odds[2] + odds[3] != 10_000) revert BadOdds();
        id = ++boxCount;
        boxes[id] = Box(name, price, true);
        _odds[id] = odds;
        emit BoxAdded(id, name, price);
    }

    function setActive(uint256 boxId, bool active) external onlyOwner {
        if (boxId == 0 || boxId > boxCount) revert UnknownBox();
        boxes[boxId].active = active;
    }

    /// @notice Item-Pools je Seltenheit neu aus Cosmetics lesen (nach dem Hinzufuegen von Items aufrufen)
    function syncPools() external onlyOwner {
        for (uint256 r = 0; r < 4; ++r) delete _pools[r];
        uint256 n = cosmetics.itemCount();
        for (uint256 id = 1; id <= n; ++id) {
            (,,,, uint8 rarity,,) = cosmetics.items(id);
            _pools[rarity].push(uint8(id));
        }
    }

    function withdraw(address payable to) external onlyOwner {
        (bool ok,) = to.call{value: address(this).balance}("");
        require(ok, "withdraw failed");
    }

    // ------------------------------------------------------------------ Views

    function oddsOf(uint256 boxId) external view returns (uint16[4] memory) {
        return _odds[boxId];
    }

    function pool(uint8 rarity) external view returns (uint8[] memory) {
        return _pools[rarity];
    }

    function ticketsOf(address who) external view returns (uint256[] memory) {
        return _ticketsOf[who];
    }

    // ------------------------------------------------------------------ Kaufen + Oeffnen

    /// @notice Box fuer ein eigenes Pet kaufen (Commit). Geoeffnet wird ab dem naechsten Block.
    function buy(uint256 boxId, uint256 petId) external payable returns (uint256 ticketId) {
        Box storage b = boxes[boxId];
        if (boxId == 0 || boxId > boxCount || !b.active) revert UnknownBox();
        if (msg.value != b.price) revert WrongPayment();
        address petOwner = pets.ownerOf(petId);
        if (petOwner != msg.sender && !pets.isCaretaker(petOwner, msg.sender)) revert NotPetOwner();
        ticketId = ++ticketCount;
        tickets[ticketId] = Ticket(petOwner, uint64(block.number), uint32(boxId), false, petId);
        _ticketsOf[petOwner].push(ticketId);
        emit BoxBought(ticketId, petOwner, petId, boxId);
    }

    /// @notice Box oeffnen (Reveal): Item landet im Rucksack (TBA) des Pets.
    function open(uint256 ticketId) external nonReentrant {
        Ticket storage t = tickets[ticketId];
        if (t.buyer == address(0)) revert UnknownBox();
        if (t.opened) revert AlreadyOpened();
        if (block.number <= t.commitBlock) revert TooEarly();
        bytes32 bh = blockhash(t.commitBlock);
        if (bh == bytes32(0)) {
            t.commitBlock = uint64(block.number);
            emit BoxRearmed(ticketId, uint64(block.number));
            return;
        }
        t.opened = true;

        uint256 rand = uint256(keccak256(abi.encode(bh, ticketId, address(this))));
        uint16[4] memory odds = _odds[t.boxId];
        uint256 roll = rand % 10_000;
        uint8 rarity;
        uint256 acc = odds[0];
        while (rarity < 3 && roll >= acc) acc += odds[++rarity];

        (uint256 itemId, uint8 got) = _pick(rarity, rand >> 128);
        address to = pets.exists(t.petId) ? pets.accountOf(t.petId) : t.buyer;
        if (itemId == 0) {
            // alles ausverkauft: Geld zurueck
            (bool ok,) = t.buyer.call{value: boxes[t.boxId].price}("");
            if (!ok) revert RefundFailed();
        } else {
            cosmetics.mintTo(to, itemId);
        }
        emit BoxOpened(ticketId, t.petId, itemId, got);
    }

    /// @dev Zufaelliges, noch verfuegbares Item der Seltenheit; ausverkauft -> naechstes, sonst eine Stufe tiefer.
    function _pick(uint8 rarity, uint256 r) internal view returns (uint256, uint8) {
        for (uint256 k = 0; k <= rarity; ++k) {
            uint8 rr = uint8(rarity - k);
            uint8[] storage p = _pools[rr];
            uint256 n = p.length;
            for (uint256 j = 0; j < n; ++j) {
                uint256 id = p[(r + j) % n];
                if (cosmetics.remaining(id) > 0) return (id, rr);
            }
        }
        return (0, 0);
    }
}

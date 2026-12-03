// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title Cosmetics – rein kosmetische Items (ERC-1155) inkl. Shop
/// @notice Items haben KEINEN Einfluss auf Stats (GameMath liest sie nie) -> kein Pay-to-Win.
///         Jedes Item hat eine Seltenheit (0 Common .. 3 Legendary). `boxOnly`-Items gibt es nur aus Geschenkboxen.
///         ERC-1155, weil viele identische Exemplare pro Item-Typ existieren (fungible pro ID, guenstig im Batch).
contract Cosmetics is ERC1155, Ownable {
    uint256 public constant MAX_ITEM_ID = 32; // muss zu PetNFT.MAX_ITEM_ID passen

    struct Item {
        string name;
        uint128 price;
        uint64 maxSupply;
        uint64 minted;
        uint8 rarity; // 0 Common, 1 Rare, 2 Epic, 3 Legendary
        bool boxOnly; // nur aus Geschenkboxen (Minter), nicht direkt kaufbar
        uint8 slot; // wo es sitzt: 0 Kopf, 1 Gesicht, 2 Hals, 3 Ruecken (je Slot ein Item gleichzeitig)
    }

    mapping(uint256 => Item) public items;
    uint256 public itemCount;
    /// @notice Contracts, die Items ohne Bezahlung praegen duerfen (Geschenkboxen)
    mapping(address => bool) public minters;

    event ItemAdded(uint256 indexed id, string name, uint256 price, uint256 maxSupply);
    event Bought(address indexed buyer, address indexed to, uint256 indexed id, uint256 amount);
    event MinterSet(address indexed minter, bool allowed);

    error UnknownItem();
    error SoldOut();
    error WrongPayment();
    error TooManyItems();
    error BoxOnly();
    error NotMinter();

    constructor(string memory uri_) ERC1155(uri_) Ownable(msg.sender) {}

    function addItem(string calldata name, uint128 price, uint64 maxSupply, uint8 rarity, bool boxOnly, uint8 slot)
        external
        onlyOwner
        returns (uint256 id)
    {
        id = ++itemCount;
        if (id > MAX_ITEM_ID) revert TooManyItems();
        items[id] = Item(name, price, maxSupply, 0, rarity > 3 ? 3 : rarity, boxOnly, slot > 3 ? 3 : slot);
        emit ItemAdded(id, name, price, maxSupply);
    }

    function setMinter(address minter, bool allowed) external onlyOwner {
        minters[minter] = allowed;
        emit MinterSet(minter, allowed);
    }

    /// @notice Noch vorhandene Exemplare (0 = ausverkauft oder unbekannt)
    function remaining(uint256 id) external view returns (uint256) {
        if (id == 0 || id > itemCount) return 0;
        Item storage it = items[id];
        return it.maxSupply - it.minted;
    }

    /// @notice Gewinn aus einer Geschenkbox ins TBA praegen (nur Minter, ohne Bezahlung)
    function mintTo(address to, uint256 id) external {
        if (!minters[msg.sender]) revert NotMinter();
        Item storage it = items[id];
        if (id == 0 || id > itemCount) revert UnknownItem();
        if (it.minted >= it.maxSupply) revert SoldOut();
        it.minted += 1;
        _mint(to, id, 1, "");
        emit Bought(msg.sender, to, id, 1);
    }

    /// @notice Item kaufen und direkt in eine Wallet (typisch: das TBA eines Pets) minten.
    function buy(uint256 id, uint256 amount, address to) external payable {
        Item storage it = items[id];
        if (id == 0 || id > itemCount) revert UnknownItem();
        if (it.boxOnly) revert BoxOnly();
        if (it.minted + amount > it.maxSupply) revert SoldOut();
        if (msg.value != uint256(it.price) * amount) revert WrongPayment();
        it.minted += uint64(amount);
        _mint(to, id, amount, "");
        emit Bought(msg.sender, to, id, amount);
    }

    function withdraw(address payable to) external onlyOwner {
        (bool ok,) = to.call{value: address(this).balance}("");
        require(ok, "withdraw failed");
    }
}

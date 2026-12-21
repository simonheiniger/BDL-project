// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IPetNftRewardTarget {
    function ownerOf(uint256 petId) external view returns (address);
    function caretakerUntil(address owner, address caretaker) external view returns (uint64);
    function gameXp(uint256 petId, uint256 amount, uint8 focusStat) external;
}

/**
 * @title WeeklyRewards
 * @notice Direkte Auszahlung von Wochenpreis-XP (z. B. 1200 / 900 / 600 XP fuer Platz 1-3 im PvE-Boss-Endlos
 *         und der Minispiel-Wochen-Challenge) in einer einzigen Transaktion ohne Tageslimit.
 *         Modulares Zusatz-Contract (PetNFT.setGameContract), sodass bestehende PetProgression-Daten unberuehrt bleiben.
 */
contract WeeklyRewards is Ownable, EIP712, ReentrancyGuard {
    struct WeeklyReward {
        address player;
        uint256 petId;
        uint16 xp;
        uint8 focusStat;
        uint256 nonce;
        uint64 expiry;
    }

    bytes32 public constant REWARD_TYPEHASH = keccak256(
        "WeeklyReward(address player,uint256 petId,uint16 xp,uint8 focusStat,uint256 nonce,uint64 expiry)"
    );

    uint256 public constant MAX_REWARD_XP = 2000;

    IPetNftRewardTarget public immutable pets;
    address public signer;
    mapping(uint256 => bool) public used;

    event RewardClaimed(uint256 indexed petId, address indexed caller, uint16 xp, uint8 focusStat, uint256 nonce);
    event SignerUpdated(address indexed signer);

    error BadParams();
    error NotOwnerOrCaretaker();
    error NotPlayer();
    error Expired();
    error AlreadyUsed();
    error BadSignature();

    constructor(address pets_, address signer_) Ownable(msg.sender) EIP712("BDL Weekly Rewards", "1") {
        if (pets_ == address(0) || signer_ == address(0)) revert BadParams();
        pets = IPetNftRewardTarget(pets_);
        signer = signer_;
    }

    function setSigner(address signer_) external onlyOwner {
        if (signer_ == address(0)) revert BadParams();
        signer = signer_;
        emit SignerUpdated(signer_);
    }

    function claimReward(WeeklyReward calldata r, bytes calldata sig) external nonReentrant {
        if (r.xp == 0 || r.xp > MAX_REWARD_XP || r.focusStat >= 4) revert BadParams();
        address petOwner = pets.ownerOf(r.petId);
        if (msg.sender != petOwner && pets.caretakerUntil(petOwner, msg.sender) < block.timestamp) {
            revert NotOwnerOrCaretaker();
        }
        if (r.player != petOwner) revert NotPlayer();
        if (block.timestamp > r.expiry) revert Expired();
        if (used[r.nonce]) revert AlreadyUsed();

        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(REWARD_TYPEHASH, r.player, r.petId, r.xp, r.focusStat, r.nonce, r.expiry))
        );
        if (ECDSA.recover(digest, sig) != signer) revert BadSignature();

        used[r.nonce] = true;
        pets.gameXp(r.petId, r.xp, r.focusStat);
        emit RewardClaimed(r.petId, msg.sender, r.xp, r.focusStat, r.nonce);
    }
}

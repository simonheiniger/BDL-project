// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Pet} from "./lib/PetTypes.sol";

interface IPetProgressionTarget {
    function ownerOf(uint256 petId) external view returns (address);
    function isCaretaker(address owner_, address who) external view returns (bool);
    function accountOf(uint256 petId) external view returns (address);
    function getPet(uint256 petId) external view returns (Pet memory);
    function gameXp(uint256 petId, uint256 amount, uint8 focusStat) external;
}

interface IPetHouseView {
    function ownerOf(uint256 houseId) external view returns (address);
    function houseOf(uint256 petId) external view returns (uint256);
    function houses(uint256 houseId)
        external
        view
        returns (uint8 tier, uint8 occupants, address tag, uint64 nonce);
}

interface ICosmeticsMinter {
    function mintTo(address to, uint256 id) external;
}

/// @title PetProgression – Erweiterungs-Hub fuer BDL Pets (ohne Migration bestehender Pets/Haeuser)
/// @notice Dockt per `PetNFT.setGames(address)` und `Cosmetics2.setMinter(address, true)` an die laufenden Contracts an:
///         1) Abwaertskompatible Minispiel-Gutscheine (`claim`, gleiches EIP-712-Domain-Schema wie PetGames)
///         2) Kostenpflichtige PvE-Taktikkampf-Belohnungen (`claimBattle`, auch per Handy-Caretaker)
///         3) Async-1v1-Skill-Duelle mit frei waehlbarem ETH-Einsatz (`createDuel`, `joinDuel`, `settleDuel`, `cancelDuel`)
///         4) Pflege-/Aktivitaets-Streaks (7-Tage-Belohnung) & Level-Meilensteine (Lv 5 / 15 / 30 / 50)
///         5) Soziale NFC-Playdates an fremden 3D-Haeusern (Bonus-XP + Souvenir fuer beide Pets)
contract PetProgression is EIP712, Ownable, ReentrancyGuard {
    // ---- Minispiel-Gutscheine (abwaertskompatibel zu PetGames) ----
    struct Voucher {
        address player;
        uint256 petId;
        uint8 kind; // 0 Memory, 1 Quiz/INT, 2 Rennen/AGI, 3 STR, 4 VIT
        uint16 xp;
        uint256 nonce;
        uint64 expiry;
    }

    // ---- PvE-Taktikkampf ----
    struct BattleResult {
        address player;
        uint256 petId;
        uint8 difficulty; // 0 Leicht, 1 Mittel, 2 Boss
        bool won;
        uint16 xp;
        uint8 focusStat; // 0 STR, 1 AGI, 2 INT, 3 VIT
        uint256 nonce;
        uint64 expiry;
    }

    // ---- Async-1v1-Skill-Duell ----
    struct Duel {
        address creator;
        uint256 creatorPet;
        address challenger;
        uint256 challengerPet;
        uint8 gameKind;
        uint96 stake;
        uint64 createdAt;
        bytes32 seedHash;
        uint8 status; // 0 None, 1 Open, 2 Active, 3 Settled, 4 Cancelled
        uint256 winnerPet;
    }

    bytes32 public constant VOUCHER_TYPEHASH =
        keccak256("Voucher(address player,uint256 petId,uint8 kind,uint16 xp,uint256 nonce,uint64 expiry)");
    bytes32 public constant BATTLE_TYPEHASH = keccak256(
        "BattleResult(address player,uint256 petId,uint8 difficulty,bool won,uint16 xp,uint8 focusStat,uint256 nonce,uint64 expiry)"
    );
    bytes32 public constant DUEL_SETTLE_TYPEHASH = keccak256(
        "DuelSettlement(uint256 duelId,uint256 winnerPet,uint16 winnerXp,uint16 loserXp,uint8 focusStat,uint64 expiry)"
    );
    bytes32 public constant PLAYDATE_TYPEHASH = keccak256(
        "Playdate(address visitor,uint256 visitorPetId,uint256 hostHouseId,uint256 day,uint256 expiry)"
    );

    uint256 public constant MAX_XP_PER_VOUCHER = 40;
    uint256 public constant MAX_XP_PER_DAY = 200;
    uint256 public constant MAX_BATTLE_XP = 120;
    uint256 public constant MAX_BATTLE_XP_PER_DAY = 300;
    uint256 public constant PLAYDATE_XP = 30;
    uint256 public constant STREAK_BONUS_XP = 50;
    uint256 public constant DUEL_FEE_BP = 500; // 5 % Plattform-Fee bei bezahlten Duellen
    uint256 public constant MAX_PLAYDATE_TTL = 1 hours;
    uint256 public constant MAX_CARETAKER_STAKE = 0.05 ether; // Sicherheitslimit fuer Handy-Caretaker bei 1v1-Duellen

    IPetProgressionTarget public immutable pets;
    IPetHouseView public immutable houses;
    ICosmeticsMinter public cosmetics2;
    address public signer;

    uint256[3] public battleFee = [0.0005 ether, 0.001 ether, 0.002 ether];
    uint256 public playdateFee = 0;

    // Item-IDs in Cosmetics2 (0 = kein Item konfiguriert)
    uint256 public streakRewardItem;
    uint256 public playdateItem;
    uint256[4] public milestoneItems;

    // Nonce-Schutz & Tageslimits
    mapping(uint256 => bool) public used;
    mapping(uint256 => uint256) public dayOf;
    mapping(uint256 => uint256) public xpToday;
    mapping(uint256 => uint256) public battleDayOf;
    mapping(uint256 => uint256) public battleXpToday;

    // Ranking-Zaehler
    mapping(uint256 => uint32) public pveWins;
    mapping(uint256 => uint32) public pvpWins;
    mapping(uint256 => uint32) public playdateCount;

    // Streaks & Meilensteine
    mapping(uint256 => uint32) public streak;
    mapping(uint256 => uint32) public lastActiveDay;
    mapping(uint256 => uint32) public streakRewardedCycles;
    mapping(uint256 => mapping(uint8 => bool)) public milestoneClaimed;

    // Playdate Tages-Cooldown: keccak256(visitorPetId, hostHouseId) -> Tag
    mapping(bytes32 => uint32) public lastPlaydateDay;

    // 1v1 Duelle & Pull-Payments
    uint256 public duelCount;
    mapping(uint256 => Duel) public duels;
    mapping(address => uint256) public pending;
    uint256 public treasury;

    event Claimed(uint256 indexed petId, address indexed player, uint8 kind, uint256 nonce, uint256 credited);
    event BattleClaimed(uint256 indexed petId, address indexed caller, uint8 difficulty, bool won, uint256 credited);
    event DuelCreated(uint256 indexed duelId, address indexed creator, uint256 indexed creatorPet, uint8 gameKind, uint96 stake);
    event DuelJoined(uint256 indexed duelId, address indexed challenger, uint256 indexed challengerPet);
    event DuelSettled(uint256 indexed duelId, uint256 indexed winnerPet, uint256 payout);
    event DuelCancelled(uint256 indexed duelId);
    event StreakUpdated(uint256 indexed petId, uint32 streak);
    event StreakRewardClaimed(uint256 indexed petId, uint32 cycle, uint256 itemId);
    event MilestoneClaimed(uint256 indexed petId, uint8 indexed idx, uint16 level, uint256 itemId);
    event PlaydateDone(uint256 indexed visitorPetId, uint256 indexed hostPetId, uint256 indexed hostHouseId, uint256 itemId);
    event SignerChanged(address signer);

    error BadLength();
    error NotPlayer();
    error NotPetOwner();
    error Expired();
    error AlreadyUsed();
    error TooMuchXp();
    error BadSignature();
    error BadParams();
    error WrongPayment();
    error WrongStatus();
    error SameOwner();
    error NotInHouse();
    error AlreadyDoneToday();
    error NotEligible();
    error NothingToWithdraw();
    error TransferFailed();

    constructor(IPetProgressionTarget pets_, IPetHouseView houses_, ICosmeticsMinter cosmetics2_, address signer_)
        EIP712("BDL Pet Games", "1")
        Ownable(msg.sender)
    {
        pets = pets_;
        houses = houses_;
        cosmetics2 = cosmetics2_;
        signer = signer_;
    }

    // ------------------------------------------------------------------ Admin

    function setSigner(address s) external onlyOwner {
        signer = s;
        emit SignerChanged(s);
    }

    function setFees(uint256[3] calldata battleFees_, uint256 playdateFee_) external onlyOwner {
        battleFee = battleFees_;
        playdateFee = playdateFee_;
    }

    function setRewardItems(
        ICosmeticsMinter cosmetics2_,
        uint256 streakItem_,
        uint256 playdateItem_,
        uint256[4] calldata milestoneItems_
    ) external onlyOwner {
        cosmetics2 = cosmetics2_;
        streakRewardItem = streakItem_;
        playdateItem = playdateItem_;
        milestoneItems = milestoneItems_;
    }

    function withdrawTreasury(address payable to) external onlyOwner nonReentrant {
        uint256 amount = treasury;
        if (amount == 0) revert NothingToWithdraw();
        treasury = 0;
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    // ------------------------------------------------------------------ Interne Helfer

    function _ownerOrCaretaker(uint256 petId) internal view returns (address petOwner) {
        petOwner = pets.ownerOf(petId);
        if (petOwner != msg.sender && !pets.isCaretaker(petOwner, msg.sender)) revert NotPetOwner();
    }

    function _touchStreak(uint256 petId) internal {
        uint32 today = uint32(block.timestamp / 1 days);
        uint32 last = lastActiveDay[petId];
        if (last == today) return;
        if (last + 1 == today) {
            streak[petId] += 1;
        } else {
            streak[petId] = 1;
            streakRewardedCycles[petId] = 0;
        }
        lastActiveDay[petId] = today;
        emit StreakUpdated(petId, streak[petId]);
    }

    function _creditXp(uint256 petId, uint256 amount, uint8 focusStat) internal {
        if (amount == 0) return;
        try pets.gameXp(petId, amount, focusStat) {} catch {}
    }

    function _milestoneLevel(uint8 idx) internal pure returns (uint16) {
        if (idx == 0) return 5;
        if (idx == 1) return 15;
        if (idx == 2) return 30;
        if (idx == 3) return 50;
        revert BadParams();
    }

    // ------------------------------------------------------------------ 1) Minispiel-Gutscheine (abwaertskompatibel)

    function claim(Voucher[] calldata vs, bytes[] calldata sigs) external nonReentrant returns (uint256 total) {
        if (vs.length == 0 || vs.length != sigs.length) revert BadLength();
        uint256 today = block.timestamp / 1 days;
        for (uint256 i = 0; i < vs.length; ++i) {
            Voucher calldata v = vs[i];
            if (v.player != msg.sender) revert NotPlayer();
            if (pets.ownerOf(v.petId) != msg.sender) revert NotPetOwner();
            if (block.timestamp > v.expiry) revert Expired();
            if (used[v.nonce]) revert AlreadyUsed();
            if (v.xp > MAX_XP_PER_VOUCHER) revert TooMuchXp();
            bytes32 digest = _hashTypedDataV4(
                keccak256(abi.encode(VOUCHER_TYPEHASH, v.player, v.petId, v.kind, v.xp, v.nonce, v.expiry))
            );
            if (ECDSA.recover(digest, sigs[i]) != signer) revert BadSignature();
            used[v.nonce] = true;

            if (dayOf[v.petId] != today) {
                dayOf[v.petId] = today;
                xpToday[v.petId] = 0;
            }
            uint256 room = MAX_XP_PER_DAY - xpToday[v.petId];
            uint256 credit = v.xp < room ? v.xp : room;
            if (credit > 0) {
                xpToday[v.petId] += credit;
                uint8 focus = v.kind == 2 ? 1 : v.kind == 3 ? 0 : v.kind == 4 ? 3 : 2;
                _creditXp(v.petId, credit, focus);
                _touchStreak(v.petId);
                total += credit;
            }
            emit Claimed(v.petId, msg.sender, v.kind, v.nonce, credit);
        }
    }

    // ------------------------------------------------------------------ 2) PvE-Taktikkampf (PC & Handy-Caretaker)

    function claimBattle(BattleResult calldata r, bytes calldata sig) external payable nonReentrant returns (uint256 credit) {
        if (r.difficulty >= 3 || r.focusStat >= 4) revert BadParams();
        if (msg.value < battleFee[r.difficulty]) revert WrongPayment();
        address petOwner = _ownerOrCaretaker(r.petId);
        if (r.player != petOwner) revert NotPlayer();
        if (block.timestamp > r.expiry) revert Expired();
        if (used[r.nonce]) revert AlreadyUsed();
        if (r.xp > MAX_BATTLE_XP) revert TooMuchXp();

        bytes32 digest = _hashTypedDataV4(
            keccak256(
                abi.encode(
                    BATTLE_TYPEHASH, r.player, r.petId, r.difficulty, r.won, r.xp, r.focusStat, r.nonce, r.expiry
                )
            )
        );
        if (ECDSA.recover(digest, sig) != signer) revert BadSignature();
        used[r.nonce] = true;
        treasury += msg.value;

        uint256 today = block.timestamp / 1 days;
        if (battleDayOf[r.petId] != today) {
            battleDayOf[r.petId] = today;
            battleXpToday[r.petId] = 0;
        }
        uint256 room = MAX_BATTLE_XP_PER_DAY - battleXpToday[r.petId];
        credit = r.xp < room ? r.xp : room;
        if (credit > 0) {
            battleXpToday[r.petId] += credit;
            _creditXp(r.petId, credit, r.focusStat);
        }
        if (r.won) pveWins[r.petId] += 1;
        _touchStreak(r.petId);
        emit BattleClaimed(r.petId, msg.sender, r.difficulty, r.won, credit);
    }

    // ------------------------------------------------------------------ 3) Async-1v1-Skill-Duelle

    function createDuel(uint256 petId, uint8 gameKind, bytes32 seedHash) external payable returns (uint256 id) {
        address petOwner = _ownerOrCaretaker(petId);
        if (msg.sender != petOwner && msg.value > MAX_CARETAKER_STAKE) revert WrongPayment();
        if (seedHash == bytes32(0) || msg.value > type(uint96).max) revert BadParams();
        id = ++duelCount;
        duels[id] = Duel({
            creator: petOwner,
            creatorPet: petId,
            challenger: address(0),
            challengerPet: 0,
            gameKind: gameKind,
            stake: uint96(msg.value),
            createdAt: uint64(block.timestamp),
            seedHash: seedHash,
            status: 1,
            winnerPet: 0
        });
        emit DuelCreated(id, petOwner, petId, gameKind, uint96(msg.value));
    }

    function joinDuel(uint256 duelId, uint256 petId) external payable {
        Duel storage d = duels[duelId];
        if (d.status != 1) revert WrongStatus();
        if (msg.value != d.stake) revert WrongPayment();
        address petOwner = _ownerOrCaretaker(petId);
        if (msg.sender != petOwner && msg.value > MAX_CARETAKER_STAKE) revert WrongPayment();
        if (petOwner == d.creator) revert SameOwner();
        d.challenger = petOwner;
        d.challengerPet = petId;
        d.status = 2;
        emit DuelJoined(duelId, petOwner, petId);
    }

    function settleDuel(
        uint256 duelId,
        uint256 winnerPet,
        uint16 winnerXp,
        uint16 loserXp,
        uint8 focusStat,
        uint64 expiry,
        bytes calldata sig
    ) external nonReentrant {
        Duel storage d = duels[duelId];
        if (d.status != 2) revert WrongStatus();
        if (block.timestamp > expiry) revert Expired();
        if (winnerPet != d.creatorPet && winnerPet != d.challengerPet) revert BadParams();
        if (winnerXp > MAX_BATTLE_XP || loserXp > 60 || focusStat >= 4) revert BadParams();

        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(DUEL_SETTLE_TYPEHASH, duelId, winnerPet, winnerXp, loserXp, focusStat, expiry))
        );
        if (ECDSA.recover(digest, sig) != signer) revert BadSignature();

        d.status = 3;
        d.winnerPet = winnerPet;

        uint256 loserPet = winnerPet == d.creatorPet ? d.challengerPet : d.creatorPet;
        address winnerAddr = winnerPet == d.creatorPet ? d.creator : d.challenger;

        uint256 pot = uint256(d.stake) * 2;
        uint256 payout = 0;
        if (pot > 0) {
            uint256 fee = (pot * DUEL_FEE_BP) / 10_000;
            payout = pot - fee;
            pending[winnerAddr] += payout;
            treasury += fee;
        }

        if (winnerXp > 0) _creditXp(winnerPet, winnerXp, focusStat);
        if (loserXp > 0) _creditXp(loserPet, loserXp, focusStat);
        pvpWins[winnerPet] += 1;
        _touchStreak(winnerPet);
        _touchStreak(loserPet);
        emit DuelSettled(duelId, winnerPet, payout);
    }

    function cancelDuel(uint256 duelId) external nonReentrant {
        Duel storage d = duels[duelId];
        if (d.status != 1) revert WrongStatus();
        if (msg.sender != d.creator && !pets.isCaretaker(d.creator, msg.sender)) revert NotPlayer();
        d.status = 4;
        if (d.stake > 0) pending[d.creator] += d.stake;
        emit DuelCancelled(duelId);
    }

    function withdraw() external nonReentrant {
        uint256 amount = pending[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        pending[msg.sender] = 0;
        (bool ok,) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    // ------------------------------------------------------------------ 4) Streaks & Meilensteine

    /// @notice Pflege-Streak nach einer NFC-Pflege synchronisieren (prueft PetNFT.lastAction am selben Tag)
    function syncCareStreak(uint256 petId) external {
        _ownerOrCaretaker(petId);
        Pet memory p = pets.getPet(petId);
        if (p.lastAction / 1 days != block.timestamp / 1 days) revert NotEligible();
        _touchStreak(petId);
    }

    function claimStreakReward(uint256 petId) external nonReentrant {
        _ownerOrCaretaker(petId);
        uint32 nextCycle = streakRewardedCycles[petId] + 1;
        if (streak[petId] < nextCycle * 7) revert NotEligible();
        streakRewardedCycles[petId] = nextCycle;
        _creditXp(petId, STREAK_BONUS_XP, 3); // VIT-Bonus
        if (address(cosmetics2) != address(0) && streakRewardItem != 0) {
            cosmetics2.mintTo(pets.accountOf(petId), streakRewardItem);
        }
        emit StreakRewardClaimed(petId, nextCycle, streakRewardItem);
    }

    function claimMilestone(uint256 petId, uint8 idx) external nonReentrant {
        _ownerOrCaretaker(petId);
        uint16 req = _milestoneLevel(idx);
        if (milestoneClaimed[petId][idx]) revert AlreadyUsed();
        Pet memory p = pets.getPet(petId);
        if (p.level < req) revert NotEligible();
        milestoneClaimed[petId][idx] = true;
        uint256 itemId = milestoneItems[idx];
        if (address(cosmetics2) != address(0) && itemId != 0) {
            cosmetics2.mintTo(pets.accountOf(petId), itemId);
        }
        emit MilestoneClaimed(petId, idx, req, itemId);
    }

    // ------------------------------------------------------------------ 5) Soziale NFC-Playdates

    function playdate(
        uint256 visitorPetId,
        uint256 hostPetId,
        uint256 hostHouseId,
        uint256 expiry,
        bytes calldata sig
    ) external payable nonReentrant {
        if (msg.value < playdateFee) revert WrongPayment();
        if (block.timestamp > expiry || expiry > block.timestamp + MAX_PLAYDATE_TTL) revert Expired();
        address visitorOwner = _ownerOrCaretaker(visitorPetId);
        address hostHouseOwner = houses.ownerOf(hostHouseId);
        if (hostHouseOwner == visitorOwner) revert SameOwner();
        if (houses.houseOf(hostPetId) != hostHouseId) revert NotInHouse();

        uint32 today = uint32(block.timestamp / 1 days);
        bytes32 key = keccak256(abi.encode(visitorPetId, hostHouseId));
        if (lastPlaydateDay[key] == today) revert AlreadyDoneToday();

        (,, address tag,) = houses.houses(hostHouseId);
        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(PLAYDATE_TYPEHASH, visitorOwner, visitorPetId, hostHouseId, uint256(today), expiry))
        );
        if (ECDSA.recover(digest, sig) != tag) revert BadSignature();

        lastPlaydateDay[key] = today;
        treasury += msg.value;
        playdateCount[visitorPetId] += 1;
        playdateCount[hostPetId] += 1;

        _creditXp(visitorPetId, PLAYDATE_XP, 1);
        _creditXp(hostPetId, PLAYDATE_XP, 1);
        _touchStreak(visitorPetId);

        if (address(cosmetics2) != address(0) && playdateItem != 0) {
            cosmetics2.mintTo(pets.accountOf(visitorPetId), playdateItem);
            cosmetics2.mintTo(pets.accountOf(hostPetId), playdateItem);
        }
        emit PlaydateDone(visitorPetId, hostPetId, hostHouseId, playdateItem);
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }
}

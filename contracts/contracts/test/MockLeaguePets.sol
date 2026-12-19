// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @dev Nur fuer Tests: minimale Pets-Schnittstelle fuer WeeklyLeague
contract MockLeaguePets {
    mapping(uint256 => address) public ownerOf;
    mapping(uint256 => address) public accountOf;
    mapping(address => mapping(address => bool)) public isCaretaker;

    function setPet(uint256 petId, address owner_, address account) external {
        ownerOf[petId] = owner_;
        accountOf[petId] = account;
    }

    function setCaretaker(address owner_, address who, bool on) external {
        isCaretaker[owner_][who] = on;
    }
}

/// @dev Nur fuer Tests: Wallet, das kein ETH annimmt (Fallback-Auszahlung pruefen)
contract RejectEth {
    receive() external payable {
        revert("no");
    }
}

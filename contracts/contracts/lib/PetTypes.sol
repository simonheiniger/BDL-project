// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Zustand eines Pets (geteilt von PetNFT, PetRenderer und Arena)
struct Pet {
    uint16[4] stats; // STR, AGI, INT, VIT
    uint8[4] focus; // Aktionen pro Stat seit letztem Level-Up
    uint16 level;
    uint32 xp; // XP innerhalb des aktuellen Levels
    uint64 lastAction;
    uint64 dayStart;
    uint16 actionsToday;
    uint8 fusionCount;
    uint8 generation;
    uint32 equipped; // 4 Slots a 8 Bit (0 Kopf, 1 Gesicht, 2 Hals, 3 Ruecken): Item-ID, 0 = leer; sichtbar nur solange im TBA
    uint256 dna; // 16 Gene a 16 Bit -> Aussehen (0..7 siehe PetRenderer, 8..13 Fell siehe PetFur)
}

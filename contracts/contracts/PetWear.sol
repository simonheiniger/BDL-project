// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title PetWear – Kleidung, die sich jeder Koerperform anpasst
/// @notice Statt einer festen Schablone faerbt Kleidung die Fell-Pixel des Oberkoerpers um. Die Schattierung des
///         Fells bleibt erhalten (dunkle Fell-Pixel -> dunkler Stoff), darum sitzt ein Shirt bei allen 15 Arten.
/// @dev Ausgelagert, weil PetRenderer sonst ueber dem 24-KB-Limit laege. Eigene Farbklassen c16..c23 (style()).
///      Sprite-Anker: Hals/Kopfunterkante bis y 20, Oberkoerper y 21..26, Beine/Fuesse y 27..29, Schwanz ab x 24.
contract PetWear {
    // Eigene Farben (CSS-Klassen, siehe style())
    uint8 private constant DENIM = 16;
    uint8 private constant DENIM_D = 17;
    uint8 private constant RED_D = 18;
    uint8 private constant GREEN_D = 19;
    uint8 private constant GREY = 20;
    uint8 private constant SILVER_D = 21;
    uint8 private constant LEATHER = 22;
    uint8 private constant LEATHER_L = 23;
    uint8 private constant PURPLE = 24;
    uint8 private constant PURPLE_D = 25;
    // Grundfarben aus PetRenderer._style
    uint8 private constant WHITE = 5;
    uint8 private constant YELLOW = 7;
    uint8 private constant BLACK = 8;
    uint8 private constant RED = 9;
    uint8 private constant GREEN = 10;
    uint8 private constant CYAN = 11;
    uint8 private constant SILVER = 12;

    uint256 private constant T_SHIRT = 33;
    uint256 private constant HOODIE = 34;
    uint256 private constant OVERALLS = 35;
    uint256 private constant JERSEY = 36;
    uint256 private constant SWEATER = 37;
    uint256 private constant JACKET = 38;
    uint256 private constant ARMOR = 40;
    uint256 private constant NINJA = 59;
    uint256 private constant WIZARD_ROBE = 60;
    uint256 private constant ASTRONAUT = 61;

    /// @notice true = Kleidung (wird auf den Koerper gefaerbt), false = normales Sprite aus SpriteCosmetics
    function isWear(uint256 id) public pure returns (bool) {
        return (id >= T_SHIRT && id <= JACKET) || id == ARMOR || (id >= NINJA && id <= ASTRONAUT);
    }

    function style() external pure returns (string memory) {
        return ".c16{fill:#3b6fb6}.c17{fill:#284f86}.c18{fill:#a8283a}.c19{fill:#3c8f3b}.c20{fill:#e4ddd2}"
            ".c21{fill:#8f96a3}.c22{fill:#2a2230}.c23{fill:#4a4258}.c24{fill:#7e3af2}.c25{fill:#4c1d95}";
    }

    /// @notice Kleidung `id` auf die Leinwand (1024 Farbindizes) faerben
    /// @param dy Versatz nach unten (Ei-Stufe)
    function paint(bytes memory c, uint256 id, uint256 dy) external pure returns (bytes memory) {
        if (id == T_SHIRT) {
            _dye(c, 21, 25, RED, RED_D, dy);
            _dot(c, 15, 22, WHITE, dy); _dot(c, 16, 22, WHITE, dy); _dot(c, 15, 23, WHITE, dy); _dot(c, 16, 23, WHITE, dy);
        } else if (id == HOODIE) {
            _dye(c, 21, 26, GREEN, GREEN_D, dy);
            for (uint256 x = 13; x <= 18; ++x) _dot(c, x, 25, GREEN_D, dy); // Bauchtasche
            _dot(c, 14, 22, WHITE, dy); _dot(c, 14, 23, WHITE, dy); _dot(c, 17, 22, WHITE, dy); _dot(c, 17, 23, WHITE, dy);
        } else if (id == OVERALLS) {
            _dye(c, 24, 28, DENIM, DENIM_D, dy);
            for (uint256 y = 21; y <= 23; ++y) {
                _dot(c, 13, y, DENIM, dy); // Traeger
                _dot(c, 18, y, DENIM, dy);
            }
            for (uint256 x = 13; x <= 18; ++x) _dot(c, x, 23, DENIM, dy); // Latz
            _dot(c, 13, 22, YELLOW, dy); _dot(c, 18, 22, YELLOW, dy); // Knoepfe
            _dot(c, 15, 25, DENIM_D, dy); _dot(c, 16, 25, DENIM_D, dy); // Tasche
        } else if (id == JERSEY) {
            _dye(c, 21, 25, WHITE, GREY, dy);
            for (uint256 y = 21; y <= 25; ++y) {
                for (uint256 x = 8; x <= 23; ++x) if (x % 3 == 0 && _cloth(c, x, y, dy)) _dot(c, x, y, CYAN, dy);
            }
            // Rueckennummer 7
            for (uint256 x = 14; x <= 17; ++x) _dot(c, x, 22, BLACK, dy);
            _dot(c, 17, 23, BLACK, dy); _dot(c, 16, 24, BLACK, dy); _dot(c, 16, 25, BLACK, dy);
        } else if (id == SWEATER) {
            _dye(c, 21, 26, RED, RED_D, dy);
            for (uint256 x = 8; x <= 23; ++x) {
                _dot(c, x, x % 2 == 0 ? 22 : 23, GREEN, dy); // Zickzack
                if (x % 3 == 1) _dot(c, x, 25, WHITE, dy); // Schneeflocken
            }
        } else if (id == JACKET) {
            _dye(c, 21, 26, LEATHER, LEATHER_L, dy);
            for (uint256 y = 21; y <= 26; ++y) {
                _dot(c, 15, y, WHITE, dy); _dot(c, 16, y, WHITE, dy); // offen: Shirt darunter
                _dot(c, 14, y, SILVER, dy); _dot(c, 17, y, SILVER, dy); // Reissverschluss
            }
            _dot(c, 12, 21, LEATHER_L, dy); _dot(c, 13, 22, LEATHER_L, dy); _dot(c, 19, 21, LEATHER_L, dy); _dot(c, 18, 22, LEATHER_L, dy);
        } else if (id == ARMOR) {
            _dye(c, 21, 26, SILVER, SILVER_D, dy);
            for (uint256 x = 8; x <= 23; ++x) _dot(c, x, 24, SILVER_D, dy); // Plattenfuge
            _dot(c, 11, 22, WHITE, dy); _dot(c, 20, 22, WHITE, dy); // Nieten
            for (uint256 y = 21; y <= 25; ++y) {
                _dot(c, 15, y, YELLOW, dy); // Wappen
                _dot(c, 16, y, YELLOW, dy);
            }
            _dot(c, 14, 22, YELLOW, dy); _dot(c, 17, 22, YELLOW, dy);
        } else if (id == NINJA) {
            _dye(c, 21, 27, LEATHER, BLACK, dy);
            for (uint256 x = 8; x <= 23; ++x) _dot(c, x, 24, RED, dy); // roter Guertel
            _dot(c, 15, 25, RED, dy); _dot(c, 16, 26, RED, dy);
        } else if (id == WIZARD_ROBE) {
            _dye(c, 21, 27, PURPLE, PURPLE_D, dy);
            _dot(c, 13, 22, YELLOW, dy); _dot(c, 18, 23, YELLOW, dy);
            _dot(c, 15, 25, YELLOW, dy); _dot(c, 20, 25, YELLOW, dy);
            for (uint256 x = 8; x <= 23; ++x) _dot(c, x, 26, YELLOW, dy); // Goldsaum
        } else if (id == ASTRONAUT) {
            _dye(c, 21, 27, WHITE, SILVER, dy);
            for (uint256 x = 14; x <= 17; ++x) {
                _dot(c, x, 22, CYAN, dy); // Brust-Display
                _dot(c, x, 23, CYAN, dy);
            }
            for (uint256 x = 8; x <= 23; ++x) _dot(c, x, 25, RED, dy); // roter Streifen
        }
        return c;
    }

    /// @dev Stoff = Fell (2), hell (3), dunkel (4), Fleckfarbe (15), Weiss (5); Schwanz rechts (x >= 24) bleibt frei
    function _cloth(bytes memory c, uint256 x, uint256 y, uint256 dy) internal pure returns (bool) {
        if (x < 6 || x > 23 || y + dy > 31) return false;
        uint8 v = uint8(c[((y + dy) << 5) + x]);
        return v == 2 || v == 3 || v == 4 || v == 5 || v == 15;
    }

    /// @dev Zeilen y0..y1 einfaerben: dunkle Fell-Pixel -> dunkler Stoff (Schattierung bleibt)
    function _dye(bytes memory c, uint256 y0, uint256 y1, uint8 main, uint8 shade, uint256 dy) internal pure {
        for (uint256 y = y0; y <= y1; ++y) {
            for (uint256 x = 6; x <= 23; ++x) {
                if (!_cloth(c, x, y, dy)) continue;
                uint256 i = ((y + dy) << 5) + x;
                c[i] = bytes1(uint8(c[i]) == 4 ? shade : main);
            }
        }
    }

    /// @dev Detail-Pixel nur auf Stoff/Fell setzen (Kontur und Augen bleiben)
    function _dot(bytes memory c, uint256 x, uint256 y, uint8 v, uint256 dy) internal pure {
        if (y + dy > 31) return;
        uint256 i = ((y + dy) << 5) + x;
        uint8 cur = uint8(c[i]);
        if (cur != 0 && cur != 1 && cur != 8) c[i] = bytes1(v);
    }
}

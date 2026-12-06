// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title PetFur – Fell jedes Pets einzigartig: Muster, Fellzeichnung, Abzeichen, Fleckfarbe, Farbton
/// @notice Nutzt die DNA-Gene 8..15, die PetNFT schon immer zufaellig setzt, aber bisher niemand gelesen hat.
///         Darum bekommen auch bestehende Pets ihr eigenes Fell, ohne dass sich Seltenheit, Art oder Stats aendern
///         (die stecken in den Genen 0..7, siehe PetRenderer.look()).
/// @dev Ausgelagert, weil PetRenderer sonst ueber dem 24-KB-Limit pro Contract (EIP-170) laege.
///      Gene: 8 Fellzeichnung, 9+10 Zeichnungs-Seed (Positionen, Groessen, Streifen), 11 Abzeichen,
///      12 Fleckfarbe, 13 Farbton-Feinjustierung. Gemalt wird nur auf Fell-Pixel (Farbindex 2).
///      Sprite-Anker (alle Arten gleich): Kopf y 7..19, Augen y 11..13, Koerper y 20..29, Fuesse ab y 27,
///      Ohren bis y 7, Schwanz ab x 24.
contract PetFur {
    uint8 private constant FUR = 2;
    uint8 private constant DARK = 4;
    uint8 private constant WHITE = 5;
    uint8 private constant SPOT = 15; // eigene CSS-Klasse c15 = Fleckfarbe

    // Paletten wie PetRenderer._palette (main, light, dark), als Zahlen fuer die Farbton-Verschiebung
    bytes private constant PAL =
        hex"e0a46efbe6cf94592c" hex"a9b0c8eceff85b6180" hex"ffad85ffe3d3c8664a" hex"7fe0c0dcfff32f9c7c"
        hex"b9a3ffefe9ff6e55c9" hex"86c5ffe4f3ff3f82cc" hex"4fd1c5c9fff92c6e8f" hex"ff6b4affd2b89e2a1c"
        hex"6a4cffc7b8ff24185e" hex"f6c344fff4c9a87b00";
    // Fleckfarben 1..7 (0 = dunkler Fellton): Schwarz, Weiss, Creme, Zimt, Schoko, Grau, Rost
    bytes private constant SPOTS = hex"2a2230" hex"fff8ee" hex"f3dfb6" hex"c27c3e" hex"6b3f26" hex"8a8f9c" hex"b5452b";

    function _gene(uint256 dna, uint256 slot) internal pure returns (uint256) {
        return (dna >> (16 * slot)) & 0xffff;
    }

    // ------------------------------------------------------------------ Traits

    /// @notice Fellzeichnung 0..7 (nur wenn das Muster-Gen weder Punkte noch Tigerstreifen ist)
    function marking(uint256 dna, uint8 pattern) public pure returns (uint8) {
        if (pattern == 2 || pattern == 3) return 0;
        uint256 r = _gene(dna, 8) % 100;
        // Keine 20 %, Tupfen 14, Leopard 10, Kuhflecken 14, Zebra 10, Sattel 12, Scheckig 10, Sommersprossen 10
        return r < 20 ? 0 : r < 34 ? 1 : r < 44 ? 2 : r < 58 ? 3 : r < 68 ? 4 : r < 80 ? 5 : r < 90 ? 6 : 7;
    }

    /// @notice Abzeichen 0..6: Keins (30 %), Socken, Augenringe, Blesse, Schwanzspitze, Ohrenspitzen, Brustlatz
    function badge(uint256 dna) public pure returns (uint8) {
        uint256 r = _gene(dna, 11) % 100;
        return r < 30 ? 0 : uint8(1 + (r - 30) % 6);
    }

    /// @notice Fleckfarbe 0..7 laut Gen; bei zu wenig Kontrast zeichnet style() trotzdem im dunklen Fellton
    function spotColor(uint256 dna) public pure returns (uint8) {
        return uint8(_gene(dna, 12) % 8);
    }

    /// @notice Zusaetzliche Metadaten (JSON-Fragmente mit Komma am Ende, wie PetRenderer._attr)
    function attributes(uint256 dna, uint8 pattern) external pure returns (string memory) {
        return string.concat(
            _attr("Fellzeichnung", _pick(marking(dna, pattern), "Keine|Tupfen|Leopard|Kuhflecken|Zebra|Sattel|Scheckig|Sommersprossen")),
            _attr("Abzeichen", _pick(badge(dna), "Keins|Socken|Augenringe|Blesse|Schwanzspitze|Ohrenspitzen|Brustlatz")),
            _attr("Fleckfarbe", _pick(spotColor(dna), "Fellton|Schwarz|Weiss|Creme|Zimt|Schoko|Grau|Rost")),
            _attr("Fell-ID", string.concat("#", _hex((_gene(dna, 9) << 16) | _gene(dna, 10), 8)))
        );
    }

    // ------------------------------------------------------------------ Farben

    /// @notice CSS: Fleckfarbe (.c15) und – ausser bei Galaxie/Gold – leicht verschobener Fellton (.c2-.c4).
    ///         Kommt nach PetRenderer._style und ueberschreibt dessen Regeln.
    function style(uint256 dna, uint8 palette) external pure returns (string memory) {
        uint256 g = _gene(dna, 13);
        // je Kanal -20..+20, gleiche Verschiebung fuer alle drei Toene -> Fell bleibt in sich stimmig
        int256[3] memory d = [int256(g % 41) - 20, int256((g >> 5) % 41) - 20, int256((g >> 10) % 41) - 20];
        if (palette >= 8) d = [int256(0), 0, 0];
        uint256 main = _shift(_rgb(PAL, palette * 3), d);
        uint256 light = _shift(_rgb(PAL, palette * 3 + 1), d);
        uint256 dark = _shift(_rgb(PAL, palette * 3 + 2), d);
        uint8 sc = spotColor(dna);
        uint256 spot = sc == 0 ? dark : _rgb(SPOTS, sc - 1);
        // zu wenig Kontrast zum Fell (z.B. Creme auf Pfirsich) -> dunkler Fellton, sonst sieht man die Zeichnung nicht
        uint256 ls = _luma(spot);
        uint256 lm = _luma(main);
        if ((ls > lm ? ls - lm : lm - ls) < 45) spot = dark;
        return string.concat(
            ".c2{fill:#", _hex(main, 6), "}.c3{fill:#", _hex(light, 6), "}.c4{fill:#", _hex(dark, 6), "}.c15{fill:#", _hex(spot, 6), "}"
        );
    }

    // ------------------------------------------------------------------ Malen

    /// @notice Muster (Gen 5) bzw. Fellzeichnung (Gen 8) und Abzeichen (Gen 11) auf die 32x32-Leinwand
    /// @param c Leinwand (1024 Farbindizes), wird veraendert zurueckgegeben
    /// @param dy Versatz nach unten (Ei-Stufe)
    function paint(bytes memory c, uint256 dna, uint8 pattern, uint256 dy) external pure returns (bytes memory) {
        uint256 seed = (_gene(dna, 9) << 16) | _gene(dna, 10);
        uint256 rnd = uint256(keccak256(abi.encode(seed, "fur")));

        if (pattern == 1) {
            // Bauch
            for (uint256 y = 21; y <= 27; ++y) {
                for (uint256 x = 11; x <= 20; ++x) {
                    uint256 ddx = x > 15 ? x - 15 : 15 - x;
                    if (ddx <= 4) _set(c, x, y, dy, 3);
                }
            }
        } else if (pattern == 2) {
            // Punkte: Lage und Anzahl aus der DNA statt fester Formel
            _spots(c, seed, 5, 60, 1, DARK, dy);
        } else if (pattern == 3) {
            // Tigerstreifen: Richtung, Abstand, Phase und Welle aus der DNA
            _stripes(c, rnd, 4 + (rnd & 1), 1, DARK, dy);
        } else if (pattern == 4) {
            // Herz auf dem Bauch
            bytes memory heart = hex"060006060606000600";
            for (uint256 i = 0; i < 9; ++i) {
                if (heart[i] != 0 && 22 + i / 3 + dy <= 31) c[((22 + i / 3 + dy) << 5) + 14 + (i % 3)] = heart[i];
            }
        }

        uint8 m = marking(dna, pattern);
        if (m == 1) {
            _spots(c, seed, 4, 50 + (rnd & 15), 1 + ((rnd >> 4) & 1), SPOT, dy); // Tupfen
        } else if (m == 2) {
            _rosettes(c, seed, dy); // Leopard
        } else if (m == 3) {
            _blobs(c, rnd, seed, 2 + (rnd % 3), dy); // Kuhflecken
        } else if (m == 4) {
            _stripes(c, rnd, 4 + (rnd & 1), 2, SPOT, dy); // Zebra
        } else if (m == 5) {
            _saddle(c, rnd, dy);
        } else if (m == 6) {
            _patches(c, seed, dy); // Scheckig
        } else if (m == 7) {
            _freckles(c, seed, dy); // Sommersprossen
        }

        _badge(c, badge(dna), dy);
        return c;
    }

    function _set(bytes memory c, uint256 x, uint256 y, uint256 dy, uint8 v) internal pure {
        if (x > 31 || y + dy > 31) return;
        uint256 i = ((y + dy) << 5) + x;
        if (uint8(c[i]) == FUR) c[i] = bytes1(v);
    }

    function _isFur(bytes memory c, uint256 x, uint256 y, uint256 dy) internal pure returns (bool) {
        return x <= 31 && y + dy <= 31 && uint8(c[((y + dy) << 5) + x]) == FUR;
    }

    /// @dev Pixel-Hash fuer Rauschen (billig, kein keccak pro Pixel)
    function _h(uint256 s, uint256 x, uint256 y) internal pure returns (uint256 v) {
        unchecked {
            v = (s ^ (x * 0x9E3779B1) ^ (y * 0x85EBCA77)) & 0xffffffff;
            v = ((v ^ (v >> 15)) * 0x2C1B3C6D) & 0xffffffff;
            v = ((v ^ (v >> 12)) * 0x297A2D39) & 0xffffffff;
            v ^= v >> 15;
        }
    }

    /// @dev Kreis um (cx, cy) mit Radius^2 <= r2
    function _disc(bytes memory c, uint256 cx, uint256 cy, uint256 r2, uint8 v, uint256 dy) internal pure {
        for (uint256 y = cy > 3 ? cy - 3 : 0; y <= cy + 3; ++y) {
            for (uint256 x = cx > 3 ? cx - 3 : 0; x <= cx + 3; ++x) {
                uint256 ddx = x > cx ? x - cx : cx - x;
                uint256 ddy = y > cy ? y - cy : cy - y;
                if (ddx * ddx + ddy * ddy <= r2) _set(c, x, y, dy, v);
            }
        }
    }

    /// @dev Augen (3x3 bei x 11/18, y 11) mit 1 Pixel Rand und Mund bleiben frei, damit das Gesicht lesbar bleibt
    function _face(uint256 x, uint256 y) internal pure returns (bool) {
        bool eyes = y >= 10 && y <= 14 && ((x >= 10 && x <= 14) || (x >= 17 && x <= 21));
        return eyes || (y >= 15 && y <= 19 && x >= 13 && x <= 18);
    }

    /// @dev Flecken auf einem zufaellig verschobenen Raster: gleichmaessig verteilt, aber jedes Pet anders.
    ///      Je Rasterzelle (step x step) mit `density` % ein Fleck an zufaelliger Stelle der Zelle.
    function _spots(bytes memory c, uint256 seed, uint256 step, uint256 density, uint256 r2, uint8 v, uint256 dy) internal pure {
        for (uint256 y0 = 5; y0 < 30; y0 += step) {
            for (uint256 x0 = 6; x0 < 30; x0 += step) {
                uint256 h = _h(seed, x0, y0);
                if (h % 100 >= density) continue;
                uint256 x = x0 + (h >> 8) % (step - 1);
                uint256 y = y0 + (h >> 12) % (step - 1);
                if (!_face(x, y)) _disc(c, x, y, r2, v, dy);
            }
        }
    }

    /// @dev Leopard: Ringe (Fleckfarbe) mit dunklem Kern, auf einem Raster wie _spots
    function _rosettes(bytes memory c, uint256 seed, uint256 dy) internal pure {
        for (uint256 cy = 7; cy < 29; cy += 5) {
            for (uint256 cx = 7; cx < 28; cx += 5) {
                uint256 h = _h(seed, cx, cy);
                if (h % 100 >= 65) continue;
                uint256 x0 = cx + (h >> 8) % 3;
                uint256 y0 = cy + (h >> 12) % 3;
                if (_face(x0, y0)) continue;
                _set(c, x0, y0, dy, DARK);
                for (uint256 y = y0 - 2; y <= y0 + 2; ++y) {
                    for (uint256 x = x0 - 2; x <= x0 + 2; ++x) {
                        uint256 ddx = x > x0 ? x - x0 : x0 - x;
                        uint256 ddy = y > y0 ? y - y0 : y0 - y;
                        uint256 d2 = ddx * ddx + ddy * ddy;
                        // offener Ring: ein paar Pixel fehlen, je nach Hash
                        if (d2 >= 2 && d2 <= 4 && (h >> (16 + x + 2 - x0 + 5 * (y + 2 - y0))) & 3 != 0) _set(c, x, y, dy, SPOT);
                    }
                }
            }
        }
    }

    /// @dev Grosse, unregelmaessige Flecken: Rand per Pixel-Hash ausgefranst
    function _blobs(bytes memory c, uint256 rnd, uint256 seed, uint256 n, uint256 dy) internal pure {
        for (uint256 k = 0; k < n; ++k) {
            uint256 b = rnd >> (16 + k * 20);
            uint256 cx = 8 + (b & 31) % 17;
            uint256 cy = 8 + ((b >> 5) & 31) % 20;
            uint256 r2 = 5 + ((b >> 10) & 15) % 9;
            for (uint256 y = cy > 4 ? cy - 4 : 0; y <= cy + 4; ++y) {
                for (uint256 x = cx > 4 ? cx - 4 : 0; x <= cx + 4; ++x) {
                    uint256 ddx = x > cx ? x - cx : cx - x;
                    uint256 ddy = y > cy ? y - cy : cy - y;
                    if (ddx * ddx + ddy * ddy + (_h(seed, x, y) % 5) <= r2 + 2) _set(c, x, y, dy, SPOT);
                }
            }
        }
    }

    /// @dev Streifen: Abstand `period`, Breite `width`, Neigung und Welle je Zeile aus der DNA.
    ///      Kopfmitte (Augen/Mund) bleibt frei, damit das Gesicht lesbar bleibt.
    function _stripes(bytes memory c, uint256 rnd, uint256 period, uint256 width, uint8 v, uint256 dy) internal pure {
        uint256 slope = (rnd >> 4) % 3; // 0 senkrecht, 1/2 schraeg
        uint256 phase = (rnd >> 8) % period;
        for (uint256 y = 0; y < 32; ++y) {
            uint256 wob = (rnd >> (16 + 2 * y)) & 1;
            for (uint256 x = 0; x < 32; ++x) {
                if (_face(x, y)) continue;
                if ((x + (y * slope) / 2 + phase + wob) % period < width) _set(c, x, y, dy, v);
            }
        }
    }

    /// @dev Sattel: grosser Fleck auf dem Ruecken, dazu eine Kappe auf dem Kopf
    function _saddle(bytes memory c, uint256 rnd, uint256 dy) internal pure {
        uint256 cx = 14 + (rnd >> 4) % 4;
        uint256 cy = 22 + (rnd >> 6) % 3;
        uint256 rx = 3 + (rnd >> 8) % 3;
        for (uint256 y = cy - 3; y <= cy + 3; ++y) {
            for (uint256 x = cx - rx; x <= cx + rx; ++x) {
                uint256 ddx = x > cx ? x - cx : cx - x;
                uint256 ddy = y > cy ? y - cy : cy - y;
                if (ddx * ddx * 9 + ddy * ddy * rx * rx <= 9 * rx * rx) _set(c, x, y, dy, SPOT);
            }
        }
        if ((rnd >> 10) & 1 == 1) {
            for (uint256 y = 6; y <= 9; ++y) for (uint256 x = 9; x <= 22; ++x) _set(c, x, y, dy, SPOT);
        }
    }

    /// @dev Scheckig: 2x2-Felder per Hash -> unregelmaessige Platten
    function _patches(bytes memory c, uint256 seed, uint256 dy) internal pure {
        for (uint256 y = 0; y < 32; ++y) {
            for (uint256 x = 0; x < 32; ++x) {
                if (_h(seed, x >> 1, y >> 1) % 100 < 30 + (_h(seed, x >> 2, y >> 2) % 25)) _set(c, x, y, dy, SPOT);
            }
        }
    }

    /// @dev Sommersprossen auf Wangen und Nase
    function _freckles(bytes memory c, uint256 seed, uint256 dy) internal pure {
        for (uint256 y = 14; y <= 17; ++y) {
            for (uint256 x = 8; x <= 23; ++x) {
                if ((x > 12 && x < 19 && y > 14) || _h(seed, x, y) % 100 >= 30) continue;
                _set(c, x, y, dy, SPOT);
            }
        }
    }

    function _badge(bytes memory c, uint8 b, uint256 dy) internal pure {
        if (b == 1) {
            // Socken: weisse Pfoten
            for (uint256 y = 27; y <= 29; ++y) for (uint256 x = 8; x <= 23; ++x) _set(c, x, y, dy, WHITE);
        } else if (b == 2) {
            // Augenringe: helles Fell um beide Augen (Augen werden danach darueber gestempelt)
            for (uint256 y = 10; y <= 14; ++y) {
                for (uint256 x = 10; x <= 21; ++x) if (x < 15 || x > 16) _set(c, x, y, dy, 3);
            }
        } else if (b == 3) {
            // Blesse: weisser Streifen auf der Stirn
            for (uint256 y = 6; y <= 10; ++y) for (uint256 x = 15; x <= 16; ++x) _set(c, x, y, dy, WHITE);
        } else if (b == 4) {
            // Schwanzspitze: oberste 2 Fell-Zeilen rechts vom Koerper (jede Schwanzform anders hoch)
            uint256 top = 32;
            for (uint256 y = 8; y < 30 && top == 32; ++y) {
                for (uint256 x = 25; x < 32; ++x) {
                    if (_isFur(c, x, y, dy)) {
                        top = y;
                        break;
                    }
                }
            }
            for (uint256 y = top; y <= top + 2 && y < 32; ++y) for (uint256 x = 25; x < 32; ++x) _set(c, x, y, dy, WHITE);
        } else if (b == 5) {
            // Ohrenspitzen
            for (uint256 y = 0; y <= 5; ++y) for (uint256 x = 0; x < 32; ++x) _set(c, x, y, dy, SPOT);
        } else if (b == 6) {
            // Brustlatz
            for (uint256 y = 20; y <= 23; ++y) for (uint256 x = 12; x <= 19; ++x) _set(c, x, y, dy, WHITE);
        }
    }

    // ------------------------------------------------------------------ Hilfen

    function _rgb(bytes memory t, uint256 i) internal pure returns (uint256) {
        return (uint256(uint8(t[i * 3])) << 16) | (uint256(uint8(t[i * 3 + 1])) << 8) | uint256(uint8(t[i * 3 + 2]));
    }

    function _luma(uint256 rgb) internal pure returns (uint256) {
        return (2 * ((rgb >> 16) & 0xff) + 5 * ((rgb >> 8) & 0xff) + (rgb & 0xff)) / 8;
    }

    function _shift(uint256 rgb, int256[3] memory d) internal pure returns (uint256 out) {
        for (uint256 k = 0; k < 3; ++k) {
            int256 v = int256((rgb >> (16 - 8 * k)) & 0xff) + d[k];
            if (v < 0) v = 0;
            if (v > 255) v = 255;
            out |= uint256(v) << (16 - 8 * k);
        }
    }

    /// @dev die unteren n Hex-Ziffern von v
    function _hex(uint256 v, uint256 n) internal pure returns (string memory) {
        bytes memory s = new bytes(n);
        for (uint256 k = 0; k < n; ++k) {
            uint256 d = (v >> (4 * (n - 1 - k))) & 15;
            s[k] = bytes1(uint8(d < 10 ? 48 + d : 87 + d));
        }
        return string(s);
    }

    function _attr(string memory k, string memory v) internal pure returns (string memory) {
        return string.concat('{"trait_type":"', k, '","value":"', v, '"},');
    }

    function _pick(uint256 i, string memory list) internal pure returns (string memory) {
        bytes memory b = bytes(list);
        uint256 start;
        uint256 n;
        for (uint256 j = 0; j <= b.length; ++j) {
            if (j == b.length || b[j] == "|") {
                if (n == i) {
                    bytes memory out = new bytes(j - start);
                    for (uint256 k = 0; k < out.length; ++k) out[k] = b[start + k];
                    return string(out);
                }
                ++n;
                start = j + 1;
            }
        }
        return "";
    }
}

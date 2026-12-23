// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title PetDecor – Hintergruende, Cosmetics, Rahmen fuer PetRenderer
/// @dev Ausgelagert, weil PetRenderer sonst ueber dem 24-KB-Limit pro Contract (EIP-170) laege.
contract PetDecor {
    // ------------------------------------------------------------------ Cosmetics (IDs wie im Deploy-Script)

    function cosmetic(uint256 id) external pure returns (string memory) {
        if (id == 1) {
            return '<g><rect x="152" y="32" width="96" height="74" rx="8" fill="#2b2340"/><rect x="152" y="84" width="96" height="14" fill="#e63946"/><ellipse cx="200" cy="108" rx="78" ry="14" fill="#2b2340"/><rect x="162" y="40" width="10" height="40" rx="5" fill="#fff" opacity=".15"/></g>';
        }
        if (id == 2) {
            return '<g fill="#1a1a2e"><rect x="130" y="170" width="60" height="40" rx="15"/><rect x="210" y="170" width="60" height="40" rx="15"/></g><path d="M190 182Q200 174 210 182" fill="none" stroke="#1a1a2e" stroke-width="6"/><path d="M142 181H160M222 181H240" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".6"/>';
        }
        if (id == 3) {
            return '<path d="M146 116L150 62L175 88L200 50L225 88L250 62L254 116Z" fill="#ffd23f" stroke="#b8860b" stroke-width="4" stroke-linejoin="round"/><circle cx="200" cy="94" r="8" fill="#e63946"/><circle cx="166" cy="104" r="5" fill="#4cc9f0"/><circle cx="234" cy="104" r="5" fill="#4cc9f0"/>';
        }
        if (id == 4) {
            return '<g fill="#e63946" stroke="#9d0208" stroke-width="4" stroke-linejoin="round"><path d="M236 282L258 334L232 338L222 288Z"/><path d="M120 262Q200 292 280 262L284 284Q200 316 116 284Z"/></g><path d="M140 276Q200 298 260 276" fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="10 12" opacity=".7"/>';
        }
        return "";
    }

    function wings() external pure returns (string memory) {
        return '<g fill="#fff" stroke="#c9c3e6" stroke-width="4"><path d="M132 290C60 236 34 296 66 322C38 344 82 380 132 350Z"><animateTransform attributeName="transform" type="rotate" values="0 132 320;-10 132 320;0 132 320" dur="1.2s" repeatCount="indefinite"/></path><path d="M268 290C340 236 366 296 334 322C362 344 318 380 268 350Z"><animateTransform attributeName="transform" type="rotate" values="0 268 320;10 268 320;0 268 320" dur="1.2s" repeatCount="indefinite"/></path></g>';
    }

    // ------------------------------------------------------------------ Hintergrund

    /// @notice Retro-Hintergrund im 32x32-Raster des Pets: Himmel, Boden, ein paar Deko-Pixel.
    ///         0 Sonnenuntergang, 1 Minzwiese, 2 Sternennacht, 3 Zuckerwatte, 4 Ozean, 5 Creme, 6 Schnee (selten).
    /// @dev Liegt hier statt im PetRenderer, weil der am 24-KB-Limit (EIP-170) ist.
    function background(uint8 b) external pure returns (string memory) {
        string memory deco = b == 0
            ? '<rect x="23" y="3" width="5" height="5" fill="#ffe7a0"/><rect x="22" y="4" width="7" height="3" fill="#ffe7a0"/>'
            : b == 1
                ? '<g fill="#4fa35e"><rect x="3" y="28" width="1" height="1"/><rect x="5" y="27" width="1" height="2"/><rect x="26" y="28" width="1" height="1"/><rect x="28" y="27" width="1" height="2"/></g>'
                : b == 2
                    ? '<g fill="#fff"><rect x="3" y="3" width="1" height="1"/><rect x="9" y="5" width="1" height="1"/><rect x="27" y="2" width="1" height="1"/><rect x="24" y="8" width="1" height="1"/><rect x="5" y="12" width="1" height="1"/><rect x="29" y="14" width="1" height="1"/></g><rect x="23" y="3" width="4" height="4" fill="#fff6c7"/><rect x="25" y="2" width="3" height="4" fill="#1d2150"/>'
                    : b == 3
                        ? '<g fill="#fff"><rect x="2" y="4" width="6" height="2"/><rect x="3" y="3" width="3" height="1"/><rect x="23" y="7" width="7" height="2"/><rect x="25" y="6" width="3" height="1"/></g>'
                        : b == 4
                            ? '<g fill="#e6f7ff"><rect x="4" y="10" width="1" height="1"/><rect x="5" y="6" width="1" height="1"/><rect x="27" y="9" width="1" height="1"/><rect x="26" y="4" width="2" height="2"/></g>'
                            : b == 5
                                ? '<g><rect x="4" y="5" width="1" height="1" fill="#ff8fb1"/><rect x="27" y="7" width="1" height="1" fill="#86c5ff"/><rect x="6" y="20" width="1" height="1" fill="#ffc93c"/><rect x="25" y="18" width="1" height="1" fill="#7fe0c0"/></g>'
                                : _snow();
        return string.concat(
            '<rect width="32" height="32" fill="',
            _pick(b, "#ffb48a|#c8f2dc|#1d2150|#ffd6ec|#9fdcff|#fff1d6|#b9cde6"),
            '"/><rect y="29" width="32" height="3" fill="',
            _pick(b, "#c97b5a|#6cc47a|#3a3f7a|#e6b3e6|#3f8fd0|#e6c99a|#f4f8ff"),
            '"/>',
            deco
        );
    }

    /// @dev Schnee: verschneite Tanne links, Schneehaufen, zwei Flocken-Ebenen fallen versetzt in Schleife
    function _snow() internal pure returns (string memory) {
        return string.concat(
            '<rect x="2" y="27" width="7" height="2" fill="#f4f8ff"/><rect x="24" y="28" width="6" height="1" fill="#f4f8ff"/>',
            '<g fill="#2f6b4f"><rect x="4" y="19" width="3" height="2"/><rect x="3" y="21" width="5" height="2"/><rect x="2" y="23" width="7" height="2"/></g>',
            '<rect x="5" y="25" width="1" height="2" fill="#6b4a2b"/><g fill="#fff"><rect x="5" y="18" width="1" height="1"/><rect x="3" y="21" width="2" height="1"/><rect x="2" y="23" width="2" height="1"/><rect x="7" y="23" width="2" height="1"/></g>',
            '<g fill="#fff"><animateTransform attributeName="transform" type="translate" values="0 -8;0 24" dur="5s" repeatCount="indefinite"/>',
            '<rect x="11" y="2" width="1" height="1"/><rect x="20" y="6" width="1" height="1"/><rect x="28" y="1" width="1" height="1"/><rect x="15" y="9" width="1" height="1"/><rect x="25" y="12" width="1" height="1"/></g>',
            '<g fill="#fff" opacity=".7"><animateTransform attributeName="transform" type="translate" values="0 -16;0 16" dur="7s" repeatCount="indefinite"/>',
            '<rect x="9" y="5" width="1" height="1"/><rect x="18" y="1" width="1" height="1"/><rect x="30" y="7" width="1" height="1"/><rect x="22" y="10" width="1" height="1"/><rect x="13" y="13" width="1" height="1"/></g>'
        );
    }

    function sparkles() external pure returns (string memory) {
        return '<g fill="#fff"><path d="M60 80l6 14 14 6-14 6-6 14-6-14-14-6 14-6z"><animate attributeName="opacity" values="1;.2;1" dur="1.6s" repeatCount="indefinite"/></path><path d="M335 120l5 11 11 5-11 5-5 11-5-11-11-5 11-5z"><animate attributeName="opacity" values=".2;1;.2" dur="1.8s" repeatCount="indefinite"/></path><path d="M320 320l4 9 9 4-9 4-4 9-4-9-9-4 9-4z"><animate attributeName="opacity" values="1;.3;1" dur="2.2s" repeatCount="indefinite"/></path></g>';
    }

    /// @notice Stufe "Mythisch" (Lv 50), Koordinaten im 32x32-Raster des Pets.
    /// @param front false: goldenes Licht + drehende Strahlen hinter dem Pet; true: Heiligenschein + aufsteigende Funken
    function mythic(bool front) external pure returns (string memory) {
        if (!front) {
            return '<defs><radialGradient id="myg"><stop offset="0" stop-color="#fff4c9" stop-opacity=".9"/><stop offset=".5" stop-color="#ffc83d" stop-opacity=".45"/><stop offset="1" stop-color="#ffc83d" stop-opacity="0"/></radialGradient></defs>'
                '<g opacity=".45" fill="#ffe08a"><animateTransform attributeName="transform" type="rotate" from="0 16 18" to="360 16 18" dur="14s" repeatCount="indefinite"/>'
                '<path d="M16 18L14.8 0h2.4zM16 18L33 16.8v2.4zM16 18L17.2 36h-2.4zM16 18L-1 19.2v-2.4z"/>'
                '<path d="M16 18L14.8 0h2.4zM16 18L33 16.8v2.4zM16 18L17.2 36h-2.4zM16 18L-1 19.2v-2.4z" transform="rotate(45 16 18)"/></g>'
                '<circle cx="16" cy="18" r="14" fill="url(#myg)"><animate attributeName="r" values="12;15;12" dur="2.4s" repeatCount="indefinite"/></circle>';
        }
        return '<ellipse cx="16" cy="1.6" rx="5" ry="1.3" fill="none" stroke="#ffd84d" stroke-width=".9"><animate attributeName="cy" values="1.6;0.9;1.6" dur="1.8s" repeatCount="indefinite"/></ellipse>'
            '<g fill="#fff4c9">'
            '<rect x="4" y="28" width=".9" height=".9"><animate attributeName="y" values="28;6" dur="2.6s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0" dur="2.6s" repeatCount="indefinite"/></rect>'
            '<rect x="27" y="26" width=".9" height=".9"><animate attributeName="y" values="26;4" dur="3.1s" begin=".7s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0" dur="3.1s" begin=".7s" repeatCount="indefinite"/></rect>'
            '<rect x="8" y="24" width=".7" height=".7" fill="#ffd84d"><animate attributeName="y" values="24;3" dur="2.2s" begin="1.3s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0" dur="2.2s" begin="1.3s" repeatCount="indefinite"/></rect>'
            '<rect x="23" y="29" width=".7" height=".7" fill="#ffd84d"><animate attributeName="y" values="29;7" dur="2.8s" begin=".3s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0" dur="2.8s" begin=".3s" repeatCount="indefinite"/></rect>'
            '<rect x="15" y="30" width=".8" height=".8"><animate attributeName="y" values="30;10" dur="3.4s" begin="1.9s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0" dur="3.4s" begin="1.9s" repeatCount="indefinite"/></rect>'
            "</g>";
    }

    /// @notice Seltenheits-Rahmen + Badge -> Seltenheit ist im Bild selbst sichtbar (auf jedem Marktplatz)
    // ------------------------------------------------------------------ Grab (verhungertes Pet)

    /// @notice Teile des Grab-Bilds: 0 CSS fuer den Geist (blasse Farben), 1 Szene (Nachtfriedhof mit kleinem
    ///         Grabstein, unter dem Geist), 2 oeffnende Gruppe des Geists (kleiner, schwebt ruhig ueber dem Grabstein, Heiligenschein).
    function grave(uint8 part) external pure returns (string memory) {
        if (part == 0) return ".gh rect{fill:#e4ebff}.gh .c1{fill:#7f88c9}.gh .c8{fill:#3b3470}.gh .c6{fill:#c9cff5}";
        if (part == 1)
            return string.concat(
                '<rect width="32" height="32" fill="#191c38"/><rect y="19" width="32" height="10" fill="#22264d"/>',
                '<g fill="#f4f0c8"><rect x="24" y="3" width="4" height="4"/><rect x="25" y="2" width="2" height="6"/><rect x="23" y="4" width="6" height="2"/></g><rect x="25" y="4" width="1" height="1" fill="#d9d4a8"/>',
                '<g fill="#fff"><rect x="4" y="4" width="1" height="1"/><rect x="11" y="2" width="1" height="1"/><rect x="18" y="6" width="1" height="1"/><rect x="29" y="11" width="1" height="1"/><rect x="2" y="12" width="1" height="1"/></g>',
                '<g fill="#2f3566"><rect x="4" y="21" width="1" height="8"/><rect x="2" y="23" width="5" height="1"/><rect x="27" y="22" width="1" height="7"/><rect x="25" y="24" width="5" height="1"/></g>',
                '<rect y="29" width="32" height="3" fill="#243a2e"/><g fill="#3f6b4a"><rect x="3" y="28" width="1" height="1"/><rect x="8" y="28" width="1" height="1"/><rect x="23" y="28" width="1" height="1"/><rect x="29" y="28" width="1" height="1"/></g>',
                '<g fill="#2a2440"><rect x="13" y="19" width="6" height="1"/><rect x="12" y="20" width="8" height="1"/><rect x="11" y="21" width="10" height="8"/><rect x="10" y="28" width="12" height="2"/></g>',
                '<rect x="13" y="20" width="6" height="1" fill="#8c8fae"/><rect x="12" y="21" width="8" height="7" fill="#8c8fae"/><rect x="11" y="28" width="10" height="1" fill="#5b5e7c"/>',
                '<g fill="#b8bbd6"><rect x="13" y="20" width="2" height="1"/><rect x="12" y="21" width="1" height="6"/></g><rect x="19" y="21" width="1" height="7" fill="#6a6d8c"/>',
                '<g fill="#4b4e6e"><rect x="15" y="22" width="2" height="5"/><rect x="13" y="23" width="6" height="1"/></g>',
                '<rect y="25" width="32" height="3" fill="#c9d2ff" opacity=".1"/>'
            );
        return '<g class="gh" transform="translate(6 -.5) scale(.62)" opacity=".85"><ellipse cx="16" cy="3" rx="5" ry="1.4" fill="none" stroke="#ffe680" stroke-width=".9"><animate attributeName="cy" values="3;4" dur="1.2s" calcMode="discrete" repeatCount="indefinite"/></ellipse>';
    }

    function frame(uint8 tier) external pure returns (string memory) {
        if (tier == 0) return "";
        string memory c = _pick(tier, "|#4cc9f0|#b15cff|#ffc83d");
        string memory w = _pick(tier, "|74|70|118");
        return string.concat(
            '<rect x="5" y="5" width="390" height="390" rx="22" fill="none" stroke="',
            c,
            '" stroke-width="8"',
            tier == 3 ? '><animate attributeName="stroke-opacity" values="1;.55;1" dur="2s" repeatCount="indefinite"/></rect>' : "/>",
            '<rect x="16" y="16" width="',
            w,
            '" height="26" rx="13" fill="',
            c,
            '"/><text x="',
            _pick(tier, "|53|51|75"),
            '" y="34" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" font-weight="700" fill="#1f1d2e">',
            _pick(tier, "|RARE|EPIC|LEGENDARY"),
            "</text>"
        );
    }

    function _pick(uint256 i, string memory list) internal pure returns (string memory) {
        bytes memory b = bytes(list);
        uint256 start;
        uint256 n;
        for (uint256 j = 0; j <= b.length; ++j) {
            if (j == b.length || b[j] == "|") {
                if (n == i) {
                    bytes memory out = new bytes(j - start);
                    for (uint256 k = 0; k < out.length; ++k) {
                        out[k] = b[start + k];
                    }
                    return string(out);
                }
                ++n;
                start = j + 1;
            }
        }
        return "";
    }
}

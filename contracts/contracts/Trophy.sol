// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC721Enumerable} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721Enumerable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";

interface ITokenBound {
    function token() external view returns (uint256 chainId, address tokenContract, uint256 tokenId);
}

/// @title Trophy – Siegerurkunden als Soulbound Token (ERC-5192-artig)
/// @notice Wird ins TBA des Gewinner-Pets gemintet. Nicht handelbar -> nachweisbare Historie des Pets.
///         Bild: pixelige Pergament-Urkunde mit Wachssiegel, komplett on-chain als SVG.
///         Da das TBA am Pet haengt, wandert die Urkunde beim Verkauf des Pets trotzdem mit.
///         Einzige Ausnahme vom Soulbound: Migration bei Fusion (nur PetNFT).
contract Trophy is ERC721Enumerable, Ownable {
    using Strings for uint256;

    struct Info {
        uint64 tournamentId;
        bytes8 zone; // Geohash-Praefix
        uint64 timestamp;
        uint16 entrants;
    }

    address public minter; // Arena
    address public migrator; // PetNFT
    mapping(uint256 => Info) public info;
    uint256 private _nextId = 1;
    bool private _migrating;
    /// @notice Umzug vom alten Contract abgeschlossen -> importTrophy gesperrt
    bool public migrationClosed;

    /// @dev ERC-5192
    event Locked(uint256 tokenId);

    error Soulbound();
    error NotAuthorized();
    error MigrationClosed();

    constructor() ERC721("BDL Pet Trophy", "BTRO") Ownable(msg.sender) {}

    function setRoles(address minter_, address migrator_) external onlyOwner {
        minter = minter_;
        migrator = migrator_;
    }

    function mint(address to, uint64 tournamentId, bytes8 zone, uint16 entrants) external returns (uint256 id) {
        if (msg.sender != minter) revert NotAuthorized();
        id = _nextId++;
        info[id] = Info(tournamentId, zone, uint64(block.timestamp), entrants);
        _mint(to, id);
        emit Locked(id);
    }

    /// @notice Urkunde aus dem alten Contract uebernehmen (gleiche Daten, neues TBA). Nur Owner, nur vor `closeMigration`.
    function importTrophy(address to, Info calldata i) external onlyOwner returns (uint256 id) {
        if (migrationClosed) revert MigrationClosed();
        id = _nextId++;
        info[id] = i;
        _mint(to, id);
        emit Locked(id);
    }

    function closeMigration() external onlyOwner {
        migrationClosed = true;
    }

    /// @notice Alle Trophaeen von `from` nach `to` (Fusion: TBA des verbrannten -> TBA des behaltenen Pets).
    function migrate(address from, address to) external {
        if (msg.sender != migrator) revert NotAuthorized();
        _migrating = true;
        for (uint256 n = balanceOf(from); n > 0; --n) {
            _transfer(from, to, tokenOfOwnerByIndex(from, n - 1));
        }
        _migrating = false;
    }

    /// @dev ERC-5192: immer gesperrt
    function locked(uint256 tokenId) external view returns (bool) {
        _requireOwned(tokenId);
        return true;
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0) && !_migrating) revert Soulbound();
        return super._update(to, tokenId, auth);
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        Info memory i = info[id];
        uint256 petId = _petOf(ownerOf(id));
        string memory json = string.concat(
            '{"name":"Siegerurkunde #',
            id.toString(),
            '","description":"Siegerurkunde Turnier #',
            uint256(i.tournamentId).toString(),
            '","image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(svg(id))),
            '","attributes":[{"trait_type":"Turnier","value":',
            uint256(i.tournamentId).toString(),
            '},{"trait_type":"Zone","value":"',
            _zoneString(i.zone),
            '"},{"trait_type":"Teilnehmer","value":',
            uint256(i.entrants).toString(),
            '},{"trait_type":"Pet","value":',
            petId.toString(),
            '},{"display_type":"date","trait_type":"Datum","value":',
            uint256(i.timestamp).toString(),
            "}]}"
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    /// @notice Urkunde als Pixel-SVG: Pergament-Rolle, Zierrahmen, Lorbeer, Wachssiegel mit Pokal
    function svg(uint256 id) public view returns (string memory) {
        Info memory i = info[id];
        uint256 petId = _petOf(ownerOf(id));
        return string.concat(
            _svgFrame(),
            '<g font-family="Courier New,monospace" text-anchor="middle" fill="#4a2511">',
            '<text x="80" y="25" font-size="9" font-weight="700">SIEGERURKUNDE</text>',
            '<text x="80" y="33" font-size="5" fill="#8a5a2b">~ BDL Pets Arena ~</text>',
            unicode'<text x="80" y="47" font-size="5">Hiermit wird verkündet, dass</text>',
            string.concat('<text x="80" y="58" font-size="8" font-weight="700" fill="#9b1c1c">Pet #', petId.toString(), "</text>"),
            string.concat(
                '<text x="80" y="69" font-size="5">das Turnier #',
                uint256(i.tournamentId).toString(),
                " in Zone ",
                _zoneString(i.zone),
                "</text>"
            ),
            string.concat(
                '<text x="80" y="77" font-size="5">gegen ', uint256(i.entrants).toString(), " Teilnehmer gewonnen hat.</text>"
            ),
            string.concat('<text x="40" y="96" font-size="5" fill="#6b3d1a">', _date(i.timestamp), "</text>"),
            "</g>",
            _seal(),
            "</svg>"
        );
    }

    /// @dev Pergament mit Rollen, Zinnen-Rand und Ecken-Ornamenten (160x120 Pixel)
    function _svgFrame() internal pure returns (string memory) {
        return string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120" shape-rendering="crispEdges">',
            '<rect width="160" height="120" fill="#1b1430"/>',
            // Rollen oben/unten
            '<rect x="6" y="4" width="148" height="8" fill="#b8874a"/><rect x="6" y="4" width="148" height="2" fill="#d9ae6e"/>',
            '<rect x="6" y="108" width="148" height="8" fill="#b8874a"/><rect x="6" y="114" width="148" height="2" fill="#8a5a2b"/>',
            '<rect x="4" y="5" width="2" height="6" fill="#8a5a2b"/><rect x="154" y="5" width="2" height="6" fill="#8a5a2b"/>',
            '<rect x="4" y="109" width="2" height="6" fill="#8a5a2b"/><rect x="154" y="109" width="2" height="6" fill="#8a5a2b"/>',
            // Pergament + Zierrahmen
            '<rect x="10" y="11" width="140" height="98" fill="#ecd9a8"/>',
            '<rect x="10" y="11" width="2" height="98" fill="#d8bf85"/><rect x="148" y="11" width="2" height="98" fill="#d8bf85"/>',
            '<rect x="14" y="14" width="132" height="92" fill="none" stroke="#8a5a2b" stroke-width="1"/>',
            '<rect x="16" y="16" width="128" height="88" fill="none" stroke="#c9a15f" stroke-width="1" stroke-dasharray="2 2"/>',
            '<rect x="13" y="13" width="3" height="3" fill="#9b1c1c"/><rect x="144" y="13" width="3" height="3" fill="#9b1c1c"/>',
            '<rect x="13" y="104" width="3" height="3" fill="#9b1c1c"/><rect x="144" y="104" width="3" height="3" fill="#9b1c1c"/>',
            // Lorbeer links/rechts vom Titel
            '<g fill="#4f7a2a"><rect x="26" y="19" width="2" height="2"/><rect x="24" y="21" width="2" height="2"/>',
            '<rect x="23" y="23" width="2" height="2"/><rect x="24" y="25" width="2" height="2"/><rect x="28" y="22" width="2" height="2"/>',
            '<rect x="132" y="19" width="2" height="2"/><rect x="134" y="21" width="2" height="2"/><rect x="135" y="23" width="2" height="2"/>',
            '<rect x="134" y="25" width="2" height="2"/><rect x="130" y="22" width="2" height="2"/></g>',
            // Trennlinie
            '<rect x="50" y="37" width="60" height="1" fill="#8a5a2b"/><rect x="78" y="36" width="4" height="3" fill="#9b1c1c"/>',
            // Unterschriftslinie
            '<rect x="22" y="98" width="36" height="1" fill="#8a5a2b"/>'
        );
    }

    /// @dev Rotes Wachssiegel (Pixel-Kreis) mit goldenem Pokal und zwei Baendern
    function _seal() internal pure returns (string memory) {
        return string.concat(
            '<g transform="translate(112 82)">',
            '<rect x="5" y="16" width="5" height="12" fill="#b3202a"/><rect x="16" y="16" width="5" height="12" fill="#8f1820"/>',
            '<rect x="5" y="27" width="2" height="2" fill="#ecd9a8"/><rect x="19" y="27" width="2" height="2" fill="#ecd9a8"/>',
            '<g fill="#c62832"><rect x="8" y="0" width="10" height="2"/><rect x="5" y="2" width="16" height="2"/>',
            '<rect x="3" y="4" width="20" height="3"/><rect x="2" y="7" width="22" height="8"/><rect x="3" y="15" width="20" height="3"/>',
            '<rect x="5" y="18" width="16" height="2"/><rect x="8" y="20" width="10" height="2"/></g>',
            '<rect x="5" y="3" width="4" height="2" fill="#e2545c"/><rect x="3" y="6" width="2" height="4" fill="#e2545c"/>',
            '<g fill="#ffc93c"><rect x="8" y="5" width="10" height="2"/><rect x="9" y="7" width="8" height="4"/>',
            '<rect x="6" y="6" width="2" height="3"/><rect x="18" y="6" width="2" height="3"/><rect x="11" y="11" width="4" height="3"/>',
            '<rect x="9" y="14" width="8" height="2"/></g><rect x="10" y="7" width="2" height="3" fill="#fff3c4"/>',
            "</g>"
        );
    }

    /// @dev Unix-Zeit -> "T.M.JJJJ" (Algorithmus von H. Hinnant, nur Tage)
    function _date(uint64 ts) internal pure returns (string memory) {
        int256 z = int256(uint256(ts / 1 days)) + 719468;
        int256 era = z / 146097;
        int256 doe = z - era * 146097;
        int256 yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
        int256 doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        int256 mp = (5 * doy + 2) / 153;
        int256 d = doy - (153 * mp + 2) / 5 + 1;
        int256 m = mp < 10 ? mp + 3 : mp - 9;
        int256 y = yoe + era * 400 + (m <= 2 ? int256(1) : int256(0));
        return string.concat(uint256(d).toString(), ".", uint256(m).toString(), ".", uint256(y).toString());
    }

    /// @dev Pet-Nummer aus dem Besitzer (TBA, ERC-6551); 0 falls kein TBA
    function _petOf(address owner_) internal view returns (uint256 petId) {
        if (owner_.code.length == 0) return 0;
        try ITokenBound(owner_).token() returns (uint256, address, uint256 tokenId) {
            return tokenId;
        } catch {
            return 0;
        }
    }

    /// @dev bytes8 -> String ohne abschliessende Null-Bytes (sonst ungueltiges JSON)
    function _zoneString(bytes8 z) internal pure returns (string memory) {
        uint256 len;
        while (len < 8 && z[len] != 0) ++len;
        bytes memory out = new bytes(len);
        for (uint256 i = 0; i < len; ++i) out[i] = z[i];
        return string(out);
    }

    function supportsInterface(bytes4 interfaceId) public view override returns (bool) {
        return interfaceId == 0xb45a3c0e /* ERC-5192 */ || super.supportsInterface(interfaceId);
    }
}

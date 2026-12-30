import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import "dotenv/config";

const { BASE_RPC_URL, PRIVATE_KEY } = process.env;
// LOCAL_CHAIN_ID=84532: lokaler Node, der sich wie das oeffentliche Netz ausgibt (App im Modus "base" testen)
const localChainId = Number(process.env.LOCAL_CHAIN_ID ?? 31337);

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      // "paris" = kein PUSH0 -> laeuft auch auf aelteren Nodes
      evmVersion: "paris",
      viaIR: true,
    },
    // PetRenderer liegt knapp am 24-KB-Limit (EIP-170): auf Groesse statt Laufzeit-Gas optimieren.
    // Betrifft nur view-Aufrufe (tokenURI), also keine Gaskosten fuer Spieler.
    overrides: {
      "contracts/PetRenderer.sol": {
        version: "0.8.24",
        settings: { optimizer: { enabled: true, runs: 1 }, evmVersion: "paris", viaIR: true },
      },
    },
  },
  networks: {
    hardhat: { chainId: localChainId, accounts: { count: 40 } },
    localhost: { url: process.env.LOCAL_RPC_URL ?? "http://127.0.0.1:8545", chainId: localChainId },
    // Oeffentliches Spiel-Netz (Testnetz)
    baseSepolia: {
      url: BASE_RPC_URL || "https://sepolia.base.org",
      chainId: 84532,
      accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
    },
  },
  gasReporter: { enabled: process.env.REPORT_GAS === "1" },
};

export default config;

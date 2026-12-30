import "dotenv/config";
import { ethers } from "ethers";

/**
 * Test-ETH von Sepolia (z.B. vom Mining-Faucet) auf Base Sepolia bringen, ueber die offizielle Base-Bridge.
 * Sender und Empfaenger sind der Account in contracts/.env.
 *
 *   npx hardhat run scripts/bridge-eth.ts                       zeigt nur Guthaben und Kosten, sendet nichts
 *   SEND=1 AMOUNT=0.05 npx hardhat run scripts/bridge-eth.ts    schickt 0.05 ETH und wartet auf die Ankunft
 *
 * Optional: SEPOLIA_RPC_URL, BASE_RPC_URL. Zurueck nach Sepolia geht es hiermit nicht.
 */
const L1_RPC = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const L2_RPC = process.env.BASE_RPC_URL || "https://sepolia.base.org";
const L1_BRIDGE = "0xfd0Bf71F60660E2f608ed56e1659C450eB113120";
const L2_BRIDGE = "0x4200000000000000000000000000000000000010";
const ABI = [
  "function OTHER_BRIDGE() view returns (address)",
  "function paused() view returns (bool)",
  "function bridgeETH(uint32 minGasLimit, bytes extraData) payable",
];
const MIN_GAS = 200_000;
const WAIT_MS = 15 * 60_000;
const eth = ethers.formatEther;

async function main() {
  const key = process.env.PRIVATE_KEY;
  if (!key) throw new Error("PRIVATE_KEY fehlt (contracts/.env)");
  const amount = ethers.parseEther(process.env.AMOUNT ?? "0.05");
  if (amount <= 0n) throw new Error("AMOUNT muss groesser als 0 sein");

  const l1 = new ethers.JsonRpcProvider(L1_RPC);
  const l2 = new ethers.JsonRpcProvider(L2_RPC);
  const me = new ethers.Wallet(key, l1);
  const bridge = new ethers.Contract(L1_BRIDGE, ABI, me);

  // Nie an eine falsche Adresse senden: Netze pruefen, und beide Bridge-Haelften muessen aufeinander zeigen
  const [n1, n2] = await Promise.all([l1.getNetwork(), l2.getNetwork()]);
  if (n1.chainId !== 11155111n) throw new Error(`Falsches Startnetz: ${n1.chainId} statt Sepolia (11155111)`);
  if (n2.chainId !== 84532n) throw new Error(`Falsches Zielnetz: ${n2.chainId} statt Base Sepolia (84532)`);
  const [there, back, paused] = await Promise.all([
    bridge.OTHER_BRIDGE() as Promise<string>,
    new ethers.Contract(L2_BRIDGE, ABI, l2).OTHER_BRIDGE() as Promise<string>,
    bridge.paused() as Promise<boolean>,
  ]);
  if (there !== L2_BRIDGE || back !== L1_BRIDGE) throw new Error("Bridge-Adressen passen nicht zusammen, nichts gesendet");
  if (paused) throw new Error("Die Bridge ist gerade pausiert, nichts gesendet");

  const [bal1, bal2, fees] = await Promise.all([l1.getBalance(me.address), l2.getBalance(me.address), l1.getFeeData()]);
  console.log(`Wallet        ${me.address}`);
  console.log(`Sepolia       ${eth(bal1)} ETH`);
  console.log(`Base Sepolia  ${eth(bal2)} ETH`);
  if (bal1 <= amount) throw new Error(`Zu wenig Sepolia-ETH fuer ${eth(amount)} ETH plus Gebuehr`);

  const gas = ((await bridge.bridgeETH.estimateGas(MIN_GAS, "0x", { value: amount })) * 12n) / 10n;
  const maxFee = gas * (fees.maxFeePerGas ?? fees.gasPrice ?? 0n);
  console.log(`Bridge        ${eth(amount)} ETH, Gebuehr hoechstens ${eth(maxFee)} ETH`);
  if (bal1 < amount + maxFee) throw new Error("Zu wenig Sepolia-ETH fuer die Gebuehr, AMOUNT kleiner waehlen");
  if (process.env.SEND !== "1") {
    console.log("Nur geprueft, nichts gesendet. Zum Senden: SEND=1 davorsetzen.");
    return;
  }

  const tx = await bridge.bridgeETH(MIN_GAS, "0x", { value: amount, gasLimit: gas });
  console.log(`Gesendet      https://sepolia.etherscan.io/tx/${tx.hash}`);
  // Ab hier nie einfach nochmal starten: das wuerde ein zweites Mal senden
  console.log("Warte auf Ankunft (meist wenige Minuten). Abbrechen schadet nicht, das ETH kommt trotzdem an.");
  await tx.wait();
  const end = Date.now() + WAIT_MS;
  while (Date.now() < end) {
    const now = await l2.getBalance(me.address).catch(() => bal2); // kurzer RPC-Aussetzer: weiter warten
    if (now >= bal2 + amount) {
      console.log(`✓ Angekommen. Base Sepolia: ${eth(now)} ETH`);
      return;
    }
    await new Promise((r) => setTimeout(r, 5_000));
  }
  console.log("Noch nicht angekommen. NICHT nochmal senden, spaeter das Guthaben ohne SEND=1 pruefen.");
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exitCode = 1;
});

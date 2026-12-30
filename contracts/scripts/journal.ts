import { ethers, network } from "hardhat";
import type { TransactionRequest, TransactionResponse } from "ethers";
import fs from "fs";
import path from "path";
import { SEED_DIR } from "./lib";

/**
 * Journal fuer lange Skripte (Deploy + Import sind einige hundert Transaktionen): Jede Transaktion wird VOR dem Senden
 * signiert und notiert. Nach einem Abbruch das Skript einfach nochmal starten: Bereits bestaetigte Transaktionen werden
 * nicht wiederholt, sondern ihr Ergebnis (auch die Contract-Adresse) wiederverwendet; notierte, aber nie angekommene
 * werden unveraendert nachgereicht. Es geht also nichts doppelt raus.
 *
 * Voraussetzung: Das Skript schickt bei jedem Lauf dieselben Transaktionen (Reihenfolge darf abweichen).
 * Datei: seeds/journal-<chainId>.json (gitignored)
 */
type Entry = { hash: string; nonce: number; raw: string };
type Journal = { genesis: string; label: string; txs: Record<string, Entry> };

const TEST_MNEMONIC = "test test test test test test test test test test test junk"; // oeffentliche Hardhat-Testkonten
const TX_GAS_CAP = 16_777_216n; // EIP-7825
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Oeffentliche RPCs verteilen auf mehrere Nodes; einer kann einen Block hinterherhinken -> kurz warten, nochmal */
export async function retry<T>(fn: () => Promise<T>): Promise<T> {
  const tries = network.name === "baseSepolia" ? 6 : 1;
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(1_500);
    }
  }
}

/** Ab jetzt alle Transaktionen des ersten Kontos ueber das Journal schicken. Rueckgabe: am Ende aufrufen (Journal ablegen). */
export async function enableJournal(label: string): Promise<() => void> {
  const provider = ethers.provider;
  const { chainId } = await provider.getNetwork();
  const file = path.join(SEED_DIR, `journal-${chainId}.json`);
  // Lokale Chains fangen bei jedem Start neu an -> am ersten Block erkennen. Oeffentliche RPCs liefern ihn nicht mehr.
  const genesis = network.name === "baseSepolia" ? `chain-${chainId}` : (await provider.getBlock(0))!.hash!;

  const key = process.env.PRIVATE_KEY;
  if (network.name === "baseSepolia" && !key) throw new Error("PRIVATE_KEY fehlt (contracts/.env)");
  const wallet =
    network.name === "baseSepolia"
      ? new ethers.Wallet(key!, provider)
      : new ethers.Wallet(ethers.HDNodeWallet.fromPhrase(TEST_MNEMONIC).privateKey, provider);

  let journal: Journal = { genesis, label, txs: {} };
  if (fs.existsSync(file)) {
    const old = JSON.parse(fs.readFileSync(file, "utf8")) as Journal;
    if (old.genesis === genesis && old.label === label) journal = old;
    else console.log("Journal gehoert zu einer anderen Chain oder einem anderen Lauf -> beginne von vorn");
    if (journal === old) console.log(`Journal gefunden: ${Object.keys(old.txs).length} Transaktionen, setze fort`);
    else fs.renameSync(file, file.replace(/\.json$/, `.alt-${Date.now()}.json`));
  }
  const save = () => {
    fs.mkdirSync(SEED_DIR, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(journal));
    fs.renameSync(`${file}.tmp`, file); // nie eine halb geschriebene Datei hinterlassen
  };

  const seen = new Map<string, number>();
  let lastNonce = Math.max(-1, ...Object.values(journal.txs).map((e) => e.nonce));
  let reused = 0;
  let sent = 0;

  /** Notierte Transaktion wiederverwenden; null = ist nie angekommen und kann es auch nicht mehr */
  async function reuse(e: Entry): Promise<TransactionResponse | null> {
    let tx = await provider.getTransaction(e.hash);
    if (!tx) {
      try {
        tx = await provider.broadcastTransaction(e.raw);
      } catch (err) {
        tx = await retry(async () => {
          const t = await provider.getTransaction(e.hash);
          if (!t && /already known/i.test(String(err))) throw err;
          return t;
        });
        if (!tx && !/nonce/i.test(String(err))) throw err; // z.B. Netzwerkfehler: nicht als verloren werten
      }
    }
    if (!tx) return null;
    const rc = await provider.getTransactionReceipt(e.hash);
    return rc?.status === 0 ? null : tx;
  }

  async function journaled(req: TransactionRequest): Promise<TransactionResponse> {
    const r = (await ethers.resolveProperties(req)) as TransactionRequest;
    const to = r.to ? await ethers.resolveAddress(r.to, provider) : null;
    const value = BigInt(r.value ?? 0);
    const id = ethers.id(JSON.stringify([to, r.data ?? "0x", value.toString()]));
    const n = seen.get(id) ?? 0; // gleiche Transaktion mehrfach (z.B. zwei gleiche Items): durchnummerieren
    seen.set(id, n + 1);
    const slot = `${id}#${n}`;

    const old = journal.txs[slot];
    if (old) {
      const tx = await reuse(old);
      if (tx) {
        reused++;
        return tx;
      }
      delete journal.txs[slot];
    }

    const base = { from: wallet.address, to, data: r.data ?? "0x", value };
    const est = await retry(() => provider.estimateGas(base));
    const gasLimit = est + est / 5n < TX_GAS_CAP ? est + est / 5n : TX_GAS_CAP;
    // Gebuehren selbst setzen: Standardwerte (1 gwei Trinkgeld) waeren auf Base ein Vielfaches des Noetigen
    const [tip, block] = await Promise.all([
      provider.send("eth_maxPriorityFeePerGas", []).then(BigInt),
      provider.getBlock("latest"),
    ]);
    const maxFeePerGas = 2n * (block!.baseFeePerGas ?? 0n) + tip;
    const nonce = Math.max(await provider.getTransactionCount(wallet.address, "pending"), lastNonce + 1);
    const raw = await wallet.signTransaction({
      type: 2, chainId, nonce, to, data: base.data, value, gasLimit, maxFeePerGas, maxPriorityFeePerGas: tip,
    });
    journal.txs[slot] = { hash: ethers.keccak256(raw), nonce, raw };
    save();
    const tx = await provider.broadcastTransaction(raw);
    lastNonce = nonce;
    if (++sent % 25 === 0) console.log(`  … ${sent} Transaktionen gesendet`);
    return tx;
  }

  const [signer] = await ethers.getSigners();
  if (signer.address !== wallet.address) throw new Error(`Journal: Konto ${signer.address} passt nicht zum Schluessel`);
  const proto = Object.getPrototypeOf(signer) as { sendTransaction: (tx: TransactionRequest) => Promise<TransactionResponse> };
  const original = proto.sendTransaction;
  proto.sendTransaction = function (this: { address: string }, tx) {
    return this.address === wallet.address ? journaled(tx) : original.call(this as never, tx);
  };

  return () => {
    proto.sendTransaction = original;
    if (fs.existsSync(file)) fs.renameSync(file, file.replace(/\.json$/, `.fertig-${Date.now()}.json`));
    console.log(`Journal: ${sent} Transaktionen gesendet, ${reused} aus frueherem Lauf uebernommen`);
  };
}

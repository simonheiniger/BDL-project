import { formatEther } from "viem";

const SMALL = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3, useGrouping: false });
const LARGE = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3, useGrouping: false });

/** Kompakte Zahl fuer ETH-Betraege: kleine Betraege behalten 3 gueltige Stellen (0.0000123 statt 0.000) */
export const fmtNum = (n: number) => (Math.abs(n) >= 1 ? LARGE : SMALL).format(n);
export const fmtEth = (wei: bigint) => fmtNum(Number(formatEther(wei)));

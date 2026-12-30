// Einladungscodes erzeugen (jeder gilt einmal und bringt Startguthaben, siehe api/gas.ts):
//   INVITE_SECRET=<gleicher Wert wie in Vercel> COUNT=10 START=1 npx tsx scripts/invite-codes.ts
// START merken: beim naechsten Mal mit der folgenden Nummer weitermachen. Secret erzeugen: openssl rand -hex 32
import { makeInvite } from "../api/_invite";

const secret = process.env.INVITE_SECRET?.trim();
if (!secret || secret.length < 32) throw new Error("INVITE_SECRET fehlt oder ist zu kurz (mind. 32 Zeichen)");
const start = Number(process.env.START ?? 1);
const count = Number(process.env.COUNT ?? 10);
const app = (process.env.APP_URL ?? "https://bdl-project.vercel.app").replace(/\/$/, "");
for (let n = start; n < start + count; n++) {
  const code = makeInvite(secret, n);
  console.log(`${code}   ${app}/?invite=${code}`);
}

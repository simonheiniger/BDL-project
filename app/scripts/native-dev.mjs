// Dev-APK mit Live-Reload: Die App laedt direkt vom Vite-Dev-Server (npm run dev:native) statt aus dist/.
//   npm run native:dev                          (IP des WLAN/LAN-Adapters wird automatisch gewaehlt)
//   DEV_HOST=100.96.49.108 npm run native:dev   (z. B. Tailscale-IP, falls Handy nicht im selben WLAN)
// Danach wird die normale Capacitor-Konfiguration sofort wiederhergestellt -> native:apk baut nie mit Dev-URL.
import { execSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";

const run = (cmd, env = {}, cwd = ".") => execSync(cmd, { stdio: "inherit", cwd, env: { ...process.env, ...env } });

function lanIp() {
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    if (!/^(wl|en|eth)/.test(name)) continue; // docker/virbr/tailscale ueberspringen
    const a = addrs?.find((x) => x.family === "IPv4" && !x.internal);
    if (a) return a.address;
  }
  throw new Error("Keine WLAN/LAN-IP gefunden – DEV_HOST=<ip> setzen");
}

const host = process.env.DEV_HOST ?? lanIp();
const url = `http://${host}:5173`;
const androidHome = process.env.ANDROID_HOME ?? `${homedir()}/Android/Sdk`;
if (!existsSync("dist")) run("npx vite build --mode native");

try {
  run("npx cap sync android", { CAP_DEV_URL: url });
  run("./gradlew assembleDebug -PbdlDev", { ANDROID_HOME: androidHome }, "android");
  copyFileSync("android/app/build/outputs/apk/debug/app-debug.apk", "bdl-pets-dev.apk");
} finally {
  run("npx cap copy android"); // Konfiguration ohne Dev-URL zurueckschreiben
}
console.log(`\nDev-APK: app/bdl-pets-dev.apk -> laedt ${url}\nDev-Server starten: npm run dev:native`);

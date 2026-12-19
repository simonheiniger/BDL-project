import type { CapacitorConfig } from "@capacitor/cli";

// Handy-App (Companion): dieselbe Web-App, im nativen WebView. Nur Pflegen/Fuettern, alles Wichtige bleibt am PC.
// Nur fuer die Dev-APK (npm run native:dev): App laedt live vom Vite-Dev-Server statt aus dist/
const devUrl = process.env.CAP_DEV_URL;

const config: CapacitorConfig = {
  appId: "ch.zhaw.bdl.pets",
  appName: "BDL Pets",
  webDir: "dist",
  server: {
    androidScheme: "https",
    // Kurs-RPC ist nur ueber http erreichbar (Pflege-Transaktionen gehen direkt dorthin)
    cleartext: true,
    ...(devUrl ? { url: devUrl } : {}),
  },
  plugins: {
    // fetch/XHR laufen nativ: kein CORS, kein Mixed-Content-Block fuer die http-RPC
    CapacitorHttp: { enabled: true },
  },
};

export default config;

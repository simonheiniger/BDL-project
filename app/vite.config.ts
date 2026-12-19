import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// Dev: /api/relay, /api/game und /api/gas lokal bedienen. Auf Vercel uebernehmen api/relay.ts und api/game.ts.
const devRelay = {
  name: "dev-relay",
  configureServer(server: import("vite").ViteDevServer) {
    for (const name of ["relay", "game", "gas"]) {
      server.middlewares.use(`/api/${name}`, async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const { POST } = await server.ssrLoadModule(`/api/${name}.ts`);
        const r: Response = await POST(new Request(`http://localhost/api/${name}`, { method: "POST", body: Buffer.concat(chunks).toString() }));
        res.statusCode = r.status;
        res.setHeader("content-type", "application/json");
        res.end(await r.text());
      });
    }
  },
};

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("/react/") || id.includes("/react-dom/") || id.includes("/react-router")) return "vendor-react";
            if (id.includes("/viem/") || id.includes("/wagmi/") || id.includes("/@tanstack/")) return "vendor-web3";
            if (id.includes("/firebase/")) return "vendor-firebase";
            if (id.includes("/qrcode/")) return "vendor-qr";
          }
          if (id.includes("/src/components/BattleArena")) return "game-arena";
          if (id.includes("/src/games/")) return "game-minigames";
        },
      },
    },
  },
  plugins: [
    react(),
    devRelay,
    VitePWA({
      selfDestroying: true,
      registerType: "autoUpdate",
      manifest: {
        id: "/",
        name: "BDL Pets",
        short_name: "BDL Pets",
        description: "Phygitales Web3-Tamagotchi (ZHAW BDL HS26)",
        theme_color: "#151226",
        background_color: "#151226",
        display: "standalone",
        start_url: "/",
        scope: "/",
        icons: [
          { src: "/apple-touch-icon.png", sizes: "180x180", type: "image/png", purpose: "any" },
          { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
        ],
      },
    }),
  ],
});

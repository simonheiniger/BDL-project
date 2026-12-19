import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { WagmiProvider } from "wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { config } from "./wagmi";
import App from "./App";
import "./i18n";
import "./styles.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </QueryClientProvider>
    </WagmiProvider>
  </React.StrictMode>,
);

// Nur `npm run dev*` (auch Dev-APK): Knopf zur Dev-Vorschau, um Spiele ohne Wallet/Kopplung zu testen
if (import.meta.env.DEV) {
  const a = document.createElement("a");
  a.href = "/dev.html";
  a.textContent = "DEV";
  a.style.cssText =
    "position:fixed;left:8px;bottom:84px;z-index:99999;padding:6px 10px;border-radius:6px;background:#f43f5e;color:#fff;font:700 12px monospace;text-decoration:none;opacity:.85";
  document.body.appendChild(a);
}

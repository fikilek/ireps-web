import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

const devAppLinks = {
  name: "ireps-dev-app-links",
  generateBundle() {
    this.emitFile({
      type: "asset",
      fileName: ".well-known/assetlinks.json",
      source: JSON.stringify([{
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "com.ireps.mobile.dev",
          sha256_cert_fingerprints: ["C7:D9:7B:E3:55:C4:85:F5:8A:E2:5F:05:F0:51:C2:D3:96:6B:F3:75:FB:E0:12:BD:DD:99:0A:2C:96:1F:9F:A4"],
        },
      }]),
    });
  },
};

export default defineConfig(({ mode }) => ({
  // Keep each worktree's dev cache separate when dependencies are shared.
  cacheDir: ".vite-cache.local",
  plugins: [react(), ...(mode === "dev" ? [devAppLinks] : [])],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
}));

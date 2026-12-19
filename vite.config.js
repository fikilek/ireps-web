import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

function appLinks(packageName, fingerprint) {
  return {
    name: "ireps-app-links",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: ".well-known/assetlinks.json",
        source: JSON.stringify([{
          relation: ["delegate_permission/common.handle_all_urls"],
          target: {
            namespace: "android_app",
            package_name: packageName,
            sha256_cert_fingerprints: [fingerprint],
          },
        }]),
      });
    },
  };
}

function environmentAppLinks(mode) {
  if (mode === "dev") return [appLinks("com.ireps.mobile.dev",
    "C7:D9:7B:E3:55:C4:85:F5:8A:E2:5F:05:F0:51:C2:D3:96:6B:F3:75:FB:E0:12:BD:DD:99:0A:2C:96:1F:9F:A4")];
  if (mode !== "test" && mode !== "live") return [];
  const variable = "IREPS_" + mode.toUpperCase() + "_ANDROID_CERT_SHA256";
  const fingerprint = process.env[variable];
  if (!/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/u.test(fingerprint ?? "")) {
    throw new Error("Set " + variable + " to the verified APK signing fingerprint.");
  }
  return [appLinks(mode === "test" ? "com.ireps.mobile.test" : "com.ireps.mobile", fingerprint)];
}

export default defineConfig(({ mode }) => ({
  // Keep each worktree's dev cache separate when dependencies are shared.
  cacheDir: ".vite-cache.local",
  plugins: [react(), ...environmentAppLinks(mode)],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
}));

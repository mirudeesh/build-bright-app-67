import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "run.cloud.liqueno",
  appName: "Liqueno",
  webDir: "dist",
  backgroundColor: "#1d2021",
  server: {
    // Loads the live HTTPS origin so Firebase Auth, CORS, Worker API, and updates stay in sync.
    url: "https://liqueno.cloud.run",
    cleartext: false,
    errorPath: "offline.html",
  },
  android: {
    backgroundColor: "#1d2021",
    allowMixedContent: false,
  },
  ios: {
    backgroundColor: "#1d2021",
    contentInset: "automatic",
  },
};

export default config;

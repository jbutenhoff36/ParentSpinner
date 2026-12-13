import type { CapacitorConfig } from "@capacitor/cli";

// The apps open the live KidSpin site, because sign-in cookies and live
// updates only work on the site's own address. Set KIDSPIN_URL before
// `npx cap sync` when the app moves to its own domain.
const url = (process.env.KIDSPIN_URL || "https://kidspin.onrender.com").replace(/\/$/, "");

const config: CapacitorConfig = {
  appId: "com.northernlogic.kidspin",
  appName: "KidSpin",
  webDir: "www",
  backgroundColor: "#0B0B12",
  // The server hides "Sign in with Google" for this tag: Google blocks its
  // sign-in inside apps, and offering it on iPhone would also require Sign in with Apple.
  appendUserAgent: "KidSpinApp",
  server: {
    url,
    cleartext: false,
    errorPath: "offline.html",
  },
  android: { allowMixedContent: false },
  plugins: {
    SplashScreen: { launchShowDuration: 1200, backgroundColor: "#0B0B12", showSpinner: false },
  },
};

export default config;

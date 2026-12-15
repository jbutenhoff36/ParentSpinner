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
  // The server reads this tag: Google blocks its sign-in inside apps, so the
  // Android app opens Google in the phone's browser (Browser plugin) and gets the
  // result back through com.northernlogic.kidspin://auth. The iPhone app hides
  // Google, because offering it there would also require Sign in with Apple.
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

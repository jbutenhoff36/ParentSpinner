// Google sign-in for the KidSpin Android app.
// Google blocks its sign-in inside apps, so the app opens it in the phone's browser.
// When Google is done, the browser hands a one-time code back to the app
// (com.northernlogic.kidspin://auth?code=…), and the app trades it for a session here.
// A PKCE verifier kept in the app makes the code useless to anything else that catches it.
import { apiRequest } from "./queryClient";
import { errorMessage } from "./api";

type Bridge = {
  isNativePlatform?: () => boolean;
  nativePromise?: (plugin: string, method: string, options?: unknown) => Promise<any>;
  addListener?: (plugin: string, event: string, cb: (data: any) => void) => unknown;
};

const VERIFIER_KEY = "kidspin-google-verifier";
const RETURN_PREFIX = "com.northernlogic.kidspin://auth";

function bridge(): Bridge | undefined {
  const cap = (window as unknown as { Capacitor?: Bridge }).Capacitor;
  return cap?.isNativePlatform?.() && cap.nativePromise ? cap : undefined;
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Opens Google sign-in in the phone's browser. */
export async function startAppGoogleSignIn(): Promise<void> {
  const cap = bridge();
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  localStorage.setItem(VERIFIER_KEY, verifier);
  const url = `${location.origin}/api/auth/google?app=1&challenge=${challenge}`;
  if (cap) await cap.nativePromise!("Browser", "open", { url });
  else window.open(url, "_blank", "noopener");
}

const handled = new Set<string>();

async function finish(link: string | undefined, onError: (message: string) => void) {
  if (!link || !link.startsWith(RETURN_PREFIX)) return;
  const params = new URL(link.replace(RETURN_PREFIX, "https://app.invalid/auth")).searchParams;
  const code = params.get("code");
  const error = params.get("error");
  if (!code && !error) return;
  const once = code || error!;
  if (handled.has(once)) return;
  handled.add(once);
  bridge()?.nativePromise!("Browser", "close").catch(() => {});
  if (error) return onError(error);
  const verifier = localStorage.getItem(VERIFIER_KEY);
  if (!verifier) return onError("That sign-in expired. Please tap Continue with Google again.");
  try {
    const res = await apiRequest("POST", "/api/auth/google/app-exchange", { code, verifier });
    const { next } = (await res.json()) as { next: string };
    localStorage.removeItem(VERIFIER_KEY);
    location.replace(next);
  } catch (e) {
    onError(errorMessage(e));
  }
}

/** In the app, waits for the browser to hand the Google sign-in back. Safe to call on the web. */
export function listenForAppGoogleSignIn(): void {
  const cap = bridge();
  if (!cap?.addListener) return;
  const onError = (message: string) => location.replace(`/login?error=${encodeURIComponent(message)}`);
  cap.addListener("App", "appUrlOpen", (data) => void finish(data?.url, onError));
  cap.nativePromise!("App", "getLaunchUrl").then((r) => finish(r?.url, onError)).catch(() => {});
}

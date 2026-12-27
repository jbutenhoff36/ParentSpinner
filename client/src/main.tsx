import { createRoot } from "react-dom/client";
import App from "./App";
import { ErrorBoundary } from "./components/error-boundary";
import "@fontsource-variable/plus-jakarta-sans";
import "./index.css";
import { registerServiceWorker } from "./lib/push";
import { applyTheme, watchSystemTheme } from "./lib/theme";
import { listenForInstall } from "./lib/install";
import { listenForAppGoogleSignIn } from "./lib/native-google";
import { listenForAppBack } from "./lib/back";

applyTheme();
watchSystemTheme();
listenForInstall();
registerServiceWorker();
listenForAppGoogleSignIn();
listenForAppBack();
createRoot(document.getElementById("root")!).render(<ErrorBoundary><App /></ErrorBoundary>);

import { startAutoSync } from "./lib/autoSync";
import { createRoot } from "react-dom/client";
import "./styles.css";
import "./ui/dashboard.css";
import "./ui/feed.css";
import { App } from "./App";
import { highlightVarsCss } from "./lib/palette";
import { registerServiceWorker } from "./ui/pwa";
import { WorkspaceBoundary } from "./ui/WorkspaceBoundary";
import { consumeSetupLink } from "./lib/workspace";
import { migratePreviousLibrary, requestPersistentStorage, startRecovery } from "./lib/recovery";
import { recoverInterruptedRecordings } from "./lib/dictation";
import { toast } from "./ui/toast";

void consumeSetupLink().catch((e) => toast(e.message, true));
// Recovery and the legacy-library copy are independent: a failure of one must not stop the other.
try { startRecovery((message) => toast(message, true)); } catch { /* snapshots are a safety net, never a reason to stop the app */ }
void migratePreviousLibrary()
  .then((r) => { if (r && r.warning) toast(r.warning, true); }, () => toast("The previous library couldn't be copied. It is still intact on this device.", true))
  // Once things have settled: ask to keep this library when storage runs low, and rescue a cut-off recording.
  .finally(() => { startAutoSync(); void requestPersistentStorage(); void recoverInterruptedRecordings().then((n) => { if (n) toast("A voice recording that was cut off was recovered. Find it in Recovery.", false); }, () => {}); });
const hlStyle = document.createElement("style");
hlStyle.textContent = highlightVarsCss();
document.head.append(hlStyle);
createRoot(document.getElementById("root")!).render(<WorkspaceBoundary><App /></WorkspaceBoundary>);

// Offline support and the "Update available" prompt, in the built app only (a worker would cache dev files).
if (import.meta.env.PROD) registerServiceWorker();

import { Suspense, useEffect, useLayoutEffect, type ReactNode } from "react";
import { applyAppearance, mirrorAppearance, readerScreen } from "./ui/deps";
import { useLoadedSettings } from "./ui/common";
import { hrefFor, navigate, useRoute, type Route, type RouteName } from "./ui/router";
import { Shell } from "./ui/Shell";
import { Home } from "./ui/Home";
import { Library } from "./ui/Library";
import { Details } from "./ui/Details";
import { Add } from "./ui/Add";
import { Settings } from "./ui/Settings";
import { Capture } from "./ui/Capture";
import { NotFound } from "./ui/Pages";
import { Recovery } from "./ui/Recovery";
import { Toaster } from "./ui/toast";
import { InstallHint, UpdateToast } from "./ui/pwa";
import { retryableLazy, WorkspaceBoundary } from "./ui/WorkspaceBoundary";

// The notes screen brings the editor with it, so it is loaded only when it is opened.
const notesScreen = retryableLazy(() => import("./ui/Notes"));
function NotesRoute({ route }: { route: Route }) {
  const Notes = notesScreen.get();
  return <Suspense fallback={NotesLoading}><Notes route={route} /></Suspense>;
}
function ReadRoute({ docId }: { docId: string }) {
  const ReaderScreen = readerScreen.get();
  return <Suspense fallback={<div className="rd rd-loading" aria-busy="true"><p>Opening your reading…</p></div>}><ReaderScreen key={docId} docId={docId} /></Suspense>;
}
const NotesLoading = (
  <main className="wrap page" aria-busy="true">
    <h1>Notes</h1>
    <div className="empty">Opening your notes…</div>
  </main>
);

const TITLES: Partial<Record<RouteName, string>> = {
  home: "Home", library: "Library", item: "Details", add: "Add", notes: "Notes", settings: "Settings", capture: "Capture", recovery: "Recovery", "not-found": "Not found",
};

export function App() {
  const route = useRoute();
  const settings = useLoadedSettings();
  // The reader is shown full screen, with its own look and chrome.
  const reading = route.name === "read" && !!route.id;


  // The app's own colours; the reader applies its own look (applyAppearance also follows Auto and sets
  // the browser bar colour). Before paint, so leaving the reader never shows a frame in its colours.
  // The copy for first paint is kept up to date either way.
  useLayoutEffect(() => {
    if (!settings) return; // until they load, the first-paint script's colours stay
    try { mirrorAppearance(settings); } catch { /* first-paint copy only */ }
    if (reading) return;
    try { applyAppearance(settings, "app"); } catch { /* keep the colours from first paint */ }
  }, [settings, reading]);

  // A new screen starts at its top. (The reader finds its own place; the library goes back to where it was left.)
  const tab = route.name === "item" ? route.params.get("tab") : "";
  useLayoutEffect(() => {
    if (route.name !== "library" && route.name !== "read") document.documentElement.scrollTop = 0;
  }, [route.name, route.id, tab]);

  useEffect(() => {
    document.title = TITLES[route.name] ? `${TITLES[route.name]} · Paperdesk` : "Paperdesk";
  }, [route.name]);

  useEffect(() => {
    if (route.name === "login") navigate(hrefFor.library(), { replace: true });
  }, [route.name]);

  let body: ReactNode;
  if (reading) {
    body = (
      <WorkspaceBoundary key={"read/" + route.id} onReset={readerScreen.reset}>
        <ReadRoute docId={route.id!} />
      </WorkspaceBoundary>
    );
  } else {
    let screen: ReactNode;
    switch (route.name) {
      case "home": screen = <Home />; break;
      case "library": screen = <Library key={route.params.has("search") ? "explore" : "inbox"} route={route} />; break;
      case "item": screen = <Details key={route.id} route={route} />; break;
      case "add": screen = <Add key={route.params.toString()} route={route} />; break;
      case "settings": screen = <Settings route={route} />; break;
      case "notes": screen = <NotesRoute route={route} />; break;
      case "capture": screen = <Capture route={route} />; break;
      case "login": screen = <Library route={route} />; break;
      case "recovery": screen = <Recovery />; break;
      default: screen = <NotFound />;
    }
    body = (
      <Shell route={route}>
        <InstallHint />
        {/* Each screen has its own boundary, so a failing screen leaves the navigation usable. */}
        <WorkspaceBoundary key={route.name} onReset={route.name === "notes" ? notesScreen.reset : undefined}>{screen}</WorkspaceBoundary>
      </Shell>
    );
  }

  // Everything but the reader sits in .ui, which scopes the app's CSS (the reader shares some class names).
  return (
    <>
      {reading ? body : <div className="ui">{body}</div>}
      <div className="ui">
        <UpdateToast />
        <Toaster />
      </div>
    </>
  );
}

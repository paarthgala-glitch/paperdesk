// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { describe, it, expect, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { setCurrentUser } from "./db";
import { listDocs, saveDoc, type NewDoc } from "./repo";
import { useLive } from "./useLive";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const newDoc = (title: string): NewDoc => ({
  kind: "article", title, author: "", siteName: "", url: "", sourceKey: "", html: "", text: "", words: 0, leadImage: "",
  published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test",
});

function Titles() {
  const docs = useLive(() => listDocs(), [], null);
  return createElement("p", null, docs === null ? "loading" : docs.map((d) => d.title).join(",") || "empty");
}

describe("useLive", () => {
  it("updates on writes and switches with the signed-in person", async () => {
    setCurrentUser(`live-a-${Date.now()}`);
    const userA = `live-a2-${Date.now()}`;
    setCurrentUser(userA);
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () => root.render(createElement(Titles)));
    await vi.waitFor(() => expect(el.textContent).toBe("empty"));
    await act(async () => void (await saveDoc(newDoc("First"))));
    await vi.waitFor(() => expect(el.textContent).toBe("First"));

    await act(async () => setCurrentUser(`live-b-${Date.now()}`));
    await vi.waitFor(() => expect(el.textContent).toBe("empty"));
    await act(async () => void (await saveDoc(newDoc("Hers"))));
    await vi.waitFor(() => expect(el.textContent).toBe("Hers"));

    await act(async () => setCurrentUser(userA));
    await vi.waitFor(() => expect(el.textContent).toBe("First"));
    await act(async () => root.unmount());
  });
});

// Part D: the reading screen. The shell imports these names (see CONTRACTS.md, section D).
import { retryableLazy } from "../ui/WorkspaceBoundary";
/** Loaded when an item is opened; `reset` lets "Try again" load it afresh after a failure. */
export const readerScreen = retryableLazy<{ docId: string }>(async () => ({ default: (await import("./ReaderScreen")).ReaderScreen }));
export { applyAppearance, mirrorAppearance, pickLook } from "./appearance";

// Everything the shell uses from the other parts, in one place (names exactly as CONTRACTS.md gives them).
// Screens import from here, so tests can replace all of it with one vi.mock("./deps").
export {
  listDocs,
  docFolders,
  getDoc,
  findBySource,
  saveDoc,
  updateDoc,
  removeDoc,
  allHighlights,
  getSettings,
  setSettings,
  DEFAULT_SETTINGS,
  // Not in CONTRACTS.md: part C added these to offer copying a local-mode library into an account.
  // Folders ("projects").
  listFolders,
  createFolder,
  renameFolder,
  moveFolder,
  removeFolder,
  moveDocs,
  // Standalone notes.
  listNotes,
  getNote,
  newNote,
  saveNote,
  pinNote,
  removeNote,
  restoreNote,
} from "../lib/repo";
export { useLive } from "../lib/useLive";
export { exportAll, exportNotesMarkdown, importAll, importPrototype } from "../lib/exporter";
export {
  fetchPage,
  extractArticle,
  extractPasted,
  pdfToResult,
  sanitizeArticle,
  sourceKeyForUrl,
  classify,
  GENRES,
} from "../lib/extract/index";
export { readerScreen, applyAppearance, mirrorAppearance } from "../reader";
// Step 2: AI (src/lib/ai.ts).
export { askAi, AiError, useAiUsage, useAiSettings, classifyDoc, findFreeCopy, copyForChatGpt } from "../lib/ai";

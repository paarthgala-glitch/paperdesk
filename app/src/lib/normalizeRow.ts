import type { SyncTable } from "./db";
import { DEFAULT_SETTINGS, mergeSettings, normalizeDoc, normalizeFolder, normalizeHighlight, normalizeNote, normalizePosition } from "./repo";
export const normalizeRow = (table: SyncTable, row: any): any => table === "docs" ? normalizeDoc(row) : table === "notes" ? normalizeNote(row) : table === "folders" ? normalizeFolder(row) : table === "highlights" ? normalizeHighlight(row) : table === "positions" ? normalizePosition(row) : { ...mergeSettings(DEFAULT_SETTINGS, row), key: "me" };

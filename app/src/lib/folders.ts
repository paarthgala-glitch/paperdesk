// Folder tree helpers (no storage here, so the UI and repo can both use them).
// A folder's parent is "" at the top level. Sync can leave odd shapes behind (a parent removed on
// another device, or two devices moving folders into each other at once), so the tree is always
// rebuilt defensively: a missing or removed parent means top level, and a loop is broken at the
// folder with the smallest id.
import type { Doc, Folder } from "./types";

export const NO_FOLDER = "";
export const MAX_FOLDER_NAME = 80;

export interface FolderTree {
  /** Live folders by id. */
  byId: Map<string, Folder>;
  /** The parent each folder is shown under ("" = top level), after repairs. */
  parentOf: Map<string, string>;
  /** Children ids per parent id ("" = top level), sorted by name. */
  children: Map<string, string[]>;
}

const collator = typeof Intl !== "undefined" ? new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }) : null;
export const compareNames = (a: string, b: string) => (collator ? collator.compare(a, b) : a.localeCompare(b));

export function buildTree(folders: Folder[]): FolderTree {
  const byId = new Map<string, Folder>();
  for (const f of folders) if (f && f.id && !f.deleted) byId.set(f.id, f);
  const parentOf = new Map<string, string>();
  for (const f of byId.values()) parentOf.set(f.id, f.parentId && byId.has(f.parentId) && f.parentId !== f.id ? f.parentId : NO_FOLDER);
  // Break loops: walk up from each folder; a folder seen twice means a loop.
  for (const start of byId.keys()) {
    const seen: string[] = [];
    let cur = start;
    while (cur && !seen.includes(cur)) {
      seen.push(cur);
      cur = parentOf.get(cur) || NO_FOLDER;
    }
    if (cur) {
      const loop = seen.slice(seen.indexOf(cur));
      const cut = [...loop].sort()[0];
      parentOf.set(cut, NO_FOLDER);
    }
  }
  const children = new Map<string, string[]>([[NO_FOLDER, []]]);
  for (const [id, parent] of parentOf) {
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(id);
  }
  for (const list of children.values()) list.sort((a, b) => compareNames(byId.get(a)!.name, byId.get(b)!.name) || (a < b ? -1 : 1));
  return { byId, parentOf, children };
}

/** The folders from the top down to this one (empty for "" or an unknown id). */
export function pathTo(tree: FolderTree, id: string): Folder[] {
  const out: Folder[] = [];
  for (let cur = id; cur && tree.byId.has(cur) && out.length <= tree.byId.size; cur = tree.parentOf.get(cur) || NO_FOLDER) out.unshift(tree.byId.get(cur)!);
  return out;
}

/** "Psychology / Attachment" */
export const pathLabel = (tree: FolderTree, id: string) => pathTo(tree, id).map((f) => f.name).join(" / ");

/** This folder and every folder inside it, at any depth. */
export function subtree(tree: FolderTree, id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    if (out.has(cur)) continue;
    out.add(cur);
    stack.push(...(tree.children.get(cur) || []));
  }
  return out;
}

/** Which folder a doc is shown in: its own folder, or "" when that folder is gone. */
export const folderOfDoc = (tree: FolderTree, d: Pick<Doc, "folderId">) => (d.folderId && tree.byId.has(d.folderId) ? d.folderId : NO_FOLDER);

/** Items per folder, counting everything inside subfolders too. "" counts items in no folder. */
export function countItems(tree: FolderTree, docs: Pick<Doc, "folderId">[]): Map<string, number> {
  const direct = new Map<string, number>();
  for (const d of docs) {
    const f = folderOfDoc(tree, d);
    direct.set(f, (direct.get(f) || 0) + 1);
  }
  const total = new Map<string, number>([[NO_FOLDER, direct.get(NO_FOLDER) || 0]]);
  for (const id of tree.byId.keys()) {
    let n = 0;
    for (const s of subtree(tree, id)) n += direct.get(s) || 0;
    total.set(id, n);
  }
  return total;
}

/** Every folder in tree order with its depth (for pickers and selects). */
export function flatten(tree: FolderTree, under = NO_FOLDER, depth = 0, out: { folder: Folder; depth: number }[] = []) {
  for (const id of tree.children.get(under) || []) {
    out.push({ folder: tree.byId.get(id)!, depth });
    flatten(tree, id, depth + 1, out);
  }
  return out;
}

/** A tidy folder name, or an error message saying what's wrong. */
export function checkFolderName(name: string): { name: string } | { error: string } {
  const clean = String(name || "").replace(/\s+/g, " ").trim();
  if (!clean) return { error: "Give the folder a name." };
  if (clean.length > MAX_FOLDER_NAME) return { error: `Folder names can be up to ${MAX_FOLDER_NAME} characters.` };
  return { name: clean };
}

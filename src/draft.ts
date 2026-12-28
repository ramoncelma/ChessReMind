import { inDemo } from "./demo";
import { parsePgn, treeToPgn, type PgnTree } from "./pgnTree";
import type { Orientation } from "./types";

// The repertoire being built on a board, kept on this device until it's saved, so that
// leaving the screen doesn't lose it.
const KEY = "chessmemo.boardDraft";

export interface Draft {
  tree: PgnTree;
  name: string;
  side: Orientation | null;
}

export function loadDraft(): Draft | null {
  if (inDemo()) return null;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    const tree = parsePgn(String(raw.pgn));
    if (tree.children.length === 0) return null;
    return {
      tree,
      name: typeof raw.name === "string" ? raw.name.slice(0, 200) : "",
      side: raw.side === "white" || raw.side === "black" ? raw.side : null,
    };
  } catch {
    return null;
  }
}

export function saveDraft({ tree, name, side }: Draft): void {
  if (inDemo()) return;
  if (tree.children.length === 0) return clearDraft();
  localStorage.setItem(KEY, JSON.stringify({ pgn: treeToPgn(tree, "draft"), name, side }));
}

export function clearDraft(): void {
  localStorage.removeItem(KEY);
}

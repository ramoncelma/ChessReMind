import { chapterLines, dropChapter, removeLine, replaceTree } from "./chapterEdit";
import { archivedCopy } from "./archive";
import { normSan, positionKey, scoreToCp, type Score } from "./chessUtil";
import { parsePgn, type PgnNode, type PgnTree } from "./pgnTree";
import type { Chapter, Line, Study } from "./types";

// "Repertoire → Review": what a repertoire has that it shouldn't, and deleting it.

const sansOf = (l: Line) => l.moves.map((m) => m.san);
const ownColor = (study: Study) => (study.orientation === "white" ? "w" : "b");

// --- Conflicts: two moves of the user's in one position ---------------------------------

export interface Conflict {
  fen: string;
  before: string[]; // one way to get there
  options: { san: string; fen: string; lines: Line[] }[]; // the most lines first; `fen` after it
}

export function findConflicts(study: Study): Conflict[] {
  const positions = new Map<string, Conflict>();
  for (const line of study.lines)
    line.moves.forEach((m, ply) => {
      if (m.color !== ownColor(study)) return;
      const key = positionKey(m.fenBefore);
      let at = positions.get(key);
      if (!at) {
        at = { fen: m.fenBefore, before: sansOf(line).slice(0, ply), options: [] };
        positions.set(key, at);
      }
      const option = at.options.find((o) => normSan(o.san) === normSan(m.san));
      if (!option) at.options.push({ san: m.san, fen: m.fenAfter, lines: [line] });
      else if (!option.lines.includes(line)) option.lines.push(line);
    });
  return [...positions.values()]
    .filter((c) => c.options.length > 1)
    .map((c) => ({ ...c, options: c.options.sort((a, b) => b.lines.length - a.lines.length) }))
    .sort((a, b) => a.before.length - b.before.length);
}

// --- Bad lines: a move of the user's that leaves them clearly worse ----------------------

export interface BadMove {
  fen: string; // before it
  before: string[];
  san: string;
  score: Score; // after it
  lines: Line[];
}

export function isBad(study: Study, score: Score, limit: number): boolean {
  const cp = scoreToCp(score);
  return cp !== null && (study.orientation === "white" ? cp <= -limit : cp >= limit);
}

// The first such move of each line, and the positions without a score that could still change
// that: those after a bad move don't matter.
export function findBadMoves(
  study: Study,
  scoreOf: (fen: string) => Score | undefined,
  limit: number,
): { bad: BadMove[]; unknown: string[] } {
  const bad = new Map<string, BadMove>();
  const unknown = new Map<string, { fen: string; ply: number }>();
  for (const line of study.lines)
    for (const [ply, m] of line.moves.entries()) {
      if (m.color !== ownColor(study) || m.san.endsWith("#")) continue;
      const score = scoreOf(m.fenAfter);
      if (!score) {
        const key = positionKey(m.fenAfter);
        if (!unknown.has(key)) unknown.set(key, { fen: m.fenAfter, ply });
        continue;
      }
      if (!isBad(study, score, limit)) continue;
      const key = `${positionKey(m.fenBefore)} ${normSan(m.san)}`;
      const known = bad.get(key);
      if (known) known.lines.push(line);
      else
        bad.set(key, {
          fen: m.fenBefore,
          before: sansOf(line).slice(0, ply),
          san: m.san,
          score,
          lines: [line],
        });
      break;
    }
  return {
    bad: [...bad.values()].sort((a, b) => a.before.length - b.before.length),
    unknown: [...unknown.values()].sort((a, b) => a.ply - b.ply).map((u) => u.fen),
  };
}

// --- Repeated lines: the same one twice, or one that another goes through whole -----------

export interface Repeated {
  sans: string[];
  chapters: number[]; // those that have it
  keep: number | null; // the chapter where it's trained; null if a longer line has it all
  within?: { sans: string[]; chapter: number };
}

export function findRepeated(study: Study): Repeated[] {
  const all = new Map<string, { sans: string[]; chapters: number[] }>();
  study.chapters.forEach((c, idx) => {
    for (const line of chapterLines(c, study.orientation)) {
      const sans = sansOf(line);
      const sig = `${sans.join(" ")} `;
      const known = all.get(sig);
      if (known) known.chapters.push(idx);
      else all.set(sig, { sans, chapters: [idx] });
    }
  });
  const trainedIn = new Map(study.lines.map((l) => [`${sansOf(l).join(" ")} `, l.chapterIdx]));
  // Sorted, the lines that begin like one come right after it.
  const sigs = [...all.keys()].sort();
  return sigs.flatMap((sig, i): Repeated[] => {
    const { sans, chapters } = all.get(sig)!;
    const next = sigs[i + 1]?.startsWith(sig) ? all.get(sigs[i + 1])! : null;
    if (next)
      return [{ sans, chapters, keep: null, within: { sans: next.sans, chapter: next.chapters[0] } }];
    return chapters.length > 1
      ? [{ sans, chapters, keep: trainedIn.get(sig) ?? chapters[0] }]
      : [];
  });
}

// --- Deleting -----------------------------------------------------------------------------

// A chapter as it was when the user saw it: another tab may have changed its place.
export function chapterAt(study: Study, idx: number, seen: Chapter): number | undefined {
  const same = (c?: Chapter) => c?.pgn === seen.pgn && c.name === seen.name;
  if (same(study.chapters[idx])) return idx;
  return [
    study.chapters.findIndex(same),
    study.chapters.findIndex((c) => c.name === seen.name),
  ].find((i) => i >= 0);
}

export interface Doomed {
  sans: string[];
  from?: { idx: number; chapter: Chapter }; // only there; otherwise from every chapter
}

const hasPath = (nodes: PgnNode[], [san, ...rest]: string[]): boolean =>
  nodes.some((n) => n.san === san && (rest.length === 0 || hasPath(n.children, rest)));

// Delete these lines: only the moves that no other line needs. A chapter left without lines
// goes too, unless it has archived ones. Null if nothing would be left of the repertoire.
export interface RemoveOptions {
  onlyRepeated?: boolean; // keep a line that no other chapter has any more
  archive?: boolean; // set them aside instead of deleting them
}

export function removeLines(
  study: Study,
  doomed: Doomed[],
  { onlyRepeated, archive }: RemoveOptions = {},
): { study: Study; emptied: string[] } | null {
  const trees = study.chapters.map((c): PgnTree | null => {
    try {
      return parsePgn(c.pgn);
    } catch {
      return null;
    }
  });
  const changed = new Set<number>();
  const gone: { sans: string[]; idx: number }[] = [];
  for (const { sans, from } of doomed) {
    const at = from ? [chapterAt(study, from.idx, from.chapter)] : [...trees.keys()];
    for (const idx of at) {
      const tree = idx === undefined ? null : trees[idx];
      if (!tree || idx === undefined) continue;
      if (onlyRepeated && !trees.some((t, i) => i !== idx && t && hasPath(t.children, sans)))
        continue;
      const next = removeLine(sans)(tree);
      if (next === tree) continue;
      trees[idx] = next;
      changed.add(idx);
      gone.push({ sans, idx });
    }
  }

  let next = study;
  const emptied: number[] = [];
  for (const idx of changed) {
    const edited = replaceTree(next, idx, trees[idx]!, archive || undefined);
    if (edited) next = edited;
    else emptied.push(idx);
  }
  if (emptied.length === study.chapters.length) return null;
  if (archive)
    for (const { sans, idx } of gone) next = archivedCopy(study, next, sans, idx);
  for (const idx of emptied.sort((a, b) => b - a)) next = dropChapter(next, idx);
  return { study: next, emptied: emptied.reverse().map((i) => study.chapters[i].name) };
}

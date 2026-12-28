import { linkedTo, originOf } from "./lichessStudy";
import { buildLines } from "./pgn";
import { parsePgn, treeToPgn, type PgnNode, type PgnTree } from "./pgnTree";
import { newSchedule } from "./srs";
import type { Chapter, Line, Orientation, Study } from "./types";

// Changes to a chapter's moves and notes. The PGN is rewritten and the lines are
// derived from it again; those that still exist keep their progress.

const signature = (moves: { san: string }[]) => moves.map((m) => m.san).join(" ");

// A line cut short was already known as part of longer ones: start from the
// weakest of those rather than from zero.
function shortened(line: Line, old: Line[]): Line {
  const sig = `${signature(line.moves)} `;
  const longer = old.filter((l) => signature(l.moves).startsWith(sig));
  if (longer.length === 0) return line;
  const weakest = longer.reduce((a, b) =>
    b.sched.level < a.sched.level ||
    (b.sched.level === a.sched.level && b.sched.due < a.sched.due)
      ? b
      : a,
  );
  return {
    ...line,
    attempts: weakest.attempts,
    misses: weakest.misses,
    sched: weakest.sched,
    paused: longer.every((l) => l.paused),
    moveTimes: Object.fromEntries(
      Object.entries(weakest.moveTimes).filter(([ply]) => Number(ply) < line.moves.length),
    ),
  };
}

const built = new WeakMap<Chapter, Map<Orientation, Line[]>>();

// The lines a chapter's PGN has, whether they are trained there or in another chapter that
// has them too. None if it can't be read.
export function chapterLines(chapter: Chapter, side: Orientation): Line[] {
  const known = built.get(chapter) ?? new Map<Orientation, Line[]>();
  built.set(chapter, known);
  let lines = known.get(side);
  if (!lines) {
    try {
      lines = buildLines(chapter.pgn, side);
    } catch {
      lines = [];
    }
    known.set(side, lines);
  }
  return lines;
}

// A line that several chapters have is kept in one of them. If it's gone from that one, it
// goes on in another.
export function keepElsewhere(before: Line[], after: Study): Study {
  const have = new Set(after.lines.map((l) => signature(l.moves)));
  const missing = new Map(
    before.map((l) => [signature(l.moves), l] as const).filter(([sig]) => !have.has(sig)),
  );
  const moved: Line[] = [];
  after.chapters.forEach((c, chapterIdx) => {
    if (missing.size === 0) return;
    for (const { moves } of chapterLines(c, after.orientation)) {
      const sig = signature(moves);
      const line = missing.get(sig);
      if (line) moved.push({ ...line, moves, chapterIdx });
      missing.delete(sig);
    }
  });
  return moved.length ? { ...after, lines: [...after.lines, ...moved] } : after;
}

export function dropChapter(study: Study, idx: number): Study {
  const without = (lines: Line[]) =>
    lines
      .filter((l) => l.chapterIdx !== idx)
      .map((l) => (l.chapterIdx > idx ? { ...l, chapterIdx: l.chapterIdx - 1 } : l));
  return keepElsewhere(study.lines, {
    ...study,
    chapters: study.chapters.filter((_, i) => i !== idx),
    lines: without(study.lines),
    ...(study.archived ? { archived: without(study.archived) } : {}),
  });
}

export const archivedIn = (study: Study, idx: number): Line[] =>
  (study.archived ?? []).filter((l) => l.chapterIdx === idx);

// An archived line that its chapter has again isn't archived any more.
export function settleArchive(study: Study): Study {
  if (!study.archived?.length) return study;
  const live = study.chapters.map((c, idx) =>
    archivedIn(study, idx).length
      ? new Set(chapterLines(c, study.orientation).map((l) => signature(l.moves)))
      : null,
  );
  return {
    ...study,
    archived: study.archived.filter((l) => !live[l.chapterIdx]?.has(signature(l.moves))),
  };
}

// Replace a chapter's tree. Null if it would leave the chapter without lines, which only
// one with archived lines can be.
export function replaceTree(
  study: Study,
  idx: number,
  tree: PgnTree,
  mayBeEmpty = archivedIn(study, idx).length > 0,
): Study | null {
  const chapter = study.chapters[idx];
  const pgn = treeToPgn(tree, chapter.name);
  const lines = buildLines(pgn, study.orientation, idx);
  if (lines.length === 0 && !mayBeEmpty) return null;

  const next = keepElsewhere(study.lines, {
    ...study,
    chapters: study.chapters.map((c, i) => (i === idx ? linkedTo({ ...c, pgn }, originOf(c)) : c)),
    lines: rebuildLines(study.lines, lines, idx, archivedIn(study, idx)),
  });
  return settleArchive(next);
}

// Put the lines just built from a chapter's PGN in place of the ones it had,
// carrying over their progress, or that of an archived line that is back.
export function rebuildLines(
  lines: Line[],
  built: Line[],
  idx: number,
  archived: Line[] = [],
): Line[] {
  const old = lines.filter((l) => l.chapterIdx === idx);
  const others = lines.filter((l) => l.chapterIdx !== idx);
  const known = new Map(old.map((l) => [signature(l.moves), l]));
  const elsewhere = new Set(others.map((l) => signature(l.moves)));
  return [
    ...others,
    ...built.flatMap((l) => {
      const sig = signature(l.moves);
      const same = known.get(sig);
      if (same) return [{ ...same, moves: l.moves }];
      // Each line is trained once, even if two chapters contain it.
      if (elsewhere.has(sig)) return [];
      const back = archived.find((x) => signature(x.moves) === sig);
      return [back ? { ...back, moves: l.moves } : shortened(l, old)];
    }),
  ];
}

export type Edit = (tree: PgnTree) => PgnTree;
export type EditError = "last" | "invalid";

export function editChapter(study: Study, idx: number, edit: Edit): Study | EditError {
  let tree: PgnTree;
  try {
    tree = parsePgn(study.chapters[idx].pgn);
  } catch {
    return "invalid";
  }
  return replaceTree(study, idx, edit(tree)) ?? "last";
}

// Rebuild the nodes along a path of moves, applying `fn` to the last one.
// Returning null removes that move and everything after it.
export function mapAt(
  nodes: PgnNode[],
  [san, ...rest]: string[],
  fn: (n: PgnNode) => PgnNode | null,
): PgnNode[] {
  return nodes.flatMap((n) => {
    if (n.san !== san) return [n];
    if (rest.length > 0) return [{ ...n, children: mapAt(n.children, rest, fn) }];
    return fn(n) ?? [];
  });
}

export const setNote =
  (sans: string[], note: string): Edit =>
  (tree) => ({
    ...tree,
    children: mapAt(tree.children, sans, (n) => ({
      ...n,
      comment: note.replace(/\s+/g, " ").trim() || undefined,
    })),
  });

export const removeFrom =
  (sans: string[]): Edit =>
  (tree) => ({ ...tree, children: mapAt(tree.children, sans, () => null) });

// Remove a complete line: only the moves no other line needs.
export const removeLine =
  (sans: string[]): Edit =>
  (tree) => {
    let nodes = tree.children;
    let cut = 1;
    for (const [i, san] of sans.entries()) {
      if (nodes.length > 1) cut = i + 1;
      const next = nodes.find((n) => n.san === san);
      if (!next) return tree; // it isn't here (any more)
      nodes = next.children;
    }
    // Not a leaf (any more): other lines continue from here.
    return nodes.length > 0 ? tree : removeFrom(sans.slice(0, cut))(tree);
  };

// The same repertoire for the other side. Its lines are built again and start from zero:
// what was learnt were the other side's moves. Null if that side has no lines.
export function forSide(study: Study, orientation: Orientation): Study | null {
  if (study.orientation === orientation) return study;
  const seen = new Set<string>();
  const lines = study.chapters
    .flatMap((c, i) => {
      try {
        return buildLines(c.pgn, orientation, i);
      } catch {
        return [];
      }
    })
    .filter((l) => {
      const sig = signature(l.moves);
      return !seen.has(sig) && seen.add(sig);
    });
  if (lines.length === 0) return null;
  const reset = ({ id, chapterIdx, moves }: Line): Line => ({
    id,
    chapterIdx,
    moves,
    attempts: 0,
    misses: 0,
    sched: newSchedule(),
    lineTimes: [],
    moveTimes: {},
  });
  return {
    ...study,
    orientation,
    lines,
    ...(study.archived ? { archived: study.archived.map(reset) } : {}),
    weightsVersion: undefined,
  };
}

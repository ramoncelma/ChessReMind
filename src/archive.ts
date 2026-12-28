import { chapterLines, replaceTree } from "./chapterEdit";
import { uuid } from "./chessUtil";
import { mergeTrees, parsePgn, type PgnNode } from "./pgnTree";
import type { Line, Study } from "./types";

// Each chapter's archive: lines taken out of the repertoire but not deleted. They leave the
// chapter's PGN, so practice, statistics, the explorer and the rest don't know of them, and
// come back with their notes and progress. Archiving is `removeLines` with `archive`.

const sig = (l: Line) => l.moves.map((m) => m.san).join(" ");

// Add to `after` the line that chapter `idx` had in `before`.
export function archivedCopy(before: Study, after: Study, sans: string[], idx: number): Study {
  const text = sans.join(" ");
  const own = chapterLines(before.chapters[idx], before.orientation).find((l) => sig(l) === text);
  if (!own) return after;
  const archived = after.archived ?? [];
  const known = before.lines.find((l) => sig(l) === text) ?? own;
  // It may go on in another chapter that also has it.
  const taken = [...after.lines, ...archived].some((l) => l.id === known.id);
  const { weight: _, weightLichess: _l, gmWdb: _g, lichessWdb: _w, ...progress } = known;
  return {
    ...after,
    archived: [
      ...archived.filter((l) => l.chapterIdx !== idx || sig(l) !== text),
      { ...progress, id: taken ? uuid() : known.id, moves: own.moves, chapterIdx: idx },
    ],
  };
}

const branch = ([m, ...rest]: Line["moves"]): PgnNode[] =>
  m ? [{ ...m, children: branch(rest) }] : [];

// Back to their chapters. If a longer line has all its moves by now, there's nothing to add.
export function restoreLines(study: Study, ids: string[]): Study {
  return (study.archived ?? [])
    .filter((l) => ids.includes(l.id))
    .reduce((s, line) => {
      try {
        const tree = parsePgn(s.chapters[line.chapterIdx].pgn);
        const whole = mergeTrees(tree, { ...tree, children: branch(line.moves) });
        const next = replaceTree(s, line.chapterIdx, whole);
        return next ? deleteArchived(next, [line.id]) : s;
      } catch {
        return s; // unreadable: it stays archived
      }
    }, study);
}

export const deleteArchived = (study: Study, ids: string[]): Study =>
  study.archived
    ? { ...study, archived: study.archived.filter((l) => !ids.includes(l.id)) }
    : study;

import { describe, expect, it } from "vitest";
import { findBadMoves, findConflicts, findRepeated, removeLines } from "../src/cleanup";
import { positionKey } from "../src/chessUtil";
import { dropChapter, editChapter, removeLine } from "../src/chapterEdit";
import { sanitizeSettings } from "../src/settings";
import type { Study } from "../src/types";
import { makeStudy, sans } from "./helpers";

const split = (s: string) => s.split(" ");
// As the app keeps it: a line that two chapters have is trained in the first one.
function repertoire(pgn: string | string[], side: "white" | "black" = "white"): Study {
  const s = makeStudy(pgn, side);
  const seen = new Set<string>();
  return {
    ...s,
    lines: s.lines
      .filter((l) => !seen.has(sans(l)) && seen.add(sans(l)))
      .map((l, i) => ({ ...l, attempts: i + 1, sched: { level: i + 1, due: 5 } })),
  };
}
const all = (s: Study) => s.lines.map(sans).sort();

describe("conflicts", () => {
  it("finds two moves of the user's in one position, by any order and in any chapter", () => {
    const s = repertoire([
      "1. d4 d5 2. c4 e6 3. Nc3 *",
      "1. c4 e6 2. d4 d5 3. Nf3 (3. Nc3) *",
    ]);
    const found = findConflicts(s);
    expect(found.map((c) => [c.before.join(" "), c.options.map((o) => o.san)])).toEqual([
      ["", ["c4", "d4"]],
      ["d4 d5 c4 e6", ["Nc3", "Nf3"]],
    ]);
    expect(found[1].options[0].lines).toHaveLength(2);
  });

  it("the opponent may have several replies", () => {
    expect(findConflicts(repertoire("1. e4 e5 (1... c5 2. Nf3) 2. Nf3 *"))).toEqual([]);
    expect(findConflicts(repertoire("1. e4 (1. d4 d5) 1... e5 (1... c5) *", "black"))).toHaveLength(1);
  });
});

describe("bad lines", () => {
  const s = repertoire("1. e4 e5 2. Nf3 (2. Qh5 Nc6 3. Bc4 g6) (2. f4 exf4 3. Nf3) 2... Nc6 *");
  const scores = (values: Record<string, number>) => {
    const byFen = new Map(
      s.lines.flatMap((l) =>
        l.moves.flatMap((m, i) => {
          const cp = values[l.moves.slice(0, i + 1).map((x) => x.san).join(" ")];
          return cp === undefined ? [] : [[positionKey(m.fenAfter), { cp }] as const];
        }),
      ),
    );
    return (fen: string) => byFen.get(positionKey(fen));
  };

  it("finds the first move that reaches the limit, and ignores what follows", () => {
    const { bad, unknown } = findBadMoves(
      s,
      scores({ e4: 30, "e4 e5 Nf3": 20, "e4 e5 Qh5": -100, "e4 e5 f4": -99, "e4 e5 f4 exf4 Nf3": -250 }),
      100,
    );
    expect(bad.map((b) => [...b.before, b.san].join(" "))).toEqual(["e4 e5 Qh5", "e4 e5 f4 exf4 Nf3"]);
    expect(unknown).toEqual([]); // Bc4 comes after a bad move
  });

  it("a position without a score isn't a good one", () => {
    const { bad, unknown } = findBadMoves(s, scores({ e4: 30 }), 100);
    expect(bad).toEqual([]);
    expect(unknown).toHaveLength(5); // Nf3, Qh5, f4 and the moves after those two
  });

  it("with Black it's the other way round", () => {
    const b = repertoire("1. e4 f6 2. d4 e6 *", "black");
    const at = (cp: number) => findBadMoves(b, () => ({ cp }), 100).bad.map((x) => x.san);
    expect(at(100)).toEqual(["f6"]);
    expect(at(-300)).toEqual([]);
    expect(findBadMoves(b, () => ({ mate: 5 }), 100).bad).toHaveLength(1);
  });

  it("the limit is a setting, 1 pawn unless changed", () => {
    expect(sanitizeSettings({}).badLineCp).toBe(100);
    expect(sanitizeSettings({ badLineCp: 150 }).badLineCp).toBe(150);
    expect(sanitizeSettings({ badLineCp: "x" }).badLineCp).toBe(100);
  });
});

describe("repeated lines", () => {
  const s = repertoire([
    "1. e4 e5 2. Nf3 (2. Nc3 Nf6) 2... Nc6 *",
    "1. e4 e5 2. Nc3 Nf6 *",
    "1. e4 e5 2. Nf3 Nc6 3. Bb5 (3. Bc4) *",
  ]);
  it("finds duplicates and lines inside a longer one", () => {
    expect(findRepeated(s)).toEqual([
      { sans: split("e4 e5 Nc3 Nf6"), chapters: [0, 1], keep: 0 },
      {
        sans: split("e4 e5 Nf3 Nc6"),
        chapters: [0],
        keep: null,
        within: { sans: split("e4 e5 Nf3 Nc6 Bb5"), chapter: 2 },
      },
    ]);
    // Moves that begin the same way in writing are not the same move.
    expect(findRepeated(repertoire(["1. e4 *", "1. e4 e5 *", "1. d4 *"]))).toHaveLength(1);
  });

  it("deleting a copy keeps the line and its progress in the other chapter", () => {
    const line = s.lines.find((l) => sans(l) === "e4 e5 Nc3 Nf6")!;
    const from = { idx: 0, chapter: s.chapters[0] };
    const out = removeLines(s, [{ sans: split("e4 e5 Nc3 Nf6"), from }], { onlyRepeated: true })!;
    expect(out.emptied).toEqual([]);
    expect(out.study.lines.find((l) => l.id === line.id)).toMatchObject({
      chapterIdx: 1,
      sched: line.sched,
    });
    expect(all(out.study)).toEqual(all(s));
    expect(findRepeated(out.study)).toHaveLength(1);
  });

  it("never deletes the last copy, even if asked for both", () => {
    const doomed = [0, 1].map((idx) => ({
      sans: split("e4 e5 Nc3 Nf6"),
      from: { idx, chapter: s.chapters[idx] },
    }));
    const { study } = removeLines(s, doomed, { onlyRepeated: true })!;
    expect(all(study)).toEqual(all(s));
  });

  it("a chapter left empty goes, and the others keep their lines", () => {
    const out = removeLines(
      s,
      [{ sans: split("e4 e5 Nc3 Nf6"), from: { idx: 1, chapter: s.chapters[1] } }],
      { onlyRepeated: true },
    )!;
    expect(out.emptied).toEqual(["Chapter 2"]);
    expect(out.study.chapters.map((c) => c.name)).toEqual(["Chapter 1", "Chapter 3"]);
    expect(out.study.lines.find((l) => sans(l).endsWith("Bb5"))!.chapterIdx).toBe(1);
    expect(all(out.study)).toEqual(all(s));
  });
});

describe("deleting lines", () => {
  it("takes them from every chapter that has them and keeps the rest", () => {
    const s = repertoire(["1. e4 e5 2. Nf3 (2. Nc3 Nf6) *", "1. e4 e5 2. Nc3 Nf6 *", "1. e4 c5 *"]);
    const out = removeLines(s, [{ sans: split("e4 e5 Nc3 Nf6") }])!;
    expect(out.emptied).toEqual(["Chapter 2"]);
    expect(all(out.study)).toEqual(["e4 c5", "e4 e5 Nf3"]);
    expect(out.study.lines.map((l) => l.sched.level).sort()).toEqual([1, 3]);
  });

  it("not if nothing would be left, and not a line that isn't there", () => {
    const s = repertoire("1. e4 e5 (1... c5) 2. Nf3 *");
    expect(removeLines(s, s.lines.map((l) => ({ sans: split(sans(l)) })))).toBeNull();
    expect(removeLines(s, [{ sans: split("e4 e5 Bc4") }])!.study).toBe(s);
  });

  it("a line another chapter also has goes on there, however it was deleted", () => {
    const s = repertoire(["1. e4 e5 (1... c5) *", "1. e4 e5 *"]);
    const edited = editChapter(s, 0, removeLine(split("e4 e5")));
    if (typeof edited === "string") throw new Error(edited);
    for (const next of [edited, dropChapter(s, 0)])
      expect(next.lines.find((l) => sans(l) === "e4 e5")!.sched.level).toBe(1);
  });
});

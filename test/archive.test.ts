import { describe, expect, it } from "vitest";
import { deleteArchived, restoreLines } from "../src/archive";
import { archivedIn, dropChapter, editChapter, forSide, removeLine, setNote, type Edit } from "../src/chapterEdit";
import { removeLines } from "../src/cleanup";
import { mergeStudies } from "../src/merge";
import { mergeTrees, parsePgn } from "../src/pgnTree";
import { updateFromStudy } from "../src/studyUpdate";
import { joinStudies, splitStudies } from "../src/syncParts";
import type { Study } from "../src/types";
import { sanitizeStudies } from "../src/validate";
import { makeStudy, sans } from "./helpers";

const split = (s: string) => s.split(" ");
const practised = (pgn: string | string[]): Study => {
  const s = makeStudy(pgn);
  const seen = new Set<string>();
  return {
    ...s,
    lines: s.lines
      .filter((l) => !seen.has(sans(l)) && seen.add(sans(l)))
      .map((l, i) => ({ ...l, attempts: i + 1, weight: 5, sched: { level: i + 2, due: 7, lastReview: i + 1 } })),
  };
};
const archive = (s: Study, ...lines: string[]) =>
  removeLines(s, lines.map((l) => ({ sans: split(l) })), { archive: true })!.study;
const live = (s: Study) => s.lines.map(sans).sort();
const kept = (s: Study) => (s.archived ?? []).map(sans).sort();
const restore = (s: Study) => restoreLines(s, s.archived!.map((l) => l.id));
const edit = (s: Study, e: Edit) => {
  const r = editChapter(s, 0, e);
  if (typeof r === "string") throw new Error(r);
  return r;
};

const PGN = "1. e4 e5 (1... c5 {Sharp} 2. Nf3 {Main} d6) 2. Nf3 Nc6 *";
const SICILIAN = "e4 c5 Nf3 d6";
const base = practised([PGN, "1. d4 d5 *"]);

describe("archiving", () => {
  it("takes the line out of the chapter and brings it back as it was", () => {
    const old = base.lines.find((l) => sans(l) === SICILIAN)!;
    const s = archive(base, SICILIAN);
    expect(live(s)).toEqual(["d4 d5", "e4 e5 Nf3 Nc6"]);
    expect(s.chapters[0].pgn).not.toContain("c5");
    expect(kept(s)).toEqual([SICILIAN]);

    const back = restore(s);
    expect(back.archived).toEqual([]);
    const line = back.lines.find((l) => sans(l) === SICILIAN)!;
    expect(line).toMatchObject({ id: old.id, sched: old.sched, attempts: old.attempts, chapterIdx: 0 });
    expect(line.moves.map((m) => m.comment)).toEqual([undefined, "Sharp", "Main", undefined]);
    expect(line.weight).toBeUndefined(); // may be old by now
    expect(live(back)).toEqual(live(base));
  });

  it("a chapter can be left with only archived lines, and filled again", () => {
    const s = archive(base, "d4 d5", SICILIAN, "e4 e5 Nf3 Nc6");
    expect(s.lines).toEqual([]);
    expect(s.chapters).toHaveLength(2);
    expect(live(restore(s))).toEqual(live(base));
    // Deleting its last line leaves the archive.
    const one = edit(archive(base, SICILIAN), removeLine(split("e4 e5 Nf3 Nc6")));
    expect(archivedIn(one, 0)).toHaveLength(1);
  });

  it("a line that another chapter has goes on there", () => {
    const two = practised(["1. e4 e5 (1... c5) *", "1. e4 e5 *"]);
    const from = { idx: 0, chapter: two.chapters[0] };
    const { study } = removeLines(two, [{ sans: split("e4 e5"), from }], { archive: true })!;
    expect(live(study)).toEqual(["e4 c5", "e4 e5"]);
    expect(study.archived![0].id).not.toBe(study.lines.find((l) => sans(l) === "e4 e5")!.id);
    expect(live(restore(study))).toEqual(["e4 c5", "e4 e5"]);
    expect(archive(two, "e4 e5").archived!.map((l) => l.chapterIdx)).toEqual([0, 1]);
  });

  it("moves with its chapter, and goes with it", () => {
    const s = archive(practised(["1. c4 *", PGN]), SICILIAN);
    expect(dropChapter(s, 0).archived![0].chapterIdx).toBe(0);
    expect(dropChapter(s, 1).archived).toEqual([]);
  });

  it("added again by hand or from Lichess, it's no longer archived and keeps its progress", () => {
    const s = archive(base, SICILIAN);
    const added = edit(s, (t) => mergeTrees(t, parsePgn("1. e4 c5 2. Nf3 d6")));
    expect(added.archived).toEqual([]);
    expect(added.lines.find((l) => sans(l) === SICILIAN)!.attempts).toBeGreaterThan(0);
  });

  it("when a longer line has its moves, restoring only empties the archive", () => {
    const s = edit(archive(base, SICILIAN), (t) => mergeTrees(t, parsePgn("1. e4 c5 2. Nf3 d6 3. d4")));
    expect(kept(s)).toEqual([SICILIAN]);
    expect(live(restore(s))).toEqual(live(s));
    expect(deleteArchived(s, [s.archived![0].id]).archived).toEqual([]);
  });

  it("changing sides keeps the archive but not its progress", () => {
    const s = forSide(archive(base, SICILIAN), "black")!;
    expect(s.archived![0]).toMatchObject({ attempts: 0, sched: { level: 0 } });
  });

  it("a Lichess update doesn't bring it back", () => {
    const link = `[ChapterURL "https://lichess.org/study/abcdefgh/ijklmnop"]\n\n`;
    const s = practised(`${link}${PGN}`);
    const theirs = { name: "x", pgn: `${link}1. e4 e5 (1... c5 {Sharp} 2. Nf3 {Main} d6) 2. Nf3 Nc6 3. Bb5 *` };
    const some = updateFromStudy(archive(s, SICILIAN), [theirs]);
    expect(live(some)).toEqual(["e4 e5 Nf3 Nc6 Bb5"]);
    expect(kept(some)).toEqual([SICILIAN]);
    const all = archive(s, SICILIAN, "e4 e5 Nf3 Nc6");
    expect(live(updateFromStudy(all, [{ name: "x", pgn: s.chapters[0].pgn }]))).toEqual([]);
  });
});

describe("the archive is kept", () => {
  it("in a backup and in the account's copy", async () => {
    const s = archive(base, SICILIAN);
    const same = (raw: unknown) => {
      const [r] = sanitizeStudies(raw);
      expect(kept(r)).toEqual([SICILIAN]);
      expect(r.archived![0].sched.level).toBe(s.archived![0].sched.level);
      expect(live(restore(r))).toEqual(live(base));
    };
    same(JSON.parse(JSON.stringify([s])));
    const cloud = await splitStudies([s]);
    expect(JSON.stringify(cloud.studies)).not.toContain("fenAfter");
    same(joinStudies(JSON.parse(JSON.stringify(cloud.studies)), cloud.parts));
    expect(sanitizeStudies([{ ...s, archived: undefined }])[0]).not.toHaveProperty("archived");
    expect(sanitizeStudies([{ ...s, archived: [null, { moves: [] }, 3] }])[0].archived).toEqual([]);
  });

  const both = (a: Study, b: Study, check: (s: Study) => void, from: Study | undefined = base) => {
    check(mergeStudies([a], [b], from && [from])[0]);
    check(mergeStudies([b], [a], from && [from])[0]);
  };

  it("when two devices are combined", () => {
    const a = archive(base, SICILIAN);
    // The other one practised it meanwhile.
    const b = {
      ...base,
      lines: base.lines.map((l) => ({ ...l, attempts: 50, sched: { ...l.sched, level: 8, lastReview: 99 } })),
    };
    both(a, b, (s) => {
      expect(live(s)).toEqual(["d4 d5", "e4 e5 Nf3 Nc6"]);
      expect(s.archived).toHaveLength(1);
      expect(s.archived![0].sched.level).toBe(8);
    });
    // Everything in a chapter archived: it isn't filled again.
    both(archive(base, "d4 d5"), archive(base, SICILIAN), (s) => {
      expect(live(s)).toEqual(["e4 e5 Nf3 Nc6"]);
      expect(kept(s)).toEqual(["d4 d5", SICILIAN]);
      expect(s.chapters).toHaveLength(2);
    });
  });

  it("and what one took out of the archive stays out", () => {
    const from = archive(base, SICILIAN);
    both(restore(from), from, (s) => {
      expect(kept(s)).toEqual([]);
      expect(live(s)).toEqual(live(base));
    }, from);
    both(deleteArchived(from, [from.archived![0].id]), from, (s) => {
      expect(kept(s)).toEqual([]);
      expect(live(s)).toEqual(live(from));
    }, from);
  });

  it("even if the other device has an older version, which drops the archive", () => {
    const from = archive(base, SICILIAN);
    const { archived: _, ...old } = from;
    both(from, old, (s) => expect(kept(s)).toEqual([SICILIAN]), from);
  });

  it("a note added on the other device brings it back", () =>
    both(archive(base, SICILIAN), edit(base, setNote(split(SICILIAN), "New")), (s) => {
      expect(live(s)).toContain(SICILIAN);
      expect(kept(s)).toEqual([]);
    }));
});

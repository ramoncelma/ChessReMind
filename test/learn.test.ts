import { expect, it } from "vitest";
import { forSide } from "../src/chapterEdit";
import { firstUnknown } from "../src/learn";
import { mergeStudies } from "../src/merge";
import { inEnglish, writeSan } from "../src/notation";
import { parsePgn, PgnError } from "../src/pgnTree";
import { sanitizeSettings } from "../src/settings";
import { grade } from "../src/srs";
import { makeStudy, sans } from "./helpers";

const practised = (s: ReturnType<typeof makeStudy>, i: number) => ({
  ...s,
  lines: s.lines.map((l, j) =>
    j === i ? { ...l, attempts: 1, sched: grade(l.sched, "good") } : l,
  ),
});

it("shows a new line from the first of our moves that isn't known yet", () => {
  const study = makeStudy("1. e4 e5 (1... c5 2. Nf3) 2. Nf3 Nc6 3. Bb5");
  const [long, short] = [study.lines.find((l) => l.moves.length === 5)!, study.lines.find((l) => l.moves.length === 3)!];
  expect(firstUnknown(long, [study], study)).toBe(0);
  const after = practised(study, study.lines.indexOf(short));
  expect(firstUnknown(long, [after], after)).toBe(2); // 2. Nf3 was against 1... c5
  const other = { ...practised(study, study.lines.indexOf(long)), id: "other" };
  expect(firstUnknown({ ...long, id: "x" }, [study, other], study)).toBe(null);
});

it("reads a PGN with the pieces in another language, and leaves notes alone", () => {
  const pgn = '[Event "Apertura (C)"]\n\n1. e4 e5 2. Cf3 {Cf3 ataca} Cc6 3. Ab5 (3. Ac4 Cf6 4. O-O) 3... a6 *';
  const out = inEnglish(pgn, "es");
  expect(out).toContain("2. Nf3 {Cf3 ataca} Nc6 3. Bb5 (3. Bc4 Nf6 4. O-O)");
  expect(out).toContain('[Event "Apertura (C)"]');
  expect(inEnglish("1. e4 e5 2. Sf3 Sc6 3. Lb5", "en")).toBe("1. e4 e5 2. Nf3 Nc6 3. Bb5");
  expect(inEnglish("1. e4 e5 2. Nf3", "es")).toBe("1. e4 e5 2. Nf3");
  expect(() => inEnglish("1. e4 e5 2. Ke3", "es")).toThrow(PgnError);
  expect(parsePgn("1. e4 e5 2. ♘f3 ♞c6").children[0].children[0].children[0].san).toBe("Nf3");
});

it("writes moves in the user's language or with figurines", () => {
  expect(writeSan("Nbxd7+", "local", "es")).toBe("Cbxd7+");
  expect(writeSan("bxa8=Q", "local", "de")).toBe("bxa8=D");
  expect(writeSan("O-O", "local", "es")).toBe("O-O");
  expect(writeSan("Bb5", "figurine", "en")).toBe("♗b5");
  expect(writeSan("Bb5", "english", "es")).toBe("Bb5");
});

it("changes a repertoire's side, starting its lines from zero", () => {
  const study = practised(makeStudy("1. e4 e5 (1... c5)"), 0);
  const black = forSide(study, "black")!;
  expect(black.orientation).toBe("black");
  expect(black.lines.map(sans).sort()).toEqual(["e4 c5", "e4 e5"]);
  expect(black.lines.every((l) => l.attempts === 0 && l.sched.level === 0)).toBe(true);
  expect(forSide(makeStudy("1. e4"), "black")).toBe(null);
});

it("a side changed on one device wins over practising on another", () => {
  const base = makeStudy("1. e4 e5 (1... c5)");
  const turned = forSide(base, "black")!;
  const played = practised(base, 0);
  for (const pair of [[turned, played], [played, turned]] as const) {
    const [out] = mergeStudies([pair[0]], [pair[1]], [base]);
    expect(out.orientation).toBe("black");
    expect(out.lines).toHaveLength(2);
    expect(out.lines.every((l) => l.attempts === 0)).toBe(true);
  }
});

it("keeps the new settings, and gives older ones their defaults", () => {
  const old = sanitizeSettings({});
  expect([old.showLineTitle, old.teachNewLines, old.notation]).toEqual([true, true, "english"]);
  const set = { showLineTitle: false, teachNewLines: false, notation: "figurine" };
  expect(sanitizeSettings(set)).toMatchObject(set);
});

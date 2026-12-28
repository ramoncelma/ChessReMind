import { normSan } from "../chessUtil";
import { linesAfter } from "../games";
import { useSan, useT } from "../i18n";
import { go } from "../route";
import type { Study } from "../types";

// From a game to the whole line in Read, at the move that was missed. One button for each of
// the repertoire's moves there, which is normally one.
export function ReviewLine({
  study,
  before,
  expected,
}: {
  study: Study;
  before: string[]; // the game's moves up to that position
  expected: string[];
}) {
  const t = useT();
  const san = useSan();
  const found = expected.flatMap((move) => {
    const line = linesAfter(study, [...before, normSan(move)])[0];
    return line ? [{ move, line }] : [];
  });
  return found.map(({ move, line }) => (
    <button
      key={move}
      className="primary"
      onClick={() => go("read", study.id, line.chapterIdx, line.id, before.length + 1)}
    >
      {found.length > 1 ? t("rg.reviewMove", { move: san(move) }) : t("rg.reviewLine")}
    </button>
  ));
}

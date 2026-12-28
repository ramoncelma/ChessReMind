import { normSan, positionKey } from "./chessUtil";
import { isNew } from "./srs";
import type { Line, Study } from "./types";

// A line never practised is shown before it's asked. What's already known from other lines
// isn't shown again: only from the first of our moves that is new. Null if there's none.
export function firstUnknown(line: Line, studies: Study[], study: Study): number | null {
  const side = study.orientation === "white" ? "w" : "b";
  const key = (m: Line["moves"][number]) => `${positionKey(m.fenBefore)} ${normSan(m.san)}`;
  const known = new Set<string>();
  for (const s of studies)
    if (s.orientation === study.orientation)
      for (const l of s.lines)
        if (l.id !== line.id && !isNew(l.sched))
          for (const m of l.moves) if (m.color === side) known.add(key(m));
  const at = line.moves.findIndex((m) => m.color === side && !known.has(key(m)));
  return at < 0 ? null : at;
}

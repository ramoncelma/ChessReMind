import { nowSrs } from "../clock";
import { formatUntil, levelInterval, levelName, useSan, useT } from "../i18n";
import { go, swap, useRoute } from "../route";
import { isDue, isNew } from "../srs";
import { atLevel, retention } from "../stats";
import type { Line, Study } from "../types";
import type { LineItem } from "../useStudies";
import { LevelDot, LevelStrip } from "./ui";

const FEW = 8; // lines shown without having to open their chapter

// The levels on the dashboard. One of them can be opened to see its lines by chapter. It's in
// the address ("#dashboard/level/3"), so coming back from a line finds it open.
export function Levels({
  studies,
  onStart,
}: {
  studies: Study[];
  onStart: (items: LineItem[]) => void;
}) {
  const t = useT();
  const { path } = useRoute();
  const open = path[0] === "level" && /^\d+$/.test(path[1] ?? "") ? Number(path[1]) : null;
  const lines = studies.flatMap((s) => s.lines);
  return (
    <div className="level-list">
      <LevelStrip lines={lines} />
      {retention(lines).levels.map((n, i) => {
        const isOpen = open === i && n > 0;
        return (
          <div key={i} className="level-item">
            <button
              className="level-row"
              disabled={n === 0}
              aria-expanded={isOpen}
              onClick={() => (isOpen ? swap("dashboard") : swap("dashboard", "level", i))}
            >
              <LevelDot level={i} />
              <span className="level-name">
                {levelName(t, i)}
                {i > 0 && <span className="muted small"> · {levelInterval(t, i)}</span>}
              </span>
              <span className="level-count">{n}</span>
              <span className="level-arrow" aria-hidden="true" />
            </button>
            {isOpen && <Breakdown studies={studies} level={i} total={n} onStart={onStart} />}
          </div>
        );
      })}
    </div>
  );
}

function Breakdown({
  studies,
  level,
  total,
  onStart,
}: {
  studies: Study[];
  level: number;
  total: number;
  onStart: (items: LineItem[]) => void;
}) {
  const t = useT();
  const groups = studies.flatMap((study) =>
    study.chapters.flatMap((chapter, idx) => {
      const lines = atLevel(study.lines, level)
        .filter((l) => l.chapterIdx === idx)
        .sort((a, b) => a.sched.due - b.sched.due);
      return lines.length ? [{ study, idx, name: chapter.name, lines }] : [];
    }),
  );
  const items = groups.flatMap(({ study, lines }) =>
    lines.filter((l) => !l.paused).map((line) => ({ studyId: study.id, line })),
  );
  return (
    <div className="level-lines">
      {items.length > 0 && (
        <button className="primary small" onClick={() => onStart(items)}>
          {t("practice.linesDue", { n: items.length })}
        </button>
      )}
      {groups.map(({ study, idx, name, lines }) => (
        <details key={`${study.id} ${idx}`} open={total <= FEW || undefined}>
          <summary>
            {studies.length > 1 && `${study.name} · `}
            {name} ({lines.length})
          </summary>
          <ul className="pick-list">
            {lines.map((l) => (
              <LevelLine key={l.id} study={study} line={l} />
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

function LevelLine({ study, line }: { study: Study; line: Line }) {
  const t = useT();
  const san = useSan();
  const { paused, sched, moves } = line;
  const when = paused
    ? t("lines.paused")
    : isNew(sched)
      ? ""
      : isDue(sched)
        ? t("dash.today")
        : t("read.next", { x: formatUntil(t.lang, sched.due - nowSrs()) });
  return (
    <li>
      <button onClick={() => go("read", study.id, line.chapterIdx, line.id)}>
        <span>{moves.map((m) => san(m.san)).join(" ")}</span>
        {when && <span className="muted small">{when}</span>}
      </button>
    </li>
  );
}

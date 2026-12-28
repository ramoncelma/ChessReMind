import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatScore, moveLabel, normSan, numberedMoves } from "../chessUtil";
import {
  findBadMoves,
  findConflicts,
  findRepeated,
  isBad,
  removeLines,
  type BadMove,
  type Conflict,
  type Doomed,
  type Repeated,
} from "../cleanup";
import { MiniBoard } from "../components/MiniBoard";
import { Segmented, toast } from "../components/ui";
import type { EvalResult } from "../engine";
import { ensureEngineCacheLoaded, lookupEval, peekEval } from "../engineCache";
import { useSan, useT } from "../i18n";
import { bestMoves } from "../localEngine";
import { go, swap } from "../route";
import { getSettings, useSettings } from "../settings";
import type { Line, Study } from "../types";
import type { StudyActions } from "../useStudies";

const KINDS = ["conflicts", "bad", "repeated"] as const;
const FIRST = 20;

// "Repertoire → Review": lines that contradict each other, lose, or are there twice, each
// with a button to delete them. "#repertoire/review/<kind>/<study>"; no study = all of them.
export function Review({
  studies,
  actions,
  path,
}: {
  studies: Study[];
  actions: StudyActions;
  path: string[];
}) {
  const t = useT();
  const kind = KINDS.find((k) => k === path[0]) ?? "conflicts";
  const one = studies.find((s) => s.id === path[1]);
  const shown = useMemo(() => (one ? [one] : studies), [one, studies]);
  if (studies.length === 0) return <p className="muted">{t("practice.nothingSub")}</p>;
  const View = { conflicts: Conflicts, bad: BadLines, repeated: RepeatedLines }[kind];
  return (
    <div className="stack">
      <Segmented
        compact
        label={t("repertoire.reviewTab")}
        value={kind}
        options={KINDS.map((k) => ({ value: k, label: t(`review.${k}`) }))}
        onChange={(k) => swap("repertoire", "review", k, ...(one ? [one.id] : []))}
      />
      {studies.length > 1 && (
        <select
          className="select"
          aria-label={t("common.repertoire")}
          value={one?.id ?? ""}
          onChange={(e) =>
            swap("repertoire", "review", kind, ...(e.target.value ? [e.target.value] : []))
          }
        >
          <option value="">{t("common.allRepertoires")}</option>
          {studies.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({t(`side.${s.orientation}`)})
            </option>
          ))}
        </select>
      )}
      <View studies={shown} actions={actions} />
    </div>
  );
}

interface ViewProps {
  studies: Study[];
  actions: StudyActions;
}

// The two ways to be rid of some lines. Only deleting asks first: the archive can be undone.
function Remove({
  study,
  doomed,
  actions,
  onlyRepeated,
  label,
}: {
  study: Study;
  doomed: Doomed[];
  actions: StudyActions;
  onlyRepeated?: boolean;
  label?: { archive: string; remove: string };
}) {
  const t = useT();
  const n = doomed.length;
  const archive = () => {
    actions.removeLines(study.id, doomed, { onlyRepeated, archive: true });
    toast(t("archive.done", { n }));
  };
  const remove = () => {
    const out = removeLines(study, doomed, { onlyRepeated });
    if (!out) return toast(t("review.nothingLeft"));
    const ask = [
      t(onlyRepeated ? "review.confirmRepeated" : "review.confirm", { n }),
      out.emptied.length > 0 &&
        t("review.confirmChapters", { n: out.emptied.length, names: out.emptied.join(", ") }),
    ];
    if (!confirm(ask.filter(Boolean).join("\n\n"))) return;
    actions.removeLines(study.id, doomed, { onlyRepeated });
    toast(t("review.deleted", { n }));
  };
  return (
    <span className="review-actions">
      <button className="small" onClick={archive}>
        {label?.archive ?? t("review.archive", { n })}
      </button>
      <button className="small danger" onClick={remove}>
        {label?.remove ?? t("review.delete", { n })}
      </button>
    </span>
  );
}

const sansOf = (l: Line) => l.moves.map((m) => m.san);
const whole = (lines: Line[]): Doomed[] => lines.map((l) => ({ sans: sansOf(l) }));

// One repertoire's findings, the first few unless asked for all.
function Findings<T>({
  study,
  titled,
  items,
  action,
  children,
}: {
  study: Study;
  titled: boolean;
  items: T[];
  action?: ReactNode;
  children: (item: T) => ReactNode;
}) {
  const t = useT();
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  return (
    <section className="stack">
      {titled && <h3 className="list-title">{study.name}</h3>}
      {action}
      <ul className="list">{items.slice(0, all ? undefined : FIRST).map(children)}</ul>
      {!all && items.length > FIRST && (
        <button className="link small" onClick={() => setAll(true)}>
          {t("common.showAll", { n: items.length })}
        </button>
      )}
    </section>
  );
}

// The position and how to get there.
function Position({
  study,
  fen,
  before,
  children,
}: {
  study: Study;
  fen: string;
  before: string[];
  children?: ReactNode;
}) {
  const t = useT();
  const san = useSan();
  return (
    <div className="review-head">
      <MiniBoard fen={fen} orientation={study.orientation} />
      <div className="grow stack">
        <span>
          {before.length ? numberedMoves(before.map(san)) : t("common.startingPosition")}
        </span>
        {children}
        <button className="link small" onClick={() => go("explorer", study.id, ...before)}>
          {t("review.explore")}
        </button>
      </div>
    </div>
  );
}

// The lines a button would delete, each opening in Read at the move in question.
function LineLinks({ study, lines, ply }: { study: Study; lines: Line[]; ply: number }) {
  const t = useT();
  const san = useSan();
  return (
    <details>
      <summary>{t("review.seeLines", { n: lines.length })}</summary>
      <ul className="pick-list">
        {lines.map((l) => (
          <li key={l.id}>
            <button onClick={() => go("read", study.id, l.chapterIdx, l.id, ply + 1)}>
              <span>{numberedMoves(sansOf(l).map(san), ply)}</span>
              <span className="muted small">{study.chapters[l.chapterIdx]?.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Conflicts({ studies, actions }: ViewProps) {
  const t = useT();
  const san = useSan();
  useScores();
  const found = useMemo(() => studies.map((s) => ({ s, items: findConflicts(s) })), [studies]);
  return (
    <>
      <p className="muted small">{t("review.conflictsHelp")}</p>
      {found.every((f) => f.items.length === 0) && <p>{t("review.conflictsNone")}</p>}
      {found.map(({ s, items }) => (
        <Findings<Conflict> key={s.id} study={s} titled={studies.length > 1} items={items}>
          {(c) => (
            <li key={c.fen} className="study-card">
              <Position study={s} fen={c.fen} before={c.before} />
              {c.options.map((o) => {
                const score = peekEval(o.fen);
                return (
                  <div key={o.san} className="review-option">
                    <div className="row wrap">
                      <span>
                        <strong>{moveLabel(c.before.length, san(o.san))}</strong>
                        {score && <span className="muted small"> · SF {formatScore(score)}</span>}
                      </span>
                      <Remove study={s} doomed={whole(o.lines)} actions={actions} />
                    </div>
                    <LineLinks study={s} lines={o.lines} ply={c.before.length} />
                  </div>
                );
              })}
            </li>
          )}
        </Findings>
      ))}
    </>
  );
}

// Render again when the scores kept on this device are ready.
function useScores(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let on = true;
    void ensureEngineCacheLoaded().then(() => on && setReady(true));
    return () => {
      on = false;
    };
  }, []);
  return ready;
}

const GIVE_UP = 5; // failures in a row

function BadLines({ studies, actions }: ViewProps) {
  const t = useT();
  const san = useSan();
  const ready = useScores();
  const { badLineCp } = useSettings();
  const [scored, setScored] = useState(0);
  const [tried, setTried] = useState<ReadonlySet<string>>(new Set());
  const [running, setRunning] = useState<AbortController | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(studies);
  latest.current = studies;

  const found = useMemo(
    () => (ready ? studies.map((s) => ({ s, ...findBadMoves(s, peekEval, badLineCp) })) : []),
    [studies, ready, badLineCp, scored],
  );
  const left = new Set(found.flatMap((f) => f.unknown.filter((fen) => !tried.has(fen)))).size;
  const missing = new Set(found.flatMap((f) => f.unknown)).size - left;

  useEffect(() => () => running?.abort(), [running]);
  const scope = studies.map((s) => s.id).join();
  useEffect(() => setRunning(null), [scope]);

  // Asks for one position after another, nearest to the start first. What's found is kept,
  // so it can be stopped and continued later.
  async function analyse() {
    const stop = new AbortController();
    const seen = new Set<string>();
    let failures = 0;
    setRunning(stop);
    setFailed(false);
    setTried(new Set());
    const next = () => {
      for (const study of latest.current)
        for (const fen of findBadMoves(study, peekEval, getSettings().badLineCp).unknown)
          if (!seen.has(fen)) return { study, fen };
      return null;
    };
    let queue: { study: Study; fen: string }[] = [];
    for (;;) {
      if (queue.length === 0) {
        const first = next();
        if (!first) break;
        const { unknown } = findBadMoves(first.study, peekEval, getSettings().badLineCp);
        queue = unknown.filter((fen) => !seen.has(fen)).map((fen) => ({ study: first.study, fen }));
      }
      const { study, fen } = queue.shift()!;
      const score = await lookupEval(fen, { priority: "background", signal: stop.signal });
      if (stop.signal.aborted) return;
      seen.add(fen);
      failures = score ? 0 : failures + 1;
      if (failures >= GIVE_UP) {
        setFailed(true);
        break;
      }
      // What follows a bad move needn't be asked for: work out again what's left.
      if (score && isBad(study, score, getSettings().badLineCp)) queue = [];
      setTried(new Set(seen));
      setScored((n) => n + 1);
    }
    setRunning(null);
  }

  const limits = {
    white: formatScore({ cp: -badLineCp }),
    black: formatScore({ cp: badLineCp }),
  };
  return (
    <>
      <p className="muted small">
        {t("review.badHelp", limits)}{" "}
        <button className="link small inline" onClick={() => go("settings", "practice")}>
          {t("review.changeLimit")}
        </button>
      </p>
      {ready && (left > 0 || running) && (
        <div className="stack">
          {running ? (
            <>
              <span className="muted small">{t("review.left", { n: left })}</span>
              <progress max={tried.size + left || 1} value={tried.size} />
              <button onClick={() => setRunning(null)}>{t("review.stop")}</button>
            </>
          ) : (
            <>
              <button className="primary" onClick={() => void analyse()}>
                {t("review.analyse", { n: left })}
              </button>
              <p className="muted small">{t("review.analyseHelp")}</p>
            </>
          )}
        </div>
      )}
      {failed && <p className="small warn-text">{t("review.failed")}</p>}
      {!running && missing > 0 && (
        <p className="muted small">{t("review.unknown", { n: missing })}</p>
      )}
      {ready && !running && left + missing === 0 && found.every((f) => f.bad.length === 0) && (
        <p>{t("review.badNone")}</p>
      )}
      {found.map(({ s, bad }) => (
        <Findings<BadMove> key={s.id} study={s} titled={studies.length > 1} items={bad}>
          {(b) => (
            <li key={`${b.fen} ${b.san}`} className="study-card">
              <Position study={s} fen={b.fen} before={b.before}>
                <span>
                  <strong>{moveLabel(b.before.length, san(b.san))}</strong>{" "}
                  <span className="warn-text">SF {formatScore(b.score)}</span>
                </span>
                <Better bad={b} />
              </Position>
              <LineLinks study={s} lines={b.lines} ply={b.before.length} />
              <Remove study={s} doomed={whole(b.lines)} actions={actions} />
            </li>
          )}
        </Findings>
      ))}
    </>
  );
}

const best = new Map<string, EvalResult>();

// The best move there. It may be the one played: then the harm was done before.
function Better({ bad }: { bad: BadMove }) {
  const t = useT();
  const san = useSan();
  const [result, setResult] = useState(best.get(bad.fen));
  useEffect(() => {
    if (best.has(bad.fen)) return setResult(best.get(bad.fen));
    const stop = new AbortController();
    void bestMoves(bad.fen, 1, { signal: stop.signal }).then((out) => {
      if (out.status !== "ok" || stop.signal.aborted) return;
      best.set(bad.fen, out.result);
      setResult(out.result);
    });
    return () => stop.abort();
  }, [bad.fen]);
  const top = result?.lines[0];
  if (!top?.pv[0]) return null;
  return (
    <span className="small">
      {normSan(top.pv[0]) === normSan(bad.san)
        ? t("review.noBetter")
        : t("review.better", {
            move: moveLabel(bad.before.length, san(top.pv[0])),
            score: formatScore(top),
          })}
    </span>
  );
}

function RepeatedLines({ studies, actions }: ViewProps) {
  const t = useT();
  const san = useSan();
  const found = useMemo(() => studies.map((s) => ({ s, items: findRepeated(s) })), [studies]);
  const copy = (s: Study, r: Repeated, idx: number): Doomed => ({
    sans: r.sans,
    from: { idx, chapter: s.chapters[idx] },
  });
  return (
    <>
      <p className="muted small">{t("review.repeatedHelp")}</p>
      {found.every((f) => f.items.length === 0) && <p>{t("review.repeatedNone")}</p>}
      {found.map(({ s, items }) => {
        const spare = items.flatMap((r) =>
          r.chapters.filter((idx) => idx !== r.keep).map((idx) => copy(s, r, idx)),
        );
        return (
          <Findings<Repeated>
            key={s.id}
            study={s}
            titled={studies.length > 1}
            items={items}
            action={
              spare.length > 1 && (
                <Remove
                  study={s}
                  doomed={spare}
                  actions={actions}
                  onlyRepeated
                  label={{
                    archive: t("review.archiveRepeated", { n: spare.length }),
                    remove: t("review.deleteRepeated", { n: spare.length }),
                  }}
                />
              )
            }
          >
            {(r) => (
              <li key={r.sans.join(" ")} className="study-card">
                <span>{numberedMoves(r.sans.map(san))}</span>
                {r.within ? (
                  <span className="muted small">
                    {t("review.within", { chapter: s.chapters[r.within.chapter].name })}{" "}
                    {numberedMoves(r.within.sans.map(san))}
                  </span>
                ) : (
                  <span className="muted small">{t("review.twice", { n: r.chapters.length })}</span>
                )}
                {r.chapters.map((idx) => (
                  <div key={idx} className="row wrap review-option">
                    <span>{s.chapters[idx].name}</span>
                    <Remove
                      study={s}
                      doomed={[copy(s, r, idx)]}
                      actions={actions}
                      onlyRepeated
                      label={{ archive: t("review.archiveHere"), remove: t("review.deleteHere") }}
                    />
                  </div>
                ))}
              </li>
            )}
          </Findings>
        );
      })}
    </>
  );
}

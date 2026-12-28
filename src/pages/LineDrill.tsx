import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { moveLabel, positionKey } from "../chessUtil";
import { Board, type BoardArrow } from "../components/Board";
import { Icon } from "../components/Icon";
import { SignInButtons } from "../components/SignIn";
import { inDemo } from "../demo";
import { moveLoss } from "../engineCache";
import { formatUntil, useSan, useT } from "../i18n";
import { lichessAnalysisUrl } from "../lichess";
import { getSettings, updateSettings, useSettings } from "../settings";
import { grade, isDue, isNew, memoryOf, RESPONSE_TIMEOUT_MS, type Grade } from "../srs";
import { appendReview } from "../storage";
import type { Line, Study } from "../types";
import type { LineItem } from "../useStudies";

interface Props {
  items: LineItem[];
  studies: Study[];
  updateLine: (studyId: string, line: Line) => void;
  onOpenRead: (studyId: string, lineId: string, ply: number) => void;
  onDone: () => void;
  active: boolean; // false while the user looks something up in Read
}

type Why = "wrong" | "hint" | "slow";
interface Miss {
  ply: number;
  san: string; // what the line plays there
  why: Why;
}
// What the summary at the end says about a line.
interface Outcome {
  id: string;
  title: string;
  missed: string[];
  due: number;
}

type Phase =
  | { kind: "awaiting" }
  | { kind: "played"; fen: string } // right move shown; the reply is on its way
  | { kind: "checking" } // asking Stockfish about a different move
  | { kind: "equivalent" }
  | { kind: "wrong"; elsewhere?: string } // `elsewhere`: the line the move belongs to
  | { kind: "done" };

const GREEN = "rgba(46, 130, 60, 0.85)";
const RED = "rgba(200, 45, 60, 0.75)";
const MAX_TIMES = 20; // response times kept per line and per move
const GRADES: Grade[] = ["again", "hard", "good", "easy"];

const from = (line: Line, ply: number, side: string) => {
  while (ply < line.moves.length && line.moves[ply].color !== side) ply++;
  return ply;
};

// What a line is called: its repertoire and, if there are several, its chapter.
export function lineTitle(study: Study | undefined, chapterIdx: number): string {
  if (!study) return "";
  const chapter = study.chapters.length > 1 ? study.chapters[chapterIdx]?.name : "";
  return [study.name, chapter].filter(Boolean).join(" · ");
}

// Play lines from memory, one after another. Opponent moves play themselves. Lines that went
// wrong come back at the end of the session until they're played cleanly; those
// extra rounds don't change the schedule.
export default function LineDrill({
  items,
  studies,
  updateLine,
  onOpenRead,
  onDone,
  active,
}: Props) {
  const t = useT();
  const san = useSan();
  const [queue] = useState(items);
  const [index, setIndex] = useState(0);
  const [backlog, setBacklog] = useState<LineItem[]>([]);
  const [round, setRound] = useState(0); // bumps on every new line shown
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);

  const inMain = index < queue.length;
  const item = inMain ? queue[index] : backlog[0];

  if (!item) {
    const missed = outcomes.filter((o) => o.missed.length > 0);
    const clean = queue.length - missed.length;
    const pct = queue.length ? Math.round((clean / queue.length) * 100) : 0;
    const next = Math.min(...outcomes.map((o) => o.due)) - Date.now();
    return (
      <div className="page center">
        <div className="done-card">
          <div className="done-emoji">♟</div>
          <h2>{t("drill.sessionComplete")}</h2>
          <p className="muted">{t("drill.linesSummary", { n: queue.length, pct })}</p>
          {missed.length > 0 && (
            <div className="missed-lines">
              <h3 className="section-label">{t("drill.toWatch")}</h3>
              <ul>
                {missed.map((o) => (
                  <li key={o.id}>
                    <span className="muted small">{o.title}</span>
                    <strong>{o.missed.map(san).join(", ")}</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {next > 0 && Number.isFinite(next) && (
            <p className="muted small">
              {t("drill.nextReview", { x: formatUntil(t.lang, next) })}
            </p>
          )}
          <button className="primary big" autoFocus onClick={onDone}>
            {t("common.back")}
          </button>
          {inDemo() && (
            <>
              <p className="small">{t("drill.keepIt")}</p>
              <SignInButtons />
            </>
          )}
        </div>
      </div>
    );
  }

  function finished(missed: boolean, outcome?: Outcome) {
    if (outcome) setOutcomes((all) => [...all, outcome]);
    if (inMain) {
      setIndex((i) => i + 1);
      if (missed) setBacklog((b) => [...b, item]);
    } else {
      setBacklog(([head, ...rest]) => (missed ? [...rest, head] : rest));
    }
    setRound((r) => r + 1);
  }

  return (
    <div className="page drill">
      <div className="drill-top">
        <button className="icon-btn" onClick={onDone} aria-label={t("drill.end")}>
          <Icon name="close" size={20} />
        </button>
        <progress max={queue.length} value={inMain ? index : queue.length} />
        <span className="counter">
          {inMain ? `${index + 1}/${queue.length}` : `↻ ${backlog.length}`}
        </span>
      </div>
      {!inMain && <p className="retry-banner">{t("drill.secondChance")}</p>}
      <OneLine
        key={round}
        item={item}
        studies={studies}
        graded={inMain}
        last={inMain ? index + 1 === queue.length && backlog.length === 0 : backlog.length === 1}
        updateLine={updateLine}
        onOpenRead={onOpenRead}
        onFinished={finished}
        active={active}
      />
    </div>
  );
}

function OneLine({
  item,
  studies,
  graded,
  last,
  updateLine,
  onOpenRead,
  onFinished,
  active,
}: {
  item: LineItem;
  studies: Study[];
  graded: boolean;
  last: boolean;
  updateLine: Props["updateLine"];
  onOpenRead: Props["onOpenRead"];
  onFinished: (missed: boolean, outcome?: Outcome) => void;
  active: boolean;
}) {
  const t = useT();
  const san = useSan();
  const { showLineTitle } = useSettings();
  const study = studies.find((s) => s.id === item.studyId);
  const orientation = study?.orientation ?? "white";
  const side = orientation === "white" ? "w" : "b";

  // The line being played. It changes if the user transposes into, or prefers,
  // another line of the chapter.
  const [line, setLine] = useState(item.line);
  // A line never practised is read first, whole, and then asked. The others are asked at
  // once, and can be read again before starting.
  const [learning, setLearning] = useState(
    graded && getSettings().teachNewLines && isNew(item.line.sched),
  );
  const [reread, setReread] = useState(false);
  const [taught, setTaught] = useState(false);
  const [ply, setPly] = useState(() => from(item.line, 0, side));
  const [phase, setPhase] = useState<Phase>({ kind: "awaiting" });
  const [misses, setMisses] = useState<Miss[]>([]);
  // The last move that wasn't the line's.
  const [tried, setTried] = useState<{ from: string; to: string; san: string } | null>(null);
  // With the title hidden, a good move of another line isn't a miss: it says so, and which
  // line this is. From then on the user knows it.
  const [other, setOther] = useState<{ ply: number; text: string } | null>(null);
  const [hintPly, setHintPly] = useState<number | null>(null);
  const [replaying, setReplaying] = useState(false);
  const [now, setNow] = useState(0);
  const times = useRef(new Map<number, number>());
  const startedAt = useRef(Date.now());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  // The moves prepared for each position with this colour, to recognise other answers.
  const others = useMemo(() => {
    const map = new Map<string, { line: Line; ply: number; study: Study }[]>();
    for (const s of studies) {
      if (s.orientation !== orientation) continue;
      for (const l of s.lines)
        l.moves.forEach((m, i) => {
          if (m.color !== side) return;
          const key = positionKey(m.fenBefore);
          const here = map.get(key);
          if (here) here.push({ line: l, ply: i, study: s });
          else map.set(key, [{ line: l, ply: i, study: s }]);
        });
    }
    return map;
  }, [studies, orientation, side]);

  const move = line.moves[ply];
  const awaiting = phase.kind === "awaiting";
  const first = from(line, 0, side);

  useEffect(() => {
    if (!awaiting) return;
    startedAt.current = Date.now();
    setNow(0);
    const id = setInterval(() => setNow(Date.now() - startedAt.current), 500);
    return () => clearInterval(id);
  }, [awaiting, ply, line, learning]);

  const miss = (at: number, why: Why) =>
    setMisses((m) =>
      m.some((x) => x.ply === at) ? m : [...m, { ply: at, why, san: line.moves[at].san }],
    );
  const forgive = (at: number) => setMisses((m) => m.filter((x) => x.ply !== at));

  function goOn(l: Line, after: number) {
    const next = from(l, after + 1, side);
    if (learning && next >= l.moves.length) return ask();
    setPly(next);
    setPhase({ kind: next >= l.moves.length ? "done" : "awaiting" });
  }

  // The line has been shown, or the user already knows it: now from memory.
  function ask() {
    clearTimeout(timer.current);
    setLearning(false);
    setTaught(true);
    setPly(first);
    setPhase({ kind: "awaiting" });
  }

  function read() {
    setLearning(true);
    setReread(true);
  }

  function accept(l: Line, at: number) {
    const ms = Date.now() - startedAt.current;
    if (!learning) {
      if (!replaying) times.current.set(at, ms);
      if (ms > RESPONSE_TIMEOUT_MS) miss(ply, "slow");
    }
    setLine(l);
    setPhase({ kind: "played", fen: l.moves[at].fenAfter });
    timer.current = setTimeout(() => goOn(l, at), getSettings().opponentDelayMs);
  }

  function onMove(a: string, b: string): boolean {
    if (!awaiting) return false;
    const chess = new Chess(move.fenBefore);
    let mine: string;
    try {
      mine = chess.move({ from: a, to: b, promotion: move.promotion ?? "q" }).san;
    } catch {
      return false;
    }
    if (a === move.from && b === move.to) {
      accept(line, ply);
      return true;
    }
    if (learning) return false;
    const known = (others.get(positionKey(move.fenBefore)) ?? []).filter(
      (o) => o.line.moves[o.ply].from === a && o.line.moves[o.ply].to === b,
    );
    // In the same chapter the title can't tell the two lines apart.
    const near = known.find(
      (o) => o.study.id === study?.id && o.line.chapterIdx === line.chapterIdx,
    );
    if (near) {
      accept(near.line, near.ply);
      return true;
    }
    const elsewhere = known[0] && lineTitle(known[0].study, known[0].line.chapterIdx);
    if (elsewhere && !titleKnown) {
      startedAt.current = Date.now();
      setOther({
        ply,
        text: t("drill.goodElsewhere", { move: san(mine), other: elsewhere, line: title }),
      });
      return false;
    }
    setTried({ from: a, to: b, san: mine });
    miss(ply, "wrong");
    if (!getSettings().forgiveIfEngineEquivalent) {
      setPhase({ kind: "wrong", elsewhere });
      return false;
    }
    setPhase({ kind: "checking" });
    void moveLoss(move.fenBefore, move.san, mine).then((loss) =>
      setPhase((p) =>
        p.kind !== "checking"
          ? p
          : loss !== null && loss <= getSettings().forgiveCpTolerance
            ? { kind: "equivalent" }
            : { kind: "wrong", elsewhere },
      ),
    );
    return false;
  }

  function continueAfterMiss() {
    if (getSettings().replayFromStartOnMiss) {
      setReplaying(true);
      setPly(from(line, 0, side));
      setPhase({ kind: "awaiting" });
    } else goOn(line, ply);
  }

  // Slips beyond the depth the user wants memorised don't count.
  const counted = misses.filter((m) => m.ply < getSettings().maxMemorizationDepth);
  const live = study?.lines.find((l) => l.id === line.id) ?? line;
  // Playing it right after reading it says less about what was remembered.
  const justRead = reread && isDue(live.sched) && !isNew(live.sched);
  const suggested: Grade = counted.length > 0 ? "again" : justRead ? "hard" : "good";

  // Extra practice of a line that isn't due yet: a good run leaves its date
  // alone, anything else is graded as usual.
  const after = (g: Grade) =>
    g === "good" && !isDue(live.sched) ? live.sched : grade(live.sched, g);

  function finish(g: Grade) {
    let outcome: Outcome | undefined;
    if (graded) {
      const sched = after(g);
      const moveTimes = { ...live.moveTimes };
      let total = 0;
      for (const [at, ms] of times.current) {
        total += ms;
        moveTimes[at] = [...(moveTimes[at] ?? []), ms].slice(-MAX_TIMES);
      }
      outcome = {
        id: line.id,
        title,
        missed:
          g === "again" || counted.length > 0
            ? misses.map((m) => moveLabel(m.ply, m.san))
            : [],
        due: sched.due,
      };
      if (g === "again" && outcome.missed.length === 0)
        outcome.missed.push(line.moves.map((m) => m.san).join(" "));
      updateLine(item.studyId, {
        ...live,
        attempts: live.attempts + 1,
        misses: live.misses + (g === "again" ? 1 : 0),
        sched,
        lineTimes: [...live.lineTimes, total].slice(-MAX_TIMES),
        moveTimes,
      });
      void appendReview({ grade: g, line: line.id.slice(0, 8), ...memoryOf(live.sched) });
    }
    onFinished(g === "again", outcome);
  }

  // Keyboard: 1–4 grade, Enter = suggested / continue, H = hint.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!active || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement).closest("button, a, input") && e.key === "Enter") return;
      if (phase.kind === "done") {
        const g = e.key === "Enter" ? suggested : GRADES[Number(e.key) - 1];
        if (g) finish(g);
      } else if (learning) {
        if (awaiting && (e.key === "Enter" || e.key === "ArrowRight")) accept(line, ply);
        else if (awaiting && e.key === "ArrowLeft" && ply > first) setPly(ply - 2);
      } else if (phase.kind === "wrong" && e.key === "Enter") continueAfterMiss();
      else if (awaiting && e.key.toLowerCase() === "h") hint();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function hint() {
    setHintPly(ply);
    miss(ply, "hint");
  }

  const title = lineTitle(study, line.chapterIdx);
  const titleKnown = showLineTitle || other !== null;
  const showTitle = titleKnown || learning || phase.kind === "done";
  const notes = line.moves.flatMap((m, i) =>
    m.comment ? [{ label: moveLabel(i, san(m.san)), text: m.comment }] : [],
  );
  // The opponent's last note, and that of the move being taught.
  const lessonNotes = [line.moves[ply - 1]?.comment, move?.comment].filter(Boolean);

  const fen =
    phase.kind === "done"
      ? line.moves.at(-1)!.fenAfter
      : phase.kind === "played"
        ? phase.fen
        : phase.kind === "wrong"
          ? move.fenAfter // show the answer
          : move.fenBefore;
  const played = line.moves.slice(0, phase.kind === "done" ? undefined : ply);
  const over = now > RESPONSE_TIMEOUT_MS;
  const lastMove =
    phase.kind === "wrong"
      ? undefined // the arrows say it
      : phase.kind === "done"
        ? line.moves.at(-1)
        : line.moves[phase.kind === "played" ? ply : ply - 1];

  return (
    <>
      <div className="drill-title">
        {showTitle && <strong>{title}</strong>}
        <button
          className="link small"
          aria-label={t(showLineTitle ? "drill.hideTitle" : "drill.showTitle")}
          title={t(showLineTitle ? "drill.hideTitle" : "drill.showTitle")}
          onClick={() => updateSettings({ showLineTitle: !showLineTitle })}
        >
          <Icon name={showLineTitle ? "eye" : "eye-off"} size={20} />
          {!showTitle && t("drill.showTitle")}
        </button>
      </div>
      {learning && (
        <p className="retry-banner new">{t(reread ? "drill.reading" : "drill.newLine")}</p>
      )}
      {taught && awaiting && !replaying && ply === first && (
        <p className="retry-banner new">{t("drill.fromMemory")}</p>
      )}
      {other?.ply === ply && awaiting && (
        <p className="retry-banner" role="status">
          {other.text}
        </p>
      )}
      {replaying && <p className="retry-banner">{t("drill.replaying")}</p>}
      {line.id !== item.line.id && (
        <p className="muted small center-text">{t("drill.otherLine")}</p>
      )}
      <p className="line-context">
        {played.map((m) => san(m.san)).join(" ") || t("common.startingPosition")}
      </p>

      <Board
        fen={fen}
        orientation={orientation}
        onMove={awaiting ? onMove : undefined}
        hintSquare={awaiting && hintPly === ply ? move.from : undefined}
        lastMove={lastMove}
        arrows={
          phase.kind === "wrong"
            ? [
                ...(tried ? [[tried.from, tried.to, RED] as BoardArrow] : []),
                [move.from, move.to, GREEN],
              ]
            : learning && awaiting
              ? [[move.from, move.to, GREEN]]
              : []
        }
      />

      <div className="drill-status" aria-live="polite">
        {learning && (
          <div className="wrong-block">
            <span className="result">
              {t("drill.playThis", { move: san(move.san) })}
            </span>
            {lessonNotes.map((n, i) => (
              <p key={i} className="read-comment">
                {n}
              </p>
            ))}
            <div className="row wrong-actions">
              <button onClick={ask}>{t("drill.skipReading")}</button>
              <button
                aria-label={t("read.prev")}
                disabled={!awaiting || ply === first}
                onClick={() => setPly(ply - 2)}
              >
                <Icon name="back" size={20} />
              </button>
              <button className="primary" disabled={!awaiting} onClick={() => accept(line, ply)}>
                {t("common.next")}
              </button>
            </div>
          </div>
        )}

        {!learning && (awaiting || phase.kind === "played") && (
          <div className="awaiting-row">
            <span className="turn-pill">
              {t("drill.toMove", { side: t(`side.${orientation}`) })}
            </span>
            <span className={`timer ${over ? "over" : ""}`}>
              {Math.floor(now / 1000)}s{over && t("drill.timedOut")}
            </span>
            <button
              className="hint-btn"
              disabled={!awaiting || hintPly === ply}
              onClick={hint}
            >
              {t("drill.hint")}
            </button>
            {awaiting && !replaying && !taught && ply === first && (
              <button onClick={read}>{t("drill.readFirst")}</button>
            )}
            {graded && misses.length === 0 && (
              <p className="muted small rule">{t("drill.rule")}</p>
            )}
          </div>
        )}

        {phase.kind === "checking" && (
          <p className="muted">{t("drill.checking")}</p>
        )}

        {phase.kind === "equivalent" && (
          <div className="wrong-block">
            <span className="result correct">{t("drill.equivalent")}</span>
            <p className="muted small center-text">{t("drill.equivalentHelp")}</p>
            <div className="row wrong-actions">
              <button onClick={() => setPhase({ kind: "wrong" })}>
                {t("drill.showAnswer")}
              </button>
              <button
                className="primary"
                autoFocus
                onClick={() => {
                  forgive(ply);
                  setPhase({ kind: "awaiting" });
                }}
              >
                {t("common.retry")}
              </button>
            </div>
          </div>
        )}

        {phase.kind === "wrong" && (
          <div className="wrong-block">
            <span className="result wrong">
              ✕ {t("drill.linePlays")} <b>{san(move.san)}</b>
            </span>
            {tried && (
              <p className="muted small center-text">
                {t("drill.youPlayed", { move: san(tried.san) })}{" "}
                {phase.elsewhere && t("drill.isElsewhere", { line: phase.elsewhere })}
              </p>
            )}
            {move.comment && <p className="read-comment">{move.comment}</p>}
            <div className="row wrong-actions">
              <button
                title={t("drill.slipHelp")}
                onClick={() => {
                  forgive(ply);
                  goOn(line, ply);
                }}
              >
                {t("drill.slip")}
              </button>
              <button className="primary" onClick={continueAfterMiss}>
                {t("drill.continue")}
              </button>
            </div>
            <div className="wrong-links">
              <a
                className="analyze-link"
                href={lichessAnalysisUrl(played.map((m) => m.san), orientation)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("drill.analyze")}
              </a>
              <button
                className="analyze-link"
                onClick={() => onOpenRead(item.studyId, line.id, ply + 1)}
              >
                {t("drill.openRead")}
              </button>
            </div>
          </div>
        )}

        {phase.kind === "done" && (
          <div className="wrong-block">
            <span className={`result ${misses.length ? "wrong" : "correct"}`}>
              {misses.length ? t("drill.hadMistake") : t("drill.clean")}
            </span>
            {misses.length > 0 && (
              <p className="small center-text">
                {misses
                  .map(
                    (m) =>
                      `${moveLabel(m.ply, san(m.san))}: ${t(`drill.why.${m.why}`)}`,
                  )
                  .join(" · ")}
              </p>
            )}
            {misses.length > 0 && counted.length === 0 && (
              <p className="muted small center-text">{t("drill.lateOnly")}</p>
            )}
            {graded && <p className="muted small center-text">{t("drill.howWasIt")}</p>}
            {graded && suggested === "hard" && (
              <p className="muted small center-text">{t("drill.justRead")}</p>
            )}
            {graded ? (
              <div className="grade-row">
                {GRADES.map((g, i) => (
                  <button
                    key={g}
                    className={`grade ${g} ${g === suggested ? "suggested" : ""}`}
                    onClick={() => finish(g)}
                  >
                    {t(`grade.${g}`)}
                    <small>{formatUntil(t.lang, after(g).due - Date.now())}</small>
                    <kbd>{i + 1}</kbd>
                  </button>
                ))}
              </div>
            ) : (
              <button
                className="primary big"
                onClick={() => onFinished(misses.length > 0)}
              >
                {last && misses.length === 0 ? t("drill.finish") : t("drill.nextLine")}
              </button>
            )}
            {notes.length > 0 && (
              <details className="line-notes">
                <summary>{t("drill.notes", { n: notes.length })}</summary>
                <dl>
                  {notes.map((n) => (
                    <Fragment key={n.label}>
                      <dt>{n.label}</dt>
                      <dd>{n.text}</dd>
                    </Fragment>
                  ))}
                </dl>
              </details>
            )}
          </div>
        )}
      </div>
    </>
  );
}

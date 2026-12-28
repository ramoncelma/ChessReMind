import { useState } from "react";
import { Chess } from "chess.js";
import { normSan, shuffled } from "../chessUtil";
import { Board, GREEN, RED, type BoardArrow } from "../components/Board";
import { gameMeta, GameLink } from "../components/GameInfo";
import { BackButton, EmptyState } from "../components/ui";
import { deviationPly, type Deviation } from "../games";
import { useSan, useT } from "../i18n";
import { go } from "../route";
import type { Study } from "../types";

export interface DeviationRef extends Deviation {
  study: Study;
}

const plyOf = (d: DeviationRef) => deviationPly(d.study.orientation, d.fullmove);

function positionOf(d: DeviationRef): string | null {
  const chess = new Chess();
  try {
    for (const san of d.game.moves.slice(0, plyOf(d))) chess.move(san);
    return chess.fen();
  } catch {
    return null;
  }
}

// Arrows for the move played then and the repertoire's.
function arrowsOf(d: DeviationRef & { fen: string }): BoardArrow[] {
  const arrow = (san: string, color: string): BoardArrow[] => {
    try {
      const m = new Chess(d.fen).move(san);
      return [[m.from, m.to, color]];
    } catch {
      return [];
    }
  };
  return [...arrow(d.played, RED), ...d.expected.flatMap((e) => arrow(e, GREEN))];
}

// Replays the positions where the user left their repertoire in real games. The
// move they played then isn't mentioned until they answer, so the same slip can happen again.
export function MistakesMode({
  deviations,
  onBack,
}: {
  deviations: DeviationRef[];
  onBack: () => void;
}) {
  const t = useT();
  const show = useSan();
  const [order] = useState(() =>
    shuffled(deviations).flatMap((d) => {
      const fen = positionOf(d);
      return fen ? [{ ...d, fen }] : [];
    }),
  );
  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<"asking" | "wrong" | "right" | "shown">("asking");
  const [after, setAfter] = useState<string | null>(null);
  const dev = order[idx];

  if (!dev)
    return (
      <EmptyState
        title={t(order.length ? "fix.done" : "fix.none")}
        text={t(order.length ? "fix.doneText" : "fix.noneText")}
        action={t("common.back")}
        onAction={onBack}
      />
    );

  function onMove(from: string, to: string): boolean {
    const chess = new Chess(dev.fen);
    let san: string;
    try {
      san = chess.move({ from, to, promotion: "q" }).san;
    } catch {
      return false;
    }
    const ok = dev.expected.some((e) => normSan(e) === normSan(san));
    setPhase(ok ? "right" : "wrong");
    if (ok) setAfter(chess.fen());
    return ok;
  }

  const open = phase === "asking" || phase === "wrong";
  return (
    <div className="page drill">
      <div className="row">
        <BackButton onClick={onBack} />
        <span className="muted small">
          {idx + 1}/{order.length} · {dev.study.name}
        </span>
      </div>
      <p className="muted center-text">
        {t("fix.prompt", { opponent: dev.game.opponent, n: dev.fullmove })}
      </p>
      <Board
        fen={after ?? dev.fen}
        orientation={dev.study.orientation}
        onMove={open ? onMove : undefined}
        arrows={open ? [] : arrowsOf(dev)}
      />
      <div className="drill-status" aria-live="polite">
        {phase === "asking" && <span className="turn-pill">{t("games.yourMove")}</span>}
        {phase === "wrong" && (
          <div className="wrong-block">
            <span className="result wrong">✕ {t("games.tryAgain")}</span>
            <button onClick={() => setPhase("shown")}>{t("drill.showAnswer")}</button>
          </div>
        )}
        {!open && (
          <div className="wrong-block">
            <span className={`result ${phase === "right" ? "correct" : "wrong"}`}>
              {phase === "right" ? "✓ " : `${t("drill.linePlays")} `}
              {dev.expected.map(show).join(" / ")}
            </span>
            <p className="small center-text">
              {t("rg.gamePlayed", { move: show(dev.played) })}
            </p>
            <p className="muted small center-text">{gameMeta(t, dev.game, true)}</p>
            <button
              className="primary big"
              autoFocus
              onClick={() => {
                setIdx(idx + 1);
                setAfter(null);
                setPhase("asking");
              }}
            >
              {t("common.next")}
            </button>
            <div className="wrong-links">
              <GameLink game={dev.game} text="rg.viewGame" />
              <button
                className="analyze-link"
                onClick={() => go("realgames", "game", dev.study.id, dev.game.id)}
              >
                {t("rg.open")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

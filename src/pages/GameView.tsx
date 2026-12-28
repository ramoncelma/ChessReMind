import { useMemo, useState } from "react";
import { Chess } from "chess.js";
import { Board, GREEN, RED, type BoardArrow } from "../components/Board";
import { gameMeta, GameLink } from "../components/GameInfo";
import { Icon } from "../components/Icon";
import { MoveTree } from "../components/MoveTree";
import { ReviewLine } from "../components/ReviewLine";
import { BackButton } from "../components/ui";
import { deviationPly, type Deviation } from "../games";
import { useSan, useT } from "../i18n";
import type { PgnNode } from "../pgnTree";
import type { Study } from "../types";

// The game's moves, as far as they can be played, as a tree with a single branch.
function replay(moves: string[]): PgnNode[] {
  const chess = new Chess();
  const nodes: PgnNode[] = [];
  for (const san of moves) {
    try {
      const m = chess.move(san);
      const node: PgnNode = {
        san: m.san,
        from: m.from,
        to: m.to,
        color: m.color,
        fenBefore: m.before,
        fenAfter: m.after,
        children: [],
      };
      nodes.at(-1)?.children.push(node);
      nodes.push(node);
    } catch {
      break;
    }
  }
  return nodes;
}

// A real game that left the repertoire: opens at that position, with the move played in red
// and the repertoire's in green, and the rest of the game can be gone through.
export function GameView({
  study,
  deviation,
  onBack,
}: {
  study: Study;
  deviation: Deviation;
  onBack: () => void;
}) {
  const t = useT();
  const san = useSan();
  const { game, played, expected } = deviation;
  const at = deviationPly(study.orientation, deviation.fullmove);
  const nodes = useMemo(() => replay(game.moves), [game]);
  const [ply, setPly] = useState(Math.min(at, nodes.length)); // moves already played
  const last = nodes[ply - 1];
  const fen = last?.fenAfter ?? new Chess().fen();

  const arrows: BoardArrow[] = [];
  if (ply === at) {
    if (nodes[at]) arrows.push([nodes[at].from, nodes[at].to, RED]);
    for (const move of expected) {
      const m = new Chess(fen).moves({ verbose: true }).find((x) => x.san.replace(/[+#]$/, "") === move);
      if (m) arrows.push([m.from, m.to, GREEN]);
    }
  }

  const nav = (icon: "first" | "back" | "next", label: string, to: number) => (
    <button
      className="nav-btn"
      disabled={to < 0 || to > nodes.length || to === ply}
      aria-label={label}
      title={label}
      onClick={() => setPly(to)}
    >
      <Icon name={icon} />
    </button>
  );

  return (
    <div className="page read-page">
      <div className="row wrap">
        <BackButton onClick={onBack} />
        <span className="muted small grow">{study.name}</span>
      </div>
      <div className="read-layout">
        <div className="read-board">
          <Board fen={fen} orientation={study.orientation} lastMove={last} arrows={arrows} />
          <div className="read-controls">
            {nav("first", t("read.first"), 0)}
            {nav("back", t("read.prev"), ply - 1)}
            {nav("next", t("read.nextBtn"), ply + 1)}
            {ply !== at && (
              <button className="nav-btn" onClick={() => setPly(at)}>
                {t("rg.toMistake")}
              </button>
            )}
          </div>
          <p className="center-text">
            {t("rg.mistake", {
              n: deviation.fullmove,
              played: san(played),
              expected: expected.map(san).join(" / "),
            })}
          </p>
          <div className="row wrap wrong-actions">
            <ReviewLine study={study} before={game.moves.slice(0, at)} expected={expected} />
            <GameLink game={game} text="rg.viewGame" />
          </div>
          <p className="muted small center-text">{gameMeta(t, game, true)}</p>
        </div>
        <div className="read-panel">
          <MoveTree
            children={nodes.slice(0, 1)}
            current={last ?? null}
            onSelect={(path) => setPly(path.length)}
          />
        </div>
      </div>
    </div>
  );
}

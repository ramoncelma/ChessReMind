import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Chessboard, type PieceRenderObject, defaultArrowOptions } from "react-chessboard";
import { Chess, type Square } from "chess.js";
import { useT } from "../i18n";
import { pieceUrl } from "../pieces";
import { themeById, useSettings, type PieceSet } from "../settings";
import type { Orientation } from "../types";

export type BoardArrow = [from: string, to: string, color: string];

interface Props {
  fen: string;
  orientation: Orientation;
  // Omit for a read-only board. Return false to reject the move.
  onMove?: (from: string, to: string) => boolean;
  hintSquare?: string;
  lastMove?: { from: string; to: string }; // tinted
  arrows?: BoardArrow[];
}

function renderers(set: PieceSet): PieceRenderObject {
  const out: PieceRenderObject = {};
  for (const color of ["w", "b"])
    for (const type of ["P", "N", "B", "R", "Q", "K"]) {
      const code = color + type;
      out[code] = () => (
        <img
          src={pieceUrl(set, code)}
          alt={code}
          crossOrigin="anonymous"
          draggable={false}
          className="board-piece"
        />
      );
    }
  return out;
}

// Arrows for the right move and for the wrong one.
export const GREEN = "rgba(46, 130, 60, 0.85)";
export const RED = "rgba(200, 45, 60, 0.75)";

const span = (x: string, y: string, i: number) => Math.abs(x.charCodeAt(i) - y.charCodeAt(i));
const reach = ([from, to]: BoardArrow) => Math.max(span(from, to, 0), span(from, to, 1));
const overlap = (arrows: BoardArrow[]) =>
  new Set(arrows.map(([from]) => from)).size < arrows.length;

export function Board({ fen, orientation, onMove, hintSquare, lastMove, arrows }: Props) {
  const t = useT();
  const { boardThemeId, pieceSet } = useSettings();
  const [selected, setSelected] = useState<Square | null>(null);
  const theme = themeById(boardThemeId);
  const pieces = useMemo(() => renderers(pieceSet), [pieceSet]);
  const chess = useMemo(() => new Chess(fen), [fen]);

  useEffect(() => setSelected(null), [fen]);

  const targets = useMemo(
    () =>
      selected ? chess.moves({ square: selected, verbose: true }).map((m) => m.to) : [],
    [chess, selected],
  );

  const movable = (square: string) =>
    chess.get(square as Square)?.color === chess.turn();

  function play(from: string, to: string): boolean {
    setSelected(null);
    return onMove?.(from, to) ?? false;
  }

  function clickSquare(square: string) {
    if (!onMove) return;
    if (selected && selected !== square && play(selected, square)) return;
    setSelected(movable(square) && square !== selected ? (square as Square) : null);
  }

  const squareStyles: Record<string, CSSProperties> = {};
  if (lastMove)
    for (const sq of [lastMove.from, lastMove.to])
      squareStyles[sq] = { background: "rgba(255, 213, 0, 0.42)" };
  if (hintSquare)
    squareStyles[hintSquare] = {
      boxShadow: "inset 0 0 0 4px rgba(240, 180, 0, 0.9)",
    };
  if (selected) squareStyles[selected] = { background: "rgba(91, 157, 255, 0.5)" };
  for (const sq of targets)
    squareStyles[sq] = {
      background: chess.get(sq)
        ? "radial-gradient(circle, transparent 58%, rgba(60, 120, 230, 0.6) 60%)"
        : "radial-gradient(circle, rgba(60, 120, 230, 0.6) 20%, transparent 22%)",
    };

  return (
    <div
      className="board-wrap"
      role="group"
      aria-label={t("board.label", {
        side: t(chess.turn() === "w" ? "side.white" : "side.black"),
      })}
    >
      <Chessboard
        options={{
          position: fen,
          boardOrientation: orientation,
          pieces,
          allowDragging: !!onMove,
          allowDrawingArrows: false,
          canDragPiece: ({ square }) => !!square && movable(square),
          onPieceDrop: ({ sourceSquare, targetSquare }) =>
            targetSquare ? play(sourceSquare, targetSquare) : false,
          onSquareClick: ({ square }) => clickSquare(square),
          squareStyles,
          // Two moves of a piece along the same line overlap: the shorter goes on top, and
          // solid, or their colours would mix.
          arrowOptions: overlap(arrows ?? [])
            ? { ...defaultArrowOptions, opacity: 1 }
            : defaultArrowOptions,
          arrows: [...(arrows ?? [])].sort((a, b) => reach(b) - reach(a)).map(([startSquare, endSquare, color]) => ({
            startSquare,
            endSquare,
            color,
          })),
          animationDurationInMs: 180,
          darkSquareStyle: { backgroundColor: theme.dark },
          lightSquareStyle: { backgroundColor: theme.light },
          darkSquareNotationStyle: { color: theme.light },
          lightSquareNotationStyle: { color: theme.dark },
          boardStyle: { borderRadius: 10, overflow: "hidden" },
        }}
      />
    </div>
  );
}

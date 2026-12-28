import { normSan } from "../chessUtil";
import { formatPct } from "../coverage";
import { inDemo } from "../demo";
import { useSan, useT } from "../i18n";
import type { Orientation } from "../types";
import { usePosition, type Loadable } from "../usePosition";
import { peekExplorer, type ExplorerData, type Source } from "../weights";
import { ConnectLichess } from "./ui";
import { EvalTag, WdbBar } from "./WeightTags";

// Live data for the position on the board while reading: how often the last
// move is played, results from here, and the engine score.
export function PositionInfo({
  fen,
  sans,
  orientation,
  lastMove,
}: {
  fen: string;
  sans: string;
  orientation: Orientation;
  lastMove?: { san: string; fenBefore: string };
}) {
  const t = useT();
  const pos = usePosition(fen);

  const share = (source: Source): string | null => {
    const parent = lastMove && peekExplorer(source, lastMove.fenBefore);
    if (!parent || !parent.total) return null;
    return formatPct((100 * (parent.counts[normSan(lastMove.san)] ?? 0)) / parent.total);
  };

  return (
    <div className="position-info">
      <ExplorerRows gm={pos.gm} lichess={pos.lichess} share={share} san={lastMove?.san} />
      <div className="position-row">
        <span className="tag-src">SF</span>
        {pos.score.status === "ready" ? (
          <EvalTag {...pos.score.data} sans={sans} orientation={orientation} />
        ) : (
          <span className="muted small">{t(`load.${pos.score.status}`)}</span>
        )}
      </div>
    </div>
  );
}

// Both databases, or once what they need.
export function ExplorerRows({
  gm,
  lichess,
  share,
  san,
}: {
  gm: Loadable<ExplorerData>;
  lichess: Loadable<ExplorerData>;
  share?: (source: Source) => string | null;
  san?: string;
}) {
  const t = useT();
  if (gm.status === "auth" && lichess.status === "auth")
    return (
      <p className="muted small">
        {t(inDemo() ? "load.authDemo" : "load.auth")}{" "}
        <ConnectLichess className="link small inline" />
      </p>
    );
  return (
    <>
      <ExplorerRow source="gm" data={gm} share={share?.("gm")} san={san} />
      <ExplorerRow source="lichess" data={lichess} share={share?.("lichess")} san={san} />
    </>
  );
}

function ExplorerRow({
  source,
  data,
  share,
  san,
}: {
  source: Source;
  data: Loadable<ExplorerData>;
  share?: string | null;
  san?: string;
}) {
  const t = useT();
  const show = useSan();
  return (
    <div className="position-row">
      <span className="tag-src">{t(`source.${source}.short`)}</span>
      {data.status !== "ready" ? (
        <span className="muted small">{t(`load.${data.status}`)}</span>
      ) : data.data.total === 0 ? (
        <span className="muted small">{t("explorer.noGames")}</span>
      ) : (
        <>
          <span className="position-games">
            {t("explorer.games", { n: data.data.total })}
            {share && san && (
              <span className="muted"> · {t("read.moveShare", { san: show(san), pct: share })}</span>
            )}
          </span>
          <WdbBar w={data.data.white} d={data.data.draws} b={data.data.black} />
        </>
      )}
    </div>
  );
}

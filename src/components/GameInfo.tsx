import { safeGameUrl } from "../chessUtil";
import type { RealGame } from "../games";
import { useT, type Key } from "../i18n";
import { SPEEDS } from "../settings";

// "vs Ana (1850) · Blitz · 3/12/2026 · you had White · you won"
export function gameMeta(t: ReturnType<typeof useT>, g: RealGame, full = false): string {
  return [
    t("rg.vs", { opp: g.opponent }) + (g.rating ? ` (${g.rating})` : ""),
    (SPEEDS as string[]).includes(g.speed) ? t(`speed.${g.speed}` as Key) : "",
    g.createdAt ? new Date(g.createdAt).toLocaleDateString(t.lang) : "",
    full ? t(`rg.with.${g.color}`) : "",
    g.result ? t(`rg.result.${g.result}`) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

// The game on the site it was played on.
export function GameLink({ game, text }: { game: RealGame; text: Key }) {
  const t = useT();
  const href = safeGameUrl(game.url);
  return href ? (
    <a className="analyze-link" href={href} target="_blank" rel="noopener noreferrer">
      {t(text)}
    </a>
  ) : null;
}

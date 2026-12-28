import { nowSrs } from "../clock";
import { inDemo } from "../demo";
import { formatUntil, useT } from "../i18n";
import { doneToday, moreItems, planOn, todayItems } from "../plan";
import { go } from "../route";
import { updateSettings, useSettings } from "../settings";
import { isDue, isNew } from "../srs";
import { linesDueOnDay } from "../stats";
import type { Study } from "../types";
import { lineItems, type LineItem } from "../useStudies";

const MANY = 30;

// How today's packet is going, or the offer to have one when a lot is due.
export function PlanLine({ studies }: { studies: Study[] }) {
  const t = useT();
  useSettings();
  const left = todayItems(studies).length;
  if (planOn()) {
    const done = doneToday(studies);
    return (
      <p className="plan-line small">
        <span>{t("plan.progress", { done, total: done + left })} </span>
        <button className="link small inline" onClick={() => go("settings", "practice")}>
          {t("plan.change")}
        </button>
      </p>
    );
  }
  if (left < MANY || inDemo()) return null;
  return (
    <div className="plan-offer small">
      <span>{t("plan.offer")}</span>
      <div className="plan-choices">
        {[5, 10, 20].map((n) => (
          <button
            key={n}
            className="small"
            onClick={() => updateSettings({ dailyLines: n })}
          >
            {t("plan.perDay", { n })}
          </button>
        ))}
      </div>
    </div>
  );
}

// The button that starts today's session, and under it what it's made of.
export function TodayButton({
  studies,
  all,
  onStart,
}: {
  studies: Study[]; // those shown
  all: Study[]; // the daily packet is shared out among all of them
  onStart: (items: LineItem[]) => void;
}) {
  const t = useT();
  const here = new Set(studies.map((s) => s.id));
  const today = todayItems(all).filter((it) => here.has(it.studyId));
  const more = today.length === 0 ? moreItems(studies.flatMap((s) => lineItems(s))) : [];
  const n = today.length;
  const fresh = today.filter((it) => isNew(it.line.sched)).length;
  const later =
    n === 0 && !planOn()
      ? linesDueOnDay(studies, 0).filter((d) => !isDue(d.line.sched))
      : [];
  const soonest = Math.min(...later.map((d) => d.line.sched.due)) - nowSrs();
  return (
    <>
      <button
        className="primary big"
        disabled={n + more.length === 0}
        onClick={() => onStart(n > 0 ? today : more)}
      >
        {more.length > 0
          ? t("plan.more", { n: more.length })
          : n === 0
            ? t("practice.allCaught")
            : planOn()
              ? t("plan.today", { n })
              : fresh === n
                ? t("practice.learnNew", { n })
                : t("practice.reviewAllDue", { n })}
      </button>
      {fresh > 0 && fresh < n && (
        <p className="plan-line small">
          {t("practice.toReview", { n: n - fresh })} · {t("practice.toLearn", { n: fresh })}
        </p>
      )}
      {later.length > 0 && (
        <p className="plan-line small">
          {t("practice.laterToday", { n: later.length, x: formatUntil(t.lang, soonest) })}
        </p>
      )}
    </>
  );
}

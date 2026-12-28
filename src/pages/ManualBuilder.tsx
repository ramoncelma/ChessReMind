import { useEffect, useState } from "react";
import { Chess } from "chess.js";
import { addPgn } from "../addToRepertoire";
import { mapAt } from "../chapterEdit";
import { Board } from "../components/Board";
import { Icon } from "../components/Icon";
import { MoveTree } from "../components/MoveTree";
import { SideChoice, TargetPicker, useTarget } from "../components/TargetPicker";
import { toast } from "../components/ui";
import { clearDraft, loadDraft, saveDraft } from "../draft";
import { useSan, useT } from "../i18n";
import { treeToPgn, type PgnNode } from "../pgnTree";
import type { Study } from "../types";
import type { StudyActions } from "../useStudies";

const START = new Chess().fen();

// Build a repertoire by playing it. Going back and playing something else adds a variation.
// What's there is kept as a draft until it's saved.
export function ManualBuilder({
  studies,
  actions,
  onDone,
}: {
  studies: Study[];
  actions: StudyActions;
  onDone: () => void;
}) {
  const t = useT();
  const san = useSan();
  const [draft] = useState(loadDraft);
  const target = useTarget(studies, draft ?? undefined);
  const [nodes, setNodes] = useState<PgnNode[]>(draft?.tree.children ?? []);
  const [sans, setSans] = useState<string[]>([]); // where the board is
  const { name, chosen } = target;

  const path: PgnNode[] = [];
  let next = nodes;
  for (const move of sans) {
    const node = next.find((n) => n.san === move);
    if (!node) break;
    path.push(node);
    next = node.children;
  }
  const last = path.at(-1);
  const fen = last?.fenAfter ?? START;
  const tree = { startFen: START, children: nodes };

  useEffect(() => {
    saveDraft({ tree: { startFen: START, children: nodes }, name, side: chosen });
  }, [nodes, name, chosen]);

  const addAt = (node: PgnNode) =>
    sans.length
      ? mapAt(nodes, sans, (n) => ({ ...n, children: [...n.children, node] }))
      : [...nodes, node];

  function onMove(from: string, to: string): boolean {
    const chess = new Chess(fen);
    try {
      const m = chess.move({ from, to, promotion: "q" });
      if (!next.some((n) => n.san === m.san))
        setNodes(
          addAt({
            san: m.san,
            from: m.from,
            to: m.to,
            promotion: m.promotion,
            color: m.color,
            fenBefore: fen,
            fenAfter: chess.fen(),
            children: [],
          }),
        );
      setSans([...sans, m.san]);
      return true;
    } catch {
      return false;
    }
  }

  function save() {
    if (target.side === null) return toast(t("import.errSide"));
    const chapter = t("import.chapterN", { n: (target.existing?.chapters.length ?? 0) + 1 });
    const added = addPgn(
      treeToPgn(tree, target.chapterName.trim() || chapter),
      { ...target, side: target.side },
      actions,
      { study: t("import.untitled"), chapter: () => chapter },
    );
    if (added.lines + added.known === 0) return toast(t("import.errNoLines"));
    if (added.lines === 0 && target.chapter === "new") return toast(t("import.errKnown"));
    clearDraft();
    toast(t("import.added", { n: added.lines }));
    onDone();
  }

  const nav = (icon: "first" | "back" | "next", label: string, to: string[] | null) => (
    <button
      className="nav-btn"
      disabled={!to}
      aria-label={label}
      title={label}
      onClick={() => to && setSans(to)}
    >
      <Icon name={icon} />
    </button>
  );

  return (
    <>
      <p className="muted small">{t("manual.intro")}</p>
      {!target.existing && <SideChoice target={target} />}
      <Board
        fen={fen}
        orientation={target.side ?? "white"}
        lastMove={last}
        onMove={onMove}
      />
      <div className="read-controls">
        {nav("first", t("read.first"), sans.length ? [] : null)}
        {nav("back", t("read.prev"), sans.length ? sans.slice(0, -1) : null)}
        {nav("next", t("read.nextBtn"), next.length ? [...sans, next[0].san] : null)}
      </div>
      {nodes.length === 0 ? (
        <p className="line-context">{t("manual.empty")}</p>
      ) : (
        <div className="read-panel">
          <MoveTree
            children={nodes}
            current={last ?? null}
            onSelect={(p) => setSans(p.map((n) => n.san))}
          />
        </div>
      )}
      {last && (
        <>
          <textarea
            className="pgn-input"
            rows={2}
            aria-label={t("manual.comment")}
            placeholder={t("manual.comment")}
            value={last.comment ?? ""}
            onChange={(e) =>
              setNodes(mapAt(nodes, sans, (n) => ({ ...n, comment: e.target.value || undefined })))
            }
          />
          <button
            className="link danger small"
            onClick={() => {
              setNodes(mapAt(nodes, sans, () => null));
              setSans(sans.slice(0, -1));
            }}
          >
            {t("edit.removeFrom", { san: san(last.san) })}
          </button>
        </>
      )}
      <TargetPicker studies={studies} target={target} withSide={false} />
      <button className="primary big" disabled={nodes.length === 0} onClick={save}>
        {t("manual.save")}
      </button>
    </>
  );
}

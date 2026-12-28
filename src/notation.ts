import type { Lang } from "./i18n/langs";
import { parsePgn, PgnError, TOKEN } from "./pgnTree";

// The pieces' letters change with the language: Nf3 is Cf3 in Spanish and Sf3 in German.
// Everything stored is in English, as in any PGN; this is for reading other files and for
// showing the moves.

export type Notation = "english" | "local" | "figurine";

const ENGLISH = "KQRBN";
const LETTERS: Record<Lang, string> = {
  en: ENGLISH,
  es: "RDTAC",
  ca: "RDTAC",
  pt: "RDTBC",
  fr: "RDTFC",
  de: "KDTLS",
};
const FIGURINES = "♔♕♖♗♘";

export function writeSan(san: string, notation: Notation, lang: Lang): string {
  if (notation === "english") return san;
  const to = notation === "figurine" ? FIGURINES : LETTERS[lang];
  return san.replace(/[KQRBN]/g, (p) => to[ENGLISH.indexOf(p)]); // files are in lower case
}

function fromLetters(pgn: string, letters: string): string {
  const back = (c: string) => (letters.includes(c) ? ENGLISH[letters.indexOf(c)] : c);
  // Headers and comments are left as they are.
  return pgn.replace(
    new RegExp(`^[ \\t]*\\[\\w+\\s+"[^\\n]*|${TOKEN.source}`, "gm"),
    (all, _comment, _paren, _nag, _result, _number, move?: string) =>
      move
        ? move
            .replace(/^[A-Z](?=[a-h1-8x])/, back)
            .replace(/([18]=?)([A-Z])/, (_, at: string, piece: string) => at + back(piece))
        : all,
  );
}

// A PGN with the pieces in another language, in English. It's only tried when it can't be
// read as it is, and only taken if every move is then legal. `lang` is tried first.
export function inEnglish(pgn: string, lang: Lang): string {
  try {
    parsePgn(pgn);
    return pgn;
  } catch (e) {
    if (!(e instanceof PgnError) || e.code !== "illegal") throw e;
    for (const letters of new Set([LETTERS[lang], ...Object.values(LETTERS)])) {
      if (letters === ENGLISH) continue;
      const out = fromLetters(pgn, letters);
      try {
        parsePgn(out);
        return out;
      } catch {
        // not that language
      }
    }
    throw e;
  }
}

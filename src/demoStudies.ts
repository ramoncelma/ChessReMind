import type { TFn } from "./i18n";
import { buildLines } from "./pgn";
import { SPEEDS } from "./settings";
import type { Orientation, Study } from "./types";

// The example repertoires: well-known theory, with notes of our own. To change them, edit the
// moves here and the notes in `i18n/`; `test/demo.test.ts` checks that they can be played.
function demo(id: string, name: string, side: Orientation, chapters: [string, string][]): Study {
  return {
    id, // fixed, so that addresses still work after reloading
    name,
    orientation: side,
    chapters: chapters.map(([chapter, pgn]) => ({ name: chapter, pgn })),
    categories: [...SPEEDS],
    createdAt: 0,
    lines: chapters.flatMap(([, pgn], c) =>
      buildLines(pgn, side, c).map((line, i) => ({ ...line, id: `${id}-${c}-${i}` })),
    ),
  };
}

export const demoStudies = (t: TFn): Study[] => [
  demo("demo-italian", t("demo.italian"), "white", [
    [
      "Giuoco Piano",
      `1. e4 e5 2. Nf3 Nc6 3. Bc4 {${t("demo.note.bc4")}} Bc5 4. c3 {${t("demo.note.c3")}} Nf6
      5. d4 exd4 6. cxd4 {${t("demo.note.centre")}} *`,
    ],
    [
      "Giuoco Pianissimo",
      `1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 {${t("demo.note.d3")}} d6
      6. O-O {${t("demo.note.castle")}} *`,
    ],
  ]),
  demo("demo-caro", t("demo.caro"), "black", [
    [
      t("demo.advance"),
      `1. e4 c6 {${t("demo.note.c6")}} 2. d4 d5 3. e5 c5 {${t("demo.note.c5")}} 4. c3 Nc6
      5. Nf3 cxd4 6. cxd4 Bg4 {${t("demo.note.pin")}} *`,
    ],
    [
      t("demo.exchange"),
      `1. e4 c6 2. d4 d5 3. exd5 cxd5 4. Bd3 {${t("demo.note.bd3")}} Nc6 5. c3 Nf6
      6. Bf4 Bg4 {${t("demo.note.bg4")}} *`,
    ],
    [
      t("demo.classical"),
      `1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Bf5 {${t("demo.note.bf5")}} 5. Ng3 Bg6 6. Nf3 Nd7
      7. Bd3 e6 {${t("demo.note.e6")}} 8. O-O Bd6 *`,
    ],
  ]),
];

import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { TestServer } from "../test/server";
import { expect, importPgn, mockServices, play, seenTour, STUDY_LATER, test, watch } from "./fixtures";

test("import: names the bad move and saves nothing, then accepts a good PGN", async ({ page }) => {
  await page.goto("./#repertoire");
  await page.getByLabel("PGN", { exact: true }).fill("1. e4 e5 2. Ke3");
  await page.getByRole("button", { name: "Create repertoire" }).click();
  await expect(page.getByRole("alert")).toContainText("Choose which side you play");
  await page.getByRole("button", { name: "White", exact: true }).click();
  await page.getByRole("button", { name: "Create repertoire" }).click();
  await expect(page.getByRole("alert")).toContainText("Ke3");
  await page.goto("./#practice");
  await expect(page.getByText("Nothing to practice")).toBeVisible();

  await importPgn(page);
  await expect(page.getByText("3 lines · you play White")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Learn new lines (3)" })).toBeVisible();
});

test("practise: a miss comes back at the end and the schedule is saved", async ({ page }) => {
  await importPgn(page, "1. e4 e5 2. Nf3", "Short");
  await page.getByRole("button", { name: "Learn new lines (1)" }).click();
  await play(page, "d2", "d4");
  await expect(page.getByText("The repertoire plays e4")).toBeVisible();
  await page.getByRole("button", { name: "Continue line" }).click();
  await expect(page.locator(".line-context")).toHaveText("e4 e5");
  await play(page, "g1", "f3");
  await expect(page.getByText("Line had a mistake")).toBeVisible();
  await page.getByRole("button", { name: /^Again/ }).click();

  await expect(page.getByText("Second chance")).toBeVisible();
  await play(page, "e2", "e4");
  await expect(page.locator(".line-context")).toHaveText("e4 e5");
  await play(page, "g1", "f3");
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByText("Session complete")).toBeVisible();

  await page.goto("./#practice");
  await expect(page.getByRole("button", { name: "All caught up" })).toBeDisabled();
});

test("a new line is shown first, and then asked from memory", async ({ page }) => {
  await page.goto("./#settings/practice");
  await page.getByRole("switch", { name: /Read new lines first/ }).check();
  await importPgn(page, "1. e4 {King's pawn} e5 (1... c5 2. Nf3) 2. Nf3 {Attacks e5}", "Lesson");
  await page.getByRole("button", { name: "Learn new lines (2)" }).click();
  await expect(page.getByText("New line: read it first")).toBeVisible();
  await expect(page.getByText("King's pawn")).toBeVisible();
  await play(page, "d2", "d4"); // not the one it shows: nothing happens
  await expect(page.getByText("Play e4")).toBeVisible();
  await play(page, "e2", "e4");
  await expect(page.getByText("Play Nf3")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Now from memory")).toBeVisible();
  await play(page, "e2", "e4");
  await expect(page.locator(".line-context")).toHaveText(/^e4 [ec]5$/);
  await play(page, "g1", "f3");
  await expect(page.getByText("clean!")).toBeVisible();
  await expect(page.locator(".grade.again small")).toHaveText(/^8/);
  await page.getByRole("button", { name: /^Good/ }).click();
  // Its moves are known from the other line, but this one hasn't been read yet.
  await expect(page.getByText("Play e4")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Play Nf3")).toBeVisible();
  await page.getByRole("button", { name: "Previous move" }).click();
  await expect(page.getByText("Play e4")).toBeVisible();
  await page.getByRole("button", { name: "Skip reading" }).click();
  await expect(page.locator(".line-context")).toHaveText("Starting position");
});

test("a line practised before is asked at once, and can be read again", async ({ page }) => {
  await page.goto("./#settings/practice");
  await page.getByRole("switch", { name: /Read new lines first/ }).check();
  await importPgn(page, "1. e4 {King's pawn}", "Again");
  await page.getByRole("button", { name: "Learn new lines (1)" }).click();
  await page.getByRole("button", { name: "Skip reading" }).click();
  await play(page, "e2", "e4");
  await page.getByRole("button", { name: /^Good/ }).click();
  await page.clock.install({ time: Date.now() + 3 * 86_400_000 });
  await page.goto("./#practice");
  await page.reload();
  await page.getByRole("button", { name: "Review all due (1)" }).click();
  await expect(page.locator(".turn-pill")).toBeVisible();
  await expect(page.getByText("King's pawn")).toHaveCount(0);
  await page.getByRole("button", { name: "Read it first" }).click();
  await expect(page.getByText("King's pawn")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.clock.runFor(2000);
  await play(page, "e2", "e4");
  await page.clock.runFor(2000);
  await expect(page.locator(".grade.suggested")).toContainText("Hard");
});

test("a lot due: three separate buttons share it out", async ({ page }) => {
  const replies = "a5 b5 c5 d5 e5 f5 g5 h5 a6 b6 c6 d6 e6 f6 g6 h6 Na6 Nc6 Nf6 Nh6".split(" ");
  const pgn = (move: string) =>
    `1. ${move} ${replies[0]} ` + replies.slice(1).map((r) => `(1... ${r})`).join(" ");
  await importPgn(page, `[Event "A"]\n\n${pgn("e4")} *\n\n[Event "B"]\n\n${pgn("d4")} *`, "Many");
  const choices = page.locator(".plan-choices").first().getByRole("button");
  await expect(choices).toHaveText(["5 lines a day", "10 lines a day", "20 lines a day"]);
  await choices.nth(1).click();
  await expect(page.getByRole("button", { name: "Practise today's packet (10)" })).toBeVisible();
});

test("the board makes good use of a tablet's screen", async ({ page }) => {
  await importPgn(page, "1. e4 e5", "Tablet");
  await page.getByRole("button", { name: "Learn new lines (1)" }).click();
  for (const [width, height, least] of [[820, 1180, 740], [1180, 820, 700], [844, 390, 300]]) {
    await page.setViewportSize({ width, height });
    const board = (await page.locator(".board-wrap").boundingBox())!;
    expect(board.width).toBeGreaterThan(least);
    expect(Math.abs(board.width - board.height)).toBeLessThan(2);
    expect(board.y + board.height).toBeLessThanOrEqual(height);
    await expect(page.getByRole("button", { name: "Hint" })).toBeInViewport({ ratio: 1 });
  }
});

test("another line's move: a miss if its name is shown, a notice if it's hidden", async ({ page }) => {
  await importPgn(page, '[Event "Italian"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 *\n\n[Event "Spanish"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 *', "Open");
  await page.getByRole("button", { name: "Chapters and lines" }).click();
  const start = async () => {
    await page.locator(".chapter-board").nth(0).click();
    await page.locator(".line-row").getByRole("button", { name: "Practice" }).click();
    await play(page, "e2", "e4");
    await expect(page.locator(".line-context")).toHaveText("e4 e5");
    await play(page, "g1", "f3");
    await expect(page.locator(".line-context")).toHaveText("e4 e5 Nf3 Nc6");
    await play(page, "f1", "b5");
  };
  await start();
  await expect(page.locator(".drill-title")).toContainText("Open · Italian");
  await expect(page.getByText("The repertoire plays Bc4")).toBeVisible();
  await expect(page.getByText("You played Bb5. It's from “Open · Spanish”.")).toBeVisible();

  // Looking at it in Read doesn't end the session, nor lose the miss.
  await page.getByRole("button", { name: "Open in Read" }).click();
  await expect(page.locator(".move.current")).toHaveText("Bc4");
  await page.getByRole("button", { name: "Go on practising" }).click();
  await page.getByRole("button", { name: "Continue line" }).click();
  await expect(page.getByText("3. Bc4: another move")).toBeVisible();
  await page.getByRole("button", { name: "End session" }).click();

  await page.goto("./#practice");
  await page.getByRole("button", { name: "Chapters and lines" }).click();
  await page.locator(".chapter-board").nth(0).click();
  await page.locator(".line-row").getByRole("button", { name: "Practice" }).click();
  await page.getByRole("button", { name: "Hide the line's name" }).click();
  await expect(page.locator(".drill-title")).not.toContainText("Italian");
  await page.getByRole("button", { name: "End session" }).click();
  await page.goBack();
  await start();
  await expect(page.getByText("Bb5 is a good move, but it belongs to “Open · Spanish”. You're playing “Open · Italian”.")).toBeVisible();
  await play(page, "f1", "c4");
  await expect(page.getByText("clean!")).toBeVisible();
});

test("build on a board: variations, a draft that waits, and the side changed later", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("./#repertoire/create");
  await play(page, "e2", "e4");
  await play(page, "e7", "e5");
  await page.getByRole("button", { name: "Previous move" }).click();
  await play(page, "c7", "c5");
  await page.goto("./#dashboard");
  await page.reload();
  await page.goto("./#repertoire/create");
  await expect(page.locator(".movetree .move")).toHaveText(["1. e4", "e5", "1… c5"]);
  await page.getByRole("button", { name: "Save repertoire" }).click();
  await expect(page.getByText("Choose which side you play")).toBeVisible();
  await page.getByRole("button", { name: "White", exact: true }).click();
  await page.getByLabel("Repertoire name").fill("By hand");
  await page.getByRole("button", { name: "Save repertoire" }).click();
  await expect(page.getByText("2 lines · you play White")).toBeVisible();
  await page.goto("./#repertoire/create");
  await expect(page.locator(".movetree")).toHaveCount(0);

  await page.goto("./#repertoire/manage");
  await page.getByRole("button", { name: "Black", exact: true }).click();
  await expect(page.getByText("Side changed")).toBeVisible();
  await page.goto("./#practice");
  await expect(page.getByText("2 lines · you play Black")).toBeVisible();
});

test("a PGN in Spanish is understood, and moves can be shown that way", async ({ page }) => {
  await page.goto("./#settings/appearance");
  await page.getByLabel("Language").selectOption("es");
  await page.getByRole("button", { name: "Cf3 Ac4" }).click();
  await page.goto("./#repertoire");
  await page.getByLabel("PGN", { exact: true }).fill("1. e4 e5 2. Cf3 Cc6 3. Ab5 a6");
  await page.getByRole("button", { name: "Blancas", exact: true }).click();
  await page.getByRole("button", { name: "Crear repertorio" }).click();
  await page.goto("./#read");
  await page.getByRole("button", { name: /capítulos/i }).first().click();
  await expect(page.locator(".line-row")).toContainText("e4 e5 Cf3 Cc6 Ab5 a6");
});

test("after a line comes the next one of the chapter, and closing goes back to it", async ({ page }) => {
  await importPgn(page, "[Event \"A\"]\n\n1. e4 a5 (1... b5) (1... c5) *\n\n[Event \"B\"]\n\n1. d4 d5 *", "Two");
  await page.goto("./#practice");
  await page.getByRole("button", { name: "Chapters and lines" }).click();
  await page.locator(".chapter-board").nth(0).click();
  await page.locator(".line-row", { hasText: "b5" }).getByRole("button", { name: "Practice" }).click();
  for (const [reply, count] of [["b5", "1/3"], ["c5", "2/3"], ["a5", "3/3"]]) {
    await expect(page.locator(".counter")).toHaveText(count);
    await play(page, "e2", "e4");
    await expect(page.locator(".line-context")).toHaveText(`e4 ${reply}`);
    await page.getByRole("button", { name: /^Good/ }).click();
  }
  await expect(page.getByText("Session complete")).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.locator(".line-row")).toHaveCount(3);

  await page.getByLabel("Chapter", { exact: true }).selectOption("1");
  await page.locator(".line-row").getByRole("button", { name: "Practice" }).click();
  await page.getByRole("button", { name: "End session" }).click();
  await expect(page.getByLabel("Chapter", { exact: true })).toHaveValue("1");
});

test("repertoires that complete each other add up to 100 %", async ({ page }) => {
  await page.route("https://explorer.lichess.org/**", (route) => {
    const start = new URL(route.request().url()).searchParams.get("fen")!.includes("/3P4/8/PPP1PPPP/RNBQKBNR b");
    const move = (san: string, white: number) => ({ uci: "", san, white, draws: 0, black: 0 });
    const moves = start ? [move("Nf6", 60), move("d5", 40)] : [move("e6", 50), move("c5", 50)];
    return route.fulfill({
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ white: 100, draws: 0, black: 0, moves, topGames: [], recentGames: [] }),
    });
  });
  await page.evaluate(() => localStorage.setItem("chessmemo.lichessToken", "lio_test"));
  await page.reload();
  await importPgn(page, "1. d4 Nf6 2. Bg5 e6", "Trompowsky");
  await importPgn(page, "1. d4 d5 2. Nf3", "Colle");
  await page.goto("./#practice");
  await expect(page.getByText("With White, your repertoires add up to: GM 100.0% · Lichess 100.0%")).toBeVisible();
  const card = page.locator(".study-card", { hasText: "Trompowsky" });
  await expect(card).toContainText("You'll get here in: GM 60.0% · Lichess 60.0%");
  await expect(card).toContainText("Of those, followed to the end: GM 50.0% · Lichess 50.0%");
  await expect(page.locator(".study-card", { hasText: "Colle" })).toContainText("GM 40.0% · Lichess 40.0%");

  // 1... d5 isn't missing in the first one: the other answers it.
  await card.getByRole("button", { name: "See which replies you're missing" }).click();
  const gaps = page.locator(".gap-list button");
  await expect(gaps).toHaveCount(1);
  await expect(gaps).toContainText("1. d4 Nf6 2. Bg5 c5");
  await expect(gaps).toContainText("You'd meet it in 30.0%");
  await gaps.click();
  await expect(page.locator(".line-context")).toHaveText("1. d4 Nf6 2. Bg5 c5");
  await page.goBack();
  await expect(gaps).toHaveCount(1);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(card).toBeVisible();
});

test("daily packet: so many lines a day, and another one on request", async ({ page }) => {
  await importPgn(page, "1. e4 a5 (1... b5) (1... c5) (1... d5) (1... e5) (1... a6) (1... b6)", "Seven");
  await page.goto("./#settings/practice");
  await page.getByLabel("Daily packet").selectOption("5");
  await expect(page.getByText(/At this pace you'll have seen every line once in about \d+ days/)).toBeVisible();
  await page.getByRole("button", { name: "By chapter" }).click();
  await expect(page.getByText(/^Each packet is about one chapter/)).toBeVisible();
  await page.goto("./#practice");
  await expect(page.getByRole("button", { name: "Practice lines (5)" })).toBeVisible();
  await page.getByRole("button", { name: "Practise today's packet (5)" }).click();
  for (let i = 1; i <= 5; i++) {
    await expect(page.locator(".counter")).toHaveText(`${i}/5`);
    await play(page, "e2", "e4");
    await page.getByRole("button", { name: /^Good/ }).click();
  }
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByText("Today's packet: 5 of 5 done.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Another packet (2)" }).first()).toBeEnabled();
  await page.goto("./#dashboard");
  await expect(page.locator(".hero-count strong")).toHaveText("0");
  await expect(page.locator(".fc-count").nth(1)).toHaveText("5");
  await page.goto("./#settings/practice");
  await page.getByLabel("Daily packet").selectOption("0");
  await page.goto("./#practice");
  await expect(page.getByRole("button", { name: "Learn new lines (2)" })).toBeVisible();
});

test("marks the lines that carry the most weight", async ({ page }) => {
  await page.route("https://explorer.lichess.org/**", (route) => {
    const move = (san: string, white: number) => ({ uci: "", san, white, draws: 0, black: 0 });
    return route.fulfill({
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ white: 100, draws: 0, black: 0, topGames: [], recentGames: [],
        moves: [move("c5", 60), move("e5", 20), move("e6", 10), move("c6", 5)] }),
    });
  });
  await page.evaluate(() => localStorage.setItem("chessmemo.lichessToken", "lio_test"));
  await page.reload();
  await importPgn(page, "1. e4 (1. g3) 1... e5 (1... c5) (1... e6) (1... c6)", "Marks");
  for (const tab of ["practice", "read"]) {
    await page.goto(`./#${tab}`);
    await page.getByRole("button", { name: /Chapters and lines|Read chapters/ }).click();
    // Not before all the probabilities are in: two lookups a second.
    await expect(page.locator(".key-mark")).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator(".line-row", { has: page.locator(".key-mark") })).toContainText("c5");
  }
});

test("back goes up one level at a time", async ({ page }) => {
  await importPgn(page);
  await page.goto("./#read");
  await page.getByRole("button", { name: "Read chapters" }).click();
  await page.getByRole("button", { name: /Nxe5/ }).click();
  await expect(page.getByRole("button", { name: "Delete this line" })).toBeVisible();

  await page.goBack();
  await expect(page.getByRole("button", { name: "Read all lines" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Read", exact: true })).toBeVisible();

  // The app's own button leaves no duplicate steps behind.
  await page.getByRole("button", { name: "Read chapters" }).click();
  await page.getByRole("button", { name: "Read all lines" }).click();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("button", { name: "Read all lines" })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Read", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Practice", exact: true })).toBeVisible();
});

test("chapters with their positions or by probability, and the most likely lines first", async ({ page }) => {
  await page.setViewportSize({ width: 340, height: 640 });
  const game = (name: string, moves: string) =>
    `[Event "${name}"]\n[ChapterName "${name}"]\n\n${moves} *`;
  await importPgn(
    page,
    [game("1. Caro-Kann: Advance (1.e4 c6 2.d4 d5 3.e5)", "1. e4 c6 (1... e5)"), game("Other", "1. d4 d5")].join("\n\n"),
    "Course",
  );
  const fits = async () => {
    const extra = await page.locator("main").evaluate((m) => m.scrollWidth - m.clientWidth);
    expect(extra).toBeLessThanOrEqual(1);
  };
  for (const tab of ["practice", "read"]) {
    await page.goto(`./#${tab}`);
    await page.getByRole("button", { name: /Chapters and lines|Read chapters/ }).click();
    const boards = page.locator(".chapter-board");
    await expect(boards).toHaveCount(2);
    // Side by side on the narrowest phone.
    const [a, b] = [await boards.nth(0).boundingBox(), await boards.nth(1).boundingBox()];
    expect(a!.y).toBe(b!.y);
    await page.getByRole("button", { name: "Probability", exact: true }).click();
    await expect(page.locator(".chapter-rank")).toHaveCount(2);
    await fits();
    await page.getByRole("button", { name: "Positions", exact: true }).click();
    await boards.nth(0).click();
    await expect(page.locator(".line-row")).toHaveCount(2);
    await page.getByLabel("Order").selectOption("lichess");
    await expect(page.getByText("Practice also starts with the most likely lines.")).toBeVisible();
    await fits();
    await page.getByLabel("Chapter", { exact: true }).selectOption("1");
    await expect(page.locator(".line-row")).toHaveCount(1);
    await page.goBack();
    await expect(boards).toHaveCount(2);
  }
});

test("edit a chapter: notes, a move, a line", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await importPgn(page);
  await page.goto("./#repertoire/manage");
  await page.getByRole("button", { name: "Edit", exact: true }).click();

  await page.getByRole("button", { name: "Next move" }).click();
  await expect(page.getByText("King's pawn")).toBeVisible();
  await page.getByRole("button", { name: "Edit note" }).click();
  await page.getByLabel("Comment for this move").fill("Best by test");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Best by test")).toBeVisible();

  await page.getByRole("button", { name: "1… c5" }).click();
  await page.getByRole("button", { name: "Delete c5 and what follows" }).click();
  await expect(page.getByRole("button", { name: "1… c5" })).toHaveCount(0);

  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.locator(".line-row")).toHaveCount(2);
  await page.getByRole("button", { name: /Nxe5/ }).click();
  await page.getByRole("button", { name: "Delete this line" }).click();
  await expect(page.locator(".line-row")).toHaveCount(1);

  await page.locator(".line-open").click();
  await page.getByRole("button", { name: "Delete this line" }).click();
  await expect(page.getByText("A chapter needs at least one line")).toBeVisible();
});

// What the account holds, as another device would get it.
async function copy(server: TestServer, jar: Map<string, string>) {
  await server.signIn("tester", {}, jar);
  const me = (await (await server.handle("/api/me", {}, jar)).json()) as { id: string };
  const res = await server.handle("/api/data", { headers: { "X-Account": me.id } }, jar);
  return new Response(res.body!.pipeThrough(new DecompressionStream("gzip"))).text();
}

async function signIn(p: Page) {
  await p.goto("./#settings/sync");
  await p.getByRole("link", { name: "Sign in with Google" }).click();
  await expect(p.getByRole("heading", { name: "ChessReMind" })).toBeVisible();
  await p.goto("./#settings/sync");
  await expect(p.getByText("tester@example.com")).toBeVisible();
  await expect(p.getByText("Up to date")).toBeVisible();
}

async function upload(p: Page) {
  await p.goto("./#settings/sync");
  await p.getByRole("button", { name: "Upload now" }).click();
  await expect(p.getByText("Up to date")).toBeVisible();
}

test("sync: changes on two devices are combined, not overwritten", async ({ page, browser, server, problems }) => {
  page.on("dialog", (d) => d.accept());
  await importPgn(page, "1. e4 e5", "From phone");
  await importPgn(page, "1. b3 e5", "Deleted on phone");
  await upload(page);

  const other = await browser.newContext();
  await mockServices(other, server, problems);
  const laptop = await other.newPage();
  watch(laptop, problems);
  await signIn(laptop);
  await importPgn(laptop, "1. d4 d5", "From laptop");
  await laptop.goto("./#settings/sync");
  await laptop.getByRole("button", { name: "Upload now" }).click();
  await expect(laptop.getByText("Saved to the cloud")).toBeVisible();

  await importPgn(page, "1. c4 e5", "Later on phone");
  await page.goto("./#repertoire/manage");
  await page
    .locator(".study-card", { hasText: "Deleted on phone" })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await page.goto("./#settings/sync");
  await page.getByRole("button", { name: "Upload now" }).click();
  await page.getByRole("button", { name: "Combine both" }).click();
  await expect(page.getByText("Up to date")).toBeVisible();
  await page.goto("./#practice");
  for (const name of ["From phone", "From laptop", "Later on phone"])
    await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Deleted on phone" })).toHaveCount(0);

  const cloud = await copy(server, new Map());
  expect(cloud).not.toContain("Deleted on phone");
  expect(cloud).toContain("From laptop");
  await other.close();
});

test("conflicting, bad and repeated lines are found and deleted", async ({ page }) => {
  // White is lost after 2. Qh5, better after 2. Nf3, and level elsewhere.
  await page.route("https://lichess.org/api/cloud-eval?*", (route) => {
    const q = new URL(route.request().url()).searchParams;
    const fen = q.get("fen")!;
    const bad = fen.includes("/4p2Q/");
    return route.fulfill({
      json: { fen, depth: 40, pvs: [{ moves: fen.includes("RNBQKBNR w KQkq") ? "g1f3" : "", cp: bad ? -170 : 20 }] },
      headers: { "access-control-allow-origin": "*" },
    });
  });
  const chapter = (name: string, moves: string) => `[Event "${name}"]\n\n${moves} *`;
  await importPgn(
    page,
    [
      chapter("Main", "1. e4 e5 2. Nf3 (2. Qh5 Nc6) 2... Nc6"),
      chapter("Copy", "1. e4 e5 2. Nf3 Nc6 3. Bb5"),
      chapter("Sicilian", "1. e4 c5 2. Nf3"),
      chapter("Sicilian again", "1. e4 c5 2. Nf3"),
    ].join("\n\n"),
    "Mixed",
  );
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.message());
    void d.accept();
  });
  await page.goto("./#repertoire/manage");
  await page.getByRole("button", { name: "Review", exact: true }).click();
  const cards = page.locator("main .study-card");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("2. Nf3");
  await expect(cards).toContainText("2. Qh5");

  await page.getByRole("button", { name: "Bad", exact: true }).click();
  await page.getByRole("button", { name: /^Analyse \d+ positions/ }).click();
  await expect(cards).toContainText("−1.70");
  await expect(cards).toContainText("Better: 2. Nf3");
  await page.getByRole("button", { name: "Delete 1 line" }).click();
  await expect(page.getByText("No bad lines")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Conflicting", exact: true }).click();
  await expect(page.getByText("No conflicts")).toBeVisible();

  await page.getByRole("button", { name: "Repeated", exact: true }).click();
  await expect(cards).toHaveCount(2);
  await page.getByRole("button", { name: "Delete the 2 spare lines" }).click();
  await expect(page.getByText("No repeated lines")).toBeVisible();
  expect(asked[1]).toContain("Main, Sicilian again");
  await page.goto("./#repertoire/manage");
  await expect(page.locator(".chapter-row")).toHaveText([/^Copy/, /^Sicilian/]);
});

test("a line is archived and restored, even the last one of a chapter", async ({ page }) => {
  await importPgn(page);
  await page.goto("./#read");
  await page.getByRole("button", { name: /all lines|chapter/i }).first().click();
  const rows = page.locator(".list:not(.archive .list) > .line-row");
  await expect(rows.first()).toBeVisible();
  const total = await rows.count();
  expect(total).toBeGreaterThan(1);
  for (let left = total; left > 0; left--) {
    if (left === total) {
      await rows.first().locator(".line-open").click(); // from the line itself
      await page.getByRole("button", { name: "Archive this line" }).click();
    } else await rows.first().getByRole("button", { name: "Archive this line" }).click();
    await expect(rows).toHaveCount(left - 1);
  }
  const archive = page.getByText(`Archived lines (${total})`);
  await expect(archive).toBeVisible();
  // Nothing else breaks with an empty chapter, and it's still there after loading again.
  const address = page.url();
  // Saving takes a moment, and the page is about to be closed at once.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise((done) => {
            const open = indexedDB.open("keyval-store");
            open.onsuccess = () => {
              const get = open.result.transaction("keyval").objectStore("keyval").get("chessmemo.studies");
              get.onsuccess = () => done(get.result[0].archived?.length);
            };
          }),
      ),
    )
    .toBe(total);
  for (const s of ["dashboard", "practice", "explorer", "repertoire/review", "repertoire/review/bad", "repertoire/review/repeated", "settings/data"]) {
    await page.goto("about:blank");
    await page.goto(`./#${s}`);
    await expect(page.locator("main .page:not(.muted)")).toBeVisible();
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
  }
  await page.goto(address);
  await archive.click();
  await page.getByRole("button", { name: "Restore", exact: true }).first().click();
  await expect(rows).toHaveCount(1);
  if (total > 2) await page.getByRole("button", { name: /^Restore all/ }).click();
  else await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(rows).toHaveCount(total);
  await expect(page.getByText(/Archived lines/)).toHaveCount(0);
});

test("a level on the dashboard opens to show its lines", async ({ page }) => {
  await importPgn(page);
  await page.goto("./#dashboard");
  const level = page.getByRole("button", { name: /^Stranger/ });
  await expect(page.getByRole("button", { name: /^Family/ })).toBeDisabled();
  await level.click();
  const lines = page.locator(".level-lines li");
  await expect(lines).toHaveCount(3);
  await lines.first().getByRole("button").click();
  await expect(page.getByRole("button", { name: "Archive this line" })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(lines).toHaveCount(3); // still open
  await level.click();
  await expect(lines).toHaveCount(0);
  await level.click();
  await page.getByRole("button", { name: "Practice lines (3)" }).click();
  await expect(page).toHaveURL(/#drill/);
});

test("every screen opens, at the narrowest width, without errors", async ({ page }) => {
  await importPgn(page);
  await page.setViewportSize({ width: 340, height: 640 });
  const screens = [
    "dashboard", "dashboard/level/0", "dashboard/level/99", "practice", "read", "explorer", "realgames", "realgames/add", "realgames/fix",
    "games", "games/guess", "repertoire", "repertoire/create", "repertoire/manage",
    "repertoire/review", "repertoire/review/bad/unknown", "repertoire/review/repeated",
    ...["appearance", "practice", "method", "data", "sync", "about"].map((s) => `settings/${s}`),
    "read/unknown/9/x", "practice/unknown", "explorer/unknown/Ke9", "explorer/unknown/7/e4", "games/toString", "drill",
  ];
  for (const s of screens) {
    await page.goto("about:blank"); // load it afresh, as from a link
    await page.goto(`./#${s}`);
    await expect(page.locator("main .page:not(.muted)")).toBeVisible();
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    const extra = await page.locator("main").evaluate((m) => m.scrollWidth - m.clientWidth);
    expect(extra, `${s} is too wide`).toBeLessThanOrEqual(1);
  }
});

test("a daily event can be added to a calendar", async ({ page }) => {
  await page.goto("./#settings/practice");
  await page.getByLabel("Time", { exact: true }).fill("08:30");
  await expect(page.getByRole("link", { name: "Google Calendar" })).toHaveAttribute("href", /T083000/);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Other calendar" }).click();
  expect((await download).suggestedFilename()).toBe("chessremind.ics");
});

test("positions Lichess doesn't have are analysed on the device, unless turned off", async ({ page }) => {
  const engine: string[] = [];
  page.on("request", (r) => r.url().includes("/engine/") && engine.push(r.url()));
  await page.goto("./#settings/practice");
  const toggle = page.getByRole("switch", { name: /Analyse on this device/ });
  await toggle.uncheck();
  await importPgn(page, "1. e4 e5 2. Nf3 Qh4 3. Nxh4 *", "Queen lost");
  await page.goto("./#read");
  await page.getByRole("button", { name: "Read chapters" }).click();
  await page.locator(".line-open").click();
  await page.getByRole("button", { name: /Best moves/ }).click();
  await expect(page.getByText("Lichess hasn't analysed this position.")).toBeVisible();
  expect(engine).toEqual([]); // nothing is downloaded until it's needed

  await page.goto("./#settings/practice");
  await toggle.check();
  await page.goto("./#read");
  await page.getByRole("button", { name: "Read chapters" }).click();
  await page.locator(".line-open").click();
  await page.getByRole("button", { name: /Best moves/ }).click();
  await expect(page.getByText(/depth \d+ · on this device/)).toBeVisible();
  await expect(page.locator(".engine-line")).toHaveCount(1);
});

test("a real game that left the repertoire opens on a board, with a way to the line", async ({ page }) => {
  const moves = "e4 e5 Nf3 Nc6 Bc4 Nd4 c3 Nxf3+ Qxf3";
  await page.route("https://lichess.org/api/games/user/**", (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      contentType: "application/x-ndjson",
      body: JSON.stringify({
        id: "game1234", speed: "blitz", createdAt: Date.now() - 86_400_000, status: "mate", winner: "white", moves,
        players: { white: { user: { id: "tester", name: "Tester" } }, black: { user: { id: "ana", name: "Ana" }, rating: 1850 } },
      }) + "\n",
    }),
  );
  // Black's 3... Nd4 loses more than a pawn; castling is the answer.
  await page.route("https://lichess.org/api/cloud-eval**", (route) => {
    const fen = new URL(route.request().url()).searchParams.get("fen")!;
    const after = fen.startsWith("r1bqkbnr/pppp1ppp/8/4p3/2BnP3");
    return route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { fen, knodes: 1000, depth: 40, pvs: [{ cp: after ? 300 : 30, moves: after ? "f3d4 e5d4" : "g8f6" }] },
    });
  });
  await importPgn(page, "1. e4 e5 2. Nf3 Nc6 3. Bb5 {The Spanish} a6", "Spanish");
  await page.goto("./#settings/sync");
  await page.getByLabel("Lichess username").fill("tester");
  await page.getByLabel("Lichess username").blur();
  await page.goto("./#realgames");
  await page.getByRole("button", { name: "Fetch games" }).click();
  await expect(page.getByText("move 3: played Bc4, expected Bb5")).toBeVisible();
  await expect(page.getByText("vs Ana (1850) · Blitz")).toBeVisible();

  await page.getByRole("button", { name: "See on the board" }).click();
  await expect(page.getByText("Move 3: you played Bc4. Your repertoire plays Bb5.")).toBeVisible();
  await expect(page.getByText(/vs Ana \(1850\) · Blitz · .* · you had White · you won/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the game" })).toHaveAttribute("href", "https://lichess.org/game1234");
  await expect(page.locator(".board-wrap marker")).toHaveCount(2);
  await expect(page.locator(".move.current")).toHaveText("Nc6");
  await page.getByRole("button", { name: "Next move" }).click();
  await expect(page.locator(".move.current")).toHaveText("3. Bc4");
  await page.reload();
  await expect(page.locator(".move.current")).toHaveText("Nc6");
  await page.getByRole("button", { name: "Review the whole line" }).click();
  await expect(page.locator(".move.current")).toHaveText("Bb5");
  await expect(page.getByText("The Spanish")).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByText("Move 3: you played Bc4.")).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();

  // Fixing it: what was played shows only after answering.
  await page.getByRole("button", { name: "Fix mistakes (1)" }).click();
  await expect(page.getByText("In the game you played")).toHaveCount(0);
  await play(page, "f1", "b5");
  await expect(page.getByText("In the game you played Bc4.")).toBeVisible();

  await page.goto("./#games/blunder");
  await expect(page.getByText("Ana has just blundered with 3… Nd4")).toBeVisible();
  await expect(page.getByText(/vs Ana \(1850\) · Blitz · .* · you had White · you won/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the game" })).toHaveCount(0);
  await play(page, "f3", "d4");
  await expect(page.getByText("In the game you played c3.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the game" })).toBeVisible();
  await page.getByText("The game up to here").click();
  await expect(page.locator(".game-moves")).toHaveText("1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4");
});

test("the explorer shows one chapter or the whole repertoire", async ({ page }) => {
  await importPgn(page, '[Event "Italian"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 *\n\n[Event "Spanish"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 (3... Nf6) *', "Open");
  await page.goto("./#read");
  await page.getByRole("button", { name: /chapters/i }).first().click();
  await page.locator(".chapter-board").nth(1).click();
  await page.getByRole("button", { name: "Explorer", exact: true }).first().click();
  const chapter = page.getByLabel("Chapter", { exact: true });
  const lines = page.locator(".explorer-panel .pick-list li");
  await expect(chapter.locator("option:checked")).toHaveText("Spanish");
  await expect(lines).toHaveCount(2);
  await expect(page.locator("tr.in-rep .score-cell").first()).toHaveText("2");
  await page.reload();
  await expect(lines).toHaveCount(2);
  await chapter.selectOption({ label: "Italian" });
  await expect(lines).toHaveText(["e4 e5 Nf3 Nc6 Bc4"]);
  await page.getByRole("button", { name: "2 more lines in other chapters: show all" }).click();
  await expect(chapter.locator("option:checked")).toHaveText("All chapters");
  await expect(lines).toHaveCount(3);

  // From a line, it opens on its chapter and at its position.
  await page.goBack();
  await page.locator(".line-open").first().click();
  await page.getByRole("button", { name: "Next move" }).click();
  await page.getByRole("button", { name: "Explorer", exact: true }).first().click();
  await expect(chapter.locator("option:checked")).toHaveText("Spanish");
  await expect(page.locator(".line-context")).toHaveText("1. e4");
});

test("connect to Lichess and disconnect", async ({ page }) => {
  await importPgn(page, "1. e4 e5 2. Nf3");
  await page.goto("./#read");
  const connect = page.getByRole("button", { name: "Connect to Lichess" });
  await connect.click();
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page.getByText("You didn't approve the connection")).toBeVisible();
  await expect(page).toHaveURL(/\/#read$/); // same screen, clean address

  await connect.click();
  await page.getByRole("link", { name: "Authorise" }).click();
  await expect(page.getByText("Connected to Lichess")).toBeVisible();
  await expect(page).toHaveURL(/\/#read$/);
  await expect(connect).toHaveCount(0);
  await page.getByRole("button", { name: "Read chapters" }).click();
  await expect(page.getByRole("img", { name: /White wins 60%/ }).first()).toBeVisible({ timeout: 15_000 });

  await page.goto("./#settings/data");
  await expect(page.getByText("Connected on this device")).toBeVisible();
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(connect).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("lio_");
});

test("FSRS adapts to the user, and says what it's based on", async ({ page }) => {
  await importPgn(page, "1. e4 e5");
  await page.goto("./#settings/method");
  await page.getByText("Anki (FSRS)").click();
  await expect(page.getByText("So far there are 0.")).toBeVisible();

  // Forgets one line in four, 10 days after a review that was to last 10 days.
  await page.evaluate(
    () =>
      new Promise((done) => {
        const open = indexedDB.open("keyval-store");
        open.onsuccess = () => {
          const tx = open.result.transaction("keyval", "readwrite");
          const log = Array.from({ length: 200 }, (_, i) => ({
            ts: Date.now() - (200 - i) * 60_000,
            correct: i % 4 > 0,
            grade: i % 4 ? "good" : "again",
            line: "abcd1234",
            days: 10,
            stability: 10,
          }));
          tx.objectStore("keyval").put(log, "chessmemo.reviewlog");
          tx.oncomplete = done;
        };
      }),
  );
  await page.reload();
  await expect(page.getByText(/remembered 75%.*expected 90%.*% shorter/)).toBeVisible();
  await page.getByText("Adapt the waits to my memory").click();
  await expect(page.getByText(/remembered 75%/)).toHaveCount(0);
});

test("import a PGN file, with no filter that would grey it out on iPhone", async ({ page }) => {
  await page.goto("./#repertoire/import");
  const input = page.locator('input[type="file"]');
  await expect(input).not.toHaveAttribute("accept");
  await input.setInputFiles({
    name: "lichess_study.pgn",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("1. e4 e5 2. Nf3 *"),
  });
  await expect(page.getByLabel("PGN", { exact: true })).toHaveValue("1. e4 e5 2. Nf3 *");
});

test("import a Lichess study from its link", async ({ page }) => {
  await page.goto("./#repertoire");
  const box = page.getByLabel("PGN", { exact: true });
  const open = page.getByRole("button", { name: "Open the study" });
  await box.fill("https://lichess.org/study/by/someone");
  await open.click();
  await expect(page.getByRole("alert")).toContainText("isn't a link to a Lichess study");
  await box.fill("https://lichess.org/study/Missing1");
  await open.click();
  await expect(page.getByRole("alert")).toContainText("doesn't have a study");

  await box.fill("https://lichess.org/study/Study123/Chapter1#4");
  await open.click();
  await expect(page.getByLabel("Classical")).toBeChecked();
  await expect(page.getByLabel("An endgame")).toBeDisabled();
  await expect(page.getByText("starts from another position")).toBeVisible();
  await expect(page.getByLabel("Against it")).not.toBeChecked(); // the other side's
  await expect(page.getByLabel("Repertoire name")).toHaveValue("My French");
  await page.getByRole("button", { name: "Create repertoire" }).click();
  await expect(page.getByRole("heading", { name: "My French" })).toBeVisible();
  await expect(page.getByText("3 lines · you play Black")).toBeVisible();
});

test("two tabs: neither undoes what the other does", async ({ page, context, problems }) => {
  await importPgn(page, "1. e4 e5", "First");
  const other = await context.newPage();
  watch(other, problems);
  await other.goto("./#practice");
  await expect(other.getByRole("heading", { name: "First" })).toBeVisible();

  // Each adds a repertoire at the same time, and both end up with both.
  const add = async (p: typeof page, pgn: string, name: string) => {
    await p.goto("./#repertoire");
    await p.getByLabel("PGN", { exact: true }).fill(pgn);
    await p.getByLabel("Repertoire name").fill(name);
    await p.getByRole("button", { name: "White", exact: true }).click();
  };
  await add(page, "1. d4 d5", "Second");
  await add(other, "1. c4 e5", "Third");
  await Promise.all(
    [page, other].map((p) => p.getByRole("button", { name: "Create repertoire" }).click()),
  );
  for (const p of [page, other])
    for (const name of ["First", "Second", "Third"])
      await expect(p.getByRole("heading", { name })).toBeVisible();

  // Practising in one updates the other.
  await page.getByRole("button", { name: "Practice lines (1)" }).first().click();
  await play(page, "e2", "e4");
  await page.getByRole("button", { name: /Good/ }).click();
  await expect(other.getByRole("button", { name: "Learn new lines (2)" })).toBeVisible();

  // Settings too: each changes a different one.
  await page.goto("./#settings/appearance");
  await other.goto("./#settings/method");
  await other.getByText("Anki (FSRS)").click();
  await page.getByText("Dark", { exact: true }).click();
  await expect(other.locator("html")).toHaveAttribute("data-theme", "dark");
  await other.reload();
  await expect(other.getByText("Adapt the waits to my memory")).toBeVisible();
  await expect(other.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("two tabs syncing don't take each other for another device", async ({ page, context, server, problems }) => {
  page.on("dialog", (d) => d.accept());
  await importPgn(page, "1. e4 e5", "First");
  await upload(page);
  const other = await context.newPage();
  watch(other, problems);
  await importPgn(other, "1. d4 d5", "Second");
  await importPgn(page, "1. c4 e5", "Third");
  await Promise.all([page, other].map((p) => p.goto("./#settings/sync")));
  await Promise.all(
    [page, other].map((p) => p.getByRole("button", { name: "Upload now" }).click()),
  );
  for (const p of [page, other]) {
    // Scores looked up in the background are changes too, uploaded a few seconds later.
    await expect(p.getByText("Up to date")).toBeVisible({ timeout: 20_000 });
    await expect(p.getByText("have both changed")).toHaveCount(0);
  }
  const cloud = await copy(server, new Map());
  for (const name of ["First", "Second", "Third"]) expect(cloud).toContain(name);

  // Signing out clears the device, in every tab.
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(other.getByRole("link", { name: "Sign in with Google" })).toBeVisible();
  await other.goto("./#practice");
  await expect(other.getByRole("heading", { name: "Italian Game" })).toBeVisible();
  await expect(other.getByRole("heading", { name: "First" })).toHaveCount(0);
});

test.describe("without an account", () => {
  test.use({ visitor: true });

  test("the guide goes through the menu, and comes back with the question mark", async ({ page }) => {
    await page.goto("./");
    const guide = page.getByRole("dialog");
    await expect(guide.getByRole("heading", { name: "Welcome to ChessReMind" })).toBeVisible();
    await guide.getByRole("button", { name: "See each part" }).click();
    const next = guide.getByRole("button", { name: "Next" });
    for (const [title, tab] of [
      ["Dashboard", "dashboard"], ["Practice", "practice"], ["Read", "read"], ["Explorer", "explorer"],
      ["Real games", "realgames"], ["Games", "games"], ["Repertoire", "repertoire"], ["Settings", "settings"],
    ]) {
      await expect(guide.getByRole("heading", { name: title, exact: true })).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`#${tab}$`));
      await expect(page.locator(".tabbar .toured")).toHaveText(title);
      const card = (await guide.boundingBox())!;
      const button = (await page.locator(".tabbar .toured").boundingBox())!;
      expect(card.y).toBeGreaterThanOrEqual(0);
      expect(card.y + card.height, `${title} is covered`).toBeLessThanOrEqual(button.y);
      await next.click();
    }
    await expect(guide.getByRole("link", { name: "Sign in with Apple" })).toBeVisible();
    await guide.getByRole("button", { name: "Finish" }).click();
    await expect(guide).toHaveCount(0);

    await page.reload(); // not again by itself
    await expect(page.getByRole("heading", { name: "You're trying out an example" })).toBeVisible();
    await expect(guide).toHaveCount(0);
    await page.goto("./#read");
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "Guide" }).click();
    await expect(guide).toBeVisible();
    await page.goBack(); // to where it was opened
    await expect(guide).toHaveCount(0);
    await expect(page).toHaveURL(/#read$/);
  });

  test("the guide's last step fits on a computer's screen", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("./");
    const guide = page.getByRole("dialog");
    await guide.getByRole("button", { name: "See each part" }).click();
    for (let i = 0; i < 8; i++) await guide.getByRole("button", { name: "Next" }).click();
    await expect(guide.getByRole("link", { name: "Sign in with Apple" })).toBeVisible();
    await expect(guide.getByRole("button", { name: "Finish" })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(guide).toHaveCount(0);
  });

  test("the guide lets people start with a line instead", async ({ page }) => {
    await page.goto("./");
    await page.getByRole("dialog").getByRole("button", { name: "Learn a line now" }).click();
    await expect(page.getByText("New line: read it first")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goto("./#games");
    await expect(page.getByText("It uses your real games, so it needs an account.")).toBeVisible();
    await page.goto("./#explorer/demo-caro/gaps");
    await expect(page.getByText("needs an account and a connection to Lichess")).toBeVisible();
  });

  test("the example can be practised, but nothing can be added or is saved", async ({ page, server }) => {
    await page.addInitScript(seenTour);
    await page.goto("./#practice");
    await expect(page.getByRole("button", { name: "Learn new lines (5)" })).toBeVisible();
    await page.getByRole("button", { name: "Practice lines (3)" }).click();
    await page.getByRole("button", { name: "Skip reading" }).click();
    await expect(page.locator(".line-context")).toHaveText("e4");
    await play(page, "c7", "c6");
    await expect(page.locator(".line-context")).toContainText("c6");

    await page.goto("./#read/demo-italian/0/all");
    await expect(page.getByRole("button", { name: "Bc4" })).toBeVisible();
    await page.getByRole("button", { name: "Bc4" }).click();
    await expect(page.locator(".read-comment")).toContainText("The bishop aims at f7");
    await expect(page.getByRole("button", { name: "Edit note" })).toHaveCount(0);

    for (const s of ["repertoire", "repertoire/create", "repertoire/manage", "realgames", "realgames/add", "settings/data"]) {
      await page.goto(`./#${s}`);
      await expect(page.getByRole("link", { name: "Sign in with Google" })).toBeVisible();
      await expect(page.locator("main").locator("textarea, input")).toHaveCount(0);
    }
    const stored = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((done) => {
        const open = indexedDB.open("keyval-store");
        open.onsuccess = () => done(open.result);
      });
      const get = db.transaction("keyval").objectStore("keyval").getAllKeys();
      return new Promise<string[]>((done) => (get.onsuccess = () => done(get.result as string[])));
    });
    expect(stored).not.toContain("chessmemo.studies");
    expect(stored).not.toContain("chessmemo.reviewlog");

    // A new account starts empty, without the example.
    await page.goto("./#dashboard");
    await page.getByRole("link", { name: "Sign in with Apple" }).click();
    await expect(page.getByText("Start in three steps")).toBeVisible();
    await page.goto("./#settings/sync");
    await expect(page.getByText("apple-tester@example.com")).toBeVisible();
    expect(server.rows("SELECT * FROM users")).toHaveLength(1);
  });

  test("every screen opens, at the narrowest width", async ({ page }) => {
    await page.addInitScript(seenTour);
    await page.setViewportSize({ width: 340, height: 640 });
    for (const s of [
      "dashboard", "practice", "practice/demo-italian", "read", "read/demo-italian", "read/demo-caro/0", "explorer",
      "explorer/demo-caro/gaps", "realgames", "games", "games/guess", "repertoire", "settings/appearance", "settings/sync", "settings/about", "drill",
    ]) {
      await page.goto("about:blank");
      await page.goto(`./#${s}`);
      await expect(page.locator("main .page:not(.muted)")).toBeVisible();
      await expect(page.getByText("Something went wrong")).toHaveCount(0);
      const extra = await page.locator("main").evaluate((m) => m.scrollWidth - m.clientWidth);
      expect(extra, `${s} is too wide`).toBeLessThanOrEqual(1);
    }
    await page.goto("./privacy.html");
    await expect(page.getByRole("heading", { name: "Privacy", exact: true })).toBeVisible();
  });
});

test("repertoires from before accounts were needed wait for their owner to sign in", async ({ page, server }) => {
  await importPgn(page, "1. e4 e5", "Mine");
  // As left by the earlier version: data, and no account.
  await page.evaluate(() => localStorage.removeItem("chessmemo.account"));
  server.exec("DELETE FROM sessions; DELETE FROM documents; DELETE FROM chunks; DELETE FROM users");
  await page.reload();
  await expect(page.getByText("The repertoires you had on this device are still here")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mine" })).toHaveCount(0);
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  expect(readFileSync(await (await downloading).path(), "utf8")).toContain("Mine");

  await page.getByRole("link", { name: "Sign in with Google" }).first().click();
  await page.waitForURL(/#dashboard$/);
  await expect(page.getByText("new line", { exact: false }).first()).toBeVisible();
  await page.goto("./#practice");
  await expect(page.getByRole("heading", { name: "Mine" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Italian Game" })).toHaveCount(0);
});

test("update a repertoire when its Lichess study changes", async ({ page, context }) => {
  await page.goto("./#repertoire");
  await page.getByLabel("PGN", { exact: true }).fill("https://lichess.org/study/Study123");
  await page.getByRole("button", { name: "Open the study" }).click();
  await page.getByRole("button", { name: "Create repertoire" }).click();
  await expect(page.getByText("3 lines · you play Black")).toBeVisible();

  // Edited here, which rewrites the chapter: it still knows where it came from.
  await page.goto("./#repertoire/manage");
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  await page.getByRole("button", { name: "Next move" }).click();
  await page.getByRole("button", { name: /note/ }).click();
  await page.getByLabel("Comment for this move").fill("My own note");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("My own note")).toBeVisible();

  const check = page.getByRole("button", { name: "Update from Lichess" });
  await page.goto("./#repertoire/manage");
  await check.click();
  await expect(page.getByLabel(/^Against it/)).not.toBeChecked(); // not taken before either
  await expect(page.getByRole("button", { name: "Update", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();

  await context.route("https://lichess.org/api/study/Study123.pgn*", (route) =>
    route.fulfill({ headers: { "access-control-allow-origin": "*" }, body: STUDY_LATER }),
  );
  await check.click();
  await expect(page.getByLabel(/^Classical/)).toBeChecked();
  await expect(page.getByText("1 new line · 1 line longer or shorter", { exact: true })).toBeVisible();
  await expect(page.getByLabel(/^Advance/)).not.toBeChecked();
  await expect(page.getByText(/stay as they are here: Exchange/)).toBeVisible();
  await page.getByLabel(/^Advance/).check();
  await page.getByRole("button", { name: "Update", exact: true }).click();
  await expect(page.getByText("Repertoire updated")).toBeVisible();
  await page.goto("./#practice");
  await expect(page.getByText("5 lines · you play Black")).toBeVisible();
  await page.goto("./#repertoire/manage");
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  await page.getByRole("button", { name: "Next move" }).click();
  await expect(page.getByText("My own note")).toBeVisible();
});

test("connect Apple to the account, come in with it, and disconnect it", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await importPgn(page, "1. e4 e5", "Mine");
  await upload(page);
  await page.getByRole("link", { name: "Connect Apple" }).click();
  await expect(page.getByText("You can now sign in with either")).toBeVisible();
  await expect(page.getByRole("button", { name: "Disconnect" })).toHaveCount(2);

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByRole("link", { name: "Sign in with Apple" }).click();
  await page.waitForURL(/#dashboard$/);
  await expect(page.getByRole("button", { name: "Learn new lines (1)" })).toBeVisible();
  await page.goto("./#settings/sync");
  await expect(page.getByText("tester@example.com")).toBeVisible();
  await page.getByRole("button", { name: "Disconnect" }).last().click();
  await expect(page.getByRole("link", { name: "Connect Apple" })).toBeVisible();
});

test("sign out on all devices, and see who drew the pieces", async ({ page, server }) => {
  await page.goto("./#settings/sync");
  const button = page.getByRole("button", { name: "Sign out on all devices" });
  await expect(button).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await button.click();
  await expect(page.getByRole("link", { name: "Sign in with Google" })).toBeVisible();
  expect(server.rows("SELECT * FROM sessions")).toHaveLength(0);

  await page.goto("./#settings/appearance");
  await page.getByText("Who drew the pieces").click();
  await expect(page.getByRole("link", { name: "CC BY-NC-SA 4.0" })).toHaveCount(4);
});

test("the old site's notice lets people take their repertoires to the new one", async ({ page }) => {
  // It's served here so that it finds what the app has stored.
  await page.route("**/old/*", (route) =>
    route.fulfill({ path: `oldsite/${new URL(route.request().url()).pathname.split("/").pop() || "index.html"}` }),
  );
  await page.goto("./old/");
  await expect(page.getByRole("link", { name: "chessremind.com" })).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0); // nothing to download

  await importPgn(page);
  await page.evaluate(() => {
    localStorage.setItem("chessmemo.lichessToken", "lip_SECRET");
    localStorage.setItem("chessmemo.profile", '{"token":"ghp_SECRET"}');
  });
  await page.goto("./old/");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download my data" }).click();
  const file = await (await downloading).path();
  expect(readFileSync(file, "utf8")).not.toContain("SECRET");

  await page.evaluate(() => {
    const account = localStorage.getItem("chessmemo.account")!;
    localStorage.clear();
    localStorage.setItem("chessmemo.account", account);
    return new Promise((done) => (indexedDB.deleteDatabase("keyval-store").onsuccess = done));
  });
  await page.goto("./#settings/sync");
  await expect(page.getByRole("heading", { name: "Backup" })).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.locator('input[type="file"]').setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: readFileSync(file),
  });
  await page.waitForEvent("load");
  await page.goto("./#practice");
  await expect(page.getByText("3 lines · you play White")).toBeVisible();
});

// The end of a game on /echecs/ (components/play/ChessPlay.tsx EndOfGame):
// a win, a loss and the way back to the final position. The games are picked
// up from a saved game one move before the end (the "#reprendre" link of the
// home's chess card), so each test plays a single move, or lets Stockfish
// play it. Then the training tab and the playable cards of a review.
import { test, expect } from "@playwright/test";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

async function resume(page, sans, level = "expert") {
  await page.addInitScript(
    ([game]) => localStorage.setItem("gkChessGame", JSON.stringify(game)),
    [{ level, color: "w", start: START, sans, unrated: false }],
  );
  await page.goto("/echecs/#reprendre");
  await expect(page.locator(".chess-table")).toBeVisible();
}

/** Square `sq` of the board ("h5"), by its accessible name. */
const square = (page, sq) =>
  page.locator(`.chess-board [aria-label^="${sq}"]`).first();

test.describe("Échecs: the end of a game", () => {
  test("a checkmate given by the reader shows the victory", async ({
    page,
  }) => {
    // 1.e4 e5 2.Fc4 Cc6 3.Dh5 Cf6?? — 4.Dxf7#.
    await resume(page, ["e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6"]);
    await square(page, "h5").click();
    await square(page, "f7").click();
    const end = page.locator(".chess-end");
    await expect(end).toBeVisible();
    await expect(end).toHaveClass(/is-win/);
    await expect(end.getByRole("heading")).toHaveText("Victoire !");
    await expect(end.locator(".chess-end-elo")).toContainText("+");
    await expect(end.locator(".chess-confetti i").first()).toBeAttached();

    // Closing it shows the final position again; the panel keeps the result.
    await end.getByRole("button", { name: "Fermer" }).click();
    await expect(end).toHaveCount(0);
    await expect(page.locator(".chess-result h2")).toBeVisible();
  });

  test("a checkmate received shows the defeat, and Échap closes it", async ({
    page,
  }) => {
    // 1.f3 e5 2.g4?? — Stockfish mates with 2...Dh4#.
    await resume(page, ["f3", "e5", "g4"]);
    const end = page.locator(".chess-end");
    await expect(end).toBeVisible({ timeout: 30_000 });
    await expect(end).toHaveClass(/is-loss/);
    await expect(end.getByRole("heading")).toHaveText("Défaite");
    await page.keyboard.press("Escape");
    await expect(end).toHaveCount(0);
  });

  test("« Rejouer » from the end starts a new game", async ({ page }) => {
    await resume(page, ["e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6"]);
    await square(page, "h5").click();
    await square(page, "f7").click();
    await page.locator(".chess-end .chess-btn").last().click();
    await expect(page.locator(".chess-end")).toHaveCount(0);
    await expect(page.locator(".chess-table")).toHaveAttribute(
      "data-phase",
      "play",
    );
  });
});

/** The reader's moves of today's problem number `i`, read from its file. */
async function lineOf(page, i) {
  await expect(page.locator(".chess-problem")).toBeVisible();
  const [id, rating] = await page.evaluate((n) => {
    const { day } = JSON.parse(localStorage.getItem("gkChessTrain"));
    return [day.ids[n], day.r[n]];
  }, i);
  const band = String(Math.floor(rating / 200) * 200).padStart(4, "0");
  const rows = await (await page.request.get(`/echecs/niveau-${band}.json`)).json();
  return rows
    .find((row) => row.startsWith(`${id};`))
    .split(";")[2]
    .split(" ")
    .slice(1);
}

/** Play a line: the reader's moves, the board answers with the others. */
async function playLine(page, moves) {
  const own = await square(page, moves[0].slice(0, 2)).getAttribute("aria-label");
  const theirs = /blanc/.test(own) ? /noir/ : /blanc/;
  for (let i = 0; i < moves.length; i += 2) {
    // The opponent's answer has arrived when its square holds their piece.
    if (i) await expect(square(page, moves[i - 1].slice(2, 4))).toHaveAccessibleName(theirs);
    await square(page, moves[i].slice(0, 2)).click();
    await square(page, moves[i].slice(2, 4)).click();
    if (moves[i][4])
      await page.locator(".chess-promo-box button").nth("qrbn".indexOf(moves[i][4])).click();
  }
}

test.describe("Échecs: training", () => {
  test("a problem solved, a problem missed, and the card it leaves", async ({ page }) => {
    await page.goto("/echecs/");
    await page.getByRole("tab", { name: "S’entraîner" }).click();
    await expect(page).toHaveURL(/#entrainer$/);
    await page.getByRole("button", { name: "Commencer" }).click();
    await playLine(page, await lineOf(page, 0));
    await expect(page.locator(".chess-problem h2")).toContainText("Bien vu");
    await expect(page.locator(".chess-steps .is-ok")).toHaveCount(1);
    await page.getByRole("button", { name: "Problème suivant" }).click();

    const missed = await lineOf(page, 1);
    await page.getByRole("button", { name: "La solution" }).click();
    await expect(page.locator(".chess-problem h2")).toContainText("À retenir");
    await expect(page.locator(".chess-steps .is-ko")).toHaveCount(1);
    await expect(page.locator(".chess-kept")).toContainText("Ajouté à tes cartes");

    // The missed problem comes back in the review, played on the board.
    await page.goto("/cartes/revision/");
    const card = page.locator(".chess-review-card");
    await expect(card.locator(".chess-board")).toBeVisible();
    await playLine(page, missed);
    await expect(card).toContainText("Trouvé du premier coup");
    await expect(page.locator(".is-suggested")).toContainText("Bien");
  });

  test("the day's series is kept when the page is left", async ({ page }) => {
    await page.goto("/echecs/#entrainer");
    await page.getByRole("button", { name: "Commencer" }).click();
    await playLine(page, await lineOf(page, 0));
    await expect(page.locator(".chess-steps .is-ok")).toHaveCount(1);
    await page.goto("/echecs/#entrainer");
    await page.reload();
    await expect(page).toHaveURL(/#entrainer$/);
    await expect(page.locator(".chess-series")).toContainText("1 sur 1");
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page.locator(".chess-run-top")).toContainText("Problème 2 sur 10");
  });
});

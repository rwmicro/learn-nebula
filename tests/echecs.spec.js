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
    await page.getByRole("button", { name: "Commencer", exact: true }).click();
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
    // Exact: before hydration the page still shows the "Jouer" tab and its
    // "Commencer la partie".
    await page.getByRole("button", { name: "Commencer", exact: true }).click();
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

test.describe("Échecs: the clock", () => {
  test("a timed game starts from its screen, and the time runs out", async ({ page }) => {
    await page.goto("/echecs/#pendule");
    await page.getByRole("button", { name: "Avec pendule" }).click();
    await page.getByRole("button", { name: "Commencer", exact: true }).click();
    await expect(page.locator(".chess-table")).toBeVisible();
    await expect(page.locator(".chess-solo.is-timed")).toBeVisible();

    // A saved game with a second left, mine to play.
    await page.goto("about:blank");
    await page.addInitScript(
      ([game]) => location.protocol.startsWith("http") && localStorage.setItem("gkChessGame", JSON.stringify(game)),
      [{ level: "facile", color: "w", start: START, sans: ["e4", "e5"], unrated: false, clock: { min: 3, inc: 0, left: { w: 1500, b: 90_000 }, turn: "w", since: null } }],
    );
    await page.goto("/echecs/#reprendre");
    await expect(page.getByText("Temps écoulé : perdu.").first()).toBeVisible({ timeout: 15_000 });
  });
});

test.describe("Échecs: positions to play out", () => {
  const yourTurn = (page) =>
    expect(page.locator(".chess-player .chess-chip")).toHaveText("À toi", { timeout: 30_000 });
  const move = async (page, uci) => {
    await square(page, uci.slice(0, 2)).click();
    await square(page, uci.slice(2, 4)).click();
  };

  test("the move that lets the win go is shown, and taken back", async ({ page }) => {
    await page.goto("/echecs/#positions");
    await page.getByRole("link", { name: /Pion passé protégé/ }).click();
    await expect(page).toHaveURL(/#position=passe$/);
    await yourTurn(page);
    // 1.d5+? gives the pawn that guarded e5.
    await move(page, "d4d5");
    await expect(page.locator(".chess-position h2").last()).toHaveText("Le gain vient de filer", { timeout: 30_000 });
    await page.getByRole("button", { name: "Reprendre" }).click();
    await yourTurn(page);
    await expect(square(page, "d4")).toHaveAccessibleName(/pion blanc/);
    await page.goBack();
    await expect(page.locator(".chess-positions")).toBeVisible();
  });

  test("a pawn caught holds the draw, and counts in the list", async ({ page }) => {
    await page.goto("/echecs/#position=carre");
    await yourTurn(page);
    // Into the square, then straight to the pawn, wherever it has gone.
    const over = page.locator(".chess-lesson");
    const king = [4, 6];
    for (let i = 0; i < 8 && !(await over.count()); i++) {
      const pawn = await page.locator(".chess-sq[aria-label$='pion blanc']").getAttribute("data-sq");
      const to = [pawn.charCodeAt(0) - 97, Math.min(8, Number(pawn[1]) + (i ? 0 : 2))];
      const from = "abcdefgh"[king[0]] + king[1];
      for (const k of [0, 1]) king[k] += Math.sign(to[k] - king[k]);
      await move(page, from + "abcdefgh"[king[0]] + king[1]);
      await expect(over.or(page.locator(".chess-chip.is-ok", { hasText: "À toi" }))).toBeVisible({ timeout: 30_000 });
    }
    await expect(page.locator(".chess-position h2").last()).toHaveText("Nulle tenue");
    await page.goto("/echecs/#positions");
    await expect(page.getByRole("link", { name: /Règle du carré/ })).toContainText("Réussie");
  });

  test("a note's board opens a game from the move it shows", async ({ page }) => {
    const start = START.replace(/ /g, "_");
    await page.goto(`/echecs/#depuis=${start}|e2e4,c7c5`);
    await expect(page.locator(".chess-table")).toBeVisible();
    await expect(page.locator(".chess-opening")).toContainText("Défense sicilienne");
    await expect(square(page, "c5")).toHaveAccessibleName(/pion noir/);
  });
});

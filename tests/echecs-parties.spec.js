// /echecs/ after the game: "Mes parties" (an imported game read by Stockfish,
// its mistakes explained and replayed), the opening lines, and a game between
// two browsers. The room server is not there (out/ is served as files), so
// the last test plays its part: it relays the two browsers' first messages.
import { test, expect } from "@playwright/test";

const square = (page, sq) => page.locator(`.chess-board [aria-label^="${sq}"]`).first();
async function play(page, ...moves) {
  for (const m of moves) {
    await square(page, m.slice(0, 2)).click();
    await square(page, m.slice(2, 4)).click();
  }
}

// White leaves the f7 mate on the board, then loses the queen.
const PGN = `[Event "Club"]
[White "Alix"]
[Black "Noa"]
[Date "2026.12.27"]
[Result "0-1"]

1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qg5 h6 5. Qg3 Nxe4 6. Qf3 Nd4 7. Qd3 Nxf2 0-1`;

test.describe("Échecs: my games", () => {
  test("an imported game is read, explained and replayed", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/echecs/#parties");
    await expect(page.getByRole("heading", { name: "Ta première partie t’attend" })).toBeVisible();
    await page.getByRole("button", { name: "Importer une partie" }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("textbox", { name: "PGN" }).fill("bonjour");
    await expect(sheet.getByRole("status")).toContainText("n’est pas un PGN lisible");
    await sheet.getByRole("textbox", { name: "PGN" }).fill(PGN);
    await sheet.getByRole("button", { name: /Alix/ }).click();
    await sheet.getByRole("button", { name: "Ajouter à mes parties" }).click();

    // Its review opens once Stockfish is done.
    await expect(page.locator(".chess-game-head h2")).toContainText("à reprendre", { timeout: 60_000 });
    const moment = page.locator(".chess-moment-list a").filter({ hasText: "4.Dg5" });
    await expect(moment).toContainText("4.Dxf7#");
    await moment.click();
    await expect(page.locator(".chess-why-title")).toContainText("4.Dg5");
    await expect(page.locator(".chess-why")).toContainText("Donne le mat");

    // The mistake found again counts, and stays found.
    await page.goto("/echecs/#parties");
    await expect(page.locator(".chess-game-row")).toHaveCount(1);
    await page.locator(".chess-game-row").click();
    await page.getByRole("link", { name: /^Rejouer m/ }).click();
    await expect(page.locator(".chess-problem h2")).toContainText("Trouve mieux que");
    await play(page, "h5f7");
    await expect(page.locator(".chess-problem h2")).toContainText("erreur corrigée");
    await page.reload();
    await expect(page.locator(".chess-problem h2")).not.toContainText("4.Dg5");
  });

  test("a game goes move by move, takes a remark, and can be deleted", async ({ page }) => {
    await page.addInitScript(() => {
      if (localStorage.getItem("gkChessGames")) return;
      const game = {
        id: "test1",
        t: Math.round(Date.now() / 1000),
        level: "facile",
        color: "w",
        score: 1,
        end: "chess.wonMate",
        start: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        sans: ["e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6", "Qxf7#"],
        elo: 812,
        d: 12,
      };
      localStorage.setItem("gkChessGames", JSON.stringify({ v: 1, games: [game], gone: [] }));
    });
    await page.goto("/echecs/#partie=test1.0");
    await expect(square(page, "e2")).toHaveAccessibleName(/pion/);
    await page.getByRole("button", { name: "Coup suivant" }).click();
    await expect(square(page, "e4")).toHaveAccessibleName(/pion/);
    await page.getByRole("button", { name: "À la fin" }).click();
    await expect(page.locator(".chess-move-head h2")).toHaveText("4.Dxf7#");

    await page.getByRole("button", { name: "Options de la partie" }).click();
    await page.getByRole("button", { name: "Ajouter une remarque" }).click();
    await page.getByRole("dialog").getByRole("textbox").fill("Le mat du berger");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await page.goto("/echecs/#partie=test1");
    await expect(page.locator(".chess-remark")).toHaveText("Le mat du berger", { timeout: 30_000 });

    await page.getByRole("button", { name: "Options de la partie" }).click();
    await page.getByRole("button", { name: "Supprimer la partie" }).click();
    await page.getByRole("button", { name: "Appuie encore pour supprimer" }).click();
    await expect(page.getByRole("heading", { name: "Ta première partie t’attend" })).toBeVisible();
  });
});

test("Échecs: an opening line, with the arrows then from memory", async ({ page }) => {
  await page.goto("/echecs/#ouvertures");
  await page.getByRole("link", { name: /Partie italienne/ }).click();
  await page.getByRole("button", { name: /Gambit Evans/ }).click();
  await page.getByRole("link", { name: "Apprendre cette ligne" }).click();
  // 1.e4 e5 2.Cf3 Cc6 3.Fc4 Fc5 4.b4 Fxb4 5.c3 Fa5 6.d4
  const line = ["e2e4", "g1f3", "f1c4", "b2b4", "c2c3", "d2d4"];
  const after = [/e5/, /Cc6/, /Fc5/, /Fxb4/, /Fa5/];
  const through = async (skip = 0) => {
    for (const [i, m] of line.entries()) {
      if (i < skip) continue;
      if (i) await expect(page.locator(".chess-line-moves")).toHaveText(after[i - 1]);
      await play(page, m);
    }
  };
  await through();
  await page.getByRole("button", { name: "Maintenant, sans les flèches" }).click();
  await expect(page.locator(".chess-problem-side")).toContainText("De mémoire");

  // Another variation of the opening is named, not counted as a mistake.
  await play(page, "e2e4");
  await expect(page.locator(".chess-line-moves")).toHaveText(/e5/);
  await through(1);
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page.locator(".chess-learnt h2")).toHaveText("Une ligne révisée");
  await expect(page.locator(".chess-learnt")).toContainText("Sans aucune erreur : 1 sur 1");
  await page.goto("/echecs/#ouvertures");
  await expect(page.locator(".chess-repertoire")).toContainText("1 sur 5");
});

/** The room server, in the test: one room, two seats, messages passed on. */
async function room(contexts) {
  const code = "a".repeat(24);
  let ref = null;
  const seats = {};
  for (const ctx of contexts) {
    await ctx.route("**/api/room/ice", (r) => r.fulfill({ json: { iceServers: [], relay: false } }));
    await ctx.route("**/api/room", (r) => {
      ref = r.request().postDataJSON().ref;
      return r.fulfill({ status: 201, json: { code, key: "k" } });
    });
    await ctx.routeWebSocket("**/api/room/*", (ws) => {
      let role = null;
      const other = () => seats[role === "host" ? "guest" : "host"];
      ws.onMessage((raw) => {
        const m = JSON.parse(raw);
        if (m.t === "join") {
          role = m.k ? "host" : "guest";
          seats[role] = ws;
          ws.send(JSON.stringify({ t: "room", kind: "chess", ref, role, peer: !!other() }));
          other()?.send(JSON.stringify({ t: "peer", on: true }));
        } else other()?.send(raw);
      });
      ws.onClose(() => {
        if (role && seats[role] === ws) delete seats[role];
      });
    });
  }
}

test("Échecs: two browsers play each other, and one comes back from a reload", async ({ browser }) => {
  test.setTimeout(90_000);
  const [a, b] = [await browser.newContext(), await browser.newContext()];
  await room([a, b]);
  const host = await a.newPage();
  const guest = await b.newPage();
  await host.goto("/echecs/#ami");
  await host.getByRole("button", { name: "Créer le lien" }).click();
  await expect(host.locator(".chess-url")).toContainText("/echecs/#ami=");
  await guest.goto(new URL(host.url()).pathname + new URL(host.url()).hash);
  await expect(guest.getByRole("heading", { name: "Un ami t’invite à jouer" })).toBeVisible();
  await guest.getByRole("button", { name: "Rejoindre la partie" }).click();

  await expect(host.locator(".chess-friend-me")).toContainText("À toi");
  await play(host, "f2f3");
  await expect(guest.locator(".chess-friend-me")).toContainText("À toi");
  await play(guest, "e7e5");
  await expect(square(host, "e5")).toHaveAccessibleName(/pion/);

  // The guest reloads: the game is still there, and goes on.
  await guest.reload();
  await expect(square(guest, "e5")).toHaveAccessibleName(/pion/);
  await expect(host.locator(".chess-friend-me")).toContainText("À toi", { timeout: 30_000 });
  await play(host, "g2g4");
  await expect(guest.locator(".chess-friend-me")).toContainText("À toi", { timeout: 30_000 });
  await guest.getByRole("button", { name: "Message" }).click();
  await guest.getByRole("button", { name: "Bien joué !" }).click();
  await expect(host.locator(".chess-said")).toHaveText("Bien joué !");
  await guest.keyboard.press("Escape");
  await play(guest, "d8h4");

  await expect(guest.locator(".chess-evening-last h2")).toHaveText("Victoire !");
  await expect(host.locator(".chess-evening-last h2")).toHaveText("Défaite");
  await expect(host.locator(".chess-evening-last")).toContainText("Échec et mat");

  // A rematch swaps the colours.
  await host.getByRole("button", { name: "Revanche, avec les Noirs" }).click();
  await guest.getByRole("button", { name: "Revanche, avec les Blancs" }).click();
  await expect(guest.locator(".chess-friend-me")).toContainText("À toi");
  await a.close();
  await b.close();
});

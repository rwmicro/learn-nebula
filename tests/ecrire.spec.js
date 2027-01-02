// /ecrire/ end to end (components/play/HanziPractice.tsx), on a phone and on
// a computer: a character traced over its model, then from memory; a stroke
// out of order or backwards explained; the grade kept; the way in from a note.
// The strokes are drawn with the mouse from the character's own data.
import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });
// The strokes' animations would only slow the test down.
test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: "reduce" }));

const file = (c) => `/hanzi/${c.codePointAt(0).toString(16)}.json`;

/** Draw a median (hanzi-writer's space: 1024 wide, y up from -124) on the pad. */
async function draw(page, median) {
  const box = await page.locator(".ec-draw").boundingBox();
  const size = Math.floor(box.width);
  const pad = Math.round(size * 0.06);
  const k = (size - 2 * pad) / 1024;
  const at = ([x, y]) => [box.x + pad + x * k, box.y + size - (pad + (y + 124) * k)];
  await page.mouse.move(...at(median[0]));
  await page.mouse.down();
  for (const p of median.slice(1)) await page.mouse.move(...at(p), { steps: 4 });
  await page.mouse.up();
}

/** Open a character from the grid; its medians. */
async function open(page, c) {
  await page.goto("/ecrire/#lang=zh");
  await page.getByRole("button", { name: /Afficher les/ }).click();
  const res = await page.request.get(file(c));
  await page.locator(".ec-gridlist").getByRole("button", { name: c, exact: true }).click();
  await expect(page.locator(".ec-draw svg")).toBeVisible();
  return (await res.json()).medians;
}

async function write(page, medians) {
  for (const [i, m] of medians.entries()) {
    await draw(page, m);
    await expect(page.locator(".ec-say small")).toHaveText(`${i + 1} / ${medians.length}`);
  }
}

test.describe("Écrire", () => {
  test("a new character: over the model, then from memory, and it is kept", async ({ page }) => {
    const medians = await open(page, "三");
    const say = page.locator(".ec-say");
    await expect(page.locator(".ec-step")).toHaveText("Avec le modèle");
    // The order of the strokes is shown first; drawing before it ends is ignored.
    await page.waitForTimeout(3500);
    await write(page, medians);
    await expect(say).toContainText("sans le modèle");

    await page.getByRole("button", { name: "De mémoire" }).click();
    await expect(page.locator(".ec-w .is-hidden")).toBeVisible();
    // Third stroke first, then the first one backwards, then right.
    await draw(page, medians[2]);
    await expect(say).toContainText("c’est le trait 3. Trace d’abord le 1");
    await draw(page, [...medians[0]].reverse());
    await expect(say).toContainText("de gauche à droite");
    await write(page, medians);
    await expect(say).toContainText("Presque");
    await expect(page.locator(".ec-w .is-hidden")).toHaveCount(0);

    await page.getByRole("button", { name: "Voir le bilan" }).click();
    await expect(page.locator(".ec-chars li.is-hard")).toContainText("三");
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("gkHanzi")));
    expect(saved.cards["三"].reps).toBe(1);
  });

  test("a known character is asked from memory; the page holds still under the finger", async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem(
        "gkHanzi",
        JSON.stringify({ v: 1, cards: { 十: { s: 3, d: 5, iv: 3, reps: 1, lapses: 0, last: "2026-01-01", due: "2026-01-04" } }, newDay: "", newCount: 0 }),
      ),
    );
    const medians = await open(page, "十");
    await expect(page.locator(".ec-step")).toHaveText("De mémoire");
    await page.waitForTimeout(300);
    const y = await page.evaluate(() => scrollY);
    await write(page, medians);
    expect(await page.evaluate(() => scrollY)).toBe(y);
    await expect(page.locator(".ec-say")).toContainText("Sans faute");
  });

  test("the writing screen fits a phone without scrolling", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone only");
    await open(page, "三");
    const tools = await page.locator(".ec-tools").boundingBox();
    const bar = await page.locator(".tabbar-bar").boundingBox();
    expect(tools.y + tools.height).toBeLessThan(bar.y);
  });

  test("a Teochew note opens its own characters", async ({ page }) => {
    const slug = "social-sciences/languages-dialects/teochew/02-communication/phrases-essentielles";
    await page.goto(`/posts/${slug}/`);
    const card = page.locator(".hanzi-invite a");
    await expect(card).toHaveAttribute("href", `/ecrire/#note=${slug}`);
    await page.goto(`/ecrire/#note=${slug}`);
    await expect(page.locator(".ec-hero h2")).toContainText("Teochew");
    await expect(page.locator('.ec-langs [aria-checked="true"]')).toContainText("Teochew");
  });
});

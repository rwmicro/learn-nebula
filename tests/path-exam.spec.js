import { test, expect } from "@playwright/test";

// The final test of a reading path (/parcours/<slug>/test/), from its first
// screen to the badge: components/paths/PathExam.tsx, lib/path-exam.ts.

const PATH = "/parcours/physique-du-lycee-a-la-prepa/";
const N = 20;

/** A click before React is there does nothing: once more until it does. */
const start = (page) =>
  expect(async () => {
    await page.getByRole("button", { name: "Commencer le test" }).click({ timeout: 500 });
    await expect(page.locator(".pexam-bar")).toBeVisible({ timeout: 500 });
  }).toPass();

/** Answer every question: write, or pick the first choice. */
async function answerAll(page) {
  for (let i = 1; i <= N; i++) {
    await expect(page.locator(".pexam-bar p")).toHaveText(`Question ${i} sur ${N}`);
    await page.locator(".pexam-write textarea").fill(`réponse ${i}`);
    await page.getByRole("button", { name: i < N ? "Suivante" : "Corriger mes réponses" }).click();
  }
}

/** Mark them, the first `wrong` as wrong. */
async function markAll(page, wrong) {
  for (let i = 1; i <= N; i++) {
    await expect(page.locator(".pexam-bar p")).toHaveText(`Correction : ${i} sur ${N}`);
    await expect(page.locator(".pexam-yours p")).toHaveText(`réponse ${i}`);
    await page.getByRole("button", { name: i <= wrong ? "Faux" : "Juste", exact: true }).click();
  }
}

test("a passed test gives the badge, on the path and in Jalons", async ({ page }) => {
  await page.goto(PATH);
  // Followed by address: a click lands on the page Chromium prerendered on
  // hover, which Playwright can't see into.
  await expect(page.locator('[data-tool="exam"]')).toHaveAttribute("href", `${PATH}test/`);
  await page.goto(`${PATH}test/`);
  await start(page);
  // No help while answering.
  await expect(page.locator(".pexam-card a, .pexam-expected")).toHaveCount(0);
  await answerAll(page);
  await markAll(page, 3);
  await expect(page.locator(".pexam-score-n")).toHaveText(`17 sur ${N}`);
  await expect(page.locator(".pexam-score .pexam-medal")).toBeVisible();

  await page.locator(".pexam-missed summary").click();
  await expect(page.locator(".pexam-missed li")).toHaveCount(3);
  await page.getByRole("button", { name: "Ajouter les questions ratées" }).click();
  await expect(page.locator(".pexam-added")).toBeVisible();
  const saved = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith("srs:note:"))
      .reduce((n, k) => n + Object.keys(JSON.parse(localStorage.getItem(k)).items).length, 0),
  );
  expect(saved).toBe(3);

  await page.goto(PATH);
  await expect(page.locator('[data-tool="exam"] .parcours-tool-count')).toHaveText(`✓ 17/${N}`);
  await page.goto("/progression/");
  await expect(page.locator(".moi-badge--exam")).toHaveCount(1);
});

test("under 80 %, no badge; a reload picks the test up", async ({ page }) => {
  await page.goto(`${PATH}test/`);
  await start(page);
  await page.locator(".pexam-write textarea").fill("en cours");
  await page.getByRole("button", { name: "Suivante" }).click();
  await page.reload();
  await expect(page.locator(".pexam-bar p")).toHaveText(`Question 2 sur ${N}`);
  await page.getByRole("button", { name: "Précédente" }).click();
  await expect(page.locator(".pexam-write textarea")).toHaveValue("en cours");
  await answerAll(page);
  await markAll(page, 5);
  await expect(page.locator(".pexam-score-n")).toHaveText(`15 sur ${N}`);
  await expect(page.locator(".pexam-score .pexam-medal")).toHaveCount(0);
  await expect(page.locator(".pexam-score")).toContainText("Encore 1");
});

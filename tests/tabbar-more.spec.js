// The phone tab bar's "Plus" (components/layout/MobileTabBar.tsx): the links of
// the desktop header that have no tab of their own.
import { test, expect } from "@playwright/test";

const HREFS = ["/cartes/", "/echecs/", "/parler/", "/progression/", "/defis/"];

test.describe("Tab bar, Plus (phone)", () => {
  test.skip(({ isMobile }) => !isMobile, "the tab bar only exists on a phone");

  // React must have wired the bar before the first tap.
  const open = async (page) => {
    await page.goto("/notes/");
    await page.waitForLoadState("networkidle");
  };
  const more = (page) => page.locator(".tabbar-bar button.tabbar-tab");
  const panel = (page) => page.locator("#tabbar-more");

  test("every link of the site menu is in the bar or its panel", async ({ page }) => {
    await open(page);
    const menu = await page.locator(".site-bar-nav a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    const bar = await page
      .locator(".tabbar-bar a, #tabbar-more a")
      .evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    expect(menu.length).toBeGreaterThan(4);
    for (const href of menu) expect(bar).toContain(href);
  });

  test("opens, closes outside and with Escape, and leads to a page", async ({ page }) => {
    await open(page);
    await expect(panel(page)).toBeHidden();
    await more(page).tap();
    await expect(panel(page)).toBeVisible();
    await expect(more(page)).toHaveAttribute("aria-expanded", "true");
    for (const href of HREFS) await expect(panel(page).locator(`a[href="${href}"]`)).toBeVisible();

    await more(page).tap();
    await expect(panel(page)).toBeHidden();
    await more(page).tap();
    // On the title: a tap on a link (the cards below) would leave the page.
    await page.touchscreen.tap(60, 40);
    await expect(panel(page)).toBeHidden();
    await expect(page).toHaveURL(/\/notes\/$/);
    await more(page).tap();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();

    await more(page).tap();
    await panel(page).locator('a[href="/defis/"]').tap();
    await expect(page).toHaveURL(/\/defis\/$/);
    await expect(more(page)).toHaveClass(/is-current/);
  });

  test("the cards due show on Plus, then on Réviser once open", async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem(
        "srs:note:x",
        JSON.stringify({
          v: 1,
          cards: {
            a: { due: "2020-01-01", iv: 1, s: 1, d: 5, reps: 1, lapses: 0 },
            b: { due: "2020-01-01", iv: 1, s: 1, d: 5, reps: 1, lapses: 0 },
          },
        }),
      ),
    );
    await open(page);
    await expect(more(page).locator(".tabbar-badge")).toContainText("2");
    await more(page).tap();
    await expect(more(page).locator(".tabbar-badge")).toHaveCount(0);
    const review = panel(page).locator('a[href="/cartes/revision/"]');
    await expect(review.locator(".tabbar-badge")).toContainText("2");
  });

  test("a slide let go on it opens the panel, and stays on the page", async ({ page }) => {
    await open(page);
    const from = await page.locator('.tabbar-tab[href="/notes/"]').boundingBox();
    const to = await more(page).boundingBox();
    const y = from.y + from.height / 2;
    await page.mouse.move(from.x + from.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, y, { steps: 12 });
    await page.waitForTimeout(400);
    await page.mouse.up();
    await expect(panel(page)).toBeVisible();
    await expect(page).toHaveURL(/\/notes\/$/);
  });
});

// /terminal/ end to end (components/play/Terminal.tsx), on a phone and on a
// computer: a mission typed through, checked wrong then right, and kept; the
// line's keys; the way in from a note. The shell itself is tested in
// lib/shell.test.ts.
import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const line = (page) => page.getByLabel("Ligne de commande");
const screen = (page) => page.locator(".tm-screen");
async function type(page, cmd) {
  await line(page).fill(cmd);
  await line(page).press("Enter");
}

test.describe("Terminal", () => {
  test("a mission: refused with the reason, then done, and kept", async ({ page }) => {
    await page.goto("/terminal/");
    await expect(page.locator(".tm-list li")).toHaveCount(5);
    await page.getByRole("link", { name: /Ranger un projet/ }).click();
    await type(page, "mkdir -p ~/site/public/css ~/site/archives");
    await page.getByRole("button", { name: "Vérifier" }).click();
    await expect(screen(page)).toContainText("1 sur 5");
    await expect(page.locator(".tm-tasks .is-done")).toHaveCount(1);
    await expect(page.locator(".tm-tasks .is-bad .tm-why").first()).toContainText("~/site/public/index.html n'existe pas.");

    await type(page, "cp ~/projet/index.html ~/site/public/; cp ~/projet/style.css ~/site/public/css/");
    await type(page, "mv ~/projet/notes.txt ~/site/LISEZMOI.txt && rm ~/projet/*.tmp ~/projet/.*.tmp");
    await type(page, "ls /etc /root > ~/site/archives/liste.txt 2> ~/site/archives/erreurs.txt");
    await page.getByRole("button", { name: "Vérifier" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Mission réussie" })).toBeVisible();

    await page.getByRole("link", { name: "Toutes les missions" }).click();
    await expect(page.locator(".tm-list .is-done")).toHaveCount(1);
    await page.reload();
    await expect(page.locator(".tm-progress")).toContainText("Missions réussies : 1 sur 5");
  });

  test("the line: history, Tab, Ctrl+C, an open quote, a paste", async ({ page }) => {
    await page.goto("/terminal/#mission=liens");
    const input = line(page);
    await type(page, "whoami");
    await expect(screen(page)).toContainText("etudiant\n");
    await input.press("ArrowUp");
    await expect(input).toHaveValue("whoami");
    await input.press("ArrowDown");
    await expect(input).toHaveValue("");
    await input.fill("cat /srv/app/rel");
    await input.press("Tab");
    await expect(input).toHaveValue("cat /srv/app/releases/");
    await input.press("Control+c");
    await expect(input).toHaveValue("");
    await type(page, "echo 'a");
    await expect(page.locator(".tm-line .tm-prompt")).toHaveText("> ");
    await type(page, "b'");
    await expect(page.locator(".tm-line .tm-prompt")).toHaveText("etudiant@jardin:~$ ");
    await input.evaluate((el) => {
      const data = new DataTransfer();
      data.setData("text", "cd /etc\npwd\nls host");
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(screen(page)).toContainText("/etc\n");
    await expect(input).toHaveValue("ls host");
    // The quotes an iPhone types.
    await type(page, "echo “d  e”");
    await expect(screen(page)).toContainText("d  e");
    // An empty line lets Tab go: no keyboard trap.
    await input.press("Tab");
    await expect(input).not.toBeFocused();
  });

  test("hint then solution, starting over, and what isn't simulated", async ({ page }) => {
    await page.goto("/terminal/#mission=partage");
    const first = page.locator(".tm-tasks > li").first();
    await first.getByRole("button", { name: "Indice" }).click();
    await expect(first.locator(".tm-hint")).toBeVisible();
    await first.getByRole("button", { name: "Voir la solution" }).click();
    await expect(first.locator(".tm-sol")).toContainText("sudo chgrp dev /srv/shared");
    await type(page, "vim x");
    await expect(screen(page)).toContainText("Pas d'éditeur (vim)");
    await type(page, "sudo rm -r /srv/shared");
    await page.getByRole("button", { name: "Recommencer" }).click();
    await type(page, "ls /srv");
    await expect(screen(page)).toContainText("shared");
  });

  test("an LFCS note opens its mission", async ({ page }) => {
    const notes = await (await page.request.get("/notes-index.json")).text();
    const slug = notes.match(/\/posts\/([a-z0-9/-]+\/lfcs\/q09-[a-z0-9-]+)/)?.[1];
    test.skip(!slug, "the vault has no LFCS notes");
    await page.goto(`/posts/${slug}/`);
    await page.locator(".shell-invite a").click();
    await expect(page.locator(".tm-title")).toHaveText("Le ménage des sauvegardes");
  });
});

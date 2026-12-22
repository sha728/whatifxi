import { expect, type Page } from "@playwright/test";

/** The page's own content. Since the root loading.tsx, pages stream: for a moment after a
 * load or reload React keeps a hidden copy of the content at the end of <body>, outside
 * <main>, before swapping it in. getByText and locator() see hidden elements, so outside
 * <main> they can find the same text twice. getByRole skips hidden elements and is safe. */
export const content = (page: Page) => page.locator("main");

/** Count from the "N/11 picked" chip at the top of the draft. */
export async function pickedCount(page: Page): Promise<number> {
  const text = await content(page).getByText(/^\d+\/11 picked$/).textContent();
  return Number(text?.split("/")[0]);
}

const spinButton = (page: Page) => page.getByRole("button", { name: /^(Spin|Spin again|Pass, spin again)$/ });
const pickButtons = (page: Page) => content(page).locator("table button:enabled", { hasText: /^Pick$/ });

/** Spins once and waits for the spin to settle on its era and side. */
export async function spin(page: Page) {
  const label = content(page).getByText(/^Spin \d+ of 11/);
  // textContent() would wait for the label; before the first spin there is none.
  const before = (await label.count()) ? await label.textContent() : "Spin 0 of 11";
  const n = Number(before?.match(/Spin (\d+)/)?.[1] ?? 0);
  await spinButton(page).click();
  await expect(content(page).getByText(new RegExp(`^Spin ${n + 1} of 11`))).toBeVisible();
}

/** Takes the first pickable player in the open spin; false when nobody can be picked. */
export async function pickOne(page: Page): Promise<boolean> {
  const button = pickButtons(page).first();
  if (!(await button.count())) return false;
  const before = await pickedCount(page);
  await button.click();
  await expect.poll(() => pickedCount(page)).toBe(before + 1);
  return true;
}

/** Checks that anyone in the open spin who plays for the Greats is marked and can't be picked.
 * Returns how many were seen. */
export async function checkGreatsInSpin(page: Page): Promise<number> {
  const rows = content(page).locator("tbody tr", { hasText: "In the Greats XI" });
  const n = await rows.count();
  for (let i = 0; i < n; i++) {
    const button = rows.nth(i).getByRole("button");
    await expect(button).toBeDisabled();
    await expect(button).toHaveText("Greats");
  }
  return n;
}

/** Drafts a legal XI: one or two from each spin, whatever the draft allows, until it is ready.
 * Returns how many Greats turned up in the spins. */
export async function fillXI(page: Page, { perSpin = 1 } = {}): Promise<number> {
  let greats = 0;
  for (let guard = 0; guard < 40; guard++) {
    if (await content(page).getByText(/^Ready\. Five matches/).isVisible()) return greats;
    if (await content(page).getByText(/^Spin \d+ of 11/).isVisible()) {
      greats += await checkGreatsInSpin(page);
      for (let k = 0; k < perSpin && (await pickedCount(page)) < 11; k++) {
        if (!(await pickOne(page))) break;
      }
    }
    if ((await pickedCount(page)) >= 11) continue;
    if (await spinButton(page).isEnabled().catch(() => false)) {
      await spin(page);
    } else if (!(await pickOne(page))) {
      throw new Error("Stuck: can't spin and nobody to pick");
    }
  }
  throw new Error("Draft never became ready");
}

/** Opens a new draft for a fixed draw and waits for its own /xi/d/{id} page. */
export async function startDraft(page: Page, format: string, seed: number, vs?: string) {
  await page.goto(`/xi/${format}/draft?seed=${seed}${vs ? `&vs=${vs}` : ""}`);
  await page.waitForURL(/\/xi\/d\/[\w-]+$/);
  await expect(page.getByRole("heading", { name: "Draft your XI" })).toBeVisible();
}

/** Plays the series from a ready draft; returns the saved series' slug. */
export async function playSeries(page: Page): Promise<string> {
  await page.getByRole("button", { name: /^Play( the series)?$/ }).click();
  await page.waitForURL(/\/xi\/c\/[\w-]+\/match\/1\?live=1/, { timeout: 60_000 });
  return page.url().match(/\/xi\/c\/([\w-]+)\//)![1];
}

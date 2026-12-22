import { expect, test } from "@playwright/test";
import { checkGreatsInSpin, content, fillXI, pickedCount, pickOne, playSeries, spin, startDraft } from "./helpers";

test.describe("XI Builder", () => {
  test("draft an XI, play the series, open the share link", async ({ page, browser }) => {
    await startDraft(page, "T20I", 4242);
    // The Greats are never listed before or during the draft.
    await expect(page.getByText(/up against/i)).toHaveCount(0);

    const greats = await fillXI(page);
    test.info().annotations.push({ type: "greats seen in spins", description: String(greats) });
    expect(await pickedCount(page)).toBe(11);

    const slug = await playSeries(page);
    // Live match 1: the result stays hidden until the end, then shows.
    await expect(page.getByText("LIVE", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Skip to result" }).click();
    await expect(page.getByRole("tab", { name: "Scorecard" })).toBeVisible();
    await expect(page.getByText("LIVE", { exact: true })).toHaveCount(0);

    // The series page: a verdict, five matches, the XI you drafted.
    await page.goto(`/xi/c/${slug}`);
    const verdict = (await page.getByRole("heading", { level: 1 }).textContent())!.trim();
    expect(verdict.length).toBeGreaterThan(0);
    await expect(page.getByText("T20I Greats").first()).toBeVisible();
    await expect(page.locator("section, div").filter({ has: page.getByRole("heading", { name: "Your XI" }) })
      .locator("ol > li").first()).toBeVisible();

    // Anyone opening the link sees the same series, with no session of their own.
    const friend = await browser.newContext();
    const theirs = await friend.newPage();
    await theirs.goto(`/xi/c/${slug}`);
    await expect(theirs.getByRole("heading", { level: 1 })).toHaveText(verdict);
    await friend.close();
  });

  test("up to four from a spin; moving on locks it; a reload keeps the picks", async ({ page }) => {
    await startDraft(page, "ODI", 4242);
    await spin(page);
    let taken = 0;
    while (taken < 4 && (await pickOne(page))) taken++;
    if (taken === 4) {
      // A fifth from the same spin is refused.
      await expect(content(page).locator("table button:enabled", { hasText: /^Pick$/ })).toHaveCount(0);
      await expect(content(page).locator("table button[title='4 from this spin already']").first()).toBeVisible();
    }

    await page.reload();
    await expect.poll(() => pickedCount(page)).toBe(taken);

    await spin(page);
    await expect(page.getByRole("button", { name: /^Spin 1: .*, locked$/ })).toBeVisible();
    await expect(page.getByLabel(/is locked in$/)).toHaveCount(taken);
    await checkGreatsInSpin(page);
  });

  test("a Great in a spin is marked and the API refuses the pick", async ({ page, request }) => {
    // Walk a few draws until a Great turns up in a spin (the side changes with every draw).
    for (const seed of [31, 7, 12, 99, 2024]) {
      const api = process.env.E2E_API ?? "http://127.0.0.1:8010/api/v1";
      const draft = await (await request.post(`${api}/xi/drafts`, { data: { format: "ODI", seed } })).json();
      for (let i = 0; i < 11; i++) {
        const d = await (await request.post(`${api}/xi/drafts/${draft.id}/spin`)).json();
        if (!d.spins) break;
        const s = d.spins[d.spins.length - 1];
        const great = s.candidates.find((c: { greats: boolean }) => c.greats);
        if (great) {
          const r = await request.post(`${api}/xi/drafts/${draft.id}/pick`, { data: { spin: s.spin, player: great.id } });
          expect(r.status()).toBe(422);
          // And the page shows them greyed out, with no Pick button.
          await page.goto(`/xi/d/${draft.id}`);
          const row = content(page).locator("tbody tr", { hasText: great.name });
          await expect(row.getByText("In the Greats XI")).toBeVisible();
          await expect(row.getByRole("button")).toBeDisabled();
          return;
        }
        const pick = s.candidates.find((c: { options: number[] }) => c.options.length);
        if (pick) await request.post(`${api}/xi/drafts/${draft.id}/pick`, { data: { spin: s.spin, player: pick.id } });
      }
    }
    test.skip(true, "no Great turned up in these draws");
  });

  test("a friend chases your XI on the same spins", async ({ page }) => {
    await startDraft(page, "IPL", 777);
    await fillXI(page);
    const first = await playSeries(page);

    await page.goto(`/xi/c/${first}`);
    await page.getByRole("link", { name: /Redraft these spins/ }).click();
    await page.waitForURL(/\/xi\/d\/[\w-]+$/);
    await fillXI(page, { perSpin: 2 });
    const second = await playSeries(page);
    expect(page.url()).toContain(`vs=${first}`);
    await page.goto(`/xi/c/${second}?vs=${first}`);
    await expect(content(page).getByText("The XI you were chasing")).toBeVisible();
  });
});

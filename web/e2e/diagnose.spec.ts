import { expect, test, type Page } from "@playwright/test";
import { pickOne, spin, startDraft } from "./helpers";

// TEMPORARY diagnostic for the Dec 21 integration failure (not for merging): prints what the
// DOM holds after a fresh load of a streamed page, so the duplicate-text cause can be seen.
const API = process.env.E2E_API ?? "http://127.0.0.1:8010/api/v1";

async function snapshot(page: Page, label: string) {
  const s = await page.evaluate(() => {
    const w = window as unknown as { $RB?: unknown[]; $RT?: number };
    const text = (re: RegExp) => [...document.querySelectorAll("body *")]
      .filter((el) => el.children.length === 0 && re.test(el.textContent ?? ""))
      .map((el) => (el.closest("main") ? "main" : el.closest("[hidden]") ? `hidden#${el.closest("[hidden]")!.id}` : "other"));
    const hidden = [...document.querySelectorAll("div[hidden]")].map((d) => `${d.id}:${d.innerHTML.length}`);
    const main = document.querySelector("main");
    const hydrated = !!main && Object.keys(main).some((k) => k.startsWith("__reactFiber"));
    const comments: string[] = [];
    if (main) {
      const it = document.createNodeIterator(main, NodeFilter.SHOW_COMMENT);
      for (let n = it.nextNode(); n && comments.length < 8; n = it.nextNode()) comments.push((n as Comment).data);
    }
    return { t: Math.round(performance.now()), RB: w.$RB?.length ?? null, RT: w.$RT ?? null, hydrated, hidden,
      picked: text(/^\d+\/11 picked$/), chasing: text(/^The XI you were chasing$/), mainComments: comments };
  });
  console.log(`DIAG ${label} ${JSON.stringify(s)}`);
}

function watch(page: Page, label: string) {
  page.on("pageerror", (e) => console.log(`DIAG ${label} pageerror ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log(`DIAG ${label} console.${m.type()} ${m.text().slice(0, 300)}`); });
}

test("diagnose: fresh load and reload of a draft page", async ({ page, request }) => {
  watch(page, "draft");
  const draft = await (await request.post(`${API}/xi/drafts`, { data: { format: "ODI", seed: 31 } })).json();
  await request.post(`${API}/xi/drafts/${draft.id}/spin`);
  for (const round of ["goto", "reload1", "reload2"]) {
    if (round === "goto") await page.goto(`/xi/d/${draft.id}`);
    else await page.reload();
    await expect(page.getByRole("heading", { name: "Draft your XI" })).toBeVisible();
    for (const wait of [0, 500, 2000, 6000]) {
      await page.waitForTimeout(wait);
      await snapshot(page, `${round}+${wait}`);
    }
  }
});

test("diagnose: how long the players page takes to hydrate", async ({ page }) => {
  watch(page, "players");
  await page.goto("/players");
  await expect(page.getByText(/men's players/i).first()).toBeVisible();
  for (const wait of [0, 500, 2000, 6000]) {
    await page.waitForTimeout(wait);
    await snapshot(page, `players+${wait}`);
  }
});

async function where(page: Page, label: string, re: RegExp | string) {
  const info = await page.getByText(re).evaluateAll((els) => els.map((el) => {
    const path: string[] = [];
    for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
      path.unshift(`${n.tagName.toLowerCase()}${n.id ? "#" + n.id : ""}${n.hasAttribute("hidden") ? "[hidden]" : ""}${n.getAttribute("aria-hidden") ? "[aria-hidden]" : ""}${n.getAttribute("inert") !== null ? "[inert]" : ""}.${(n.getAttribute("class") ?? "").split(" ").slice(0, 3).join(".")}`);
    }
    const cs = getComputedStyle(el);
    return { visible: !!(el as HTMLElement).offsetParent, display: cs.display, visibility: cs.visibility, path: path.join(" > ") };
  }));
  const body = await page.evaluate(() => [...document.body.children].map((c) =>
    `${c.tagName.toLowerCase()}${c.id ? "#" + c.id : ""}${c.hasAttribute("hidden") ? "[hidden]" : ""}.${(c.getAttribute("class") ?? "").slice(0, 40)} (${c.innerHTML.length})`));
  console.log(`DIAG ${label} matches ${JSON.stringify(info, null, 1)}`);
  console.log(`DIAG ${label} body ${JSON.stringify(body)}`);
}

test("diagnose: picks then reload, like the failing test", async ({ page }) => {
  watch(page, "picks");
  await startDraft(page, "ODI", 4242);
  await where(page, "picks-before-spin", /^\d+\/11 picked$/);
  await spin(page);
  let taken = 0;
  while (taken < 4 && (await pickOne(page))) taken++;
  await where(page, "picks-after-picks", /^\d+\/11 picked$/);
  await page.reload();
  for (const wait of [0, 1000, 5000]) {
    await page.waitForTimeout(wait);
    await where(page, `picks-reload+${wait}`, /^\d+\/11 picked$/);
  }
});

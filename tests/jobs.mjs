// Does every core job in the app start to finish, on phone and web, with the wrong turns people
// really take: cancel, go back, mistype, change their mind. Made-up families only.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { makeFamily, unique, dayKey, PARENT_PASSWORD } from "./support/client.mjs";

const base = process.env.BASE_URL || "http://127.0.0.1:5055";
const VIEWS = {
  phone: { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true },
  web: { viewport: { width: 1366, height: 768 } },
};
const browser = await chromium.launch({ channel: "chrome" });
let view = "phone";

async function open(client, path, opts = {}) {
  const ctx = await browser.newContext({ ...VIEWS[view], timezoneId: "America/Chicago", serviceWorkers: "block", reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"], ...opts });
  if (client) { const [n, v] = client.cookie.split(/=(.*)/s); await ctx.addCookies([{ name: n, value: v, url: base }]); }
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => { p.broke = e.message; });
  p.t = (id) => p.locator(`[data-testid="${id}"]:visible`).first();
  p.b = (name) => p.getByRole("button", { name }).first();
  p.sees = (text) => p.getByText(text).locator("visible=true").first().waitFor();
  p.lacks = async (text) => { await p.waitForTimeout(400); assert.equal(await p.getByText(text).locator("visible=true").count(), 0, `still shows ${text}`); };
  p.closed = () => p.locator("[role=dialog],[role=alertdialog]").waitFor({ state: "detached" });
  await p.goto(base + path);
  return p;
}
/** A settled family, tips off, guide done. */
async function home(kids = ["Robin", "Sam"]) {
  const f = await makeFamily(base, { kids });
  await f.parent.ok("POST", "/api/auth/onboarding", { done: true });
  for (const c of [f.parent, ...f.kids.map((k) => k.client)]) await c.ok("POST", "/api/auth/tips-seen", { off: true });
  // Mercy puts nothing on a list. The API tests cover it, so here every Bad spin adds something.
  for (const c of await f.parent.ok("GET", "/api/consequences")) if (/^mercy/i.test(c.text)) await f.parent.ok("DELETE", `/api/consequences/${c.id}`);
  return f;
}
const kidOf = async (f, i = 0) => (await f.parent.ok("GET", "/api/children")).find((c) => c.id === f.kids[i].id);
const listOf = async (f, i = 0) => (await f.parent.ok("GET", `/api/children/${f.kids[i].id}/pending`)).filter((x) => !x.completed);
const until = async (fn, what) => { for (let i = 0; i < 50; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 200)); } throw new Error(`never happened: ${what}`); };
const spinNow = async (p) => { await p.locator("[data-testid=button-spin]:visible,[data-testid=button-spin-mobile]:visible,[data-testid=button-spin-inline]:visible").first().click(); await p.t("text-spin-result").waitFor({ timeout: 20_000 }); return (await p.t("text-spin-result").textContent()).trim(); };
const more = async (p, id, item) => { await p.t(`button-kid-menu-${id}`).click(); await p.getByRole("menuitem", { name: item }).click(); };

const JOBS = {
  "parent signs up, with a short password and a taken name first": async () => {
    const taken = await makeFamily(base, { kids: [] });
    const p = await open(null, "/login");
    await p.t("tab-signup").click();
    await p.getByLabel("Username", { exact: true }).fill(taken.username);
    await p.getByLabel("Password", { exact: true }).fill("short");
    await p.sees(/A password \(8 or more characters\)/);
    assert.ok(await p.t("button-register").isDisabled());
    await p.getByLabel("Password", { exact: true }).fill(PARENT_PASSWORD);
    assert.ok(await p.t("button-register").isDisabled(), "needs the parent's agreement");
    await p.t("checkbox-parent-consent").click();
    await p.t("button-register").click();
    await p.t("text-auth-error").waitFor();
    assert.equal(await p.getByLabel("Password", { exact: true }).inputValue(), PARENT_PASSWORD, "keeps what was typed");
    await p.getByLabel("Username", { exact: true }).fill(unique("mum"));
    await p.t("button-register").click();
    await p.t("page-get-started").waitFor();
  },
  "the setup guide: every step, Back on the phone, adding a kid, and finishing": async () => {
    const f = await makeFamily(base, { kids: [] });
    await f.parent.ok("POST", "/api/auth/tips-seen", { off: true });
    const p = await open(f.parent, "/get-started");
    await p.t("button-guide-next").click();
    await p.t("button-guide-add-kid").click();
    await p.b("Cancel").click();
    await p.closed();
    await p.t("button-guide-add-kid").click();
    await p.t("input-child-name").fill("Jamie");
    await p.t("button-save-child").click();
    await p.t("guide-kids").getByText("Jamie").waitFor();
    await p.t("button-guide-next").click();
    await p.getByRole("heading", { name: /How many good days/ }).waitFor();
    await p.goBack();
    await p.getByRole("heading", { name: "Add your kids" }).waitFor();
    await p.t("button-guide-next").click();
    await p.b("Fewer days").click();
    await p.t("button-guide-next").click();
    await p.sees(/now earns a spin/);
    await p.getByRole("heading", { name: "Make the wheels yours" }).waitFor();
    await p.t("button-guide-next").click();
    await p.t("button-guide-back").click();
    await p.getByRole("heading", { name: "Make the wheels yours" }).waitFor();
    await p.t("button-guide-next").click();
    await p.t("button-guide-next").click();
    const uneven = p.t("button-finish-anyway");
    if (await uneven.isVisible({ timeout: 1000 }).catch(() => false)) await uneven.click();
    await p.waitForURL(base + "/");
    await p.sees("Jamie");
  },
  "a kid joins with the family code, signs out, and comes back with a PIN": async () => {
    const f = await home(["Robin"]);
    const added = await f.parent.ok("POST", "/api/children", { name: "Riley" });
    const p = await open(null, "/login");
    await p.t("tab-signup").click();
    await p.t("role-child").click();
    await p.t("input-parent-code").fill("ZZZZZZ");
    await p.waitForTimeout(900);
    assert.ok(await p.t("button-register").isDisabled());
    await p.t("input-parent-code").fill(f.me.joinCode);
    await p.t(`profile-${added.id}`).click();
    await p.t("input-kid-pin").fill("1357");
    await p.t("button-register").click();
    await p.sees("Hi Riley!");
    const off = p.b("Turn off tips"); if (await off.isVisible().catch(() => false)) await off.click();
    await p.t("button-user-menu").click();
    await p.t("button-logout").click();
    await p.waitForURL("**/login");
    await p.goBack().catch(() => {});
    await p.waitForTimeout(800);
    await p.lacks("Hi Riley!");
    await p.goto(base + "/login");
    if (!(await p.t("input-kid-family-code").isVisible().catch(() => false))) await p.t("role-child").click();
    await p.t("input-kid-family-code").fill(f.me.joinCode);
    await p.t(`kid-signin-${added.id}`).click();
    await p.t("input-kid-signin-pin").fill("9999");
    await p.t("button-kid-login").click();
    await p.t("text-auth-error").waitFor();
    await p.t("input-kid-signin-pin").fill("1357");
    await p.t("button-kid-login").click();
    await p.sees("Hi Riley!");
  },
  "add, rename and remove a kid, changing your mind first": async () => {
    const f = await home(["Robin"]);
    const p = await open(f.parent, "/");
    await p.t("button-add-child").click();
    await p.t("input-child-name").fill("Nobody");
    await p.b("Cancel").click();
    await p.closed();
    await p.lacks("Nobody");
    await p.t("button-add-child").click();
    await until(async () => (await p.t("input-child-name").inputValue()) === "", "starts empty after a cancel");
    await p.t("input-child-name").fill("Casey");
    await p.t("button-save-child").click();
    await p.getByRole("heading", { name: "Casey" }).waitFor();
    const id = (await f.parent.ok("GET", "/api/children")).find((c) => c.name === "Casey").id;
    await more(p, id, "Edit name or photo");
    await p.t("input-child-name").fill("Cass");
    await p.t("button-save-child").click();
    await p.getByRole("heading", { name: "Cass", exact: true }).waitFor();
    await more(p, id, "Remove");
    await p.b("Cancel").click();
    await p.getByRole("heading", { name: "Cass", exact: true }).waitFor();
    await more(p, id, "Remove");
    await p.t("button-confirm").click();
    await p.getByRole("heading", { name: "Cass", exact: true }).waitFor({ state: "detached" });
  },
  "good days: log, miss one, take one back, and earn a spin": async () => {
    const f = await home(["Robin"]);
    const id = f.kids[0].id;
    const p = await open(f.parent, "/");
    await p.t(`button-good-day-${id}`).click();
    await p.sees("Good day logged");
    assert.ok(await p.t(`button-good-day-${id}`).isDisabled(), "can't log today twice");
    await p.t(`day-${id}-${dayKey(2)}`).click();
    await until(async () => (await kidOf(f)).goodDayCount === 2, "2 good days");
    await p.t(`day-${id}-${dayKey(2)}`).click();
    await p.b("Cancel").click();
    assert.equal((await kidOf(f)).goodDayCount, 2);
    await p.t(`day-${id}-${dayKey(2)}`).click();
    await p.t("button-confirm").click();
    await until(async () => (await kidOf(f)).goodDayCount === 1, "back to 1");
    const need = (await f.parent.ok("GET", "/api/config")).goodDaysRequired;
    await f.parent.ok("POST", "/api/config", { goodDaysRequired: 3 });
    assert.ok(need > 0);
    await p.reload();
    for (const d of [1, 2]) { await p.t(`day-${id}-${dayKey(d)}`).click(); await p.waitForTimeout(700); }
    await p.t(`text-spins-${id}`).getByText("1 spin ready").waitFor();
  },
  "fix the counts, and start a count over": async () => {
    const f = await home(["Robin"]);
    const id = f.kids[0].id;
    const p = await open(f.parent, "/");
    await p.t(`button-edit-spins-${id}`).click();
    const plus = p.getByRole("dialog").getByRole("button", { name: /more|\+|add|increase/i });
    await plus.nth(0).click(); await plus.nth(1).click(); await plus.nth(1).click();
    await p.b("Cancel").click();
    assert.equal((await kidOf(f)).earnedSpins, 0);
    await p.t(`button-edit-spins-${id}`).click();
    await plus.nth(0).click(); await plus.nth(1).click(); await plus.nth(1).click();
    await p.t("button-save-stats").click();
    await p.t(`text-spins-${id}`).getByText("2 spins ready").waitFor();
    assert.equal((await kidOf(f)).goodDayCount, 1);
    await more(p, id, "Bad day: start count over");
    await p.t("button-confirm").click();
    await until(async () => (await kidOf(f)).goodDayCount === 0, "count at 0");
    assert.equal((await kidOf(f)).earnedSpins, 2, "earned spins are kept");
  },
  "a Bad spin: give it, take it back, give again, the kid spins it, it gets done": async () => {
    const f = await home(["Robin"]);
    const id = f.kids[0].id;
    const p = await open(f.parent, "/");
    const k = await open(f.kids[0].client, "/");
    await p.t(`button-assign-bad-${id}`).click();
    await p.b("Cancel").click();
    await p.closed();
    assert.equal((await f.parent.ok("GET", "/api/assigned-spins")).length, 0);
    await p.t(`button-assign-bad-${id}`).click();
    await p.t("input-assign-reason").fill("Left the bike out");
    await p.t("button-give-assigned").click();
    await p.t(`waiting-bad-spins-${id}`).getByText("Left the bike out").waitFor();
    await k.sees("For: Left the bike out");
    await p.b(/Take back this Bad spin/).click();
    await p.t(`waiting-bad-spins-${id}`).waitFor({ state: "detached" });
    await until(async () => !(await k.t("card-kid-bad-spins").isVisible()), "the kid's card goes away");
    await p.t(`button-assign-bad-${id}`).click();
    await p.t("button-give-assigned").click();
    await k.t("button-go-spin-bad").click();
    const got = await spinNow(k);
    await k.t("button-close-locked").click();
    await until(async () => (await listOf(f)).some((x) => x.text === got), "on the list");
    await p.goto(base + "/todos");
    await p.b(`Mark done: ${got}`).click();
    await until(async () => !(await listOf(f)).length, "done");
    await k.goto(base + "/todos");
    await k.lacks(got);
  },
  "I did it: a kid taps it by mistake, then for real, hears Not yet, and a parent agrees": async () => {
    const f = await home();
    const [robin] = f.kids;
    const add = (type, text) => f.parent.ok("POST", "/api/pending", { childId: robin.id, type, text });
    await add("bad", "Sweep the porch");
    await add("good", "Ice cream trip");
    const p = await open(f.parent, "/"), k = await open(robin.client, "/");
    assert.equal(await k.getByRole("button", { name: "I did it: Ice cream trip" }).count(), 0, "prizes have no button");
    await k.b("I did it: Sweep the porch").click();
    await k.sees("Waiting for your parent");
    // The parent hears about it without reloading.
    await p.sees("Robin says it's done");
    await k.b("Undo, not done yet: Sweep the porch").click();
    await k.lacks("Waiting for your parent");
    await p.locator("[data-testid^=card-did-it-]").waitFor({ state: "detached", timeout: 20_000 });
    await k.goto(base + "/todos");
    await k.b("I did it: Sweep the porch").click();
    await p.b("Not yet, Robin").click();
    await k.sees("Not done yet. Finish it, then tap again.");
    assert.equal((await listOf(f)).length, 2);
    await k.b("I did it: Sweep the porch").click();
    await k.sees("Waiting for your parent");
    await p.goto(base + "/todos");
    await p.sees(/Says it's done/);
    await p.b("Done: Sweep the porch").click();
    await until(async () => (await listOf(f)).every((x) => x.text !== "Sweep the porch"), "checked off");
    await k.sees("Checked off!");
    await until(async () => !(await k.getByRole("button", { name: /Sweep the porch/ }).count()), "off the kid's list");
    await k.sees("Ice cream trip");
  },
  "bonus spins: a parent gives one, a kid asks for one and hears yes, then no": async () => {
    const f = await home(["Robin"]);
    const id = f.kids[0].id;
    const p = await open(f.parent, "/");
    const k = await open(f.kids[0].client, "/");
    await p.t(`button-bonus-${id}`).click();
    await p.t("button-give-bonus").click();
    await p.t(`text-spins-${id}`).getByText("1 spin ready").waitFor();
    await k.t("button-go-spin").getByText("You have 1 spin!").waitFor();
    for (const [say, answer, spins] of [["I raked the yard", "yes", 2], ["I want one", "no", 2]]) {
      await k.t("button-ask-bonus").click();
      assert.ok(await k.t("button-send-ask").isDisabled(), "needs a reason");
      await k.t("input-ask-reason").fill(say);
      await k.t("button-send-ask").click();
      await k.t("text-bonus-waiting").waitFor();
      await p.locator(`[data-testid^="button-bonus-${answer}-"]`).click({ timeout: 20_000 });
      await until(async () => (await kidOf(f)).earnedSpins === spins, `${spins} spins after ${answer}`);
      await k.t("button-ask-bonus").waitFor({ timeout: 25_000 });
    }
  },
  "a kid spins, asks for a respin, sends the prize, and the parent answers": async () => {
    const f = await home(["Robin"]);
    const id = f.kids[0].id;
    for (let i = 0; i < 2; i++) await f.parent.ok("POST", `/api/children/${id}/bonus-spin`, {});
    const k = await open(f.kids[0].client, "/spin");
    await spinNow(k);
    await k.t("button-ask-respin").click();
    await k.t("text-respin-waiting").waitFor();
    const p = await open(f.parent, "/");
    await p.locator('[data-testid^="button-respin-yes-"]').click();
    await k.reload();
    const prize = await spinNow(k);
    await k.keyboard.press("Escape"); // closes the result without sending: the prize must not be lost
    await k.t("card-locked-spin").getByText(prize).waitFor();
    await k.t("button-locked-send").click();
    await k.t("card-locked-spin").waitFor({ state: "detached" });
    await p.reload();
    await p.locator('[data-testid^="button-approve-"]').click();
    await until(async () => (await listOf(f)).some((x) => x.text === prize), "prize on the list");
    await k.goto(base + "/todos");
    await k.sees(prize);
  },
  "trade prizes for a spin: change your mind, then a parent says yes": async () => {
    const f = await home(["Robin"]);
    const id = f.kids[0].id;
    const need = (await f.parent.ok("GET", "/api/config")).tradeSpinsRequired;
    for (let i = 0; i < need + 1; i++) await f.parent.ok("POST", "/api/pending", { childId: id, type: "good", text: `Prize ${i + 1}` });
    const k = await open(f.kids[0].client, "/todos");
    const send = async () => {
      await k.t("button-trade").click();
      const boxes = k.getByRole("dialog").getByRole("checkbox");
      assert.ok(await k.t("button-send-trade").isDisabled());
      for (let i = 0; i < need; i++) await boxes.nth(i).click();
      assert.ok(await boxes.nth(need).isDisabled(), "can't pick too many");
      await k.t("button-send-trade").click();
      await k.t("text-trade-waiting").waitFor();
    };
    await send();
    await k.t("button-cancel-trade").click();
    await k.t("button-trade").waitFor();
    await send();
    const p = await open(f.parent, "/");
    await p.locator('[data-testid^="button-trade-yes-"]').click();
    await until(async () => (await kidOf(f)).earnedSpins === 1 && (await listOf(f)).length === 1, "traded");
  },
  "a parent spins: skipping adds nothing, keeping adds it with the reason": async () => {
    const f = await home();
    const p = await open(f.parent, "/spin");
    await p.t(`chip-child-${f.kids[1].id}`).click();
    await p.t("button-type-bad").click();
    await spinNow(p);
    await p.t("button-reset").click();
    await p.closed();
    assert.equal((await listOf(f, 1)).length, 0);
    const got = await spinNow(p);
    await p.t("input-keep-reason").fill("Bedtime");
    await p.t("button-accept-consequence").click();
    await until(async () => (await listOf(f, 1)).some((x) => x.text === got), "kept");
    assert.equal((await listOf(f, 0)).length, 0, "only on the kid who was picked");
  },
  "change a wheel: add, edit, cancel, remove and undo": async () => {
    const f = await home();
    const p = await open(f.parent, "/setup");
    const has = async (t, type) => (await f.parent.ok("GET", "/api/consequences")).some((c) => c.text === t && c.type === type);
    await p.t("tab-wheel-bad").click();
    assert.ok(await p.t("button-add-consequence").isDisabled());
    await p.t("input-new-consequence").fill("Sweep the porch");
    await p.t("button-add-consequence").click();
    await p.t("wheel-items").getByText("Sweep the porch").waitFor();
    assert.ok(await has("Sweep the porch", "bad"));
    await p.b("Edit Sweep the porch").click();
    await p.getByLabel("Prize text").fill("Something else");
    await p.b("Cancel").click();
    await p.t("wheel-items").getByText("Sweep the porch").waitFor();
    await p.b("Edit Sweep the porch").click();
    await p.getByLabel("Prize text").fill("Sweep the deck");
    await p.getByLabel("Prize text").press("Enter");
    await p.t("wheel-items").getByText("Sweep the deck").waitFor();
    await p.b("Remove Sweep the deck").click();
    await p.b("Undo").click();
    await p.t("wheel-items").getByText("Sweep the deck").waitFor();
    await p.b("Remove Sweep the deck").click();
    await until(async () => !(await has("Sweep the deck", "bad")), "removed");
  },
  "family goal: turn on, change, cancel a change, and turn off": async () => {
    const f = await home();
    const p = await open(f.parent, "/setup#setup-rules");
    assert.ok(await p.t("button-save-family-goal").isDisabled());
    await p.t("input-goal-prize").fill("Bowling night");
    await p.t("button-goal-days-14").click().catch(() => p.t("input-goal-days").fill("14"));
    await p.t("button-save-family-goal").click();
    await p.t("banner-family-goal").getByText("Bowling night").waitFor();
    await p.t("button-edit-family-goal").click();
    await p.t("input-goal-prize").fill("Not this");
    await p.t("card-family-goal").getByRole("button", { name: "Cancel" }).click();
    await p.t("button-edit-family-goal").click();
    assert.equal(await p.t("input-goal-prize").inputValue(), "Bowling night", "a cancelled change is forgotten");
    await p.t("card-family-goal").getByRole("button", { name: "Cancel" }).click();
    const k = await open(f.kids[0].client, "/");
    await k.t("banner-family-goal").getByText("Bowling night").waitFor();
    await p.t("button-off-family-goal").click();
    const sure = p.t("button-confirm"); if (await sure.isVisible({ timeout: 1000 }).catch(() => false)) await sure.click();
    await p.t("banner-family-goal").waitFor({ state: "detached" });
  },
  "look around the recap, and Back comes back": async () => {
    const f = await home();
    const p = await open(f.parent, "/");
    await p.t("link-recap").click();
    await p.waitForURL("**/recap*");
    assert.ok(await p.t("button-recap-next").isDisabled(), "no future months");
    await p.goBack();
    await p.waitForURL(base + "/");
    await p.t(`card-child-${f.kids[0].id}`).waitFor();
  },
  "the light or dark choice stays": async () => {
    const f = await home();
    const p = await open(f.parent, "/");
    const dark = () => p.evaluate(() => document.documentElement.classList.contains("dark"));
    if (view === "phone") { await p.t("button-theme-menu").click(); await p.t("theme-menu-dark").click(); }
    else await p.t("theme-dark").click();
    await until(dark, "dark");
    await p.reload();
    assert.ok(await dark());
  },
  "change a password: the wrong old one is explained, the new one works": async () => {
    const f = await home();
    const p = await open(f.parent, "/setup#setup-account");
    await p.getByLabel("Current password", { exact: true }).fill("not-it-at-all");
    await p.getByLabel("New password", { exact: true }).fill("Another-pass-1");
    await p.b("Save password").click();
    await p.sees("Couldn't save password");
    await p.getByLabel("Current password", { exact: true }).fill(PARENT_PASSWORD);
    await p.b("Save password").click();
    await p.sees("Password saved");
    const q = await open(null, "/login");
    await q.getByLabel("Username", { exact: true }).fill(f.username);
    await q.getByLabel("Password", { exact: true }).fill("Another-pass-1");
    await q.t("button-login").click();
    await q.t(`card-child-${f.kids[0].id}`).waitFor();
  },
  "a second parent joins with the invite, and can be removed": async () => {
    const f = await home();
    const { guardianCode } = await f.parent.ok("GET", "/api/family");
    const p = await open(null, `/login?family=${guardianCode}`);
    await p.getByLabel("Username", { exact: true }).fill(unique("nana"));
    await p.getByLabel("Password", { exact: true }).fill(PARENT_PASSWORD);
    await p.t("checkbox-parent-consent").click();
    await p.t("button-register").click();
    await p.t("page-get-started").waitFor();
    await p.t("button-skip-guide").click();
    await p.t(`card-child-${f.kids[0].id}`).waitFor();
    const q = await open(f.parent, "/setup#setup-family");
    await q.locator('[data-testid^="button-remove-parent-"]').click();
    await q.b("Cancel").click();
    await q.locator('[data-testid^="button-remove-parent-"]').click();
    await q.t("button-confirm").click();
    await q.sees("Removed from your family");
    await p.reload();
    await p.waitForTimeout(1000);
    await p.lacks("Robin");
  },
  "kids have no way to delete an account or open Setup": async () => {
    const f = await home();
    const k = await open(f.kids[0].client, "/setup");
    await k.waitForTimeout(800);
    assert.equal(await k.getByText(/delete/i).count(), 0);
    await k.goto(base + "/");
    await k.t("button-user-menu").click();
    assert.equal(await k.getByText(/delete/i).count(), 0);
    assert.ok((await f.kids[0].client.post("/api/auth/delete-account", { confirm: true })).status >= 400);
  },
  "a parent deletes the family, after a cancel": async () => {
    const f = await home();
    const p = await open(f.parent, "/setup#setup-account");
    await p.t("button-delete-account").click();
    await p.b("Cancel").click();
    assert.equal((await f.parent.get("/api/auth/me")).status, 200);
    await p.t("button-delete-account").click();
    assert.ok(await p.t("button-confirm").isDisabled(), "waits for the word");
    await p.t("input-confirm-word").fill("delete");
    await p.t("button-confirm").click();
    await p.waitForURL("**/login");
    assert.notEqual((await f.parent.get("/api/children")).status, 200);
  },
  "copying a code really copies it": async () => {
    const f = await home();
    const p = await open(f.parent, "/setup#setup-family");
    await p.b("Copy invite code").click();
    await p.sees("Invite code copied");
    const { guardianCode } = await f.parent.ok("GET", "/api/family");
    // The test browser can hand the copied words over a moment late, so look for up to 3 seconds.
    let copied = "";
    for (let i = 0; i < 15 && copied !== guardianCode; i++) { if (i) await p.waitForTimeout(200); copied = await p.evaluate(() => navigator.clipboard.readText()); }
    assert.equal(copied, guardianCode);
  },
  "clear a list, after a cancel": async () => {
    const f = await home();
    for (const i of [0, 1]) await f.parent.ok("POST", "/api/pending", { childId: f.kids[i].id, type: "bad", text: `Chore ${i}` });
    const p = await open(f.parent, "/todos");
    await p.b("Clear all").click();
    await p.b("Cancel").click();
    await p.sees("Chore 0");
    await p.b("Clear all").click();
    await p.t("button-confirm").click();
    await p.sees("All clear");
    assert.equal((await listOf(f, 1)).length, 0);
  },
  "no signal: an action says it failed and nothing is lost": async () => {
    const f = await home(["Robin"]);
    const p = await open(f.parent, "/");
    await p.t(`card-child-${f.kids[0].id}`).waitFor();
    await p.waitForTimeout(500);
    await p.context().setOffline(true);
    await p.t(`button-good-day-${f.kids[0].id}`).click();
    await p.waitForTimeout(1500);
    const text = await p.evaluate(() => document.body.innerText);
    assert.match(text, /Couldn't|offline|connection|internet/i);
    await p.context().setOffline(false);
    await p.waitForTimeout(500);
    await p.t(`button-good-day-${f.kids[0].id}`).click();
    await until(async () => (await kidOf(f)).goodDayCount === 1, "logged once back online");
  },
};

let failed = 0, n = 0;
const only = process.env.JOB && new RegExp(process.env.JOB);
for (view of (process.env.VIEW || "phone,web").split(",")) {
  for (const [name, run] of Object.entries(JOBS)) {
    if (only && !only.test(name)) continue;
    n++;
    try {
      await run();
      const broke = browser.contexts().flatMap((c) => c.pages()).map((p) => p.broke).find(Boolean);
      if (broke) throw new Error(`page error: ${broke}`);
      console.log(`ok - ${view}: ${name}`);
    } catch (e) {
      failed++;
      if (process.env.SMALL_DIR) for (const [i, pg] of browser.contexts().flatMap((c) => c.pages()).entries()) await pg.screenshot({ path: `${process.env.SMALL_DIR}/fail-${view}-${name.replace(/\W+/g, "-").slice(0, 40)}-${i}.jpg`, type: "jpeg", quality: 50, scale: "css" }).catch(() => {});
      console.log(`not ok - ${view}: ${name}\n    ${String(e?.stack ?? e).split("\n").slice(0, 9).join("\n    ")}`);
    }
    for (const c of browser.contexts().slice(0)) await c.close();
  }
}
await browser.close();
console.log(`${n - failed} of ${n} jobs work`);
process.exit(failed ? 1 : 0);

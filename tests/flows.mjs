// Uses the built app in Chrome the way a family would and checks what happens. Made-up family only.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { demoFamily } from "./support/demo.mjs";
import { PARENT_PASSWORD, makeFamily } from "./support/client.mjs";
import { openMailbox, codeIn, linksIn } from "./support/mailbox.mjs";

const base = process.env.BASE_URL || "http://127.0.0.1:5055";
const fam = await demoFamily(base);
const [robin, sam, alex] = fam.kids;
const box = await openMailbox();
const browser = await chromium.launch({ channel: "chrome" });

async function open(client, path, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, timezoneId: "America/Chicago", serviceWorkers: "block", ...opts });
  if (client) {
    const [n, v] = client.cookie.split(/=(.*)/s);
    await ctx.addCookies([{ name: n, value: v, url: base }]);
  }
  const page = await ctx.newPage();
  page.setDefaultTimeout(10_000);
  if (opts.before) await opts.before(page);
  await page.goto(base + path);
  return page;
}
const noTips = (p) => p.getByRole("button", { name: "Turn off tips" }).click({ timeout: 3000 }).catch(() => {});

const FLOWS = {
  "signed out goes to sign in, and a wrong password is explained": async () => {
    const p = await open(null, "/setup");
    await p.waitForURL("**/login");
    await p.getByLabel("Username", { exact: true }).fill("nobody-here");
    await p.getByLabel("Password", { exact: true }).fill("wrong-password");
    await p.getByTestId("button-login").click();
    await p.getByTestId("text-auth-error").waitFor();
  },
  "a removed to-do comes back with Undo": async () => {
    const p = await open(fam.parent, "/todos");
    await noTips(p);
    await p.getByRole("button", { name: /^Remove.*Take out the trash/ }).click();
    await p.getByRole("button", { name: /Take out the trash/ }).first().waitFor({ state: "hidden" }).catch(() => {});
    await p.getByRole("button", { name: "Undo" }).click();
    await p.getByRole("button", { name: /^Remove.*Take out the trash/ }).waitFor();
    await p.waitForTimeout(6500);
    assert.ok((await fam.parent.get(`/api/pending?childId=${sam.id}`)).body.some((x) => x.text === "Take out the trash"));
  },
  "a removed to-do is really gone without Undo": async () => {
    const p = await open(fam.parent, "/todos");
    await noTips(p);
    await p.getByRole("button", { name: /^Remove.*No screens tonight/ }).click();
    await p.waitForTimeout(7500);
    assert.ok(!(await fam.parent.get(`/api/pending?childId=${alex.id}`)).body.some((x) => x.text === "No screens tonight"));
  },
  "one tap logs a good day": async () => {
    const before = (await fam.parent.get(`/api/children/${alex.id}`)).body.goodDayCount;
    const p = await open(fam.parent, "/");
    await noTips(p);
    await p.getByTestId(`button-good-day-${alex.id}`).click();
    await p.waitForFunction(([id, n]) => document.querySelector(`[data-testid="text-good-days-${id}"]`)?.textContent === String(n), [alex.id, before + 1]);
  },
  "a kid spins and sends the prize to a parent": async () => {
    const p = await open(robin.client, "/spin", { reducedMotion: "reduce" });
    await noTips(p);
    await p.getByTestId("button-spin-mobile").click();
    await p.getByTestId("text-spin-result").waitFor({ timeout: 20_000 });
    await p.getByTestId("button-accept-consequence").click();
    await p.getByText("Waiting for your parent").first().waitFor();
    assert.equal(await p.locator("[data-testid=button-spin]:visible,[data-testid=button-spin-mobile]:visible").count(), 0, "nothing left to spin, so no Spin button");
  },
  "a spin given while a kid's page is still connecting shows up": async () => {
    const f = await makeFamily(base, { kids: ["Robin"] });
    // Holds the live connection back until the test lets it through.
    const holdLive = () => {
      const Real = window.WebSocket;
      window.WebSocket = class {
        static OPEN = 1;
        readyState = 0;
        constructor(url) {
          window.letLiveIn = () => {
            this.real = new Real(url);
            for (const on of ["onopen", "onmessage", "onclose", "onerror"]) this.real[on] = (e) => { this.readyState = this.real.readyState; this[on]?.(e); };
          };
        }
        send(m) { this.real?.send(m); }
        close() { this.real?.close(); }
      };
    };
    const k = await open(f.kids[0].client, "/", { before: (page) => page.addInitScript(holdLive) });
    await k.getByTestId("text-no-spins").waitFor();
    await k.waitForFunction(() => !!window.letLiveIn);
    await f.parent.ok("POST", `/api/children/${f.kids[0].id}/bonus-spin`, {});
    await k.evaluate(() => window.letLiveIn());
    await k.getByText("You have 1 spin!").waitFor();
  },
  "the keyboard can skip the menu": async () => {
    const p = await open(fam.parent, "/todos", { viewport: { width: 1280, height: 800 }, hasTouch: false });
    await noTips(p);
    await p.evaluate(() => document.activeElement?.blur?.());
    await p.keyboard.press("Tab");
    const link = await p.evaluate(() => document.activeElement?.textContent?.trim());
    assert.equal(link, "Skip to main content");
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => document.activeElement?.id === "main");
  },
  "a long wheel opens up on request": async () => {
    const p = await open(fam.parent, "/setup");
    await noTips(p);
    const rows = p.getByTestId("wheel-items").locator("li");
    assert.equal(await rows.count(), 7);
    await p.getByTestId("button-show-all-items").click();
    assert.ok((await rows.count()) > 7);
  },
  "a screen that can't download says so instead of going blank": async () => {
    const p = await open(fam.parent, "/", { before: (page) => page.route(/\/assets\/recap-.*\.js/, (r) => r.abort()) });
    await noTips(p);
    await p.goto(base + "/recap");
    await p.getByTestId("app-error").waitFor({ timeout: 20_000 });
  },
  "a parent adds an email, forgets the password and gets back in": async () => {
    const f = await makeFamily(base, { kids: ["Robin"] });
    await f.parent.ok("POST", "/api/auth/onboarding", { done: true }).catch(() => {});
    const email = `parent${Date.now()}@example.com`;
    const p = await open(f.parent, "/setup#setup-account");
    await noTips(p);
    await p.getByTestId("button-recovery-email").click();
    await p.getByLabel("Email", { exact: true }).fill(email);
    await p.getByLabel("Your current password").fill(PARENT_PASSWORD);
    await p.getByTestId("button-send-code").click();
    await p.getByLabel("Code from the email").fill(codeIn(await box.next(email)));
    await p.getByTestId("button-confirm-code").click();
    await p.waitForFunction((e) => document.querySelector('[data-testid="text-recovery-email"]')?.textContent === e, email);

    const q = await open(null, "/login");
    await q.getByText("Forgot a password or PIN?").click();
    await q.getByTestId("link-forgot").click();
    await q.getByLabel("Your email").fill(email);
    await q.getByTestId("button-send-reset").click();
    await q.getByTestId("text-reset-sent").waitFor();
    const [link] = linksIn(await box.next(email, 2));
    const r = await open(null, link.slice(base.length));
    await r.getByText(f.username).waitFor();
    assert.equal(await r.evaluate(() => location.hash), ""); // the secret doesn't stay in the address bar
    await r.getByLabel("New password", { exact: true }).fill("Remember-this-1");
    await r.getByTestId("button-save-reset").click();
    await r.getByTestId("text-reset-done").waitFor();
    await r.getByRole("button", { name: "Go to sign in" }).click();
    await r.getByLabel("Username", { exact: true }).fill(f.username);
    await r.getByLabel("Password", { exact: true }).fill("Remember-this-1");
    await r.getByTestId("button-login").click();
    await r.waitForURL(base + "/**", { timeout: 10_000 });
    await r.waitForFunction(() => !location.pathname.startsWith("/login"));
    const again = await open(null, link.slice(base.length));
    await again.getByText("This link doesn't work anymore").waitFor();
  },
};

let failed = 0;
for (const [name, run] of Object.entries(FLOWS)) {
  try {
    await run();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n    ${String(e?.message ?? e).split("\n").slice(0, 6).join("\n    ")}`);
  }
}
await browser.close();
await box.close();
process.exit(failed ? 1 : 0);

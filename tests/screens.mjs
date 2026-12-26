// Opens the main screens of the built app in Chrome with a made-up family, saves a picture of each,
// and checks each one for accessibility problems (axe, WCAG 2.2 A and AA), console errors and sideways scrolling.
// Run by .github/workflows/screens.yml. Needs playwright-core and axe-core.
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";
import { demoFamily } from "./support/demo.mjs";
<<<<<<< HEAD
import { makeFamily } from "./support/client.mjs";
=======
import { makeFamily, PARENT_PASSWORD } from "./support/client.mjs";
import { openMailbox, confirmEmail, tokenIn } from "./support/mailbox.mjs";
>>>>>>> claude/password-reset

const base = process.env.BASE_URL || "http://127.0.0.1:5055";
const out = process.env.OUT_DIR || "screens";
mkdirSync(out, { recursive: true });
const axe = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

const fam = await demoFamily(base);
const fresh = await makeFamily(base, { kids: [] });
const [robin, sam, alex] = fam.kids;
const who = { out: null, parent: fam.parent, robin: robin.client, sam: sam.client, alex: alex.client, fresh: fresh.parent };

<<<<<<< HEAD
const SCREENS = [
  ["login", "out", "/login"],
  ["signup", "out", "/login", async (p) => { await p.getByRole("tab", { name: "Sign up" }).or(p.getByRole("button", { name: "Sign up" })).first().click(); }],
=======
// A parent with a confirmed email and an unused reset link, for the password reset screens.
const box = await openMailbox();
await confirmEmail(fresh.parent, box, "sample.parent@example.com", PARENT_PASSWORD);
await fresh.parent.ok("POST", "/api/auth/forgot", { email: "sample.parent@example.com" });
const resetToken = tokenIn(await box.next("sample.parent@example.com", 2));

const SCREENS = [
  ["login", "out", "/login"],
  ["signup", "out", "/login", async (p) => { await p.getByRole("tab", { name: "Sign up" }).or(p.getByRole("button", { name: "Sign up" })).first().click(); }],
  ["forgot", "out", "/forgot"],
  ["forgot-sent", "out", "/forgot", async (p) => { await p.getByLabel("Your email").fill("nobody@example.com"); await p.getByTestId("button-send-reset").click(); await p.getByTestId("text-reset-sent").waitFor(); }],
  ["reset", "out", `/reset#${resetToken}`],
  ["reset-expired", "out", "/reset"],
  ["setup-email", "fresh", "/setup", async (p) => { await p.getByRole("button", { name: "Turn off tips" }).click({ timeout: 2000 }).catch(() => {}); await p.getByTestId("button-recovery-email").click(); await p.getByTestId("setting-recovery-email").scrollIntoViewIfNeeded(); }],
  ["setup-code", "parent", "/setup", async (p) => {
    await p.getByRole("button", { name: "Turn off tips" }).click({ timeout: 2000 }).catch(() => {});
    await p.getByTestId("button-recovery-email").click();
    await p.getByLabel("Email", { exact: true }).fill("a.long.sample.address@example.com");
    await p.getByLabel("Your current password").fill(PARENT_PASSWORD);
    await p.getByTestId("button-send-code").click();
    await p.getByLabel("Code from the email").waitFor();
  }],
>>>>>>> claude/password-reset
  ["privacy", "out", "/privacy"],
  ["get-started", "fresh", "/"],
  ["parent-home", "parent", "/"],
  ["parent-spin", "parent", "/spin"],
  ["parent-todos", "parent", "/todos"],
  ["parent-setup", "parent", "/setup"],
  ["parent-recap", "parent", "/recap"],
  ["kid-home", "robin", "/"],
  ["kid-spin", "robin", "/spin"],
  ["kid-todos", "robin", "/todos"],
  ["kid-recap", "robin", "/recap"],
  ["kid-bad-spin", "alex", "/"],
  ["kid-waiting", "sam", "/spin"],
];
const VIEWS = [
  { name: "phone-light", viewport: { width: 390, height: 844 }, colorScheme: "light" },
  { name: "phone-dark", viewport: { width: 390, height: 844 }, colorScheme: "dark" },
  // The same as a 1280-wide window zoomed in to 400%: nothing may run off the side.
  { name: "zoomed-in", viewport: { width: 320, height: 640 }, colorScheme: "light" },
  // Text at twice the size, for people who set large text on their phone.
  { name: "large-text", viewport: { width: 390, height: 844 }, colorScheme: "light", css: "html { font-size: 200% !important }" },
  { name: "desktop-light", viewport: { width: 1280, height: 800 }, colorScheme: "light" },
];

const browser = await chromium.launch({ channel: "chrome" });
const report = [];
let serious = 0;
for (const view of VIEWS) {
  for (const [name, user, path, act] of SCREENS) {
    const ctx = await browser.newContext({ viewport: view.viewport, colorScheme: view.colorScheme, deviceScaleFactor: view.viewport.width < 500 ? 2 : 1, hasTouch: view.viewport.width < 500, reducedMotion: "reduce", timezoneId: "America/Chicago" });
    if (who[user]) {
      const [n, v] = who[user].cookie.split(/=(.*)/s);
      await ctx.addCookies([{ name: n, value: v, url: base }]);
    }
    const page = await ctx.newPage();
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(base + path, { waitUntil: "load" });
    await page.waitForTimeout(1500);
    if (view.css) { await page.addStyleTag({ content: view.css }); await page.waitForTimeout(300); }
    if (act) { await act(page); await page.waitForTimeout(500); }
    await page.screenshot({ path: `${out}/${view.name}-${name}-1-first.png` });
    const close = page.getByRole("button", { name: /^(Got it|Close tip.*|Turn off tips)$/ }).first();
    if (await close.isVisible().catch(() => false)) { await page.getByRole("button", { name: "Turn off tips" }).click().catch(() => {}); await page.waitForTimeout(400); }
    await page.screenshot({ path: `${out}/${view.name}-${name}.png`, fullPage: true });
<<<<<<< HEAD
    if (/forgot|reset|setup-|login|parent-home|privacy/.test(name) && view.name !== "desktop-light") { mkdirSync("small", { recursive: true }); await page.screenshot({ path: `small/${view.name}-${name}.jpg`, fullPage: true, type: "jpeg", quality: 50, scale: "css" }); }
=======
>>>>>>> claude/password-reset
    await page.evaluate(axe);
    const res = await page.evaluate(async () => {
      const r = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] });
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, tags: v.tags.filter((t) => t.startsWith("wcag") || t === "best-practice"), nodes: v.nodes.slice(0, 6).map((n) => `${n.target.join(" ")} :: ${(n.any[0]?.message || n.failureSummary || "").slice(0, 160)}`), count: v.nodes.length }));
    });
    const extra = await page.evaluate(() => {
      const small = [];
      for (const el of document.querySelectorAll("button, a[href], input, select, [role=button], [role=radio], [role=tab], [role=switch]")) {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1 || getComputedStyle(el).visibility === "hidden") continue;
        if (el.closest("p, li") && el.tagName === "A") continue;
        if (r.height < 32 || r.width < 24) small.push(`${(el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      const over = [...document.querySelectorAll("body *")].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.right > window.innerWidth + 1 && !el.closest("[aria-hidden=true]") && ![...el.children].some((c) => c.getBoundingClientRect().right >= r.right);
      }).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} "${(el.textContent || "").trim().slice(0, 30)}"`);
      return { title: document.title, over: over.slice(0, 6), wide: document.documentElement.scrollWidth - window.innerWidth, small: [...new Set(small)].slice(0, 25) };
    });
    const wcag = res.filter((v) => v.tags.some((t) => t.startsWith("wcag")));
    serious += wcag.length;
    report.push({ screen: `${view.name}/${name}`, ...extra, errors, axe: res });
    await ctx.close();
  }
}
await browser.close();
<<<<<<< HEAD
=======
await box.close();
>>>>>>> claude/password-reset
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
for (const r of report) {
  const v = r.axe.map((a) => `${a.id}${a.tags.includes("best-practice") ? "(bp)" : ""}x${a.count}`).join(", ");
  console.log(`${r.screen.padEnd(28)} axe: ${v || "clean"} | small: ${r.small.length} | errors: ${r.errors.length} | wide: ${r.wide}`);
  for (const a of r.axe) for (const n of a.nodes) console.log(`    ${a.id}: ${n}`);
  if (r.small.length) console.log(`    small: ${r.small.join("; ")}`);
  if (r.wide > 0) for (const o of r.over) console.log(`    runs off the side: ${o}`);
  for (const e of r.errors) console.log(`    error: ${e}`);
}
console.log(`WCAG problems: ${serious}`);
const broken = report.some((r) => r.errors.length || r.wide > 0);
if (process.env.STRICT !== "false" && (serious || broken)) process.exit(1);

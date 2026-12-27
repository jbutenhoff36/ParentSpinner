// Presses every button, link and control on every screen, in menus and pop-ups too, and writes down
// what each one did. A control that does nothing, or an error, is called out. Made-up family only.
// VIEW=phone|web picks the size. Results: one line per control, "screen | control | what happened".
import { chromium } from "playwright-core";
import { families } from "./support/states.mjs";

const base = process.env.BASE_URL || "http://127.0.0.1:5055";
const phone = (process.env.VIEW || "phone") === "phone";
const view = phone ? { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true } : { viewport: { width: 1366, height: 768 } };
const browser = await chromium.launch({ channel: "chrome" });

const SCREENS = [
  ["out", "/login"], ["out", "/forgot"], ["out", "/reset"], ["out", "/privacy"], ["out", "/terms"],
  ["fresh", "/get-started"], ["fresh", "/get-started?step=2"], ["fresh", "/get-started?step=3"], ["fresh", "/get-started?step=4"], ["fresh", "/get-started?step=5"], ["fresh", "/"],
  ["parent", "/"], ["parent", "/spin"], ["parent", "/todos"], ["parent", "/recap"], ["parent", "/setup"], ["parent", "/setup#setup-rules"], ["parent", "/setup#setup-family"], ["parent", "/setup#setup-account"], ["parent", "/nothing-here"],
  ["robin", "/"], ["robin", "/spin"], ["robin", "/todos"], ["robin", "/recap"], ["alex", "/"], ["alex", "/spin?type=bad"],
].filter(([w]) => !process.env.WHO || process.env.WHO.split(",").includes(w));
// Pressed in the walkthroughs instead, because they end the family or the sign-in for everything after.
const LEAVE = /^(Delete my account|Leave)/;
const MAX_DEPTH = 3;

const LIST = () => {
  const layers = [...document.querySelectorAll('[role=dialog][data-state=open],[role=alertdialog][data-state=open],[role=menu][data-state=open]')];
  const root = layers.at(-1) ?? document;
  const seen = {};
  const out = [];
  for (const el of root.querySelectorAll('a[href],button,input,textarea,select,summary,[role=menuitem],[role=switch],[role=checkbox],[role=radio],[role=tab]')) {
    if (!el.checkVisibility?.({ visibilityProperty: true }) || el.closest("[inert],[aria-hidden=true]")) continue;
    const b = el.getBoundingClientRect();
    if (b.width < 2 || b.height < 2) continue;
    const label = el.getAttribute("aria-label") || (el.labels?.[0]?.innerText) || el.innerText || el.placeholder || el.title || el.dataset.testid || el.tagName;
    const name = label.replace(/\s+/g, " ").trim().slice(0, 60);
    // Rows that repeat (three kids, ten wheel items, seven days) are pressed once per kind.
    const card = el.closest("[data-testid^=card-child-]");
    if (card && card !== document.querySelector("[data-testid^=card-child-]")) continue;
    const row = el.closest("li");
    let kind = name;
    if (row) kind = name.replace(/^(Edit|Remove|Mark done:|Mark given:|Done:|Not yet:|I did it:|Undo, not done yet:|Mute|Approve)\b.*/, "$1 *").replace(/^\w+day \w+ \d+: (.*)/, "day: $1");
    kind = `${el.tagName}:${el.getAttribute("role") ?? ""}:${kind}`;
    seen[kind] = (seen[kind] ?? 0) + 1;
    if (row && seen[kind] > 1) continue;
    out.push({ kind, nth: seen[kind] - 1, name, off: el.disabled || el.getAttribute("aria-disabled") === "true", type: el.type, tag: el.tagName });
  }
  return out;
};
// The same walk, stopping at one control and marking it so it can be pressed.
const MARK = `([kind, nth]) => {
  document.querySelectorAll("[data-press]").forEach((e) => e.removeAttribute("data-press"));
  const layers = [...document.querySelectorAll('[role=dialog][data-state=open],[role=alertdialog][data-state=open],[role=menu][data-state=open]')];
  const root = layers.at(-1) ?? document; let n = 0;
  for (const el of root.querySelectorAll('a[href],button,input,textarea,select,summary,[role=menuitem],[role=switch],[role=checkbox],[role=radio],[role=tab]')) {
    if (!el.checkVisibility?.({ visibilityProperty: true }) || el.closest("[inert],[aria-hidden=true]")) continue;
    const b = el.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue;
    const label = el.getAttribute("aria-label") || (el.labels?.[0]?.innerText) || el.innerText || el.placeholder || el.title || el.dataset.testid || el.tagName;
    const name = label.replace(/\\s+/g, " ").trim().slice(0, 60);
    const card = el.closest("[data-testid^=card-child-]");
    if (card && card !== document.querySelector("[data-testid^=card-child-]")) continue;
    let k = name;
    if (el.closest("li")) k = name.replace(/^(Edit|Remove|Mark done:|Mark given:|Done:|Not yet:|I did it:|Undo, not done yet:|Mute|Approve)\\b.*/, "$1 *").replace(/^\\w+day \\w+ \\d+: (.*)/, "day: $1");
    k = el.tagName + ":" + (el.getAttribute("role") ?? "") + ":" + k;
    if (k === kind && n++ === nth) { el.setAttribute("data-press", "1"); return true; }
  }
  return false;
}`;
const LOOK = () => {
  const layers = [...document.querySelectorAll('[role=dialog][data-state=open],[role=alertdialog][data-state=open],[role=menu][data-state=open]')];
  const top = layers.at(-1);
  return {
    url: location.pathname + location.search + location.hash,
    layers: layers.length,
    top: top ? `${top.getAttribute("role")} "${(top.querySelector("h2,[id^=radix]")?.textContent || top.innerText || "").replace(/\s+/g, " ").slice(0, 50)}"` : "",
    toast: [...document.querySelectorAll("[data-radix-collection-item][data-state=open], li[role=status]")].map((t) => t.innerText.replace(/\s+/g, " ")).join(" / ").slice(0, 120),
    states: [...document.querySelectorAll("[aria-pressed],[aria-checked],[aria-selected],[aria-expanded],details")].map((e) => [e.getAttribute("aria-pressed"), e.getAttribute("aria-checked"), e.getAttribute("aria-selected"), e.getAttribute("aria-expanded"), e.open].join()).join("|"),
    text: document.body.innerText.replace(/\d+ (sec|min)\w* ago/g, ""),
    values: [...document.querySelectorAll("input,textarea,select")].map((i) => (i.type === "password" ? i.type : "") + i.value + i.checked + i.type).join("|"),
    focus: document.activeElement?.matches("input,textarea,select") ? (document.activeElement.getAttribute("aria-label") || document.activeElement.labels?.[0]?.innerText || document.activeElement.placeholder || "box") : "",
    theme: document.documentElement.className, scroll: Math.round(scrollY),
  };
};

const problems = [];
let count = 0;
async function newFamily() { return families(base); }
let set = await newFamily();

async function open(role, path) {
  const client = set.who[role];
  if (client) {
    const me = await client.get("/api/auth/me").catch(() => null);
    const gone = me?.status !== 200 || !(me.data ?? me.body)?.id; // "Log out" was pressed: start with a new family
    if (gone) set = await newFamily();
  }
  const ctx = await browser.newContext({ ...view, timezoneId: "America/Chicago", serviceWorkers: "block", reducedMotion: "reduce", acceptDownloads: true });
  const c = set.who[role];
  if (c) { const [n, v] = c.cookie.split(/=(.*)/s); await ctx.addCookies([{ name: n, value: v, url: base }]); }
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  page.errs = [];
  page.on("pageerror", (e) => page.errs.push(`page error: ${e.message.slice(0, 120)}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|WebSocket|ERR_/.test(m.text())) page.errs.push(`console: ${m.text().slice(0, 120)}`); });
  page.on("response", (r) => { if (r.status() >= 400 && r.url().startsWith(base)) page.errs.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  page.on("popup", (p) => { page.left = p.url(); });
  page.on("filechooser", () => { page.left = "file picker"; });
  // Links and buttons that leave for another site or app are noted, not followed.
  await page.route((u) => !u.href.startsWith(base) && !/^(data|blob):/.test(u.protocol), (r) => { page.left = r.request().url().slice(0, 60); return r.abort(); });
  await page.route("**/api/auth/google*", (r) => { page.left = "Google sign-in"; return r.fulfill({ status: 200, contentType: "text/html", body: "Google" }); });
  await page.goto(base + path);
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(250);
  return page;
}
async function press(page, c) {
  if (!(await page.evaluate(`(${MARK})(${JSON.stringify([c.kind, c.nth])})`))) return "gone";
  const el = page.locator("[data-press]");
  // The page you're on, or the choice that's already picked, rightly does nothing.
  const here = await el.evaluate((e) => ["page", "step"].includes(e.getAttribute("aria-current")) || e.getAttribute("aria-checked") === "true" || e.getAttribute("aria-selected") === "true" || (e.tagName === "A" && new URL(e.href).pathname === location.pathname));
  if (c.tag === "INPUT" && !["checkbox", "radio", "button"].includes(c.type)) {
    const v = { number: "7", date: "2026-12-20", email: "sample@example.com", password: "2468" }[c.type] ?? "Sample text";
    await el.fill(v);
  } else if (c.tag === "TEXTAREA") await el.fill("Sample text");
  else await el.click();
  return here ? "here" : "";
}
const first = (s) => s.split("\n").map((x) => x.trim()).filter(Boolean);
function whatHappened(a, b, page) {
  const did = [];
  if (page.left) did.push(`leaves for ${page.left}`);
  if (a.url !== b.url) did.push(`goes to ${b.url}`);
  if (b.layers > a.layers || (b.layers && a.top !== b.top)) did.push(`opens ${b.top}`);
  if (b.layers < a.layers) did.push("closes it");
  if (b.toast && b.toast !== a.toast) did.push(`says "${b.toast}"`);
  if (a.values !== b.values) did.push("changes a box");
  if (a.theme !== b.theme) did.push("changes the look");
  if (a.states !== b.states && !did.length) did.push("switches");
  if (!did.length && a.text !== b.text) { const old = new Set(first(a.text)); did.push(`shows "${first(b.text).filter((x) => !old.has(x)).join(" / ").slice(0, 90)}"`); }
  if (!did.length && b.focus && a.focus !== b.focus) did.push(`cursor in ${b.focus}`);
  if (!did.length && a.scroll !== b.scroll) did.push("scrolls");
  return did;
}

for (const [role, path] of SCREENS) {
  const queue = [[]];
  while (queue.length) {
    const steps = queue.shift();
    const setup = await open(role, path);
    let ok = true;
    for (const s of steps) { if ((await press(setup, s).catch(() => "gone")) === "gone") { ok = false; break; } await setup.waitForTimeout(450); }
    const controls = ok ? await setup.evaluate(LIST) : [];
    await setup.context().close();
    for (const c of controls) {
      const where = [`${role} ${path}`, [...steps, c].map((s) => s.name).join(" > ")].join(" | ");
      if (c.off) { console.log(`PRESS ${where} | off until there is something to do`); continue; }
      if (LEAVE.test(c.name) && steps.length) { console.log(`PRESS ${where} | left for the walkthrough`); continue; }
      const page = await open(role, path);
      let line = "";
      try {
        for (const s of steps) { await press(page, s); await page.waitForTimeout(450); }
        page.errs.length = 0; page.left = "";
        const a = await page.evaluate(LOOK);
        const r = await press(page, c);
        if (r === "gone") { line = "no longer there"; }
        else {
          await page.waitForTimeout(700);
          await page.waitForLoadState("networkidle", { timeout: 2500 }).catch(() => {});
          const b = await page.evaluate(LOOK).catch(() => ({ ...a, url: page.url() }));
          const did = whatHappened(a, b, page);
          line = did.join(", ") || (r === "here" ? "already here" : "NOTHING HAPPENED");
          if (b.layers > a.layers && steps.length < MAX_DEPTH) queue.push([...steps, c]);
        }
      } catch (e) { line = `COULD NOT PRESS: ${e.message.split("\n").slice(0, 1).join(" ")}`; const why = /intercepts pointer events|outside of the viewport|not stable/.exec(e.message); if (why) line += ` (${why[0]})`; }
      if (page.errs.length) line += ` !! ${[...new Set(page.errs)].join("; ")}`;
      count++;
      if (/NOTHING|COULD NOT|!!/.test(line)) problems.push(`${where} | ${line}`);
      console.log(`PRESS ${where} | ${line}`);
      await page.context().close();
    }
  }
}
await browser.close();
console.log(`\nPressed ${count} controls (${phone ? "phone" : "web"}). To look at: ${problems.length}`);
for (const p of problems) console.log(`LOOK ${p}`);
if (process.env.STRICT !== "false" && problems.some((p) => /page error|COULD NOT|5\d\d \//.test(p))) process.exit(1);

// Opens every main screen and state on phones and on the web. Phones get their own bars at the top and bottom
// (Android with three buttons, Android with the swipe bar, iPhone with the notch) and the keyboard.
// Saves a picture of each and fails when something sits under a bar, runs into the tab bar or leaves a hole.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { families, states as allStates } from "./support/states.mjs";

const base = process.env.BASE_URL || "http://127.0.0.1:5055";
const out = process.env.OUT_DIR || "screens/layout";
mkdirSync(out, { recursive: true });
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;

const SIZES = [
  { name: "android-buttons", width: 412, height: 915, top: 28, bottom: 48, keyboard: 336, scheme: "light" },
  { name: "android-swipe", width: 412, height: 915, top: 52, bottom: 24, keyboard: 336, scheme: "dark" },
  { name: "iphone", width: 393, height: 852, top: 59, bottom: 34, keyboard: 336, scheme: "light" },
  { name: "small-android", width: 360, height: 640, top: 24, bottom: 48, keyboard: 260, scheme: "light" },
  { name: "tablet", width: 768, height: 1024, web: true, scheme: "light" },
  { name: "laptop", width: 1366, height: 768, web: true, scheme: "light" },
  { name: "wide", width: 1920, height: 1080, web: true, scheme: "dark" },
].map((s) => ({ top: 0, bottom: 0, ...s })).filter((s) => !process.env.SIZES || process.env.SIZES.split(",").includes(s.name));

/** Draws the phone's bars over the page, only for the picture. */
const drawBars = ({ name, top, bottom, dark, keyboard }) => {
  const host = document.createElement("div");
  host.id = "test-bars";
  host.setAttribute("style", "position:fixed;inset:0;z-index:2147483647;pointer-events:none");
  const ink = dark ? "#fff" : "#111";
  const row = `position:absolute;left:0;right:0;display:flex;align-items:center;color:${ink};font:600 14px sans-serif`;
  const buttons = `<div style="${row};bottom:0;height:${bottom}px;justify-content:space-around"><span>|||</span><span style="width:16px;height:16px;border:2px solid;border-radius:5px"></span><span>&lt;</span></div>`;
  const pill = `<div style="${row};bottom:${name === "iphone" ? 8 : 9}px;justify-content:center"><span style="width:${name === "iphone" ? 139 : 108}px;height:5px;border-radius:3px;background:${ink}"></span></div>`;
  host.attachShadow({ mode: "open" }).innerHTML =
    `<div style="${row};top:0;height:${top}px;justify-content:space-between;padding:0 24px;box-sizing:border-box"><span>9:41</span><span>▲ ▮ 87%</span></div>` +
    (name === "iphone" ? `<div style="position:absolute;top:11px;left:50%;margin-left:-63px;width:126px;height:37px;border-radius:20px;background:#000"></div>` : "") +
    (keyboard ? "" : name.endsWith("buttons") || name.startsWith("small") ? buttons : pill);
  document.documentElement.append(host);
};

/** What a person would notice: things under the phone's bars, cut off by the tab bar, or holes around it. */
const measure = ({ top, bottom, atTop, atEnd }) => {
  const H = window.innerHeight, W = window.innerWidth, bad = [];
  const say = (el) => (el.getAttribute?.("aria-label") || el.textContent || el.tagName).trim().slice(0, 40);
  const seen = (el) => { const s = getComputedStyle(el); return s.visibility !== "hidden" && s.opacity !== "0" && (el.checkVisibility?.({ contentVisibilityAuto: true }) ?? true) && !el.closest("details:not([open]) > :not(summary)") && !el.closest(".sr-only,[aria-hidden=true],#test-bars"); };
  const boxes = (root) => [...root.querySelectorAll("h1,h2,h3,p,a,button,input,label,svg,img,canvas,li,span")].filter((el) => seen(el) && !el.querySelector("h1,h2,h3,p,a,button,input"))
    .map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width > 1 && r.height > 1);
  const dialog = document.querySelector("[role=dialog][data-state=open],[role=alertdialog][data-state=open]");
  const menu = document.querySelector("[role=menu][data-state=open]");
  const floating = [dialog, menu, document.querySelector("[data-testid=card-page-tip]"), document.querySelector("li[role=status][data-state=open]")].filter(Boolean);
  for (const f of floating) {
    const r = f.getBoundingClientRect();
    if (r.top < top) bad.push(`"${say(f)}" starts ${Math.round(top - r.top)}px under the top bar`);
    if (r.bottom > H - bottom) bad.push(`"${say(f)}" runs ${Math.round(r.bottom - (H - bottom))}px under the bottom bar`);
    if (r.left < 0 || r.right > W) bad.push(`"${say(f)}" runs off the side`);
  }
  const header = document.querySelector("header");
  if (!dialog && !menu) {
    for (const { el, r } of boxes(header || document.body)) if (top && (header || (atTop && window.scrollY === 0)) && r.top < top - 1 && r.bottom > 0) { bad.push(`"${say(el)}" is under the top bar`); break; }
  }
  const nav = [...document.querySelectorAll("nav")].find((n) => getComputedStyle(n).position === "fixed" && n.offsetHeight);
  const info = {};
  if (nav) {
    const n = nav.getBoundingClientRect();
    const low = Math.max(...boxes(nav).map(({ r }) => r.bottom));
    info.tabs = Math.round(n.height); info.underTabs = Math.round(H - bottom - low);
    if (low > H - bottom + 0.5) bad.push(`the tab bar's words are ${Math.round(low - (H - bottom))}px under the bottom bar`);
    if (!dialog && !menu && H - bottom - low > 14) bad.push(`${Math.round(H - bottom - low)}px of empty space under the tab bar's words`);
    const main = document.querySelector("main");
    if (main && atEnd && !dialog && !menu) {
      const last = Math.max(...boxes(main).map(({ r }) => r.bottom), ...[...main.querySelectorAll(".surface")].map((s) => s.getBoundingClientRect().bottom));
      info.gapAboveTabs = Math.round(n.top - last);
      if (last > n.top - 8) bad.push(`the end of the page is ${Math.round(last - n.top + 8)}px too low, behind the tab bar`);
      if (document.documentElement.scrollHeight > H + 1 && n.top - last > 48) bad.push(`${Math.round(n.top - last)}px of empty space above the tab bar at the end of the page`);
    }
    const spin = document.querySelector("[data-testid=button-spin-mobile]");
    if (spin && atTop && !dialog) {
      info.spinToTabs = Math.round(n.top - spin.getBoundingClientRect().bottom);
      if (info.spinToTabs < 0) bad.push("the Spin button is behind the tab bar");
    }
  } else if (atEnd && bottom && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2 && !dialog && !menu) {
    const last = Math.max(...boxes(document.body).map(({ r }) => r.bottom));
    if (last > H - bottom) bad.push(`the end of the page is ${Math.round(last - (H - bottom))}px under the bottom bar`);
  }
  if (document.documentElement.scrollWidth > W) bad.push("the page scrolls sideways");
  return { bad, info };
};

const browser = await chromium.launch({ channel: "chrome" });
let problems = 0;
async function walk(phone) {
  const setup = await families(base);
  const states = allStates(setup).filter(([n]) => !only || only.test(n));
  for (const [name, user, path, act, opt = {}] of states) {
    await opt.before?.();
    const ctx = await browser.newContext({ viewport: { width: phone.width, height: phone.height }, colorScheme: phone.scheme, deviceScaleFactor: phone.web ? 1 : 2, isMobile: !phone.web, hasTouch: !phone.web, reducedMotion: "reduce", timezoneId: "America/Chicago", permissions: ["clipboard-read", "clipboard-write"] });
    const c = setup.who[user];
    if (c) { const [n, v] = c.cookie.split(/=(.*)/s); await ctx.addCookies([{ name: n, value: v, url: base }]); }
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    const bars = (bottom) => cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: phone.top, topMax: phone.top, bottom, bottomMax: phone.bottom } });
    if (!phone.web) await bars(phone.bottom);
    let line = "";
    const shoot = async (part, bottom, atTop, atEnd) => {
      const { bad, info } = await page.evaluate(measure, { top: phone.top, bottom, atTop, atEnd });
      problems += bad.length;
      line += `  ${part} ${JSON.stringify(info)}${bad.map((b) => `\n    PROBLEM: ${b}`).join("")}`;
      if (!phone.web) await page.evaluate(drawBars, { ...phone, dark: phone.scheme === "dark", keyboard: opt.keyboard });
      await page.screenshot({ path: `${out}/${phone.name}-${name}-${part}.png` });
      if (process.env.SMALL_DIR) await page.screenshot({ path: `${process.env.SMALL_DIR}/${phone.name}-${name}-${part}.jpg`, type: "jpeg", quality: 45, scale: "css" });
      await page.evaluate(() => document.getElementById("test-bars")?.remove());
    };
    try {
      await page.goto(base + path, { waitUntil: "load" });
      await page.waitForTimeout(900);
      if (act) { await act(page); await page.waitForTimeout(450); }
      if (opt.keyboard && !phone.web) {
        // The apps make the page shorter while the keyboard is open, and the keyboard covers the bottom bar.
        await page.setViewportSize({ width: phone.width, height: phone.height - phone.keyboard });
        await bars(0);
        await page.waitForTimeout(400);
        await page.evaluate(() => document.activeElement?.scrollIntoView({ block: "nearest" }));
        await shoot("keyboard", 0, false, false);
        const hidden = await page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e !== document.activeElement && !document.activeElement.contains(e); });
        if (hidden) { problems++; line += "\n    PROBLEM: the box being typed in is covered"; }
      } else {
        const long = await page.evaluate(() => !document.querySelector("[role=dialog][data-state=open],[role=alertdialog][data-state=open],[role=menu][data-state=open]") && document.documentElement.scrollHeight > innerHeight + 1);
        await shoot("top", phone.bottom, true, !long);
        if (long) { await page.evaluate(() => scrollTo(0, 1e6)); await page.waitForTimeout(250); await shoot("end", phone.bottom, false, true); }
      }
    } catch (e) { problems++; line += `\n    PROBLEM: ${String(e).split("\n")[0].slice(0, 200)}`; }
    console.log(`${phone.name}/${name}${line}`);
    if (opt.undo) await page.getByRole("button", { name: "Undo" }).click({ timeout: 5000 }).catch(() => {});
    if (opt.undo) await page.waitForTimeout(500);
    await opt.after?.();
    await ctx.close();
  }
}
// Three sizes at a time, each with its own made-up family.
const queue = [...SIZES];
await Promise.all([1, 2, 3].map(async () => { while (queue.length) await walk(queue.shift()); }));
await browser.close();
console.log(`Phone layout problems: ${problems}`);
if (process.env.STRICT !== "false" && problems) process.exit(1);

// Opens the real KidSpin Android app on a running emulator (or a phone on a cable), against the test
// server, and takes pictures with the phone's own clock, keyboard and buttons in them.
// It also checks what the phone's Back button does. Needs: the debug app installed, adb, a made-up family.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { _android } from "playwright-core";
import { families, states } from "./support/states.mjs";

const base = process.env.BASE_URL || "http://127.0.0.1:5055";
const PKG = "com.northernlogic.kidspin";
const out = process.env.SMALL_DIR || "small";
mkdirSync(out, { recursive: true });
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 64e6 });
const sh = (cmd) => adb("shell", cmd).toString().trim();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const set = await families(base);
sh("settings put secure show_ime_with_hard_keyboard 1");
for (const k of ["window_animation_scale", "transition_animation_scale", "animator_duration_scale"]) sh(`settings put global ${k} 0`);
if (process.env.NIGHT) sh("cmd uimode night yes");
adb("reverse", "tcp:5055", "tcp:5055");
console.log("WebView:", sh("dumpsys package com.google.android.webview | grep versionName | head -1") || sh("dumpsys webviewupdate | grep -m1 'Current WebView'"));

const [device] = await _android.devices();
device.setDefaultTimeout(60_000);
let page, who = "";
/** Opens the app fresh and takes hold of its page. */
let pageTop = 0;
async function start() {
  sh(`am force-stop ${PKG}`);
  await wait(1500);
  sh(`am start -W -n ${PKG}/.MainActivity`);
  await wait(4000);
  page = await (await device.webView({ pkg: PKG })).page();
  page.setDefaultTimeout(10_000);
  await page.emulateMedia({ colorScheme: null }); // the test tool forces light otherwise
  who = "";
}
async function signIn(role) {
  if (role === who) return;
  await page.goto(`${base}/login`);
  await page.evaluate(async (l) => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    if (l) { const r = await fetch(l[0], { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(l[1]) }); if (!r.ok) throw new Error(`sign in ${r.status} ${await r.text()}`); }
  }, set.login[role] ?? null);
  who = role;
}
const hung = () => { const s = sh("dumpsys activity lastanr | head -25"); if (/ANR in|Reason/.test(s)) console.log("LAST ANR", s.slice(0, 1500)); };
const shot = (name) => writeFileSync(`${out}/${name}.png`, adb("exec-out", "screencap", "-p"));
const size = () => page.evaluate(() => { const s = getComputedStyle(document.documentElement); return { inner: [innerWidth, innerHeight], top: s.getPropertyValue("--bar-top"), bottom: s.getPropertyValue("--bar-bottom") }; });

const PICK = (process.env.ONLY || "login,login-typing,kid-signin,signup-parent,get-started,guide-wheels,home,home-account-menu,home-kid-menu,home-give-bad,home-add-kid-typing,todos,todos-removed,spin-picked,spin-result,spin-result-typing,setup,setup-wheel-typing,recap,kid-home,kid-spin,kid-spin-bad,kid-todos,kid-ask-bonus-typing").split(",");
const all = states(set).filter(([n]) => PICK.includes(n));
let failed = 0;
for (const nav of ["threebutton", "gestural"]) {
  sh(`cmd overlay enable com.android.internal.systemui.navbar.${nav}`);
  await wait(4000);
  await start();
  console.log(nav, JSON.stringify(await size()));
  const list = nav === "gestural" ? all.filter(([n]) => ["login", "home", "home-kid-menu", "spin-picked", "todos", "kid-home", "home-add-kid-typing"].includes(n)) : all;
  for (const [name, role, path, act, opts = {}] of list) {
    try {
      await signIn(role);
      if (opts.before) await opts.before();
      await page.goto(base + path);
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForFunction(() => !document.querySelector(".animate-pulse"), null, { timeout: 20_000 }).catch(() => {});
      if (act) await act(page);
      if (opts.keyboard) {
        // A real tap, so the phone's own keyboard comes up. It waits until the page has stopped moving, or the tap lands beside the box.
        await wait(800);
        // The first screen after the app opens can still be loading, and then the box is picked again.
        if (!(await page.evaluate(() => document.activeElement.matches("input,textarea")))) { console.log(`  the box lost its focus on ${name}`); await act(page); }
        const at = () => page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return [(r.left + r.width / 2) * devicePixelRatio, (r.top + r.height / 2) * devicePixelRatio]; });
        // Android 16 puts the page below the status bar and Android 17 puts it behind, so the first tap also measures where the page starts.
        // A tap that lands beside the box is written down and tried once more.
        for (let go = 0; go < 2; go++) {
          let b = await at();
          for (let i = 0, still = 0; i < 25 && still < 4; i++) { await wait(200); const n = await at(); still = Math.abs(n[1] - b[1]) < 1 ? still + 1 : 0; b = n; }
          const before = await page.evaluate(() => { window.tapY = null; addEventListener("pointerdown", (e) => { window.tapY = e.clientY * devicePixelRatio; }, { capture: true, once: true }); return [Math.round(scrollY), innerHeight]; });
          const y = Math.round(b[1] + pageTop);
          sh(`input tap ${Math.round(b[0])} ${y}`);
          await wait(1200);
          const hit = await page.evaluate(() => window.tapY);
          if (hit !== null && Math.abs(y - hit - pageTop) > 2) { pageTop = y - hit; console.log(`  the page starts ${Math.round(pageTop)} px down the screen`); }
          if (await page.evaluate(() => document.activeElement.matches("input,textarea"))) break;
          console.log(`  the tap on ${name} landed beside the box: page was ${before}, is ${await page.evaluate(() => [Math.round(scrollY), innerHeight])}, tapped at ${b.map((n) => Math.round(n / 2.625))}`);
          if (go === 0) { await act(page); await wait(800); }
        }
        await wait(1500);
      }
      await wait(900);
      if (opts.keyboard) {
        // The keyboard can be slow on a simulated phone, so this gives it a while before calling it a fault.
        const seen = () => page.evaluate(() => {
          const r = document.activeElement.getBoundingClientRect(), v = window.visualViewport;
          return { ok: document.activeElement.matches("input,textarea") && r.top >= v.offsetTop && r.bottom <= v.offsetTop + v.height, box: [Math.round(r.top), Math.round(r.bottom)], view: [Math.round(v.offsetTop), Math.round(v.height)], page: innerHeight, scrolled: [Math.round(scrollY), document.documentElement.scrollHeight] };
        });
        const up = () => /mInputShown=true/.test(sh("dumpsys input_method | grep mInputShown || true"));
        let s = await seen(), tries = 0;
        for (; tries < 20 && !(s.ok && up() && s.view[1] < 800); tries++) { await wait(500); s = await seen(); }
        console.log(`  keyboard ${name}: ${JSON.stringify(s)} after ${tries} looks, up: ${up()}`);
        assert.ok(s.ok, "the box being typed in is behind the keyboard");
      }
      shot(`${nav}-${name}`);
      if (opts.after) await opts.after();
    } catch (e) { failed++; shot(`${nav}-${name}-failed`); console.log(`not ok - ${nav} ${name}: ${e.message.split("\n")[0]}`); }
    if (opts.keyboard) { sh("input keyevent 111"); await wait(400); }
  }
}

const back = async () => { sh("input keyevent 4"); await wait(1200); };
const CHECKS = {
  "Back closes a pop-up and stays on the screen": async () => {
    await signIn("parent");
    await page.goto(`${base}/todos`);
    await page.goto(`${base}/`);
    await page.getByTestId(`button-assign-bad-${set.robin.id}`).click();
    await page.getByRole("dialog").waitFor();
    await back();
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.equal(new URL(page.url()).pathname, "/");
  },
  "Back closes a menu": async () => {
    await page.getByTestId("button-user-menu").click();
    await page.getByRole("menu").waitFor();
    await back();
    assert.equal(await page.getByRole("menu").count(), 0);
    assert.equal(new URL(page.url()).pathname, "/");
  },
  "Back goes to the screen before": async () => {
    await page.goto(`${base}/`);
    await page.locator('nav a[href="/todos"]:visible').first().click();
    await page.waitForURL("**/todos");
    await back();
    assert.equal(new URL(page.url()).pathname, "/");
  },
  "Back on Home leaves the app, and it comes back where it was": async () => {
    await page.goto(`${base}/`);
    await page.getByTestId("button-user-menu").waitFor();
    await wait(1500); // the app starts listening for Back a moment after it opens
    await back();
    await wait(1500);
    assert.ok(!sh("dumpsys window | grep mCurrentFocus").includes(PKG));
    sh(`am start -n ${PKG}/.MainActivity`);
    await wait(1500);
    assert.equal(new URL(page.url()).pathname, "/");
  },
  "turning the phone sideways keeps the page usable": async () => {
    sh("settings put system accelerometer_rotation 0"); sh("settings put system user_rotation 1"); await wait(2500);
    shot("sideways-home");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    sh("settings put system user_rotation 0"); await wait(1500);
    assert.ok(wide);
  },
  "big text in the phone's settings still fits": async () => {
    sh("settings put system font_scale 1.3"); await wait(2500);
    await start(); await signIn("parent");
    await page.goto(`${base}/`); await wait(1500);
    shot("big-text-home");
    const ok = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    sh("settings put system font_scale 1.0");
    assert.ok(ok);
  },
};
hung();
for (const [name, run] of Object.entries(CHECKS)) {
  try { await run(); console.log(`ok - ${name}`); } catch (e) { failed++; try { shot(`failed-${name.replace(/\W+/g, "-").slice(0, 40)}`); } catch { /* no picture */ } console.log(`not ok - ${name}\n    ${e.message.split("\n").slice(0, 4).join("\n    ")}`); }
}
await device.close();
process.exit(failed ? 1 : 0);

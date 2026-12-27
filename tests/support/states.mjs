// Every main screen and the states a family sees on it (menus, pop-ups, messages, the keyboard),
// shared by the layout check (tests/layout.mjs) and the Android app check (tests/android.mjs).
import { demoFamily } from "./demo.mjs";
import { makeFamily, PARENT_PASSWORD } from "./client.mjs";

export async function families(base) {
  const fam = await demoFamily(base);
  const fresh = await makeFamily(base, { username: "pat" + Math.random().toString(36).slice(2, 7), kids: [] });
  const quiet = await makeFamily(base, { username: "pat" + Math.random().toString(36).slice(2, 7), kids: ["Jamie"] });
  await quiet.parent.ok("POST", "/api/auth/onboarding", { done: true });
  // Long names and long prizes, to catch anything that gets cut off or pushed out.
  const long = await makeFamily(base, { username: "pat" + Math.random().toString(36).slice(2, 7), kids: ["Maximiliana Josephine", "Christopher-James", "Bo", "Ana"] });
  await long.parent.ok("POST", "/api/auth/onboarding", { done: true });
  for (const text of ["Stay up one whole hour later on a Friday night", "Choose what everybody has for dinner"]) await long.parent.ok("POST", "/api/consequences", { text, type: "good" });
  await long.parent.ok("POST", "/api/family-goal", { days: 30, prize: "A long weekend at the water park with the cousins from out of town" });
  // A family that reached its goal, and whose kid has a spin to use.
  const won = await makeFamily(base, { username: "pat" + Math.random().toString(36).slice(2, 7), kids: ["Riley", "Casey"] });
  await won.parent.ok("POST", "/api/auth/onboarding", { done: true });
  await won.parent.ok("POST", "/api/family-goal", { days: 3, prize: "Pizza and a movie night", streakStart: new Date(Date.now() - 5 * 864e5).toISOString() });
  const [robin, sam, alex] = fam.kids;
  const who = { out: null, parent: fam.parent, robin: robin.client, sam: sam.client, alex: alex.client, fresh: fresh.parent, quiet: quiet.parent, jamie: quiet.kids[0].client, long: long.parent, max: long.kids[0].client, won: won.parent, riley: won.kids[0].client };
  for (const c of Object.values(who)) if (c) await c.ok("POST", "/api/auth/tips-seen", { off: true });
  // The same people, for signing in on a phone where a test can't hand over the cookie.
  const grownUp = (f) => ["/api/auth/login", { username: f.username, password: PARENT_PASSWORD }];
  const kid = (f, i) => ["/api/auth/kid-login", { code: f.me.joinCode, childProfileId: f.kids[i].id, pin: f.pin }];
  const login = { parent: grownUp(fam), robin: kid(fam, 0), sam: kid(fam, 1), alex: kid(fam, 2), fresh: grownUp(fresh), quiet: grownUp(quiet), jamie: kid(quiet, 0), long: grownUp(long), max: kid(long, 0), won: grownUp(won), riley: kid(won, 0) };
  return { fam, who, login, code: fam.me.joinCode, robin, sam, alex, won, quiet };
}

/** [name, who is signed in, path, what to do there, options]. `keyboard`: the keyboard is open at the end. */
export function states({ fam, code, robin, alex, won, quiet }) {
  const id = (t) => (p) => p.getByTestId(t).first().click();
  const kidMenu = async (p) => { await p.getByTestId(`button-kid-menu-${robin.id}`).click(); await p.getByRole("menu").waitFor(); };
  const kidMenuItem = (name) => async (p) => { await kidMenu(p); await p.getByRole("menuitem", { name }).click(); await p.getByRole("dialog").or(p.getByRole("alertdialog")).first().waitFor(); };
  const kidButton = (b) => async (p) => { await p.getByTestId(`${b}-${robin.id}`).click(); await p.getByRole("dialog").waitFor(); };
  const signUp = (p) => p.getByRole("tab", { name: "Sign up" }).or(p.getByRole("button", { name: "Sign up" })).first().click();
  const tipsOn = (c) => () => c.ok("POST", "/api/auth/tips-seen", { reset: true });
  const tipsOff = (c) => () => c.ok("POST", "/api/auth/tips-seen", { off: true });
  const P = fam.parent;
  const step = (n) => async (p) => { for (let i = 0; i < n; i++) await id("button-guide-next")(p); };
  // Every request fails, the way it does with no signal.
  const noSignal = async (p) => { await p.route("**/api/**", (r) => (/auth\/me|config|providers/.test(r.request().url()) ? r.continue() : r.abort())); await p.reload(); await p.waitForTimeout(6000); };
  // The server's answer, changed a little, for screens that need Google or an older account.
  const answer = (glob, change) => async (p) => { await p.route(glob, async (r) => { const got = change.length ? await (await r.fetch()).json() : null; await r.fulfill({ json: change(got) }); }); await p.reload(); await p.waitForTimeout(1200); };
  const dialog = (go) => async (p) => { await go(p); await p.getByRole("dialog").or(p.getByRole("alertdialog")).first().waitFor(); };
  const riley = won.kids[0], jamie = quiet.kids[0];
  const oldMonth = () => { const d = new Date(); d.setMonth(d.getMonth() - 3, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
  const slow = async (p) => { await p.route("**/api/**", (r) => (/auth\/me/.test(r.request().url()) ? r.continue() : new Promise(() => {}))); await p.reload({ waitUntil: "commit" }); await p.waitForTimeout(1800); };
  return [
    ["login", "out", "/login"],
    ["login-typing", "out", "/login", (p) => p.getByLabel(/^(Password|Password or PIN)/).first().click(), { keyboard: true }],
    ["login-wrong", "out", "/login", async (p) => { await p.getByLabel(/username|email/i).first().fill("nobody-here"); await p.getByLabel(/^Password/).first().fill("not-the-password"); await p.getByTestId("button-login").click(); await p.getByTestId("text-auth-error").waitFor(); }],
    ["kid-signin", "out", "/login", async (p) => { await p.getByTestId("role-child").click(); await p.getByTestId("input-kid-family-code").fill(code); await p.getByTestId(`kid-signin-${robin.id}`).click(); }],
    ["signup-parent", "out", "/login", signUp],
    ["signup-kid", "out", "/login", async (p) => { await signUp(p); await p.getByTestId("role-child").click(); await p.getByTestId("input-parent-code").fill(code); await p.getByText("Found").waitFor().catch(() => {}); }],
    ["forgot", "out", "/forgot"],
    ["reset-old-link", "out", "/reset"],
    ["privacy", "out", "/privacy"],
    ["terms", "out", "/terms"],
    ["not-found", "parent", "/nothing-here"],

    ["get-started", "fresh", "/get-started"],
    ["guide-kids", "fresh", "/get-started", step(1)],
    ["guide-goal", "fresh", "/get-started", step(2)],
    ["guide-wheels", "fresh", "/get-started", step(3)],
    ["guide-invite", "fresh", "/get-started", step(4)],
    ["home-no-kids", "fresh", "/"],
    ["home", "parent", "/"],
    ["home-tip", "parent", "/", null, { before: tipsOn(P), after: tipsOff(P) }],
    ["home-account-menu", "parent", "/", async (p) => { await id("button-user-menu")(p); await p.getByRole("menu").waitFor(); }],
    ["home-kid-menu", "parent", "/", kidMenu],
    ["home-invite", "parent", "/", async (p) => { await id("button-user-menu")(p); await id("button-invite-menu")(p); await p.getByRole("dialog").waitFor(); }],
    ["home-add-kid-typing", "parent", "/", async (p) => { await id("button-add-child")(p); await p.getByTestId("input-child-name").click(); }, { keyboard: true }],
    ["home-edit-counts", "parent", "/", kidButton("button-edit-spins")],
    ["home-give-bad", "parent", "/", kidButton("button-assign-bad")],
    ["home-remove", "parent", "/", kidMenuItem("Remove")],
    ["home-message", "parent", "/", async (p) => { await id("button-user-menu")(p); await p.getByRole("menuitem", { name: /Kid code/ }).click(); await p.waitForTimeout(400); }],
    ["home-quiet", "quiet", "/"],
    ["home-all-asks", "parent", "/", id("button-approvals-all")],
    ["home-theme-menu", "parent", "/", (p) => p.locator("[data-testid=button-theme-menu]:visible").click({ timeout: 2000 }).catch(() => {})],
    ["home-pin", "parent", "/", kidMenuItem("Reset PIN or password")],
    ["home-long", "long", "/"],
    ["home-loading", "parent", "/", slow],
    ["home-no-signal", "parent", "/", noSignal],
    ["spin-long", "long", "/spin"],
    ["setup-long", "long", "/setup#setup-family"],
    ["todos-no-signal", "parent", "/todos", noSignal],
    ["todos-removed", "parent", "/todos", async (p) => { await p.getByRole("button", { name: /^Remove / }).first().click(); await p.getByRole("button", { name: "Undo" }).waitFor(); }, { undo: true }],
    ["spin", "parent", "/spin"],
    ["spin-picked", "parent", `/spin?child=${robin.id}`],
    ["spin-bad", "parent", `/spin?type=bad&child=${robin.id}`],
    ["spin-result", "parent", `/spin?type=bad&child=${robin.id}`, async (p) => { await p.locator("[data-testid=button-spin]:visible,[data-testid=button-spin-mobile]:visible,[data-testid=button-spin-inline]:visible").first().click(); await p.getByTestId("text-spin-result").waitFor({ timeout: 20_000 }); }],
    ["spin-result-typing", "parent", `/spin?type=bad&child=${robin.id}`, async (p) => { await p.locator("[data-testid=button-spin]:visible,[data-testid=button-spin-mobile]:visible,[data-testid=button-spin-inline]:visible").first().click(); await p.getByTestId("input-keep-reason").click({ timeout: 20_000 }); }, { keyboard: true }],
    ["todos", "parent", "/todos"],
    ["todos-empty", "quiet", "/todos"],
    ["setup", "parent", "/setup"],
    ["setup-rules", "parent", "/setup#setup-rules"],
    ["setup-family", "parent", "/setup#setup-family"],
    ["setup-account", "parent", "/setup#setup-account"],
    ["setup-wheel-typing", "parent", "/setup", async (p) => { await p.waitForLoadState("networkidle"); await p.getByTestId("input-new-consequence").click(); }, { keyboard: true }],
    ["recap", "parent", "/recap"],

    ["kid-home", "robin", "/"],
    ["kid-home-tip", "robin", "/", null, { before: tipsOn(robin.client), after: tipsOff(robin.client) }],
    ["kid-home-menu", "robin", "/", async (p) => { await id("button-user-menu")(p); await p.getByRole("menu").waitFor(); }],
    ["kid-photo", "robin", "/", id("button-my-photo")],
    ["kid-notifications", "robin", "/", async (p) => { await id("button-user-menu")(p); await id("button-notifications-menu")(p); await p.getByTestId("dialog-notifications").waitFor(); }],
    ["kid-ask-bonus-typing", "robin", "/", async (p) => { await id("button-ask-bonus")(p); await p.getByTestId("input-ask-reason").click(); }, { keyboard: true }],
    ["kid-home-quiet", "jamie", "/"],
    ["kid-spin", "robin", "/spin"],
    ["kid-spin-none", "jamie", "/spin"],
    ["kid-spin-waiting", "sam", "/spin"],
    ["kid-spin-bad", "alex", "/spin?type=bad"],
    ["kid-spin-bad-result", "alex", "/spin?type=bad", async (p) => { await p.locator("[data-testid=button-spin]:visible,[data-testid=button-spin-mobile]:visible,[data-testid=button-spin-inline]:visible").first().click(); await p.getByTestId("text-spin-result").waitFor({ timeout: 20_000 }); }, { after: () => P.ok("POST", `/api/children/${alex.id}/assign-spin`, { type: "bad", reason: "Skipped homework" }) }],
    ["kid-home-long", "max", "/"],
    ["kid-todos", "robin", "/todos"],
    ["kid-todos-empty", "jamie", "/todos"],
    ["kid-todos-sent-back", "sam", "/todos"],
    ["kid-home-sent-back", "sam", "/"],
    ["kid-did-it", "robin", "/todos", async (p) => { await p.getByRole("button", { name: "I did it: Wipe the table" }).click(); await p.getByText("We asked your parent").first().waitFor(); }, { after: async () => { const c = robin.client; const x = (await c.ok("GET", "/api/pending")).find((i) => i.text === "Wipe the table"); if (x.kidDoneAt) await c.ok("POST", `/api/pending/${x.id}/did-it/undo`); } }],
    ["kid-recap", "robin", "/recap"],

    ["consent", "parent", "/", answer("**/api/auth/me", (me) => ({ ...me, consentNeeded: true }))],
    ["welcome-google", "out", "/welcome", answer("**/api/auth/google/pending", () => ({ name: "Pat", email: null, suggestedUsername: "pat" }))],
    ["welcome-expired", "out", "/welcome"],
    ["signup-join", "out", "/login?family=ABCD1234"],
    ["home-edit-kid", "parent", "/", dialog(id(`button-kid-photo-${robin.id}`))],
    ["home-bonus", "parent", "/", dialog(id(`button-bonus-${robin.id}`))],
    ["home-start-over", "parent", "/", kidMenuItem("Bad day: start count over")],
    ["home-undo-day", "parent", "/", dialog(async (p) => { await p.getByTestId(`card-child-${robin.id}`).getByRole("button", { name: /Remove it/ }).first().click(); })],
    ["home-new-code", "parent", "/setup#setup-family", dialog(id("button-new-code"))],
    ["home-share", "parent", "/setup#setup-family", dialog(id("button-share-kid"))],
    ["home-goal-won", "won", "/"],
    ["kid-home-goal-won", "riley", "/"],
    ["spin-no-kid", "won", "/spin"],
    ["spin-give-bonus", "won", `/spin?child=${riley.id}`, dialog(id("button-spin-give-bonus"))],
    ["spin-bigbad", "parent", `/spin?type=fighting&child=${robin.id}`],
    ["todos-kid", "parent", `/todos?child=${robin.id}`],
    ["todos-clear", "parent", "/todos", dialog((p) => p.getByRole("button", { name: "Clear all" }).click())],
    ["setup-edit-item", "parent", "/setup", async (p) => { await p.getByRole("button", { name: /^Edit / }).first().click(); await p.waitForTimeout(200); }],
    ["setup-bigbad", "parent", "/setup", id("tab-wheel-fighting")],
    ["setup-goal-change", "parent", "/setup#setup-rules", async (p) => { await id("button-edit-family-goal")(p); await p.getByTestId("card-family-goal").evaluate((e) => e.scrollIntoView({ block: "center" })); }],
    ["setup-delete", "parent", "/setup#setup-account", dialog(id("button-delete-account"))],
    ["guide-unbalanced", "quiet", "/get-started?step=4", dialog(async (p) => { await p.getByTestId("input-new-consequence").fill("Dance party"); await id("button-add-consequence")(p); await p.waitForTimeout(600); await id("button-guide-next")(p); await p.waitForTimeout(500); await id("button-guide-next")(p); }), { after: async () => { const all = await quiet.parent.ok("GET", "/api/consequences"); for (const c of all.filter((x) => x.text === "Dance party")) await quiet.parent.ok("DELETE", `/api/consequences/${c.id}`); } }],
    ["recap-empty", "quiet", `/recap?month=${oldMonth()}`],
    ["kid-spin-result", "jamie", "/spin", async (p) => { await p.locator("[data-testid=button-spin]:visible,[data-testid=button-spin-mobile]:visible,[data-testid=button-spin-inline]:visible").first().click(); await p.getByTestId("card-locked-spin").or(p.getByTestId("text-spin-result")).first().waitFor({ timeout: 20_000 }); await p.waitForTimeout(800); }, { before: () => quiet.parent.ok("POST", `/api/children/${jamie.id}/bonus-spin`, {}) }],
    ["kid-spin-locked", "jamie", "/spin"],
    ["kid-trade", "robin", "/todos", async (p) => { if (await p.getByTestId("button-trade").count()) { await id("button-trade")(p); await p.getByTestId("dialog-trade").waitFor(); } }],
    ["kid-invite", "out", `/login?kid=${won.me.joinCode}`],
  ];
}
export { PARENT_PASSWORD };

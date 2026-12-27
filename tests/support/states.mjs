// Every main screen and the states a family sees on it (menus, pop-ups, messages, the keyboard),
// shared by the layout check (tests/layout.mjs) and the Android app check (tests/android.mjs).
import { demoFamily } from "./demo.mjs";
import { makeFamily, PARENT_PASSWORD } from "./client.mjs";

export async function families(base) {
  const fam = await demoFamily(base);
  const fresh = await makeFamily(base, { kids: [] });
  const quiet = await makeFamily(base, { kids: ["Jamie"] });
  await quiet.parent.ok("POST", "/api/auth/onboarding", { done: true });
  // Long names and long prizes, to catch anything that gets cut off or pushed out.
  const long = await makeFamily(base, { kids: ["Maximiliana Josephine", "Christopher-James", "Bo", "Ana"] });
  await long.parent.ok("POST", "/api/auth/onboarding", { done: true });
  for (const text of ["Stay up one whole hour later on a Friday night", "Choose what everybody has for dinner"]) await long.parent.ok("POST", "/api/consequences", { text, type: "good" });
  await long.parent.ok("POST", "/api/family-goal", { days: 30, prize: "A long weekend at the water park with the cousins from out of town" });
  const [robin, sam, alex] = fam.kids;
  const who = { out: null, parent: fam.parent, robin: robin.client, sam: sam.client, alex: alex.client, fresh: fresh.parent, quiet: quiet.parent, jamie: quiet.kids[0].client, long: long.parent, max: long.kids[0].client };
  for (const c of Object.values(who)) if (c) await c.ok("POST", "/api/auth/tips-seen", { off: true });
  // The same people, for signing in on a phone where a test can't hand over the cookie.
  const grownUp = (f) => ["/api/auth/login", { username: f.username, password: PARENT_PASSWORD }];
  const kid = (f, i) => ["/api/auth/kid-login", { code: f.me.joinCode, childProfileId: f.kids[i].id, pin: f.pin }];
  const login = { parent: grownUp(fam), robin: kid(fam, 0), sam: kid(fam, 1), alex: kid(fam, 2), fresh: grownUp(fresh), quiet: grownUp(quiet), jamie: kid(quiet, 0), long: grownUp(long), max: kid(long, 0) };
  return { fam, who, login, code: fam.me.joinCode, robin, sam, alex };
}

/** [name, who is signed in, path, what to do there, options]. `keyboard`: the keyboard is open at the end. */
export function states({ fam, code, robin, alex }) {
  const id = (t) => (p) => p.getByTestId(t).first().click();
  const kidMenu = async (p) => { await p.getByTestId(`button-kid-menu-${robin.id}`).click(); await p.getByRole("menu").waitFor(); };
  const kidMenuItem = (name) => async (p) => { await kidMenu(p); await p.getByRole("menuitem", { name }).click(); await p.getByRole("dialog").or(p.getByRole("alertdialog")).first().waitFor(); };
  const signUp = (p) => p.getByRole("tab", { name: "Sign up" }).or(p.getByRole("button", { name: "Sign up" })).first().click();
  const tipsOn = (c) => () => c.ok("POST", "/api/auth/tips-seen", { reset: true });
  const tipsOff = (c) => () => c.ok("POST", "/api/auth/tips-seen", { off: true });
  const P = fam.parent;
  const step = (n) => async (p) => { for (let i = 0; i < n; i++) await id("button-guide-next")(p); };
  // Every request fails, the way it does with no signal.
  const noSignal = async (p) => { await p.route("**/api/**", (r) => (/auth\/me|config|providers/.test(r.request().url()) ? r.continue() : r.abort())); await p.reload(); await p.waitForTimeout(6000); };
  const slow = async (p) => { await p.route("**/api/**", (r) => (/auth\/me/.test(r.request().url()) ? r.continue() : new Promise(() => {}))); await p.reload({ waitUntil: "commit" }); await p.waitForTimeout(1800); };
  return [
    ["login", "out", "/login"],
    ["login-typing", "out", "/login", (p) => p.getByLabel(/^(Password|Password or PIN)/).first().click(), { keyboard: true }],
    ["login-wrong", "out", "/login", async (p) => { await p.getByLabel(/username|email/i).first().fill("nobody-here"); await p.getByLabel(/^Password/).first().fill("not-the-password"); await p.getByTestId("button-login").click(); await p.getByTestId("text-auth-error").waitFor(); }],
    ["kid-signin", "out", "/login", async (p) => { await p.getByTestId("button-kid-signin").click(); await p.getByTestId("input-kid-family-code").fill(code); await p.getByTestId(`kid-signin-${robin.id}`).click(); }],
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
    ["home-edit-counts", "parent", "/", kidMenuItem(/Edit spins/)],
    ["home-give-bad", "parent", "/", kidMenuItem("Give a Bad spin")],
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
    ["setup-long", "long", "/setup"],
    ["todos-no-signal", "parent", "/todos", noSignal],
    ["todos-removed", "parent", "/todos", async (p) => { await p.getByRole("button", { name: /^Remove / }).first().click(); await p.getByRole("button", { name: "Undo" }).waitFor(); }, { undo: true }],
    ["spin", "parent", "/spin"],
    ["spin-picked", "parent", `/spin?child=${robin.id}`],
    ["spin-bad", "parent", `/spin?type=bad&child=${robin.id}`],
    ["spin-result", "parent", `/spin?type=bad&child=${robin.id}`, async (p) => { await p.locator("[data-testid=button-spin]:visible,[data-testid=button-spin-mobile]:visible").first().click(); await p.getByTestId("text-spin-result").waitFor({ timeout: 20_000 }); }],
    ["spin-result-typing", "parent", `/spin?type=bad&child=${robin.id}`, async (p) => { await p.locator("[data-testid=button-spin]:visible,[data-testid=button-spin-mobile]:visible").first().click(); await p.getByTestId("input-keep-reason").click({ timeout: 20_000 }); }, { keyboard: true }],
    ["todos", "parent", "/todos"],
    ["todos-empty", "quiet", "/todos"],
    ["setup", "parent", "/setup"],
    ["setup-wheel-typing", "parent", "/setup", (p) => p.getByTestId("input-new-consequence").click(), { keyboard: true }],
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
    ["kid-spin-bad-result", "alex", "/spin?type=bad", async (p) => { await p.locator("[data-testid=button-spin]:visible,[data-testid=button-spin-mobile]:visible").first().click(); await p.getByTestId("text-spin-result").waitFor({ timeout: 20_000 }); }, { after: () => P.ok("POST", `/api/children/${alex.id}/assign-spin`, { type: "bad", reason: "Skipped homework" }) }],
    ["kid-home-long", "max", "/"],
    ["kid-todos", "robin", "/todos"],
    ["kid-todos-empty", "jamie", "/todos"],
    ["kid-recap", "robin", "/recap"],
  ];
}
export { PARENT_PASSWORD };

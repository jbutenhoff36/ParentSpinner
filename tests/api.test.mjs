// Checks the family rules against a running server (tests/support/start.sh). Made-up families only.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Client, makeFamily, unique, dayKey, PARENT_PASSWORD } from "./support/client.mjs";
import { openMailbox, confirmEmail, codeIn, linksIn, tokenIn } from "./support/mailbox.mjs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:5055";
let box;
before(async () => { box = await openMailbox(); });
after(() => box.close());
const address = () => `${unique("parent")}@example.com`;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const statuses = (rs) => rs.map((r) => r.status).sort();
const times = (n, f) => Promise.all(Array.from({ length: n }, (_, i) => f(i)));

test("one family can't see or change another family's kids", async () => {
  const [a, z] = [await makeFamily(BASE), await makeFamily(BASE)];
  const id = a.kids[0].id;
  for (const [method, path, data] of [
    ["GET", `/api/children/${id}`], ["GET", `/api/children/${id}/pending`], ["PUT", `/api/children/${id}`, { name: "x" }],
    ["DELETE", `/api/children/${id}`], ["POST", `/api/children/${id}/goodday`, {}], ["POST", `/api/children/${id}/bonus-spin`, {}],
    ["POST", `/api/children/${id}/password`, { password: "9999" }], ["POST", `/api/children/${id}/assign-spin`, { type: "bad" }],
    ["PUT", `/api/children/${id}/statistics`, { earnedSpins: 9 }], ["POST", "/api/pending", { childId: id, type: "good", text: "x" }],
    ["POST", "/api/spins", { type: "bad", childId: id }],
  ]) assert.equal((await z.parent.req(method, path, data)).status, 404, `${method} ${path}`);
  assert.deepEqual((await z.parent.get(`/api/pending?childId=${id}`)).body, []);
  assert.equal((await a.parent.get(`/api/children/${id}`)).body.name, "Robin");
});

test("kids can't use parent controls or delete their own login", async () => {
  const { kids: [k, other] } = await makeFamily(BASE);
  for (const [method, path, data, want] of [
    ["POST", `/api/children/${k.id}/goodday`, {}, 403], ["POST", `/api/children/${k.id}/bonus-spin`, {}, 403],
    ["DELETE", `/api/children/${k.id}`, undefined, 403], ["PUT", `/api/children/${k.id}/statistics`, { earnedSpins: 9 }, 403],
    ["POST", "/api/auth/delete-account", { confirm: true }, 403], ["GET", "/api/family", undefined, 403],
    ["POST", "/api/config", { goodDaysRequired: 1 }, 403], ["DELETE", "/api/pending", undefined, 403],
    ["GET", `/api/children/${other.id}`, undefined, 404], ["GET", `/api/children/${other.id}/pending`, undefined, 404],
  ]) assert.equal((await k.client.req(method, path, data)).status, want, `${method} ${path}`);
  assert.equal((await k.client.get("/api/children")).body.length, 1);
});

test("signed out: no family data, and asking who I am answers null", async () => {
  const c = new Client(BASE);
  assert.deepEqual([(await c.get("/api/auth/me")).status, (await c.get("/api/auth/me")).body], [200, null]);
  for (const p of ["/api/children", "/api/pending", "/api/family", "/api/consequences"]) assert.equal((await c.get(p)).status, 401, p);
});

test("bad input is turned away, never a server error", async () => {
  const { parent: p, me } = await makeFamily(BASE);
  const anon = new Client(BASE);
  const rs = [
    await p.get("/api/children/99999999999"), await p.post("/api/spins", { type: "bad", childId: 99999999999 }),
    await p.post("/api/auth/onboarding", {}), await p.post("/api/children", { name: "a\u0000b" }),
    await anon.post("/api/auth/register", { role: "child", password: "1234", parentCode: me.joinCode, childProfileId: "abc" }),
    await p.post("/api/config", { wheelSettings: { a: "x".repeat(900000) } }),
    await anon.post("/api/auth/register", { username: unique("p"), password: "1234", role: "parent", consent: true }),
  ];
  for (const [i, r] of rs.entries()) assert.ok(r.status >= 400 && r.status < 500, `case ${i}: ${r.status}`);
});

test("a removed parent loses access and can't come back with the old invite code", async () => {
  const { parent: p } = await makeFamily(BASE);
  const guardianCode = (await p.get("/api/family")).body.guardianCode;
  const join = (c) => c.post("/api/auth/register", { username: unique("co"), password: PARENT_PASSWORD, role: "parent", consent: true, guardianCode });
  const co = new Client(BASE);
  assert.equal((await join(co)).status, 201);
  assert.equal((await co.get("/api/children")).body.length, 2);
  await p.ok("DELETE", `/api/family/parents/${(await co.get("/api/auth/me")).body.id}`);
  const after = await co.get("/api/children");
  assert.ok(after.status === 401 || after.body.length === 0);
  assert.equal((await join(new Client(BASE))).status, 400);
});

test("a new password or PIN signs the other devices out", async () => {
  const f = await makeFamily(BASE);
  const other = new Client(BASE);
  await other.ok("POST", "/api/auth/login", { username: f.username, password: PARENT_PASSWORD });
  await f.parent.ok("POST", "/api/auth/password", { currentPassword: PARENT_PASSWORD, newPassword: "Another-pass-1" });
  assert.equal((await other.get("/api/children")).status, 401);
  assert.equal((await f.parent.get("/api/children")).status, 200);
  await f.parent.ok("POST", `/api/children/${f.kids[0].id}/password`, { password: "9999" });
  assert.equal((await f.kids[0].client.get("/api/children")).status, 401);
});

test("double taps count once", async () => {
  const f = await makeFamily(BASE);
  const [, k] = f.kids;
  await f.parent.ok("POST", `/api/children/${k.id}/bonus-spin`, {});
  assert.deepEqual(statuses(await times(6, () => k.client.post("/api/spins", { type: "good" }))), [200, 409, 409, 409, 409, 409]);
  assert.deepEqual(statuses(await times(4, () => k.client.post("/api/bonus-requests", { reason: "r" }))), [201, 409, 409, 409]);
  const username = unique("dup");
  assert.deepEqual(statuses(await times(4, () => new Client(BASE).post("/api/auth/register", { username, password: PARENT_PASSWORD, role: "parent", consent: true }))), [201, 409, 409, 409]);
});

test("good days turn into spins, and each day counts once", async () => {
  const { parent: p, kids: [k] } = await makeFamily(BASE, { kids: ["Robin"] });
  await p.ok("POST", "/api/config", { goodDaysRequired: 3 });
  await Promise.all([1, 2, 3, 4, 5, 6].map((d) => p.post(`/api/children/${k.id}/goodday`, { day: dayKey(d) })));
  await p.post(`/api/children/${k.id}/goodday`, { day: dayKey(1) });
  const { goodDayCount, earnedSpins } = (await p.get(`/api/children/${k.id}`)).body;
  assert.deepEqual({ goodDayCount, earnedSpins }, { goodDayCount: 0, earnedSpins: 2 });
});

test("a kid's prize goes on the list only after a parent says yes", async () => {
  const { parent: p, kids: [k] } = await makeFamily(BASE, { kids: ["Robin"] });
  await p.ok("POST", `/api/children/${k.id}/bonus-spin`, {});
  const spin = await k.client.ok("POST", "/api/spins", { type: "good" });
  await k.client.ok("POST", "/api/spinrequests", { spinId: spin.spinId });
  assert.equal((await k.client.get("/api/pending")).body.length, 0);
  assert.equal((await k.client.post("/api/spinrequests", { spinId: spin.spinId })).status >= 400, true);
});

test("sign-in guessing is slowed down without locking a kid out", async () => {
  const f = await makeFamily(BASE);
  const guesser = new Client(BASE);
  const rs = await times(60, (i) => guesser.post("/api/auth/login", { username: `nobody${i}`, password: "x" }));
  assert.ok(rs.some((r) => r.status === 429));
  await times(25, () => new Client(BASE).post("/api/auth/kid-login", { code: "AAAAAA", childProfileId: f.kids[0].id, pin: "0" }));
  assert.equal((await new Client(BASE).post("/api/auth/kid-login", { code: f.me.joinCode, childProfileId: f.kids[0].id, pin: f.pin })).status, 200);
});

test("security headers are on", async () => {
  const { headers } = await new Client(BASE).get("/login");
  assert.match(headers.get("content-security-policy") || "", /default-src 'self'/);
  assert.equal(headers.get("x-powered-by"), null);
});

test("a new family's recap counts from the day they started, not the 1st", async () => {
  const { parent } = await makeFamily(BASE);
  const recap = (await parent.get("/api/recap")).body;
  assert.equal(recap.daysCounted, 1);
  assert.equal(recap.family.allBadFreeDays, 1);
});

test("good days marked from before a kid was added count in the recap", async () => {
  const { parent, kids } = await makeFamily(BASE);
  const now = new Date();
  const back = new Date(now.getTime() - 2 * 864e5);
  if (back.getMonth() !== now.getMonth()) return; // the days would be in last month
  await parent.ok("POST", `/api/children/${kids[0].id}/goodday`, { day: dayKey(2) });
  assert.equal((await parent.get("/api/recap")).body.daysCounted, 3);
});

test("a Bad spin a parent gives counts as a bad day in the recap, until it is taken back", async () => {
  const { parent, kids: [kid] } = await makeFamily(BASE);
  const free = async () => (await parent.get("/api/recap")).body.family.allBadFreeDays;
  assert.equal(await free(), 1);
  const given = await parent.ok("POST", `/api/children/${kid.id}/assign-spin`, { type: "bad" });
  assert.equal(await free(), 0);
  const [mine] = (await parent.get("/api/assigned-spins")).body;
  await parent.ok("DELETE", `/api/assigned-spins/${given.id ?? mine.id}`);
  assert.equal(await free(), 1);
});

test("scripts written into a page are only the ones its security policy allows", async () => {
  const phone = new Client(BASE);
  await phone.get(`/api/auth/google?app=1&challenge=${"a".repeat(43)}`);
  for (const path of ["/login", "/api/auth/google/callback?error=access_denied"]) {
    const page = await phone.get(path);
    assert.equal(page.status, 200, path);
    const scripts = [...page.body.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.ok(scripts.length > 0, path);
    for (const [, code] of scripts) {
      const hash = createHash("sha256").update(code).digest("base64");
      assert.ok(page.headers.get("content-security-policy").includes(`'sha256-${hash}'`), path);
    }
  }
});

test("a forgotten password: the emailed link works once and signs every device out", async () => {
  const f = await makeFamily(BASE);
  const email = address();
  await confirmEmail(f.parent, box, email, PARENT_PASSWORD);
  assert.equal((await f.parent.get("/api/auth/me")).body.emailConfirmed, true);
  const phone = new Client(BASE);
  // A made-up Host header must not end up in the link.
  await phone.req("POST", "/api/auth/forgot", { email: email.toUpperCase() }, { "X-Forwarded-Host": "evil.example" });
  const mail = await box.next(email, 2);
  assert.ok(linksIn(mail)[0].startsWith("http://127.0.0.1:5055/reset#"));
  const token = tokenIn(mail);
  assert.deepEqual((await phone.post("/api/auth/reset/check", { token })).body, { username: f.username });
  assert.equal((await phone.post("/api/auth/reset", { token, password: "short" })).status, 400);
  const tries = await times(4, (i) => phone.post("/api/auth/reset", { token, password: `Brand-new-pass-${i}` }));
  assert.deepEqual(statuses(tries), [200, 410, 410, 410]);
  const password = `Brand-new-pass-${tries.findIndex((r) => r.status === 200)}`;
  assert.equal((await f.parent.get("/api/children")).status, 401);
  assert.equal((await phone.post("/api/auth/login", { username: f.username, password: PARENT_PASSWORD })).status, 401);
  assert.equal((await phone.post("/api/auth/login", { username: f.username, password })).status, 200);
  assert.match((await box.next(email, 3)).subject, /was changed/);
  assert.equal((await f.kids[0].client.get("/api/children")).status, 200); // the kids stay signed in
});

test("asking for a reset never says who has an account, and only proved addresses get a link", async () => {
  const [known, typed, nobody] = [address(), address(), address()];
  const f = await makeFamily(BASE);
  await confirmEmail(f.parent, box, known, PARENT_PASSWORD);
  const p = new Client(BASE);
  // An address typed at sign-up but never confirmed, and one on a kid's login.
  await p.ok("POST", "/api/auth/register", { username: unique("p"), password: PARENT_PASSWORD, role: "parent", consent: true, email: typed });
  const kidMail = address();
  const profile = await f.parent.ok("POST", "/api/children", { name: "Jo" });
  await new Client(BASE).ok("POST", "/api/auth/register", { role: "child", password: "2468", parentCode: f.me.joinCode, childProfileId: profile.id, email: kidMail });
  const asker = new Client(BASE);
  const answers = [];
  for (const email of [known, typed, nobody, kidMail]) answers.push(await asker.post("/api/auth/forgot", { email }));
  assert.deepEqual(answers.map((r) => [r.status, r.body.message]), answers.map(() => [200, answers[0].body.message]));
  await box.next(known, 2);
  await pause(400);
  assert.deepEqual([typed, nobody, kidMail].map((e) => box.to(e).length), [0, 0, 0]);
  assert.equal((await f.kids[0].client.post("/api/auth/email", { email: kidMail })).status, 403);
});

test("changing the reset email needs the password and the right code, and ends old links", async () => {
  const f = await makeFamily(BASE);
  const [first, second] = [address(), address()];
  assert.equal((await f.parent.post("/api/auth/email", { email: first })).status, 400);
  assert.equal((await f.parent.post("/api/auth/email", { email: first, currentPassword: "wrong-one" })).status, 400);
  assert.equal(box.to(first).length, 0);
  await confirmEmail(f.parent, box, first, PARENT_PASSWORD);
  await new Client(BASE).post("/api/auth/forgot", { email: first });
  const oldToken = tokenIn(await box.next(first, 2));
  await f.parent.ok("POST", "/api/auth/email", { email: second, currentPassword: PARENT_PASSWORD });
  const code = codeIn(await box.next(second));
  const wrong = String((Number(code) + 1) % 1e6).padStart(6, "0");
  assert.equal((await f.parent.post("/api/auth/email/confirm", { code: wrong })).status, 400);
  assert.equal((await f.parent.get("/api/auth/me")).body.email, first); // nothing changes until the code is right
  await f.parent.ok("POST", "/api/auth/email/confirm", { code });
  assert.equal((await f.parent.post("/api/auth/email/confirm", { code })).status, 400);
  assert.equal((await new Client(BASE).post("/api/auth/reset/check", { token: oldToken })).status, 410);
  assert.match((await box.next(first, 3)).subject, /email was changed/);
});

test("guessing codes and links, and flooding an inbox, are stopped", async () => {
  const f = await makeFamily(BASE);
  const email = address();
  await confirmEmail(f.parent, box, email, PARENT_PASSWORD);
  await f.parent.ok("POST", "/api/auth/email", { email: address(), currentPassword: PARENT_PASSWORD });
  const guesses = await times(12, (i) => f.parent.post("/api/auth/email/confirm", { code: String(i).padStart(6, "0") }));
  assert.equal(guesses.filter((r) => r.status === 429).length, 6);
  for (let i = 0; i < 9; i++) await new Client(BASE).post("/api/auth/forgot", { email });
  await pause(600);
  assert.equal(box.to(email).length, 1 + 5);
  for (const token of ["", "1.x", `${f.me.id}.${"A".repeat(43)}`, "%' OR 1=1", "0".repeat(200)]) {
    const r = await new Client(BASE).post("/api/auth/reset", { token, password: "Long-enough-1" });
    assert.ok([400, 410].includes(r.status), token);
  }
  // A password changed in Setup ends links that were already sent, and a deleted account leaves nothing behind.
  const token = tokenIn(box.to(email).at(-1));
  await f.parent.ok("POST", "/api/auth/password", { currentPassword: PARENT_PASSWORD, newPassword: "Another-pass-1" });
  assert.equal((await new Client(BASE).post("/api/auth/reset/check", { token })).status, 410);
});

test("clearing one kid's list leaves the other kid's, and what was already done", async () => {
  const f = await makeFamily(BASE);
  const [robin, sam] = f.kids;
  const add = (kid, text) => f.parent.ok("POST", "/api/pending", { childId: kid.id, type: "bad", text });
  const done = await add(robin, "Done chore");
  await f.parent.ok("POST", `/api/pending/${done.id}/complete`);
  await add(robin, "Open chore");
  await add(sam, "Sam's chore");
  await f.parent.ok("DELETE", `/api/pending?child=${robin.id}`);
  const left = async (kid) => (await f.parent.ok("GET", `/api/children/${kid.id}/pending`)).filter((x) => !x.completed).map((x) => x.text);
  assert.deepEqual([await left(robin), await left(sam)], [[], ["Sam's chore"]]);
  const month = dayKey(0).slice(0, 7);
  const recap = await f.parent.ok("GET", `/api/recap?month=${month}`);
  assert.equal(recap.kids.find((k) => k.id === robin.id).totals.choresDone, 1);
  const other = await makeFamily(BASE);
  assert.ok((await other.parent.del(`/api/pending?child=${sam.id}`)).status >= 400);
  assert.deepEqual(await left(sam), ["Sam's chore"]);
});

test("a kid says a chore is done, and it comes off the list only when a parent agrees", async () => {
  const f = await makeFamily(BASE, { kids: ["Robin", "Sam"] });
  const other = await makeFamily(BASE, { kids: ["Ana"] });
  const [robin, sam] = f.kids;
  const add = (kid, type, text) => f.parent.ok("POST", "/api/pending", { childId: kid.id, type, text });
  const chore = await add(robin, "bad", "Sweep the porch"), prize = await add(robin, "good", "Ice cream"), big = await add(robin, "fighting", "No screens tonight");
  const now = async (id) => (await f.parent.ok("GET", "/api/pending")).find((x) => x.id === id);
  const did = (c, id, what = "did-it") => c.post(`/api/pending/${id}/${what}`, {});

  // Only that kid can say so, only for a chore, and never finish it alone.
  assert.equal((await did(sam.client, chore.id)).status, 404);
  assert.equal((await did(other.kids[0].client, chore.id)).status, 404);
  assert.equal((await did(f.parent, chore.id)).status, 403);
  assert.equal((await did(robin.client, prize.id)).status, 400);
  assert.equal((await did(new Client(BASE), chore.id)).status, 401);
  assert.equal((await did(robin.client, chore.id, "complete")).status, 403);
  assert.equal((await did(robin.client, chore.id, "not-yet")).status, 403);
  assert.equal((await did(f.parent, chore.id, "not-yet")).status, 409, "nothing to send back yet");

  assert.deepEqual(statuses(await times(4, () => did(robin.client, chore.id))), [200, 409, 409, 409], "taps count once");
  assert.ok((await now(chore.id)).kidDoneAt);
  assert.equal((await now(chore.id)).completed, false, "still on the list");

  assert.equal((await did(robin.client, chore.id, "did-it/undo")).status, 200);
  assert.equal((await now(chore.id)).kidDoneAt, null);

  await did(robin.client, chore.id);
  assert.equal((await did(other.parent, chore.id, "not-yet")).status, 404);
  assert.equal((await did(other.parent, chore.id, "complete")).status, 404);
  await f.parent.ok("POST", `/api/pending/${chore.id}/not-yet`);
  let c = await now(chore.id);
  assert.ok(c.sentBackAt && !c.kidDoneAt && !c.completed);
  await did(robin.client, chore.id);
  c = await now(chore.id);
  assert.ok(c.kidDoneAt && !c.sentBackAt);
  await f.parent.ok("POST", `/api/pending/${chore.id}/complete`);
  assert.equal((await now(chore.id)).completed, true);
  for (const w of ["did-it", "did-it/undo"]) assert.equal((await did(robin.client, chore.id, w)).status, 409, `${w} after it's done`);

  // Tapping on and off can't flood the parents with alerts.
  let last;
  for (let i = 0; i < 15 && last !== 429; i++) { last = (await did(robin.client, big.id)).status; if (last === 200) await did(robin.client, big.id, "did-it/undo"); }
  assert.equal(last, 429);
});

test("landing on Mercy uses up the spin and puts nothing on the list", async () => {
  const f = await makeFamily(BASE, { kids: ["Robin"] });
  const [robin] = f.kids;
  for (const c of await f.parent.ok("GET", "/api/consequences")) if (c.type === "bad" && !/^mercy/i.test(c.text)) await f.parent.ok("DELETE", `/api/consequences/${c.id}`);
  await f.parent.ok("POST", `/api/children/${robin.id}/assign-spin`, { type: "bad" });
  const spun = await robin.client.ok("POST", "/api/spins", { type: "bad" });
  assert.match(spun.consequence.text, /mercy/i);
  assert.equal((await f.parent.ok("GET", "/api/assigned-spins")).length, 0);
  const mine = await f.parent.ok("POST", "/api/spins", { type: "bad", childId: robin.id });
  await f.parent.ok("POST", `/api/spins/${mine.spinId}/accept`, {});
  assert.equal((await f.parent.ok("GET", `/api/children/${robin.id}/pending`)).length, 0);
});

test("kids with the same name can make their logins at the same moment", async () => {
  const name = `Kit${Math.random().toString(36).slice(2, 7)}`;
  const families = await Promise.all(Array.from({ length: 5 }, () => makeFamily(BASE, { kids: [name] })));
  const names = await Promise.all(families.map((f) => f.kids[0].client.ok("GET", "/api/auth/me").then((me) => me.username)));
  assert.equal(new Set(names).size, 5);
});

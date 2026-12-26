// Checks the family rules against a running server (tests/support/start.sh). Made-up families only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Client, makeFamily, unique, dayKey, PARENT_PASSWORD } from "./support/client.mjs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:5055";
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

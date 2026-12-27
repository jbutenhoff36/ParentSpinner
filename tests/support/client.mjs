// A tiny signed-in client for the tests: keeps its own cookie, like one phone.
const rnd = () => 1 + Math.floor(Math.random() * 250);

export class Client {
  constructor(base) {
    this.base = base; this.cookie = "";
    this.ip = `10.${rnd()}.${rnd()}.${rnd()}`; // each test client counts as its own phone for the sign-up limit
  }
  async req(method, path, data, headers = {}) {
    const res = await fetch(this.base + path, {
      method, redirect: "manual",
      headers: { ...(data !== undefined ? { "Content-Type": "application/json" } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}), "X-Time-Zone": "America/Chicago", "X-Forwarded-For": this.ip, ...headers },
      body: data !== undefined ? JSON.stringify(data) : undefined,
    });
    for (const c of res.headers.getSetCookie?.() ?? []) this.cookie = c.split(";")[0];
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json, headers: res.headers };
  }
  get(p) { return this.req("GET", p); }
  post(p, d = {}) { return this.req("POST", p, d); }
  put(p, d = {}) { return this.req("PUT", p, d); }
  del(p) { return this.req("DELETE", p); }
  async ok(method, path, data) {
    const r = await this.req(method, path, data);
    if (r.status >= 400) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  }
}

let n = 0;
export const unique = (p) => `${p}${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const PARENT_PASSWORD = "Sample-pass-2026";

/** A made-up family: one parent, and one kid with a login for each name given. */
export async function makeFamily(base, { username = unique("parent"), kids = ["Robin", "Sam"], pin = "2468" } = {}) {
  const parent = new Client(base);
  await parent.ok("POST", "/api/auth/register", { username, password: PARENT_PASSWORD, role: "parent", consent: true });
  const me = await parent.ok("GET", "/api/auth/me");
  const out = [];
  for (const name of kids) {
    const profile = await parent.ok("POST", "/api/children", { name });
    const kid = new Client(base);
    await kid.ok("POST", "/api/auth/register", { role: "child", password: pin, parentCode: me.joinCode, childProfileId: profile.id });
    out.push({ name, id: profile.id, client: kid });
  }
  return { parent, username, me, kids: out, pin };
}

export function dayKey(daysAgo) {
  const d = new Date(Date.now() - daysAgo * 864e5);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(d);
}

// Password reset by email, for parents only. (A kid's PIN is reset by a parent, so kids are never emailed.)
//
// - A reset link only ever goes to an address its owner proved is theirs by typing a code we sent there.
//   A mistyped address can't be used to get into a family.
// - Links work once, for an hour. Only a fingerprint of each is kept, so reading the database doesn't give one away.
// - Everything is kept in app_settings, so there is nothing to change in the database.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { and, eq, like, or, sql } from "drizzle-orm";
import { appSettings, users, type User } from "@shared/schema";
import { db } from "./db";

const HOUR = 60 * 60 * 1000;
export const CODE_MINUTES = 15;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
export const cleanEmail = (email: string) => email.trim().toLowerCase();

const okKey = (userId: number) => `email_ok:${userId}`;
const codeKey = (userId: number) => `email_code:${userId}`;
const resetKey = (userId: number, hash: string) => `pw_reset:${userId}:${hash}`;
const resetKeys = (userId: number) => like(appSettings.key, `pw\\_reset:${userId}:%`);

/** Every recovery setting of one login, for when the account is deleted. */
export const recoveryKeys = (userId: number) => or(eq(appSettings.key, okKey(userId)), eq(appSettings.key, codeKey(userId)), resetKeys(userId))!;

async function save(key: string, value: string) {
  await db.insert(appSettings).values({ key, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } });
}

/** Clears used-up links and codes, so they don't pile up. */
async function clearExpired() {
  // CASE, because other settings aren't JSON and the database may check conditions in any order.
  const ours = or(like(appSettings.key, "pw\\_reset:%"), like(appSettings.key, "email\\_code:%"));
  await db.delete(appSettings).where(sql`CASE WHEN ${ours} THEN (${appSettings.value}::json->>'exp')::bigint < ${Date.now()} ELSE false END`);
}

// ----- the recovery email -----

/** Whether this login's email was proved to be theirs (and hasn't changed since). */
export async function emailConfirmed(user: User): Promise<boolean> {
  if (!user.email) return false;
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, okKey(user.id)));
  return row?.value === cleanEmail(user.email);
}

/** Saves an address we know is theirs. Links sent to the old one stop working. */
export async function setConfirmedEmail(userId: number, email: string) {
  await db.update(users).set({ email }).where(eq(users.id, userId));
  await save(okKey(userId), cleanEmail(email));
  await db.delete(appSettings).where(or(resetKeys(userId), eq(appSettings.key, codeKey(userId))));
}

export async function removeEmail(userId: number) {
  await db.update(users).set({ email: null }).where(eq(users.id, userId));
  await db.delete(appSettings).where(recoveryKeys(userId));
}

/** Makes the 6-digit code that proves an address is theirs. The address is saved only once the code comes back. */
export async function newEmailCode(userId: number, email: string): Promise<string> {
  await clearExpired();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const salt = randomBytes(16).toString("hex");
  await save(codeKey(userId), JSON.stringify({ email, salt, hash: sha256(salt + code), exp: Date.now() + CODE_MINUTES * 60 * 1000 }));
  return code;
}

/** The address the code was sent to, if the code is right. The caller limits how many tries there are. */
export async function checkEmailCode(userId: number, code: string): Promise<string | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, codeKey(userId)));
  if (!row) return null;
  const saved = JSON.parse(row.value) as { email: string; salt: string; hash: string; exp: number };
  const right = timingSafeEqual(Buffer.from(sha256(saved.salt + code), "hex"), Buffer.from(saved.hash, "hex"));
  return right && saved.exp > Date.now() ? saved.email : null;
}

// ----- reset links -----

/** Parents whose proved address is this one. One person can have more than one login. */
export async function parentsWithEmail(email: string): Promise<User[]> {
  const found = await db.select().from(users)
    .where(and(eq(users.role, "parent"), sql`lower(${users.email}) = ${cleanEmail(email)}`)).limit(5);
  const ok = await Promise.all(found.map(emailConfirmed));
  return found.filter((_, i) => ok[i]);
}

export async function newResetToken(userId: number): Promise<string> {
  await clearExpired();
  const secret = randomBytes(32).toString("base64url");
  await db.insert(appSettings).values({ key: resetKey(userId, sha256(secret)), value: JSON.stringify({ exp: Date.now() + HOUR }) });
  return `${userId}.${secret}`;
}

function readToken(token: string) {
  const m = /^([1-9]\d{0,8})\.([A-Za-z0-9_-]{43})$/.exec(token);
  return m && { userId: Number(m[1]), key: resetKey(Number(m[1]), sha256(m[2])) };
}

/** Who a link is for, or null when it is wrong, used or too old. */
export async function resetTokenUser(token: string): Promise<User | null> {
  const t = readToken(token);
  if (!t) return null;
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, t.key));
  if (!row || JSON.parse(row.value).exp < Date.now()) return null;
  const [user] = await db.select().from(users).where(and(eq(users.id, t.userId), eq(users.role, "parent")));
  return user ?? null;
}

/** Uses the link up and saves the new password, together, so two tries at once can't both work. */
export async function spendResetToken(token: string, passwordHash: string): Promise<User | null> {
  const t = readToken(token);
  if (!t) return null;
  return db.transaction(async (tx) => {
    const [row] = await tx.delete(appSettings).where(eq(appSettings.key, t.key)).returning();
    if (!row || JSON.parse(row.value).exp < Date.now()) return null;
    const [user] = await tx.update(users).set({ password: passwordHash })
      .where(and(eq(users.id, t.userId), eq(users.role, "parent"))).returning();
    await tx.delete(appSettings).where(resetKeys(t.userId));
    return user ?? null;
  });
}

/** A new password by any other route also ends links that were already sent. */
export async function dropResetLinks(userId: number) {
  await db.delete(appSettings).where(resetKeys(userId));
}

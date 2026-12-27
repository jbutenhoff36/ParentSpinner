import type { Express, NextFunction, Request, RequestHandler, Response } from "express";
import { createServer, type Server, type IncomingMessage } from "http";
import { createHash, randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { WebSocketServer, WebSocket } from "ws";
import { nanoid } from "nanoid";
import { and, desc, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { sendPush, pushPublicKey } from "./push";
import { buildRecap, hasActivity, monthKeyOf, shiftMonth, dayKeyOf } from "./recap";
import { NOTIFY_CATEGORIES, type NotifyCategory } from "@shared/notify";
import { TIP_PAGES, parseTips, withSeen, type TipsState } from "@shared/tips";
import { CONSENT_POINTS, CONSENT_STATEMENT, CONSENT_VERSION } from "@shared/consent";
import { z } from "zod";
import { storage, db, tipsSeenKey } from "./storage";
import { mailReady, publicUrl, sendMail, type MailLine } from "./mail";
import {
  CODE_MINUTES, checkEmailCode, cleanEmail, dropResetLinks, emailConfirmed, newEmailCode, newResetToken, parentsWithEmail, removeEmail, resetTokenUser, setConfirmedEmail, spendResetToken,
} from "./recovery";
import {
  childProfiles, goodDayLog, spinRequests, spins, pendingConsequences, users, pushSubscriptions, bonusRequests, assignedSpins, tradeRequests, appSettings, familyGoals, consentLog, consentNotices,
  type ChildProfile, type User, type FamilyGoal,
} from "@shared/schema";
import { isMercy } from "@shared/wheel-items";

declare module "express-session" {
  interface SessionData {
    userId?: number;
    oauthState?: string;
    oauthMode?: "login" | "link";
    /** Set when the Android app opened Google sign-in in the phone's browser (PKCE challenge from the app). */
    oauthAppChallenge?: string;
    googlePending?: { sub: string; email: string | null; name: string | null; at: number };
  }
}

declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

// ---------- helpers ----------

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (!stored.startsWith("scrypt:")) {
    // Accounts copied from the old app stored plain text; compare in constant time.
    const a = Buffer.from(password);
    const b = Buffer.from(stored);
    return a.length === b.length && timingSafeEqual(a, b);
  }
  const [, saltHex, hashHex] = stored.split(":");
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}

// ---- join codes & rate limits ----

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I/L

function newJoinCode(length = 6): string {
  let code = "";
  for (let i = 0; i < length; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

function normalizeCode(value: unknown): string {
  return String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** A free username made from a kid's name, like "maya" or "maya42". */
async function freeKidUsername(name: string): Promise<string> {
  let base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "").slice(0, 20);
  if (base.length < 3) base = (base + "kid").slice(0, 20);
  if (!(await storage.getUserByUsername(base))) return base;
  for (let i = 0; i < 20; i++) {
    const candidate = `${base}${randomInt(10, i < 10 ? 100 : 10000)}`;
    if (!(await storage.getUserByUsername(candidate))) return candidate;
  }
  throw new HttpError(500, "Couldn't pick a username. Please type one.");
}

/** Gives a parent a join code if they don't have one yet (retries on the rare clash). */
async function ensureJoinCode(user: User): Promise<User> {
  if (user.role !== "parent" || user.parentId || user.joinCode) return user;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return (await storage.updateUser(user.id, { joinCode: newJoinCode() })) || user;
    } catch (err: any) {
      if (pgCode(err) !== "23505") throw err;
    }
  }
  throw new Error("Could not create a join code");
}

/** Simple in-memory fixed-window limiter (fine for one server instance). */
function rateLimiter(limit: number, windowMs: number, message: string) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  setInterval(() => {
    const now = Date.now();
    hits.forEach((v, k) => {
      if (v.resetAt <= now) hits.delete(k);
    });
  }, windowMs).unref();
  const hit = (key: string) => {
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return;
    }
    entry.count++;
    if (entry.count > limit) throw new HttpError(429, message);
  };
  /** Stops here if the limit is already used up, without counting this try (for limits that only count wrong answers). */
  hit.check = (key: string) => {
    const entry = hits.get(key);
    if (entry && entry.resetAt > Date.now() && entry.count >= limit) throw new HttpError(429, message);
  };
  /** Starts this one's count again. */
  hit.clear = (key: string) => void hits.delete(key);
  return hit;
}

/**
 * Whose connection this is, for the limits below. Render has several proxies in front of the app, so the
 * nearest address is one that every family shares; the outermost proxy puts the real one in its own header.
 */
export function clientIp(req: Pick<Request, "ip" | "headers">): string {
  let ip = req.ip;
  if (process.env.RENDER) {
    const first = (v: string | string[] | undefined) => String(v ?? "").split(",")[0].trim();
    ip = first(req.headers["cf-connecting-ip"]) || first(req.headers["true-client-ip"]) || first(req.headers["x-forwarded-for"]) || ip;
  }
  if (!ip) return "unknown";
  // One home gets a whole block of IPv6 addresses, so count the block.
  return ip.includes(":") && !ip.includes(".") ? ip.split(":").slice(0, 4).join(":") : ip.slice(0, 64);
}

const loginLimit = rateLimiter(10, 15 * 60 * 1000, "Too many login attempts. Please wait 15 minutes and try again.");
// Wrong passwords from one connection across all usernames, and for one username across all connections.
const wrongByIp = rateLimiter(50, 15 * 60 * 1000, "Too many login attempts. Please wait 15 minutes and try again.");
const wrongByName = rateLimiter(100, 15 * 60 * 1000, "Too many login attempts. Please wait 15 minutes and try again.");
const registerLimit = rateLimiter(20, 60 * 60 * 1000, "Too many sign-ups from this device. Please try again later.");
/** Caps PIN guesses per kid profile from all devices together. */
const kidPinLimit = rateLimiter(20, 15 * 60 * 1000, "Too many tries. Please wait 15 minutes, or ask a parent to reset your PIN.");
const forgotLimit = rateLimiter(10, 60 * 60 * 1000, "Too many tries. Please wait an hour and try again.");
/** Reset emails to one address. Past this they're quietly skipped, so nobody can fill a parent's inbox. */
const resetMailLimit = rateLimiter(5, 60 * 60 * 1000, "");
const resetTryLimit = rateLimiter(30, 15 * 60 * 1000, "Too many tries. Please wait 15 minutes and try again.");
const emailCodeLimit = rateLimiter(5, 60 * 60 * 1000, "That's a lot of codes. Please wait an hour and try again.");
const emailCodeByIp = rateLimiter(15, 60 * 60 * 1000, "That's a lot of codes. Please wait an hour and try again.");
const emailCodeTries = rateLimiter(6, 15 * 60 * 1000, "Too many wrong codes. Please wait 15 minutes, then ask for a new one.");
const codeLimit = rateLimiter(30, 15 * 60 * 1000, "Too many code checks. Please wait a few minutes and try again.");

function publicUser(user: User) {
  const { password, googleSub, ...rest } = user;
  return { ...rest, hasPassword: !!password, googleLinked: !!googleSub };
}

/** The family a user belongs to: a parent's own ID, or a child's parent ID */
/**
 * The family a user belongs to. A family is identified by the account that started it.
 * Kids and extra parents/guardians point at that account through parentId.
 */
function familyIdOf(user: User): number {
  return user.parentId ?? user.id;
}

/** The time zone the person's phone or computer is set to (sent with every request), if it's a real one. */
function requestTimeZone(req: Request): string | undefined {
  const tz = req.get("x-time-zone");
  if (!tz || tz.length > 64) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

function todayKey(timeZone?: string): string {
  // Calendar day where the person is (their device's time zone), else APP_TIMEZONE, else the server's.
  return new Date().toLocaleDateString("en-CA", { timeZone: timeZone || process.env.APP_TIMEZONE || undefined });
}

const dayKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-01-31");

/** Good days can be logged for today or a missed day in the last two weeks. */
function checkLoggableDay(day: string, timeZone?: string) {
  const today = todayKey(timeZone);
  if (day > today) throw new HttpError(400, "You can't log a good day in the future");
  const earliest = new Date(`${today}T12:00:00Z`);
  earliest.setUTCDate(earliest.getUTCDate() - 14);
  if (day < earliest.toISOString().slice(0, 10)) throw new HttpError(400, "You can only log good days from the last two weeks");
}

type Tx = Pick<typeof db, "update" | "select">;
type ChildTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Runs work about one kid with that kid's row locked, so two quick taps (or two phones)
 * can't both pass the same check, like "one spin left" or "you haven't asked yet".
 */
function withChild<T>(childId: number, work: (tx: ChildTx, child: ChildProfile) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    const [child] = await tx.select().from(childProfiles).where(eq(childProfiles.id, childId)).for("update");
    if (!child) throw new HttpError(404, "Child not found");
    return work(tx, child);
  });
}

/** The database's own error code, wherever the query library put it. */
function pgCode(err: any): string | undefined {
  return err?.code ?? err?.cause?.code;
}

/**
 * Turns every full set of good days into an earned spin and keeps the rest,
 * so reaching the goal always earns a spin however the count got there.
 */
async function settleSpins(tx: Tx, childId: number, required: number) {
  const r = Math.max(1, required);
  const [before] = await tx.select().from(childProfiles).where(eq(childProfiles.id, childId));
  const newSpins = Math.floor(before.goodDayCount / r);
  if (newSpins === 0) return { child: before, newSpins };
  const [child] = await tx.update(childProfiles).set({
    earnedSpins: sql`${childProfiles.earnedSpins} + ${newSpins}`,
    goodDayCount: before.goodDayCount % r,
  }).where(eq(childProfiles.id, childId)).returning();
  return { child, newSpins };
}

async function goodDaysRequiredFor(familyId: number) {
  const config = await storage.getConfiguration(familyId);
  return Math.max(1, config.goodDaysRequired || 7);
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
class UsernameTaken extends HttpError {
  constructor() { super(409, "That username is already taken"); }
}

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

/** The largest ID the database can hold (a 32-bit whole number). */
const MAX_ID = 2_147_483_647;
const idSchema = z.coerce.number().int().positive().max(MAX_ID, "Invalid ID");

function parseId(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0 || id > MAX_ID) throw new HttpError(400, "Invalid ID");
  return id;
}

/** Loads a child profile and makes sure the logged-in user may see it. */
async function loadChild(user: User, childId: number): Promise<ChildProfile> {
  const child = await storage.getChildProfile(childId);
  const allowed =
    !!child &&
    ((user.role === "parent" && child.userId === familyIdOf(user)) ||
      (user.role === "child" && child.childUserId === user.id));
  if (!child || !allowed) throw new HttpError(404, "Child not found");
  return child;
}

async function myChildIds(user: User): Promise<number[]> {
  if (user.role === "parent") return (await storage.getChildProfiles(familyIdOf(user))).map((c) => c.id);
  const own = await storage.getChildProfileByUserId(user.id);
  return own ? [own.id] : [];
}

const requireAuth: RequestHandler = (req, res, next) => {
  const userId = req.session.userId;
  if (!userId) return res.status(401).json({ message: "Not logged in" });
  storage
    .getUser(userId)
    .then((user) => {
      if (!user) {
        req.session.destroy(() => {});
        return res.status(401).json({ message: "Not logged in" });
      }
      req.user = user;
      void sendMonthlyRecaps();
      next();
    })
    .catch(next);
};

const requireParent: RequestHandler = (req, res, next) => {
  if (req.user?.role !== "parent") return res.status(403).json({ message: "Only parents can do this" });
  next();
};

const requireChild: RequestHandler = (req, res, next) => {
  if (req.user?.role !== "child") return res.status(403).json({ message: "Only child accounts can do this" });
  next();
};

function startSession(req: Request, userId: number): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = userId;
      req.session.save((err2) => (err2 ? reject(err2) : resolve()));
    });
  });
}

/** Tells an open app to check whether it is still signed in. */
const SIGNED_OUT = 4001;

/** A new password signs the person out on their other devices, so an old sign-in can't keep going. */
async function signOutElsewhere(userId: number, exceptSid?: string) {
  await storage.endSessions(userId, exceptSid);
  sockets.get(userId)?.forEach((ws) => ws.close(SIGNED_OUT)); // each device then checks whether it is still signed in
}

// ---------- real-time notifications ----------

const sockets = new Map<number, Set<WebSocket>>();

type NoticeType = "info" | "success" | "warning" | "spin" | "goodDay";

/** Where a parent answers requests: the "Needs your OK" list on Home. */
const NEEDS_OK_URL = "/#needs-ok";

/** How often one kid's "I did it" can alert the parents, so tapping it on and off can't flood a phone. */
const didItLimit = rateLimiter(12, 60 * 60 * 1000, "That's a lot of taps. Please wait a bit, or tell your parent.");

/** Tells a user something: live in the open app, and as a phone notification. Tapping it opens url. */
function notifyUser(
  userId: number | null | undefined,
  title: string,
  message: string,
  notificationType: NoticeType = "info",
  url = "/",
  category?: NotifyCategory,
) {
  if (!userId) return;
  const payload = JSON.stringify({ type: "notification", data: { title, message, notificationType, url } });
  sockets.get(userId)?.forEach((ws) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  });
  void pushUnlessMuted(userId, category, { title, body: message, url, tag: notificationType });
}

/** Phone notification, unless this person turned that kind off for themselves. */
async function pushUnlessMuted(userId: number, category: NotifyCategory | undefined, msg: Parameters<typeof sendPush>[1]) {
  try {
    if (category) {
      const [u] = await db.select({ prefs: users.notifyPrefs }).from(users).where(eq(users.id, userId));
      if (u?.prefs?.[category] === false) return;
    }
    await sendPush([userId], msg);
  } catch (err) {
    console.error("Push error:", err);
  }
}

/** Tells every parent and guardian in a family. */
async function notifyParents(familyId: number | null | undefined, title: string, message: string, notificationType: NoticeType = "info", url = "/", category?: NotifyCategory) {
  if (!familyId) return;
  for (const p of await familyParents(familyId)) notifyUser(p.id, title, message, notificationType, url, category);
}

async function familyParents(familyId: number) {
  return db.select().from(users)
    .where(and(eq(users.role, "parent"), or(eq(users.id, familyId), eq(users.parentId, familyId))))
    .orderBy(users.id);
}

/** True once a parent or guardian in the family has agreed to the current privacy notice for their kids. */
async function familyHasConsent(familyId: number) {
  return (await familyParents(familyId)).some((p) => !!p.consentAt && p.consentVersion === CONSENT_VERSION);
}

/**
 * Records a parent agreeing to the current privacy notice: updates their latest agreement and adds a row
 * to the consent log, which keeps every agreement. The notice's exact wording is saved once per version.
 */
type ConsentMethod = "sign_up" | "sign_up_google" | "agree_again";
async function recordConsent(user: User, method: ConsentMethod): Promise<User> {
  const agreedAt = new Date();
  return db.transaction(async (tx) => {
    await tx.insert(consentNotices)
      .values({ version: CONSENT_VERSION, wording: { points: [...CONSENT_POINTS], statement: CONSENT_STATEMENT } })
      .onConflictDoNothing();
    await tx.insert(consentLog).values({ userId: user.id, familyId: user.parentId ?? user.id, version: CONSENT_VERSION, method, agreedAt });
    const [updated] = await tx.update(users).set({ consentAt: agreedAt, consentVersion: CONSENT_VERSION }).where(eq(users.id, user.id)).returning();
    return updated ?? user;
  });
}

const NEEDS_CONSENT = "A parent needs to agree to KidSpin's privacy notice before kids can join. Ask a parent to sign in to KidSpin first.";

/** Live updates are only for KidSpin's own pages, not for another website open in the same browser. */
function sameSite(req: IncomingMessage) {
  const origin = req.headers.origin;
  if (!origin) return true; // not a browser page; it still needs a signed-in cookie
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function setupWebSocket(server: Server, sessionMiddleware: RequestHandler) {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req: IncomingMessage, socket, head) => {
    const path = (req.url || "").split("?")[0];
    if (path !== "/ws") return; // leave other upgrades (e.g. Vite hot reload) alone
    if (!sameSite(req)) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }

    // Identify the user from their login session cookie, never from the browser's say-so.
    sessionMiddleware(req as Request, {} as Response, () => {
      const userId = (req as Request).session?.userId;
      if (!userId) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        if (!sockets.has(userId)) sockets.set(userId, new Set());
        sockets.get(userId)!.add(ws);
        ws.on("close", () => {
          const set = sockets.get(userId);
          set?.delete(ws);
          if (set && set.size === 0) sockets.delete(userId);
        });
        ws.on("message", () => {
          /* clients don't need to send anything */
        });
        ws.send(JSON.stringify({ type: "connected" }));
      });
    });
  });
}

// Only send pushes to the real browser push services (so the server can't be pointed elsewhere).
const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com", ".notify.windows.com", ".push.apple.com"];
function isPushServiceUrl(value: string) {
  try {
    const u = new URL(value);
    const extra = (process.env.PUSH_EXTRA_HOSTS || "").split(",").map((h) => h.trim()).filter(Boolean);
    return u.protocol === "https:" && [...PUSH_HOSTS, ...extra].some((h) => (h.startsWith(".") ? u.hostname.endsWith(h) : u.hostname === h));
  } catch {
    return false;
  }
}

// ---------- validation ----------

// Avatars are small data URLs (the browser shrinks photos first) or links.
const avatarSchema = z.string().max(400_000, "That picture is too large")
  .refine((v) => v === "" || v.startsWith("data:image/") || /^https?:\/\//.test(v), "Invalid picture")
  .optional().nullable();

const typeSchema = z.enum(["good", "bad", "fighting"]);

const registerSchema = z.object({
  // Kids joining with a family code may skip the username: one is made from their name.
  username: z.string().trim().min(3, "Username must be at least 3 characters").max(50).optional().or(z.literal("")),
  password: z.string().min(4, "Password or PIN must be at least 4 characters").max(200),
  role: z.enum(["parent", "child"]).default("parent"),
  parentCode: z.string().optional().nullable(),
  childProfileId: idSchema.optional().nullable().or(z.literal("").transform(() => null)),
  guardianCode: z.string().optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal("")),
  notifyOnSpin: z.boolean().optional().nullable(),
  notifyOnPending: z.boolean().optional().nullable(),
  // Parents tick "I agree" to the privacy notice (shared/consent.ts) when they sign up.
  consent: z.boolean().optional().nullable(),
});

/** Parents can delete the family and see every kid, so their password has to be longer than a kid's PIN. */
const PARENT_PASSWORD_MIN = 8;
function checkParentPassword(password: string) {
  if (password.length < PARENT_PASSWORD_MIN) throw new HttpError(400, `Password must be at least ${PARENT_PASSWORD_MIN} characters`);
}

function body<S extends z.ZodTypeAny>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(400, result.error.issues[0]?.message || "Invalid request");
  }
  return result.data;
}

// ---------- routes ----------

// ---------- family goal: no Bad or Big Bad spins for N days wins a big prize ----------

const DAY_MS = 24 * 60 * 60 * 1000;

/** Full days the family has gone with no Bad or Big Bad spin. */
function streakDays(goal: FamilyGoal, now = Date.now()) {
  return Math.max(0, Math.floor((now - goal.streakStart.getTime()) / DAY_MS));
}

/** The family's goal being worked on, or the one they just won. Ended goals are history. */
async function currentGoal(familyId: number): Promise<FamilyGoal | undefined> {
  const [g] = await db.select().from(familyGoals)
    .where(and(eq(familyGoals.familyId, familyId), inArray(familyGoals.status, ["active", "won"])))
    .orderBy(desc(familyGoals.id)).limit(1);
  return g;
}

/** Everyone in the family who has a login: parents and kids. */
async function familyKidUsers(familyId: number) {
  const kids = await storage.getChildProfiles(familyId);
  return kids.map((k) => k.childUserId).filter((id): id is number => !!id);
}

/** Marks an active goal won once the streak is long enough, and tells everyone (once). */
async function settleGoal(goal: FamilyGoal | undefined): Promise<FamilyGoal | undefined> {
  if (!goal || goal.status !== "active" || streakDays(goal) < goal.days) return goal;
  const [won] = await db.update(familyGoals).set({ status: "won", wonAt: new Date() })
    .where(and(eq(familyGoals.id, goal.id), eq(familyGoals.status, "active"))).returning();
  if (!won) return (await db.select().from(familyGoals).where(eq(familyGoals.id, goal.id)))[0];
  const title = "You did it! 🎉🏆";
  const msg = `${won.days} days with no Bad spins. The family won: ${won.prize}!`;
  for (const id of await familyKidUsers(won.familyId)) notifyUser(id, title, msg, "success", "/", "familyGoal");
  void notifyParents(won.familyId, title, msg, "success", "/", "family");
  return won;
}

/**
 * A kid in the family got a Bad or Big Bad spin: the family streak starts over.
 * A goal that was already reached is won first, so a late reset can't take it away.
 */
async function resetFamilyStreak(familyId: number, child: ChildProfile) {
  const goal = await settleGoal(await currentGoal(familyId));
  if (!goal || goal.status !== "active") return;
  const days = streakDays(goal);
  await db.update(familyGoals).set({
    streakStart: new Date(),
    resets: sql`${familyGoals.resets} + 1`,
    bestDays: sql`greatest(${familyGoals.bestDays}, ${days})`,
    lastResetAt: new Date(),
    lastResetChildId: child.id,
  }).where(and(eq(familyGoals.id, goal.id), eq(familyGoals.status, "active")));
}

/** What the banner shows. Kids don't see who reset the streak. */
async function goalView(goal: FamilyGoal | undefined, user: User) {
  if (!goal) return null;
  const days = goal.status === "won" ? goal.days : Math.min(goal.days, streakDays(goal));
  let lastResetBy: string | null = null;
  if (user.role === "parent" && goal.lastResetChildId) {
    lastResetBy = (await storage.getChildProfile(goal.lastResetChildId))?.name ?? null;
  }
  return {
    id: goal.id, days: goal.days, prize: goal.prize, status: goal.status,
    streakDays: days, streakStart: goal.streakStart, resets: goal.resets,
    bestDays: Math.max(goal.bestDays, days), wonAt: goal.wonAt, createdAt: goal.createdAt,
    lastResetAt: goal.lastResetAt, lastResetBy,
  };
}

// ---------- monthly recap ----------

/** Prizes and chores marked done before this day have no completed_at, so the recap can't count them. */
async function doneTrackedSince(): Promise<string> {
  await db.insert(appSettings).values({ key: "recap_done_tracked_since", value: dayKeyOf(new Date()) }).onConflictDoNothing();
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, "recap_done_tracked_since"));
  return row.value;
}

let recapCheckedAt = 0;
let recapRunning = false;

/**
 * Once a month ends, tells each family (parents and kids) that its recap is ready.
 * Runs at most every 15 minutes (on a timer and when people use the app, since the
 * free server sleeps). Each family's month is sent once, even across restarts.
 */
async function sendMonthlyRecaps(force = false) {
  if (recapRunning || (!force && Date.now() - recapCheckedAt < 15 * 60 * 1000)) return;
  recapRunning = true;
  recapCheckedAt = Date.now();
  try {
    const month = shiftMonth(monthKeyOf(new Date()), -1);
    const since = await doneTrackedSince();
    const starters = await db.select().from(users).where(and(eq(users.role, "parent"), sql`${users.parentId} is null`));
    for (const family of starters) {
      const key = `recap_sent:${family.id}:${month}`;
      const [already] = await db.select().from(appSettings).where(eq(appSettings.key, key));
      if (already) continue;
      const kids = await storage.getChildProfiles(family.id);
      const recap = await buildRecap(kids, month, since);
      // Mark it sent first, so two servers (or a quick restart) never send it twice.
      const [claimed] = await db.insert(appSettings).values({ key, value: new Date().toISOString() }).onConflictDoNothing().returning();
      if (!claimed || !hasActivity(recap.family)) continue;
      const name = recap.label.split(" ")[0];
      const f = recap.family;
      const parts = [`${f.goodSpins} Good spin${f.goodSpins === 1 ? "" : "s"}`, `${f.badSpins + f.bigBadSpins} Bad`];
      if (f.allBadFreeDays) parts.push(`${f.allBadFreeDays} days with no Bad spins`);
      await notifyParents(family.id, `Your ${name} recap is ready 📊`, `${parts.join(", ")}. Tap to see how everyone did.`, "info", `/recap?month=${month}`, "recap");
      for (const kid of recap.kids) {
        const profile = kids.find((k) => k.id === kid.id);
        if (!profile?.childUserId || !hasActivity(kid.totals)) continue;
        notifyUser(profile.childUserId, `Your ${name} recap is ready 📊`,
          `${kid.totals.goodSpins} prize${kid.totals.goodSpins === 1 ? "" : "s"} won and ${kid.totals.badFreeDays} days with no Bad spins. Tap to see it.`,
          "info", `/recap?month=${month}`, "recap");
      }
    }
  } catch (err) {
    console.error("Monthly recap error:", err);
  } finally {
    recapRunning = false;
  }
}

export async function registerRoutes(app: Express, sessionMiddleware: RequestHandler): Promise<Server> {
  // ----- auth (public) -----

  /** Creates a parent (new family) or a child (linked by parent code) and logs them in. */
  async function createAccount(req: Request, data: {
    username: string; passwordHash: string | null; googleSub?: string | null; displayName?: string | null;
    role: "parent" | "child"; parentCode?: string | null; childProfileId?: string | number | null;
    guardianCode?: string | null; consent?: boolean | null;
    email?: string | null; notifyOnSpin?: boolean | null; notifyOnPending?: boolean | null;
  }) {
    if (data.role === "parent" && data.consent !== true) {
      throw new HttpError(400, "Please read the privacy notice and tick the box to agree.");
    }
    if (await storage.getUserByUsername(data.username)) {
      throw new UsernameTaken();
    }

    let parentId: number | null = null;
    let profile: ChildProfile | undefined;
    if (data.role === "child") {
      const code = normalizeCode(data.parentCode);
      const parent = code ? await storage.getParentByJoinCode(code) : undefined;
      if (!parent) throw new HttpError(400, "That kid code doesn't match a family");
      profile = data.childProfileId ? await storage.getChildProfile(Number(data.childProfileId)) : undefined;
      if (!profile || profile.userId !== parent.id || profile.childUserId) {
        throw new HttpError(400, "Please pick one of your parent's unclaimed child profiles");
      }
      // Nothing is stored about a kid who makes a login until a parent has agreed for them.
      if (!(await familyHasConsent(parent.id))) throw new HttpError(403, NEEDS_CONSENT);
      parentId = parent.id;
    }

    // A parent/guardian joining an existing family
    let joinedFamily: User | undefined;
    if (data.role === "parent" && data.guardianCode) {
      joinedFamily = await storage.getFamilyByGuardianCode(normalizeCode(data.guardianCode));
      if (!joinedFamily) throw new HttpError(400, "That parent invite code doesn't match. Ask for a new one.");
      parentId = joinedFamily.id;
    }

    let user: User;
    try {
      user = await storage.createUser({
        username: data.username,
        password: data.passwordHash,
        role: data.role,
        parentId,
        email: data.email || null,
        notifyOnSpin: data.notifyOnSpin ?? true,
        notifyOnPending: data.notifyOnPending ?? true,
      });
    } catch (err) {
      if (pgCode(err) === "23505") throw new UsernameTaken();
      throw err;
    }
    // Two people can pick the same kid at once: the first one gets the profile.
    if (profile && !(await storage.claimChildProfile(profile.id, user.id))) {
      await db.delete(users).where(eq(users.id, user.id));
      throw new HttpError(409, "Someone just made a login for that kid. Try signing in instead.");
    }
    if (data.googleSub || data.displayName) {
      user = (await storage.updateUser(user.id, { googleSub: data.googleSub ?? null, displayName: data.displayName ?? null })) || user;
    }
    if (data.role === "parent") {
      user = await recordConsent(user, data.googleSub ? "sign_up_google" : "sign_up");
    }

    if (joinedFamily) {
      void notifyParents(joinedFamily.id, "New parent in your family", `${user.displayName || user.username} joined and can now help run KidSpin.`, "info", "/", "family");
    } else if (profile) {
      void notifyParents(parentId, "Account linked", `${profile.name} made their own account and can now sign in.`, "info", "/", "family");
    } else {
      user = await ensureJoinCode(user);
      await storage.ensureFamilyDefaults(user.id);
      await storage.getConfiguration(user.id);
    }

    await startSession(req, user.id);
    return user;
  }

  app.post("/api/auth/register", wrap(async (req, res) => {
    registerLimit(clientIp(req));
    const data = body(registerSchema, req.body);
    if (data.role === "parent") checkParentPassword(data.password);
    const passwordHash = await hashPassword(data.password);
    let user: User | undefined;
    if (data.username) user = await createAccount(req, { ...data, username: data.username, passwordHash });
    else {
      if (data.role !== "child") throw new HttpError(400, "Username must be at least 3 characters");
      const profile = data.childProfileId ? await storage.getChildProfile(Number(data.childProfileId)) : undefined;
      // Two kids with the same name can sign up at the same moment, so a name that was just taken is picked again.
      for (let tries = 0; !user; tries++) {
        try {
          user = await createAccount(req, { ...data, username: await freeKidUsername(profile?.name || "kid"), passwordHash });
        } catch (err) {
          if (!(err instanceof UsernameTaken) || tries >= 5) throw err;
        }
      }
    }
    res.status(201).json(publicUser(user));
  }));

  // ----- Sign in with Google (OAuth 2.0 authorization-code flow) -----

  const google = {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    // Overridable only so the flow can be tested against a fake Google.
    authUrl: process.env.GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token",
    userInfoUrl: process.env.GOOGLE_USERINFO_URL || "https://openidconnect.googleapis.com/v1/userinfo",
  };
  const googleEnabled = () => !!(google.clientId && google.clientSecret);
  const appUrl = (req: Request) => (process.env.APP_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
  const googleRedirectUri = (req: Request) => `${appUrl(req)}/api/auth/google/callback`;

  // The iPhone and Android apps tag their requests "KidSpinApp" (mobile/capacitor.config.ts).
  // Google blocks its sign-in inside apps, so the Android app opens it in the phone's browser
  // and gets the result back through a one-time code (see /api/auth/google/app-exchange).
  // The iPhone app offers password sign-in only: Apple requires Sign in with Apple next to Google.
  const inNativeApp = (req: Request) => /\bKidSpinApp\b/.test(req.get("user-agent") || "");
  const inAndroidApp = (req: Request) => inNativeApp(req) && /\bAndroid\b/.test(req.get("user-agent") || "");
  const APP_RETURN_URL = "com.northernlogic.kidspin://auth";
  const appLoginKey = (code: string) => `app_login:${code}`;
  const b64urlSha256 = (text: string) => createHash("sha256").update(text).digest("base64url");
  const isChallenge = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);

  app.get("/api/auth/providers", (req, res) => {
    const android = inAndroidApp(req);
    res.json({ google: googleEnabled() && (!inNativeApp(req) || android), googleViaBrowser: android, passwordReset: mailReady() });
  });

  // The page's one small script, allowed by its fingerprint: the app's own policy blocks scripts written into a page.
  const BACK_SCRIPT = `setTimeout(function(){location.replace(document.getElementById("back").href)},150)`;
  const BACK_POLICY = `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'sha256-${createHash("sha256").update(BACK_SCRIPT).digest("base64")}'; base-uri 'none'; frame-ancestors 'none'`;

  /** Page the phone's browser lands on after Google: hands the one-time code back to the app. */
  function sendBackToApp(res: Response, params: Record<string, string>) {
    const target = `${APP_RETURN_URL}?${new URLSearchParams(params)}`;
    const safe = target.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    res.set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer").set("Content-Security-Policy", BACK_POLICY).type("html").send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Back to KidSpin</title>
<style>body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;background:#0B0B12;color:#fff;font-family:system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}
a{display:inline-block;background:#fff;color:#0B0B12;padding:14px 28px;border-radius:999px;font-weight:700;text-decoration:none}</style></head>
<body><img src="/icon.svg?v=3" alt="" width="96" height="96" style="border-radius:22%">
<p>${params.error ? "Google sign-in didn't finish." : "You're signed in with Google."}</p>
<a id="back" href="${safe}">Back to KidSpin</a>
<script>${BACK_SCRIPT}</script>
</body></html>`);
  }

  app.get("/api/auth/google", wrap(async (req, res) => {
    if (!googleEnabled()) throw new HttpError(404, "Sign in with Google isn't set up yet");
    const fromApp = req.query.app === "1";
    if (fromApp && !isChallenge(req.query.challenge)) throw new HttpError(400, "Please update the KidSpin app and try again");
    const mode = !fromApp && req.query.mode === "link" && req.session.userId ? "link" : "login";
    const state = randomBytes(24).toString("hex");
    req.session.oauthState = state;
    req.session.oauthMode = mode;
    if (fromApp) req.session.oauthAppChallenge = req.query.challenge as string;
    else delete req.session.oauthAppChallenge;
    await new Promise<void>((resolve, reject) => req.session.save((e) => (e ? reject(e) : resolve())));
    const params = new URLSearchParams({
      client_id: google.clientId!,
      redirect_uri: googleRedirectUri(req),
      response_type: "code",
      scope: "openid email profile",
      state,
      prompt: "select_account",
    });
    res.redirect(`${google.authUrl}?${params}`);
  }));

  app.get("/api/auth/google/callback", wrap(async (req, res) => {
    const appChallenge = req.session.oauthAppChallenge;
    const fail = (reason: string) => appChallenge
      ? sendBackToApp(res, { error: reason })
      : res.redirect(`/login?error=${encodeURIComponent(reason)}`);
    const { code, state, error } = req.query as Record<string, string | undefined>;
    const expected = req.session.oauthState;
    const mode = req.session.oauthMode || "login";
    delete req.session.oauthState;
    delete req.session.oauthMode;
    delete req.session.oauthAppChallenge;
    if (error) return fail("Google sign-in was cancelled.");
    if (!code || !state || !expected || state.length !== expected.length ||
        !timingSafeEqual(Buffer.from(state), Buffer.from(expected))) {
      return fail("That sign-in link expired. Please try again.");
    }

    const tokenRes = await fetch(google.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code, client_id: google.clientId!, client_secret: google.clientSecret!,
        redirect_uri: googleRedirectUri(req), grant_type: "authorization_code",
      }),
    });
    if (!tokenRes.ok) {
      console.error("Google token exchange failed:", tokenRes.status, await tokenRes.text().catch(() => ""));
      return fail("Google sign-in didn't work. Please try again.");
    }
    const { access_token } = (await tokenRes.json()) as { access_token?: string };
    const infoRes = await fetch(google.userInfoUrl, { headers: { Authorization: `Bearer ${access_token}` } });
    if (!infoRes.ok) return fail("Couldn't read your Google profile. Please try again.");
    const info = (await infoRes.json()) as { sub?: string; email?: string; email_verified?: boolean; name?: string };
    if (!info.sub) return fail("Couldn't read your Google profile. Please try again.");

    const [existing] = await db.select().from(users).where(eq(users.googleSub, info.sub));

    if (appChallenge) {
      // The Android app signs in inside its own screen, not in this browser, so hand it a
      // one-time code that only the app that started this (holding the PKCE verifier) can use.
      const pending = existing ? undefined : {
        sub: info.sub, email: info.email_verified ? info.email ?? null : null, name: info.name ?? null,
      };
      const oneTime = randomBytes(32).toString("base64url");
      const value = JSON.stringify({ challenge: appChallenge, exp: Date.now() + 5 * 60 * 1000, userId: existing?.id, pending });
      await db.delete(appSettings).where(and(
        sql`${appSettings.key} LIKE 'app_login:%'`,
        sql`(${appSettings.value}::json->>'exp')::bigint < ${Date.now()}`,
      ));
      await db.insert(appSettings).values({ key: appLoginKey(oneTime), value });
      await new Promise<void>((resolve, reject) => req.session.save((e) => (e ? reject(e) : resolve())));
      return sendBackToApp(res, { code: oneTime });
    }

    if (mode === "link" && req.session.userId) {
      if (existing && existing.id !== req.session.userId) {
        return res.redirect("/?google=" + encodeURIComponent("That Google account is already used by another login."));
      }
      await storage.updateUser(req.session.userId, { googleSub: info.sub });
      return res.redirect("/?google=linked");
    }

    if (existing) {
      await storage.updateUser(existing.id, { lastLogin: new Date() });
      await startSession(req, existing.id);
      return res.redirect("/");
    }

    // New person: remember who Google says they are, then ask parent or kid.
    req.session.googlePending = {
      sub: info.sub,
      email: info.email_verified ? info.email ?? null : null,
      name: info.name ?? null,
      at: Date.now(),
    };
    await new Promise<void>((resolve, reject) => req.session.save((e) => (e ? reject(e) : resolve())));
    res.redirect("/welcome");
  }));

  /** The Android app trades the one-time code (plus its PKCE verifier) for a session in its own screen. */
  app.post("/api/auth/google/app-exchange", wrap(async (req, res) => {
    codeLimit(clientIp(req));
    const { code, verifier } = body(z.object({
      code: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      verifier: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/),
    }), req.body);
    const expired = () => new HttpError(400, "That sign-in expired. Please tap Continue with Google again.");
    const [row] = await db.delete(appSettings).where(eq(appSettings.key, appLoginKey(code))).returning();
    if (!row) throw expired();
    const saved = JSON.parse(row.value) as {
      challenge: string; exp: number; userId?: number;
      pending?: { sub: string; email: string | null; name: string | null };
    };
    const got = Buffer.from(b64urlSha256(verifier));
    const want = Buffer.from(saved.challenge);
    if (saved.exp < Date.now() || got.length !== want.length || !timingSafeEqual(got, want)) throw expired();

    if (saved.userId) {
      const user = await storage.getUser(saved.userId);
      if (!user) throw expired();
      await storage.updateUser(user.id, { lastLogin: new Date() });
      await startSession(req, user.id);
      return res.json({ next: "/" });
    }
    if (!saved.pending) throw expired();
    req.session.googlePending = { ...saved.pending, at: Date.now() };
    await new Promise<void>((resolve, reject) => req.session.save((e) => (e ? reject(e) : resolve())));
    res.json({ next: "/welcome" });
  }));

  function pendingGoogle(req: Request) {
    const p = req.session.googlePending;
    if (!p || Date.now() - p.at > 30 * 60 * 1000) throw new HttpError(404, "Please sign in with Google again");
    return p;
  }

  app.get("/api/auth/google/pending", wrap(async (req, res) => {
    const p = pendingGoogle(req);
    const base = (p.name || p.email?.split("@")[0] || "user").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 20) || "user";
    let suggestion = base.length >= 3 ? base : `${base}123`;
    for (let i = 2; await storage.getUserByUsername(suggestion); i++) suggestion = `${base}${i}`;
    res.json({ name: p.name, email: p.email, suggestedUsername: suggestion });
  }));

  app.post("/api/auth/google/complete", wrap(async (req, res) => {
    registerLimit(clientIp(req));
    const p = pendingGoogle(req);
    const data = body(z.object({
      username: z.string().trim().min(3, "Username must be at least 3 characters").max(50),
      role: z.enum(["parent", "child"]),
      parentCode: z.string().optional().nullable(),
      childProfileId: z.union([z.string(), z.number()]).optional().nullable(),
      guardianCode: z.string().optional().nullable(),
      consent: z.boolean().optional().nullable(),
    }), req.body);
    const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.googleSub, p.sub));
    if (taken) throw new HttpError(409, "This Google account already has a login");
    const user = await createAccount(req, {
      ...data, passwordHash: null, googleSub: p.sub, displayName: p.name, email: p.email,
    });
    if (user.role === "parent" && p.email) await setConfirmedEmail(user.id, p.email); // Google already checked it
    res.status(201).json(publicUser(user));
  }));

  app.post("/api/auth/login", wrap(async (req, res) => {
    const { username, password } = body(
      z.object({ username: z.string().trim().min(1), password: z.string().min(1) }),
      req.body,
    );
    const ip = clientIp(req);
    const name = username.toLowerCase();
    loginLimit(`${ip}|${name}`);
    wrongByIp.check(ip);
    wrongByName.check(name);
    const user = await storage.getUserByUsername(username);
    if (user && !user.password) {
      throw new HttpError(401, "This account uses Sign in with Google. Tap \"Continue with Google\" instead.");
    }
    if (!user || !(await verifyPassword(password, user.password!))) {
      wrongByIp(ip);
      wrongByName(name);
      throw new HttpError(401, "Wrong username or password");
    }
    // Upgrade any old plain-text password on the way in.
    const updates: Partial<User> = { lastLogin: new Date() };
    if (!user.password!.startsWith("scrypt:")) updates.password = await hashPassword(password);
    const updated = (await storage.updateUser(user.id, updates)) || user;
    await startSession(req, user.id);
    res.json(publicUser(updated));
  }));

  // ----- forgotten password (parents) -----

  /** Runs after the answer has gone out, so how long it takes says nothing about who has an account. */
  async function sendResetLinks(email: string) {
    const parents = await parentsWithEmail(email);
    if (!parents.length) return;
    try {
      resetMailLimit(email);
    } catch {
      return;
    }
    const lines: MailLine[] = ["Someone asked to reset the password for your KidSpin account. If that was you, choose a new one here:"];
    for (const p of parents) {
      lines.push({ button: `New password for ${p.username}`, url: `${publicUrl()}/reset#${await newResetToken(p.id)}` });
    }
    lines.push("The link works once, for the next hour.", "If you didn't ask for this, you can ignore this email. Your password hasn't changed.");
    await sendMail(parents[0].email!, "Reset your KidSpin password", lines);
  }

  app.post("/api/auth/forgot", wrap(async (req, res) => {
    if (!mailReady()) throw new HttpError(404, "Password reset by email isn't set up on this site");
    forgotLimit(clientIp(req));
    const { email } = body(z.object({ email: z.string().trim().max(254).email("Enter your email address") }), req.body);
    // The same answer whether or not there's an account, so nobody can use this to find out who has one.
    res.json({ message: "If that address belongs to a parent's account, a link is on its way." });
    void sendResetLinks(cleanEmail(email)).catch((err) => console.error("Reset email failed:", err instanceof Error ? err.message : err));
  }));

  const linkExpired = () => new HttpError(410, "This link was already used or is too old. Please ask for a new one.");
  const tokenSchema = z.string().max(100);

  /** Which login a link is for, so the page can say so before they pick a password. */
  app.post("/api/auth/reset/check", wrap(async (req, res) => {
    resetTryLimit(clientIp(req));
    const { token } = body(z.object({ token: tokenSchema }), req.body);
    const user = await resetTokenUser(token);
    if (!user) throw linkExpired();
    res.json({ username: user.username });
  }));

  app.post("/api/auth/reset", wrap(async (req, res) => {
    resetTryLimit(clientIp(req));
    const { token, password } = body(z.object({ token: tokenSchema, password: z.string().max(200) }), req.body);
    checkParentPassword(password);
    if (!(await resetTokenUser(token))) throw linkExpired();
    const user = await spendResetToken(token, await hashPassword(password));
    if (!user) throw linkExpired();
    await signOutElsewhere(user.id);
    // The wrong guesses that led here shouldn't keep them out now.
    loginLimit.clear(`${clientIp(req)}|${user.username.toLowerCase()}`);
    wrongByName.clear(user.username.toLowerCase());
    res.json({ username: user.username });
    if (user.email) void sendMail(user.email, "Your KidSpin password was changed", [
      `The password for ${user.username} was just changed, and every device was signed out.`,
      "If that wasn't you, reset it again from the sign-in page and change the password of this email account too.",
    ]);
  }));

  app.post("/api/auth/logout", (req, res, next) => {
    req.session.destroy((err) => {
      if (err) return next(err);
      res.clearCookie("gsbs.sid");
      res.json({ message: "Logged out" });
    });
  });

  app.get("/api/auth/verify-parent-code", wrap(async (req, res) => {
    codeLimit(clientIp(req));
    const code = normalizeCode(req.query.code);
    const parent = code.length === 6 ? await storage.getParentByJoinCode(code) : undefined;
    if (!parent) throw new HttpError(404, "That kid code doesn't match a family");
    const unlinked = await storage.getUnlinkedChildProfiles(parent.id);
    res.json({
      valid: true,
      parentUsername: parent.username,
      unlinkedChildProfiles: unlinked.map((c) => ({ id: c.id, name: c.name, avatar: c.avatar })),
    });
  }));

  /** Kids in a family who already have a login (for "sign in with family code"). */
  app.get("/api/auth/family-kids", wrap(async (req, res) => {
    codeLimit(clientIp(req));
    const code = normalizeCode(req.query.code);
    const parent = code.length === 6 ? await storage.getParentByJoinCode(code) : undefined;
    if (!parent) throw new HttpError(404, "That code doesn't match a family");
    const kids = (await storage.getChildProfiles(parent.id)).filter((c) => c.childUserId);
    res.json({
      familyOf: parent.displayName || parent.username,
      kids: kids.map((c) => ({ id: c.id, name: c.name, avatar: c.avatar })),
    });
  }));

  /** Kid sign-in with family code + "which one are you" + PIN (their password). */
  app.post("/api/auth/kid-login", wrap(async (req, res) => {
    const data = body(z.object({
      code: z.string().min(1, "Enter your kid code"),
      childProfileId: z.coerce.number().int().positive("Pick your name").max(MAX_ID, "Pick your name"),
      pin: z.string().min(1, "Enter your PIN"),
    }), req.body);
    loginLimit(`${clientIp(req)}|kid:${data.childProfileId}`);
    const ip = clientIp(req);
    wrongByIp.check(ip);
    const parent = await storage.getParentByJoinCode(normalizeCode(data.code));
    const profile = await storage.getChildProfile(data.childProfileId);
    if (!parent || !profile || profile.userId !== parent.id || !profile.childUserId) {
      wrongByIp(ip);
      throw new HttpError(401, "Wrong kid code or PIN");
    }
    // Counted only with the right family code, so a stranger can't lock a kid out by guessing.
    kidPinLimit.check(String(profile.id));
    const user = await storage.getUser(profile.childUserId);
    if (!user || user.role !== "child") throw new HttpError(401, "Wrong kid code or PIN");
    if (!user.password) {
      throw new HttpError(401, "This account uses Sign in with Google. Tap \"Continue with Google\" instead.");
    }
    if (!(await verifyPassword(data.pin, user.password))) {
      wrongByIp(ip);
      kidPinLimit(String(profile.id));
      throw new HttpError(401, "Wrong kid code or PIN");
    }
    const updates: Partial<User> = { lastLogin: new Date() };
    if (!user.password.startsWith("scrypt:")) updates.password = await hashPassword(data.pin);
    const updated = (await storage.updateUser(user.id, updates)) || user;
    await startSession(req, user.id);
    res.json(publicUser(updated));
  }));

  app.get("/api/auth/verify-guardian-code", wrap(async (req, res) => {
    codeLimit(clientIp(req));
    const code = normalizeCode(req.query.code);
    const family = code.length === 8 ? await storage.getFamilyByGuardianCode(code) : undefined;
    if (!family) return res.json({ valid: false });
    res.json({ valid: true, familyOf: family.displayName || family.username });
  }));

  // Who is signed in, or null. Signed out is a normal answer here, not an error.
  app.get("/api/auth/me", (req, res, next) => (req.session.userId ? requireAuth(req, res, next) : void res.json(null)), wrap(async (req, res) => {
    const me = await ensureJoinCode(req.user!);
    const family = me.parentId ? await storage.getUser(me.parentId) : me;
    const [tips] = await db.select().from(appSettings).where(eq(appSettings.key, tipsSeenKey(me.id)));
    res.json({
      ...publicUser(me), joinCode: me.role === "parent" ? family?.joinCode ?? null : null, familyStarter: !me.parentId, tips: parseTips(tips?.value),
      // Parents who haven't agreed to the current privacy notice see it before anything else.
      consentNeeded: me.role === "parent" && (!me.consentAt || me.consentVersion !== CONSENT_VERSION),
      emailConfirmed: me.role === "parent" && (await emailConfirmed(me)),
    });
  }));

  // Everything below needs a logged-in user.
  app.use("/api", requireAuth);

  // A parent agrees to the privacy notice (signed-in parents who joined before it existed, or after it changed).
  app.post("/api/auth/consent", requireParent, wrap(async (req, res) => {
    const { version } = body(z.object({ agree: z.literal(true), version: z.string() }), req.body ?? {});
    if (version !== CONSENT_VERSION) throw new HttpError(409, "The privacy notice just changed. Please reload and read it again.");
    const user = await recordConsent(req.user!, "agree_again");
    res.json({ consentAt: user.consentAt ?? null, consentVersion: user.consentVersion ?? null });
  }));

  // Quick tips: each screen's tips show the first time it opens. Closing them marks that screen seen;
  // { off: true } turns all tips off; { reset: true } (Show tips again) forgets what was seen and turns them back on.
  const tipsBody = z.union([
    z.object({ page: z.enum(TIP_PAGES) }).strict(),
    z.object({ page: z.enum(TIP_PAGES).optional(), off: z.literal(true) }).strict(),
    z.object({ reset: z.literal(true) }).strict(),
  ]);
  app.post("/api/auth/tips-seen", wrap(async (req, res) => {
    const parsed = tipsBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: "Unknown tips change" });
    const key = tipsSeenKey(req.user!.id);
    const b = parsed.data;
    let next: TipsState = { seen: [], off: false };
    if (!("reset" in b)) {
      const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key));
      next = parseTips(row?.value);
      if (b.page) next = withSeen(next, b.page);
      if ("off" in b) next = { ...next, off: true };
    }
    const value = JSON.stringify(next);
    await db.insert(appSettings).values({ key, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } });
    res.json({ tips: next });
  }));

  // First-time setup guide: done (or skipped) sets the time; done=false shows it again.
  app.post("/api/auth/onboarding", requireParent, wrap(async (req, res) => {
    const { done } = body(z.object({ done: z.boolean() }), req.body ?? {});
    const user = await storage.updateUser(req.user!.id, { onboardedAt: done ? new Date() : null });
    res.json({ onboardedAt: user?.onboardedAt ?? null });
  }));

  // ----- family: parents & guardians -----

  async function ensureGuardianCode(familyId: number): Promise<string> {
    const starter = await storage.getUser(familyId);
    if (starter?.guardianCode) return starter.guardianCode;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return (await storage.updateUser(familyId, { guardianCode: newJoinCode(8) }))!.guardianCode!;
      } catch (err: any) {
        if (pgCode(err) !== "23505") throw err;
      }
    }
    throw new Error("Could not create a code");
  }

  app.get("/api/family", requireParent, wrap(async (req, res) => {
    const familyId = familyIdOf(req.user!);
    const parents = await familyParents(familyId);
    res.json({
      guardianCode: await ensureGuardianCode(familyId),
      parents: parents.map((p) => ({
        id: p.id, name: p.displayName || p.username, username: p.username,
        starter: p.id === familyId, you: p.id === req.user!.id,
      })),
    });
  }));

  app.post("/api/family/guardian-code", requireParent, wrap(async (req, res) => {
    const familyId = familyIdOf(req.user!);
    await storage.updateUser(familyId, { guardianCode: null });
    res.json({ guardianCode: await ensureGuardianCode(familyId) });
  }));

  // Remove another parent/guardian (or leave, if it's you). The family starter can't be removed.
  app.delete("/api/family/parents/:id", requireParent, wrap(async (req, res) => {
    const familyId = familyIdOf(req.user!);
    const target = await storage.getUser(parseId(req.params.id));
    if (!target || target.role !== "parent" || target.parentId !== familyId) {
      throw new HttpError(404, target?.id === familyId ? "The person who started the family can't be removed" : "Not in your family");
    }
    // They get an empty family of their own, so their login still works.
    await storage.updateUser(target.id, { parentId: null });
    await ensureJoinCode((await storage.getUser(target.id))!);
    await storage.ensureFamilyDefaults(target.id);
    await storage.getConfiguration(target.id);
    // The invite they joined with stops working, or they could walk straight back in.
    await storage.updateUser(familyId, { guardianCode: null });
    await ensureGuardianCode(familyId);
    res.json({ message: "Removed" });
  }));

  // Deleting your own login, from inside the app (app stores require this).
  app.post("/api/auth/delete-account", wrap(async (req, res) => {
    body(z.object({ confirm: z.literal(true) }), req.body ?? {});
    const user = req.user!;
    // Kids' logins belong to the family: a parent removes them (Home > tap the kid > Remove).
    if (user.role === "child") throw new HttpError(403, "Ask a parent to remove your login");
    if (user.role === "parent" && user.parentId == null) {
      const others = (await familyParents(user.id)).filter((p) => p.id !== user.id);
      if (others.length) {
        throw new HttpError(409, "Other parents are still in this family. Remove them under Setup > Parents and guardians first, or ask them to delete their own accounts.");
      }
    }
    const familyId = familyIdOf(user);
    const name = user.displayName || user.username;
    let removed: number[];
    try {
      removed = await storage.deleteAccount(user);
    } catch (err) {
      if (err instanceof Error && err.message === "account still has its own family") {
        throw new HttpError(409, "This account still has kids of its own. Remove them under Setup first.");
      }
      if (err instanceof Error && err.message === "family has other parents") {
        throw new HttpError(409, "Other parents are still in this family. Remove them under Setup > Parents and guardians first.");
      }
      throw err;
    }
    // Close their live connections on every device.
    for (const id of removed) {
      sockets.get(id)?.forEach((ws) => ws.close());
      sockets.delete(id);
    }
    if (familyId !== user.id) {
      notifyParents(familyId, "Account deleted", `${name} deleted their account and left the family.`);
    }
    req.session.destroy(() => {
      res.clearCookie("gsbs.sid");
      res.json({ message: "Account deleted" });
    });
  }));

  app.get("/api/push/key", (_req, res) => {
    res.json({ publicKey: pushPublicKey() });
  });

  app.post("/api/push/subscribe", wrap(async (req, res) => {
    const sub = body(z.object({
      endpoint: z.string().url().max(2000).refine(isPushServiceUrl, "That isn't a known push service"),
      keys: z.object({ p256dh: z.string().min(10).max(500), auth: z.string().min(4).max(200) }),
    }), req.body);
    await db.insert(pushSubscriptions)
      .values({ userId: req.user!.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId: req.user!.id, p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
    res.status(201).json({ message: "Notifications on" });
  }));

  app.post("/api/push/unsubscribe", wrap(async (req, res) => {
    const { endpoint } = body(z.object({ endpoint: z.string().max(2000) }), req.body);
    await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, req.user!.id)));
    res.json({ message: "Notifications off" });
  }));

  // Send a test notification to your own devices
  /** Turn kinds of phone notification on or off for yourself. */
  app.put("/api/auth/notify-prefs", wrap(async (req, res) => {
    const keys = NOTIFY_CATEGORIES.filter((c) => c.role === req.user!.role).map((c) => c.key) as [NotifyCategory, ...NotifyCategory[]];
    const changes = body(z.partialRecord(z.enum(keys), z.boolean()), req.body ?? {});
    const prefs = { ...(req.user!.notifyPrefs ?? {}), ...changes };
    const user = await storage.updateUser(req.user!.id, { notifyPrefs: prefs });
    res.json({ notifyPrefs: user?.notifyPrefs ?? prefs });
  }));

  app.post("/api/push/test", wrap(async (req, res) => {
    await sendPush([req.user!.id], { title: "KidSpin notifications are on ✅", body: "You'll get a heads-up like this when something needs you.", url: "/" });
    res.json({ message: "Sent" });
  }));

  app.post("/api/auth/google/unlink", wrap(async (req, res) => {
    if (!req.user!.password) throw new HttpError(400, "Set a password first, or you won't be able to sign in");
    res.json(publicUser((await storage.updateUser(req.user!.id, { googleSub: null }))!));
  }));

  // Set or change your own password (Google-only accounts can add one here)
  app.post("/api/auth/password", wrap(async (req, res) => {
    const data = body(z.object({
      currentPassword: z.string().optional(),
      newPassword: z.string().min(4, "Password or PIN must be at least 4 characters").max(200),
    }), req.body);
    const user = req.user!;
    if (user.role === "parent") checkParentPassword(data.newPassword);
    if (user.password && !(data.currentPassword && (await verifyPassword(data.currentPassword, user.password)))) {
      throw new HttpError(400, "Your current password is wrong");
    }
    await storage.updateUser(user.id, { password: await hashPassword(data.newPassword) });
    await dropResetLinks(user.id);
    await signOutElsewhere(user.id, req.sessionID);
    res.json({ message: "Password saved" });
  }));

  // ----- the email a parent can reset their password with -----

  /** Changing it is as good as changing the password, so it asks for the password first. */
  async function checkCurrentPassword(user: User, given?: string) {
    if (user.password && !(given && (await verifyPassword(given, user.password)))) throw new HttpError(400, "Your current password is wrong");
  }

  app.post("/api/auth/email", requireParent, wrap(async (req, res) => {
    if (!mailReady()) throw new HttpError(404, "Email isn't set up on this site");
    const user = req.user!;
    const { email, currentPassword } = body(z.object({
      email: z.string().trim().max(254).email("Enter your email address"), currentPassword: z.string().max(200).optional(),
    }), req.body);
    emailCodeLimit(String(user.id));
    emailCodeByIp(clientIp(req));
    await checkCurrentPassword(user, currentPassword);
    const sent = await sendMail(email, "Your KidSpin code", [
      "Type this code in KidSpin to use this email for resetting your password:",
      { code: await newEmailCode(user.id, email) },
      `It works for ${CODE_MINUTES} minutes. If you didn't ask for it, you can ignore this email.`,
    ]);
    if (!sent) throw new HttpError(502, "We couldn't send the email. Check the address and try again in a few minutes.");
    res.json({ sentTo: email });
  }));

  app.post("/api/auth/email/confirm", requireParent, wrap(async (req, res) => {
    const user = req.user!;
    const { code } = body(z.object({ code: z.string().trim().regex(/^\d{6}$/, "The code is 6 numbers") }), req.body);
    emailCodeTries(String(user.id));
    const email = await checkEmailCode(user.id, code);
    if (!email) throw new HttpError(400, "That code isn't right, or it's too old. Check the newest email.");
    const old = user.email && (await emailConfirmed(user)) && cleanEmail(user.email) !== cleanEmail(email) ? user.email : null;
    await setConfirmedEmail(user.id, email);
    emailCodeTries.clear(String(user.id));
    res.json({ email });
    if (old) void sendMail(old, "Your KidSpin email was changed", [
      `Password resets for ${user.username} no longer come to this address.`,
      "If that wasn't you, sign in to KidSpin and change your password and email now.",
    ]);
  }));

  app.post("/api/auth/email/remove", requireParent, wrap(async (req, res) => {
    const { currentPassword } = body(z.object({ currentPassword: z.string().max(200).optional() }), req.body ?? {});
    emailCodeByIp(clientIp(req));
    await checkCurrentPassword(req.user!, currentPassword);
    await removeEmail(req.user!.id);
    res.json({ message: "Email removed" });
  }));

  // Parent: get a fresh join code (the old one stops working)
  app.post("/api/auth/join-code", requireParent, wrap(async (req, res) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const updated = await storage.updateUser(familyIdOf(req.user!), { joinCode: newJoinCode() });
        return res.json({ joinCode: updated!.joinCode });
      } catch (err: any) {
        if (pgCode(err) !== "23505") throw err;
      }
    }
    throw new Error("Could not create a join code");
  }));

  // Parent: set a new password for one of their child accounts
  app.post("/api/children/:id/password", requireParent, wrap(async (req, res) => {
    const child = await loadChild(req.user!, parseId(req.params.id));
    if (!child.childUserId) throw new HttpError(400, "This child hasn't made an account yet");
    const { password } = body(z.object({ password: z.string().min(4, "Password must be at least 4 characters").max(200) }), req.body);
    await storage.updateUser(child.childUserId, { password: await hashPassword(password) });
    await signOutElsewhere(child.childUserId);
    res.json({ message: "Password updated" });
  }));

  app.get("/api/auth/me/profile", wrap(async (req, res) => {
    if (req.user!.role !== "child") throw new HttpError(404, "No child profile for this account");
    const profile = await storage.getChildProfileByUserId(req.user!.id);
    if (!profile) throw new HttpError(404, "No child profile linked to this account");
    res.json(profile);
  }));

  // A kid can change (or clear) their own picture. Only uploaded photos are allowed
  // here, never links, and only on the profile tied to this login.
  app.put("/api/auth/me/avatar", requireChild, wrap(async (req, res) => {
    const data = body(z.object({
      avatar: z.string().max(400_000, "That picture is too large")
        .refine((v) => v.startsWith("data:image/"), "Please pick a picture file")
        .nullable(),
    }), req.body);
    const profile = await storage.getChildProfileByUserId(req.user!.id);
    if (!profile) throw new HttpError(404, "No child profile linked to this account");
    const updated = await storage.updateChildProfile(profile.id, { avatar: data.avatar });
    void notifyParents(profile.userId, "New picture", `${profile.name} ${data.avatar ? "changed" : "removed"} their picture.`, "info");
    res.json(updated);
  }));

  // ----- children -----

  app.get("/api/children", wrap(async (req, res) => {
    const user = req.user!;
    if (user.role === "parent") return res.json(await storage.getChildProfiles(familyIdOf(user)));
    const own = await storage.getChildProfileByUserId(user.id);
    res.json(own ? [own] : []);
  }));

  app.get("/api/children/:id", wrap(async (req, res) => {
    res.json(await loadChild(req.user!, parseId(req.params.id)));
  }));

  app.post("/api/children", requireParent, wrap(async (req, res) => {
    if (!(await familyHasConsent(familyIdOf(req.user!)))) throw new HttpError(403, "Please agree to the privacy notice before adding kids.");
    const data = body(z.object({ name: z.string().trim().min(1, "Name is required").max(50), avatar: avatarSchema }), req.body);
    const child = await storage.createChildProfile({ name: data.name, avatar: data.avatar ?? null, userId: familyIdOf(req.user!) });
    res.status(201).json(child);
  }));

  app.put("/api/children/:id", requireParent, wrap(async (req, res) => {
    const child = await loadChild(req.user!, parseId(req.params.id));
    const data = body(z.object({
      name: z.string().trim().min(1).max(50).optional(),
      avatar: avatarSchema,
      active: z.boolean().optional(),
    }), req.body);
    res.json(await storage.updateChildProfile(child.id, data));
  }));

  app.delete("/api/children/:id", requireParent, wrap(async (req, res) => {
    const child = await loadChild(req.user!, parseId(req.params.id));
    const kidLogin = child.childUserId ? await storage.getUser(child.childUserId) : undefined;
    await storage.deleteChildProfile(child.id);
    // Their login goes too, and every device they're signed in on is signed out.
    if (kidLogin?.role === "child") {
      await storage.deleteAccount(kidLogin);
      sockets.get(kidLogin.id)?.forEach((ws) => ws.close());
      sockets.delete(kidLogin.id);
    }
    res.json({ message: "Child deleted" });
  }));

  app.get("/api/children/:id/pending", wrap(async (req, res) => {
    const child = await loadChild(req.user!, parseId(req.params.id));
    res.json(await storage.getPendingForChildren([child.id]));
  }));

  app.get("/api/children/:id/gooddays", requireParent, wrap(async (req, res) => {
    const child = await loadChild(req.user!, parseId(req.params.id));
    res.json(await storage.getGoodDayLogs(child.id));
  }));

  app.post("/api/children/:id/goodday", requireParent, wrap(async (req, res) => {
    const child = await loadChild(req.user!, parseId(req.params.id));
    const required = await goodDaysRequiredFor(familyIdOf(req.user!));
    const tz = requestTimeZone(req);
    const { day = todayKey(tz) } = body(z.object({ day: dayKeySchema.optional() }), req.body ?? {});
    checkLoggableDay(day, tz);

    try {
      const result = await db.transaction(async (tx) => {
        const [log] = await tx.insert(goodDayLog).values({ childId: child.id, userId: req.user!.id, day }).returning();
        await tx.update(childProfiles).set({ goodDayCount: sql`${childProfiles.goodDayCount} + 1` })
          .where(eq(childProfiles.id, child.id));
        const { child: updated, newSpins } = await settleSpins(tx, child.id, required);
        return { log, child: updated, isSpinAvailable: newSpins > 0 };
      });

      if (req.query.skipNotifications !== "true") {
        notifyUser(
          child.childUserId,
          result.isSpinAvailable ? "You earned a spin! 🎉" : "Good day! ⭐",
          result.isSpinAvailable
            ? "Open KidSpin to spin the Good wheel."
            : `${result.child.goodDayCount} of ${required} good days toward your next spin.`,
          "goodDay",
          result.isSpinAvailable ? "/spin" : "/",
          "spins",
        );
      }
      res.status(201).json({
        ...result,
        message: result.isSpinAvailable ? `${child.name} earned a spin!` : "Good day logged",
      });
    } catch (err: any) {
      if (pgCode(err) === "23505") {
        throw new HttpError(409, day === todayKey(tz) ? "Already logged a good day today" : `Already logged a good day on ${day}`);
      }
      throw err;
    }
  }));

  // Undo a good day logged by mistake. If it had just turned into a spin, the spin goes back too.
  app.delete("/api/children/:id/goodday/:day", requireParent, wrap(async (req, res) => {
    const child = await loadChild(req.user!, parseId(req.params.id));
    const day = body(dayKeySchema, req.params.day);
    const required = await goodDaysRequiredFor(familyIdOf(req.user!));
    const updated = await db.transaction(async (tx) => {
      const [removed] = await tx.delete(goodDayLog)
        .where(and(eq(goodDayLog.childId, child.id), eq(goodDayLog.day, day))).returning();
      if (!removed) throw new HttpError(404, "No good day logged on that day");
      const [current] = await tx.select().from(childProfiles).where(eq(childProfiles.id, child.id)).for("update");
      if (current.goodDayCount > 0) {
        const [c] = await tx.update(childProfiles).set({ goodDayCount: current.goodDayCount - 1 })
          .where(eq(childProfiles.id, child.id)).returning();
        return c;
      }
      const waiting = await storage.countPendingGoodRequests(child.id);
      if (current.earnedSpins - waiting <= 0) {
        throw new HttpError(409, "That good day already became a spin that was used, so it can't be undone");
      }
      const [c] = await tx.update(childProfiles)
        .set({ earnedSpins: current.earnedSpins - 1, goodDayCount: required - 1 })
        .where(eq(childProfiles.id, child.id)).returning();
      return c;
    });
    res.json(updated);
  }));

  app.post("/api/children/:id/badspin", requireParent, wrap(async (req, res) => {
    const child = await loadChild(req.user!, parseId(req.params.id));
    res.json(await storage.updateChildProfile(child.id, { goodDayCount: 0, lastBadSpinDate: new Date() }));
  }));

  app.post("/api/children/:id/reset-spins", requireParent, wrap(async (req, res) => {
    const child = await loadChild(req.user!, parseId(req.params.id));
    res.json(await storage.updateChildProfile(child.id, { earnedSpins: 0 }));
  }));

  app.put("/api/children/:id/statistics", requireParent, wrap(async (req, res) => {
    const child = await loadChild(req.user!, parseId(req.params.id));
    const optDate = z.union([z.string(), z.null()]).optional()
      .transform((v) => (v === undefined ? undefined : v === null || v === "" ? null : new Date(v)));
    const data = body(z.object({
      goodDayCount: z.coerce.number().int().min(0).max(1000).optional(),
      earnedSpins: z.coerce.number().int().min(0).max(1000).optional(),
      createdAt: optDate,
      lastBadSpinDate: optDate,
      lastGoodSpinDate: optDate,
    }), req.body);
    const updates: Partial<ChildProfile> = {};
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) continue;
      if (v instanceof Date && isNaN(v.getTime())) throw new HttpError(400, `Invalid date for ${k}`);
      if (k === "createdAt" && v === null) continue;
      (updates as any)[k] = v;
    }
    await storage.updateChildProfile(child.id, updates);
    // Reaching the good-day goal by editing the count still earns the spin(s).
    const { child: updated, newSpins } = await settleSpins(db, child.id, await goodDaysRequiredFor(familyIdOf(req.user!)));
    if (newSpins > 0) notifyUser(child.childUserId, "You earned a spin! 🎉", "Open KidSpin to spin the Good wheel.", "goodDay", "/spin", "spins");
    res.json(updated);
  }));

  // ----- consequences (the family's wheels) -----

  app.get("/api/consequences", wrap(async (req, res) => {
    const type = typeof req.query.type === "string" ? body(typeSchema, req.query.type) : undefined;
    res.json(await storage.getConsequences(familyIdOf(req.user!), type));
  }));

  app.post("/api/consequences", requireParent, wrap(async (req, res) => {
    const data = body(z.object({
      text: z.string().trim().min(1, "Text is required").max(200),
      type: typeSchema,
      section: z.coerce.number().int().min(1).max(50).optional(),
    }), req.body);
    const existing = await storage.getConsequences(familyIdOf(req.user!), data.type);
    const section = data.section ?? (existing.reduce((m, c) => Math.max(m, c.section), 0) + 1);
    res.status(201).json(await storage.createConsequence({ ...data, section, userId: familyIdOf(req.user!) }));
  }));

  async function loadConsequence(user: User, id: number) {
    const c = await storage.getConsequence(id);
    if (!c || c.userId !== familyIdOf(user)) throw new HttpError(404, "Consequence not found");
    return c;
  }

  app.put("/api/consequences/:id", requireParent, wrap(async (req, res) => {
    const c = await loadConsequence(req.user!, parseId(req.params.id));
    const data = body(z.object({
      text: z.string().trim().min(1).max(200).optional(),
      type: typeSchema.optional(),
      section: z.coerce.number().int().min(1).max(50).optional(),
    }), req.body);
    res.json(await storage.updateConsequence(c.id, data));
  }));

  app.delete("/api/consequences/:id", requireParent, wrap(async (req, res) => {
    const c = await loadConsequence(req.user!, parseId(req.params.id));
    await storage.deleteConsequence(c);
    res.json({ message: "Consequence deleted" });
  }));

  // ----- earned / pending consequences -----

  app.get("/api/pending", wrap(async (req, res) => {
    res.json(await storage.getPendingForChildren(await myChildIds(req.user!)));
  }));

  app.post("/api/pending", requireParent, wrap(async (req, res) => {
    const data = body(z.object({
      consequenceId: idSchema.optional().nullable(),
      text: z.string().trim().min(1).max(200),
      type: typeSchema,
      section: z.coerce.number().int().min(0).max(50).default(0),
      childId: idSchema,
    }), req.body);
    const child = await loadChild(req.user!, data.childId);
    if (data.consequenceId) await loadConsequence(req.user!, data.consequenceId);
    const p = await storage.addPending({ ...data, section: data.section ?? 0, consequenceId: data.consequenceId ?? null, childId: child.id, userId: req.user!.id });
    if (data.type !== "good") await resetFamilyStreak(familyIdOf(req.user!), child);
    notifyUser(child.childUserId, "Added to your list", p.text, "info", "/todos", "list");
    res.status(201).json(p);
  }));

  async function loadPending(user: User, id: number) {
    const p = await storage.getPending(id);
    if (!p) throw new HttpError(404, "Not found");
    await loadChild(user, p.childId);
    return p;
  }

  app.post("/api/pending/:id/complete", requireParent, wrap(async (req, res) => {
    const p = await loadPending(req.user!, parseId(req.params.id));
    const first = await storage.completePending(p.id);
    if (first && p.kidDoneAt) {
      const child = await storage.getChildProfile(p.childId);
      notifyUser(child?.childUserId, "Checked off! ✓", `Your parent agreed "${p.text}" is done.`, "success", "/todos", "prizes");
    }
    res.json({ message: "Marked complete" });
  }));

  // A kid says a chore is done. It stays on the list until a parent agrees (complete) or says "Not yet".
  app.post("/api/pending/:id/did-it", requireChild, wrap(async (req, res) => {
    const p = await loadPending(req.user!, parseId(req.params.id));
    if (p.type === "good") throw new HttpError(400, "Only a parent can check off a prize");
    didItLimit.check(String(req.user!.id));
    const [updated] = await db.update(pendingConsequences).set({ kidDoneAt: new Date(), sentBackAt: null })
      .where(and(eq(pendingConsequences.id, p.id), eq(pendingConsequences.completed, false), isNull(pendingConsequences.kidDoneAt))).returning();
    if (!updated) throw new HttpError(409, "Your parent already knows about this one");
    didItLimit(String(req.user!.id));
    const child = await loadChild(req.user!, p.childId);
    void notifyParents(child.userId, `${child.name} says it's done`, `"${p.text}". Tap to answer Done or Not yet.`, "success", NEEDS_OK_URL, "requests");
    res.json(updated);
  }));

  // The kid tapped it by mistake.
  app.post("/api/pending/:id/did-it/undo", requireChild, wrap(async (req, res) => {
    const p = await loadPending(req.user!, parseId(req.params.id));
    const [updated] = await db.update(pendingConsequences).set({ kidDoneAt: null })
      .where(and(eq(pendingConsequences.id, p.id), eq(pendingConsequences.completed, false), isNotNull(pendingConsequences.kidDoneAt))).returning();
    if (!updated) throw new HttpError(409, "Your parent already answered this one");
    res.json(updated);
  }));

  app.post("/api/pending/:id/not-yet", requireParent, wrap(async (req, res) => {
    const p = await loadPending(req.user!, parseId(req.params.id));
    const [updated] = await db.update(pendingConsequences).set({ kidDoneAt: null, sentBackAt: new Date() })
      .where(and(eq(pendingConsequences.id, p.id), eq(pendingConsequences.completed, false), isNotNull(pendingConsequences.kidDoneAt))).returning();
    if (!updated) throw new HttpError(409, "This was already answered");
    const child = await loadChild(req.user!, p.childId);
    notifyUser(child.childUserId, "Not done yet", `Your parent says "${p.text}" needs a bit more. Finish it, then tap I did it again.`, "warning", "/todos", "prizes");
    res.json(updated);
  }));

  app.delete("/api/pending/:id", requireParent, wrap(async (req, res) => {
    const p = await loadPending(req.user!, parseId(req.params.id));
    await storage.deletePending(p.id);
    res.json({ message: "Deleted" });
  }));

  app.delete("/api/pending", requireParent, wrap(async (req, res) => {
    // ?child=ID clears one kid's list, otherwise every kid's.
    const kid = req.query.child === undefined ? null : await loadChild(req.user!, parseId(String(req.query.child)));
    await storage.deletePendingForChildren(kid ? [kid.id] : await myChildIds(req.user!));
    res.json({ message: "Cleared" });
  }));

  // ----- configuration -----

  app.get("/api/config", wrap(async (req, res) => {
    res.json(await storage.getConfiguration(familyIdOf(req.user!)));
  }));

  app.post("/api/config", requireParent, wrap(async (req, res) => {
    const data = body(z.object({
      wheelSettings: z.record(z.string(), z.unknown()).refine((v) => JSON.stringify(v).length <= 20_000, "Those wheel settings are too big").optional(),
      notificationTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
      goodDaysRequired: z.coerce.number().int().min(1).max(60).optional(),
      tradeSpinsRequired: z.coerce.number().int().min(1).max(20).optional(),
      notificationsEnabled: z.boolean().optional(),
    }), req.body);
    const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    const saved = await storage.saveConfiguration(familyIdOf(req.user!), clean);
    // Lowering the goal can mean some kids have already reached it.
    if (data.goodDaysRequired) {
      for (const c of await storage.getChildProfiles(familyIdOf(req.user!))) {
        const { newSpins } = await withChild(c.id, (tx) => settleSpins(tx, c.id, saved.goodDaysRequired));
        if (newSpins > 0) notifyUser(c.childUserId, "You earned a spin! 🎉", "Open KidSpin to spin the Good wheel.", "goodDay", "/spin", "spins");
      }
    }
    res.json(saved);
  }));

  // ----- spins (server picks the result) -----

  /** Earned spins not already tied up in a waiting request */
  async function availableGoodSpins(child: ChildProfile, tx?: ChildTx) {
    return child.earnedSpins - (await storage.countPendingGoodRequests(child.id, tx));
  }

  app.post("/api/spins", wrap(async (req, res) => {
    const user = req.user!;
    const data = body(z.object({ type: typeSchema, childId: idSchema.optional() }), req.body);

    let child: ChildProfile;
    if (user.role === "child") {
      const own = await storage.getChildProfileByUserId(user.id);
      if (!own) throw new HttpError(404, "No child profile linked to this account");
      child = own;
      if (data.type !== "good") return res.json(await spinAssigned(user, own, data.type));
    } else {
      if (!data.childId) throw new HttpError(400, "Pick a child first");
      child = await loadChild(user, data.childId);
    }

    const options = await storage.getConsequences(familyIdOf(user), data.type);
    if (options.length === 0) throw new HttpError(400, `There are no ${data.type} consequences on this wheel yet`);
    const pick = options[randomInt(options.length)];

    const spin = await withChild(child.id, async (tx, fresh) => {
      if (data.type === "good" && (await availableGoodSpins(fresh, tx)) <= 0) {
        throw new HttpError(403, "No earned spins available");
      }
      // Every spin is a fresh random pick, and a kid's result locks in when the wheel
      // stops: they send it to a parent, or ask a parent for a respin. No re-rolling.
      if (user.role === "child" && (await storage.getLockedGoodSpin(child.id, user.id, tx))) {
        throw new HttpError(409, "You already won a prize. Ask your parent for it, or ask to spin again.");
      }
      return storage.createSpin({
        id: nanoid(21),
        familyId: familyIdOf(user),
        childId: child.id,
        createdBy: user.id,
        type: pick.type,
        section: pick.section,
        consequenceId: pick.id,
        text: pick.text,
      }, tx);
    });

    res.json({
      spinId: spin.id, type: spin.type, section: spin.section,
      consequence: { id: pick.id, text: pick.text, type: pick.type, section: pick.section },
    });
  }));

  /** Parent keeps a spin result: it goes straight onto the child's earned list. */
  app.post("/api/spins/:id/accept", requireParent, wrap(async (req, res) => {
    const user = req.user!;
    const { reason } = body(z.object({ reason: z.string().trim().max(200).optional() }), req.body ?? {});
    const spin = await storage.getSpin(req.params.id);
    if (!spin || spin.familyId !== familyIdOf(user) || spin.createdBy !== user.id) throw new HttpError(404, "Spin not found");
    const child = await loadChild(user, spin.childId);

    let usedOwed = false; // a Bad spin given earlier already restarted the family streak
    const pending = await db.transaction(async (tx) => {
      const [claimed] = await tx.update(spins).set({ status: "accepted" })
        .where(and(eq(spins.id, spin.id), eq(spins.status, "open"))).returning();
      if (!claimed) throw new HttpError(409, "This spin was already used");

      if (spin.type === "good") {
        const waiting = await storage.countPendingGoodRequests(child.id, tx);
        const [used] = await tx.update(childProfiles)
          .set({ earnedSpins: sql`${childProfiles.earnedSpins} - 1`, lastGoodSpinDate: new Date() })
          .where(and(eq(childProfiles.id, child.id), gt(childProfiles.earnedSpins, waiting)))
          .returning();
        if (!used) throw new HttpError(409, "No earned spins available");
      } else {
        await tx.update(childProfiles).set({ lastBadSpinDate: new Date() }).where(eq(childProfiles.id, child.id));
        // Spinning it together with the kid uses up a Bad spin you gave them earlier.
        const [owed] = await tx.select({ id: assignedSpins.id }).from(assignedSpins)
          .where(and(eq(assignedSpins.childId, child.id), eq(assignedSpins.type, spin.type), eq(assignedSpins.status, "waiting")))
          .orderBy(assignedSpins.createdAt).limit(1);
        usedOwed = !!owed;
        if (owed) await tx.update(assignedSpins).set({ status: "spun", spinId: spin.id, doneAt: new Date() }).where(eq(assignedSpins.id, owed.id));
      }

      if (isMercy(spin.text)) return null; // nothing to do, so nothing on the list
      const [p] = await tx.insert(pendingConsequences).values({
        consequenceId: spin.consequenceId, text: spin.text, type: spin.type, section: spin.section,
        childId: child.id, userId: user.id,
      }).returning();
      return p;
    });

    if (spin.type !== "good" && !usedOwed) await resetFamilyStreak(familyIdOf(user), child);
    notifyUser(child.childUserId, spin.type === "good" ? "You won a prize!" : pending ? "Added to your list" : "Lucky spin!", reason ? `${spin.text} (for: ${reason})` : spin.text, spin.type === "good" ? "success" : "warning", "/todos", "list");
    res.status(201).json(pending ?? { added: false });
  }));

  /**
   * A kid spins a Bad or Big Bad spin a parent gave them. The result is locked in as soon as
   * the server picks it (no re-rolling, nothing to approve): it goes straight onto their list.
   */
  async function spinAssigned(user: User, child: ChildProfile, type: "bad" | "fighting") {
    const options = await storage.getConsequences(familyIdOf(user), type);
    if (options.length === 0) throw new HttpError(400, `There are no ${type === "bad" ? "Bad" : "Big Bad"} consequences on this wheel yet`);
    const pick = options[randomInt(options.length)];
    const spinId = nanoid(21);

    const { pending, assigned } = await db.transaction(async (tx) => {
      const [next] = await tx.select().from(assignedSpins)
        .where(and(eq(assignedSpins.childId, child.id), eq(assignedSpins.type, type), eq(assignedSpins.status, "waiting")))
        .orderBy(assignedSpins.createdAt).limit(1);
      if (!next) throw new HttpError(403, `You don't have a ${type === "bad" ? "Bad" : "Big Bad"} spin to do`);
      const [claimed] = await tx.update(assignedSpins).set({ status: "spun", spinId, doneAt: new Date() })
        .where(and(eq(assignedSpins.id, next.id), eq(assignedSpins.status, "waiting"))).returning();
      if (!claimed) throw new HttpError(409, "This spin was already used");
      await tx.insert(spins).values({
        id: spinId, familyId: familyIdOf(user), childId: child.id, createdBy: user.id,
        type: pick.type, section: pick.section, consequenceId: pick.id, text: pick.text, status: "accepted",
      });
      await tx.update(childProfiles).set({ lastBadSpinDate: new Date() }).where(eq(childProfiles.id, child.id));
      if (isMercy(pick.text)) return { pending: null, assigned: claimed };
      const [p] = await tx.insert(pendingConsequences).values({
        consequenceId: pick.id, text: pick.text, type: pick.type, section: pick.section,
        childId: child.id, userId: claimed.assignedBy,
      }).returning();
      return { pending: p, assigned: claimed };
    });

    const wheel = type === "bad" ? "Bad" : "Big Bad";
    void notifyParents(child.userId, `${child.name} spun the ${wheel} wheel`, `Landed on "${pick.text}"${assigned.reason ? ` (for: ${assigned.reason})` : ""}. ${pending ? "It's on their list." : "Nothing goes on their list."}`, "info", `/todos?child=${child.id}`, "kidSpins");
    return {
      spinId, type: pick.type, section: pick.section, locked: true, pendingId: pending?.id ?? null,
      consequence: { id: pick.id, text: pick.text, type: pick.type, section: pick.section },
    };
  }

  // ----- Bad / Big Bad spins a parent gives a kid to spin themselves -----

  /** Waiting spins: a kid sees their own, a parent sees the whole family's. */
  app.get("/api/assigned-spins", wrap(async (req, res) => {
    const ids = await myChildIds(req.user!);
    if (ids.length === 0) return res.json([]);
    res.json(await db.select().from(assignedSpins)
      .where(and(inArray(assignedSpins.childId, ids), eq(assignedSpins.status, "waiting")))
      .orderBy(assignedSpins.createdAt));
  }));

  app.post("/api/children/:id/assign-spin", requireParent, wrap(async (req, res) => {
    const child = await loadChild(req.user!, parseId(req.params.id));
    const data = body(z.object({
      type: z.enum(["bad", "fighting"]),
      reason: z.string().trim().max(200).optional(),
      count: z.coerce.number().int().min(1).max(5).default(1),
    }), req.body ?? {});
    const options = await storage.getConsequences(familyIdOf(req.user!), data.type);
    if (options.length === 0) throw new HttpError(400, `Add some ${data.type === "bad" ? "Bad" : "Big Bad"} consequences in Setup first`);
    const rows = await withChild(child.id, async (tx) => {
      const waiting = await tx.select({ id: assignedSpins.id }).from(assignedSpins)
        .where(and(eq(assignedSpins.childId, child.id), eq(assignedSpins.status, "waiting")));
      if (waiting.length + data.count > 10) throw new HttpError(409, `${child.name} already has ${waiting.length} spins waiting`);
      return tx.insert(assignedSpins).values(
        Array.from({ length: data.count }, () => ({ childId: child.id, type: data.type, reason: data.reason || null, assignedBy: req.user!.id })),
      ).returning();
    });
    await resetFamilyStreak(familyIdOf(req.user!), child);
    const wheel = data.type === "bad" ? "Bad" : "Big Bad";
    const what = data.count > 1 ? `${data.count} ${wheel} spins` : `a ${wheel} spin`;
    notifyUser(
      child.childUserId,
      data.type === "bad" ? `Uh-oh. You got ${what}` : `Uh-oh. You got ${what} 😬`,
      `${data.reason ? `For: ${data.reason}. ` : ""}Open KidSpin to spin it.`,
      "warning",
      `/spin?type=${data.type}`,
      "badSpins",
    );
    res.status(201).json(rows);
  }));

  /** A parent takes back a spin that hasn't been spun yet. */
  app.delete("/api/assigned-spins/:id", requireParent, wrap(async (req, res) => {
    const [a] = await db.select().from(assignedSpins).where(eq(assignedSpins.id, parseId(req.params.id)));
    if (!a) throw new HttpError(404, "Not found");
    const child = await loadChild(req.user!, a.childId);
    const [updated] = await db.update(assignedSpins).set({ status: "cancelled", doneAt: new Date() })
      .where(and(eq(assignedSpins.id, a.id), eq(assignedSpins.status, "waiting"))).returning();
    if (!updated) throw new HttpError(409, "That spin was already used");
    notifyUser(child.childUserId, "You're off the hook", `Your parent took back a ${a.type === "bad" ? "Bad" : "Big Bad"} spin.`, "success", "/", "badSpins");
    res.json(updated);
  }));

  // ----- respins: a kid's Good spin is locked in; a parent can let them spin again -----

  /** The kid's locked-in Good spin that hasn't been sent yet (or is waiting on a respin answer). */
  app.get("/api/spins/locked", requireChild, wrap(async (req, res) => {
    const own = await storage.getChildProfileByUserId(req.user!.id);
    const s = own ? await storage.getLockedGoodSpin(own.id, req.user!.id) : undefined;
    res.json(s ? {
      spinId: s.id, type: s.type, section: s.section, status: s.status,
      consequence: { id: s.consequenceId, text: s.text, type: s.type, section: s.section },
    } : null);
  }));

  app.post("/api/spins/:id/respin-request", requireChild, wrap(async (req, res) => {
    const user = req.user!;
    const spin = await storage.getSpin(req.params.id);
    if (!spin || spin.createdBy !== user.id || spin.type !== "good") throw new HttpError(404, "Spin not found");
    const child = await loadChild(user, spin.childId);
    const [updated] = await db.update(spins).set({ status: "respin_asked" })
      .where(and(eq(spins.id, spin.id), eq(spins.status, "open"))).returning();
    if (!updated) throw new HttpError(409, "You already asked, or this spin was sent");
    void notifyParents(child.userId, `${child.name} wants to respin`, `They landed on "${spin.text}" and are asking to spin again. Tap to answer.`, "spin", NEEDS_OK_URL, "requests");
    res.json({ status: updated.status });
  }));

  app.get("/api/respin-requests/pending", requireParent, wrap(async (req, res) => {
    const children = await storage.getChildProfiles(familyIdOf(req.user!));
    if (children.length === 0) return res.json([]);
    const names = new Map(children.map((c) => [c.id, c.name]));
    const rows = await db.select().from(spins)
      .where(and(inArray(spins.childId, children.map((c) => c.id)), eq(spins.status, "respin_asked")))
      .orderBy(desc(spins.createdAt));
    res.json(rows.map((r) => ({ spinId: r.id, childId: r.childId, text: r.text, createdAt: r.createdAt, childName: names.get(r.childId) ?? null })));
  }));

  /** Yes: the locked result is dropped and the kid spins again (their earned spin isn't used). No: it stays locked. */
  app.post("/api/spins/:id/respin/:answer(approve|reject)", requireParent, wrap(async (req, res) => {
    const spin = await storage.getSpin(req.params.id);
    if (!spin || spin.familyId !== familyIdOf(req.user!)) throw new HttpError(404, "Spin not found");
    const child = await loadChild(req.user!, spin.childId);
    const yes = req.params.answer === "approve";
    const [updated] = await db.update(spins).set({ status: yes ? "replaced" : "open" })
      .where(and(eq(spins.id, spin.id), eq(spins.status, "respin_asked"))).returning();
    if (!updated) throw new HttpError(409, "This request was already handled");
    if (yes) notifyUser(child.childUserId, "Respin approved! 🎡", "Open KidSpin and spin the Good wheel again.", "goodDay", "/spin", "prizes");
    else notifyUser(child.childUserId, "No respin this time", `Your spin stays "${spin.text}". You can still send it to your parent.`, "warning", "/spin", "prizes");
    res.json({ status: updated.status });
  }));

  // ----- spin requests (child asks, parent approves) -----

  app.post("/api/spinrequests", requireChild, wrap(async (req, res) => {
    const user = req.user!;
    const data = body(z.object({
      spinId: z.string().min(1),
      // Kids only explain themselves when asking for a bonus spin; sending a prize needs no note.
      description: z.string().trim().max(500).optional(),
    }), req.body);

    const spin = await storage.getSpin(data.spinId);
    if (!spin || spin.createdBy !== user.id) throw new HttpError(404, "Spin not found");
    const child = await loadChild(user, spin.childId);
    if (spin.type === "good" && (await availableGoodSpins(child)) <= 0) {
      throw new HttpError(403, "No earned spins available");
    }

    const request = await db.transaction(async (tx) => {
      const [claimed] = await tx.update(spins).set({ status: "requested" })
        .where(and(eq(spins.id, spin.id), eq(spins.status, "open"))).returning();
      if (!claimed) throw new HttpError(409, "This spin was already sent");
      const [r] = await tx.insert(spinRequests).values({
        childId: child.id,
        userId: user.id,
        status: "pending",
        consequenceId: spin.consequenceId,
        consequenceText: spin.text,
        section: spin.section,
        type: spin.type,
        description: data.description || null,
        spinId: spin.id,
      }).returning();
      return r;
    });

    void notifyParents(child.userId, `${child.name} wants to keep a prize`, `They landed on "${spin.text}". Tap to approve.`, "spin", NEEDS_OK_URL, "requests");
    res.status(201).json(request);
  }));

  app.get("/api/spinrequests/pending", requireParent, wrap(async (req, res) => {
    const children = await storage.getChildProfiles(familyIdOf(req.user!));
    const names = new Map(children.map((c) => [c.id, c.name]));
    const requests = await storage.getPendingRequestsForChildren(children.map((c) => c.id));
    res.json(requests.map((r) => ({ ...r, childName: names.get(r.childId) ?? null })));
  }));

  app.get("/api/spinrequests/mine", requireChild, wrap(async (req, res) => {
    const own = await storage.getChildProfileByUserId(req.user!.id);
    res.json(own ? await storage.getRequestsForChild(own.id) : []);
  }));

  async function loadRequest(user: User, id: number) {
    const r = await storage.getSpinRequest(id);
    if (!r) throw new HttpError(404, "Request not found");
    const child = await loadChild(user, r.childId);
    return { r, child };
  }

  app.post("/api/spinrequests/:id/approve", requireParent, wrap(async (req, res) => {
    const user = req.user!;
    const { r, child } = await loadRequest(user, parseId(req.params.id));

    const updated = await db.transaction(async (tx) => {
      const [claimed] = await tx.update(spinRequests)
        .set({ status: "approved", approvedAt: new Date(), approvedBy: user.id, addedToPending: true })
        .where(and(eq(spinRequests.id, r.id), eq(spinRequests.status, "pending"))).returning();
      if (!claimed) throw new HttpError(409, "This request was already handled");

      if (r.type === "good") {
        const [used] = await tx.update(childProfiles)
          .set({ earnedSpins: sql`${childProfiles.earnedSpins} - 1`, lastGoodSpinDate: new Date() })
          .where(and(eq(childProfiles.id, child.id), gt(childProfiles.earnedSpins, 0))).returning();
        if (!used) throw new HttpError(409, "This child has no earned spins left");
      }

      await tx.insert(pendingConsequences).values({
        consequenceId: r.consequenceId,
        text: r.consequenceText || "Spin result",
        type: r.type || "good",
        section: r.section ?? 0,
        childId: child.id,
        userId: user.id,
      });
      return claimed;
    });

    notifyUser(child.childUserId, "Prize approved! 🎉", `"${r.consequenceText}" is on your list.`, "success", "/todos", "prizes");
    res.json(updated);
  }));

  app.post("/api/spinrequests/:id/reject", requireParent, wrap(async (req, res) => {
    const user = req.user!;
    const { r, child } = await loadRequest(user, parseId(req.params.id));
    const [updated] = await db.update(spinRequests)
      .set({ status: "rejected", approvedAt: new Date(), approvedBy: user.id })
      .where(and(eq(spinRequests.id, r.id), eq(spinRequests.status, "pending"))).returning();
    if (!updated) throw new HttpError(409, "This request was already handled");
    notifyUser(child.childUserId, "Not approved this time", `"${r.consequenceText}" wasn't approved, but your spin is still yours.`, "warning", "/spin", "prizes");
    res.json(updated);
  }));

  // ----- bonus Good spins: a parent gives one any time, or a kid asks and a parent says yes -----

  async function addBonusSpin(childId: number) {
    const [kid] = await db.update(childProfiles)
      .set({ earnedSpins: sql`${childProfiles.earnedSpins} + 1` })
      .where(eq(childProfiles.id, childId)).returning();
    return kid;
  }

  app.post("/api/children/:id/bonus-spin", requireParent, wrap(async (req, res) => {
    const child = await loadChild(req.user!, parseId(req.params.id));
    const { reason } = body(z.object({ reason: z.string().trim().max(200).optional() }), req.body ?? {});
    const kid = await addBonusSpin(child.id);
    notifyUser(child.childUserId, "You got a bonus spin! 🎉", reason ? `For: ${reason}. Open KidSpin to spin the Good wheel.` : "Open KidSpin to spin the Good wheel.", "goodDay", "/spin", "spins");
    res.json(kid);
  }));

  app.post("/api/bonus-requests", requireChild, wrap(async (req, res) => {
    const user = req.user!;
    const child = await storage.getChildProfileByUserId(user.id);
    if (!child) throw new HttpError(404, "Your profile isn't linked");
    const { reason } = body(z.object({ reason: z.string().trim().min(1, "Tell your parent what you did").max(300) }), req.body);
    const r = await withChild(child.id, async (tx) => {
      const [open] = await tx.select().from(bonusRequests)
        .where(and(eq(bonusRequests.childId, child.id), eq(bonusRequests.status, "pending")));
      if (open) throw new HttpError(409, "You already asked. Wait for your parent to answer.");
      return (await tx.insert(bonusRequests).values({ childId: child.id, userId: user.id, reason }).returning())[0];
    });
    void notifyParents(child.userId, `${child.name} is asking for a bonus spin`, `"${reason}" Tap to say yes or no.`, "spin", NEEDS_OK_URL, "requests");
    res.status(201).json(r);
  }));

  app.get("/api/bonus-requests/mine", requireChild, wrap(async (req, res) => {
    const child = await storage.getChildProfileByUserId(req.user!.id);
    if (!child) return res.json([]);
    res.json(await db.select().from(bonusRequests).where(eq(bonusRequests.childId, child.id)).orderBy(desc(bonusRequests.createdAt)).limit(10));
  }));

  app.get("/api/bonus-requests/pending", requireParent, wrap(async (req, res) => {
    const children = await storage.getChildProfiles(familyIdOf(req.user!));
    if (children.length === 0) return res.json([]);
    const names = new Map(children.map((c) => [c.id, c.name]));
    const rows = await db.select().from(bonusRequests)
      .where(and(inArray(bonusRequests.childId, children.map((c) => c.id)), eq(bonusRequests.status, "pending")))
      .orderBy(desc(bonusRequests.createdAt));
    res.json(rows.map((r) => ({ ...r, childName: names.get(r.childId) ?? null })));
  }));

  async function decideBonus(req: Request, approve: boolean) {
    const user = req.user!;
    const [r] = await db.select().from(bonusRequests).where(eq(bonusRequests.id, parseId(req.params.id)));
    if (!r) throw new HttpError(404, "Request not found");
    const child = await loadChild(user, r.childId);
    const [updated] = await db.update(bonusRequests)
      .set({ status: approve ? "approved" : "rejected", decidedAt: new Date(), decidedBy: user.id })
      .where(and(eq(bonusRequests.id, r.id), eq(bonusRequests.status, "pending"))).returning();
    if (!updated) throw new HttpError(409, "This request was already handled");
    if (approve) {
      await addBonusSpin(child.id);
      notifyUser(child.childUserId, "Bonus spin granted! 🎉", "Open KidSpin to spin the Good wheel.", "goodDay", "/spin", "spins");
    } else {
      notifyUser(child.childUserId, "Not this time", "Your parent said no to the bonus spin. Keep it up!", "warning", "/", "prizes");
    }
    return updated;
  }

  app.post("/api/bonus-requests/:id/approve", requireParent, wrap(async (req, res) => res.json(await decideBonus(req, true))));
  app.post("/api/bonus-requests/:id/reject", requireParent, wrap(async (req, res) => res.json(await decideBonus(req, false))));

  // ----- trades: a kid trades some unused Good prizes for one new Good spin, after a parent's OK -----

  async function tradeSize(familyId: number) {
    const cfg = await storage.getConfiguration(familyId);
    return Math.max(1, cfg.tradeSpinsRequired || 3);
  }

  /** The kid's open Good prizes with these IDs (all of them, or an error). */
  async function tradeableItems(childId: number, ids: number[]) {
    const rows = ids.length === 0 ? [] : await db.select().from(pendingConsequences)
      .where(and(inArray(pendingConsequences.id, ids), eq(pendingConsequences.childId, childId)));
    const ok = rows.filter((p) => !p.completed && p.type === "good");
    return { ok, allThere: ok.length === ids.length };
  }

  app.post("/api/trade-requests", requireChild, wrap(async (req, res) => {
    const user = req.user!;
    const child = await storage.getChildProfileByUserId(user.id);
    if (!child) throw new HttpError(404, "Your profile isn't linked");
    const { itemIds } = body(z.object({ itemIds: z.array(idSchema).min(1).max(20) }), req.body);
    const ids = Array.from(new Set(itemIds));
    const need = await tradeSize(child.userId!);
    if (ids.length !== need) throw new HttpError(400, `Pick exactly ${need} prize${need === 1 ? "" : "s"} to trade`);
    const { ok, allThere } = await tradeableItems(child.id, ids);
    if (!allThere) throw new HttpError(400, "You can only trade Good prizes that are still on your list");
    const texts = ids.map((id) => ok.find((p) => p.id === id)!.text);
    const r = await withChild(child.id, async (tx) => {
      const [open] = await tx.select().from(tradeRequests)
        .where(and(eq(tradeRequests.childId, child.id), eq(tradeRequests.status, "pending")));
      if (open) throw new HttpError(409, "You already asked for a trade. Wait for your parent to answer.");
      return (await tx.insert(tradeRequests).values({ childId: child.id, userId: user.id, itemIds: ids, itemTexts: texts }).returning())[0];
    });
    void notifyParents(child.userId, `${child.name} wants to trade for a new spin`, `Trading: ${texts.join(", ")}. Tap to say yes or no.`, "spin", NEEDS_OK_URL, "requests");
    res.status(201).json(r);
  }));

  app.get("/api/trade-requests/mine", requireChild, wrap(async (req, res) => {
    const child = await storage.getChildProfileByUserId(req.user!.id);
    if (!child) return res.json([]);
    res.json(await db.select().from(tradeRequests).where(eq(tradeRequests.childId, child.id)).orderBy(desc(tradeRequests.createdAt)).limit(10));
  }));

  app.post("/api/trade-requests/:id/cancel", requireChild, wrap(async (req, res) => {
    const child = await storage.getChildProfileByUserId(req.user!.id);
    if (!child) throw new HttpError(404, "Your profile isn't linked");
    const [updated] = await db.update(tradeRequests).set({ status: "cancelled", decidedAt: new Date() })
      .where(and(eq(tradeRequests.id, parseId(req.params.id)), eq(tradeRequests.childId, child.id), eq(tradeRequests.status, "pending")))
      .returning();
    if (!updated) throw new HttpError(409, "This trade was already handled");
    res.json(updated);
  }));

  app.get("/api/trade-requests/pending", requireParent, wrap(async (req, res) => {
    const children = await storage.getChildProfiles(familyIdOf(req.user!));
    if (children.length === 0) return res.json([]);
    const names = new Map(children.map((c) => [c.id, c.name]));
    const rows = await db.select().from(tradeRequests)
      .where(and(inArray(tradeRequests.childId, children.map((c) => c.id)), eq(tradeRequests.status, "pending")))
      .orderBy(desc(tradeRequests.createdAt));
    res.json(rows.map((r) => ({ ...r, childName: names.get(r.childId) ?? null })));
  }));

  class TradeGone extends Error {}

  async function decideTrade(req: Request, approve: boolean) {
    const user = req.user!;
    const [r] = await db.select().from(tradeRequests).where(eq(tradeRequests.id, parseId(req.params.id)));
    if (!r) throw new HttpError(404, "Request not found");
    const child = await loadChild(user, r.childId);
    if (!approve) {
      const [updated] = await db.update(tradeRequests)
        .set({ status: "rejected", decidedAt: new Date(), decidedBy: user.id })
        .where(and(eq(tradeRequests.id, r.id), eq(tradeRequests.status, "pending"))).returning();
      if (!updated) throw new HttpError(409, "This request was already handled");
      notifyUser(child.childUserId, "Trade not approved", "Your prizes are still on your list.", "warning", "/todos", "prizes");
      return updated;
    }
    const result = await db.transaction(async (tx) => {
      const [updated] = await tx.update(tradeRequests)
        .set({ status: "approved", decidedAt: new Date(), decidedBy: user.id })
        .where(and(eq(tradeRequests.id, r.id), eq(tradeRequests.status, "pending"))).returning();
      if (!updated) throw new HttpError(409, "This request was already handled");
      // Use up the traded prizes. If any were already done or removed, the trade can't go through.
      const used = await tx.delete(pendingConsequences)
        .where(and(inArray(pendingConsequences.id, r.itemIds), eq(pendingConsequences.childId, child.id),
          eq(pendingConsequences.completed, false), eq(pendingConsequences.type, "good")))
        .returning({ id: pendingConsequences.id });
      if (used.length !== r.itemIds.length) throw new TradeGone(); // rolls back the approval and the delete
      await tx.update(childProfiles).set({ earnedSpins: sql`${childProfiles.earnedSpins} + 1` }).where(eq(childProfiles.id, child.id));
      return updated;
    }).catch((e) => { if (e instanceof TradeGone) return null; throw e; });
    if (!result) {
      await db.update(tradeRequests).set({ status: "cancelled", decidedAt: new Date(), decidedBy: user.id })
        .where(and(eq(tradeRequests.id, r.id), eq(tradeRequests.status, "pending")));
      notifyUser(child.childUserId, "Trade didn't go through", "Some of those prizes were already used. You can pick again.", "warning", "/todos", "prizes");
      throw new HttpError(409, "Some of those prizes were already used or removed, so the trade was cancelled.");
    }
    notifyUser(child.childUserId, "Trade approved! 🎉", "You got a new spin. Open KidSpin to spin the Good wheel.", "goodDay", "/spin", "spins");
    return result;
  }

  app.post("/api/trade-requests/:id/approve", requireParent, wrap(async (req, res) => res.json(await decideTrade(req, true))));
  app.post("/api/trade-requests/:id/reject", requireParent, wrap(async (req, res) => res.json(await decideTrade(req, false))));

  // ----- family goal (opt in) -----

  app.get("/api/family-goal", wrap(async (req, res) => {
    res.json(await goalView(await settleGoal(await currentGoal(familyIdOf(req.user!))), req.user!));
  }));

  const goalStartSchema = z.coerce.date().optional().refine((d) => !d || (d.getTime() <= Date.now() + 60_000 && d.getTime() > Date.now() - 366 * DAY_MS), "Pick a start day in the past year");

  /** Starts a new goal (replacing any current one). */
  app.post("/api/family-goal", requireParent, wrap(async (req, res) => {
    const familyId = familyIdOf(req.user!);
    const data = body(z.object({
      days: z.coerce.number().int().min(1, "At least 1 day").max(365, "At most 365 days"),
      prize: z.string().trim().min(1, "Name the big prize").max(120),
      streakStart: goalStartSchema,
    }), req.body ?? {});
    const goal = await db.transaction(async (tx) => {
      await tx.update(familyGoals).set({ status: "ended", endedAt: new Date() })
        .where(and(eq(familyGoals.familyId, familyId), inArray(familyGoals.status, ["active", "won"])));
      const [g] = await tx.insert(familyGoals).values({
        familyId, days: data.days, prize: data.prize, streakStart: data.streakStart ?? new Date(), createdBy: req.user!.id,
      }).returning();
      return g;
    });
    const msg = `Go ${data.days} day${data.days === 1 ? "" : "s"} with no Bad spins and the whole family wins: ${data.prize}!`;
    for (const id of await familyKidUsers(familyId)) notifyUser(id, "New family goal! 🏆", msg, "info", "/", "familyGoal");
    res.status(201).json(await goalView(await settleGoal(goal), req.user!));
  }));

  /** Changes the current goal: its length, the prize, or the day the streak started (to fix a mistake). */
  app.put("/api/family-goal", requireParent, wrap(async (req, res) => {
    const goal = await currentGoal(familyIdOf(req.user!));
    if (!goal || goal.status !== "active") throw new HttpError(404, "There's no family goal in progress");
    const data = body(z.object({
      days: z.coerce.number().int().min(1).max(365).optional(),
      prize: z.string().trim().min(1).max(120).optional(),
      streakStart: goalStartSchema,
    }), req.body ?? {});
    const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    const [updated] = await db.update(familyGoals).set(clean).where(eq(familyGoals.id, goal.id)).returning();
    res.json(await goalView(await settleGoal(updated), req.user!));
  }));

  /** Turns the goal off (it stays in history). */
  app.delete("/api/family-goal", requireParent, wrap(async (req, res) => {
    await db.update(familyGoals).set({ status: "ended", endedAt: new Date() })
      .where(and(eq(familyGoals.familyId, familyIdOf(req.user!)), inArray(familyGoals.status, ["active", "won"])));
    res.json(null);
  }));

  // Check for families that reached their goal, so the "You did it!" note goes out on the day.
  const checkGoals = async () => {
    try {
      const active = await db.select().from(familyGoals).where(eq(familyGoals.status, "active"));
      for (const g of active) await settleGoal(g);
    } catch (err) {
      console.error("Family goal check failed:", err);
    }
  };
  setInterval(checkGoals, 30 * 60 * 1000).unref();
  void checkGoals();

  // ----- monthly recap -----
  app.get("/api/recap", wrap(async (req, res) => {
    const user = req.user!;
    const current = monthKeyOf(new Date());
    const q = typeof req.query.month === "string" ? req.query.month : "";
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q) && q <= current ? q : current;
    let kids: ChildProfile[];
    if (user.role === "parent") kids = await storage.getChildProfiles(familyIdOf(user));
    else {
      const own = await storage.getChildProfileByUserId(user.id);
      kids = own ? [own] : [];
    }
    res.json(await buildRecap(kids, month, await doneTrackedSince()));
  }));

  // Unknown API routes
  app.use("/api", (_req, res) => {
    res.status(404).json({ message: "Not found" });
  });

  // Check for a finished month soon after start, then every hour.
  setTimeout(() => void sendMonthlyRecaps(true), 20_000).unref();
  setInterval(() => void sendMonthlyRecaps(true), 60 * 60 * 1000).unref();

  const httpServer = createServer(app);
  setupWebSocket(httpServer, sessionMiddleware);
  return httpServer;
}

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  // Values the database can't store (a number that's too big, a broken character) are a bad request, not a crash.
  const badValue = ["22003", "22021", "22P02", "22P05"].includes(pgCode(err) ?? "");
  const status = err instanceof HttpError ? err.status : badValue ? 400 : err.status || err.statusCode || 500;
  const message = status >= 500 ? "Something went wrong" : badValue ? "That can't be saved. Check what you typed." : err.message || "Request failed";
  if (status >= 500) console.error(err);
  if (res.headersSent) return;
  res.status(status).json({ message });
}

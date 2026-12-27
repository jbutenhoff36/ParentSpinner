import { and, eq, gte, inArray, isNotNull, like, lt, min, ne } from "drizzle-orm";
import { db } from "./db";
import {
  assignedSpins,
  bonusRequests, goodDayLog, pendingConsequences, spinRequests, spins, tradeRequests,
  type ChildProfile,
} from "@shared/schema";

/**
 * Monthly recap: what happened in one calendar month (in the family's time zone),
 * worked out from the data the app already keeps. Nothing is stored except
 * "this month's recap notification was sent".
 */

export type RecapTotals = {
  goodSpins: number;
  badSpins: number;
  bigBadSpins: number;
  prizesUsed: number;
  choresDone: number;
  trades: number;
  prizesTraded: number;
  bonusSpins: number;
  goodDays: number;
  badFreeDays: number;
};

export type KidRecap = {
  id: number;
  name: string;
  avatar: string | null;
  totals: RecapTotals;
  /** Days of the month this kid has been in the app, and their first one when that was partway through it. */
  daysCounted: number;
  since: string | null;
  /** Bad spins given this month that are still waiting to be spun. */
  badWaiting: number;
  /** Good prizes won this month, most often first. */
  prizes: { text: string; count: number }[];
};

export type Recap = {
  month: string; // YYYY-MM
  label: string; // "November 2026"
  isCurrent: boolean;
  /** Days of the month counted so far, starting from the first of these kids' first day. */
  daysCounted: number;
  family: RecapTotals & { allBadFreeDays: number };
  kids: KidRecap[];
  /** Earliest month there is anything to show, for the month picker. */
  firstMonth: string;
  /** Prizes and chores marked done before this date weren't timestamped, so they can't be counted. */
  doneTrackedSince: string;
};

const tz = () => process.env.APP_TIMEZONE || undefined;

/** YYYY-MM-DD for an instant, in the family's time zone. */
export function dayKeyOf(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: tz() });
}

export function monthKeyOf(d: Date): string {
  return dayKeyOf(d).slice(0, 7);
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** How far the time zone is ahead of UTC at this instant, in ms. */
function tzOffset(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz(), hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant a month starts (local midnight on the 1st). */
export function monthStart(month: string): Date {
  const [y, m] = month.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, 1);
  let t = guess - tzOffset(new Date(guess));
  t = guess - tzOffset(new Date(t)); // once more, in case a clock change sits in between
  return new Date(t);
}

function emptyTotals(): RecapTotals {
  return { goodSpins: 0, badSpins: 0, bigBadSpins: 0, prizesUsed: 0, choresDone: 0, trades: 0, prizesTraded: 0, bonusSpins: 0, goodDays: 0, badFreeDays: 0 };
}

export function hasActivity(t: RecapTotals) {
  return t.goodSpins + t.badSpins + t.bigBadSpins + t.prizesUsed + t.choresDone + t.trades + t.bonusSpins + t.goodDays > 0;
}

export async function buildRecap(kids: ChildProfile[], month: string, doneTrackedSince: string): Promise<Recap> {
  const from = monthStart(month);
  const to = monthStart(shiftMonth(month, 1));
  const now = new Date();
  const current = monthKeyOf(now);
  const isCurrent = month === current;
  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const daysSoFar = month > current ? 0 : isCurrent ? Number(dayKeyOf(now).slice(8, 10)) : daysInMonth;
  const label = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

  const ids = kids.map((k) => k.id);
  // A parent can mark good days from before the kid was added, so a kid's first day is whichever came first.
  const firstLogged = ids.length
    ? await db.select({ childId: goodDayLog.childId, day: min(goodDayLog.day) }).from(goodDayLog).where(inArray(goodDayLog.childId, ids)).groupBy(goodDayLog.childId)
    : [];
  const firstDay = (k: ChildProfile) => {
    const added = dayKeyOf(k.createdAt);
    const logged = firstLogged.find((l) => l.childId === k.id)?.day;
    return logged && logged < added ? logged : added;
  };
  const firstMonth = kids.length
    ? kids.map((k) => firstDay(k).slice(0, 7)).sort()[0]
    : current;
  const per = new Map<number, { totals: RecapTotals; prizes: Map<string, number>; badDays: Set<string>; badWaiting: number }>();
  for (const k of kids) per.set(k.id, { totals: emptyTotals(), prizes: new Map(), badDays: new Set(), badWaiting: 0 });

  if (ids.length) {
    const [kept, approved, days, done, trades, bonuses, given] = await Promise.all([
      // Spins a parent kept, and Bad/Big Bad spins a kid spun (they go straight on the list)
      db.select({ childId: spins.childId, type: spins.type, text: spins.text, at: spins.createdAt }).from(spins)
        .where(and(inArray(spins.childId, ids), eq(spins.status, "accepted"), gte(spins.createdAt, from), lt(spins.createdAt, to))),
      // Spins a kid sent in and a parent said yes to
      db.select({ childId: spinRequests.childId, type: spinRequests.type, text: spinRequests.consequenceText, at: spinRequests.approvedAt }).from(spinRequests)
        .where(and(inArray(spinRequests.childId, ids), eq(spinRequests.status, "approved"), gte(spinRequests.approvedAt, from), lt(spinRequests.approvedAt, to))),
      db.select({ childId: goodDayLog.childId }).from(goodDayLog)
        .where(and(inArray(goodDayLog.childId, ids), like(goodDayLog.day, `${month}-%`))),
      db.select({ childId: pendingConsequences.childId, type: pendingConsequences.type }).from(pendingConsequences)
        .where(and(inArray(pendingConsequences.childId, ids), eq(pendingConsequences.completed, true), isNotNull(pendingConsequences.completedAt),
          gte(pendingConsequences.completedAt, from), lt(pendingConsequences.completedAt, to))),
      db.select({ childId: tradeRequests.childId, itemIds: tradeRequests.itemIds }).from(tradeRequests)
        .where(and(inArray(tradeRequests.childId, ids), eq(tradeRequests.status, "approved"), gte(tradeRequests.decidedAt, from), lt(tradeRequests.decidedAt, to))),
      db.select({ childId: bonusRequests.childId }).from(bonusRequests)
        .where(and(inArray(bonusRequests.childId, ids), eq(bonusRequests.status, "approved"), gte(bonusRequests.decidedAt, from), lt(bonusRequests.decidedAt, to))),
      // Bad spins a parent gave: the family goal starts over that day, so it isn't a day with no Bad spins here either.
      db.select({ childId: assignedSpins.childId, at: assignedSpins.createdAt, status: assignedSpins.status }).from(assignedSpins)
        .where(and(inArray(assignedSpins.childId, ids), ne(assignedSpins.status, "cancelled"), gte(assignedSpins.createdAt, from), lt(assignedSpins.createdAt, to))),
    ]);
    for (const g of given) {
      const k = per.get(g.childId);
      if (!k) continue;
      k.badDays.add(dayKeyOf(g.at));
      if (g.status === "waiting") k.badWaiting++;
    }

    for (const s of [...kept, ...approved]) {
      const k = per.get(s.childId);
      if (!k) continue;
      if (s.type === "good") {
        k.totals.goodSpins++;
        const text = s.text || "Spin result";
        k.prizes.set(text, (k.prizes.get(text) || 0) + 1);
      } else if (s.type === "bad" || s.type === "fighting") {
        if (s.type === "bad") k.totals.badSpins++;
        else k.totals.bigBadSpins++;
        if (s.at) k.badDays.add(dayKeyOf(s.at));
      }
    }
    for (const d of days) per.get(d.childId) && per.get(d.childId)!.totals.goodDays++;
    for (const p of done) {
      const k = per.get(p.childId);
      if (!k) continue;
      if (p.type === "good") k.totals.prizesUsed++;
      else k.totals.choresDone++;
    }
    for (const t of trades) {
      const k = per.get(t.childId);
      if (!k) continue;
      k.totals.trades++;
      k.totals.prizesTraded += t.itemIds.length;
    }
    for (const b of bonuses) per.get(b.childId) && per.get(b.childId)!.totals.bonusSpins++;
  }

  // Days with no Bad or Big Bad spin, counting only days the kid was in the app.
  const monthDays = Array.from({ length: daysSoFar }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  const allBad = new Set<string>();
  const family = { ...emptyTotals(), allBadFreeDays: 0 };
  const kidRecaps: KidRecap[] = kids.map((kid) => {
    const k = per.get(kid.id)!;
    const joined = firstDay(kid);
    const here = monthDays.filter((d) => d >= joined);
    k.totals.badFreeDays = here.filter((d) => !k.badDays.has(d)).length;
    k.badDays.forEach((d) => allBad.add(d));
    for (const key of Object.keys(family) as (keyof RecapTotals)[]) {
      if (key in k.totals) family[key] += k.totals[key];
    }
    return {
      id: kid.id, name: kid.name, avatar: kid.avatar, totals: k.totals, daysCounted: here.length, since: here.length && here.length < monthDays.length ? joined : null, badWaiting: k.badWaiting,
      prizes: Array.from(k.prizes, ([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count || a.text.localeCompare(b.text)),
    };
  });
  const familyStart = kids.length ? kids.map(firstDay).sort()[0] : "9999";
  const inApp = monthDays.filter((d) => d >= familyStart);
  const daysCounted = inApp.length;
  family.allBadFreeDays = inApp.filter((d) => !allBad.has(d)).length;

  return { month, label, isCurrent, daysCounted, family, kids: kidRecaps, firstMonth, doneTrackedSince };
}

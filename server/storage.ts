import { and, asc, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { db } from "./db";
import { recoveryKeys } from "./recovery";
import {
  users, childProfiles, consequences, appSettings, pendingConsequences, goodDayLog, configurations, spinRequests, spins,
  type User, type InsertUser, type ChildProfile, type Consequence, type PendingConsequence,
  type GoodDayLog, type Configuration, type SpinRequest, type Spin,
  DEFAULT_GOOD_CONSEQUENCES, DEFAULT_BAD_CONSEQUENCES, DEFAULT_FIGHTING_CONSEQUENCES,
} from "@shared/schema";

export const DEFAULT_WHEEL_SETTINGS = {
  wheelColors: [
    "#FF0080", "#00FFFF", "#FFD700", "#FF00FF", "#00FF00", "#FF4500", "#9400D3", "#FFFF00", "#FF1493",
    "#00CED1", "#FF6347", "#7FFF00", "#FF69B4", "#00BFFF", "#FFA500", "#FF00FF", "#32CD32", "#FFB6C1",
  ],
};

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Marks that a family has had its starter wheels, so emptied wheels aren't refilled. */
export const wheelsSeededKey = (familyId: number) => `wheels_seeded:${familyId}`;

/** Which screens' quick tips someone has closed, and whether they turned tips off (shared/tips.ts). */
export const tipsSeenKey = (userId: number) => `tips_seen:${userId}`;

// All data access is scoped by "family": the parent user's ID.
/** The database, or a transaction already open on it. */
type Reader = Pick<typeof db, "select" | "insert">;

export const storage = {
  // ---- users ----
  async getUser(id: number): Promise<User | undefined> {
    const [u] = await db.select().from(users).where(eq(users.id, id));
    return u;
  },
  async getUserByUsername(username: string): Promise<User | undefined> {
    const [u] = await db.select().from(users).where(sql`lower(${users.username}) = lower(${username})`);
    return u;
  },
  async getParentByJoinCode(code: string): Promise<User | undefined> {
    const [u] = await db.select().from(users).where(and(eq(users.joinCode, code), eq(users.role, "parent")));
    return u;
  },
  async getFamilyByGuardianCode(code: string): Promise<User | undefined> {
    if (!code) return undefined;
    const [u] = await db.select().from(users).where(and(eq(users.guardianCode, code), eq(users.role, "parent")));
    return u;
  },
  async createUser(data: InsertUser): Promise<User> {
    const [u] = await db.insert(users).values(data).returning();
    return u;
  },
  async updateUser(id: number, data: Partial<User>): Promise<User | undefined> {
    const [u] = await db.update(users).set(data).where(eq(users.id, id)).returning();
    return u;
  },

  // ---- child profiles ----
  async getChildProfiles(familyId: number): Promise<ChildProfile[]> {
    return db.select().from(childProfiles).where(eq(childProfiles.userId, familyId)).orderBy(asc(childProfiles.id));
  },
  async getChildProfile(id: number): Promise<ChildProfile | undefined> {
    const [c] = await db.select().from(childProfiles).where(eq(childProfiles.id, id));
    return c;
  },
  async getChildProfileByUserId(childUserId: number): Promise<ChildProfile | undefined> {
    const [c] = await db.select().from(childProfiles).where(eq(childProfiles.childUserId, childUserId));
    return c;
  },
  async getUnlinkedChildProfiles(familyId: number): Promise<ChildProfile[]> {
    return db.select().from(childProfiles)
      .where(and(eq(childProfiles.userId, familyId), sql`${childProfiles.childUserId} is null`));
  },
  async createChildProfile(data: { name: string; avatar?: string | null; userId: number }): Promise<ChildProfile> {
    const [c] = await db.insert(childProfiles).values(data).returning();
    return c;
  },
  async updateChildProfile(id: number, data: Partial<ChildProfile>): Promise<ChildProfile | undefined> {
    const [c] = await db.update(childProfiles).set(data).where(eq(childProfiles.id, id)).returning();
    return c;
  },
  /** Links a kid's new login to their profile, unless someone else got there first. */
  async claimChildProfile(id: number, childUserId: number): Promise<boolean> {
    const rows = await db.update(childProfiles).set({ childUserId })
      .where(and(eq(childProfiles.id, id), sql`${childProfiles.childUserId} is null`)).returning({ id: childProfiles.id });
    return rows.length > 0;
  },
  /** Signs a person out everywhere, or everywhere except the device that asked (its session id). */
  async endSessions(userId: number, exceptSid?: string): Promise<void> {
    await db.execute(sql`delete from "session" where sess->>'userId' = ${String(userId)} and sid <> ${exceptSid ?? ""}`);
  },
  async deleteChildProfile(id: number): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.delete(pendingConsequences).where(eq(pendingConsequences.childId, id));
      await tx.delete(goodDayLog).where(eq(goodDayLog.childId, id));
      await tx.delete(spinRequests).where(eq(spinRequests.childId, id));
      await tx.delete(spins).where(eq(spins.childId, id));
      await tx.delete(childProfiles).where(eq(childProfiles.id, id));
    });
  },

  /**
   * Deletes a login for good.
   * - The parent who started a family: the whole family goes (kids' profiles, history, wheels, kid logins).
   *   Callers must first check that no other parent is still in the family.
   * - A parent who joined a family: only their login goes. What they logged stays with the family.
   * - A kid's login (removed by a parent): only the login goes. Whatever is left of their profile stays with the family.
   * Returns the IDs of every login that was removed, so their sessions can be ended.
   */
  async deleteAccount(user: User): Promise<number[]> {
    return db.transaction(async (tx) => {
      let removed: number[];
      if (user.role === "parent" && user.parentId == null) {
        const familyId = user.id;
        const members = await tx.select().from(users).where(eq(users.parentId, familyId));
        if (members.some((m) => m.role !== "child")) throw new Error("family has other parents");
        const kidIds = members.map((m) => m.id);
        removed = [familyId, ...kidIds];
        const profiles = await tx.select({ id: childProfiles.id }).from(childProfiles)
          .where(kidIds.length ? or(eq(childProfiles.userId, familyId), inArray(childProfiles.childUserId, kidIds)) : eq(childProfiles.userId, familyId));
        const profileIds = profiles.map((p) => p.id);
        if (profileIds.length) {
          await tx.delete(pendingConsequences).where(inArray(pendingConsequences.childId, profileIds));
          await tx.delete(goodDayLog).where(inArray(goodDayLog.childId, profileIds));
          await tx.delete(spinRequests).where(inArray(spinRequests.childId, profileIds));
          await tx.delete(spins).where(inArray(spins.childId, profileIds));
        }
        await tx.delete(spins).where(eq(spins.familyId, familyId));
        if (profileIds.length) await tx.delete(childProfiles).where(inArray(childProfiles.id, profileIds));
        await tx.delete(consequences).where(inArray(consequences.userId, removed));
        await tx.delete(configurations).where(inArray(configurations.userId, removed));
        if (kidIds.length) await tx.delete(users).where(inArray(users.id, kidIds));
        await tx.delete(users).where(eq(users.id, familyId));
      } else {
        const familyId = user.parentId ?? user.id;
        removed = [user.id];
        // Anything left from a family of their own (from before they joined) would be lost: refuse instead.
        const [ownKid] = await tx.select({ id: childProfiles.id }).from(childProfiles).where(eq(childProfiles.userId, user.id)).limit(1);
        const [ownMember] = await tx.select({ id: users.id }).from(users).where(eq(users.parentId, user.id)).limit(1);
        if (ownKid || ownMember) throw new Error("account still has its own family");
        // Keep the family's history: drop the link to this login, or hand it to the family.
        await tx.update(childProfiles).set({ childUserId: null }).where(eq(childProfiles.childUserId, user.id));
        await tx.update(goodDayLog).set({ userId: null }).where(eq(goodDayLog.userId, user.id));
        await tx.update(pendingConsequences).set({ userId: null }).where(eq(pendingConsequences.userId, user.id));
        await tx.update(spinRequests).set({ userId: null }).where(eq(spinRequests.userId, user.id));
        await tx.update(spinRequests).set({ approvedBy: null }).where(eq(spinRequests.approvedBy, user.id));
        await tx.update(spins).set({ createdBy: familyId }).where(eq(spins.createdBy, user.id));
        await tx.delete(consequences).where(eq(consequences.userId, user.id));
        await tx.delete(configurations).where(eq(configurations.userId, user.id));
        await tx.delete(users).where(eq(users.id, user.id));
      }
      // Their settings flags and any saved logins on other devices.
      for (const id of removed) {
        await tx.delete(appSettings).where(or(like(appSettings.key, `recap_sent:${id}:%`), eq(appSettings.key, wheelsSeededKey(id)), eq(appSettings.key, tipsSeenKey(id)), recoveryKeys(id)));
      }
      await tx.execute(sql`delete from "session" where (sess->>'userId') in (${sql.join(removed.map((id) => sql`${String(id)}`), sql`, `)})`);
      return removed;
    });
  },

  // ---- consequences ----
  async getConsequences(familyId: number, type?: string): Promise<Consequence[]> {
    await this.ensureFamilyDefaults(familyId);
    const where = type
      ? and(eq(consequences.userId, familyId), eq(consequences.type, type))
      : eq(consequences.userId, familyId);
    return db.select().from(consequences).where(where).orderBy(asc(consequences.type), asc(consequences.section));
  },
  async getConsequence(id: number): Promise<Consequence | undefined> {
    const [c] = await db.select().from(consequences).where(eq(consequences.id, id));
    return c;
  },
  async createConsequence(data: { text: string; type: string; section: number; userId: number }): Promise<Consequence> {
    const [c] = await db.insert(consequences).values(data).returning();
    return c;
  },
  async updateConsequence(id: number, data: Partial<Consequence>): Promise<Consequence | undefined> {
    const [c] = await db.update(consequences).set(data).where(eq(consequences.id, id)).returning();
    return c;
  },
  /** Delete and close the gap so sections stay numbered 1..N for that wheel */
  async deleteConsequence(c: Consequence): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.delete(consequences).where(eq(consequences.id, c.id));
      const rest = await tx.select().from(consequences)
        .where(and(eq(consequences.userId, c.userId!), eq(consequences.type, c.type)))
        .orderBy(asc(consequences.section), asc(consequences.id));
      for (let i = 0; i < rest.length; i++) {
        if (rest[i].section !== i + 1) {
          await tx.update(consequences).set({ section: i + 1 }).where(eq(consequences.id, rest[i].id));
        }
      }
      // A family that empties its wheels on purpose keeps them empty (no starter items coming back).
      await tx.insert(appSettings).values({ key: wheelsSeededKey(c.userId!), value: new Date().toISOString() }).onConflictDoNothing();
    });
  },
  /** Gives a brand-new family the starter wheels, once. A family that later empties them stays empty. */
  async ensureFamilyDefaults(familyId: number): Promise<void> {
    const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(consequences)
      .where(eq(consequences.userId, familyId));
    if (count > 0) return;
    const [seeded] = await db.select().from(appSettings).where(eq(appSettings.key, wheelsSeededKey(familyId)));
    if (seeded) return;
    const rows = [...DEFAULT_GOOD_CONSEQUENCES, ...DEFAULT_BAD_CONSEQUENCES, ...DEFAULT_FIGHTING_CONSEQUENCES]
      .map((c) => ({ ...c, userId: familyId }));
    await db.transaction(async (tx) => {
      const [claimed] = await tx.insert(appSettings).values({ key: wheelsSeededKey(familyId), value: new Date().toISOString() })
        .onConflictDoNothing().returning();
      if (claimed) await tx.insert(consequences).values(rows);
    });
  },

  // ---- pending (earned) consequences ----
  async getPendingForChildren(childIds: number[]): Promise<PendingConsequence[]> {
    if (childIds.length === 0) return [];
    return db.select().from(pendingConsequences)
      .where(inArray(pendingConsequences.childId, childIds))
      .orderBy(desc(pendingConsequences.createdAt));
  },
  async getPending(id: number): Promise<PendingConsequence | undefined> {
    const [p] = await db.select().from(pendingConsequences).where(eq(pendingConsequences.id, id));
    return p;
  },
  async addPending(data: {
    consequenceId: number | null; text: string; type: string; section: number; childId: number; userId: number;
  }, tx: Tx | typeof db = db): Promise<PendingConsequence> {
    const [p] = await tx.insert(pendingConsequences).values(data).returning();
    return p;
  },
  /** False when it was already checked off (another parent, or a double tap). */
  async completePending(id: number): Promise<boolean> {
    const done = await db.update(pendingConsequences).set({ completed: true, completedAt: new Date() })
      .where(and(eq(pendingConsequences.id, id), eq(pendingConsequences.completed, false))).returning({ id: pendingConsequences.id });
    return done.length > 0;
  },
  async deletePending(id: number): Promise<void> {
    await db.delete(pendingConsequences).where(eq(pendingConsequences.id, id));
  },
  /** Clears what is still open. What was already checked off stays, because the recap counts it. */
  async deletePendingForChildren(childIds: number[]): Promise<void> {
    if (childIds.length === 0) return;
    await db.delete(pendingConsequences).where(and(inArray(pendingConsequences.childId, childIds), eq(pendingConsequences.completed, false)));
  },

  // ---- good days ----
  async getGoodDayLogs(childId: number): Promise<GoodDayLog[]> {
    return db.select().from(goodDayLog).where(eq(goodDayLog.childId, childId)).orderBy(desc(goodDayLog.date));
  },
  async hasGoodDay(childId: number, day: string): Promise<boolean> {
    const [row] = await db.select({ id: goodDayLog.id }).from(goodDayLog)
      .where(and(eq(goodDayLog.childId, childId), eq(goodDayLog.day, day)));
    return !!row;
  },

  // ---- configuration ----
  async getConfiguration(familyId: number): Promise<Configuration> {
    const [cfg] = await db.select().from(configurations).where(eq(configurations.userId, familyId));
    if (cfg) return cfg;
    const [created] = await db.insert(configurations)
      .values({ userId: familyId, wheelSettings: DEFAULT_WHEEL_SETTINGS }).returning();
    return created;
  },
  async saveConfiguration(familyId: number, data: Partial<Configuration>): Promise<Configuration> {
    const existing = await this.getConfiguration(familyId);
    const { id: _id, userId: _u, ...rest } = data as any;
    const [cfg] = await db.update(configurations).set(rest).where(eq(configurations.id, existing.id)).returning();
    return cfg;
  },

  // ---- spins ----
  async createSpin(data: Omit<Spin, "createdAt" | "status">, tx: Reader = db): Promise<Spin> {
    const [s] = await tx.insert(spins).values(data).returning();
    return s;
  },
  async getSpin(id: string): Promise<Spin | undefined> {
    const [s] = await db.select().from(spins).where(eq(spins.id, id));
    return s;
  },
  /** A kid's Good spin that landed but hasn't been sent: open, or waiting on a respin answer. */
  async getLockedGoodSpin(childId: number, createdBy: number, tx: Reader = db): Promise<Spin | undefined> {
    const [s] = await tx.select().from(spins)
      .where(and(eq(spins.childId, childId), eq(spins.createdBy, createdBy), eq(spins.type, "good"), inArray(spins.status, ["open", "respin_asked"])))
      .orderBy(desc(spins.createdAt)).limit(1);
    return s;
  },

  // ---- spin requests ----
  async getSpinRequest(id: number): Promise<SpinRequest | undefined> {
    const [r] = await db.select().from(spinRequests).where(eq(spinRequests.id, id));
    return r;
  },
  async countPendingGoodRequests(childId: number, tx: Reader = db): Promise<number> {
    const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(spinRequests)
      .where(and(eq(spinRequests.childId, childId), eq(spinRequests.status, "pending"), eq(spinRequests.type, "good")));
    return count;
  },
  async getPendingRequestsForChildren(childIds: number[]): Promise<SpinRequest[]> {
    if (childIds.length === 0) return [];
    return db.select().from(spinRequests)
      .where(and(inArray(spinRequests.childId, childIds), eq(spinRequests.status, "pending")))
      .orderBy(desc(spinRequests.requestedAt));
  },
  async getRequestsForChild(childId: number): Promise<SpinRequest[]> {
    return db.select().from(spinRequests).where(eq(spinRequests.childId, childId))
      .orderBy(desc(spinRequests.requestedAt)).limit(50);
  },
};

export { db };

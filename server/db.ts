import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@shared/schema";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be set. Copy .env.example to .env and fill it in.");
}

// How many database connections this server keeps open at most. 10 suits a small database; with a bigger one
// (or Neon's pooled connection string, which has "-pooler" in its address) 20 to 40 handles a busy launch.
const poolMax = Math.max(1, parseInt(process.env.PG_POOL_MAX || "10", 10) || 10);

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  max: poolMax,
  // Fail a request after 10 s instead of waiting forever when every connection is busy,
  // and give idle connections back so a pausing database (Neon) can sleep.
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
});
// A dropped idle connection (database restart, network blip) must not crash the server.
pool.on("error", (err) => console.error("Database connection error:", err.message));

export const db = drizzle(pool, { schema });

/**
 * Indexes for the lookups every screen makes (a family's kids, wheels, earned list, requests).
 * Without them each lookup reads the whole table, which is fine for a few families and slow for thousands.
 * Safe to run on every start: IF NOT EXISTS skips ones that are there. Undo: DROP INDEX each name below.
 */
const INDEXES = [
  `CREATE INDEX IF NOT EXISTS users_parent_idx ON users (parent_id)`,
  `CREATE INDEX IF NOT EXISTS child_profiles_user_idx ON child_profiles (user_id)`,
  `CREATE INDEX IF NOT EXISTS child_profiles_child_user_idx ON child_profiles (child_user_id)`,
  `CREATE INDEX IF NOT EXISTS consequences_user_idx ON consequences (user_id)`,
  `CREATE INDEX IF NOT EXISTS pending_consequences_child_idx ON pending_consequences (child_id)`,
  `CREATE INDEX IF NOT EXISTS spins_child_idx ON spins (child_id)`,
  `CREATE INDEX IF NOT EXISTS spins_family_idx ON spins (family_id)`,
  `CREATE INDEX IF NOT EXISTS spin_requests_child_idx ON spin_requests (child_id)`,
  `CREATE INDEX IF NOT EXISTS configurations_user_idx ON configurations (user_id)`,
  `CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions (user_id)`,
];

export async function ensureIndexes() {
  for (const sql of INDEXES) {
    try {
      await pool.query(sql);
    } catch (err: any) {
      // Never block the app from starting over an index; it only makes things faster.
      console.warn("Index skipped:", sql, "-", err?.message);
    }
  }
}

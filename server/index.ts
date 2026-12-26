import "./env";
import express, { type Request, Response, NextFunction } from "express";
import compression from "compression";
import session from "express-session";
import connectPg from "connect-pg-simple";
import path from "path";
import { fileURLToPath } from "url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { pool, db, ensureIndexes } from "./db";
import { registerRoutes, errorHandler } from "./routes";
import { initPush } from "./push";
import { setupVite, serveStatic, contentSecurityPolicy, log } from "./vite";

const app = express();
const isProd = process.env.NODE_ENV === "production";
app.disable("x-powered-by");

if (isProd) app.set("trust proxy", 1); // hosts like Render/Railway/Fly sit behind a proxy

// Basic security headers
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  if (isProd) {
    res.setHeader("Strict-Transport-Security", "max-age=15552000");
    res.setHeader("Content-Security-Policy", contentSecurityPolicy());
  }
  next();
});
app.use(compression());

// Health check for uptime pingers. Answered before sessions, so it never touches the
// database: pings keep the web app awake while Neon can still pause when nobody is using it.
app.get("/healthz", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.type("text/plain").send("ok");
});

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false }));

let secret = process.env.SESSION_SECRET;
if (!secret) {
  if (isProd) throw new Error("SESSION_SECRET must be set in production");
  secret = "dev-only-secret-change-me";
  console.warn("SESSION_SECRET not set; using a development-only secret.");
}

// Login sessions live in Postgres, so restarts and redeploys don't log anyone out.
const PgStore = connectPg(session);
const sessionMiddleware = session({
  name: "gsbs.sid",
  // Expired logins are cleared twice a day, not every 15 minutes (the default), so the
  // database isn't woken up all day long and stays inside Neon's free compute hours.
  store: new PgStore({ pool, tableName: "session", createTableIfMissing: true, pruneSessionInterval: 12 * 60 * 60 }),
  secret,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd && process.env.COOKIE_SECURE !== "false",
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
  },
});
app.use(sessionMiddleware);

app.use((req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    if (req.path.startsWith("/api")) {
      log(`${req.method} ${req.path} ${res.statusCode} in ${Date.now() - start}ms`);
    }
  });
  next();
});

(async () => {
  // Create or update the database tables (safe to run on every start).
  const here = path.dirname(fileURLToPath(import.meta.url));
  const migrationsFolder = path.resolve(here, "..", "migrations");
  await migrate(db, { migrationsFolder });
  await ensureIndexes();
  await initPush();

  const server = await registerRoutes(app, sessionMiddleware);

  // Sends the error response and stops there (no re-throw, so one bad request can't crash the server).
  app.use((err: any, req: Request, res: Response, next: NextFunction) => errorHandler(err, req, res, next));

  if (!isProd) {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = parseInt(process.env.PORT || "5000", 10);
  server.listen({ port, host: "0.0.0.0" }, () => {
    log(`serving on port ${port}`);
    startKeepAwake();
  });
})().catch((err) => {
  console.error("Failed to start:", err);
  process.exit(1);
});

/**
 * Render's free plan sleeps after 15 minutes without visits. While the server is up it pings
 * its own public address every 10 minutes so it stays awake (the GitHub "Keep awake" workflow
 * wakes it again after a restart). One always-on free service uses about 744 of Render's 750
 * free hours a month. Set KEEP_AWAKE=false to turn this off.
 */
function startKeepAwake() {
  const base = process.env.RENDER_EXTERNAL_URL;
  if (!isProd || !base || process.env.KEEP_AWAKE === "false") return;
  const url = new URL("/healthz", base).toString();
  setInterval(() => {
    fetch(url, { signal: AbortSignal.timeout(30_000) }).catch(() => {});
  }, 10 * 60 * 1000).unref();
  log(`keep-awake ping every 10 minutes to ${url}`);
}

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});

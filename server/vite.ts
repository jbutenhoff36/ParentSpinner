import { createHash } from "crypto";
import express, { type Express } from "express";
import fs from "fs";
import path, { dirname } from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer, createLogger } from "vite";
import { type Server } from "http";
import viteConfig from "../vite.config";
import { nanoid } from "nanoid";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const viteLogger = createLogger();

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  console.log(`${formattedTime} [${source}] ${message}`);
}

export async function setupVite(app: Express, server: Server) {
  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    customLogger: {
      ...viteLogger,
      error: (msg, options) => {
        viteLogger.error(msg, options);
        process.exit(1);
      },
    },
    server: { middlewareMode: true, hmr: { server }, allowedHosts: true },
    appType: "custom",
  });

  app.use(vite.middlewares);
  app.use("*", async (req, res, next) => {
    const url = req.originalUrl;
    try {
      const clientTemplate = path.resolve(__dirname, "..", "client", "index.html");
      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(`src="/src/main.tsx"`, `src="/src/main.tsx?v=${nanoid()}"`);
      const page = await vite.transformIndexHtml(url, template);
      res.status(200).set({ "Content-Type": "text/html" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

export function serveStatic(app: Express) {
  const distPath = path.resolve(__dirname, "public");
  if (!fs.existsSync(distPath)) {
    throw new Error(`Could not find the build directory: ${distPath}, make sure to build the client first`);
  }
  // Built files have a hash in their name, so a changed file is a new address: phones can keep these for good.
  app.use("/assets", express.static(path.join(distPath, "assets"), { immutable: true, maxAge: "365d", index: false }), (_req, res) => {
    // A file from an older version that's gone. Answering with the page here would break the app in a confusing way.
    res.setHeader("Cache-Control", "no-store");
    res.status(404).type("text/plain").send("Not found");
  });
  app.use(express.static(distPath, {
    setHeaders: (res, file) => {
      // Always check for a new page and service worker; icons, sounds and launch screens can wait a day.
      res.setHeader("Cache-Control", /(\.html|sw\.js)$/.test(file) ? "no-cache" : "public, max-age=86400");
    },
  }));
  app.use("*", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.resolve(distPath, "index.html"));
  });
}

let policy: string | undefined;

/**
 * Which code and files the page may load: only KidSpin's own, plus pictures a parent links to.
 * The one small script inside index.html (light or dark before first paint) is allowed by its fingerprint.
 */
export function contentSecurityPolicy(): string {
  if (policy) return policy;
  const page = path.resolve(__dirname, "public", "index.html");
  const html = fs.existsSync(page) ? fs.readFileSync(page, "utf-8") : "";
  const inline = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), (m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`);
  policy = [
    "default-src 'self'",
    ["script-src 'self'", ...inline].join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: http:",
    "font-src 'self' data:",
    "connect-src 'self' wss:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
    "frame-ancestors 'none'",
  ].join("; ");
  return policy;
}

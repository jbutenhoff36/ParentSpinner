// A pretend mail service: catches what the app sends, so the tests can read it. Nothing leaves this computer.
import { createServer } from "node:http";

export async function openMailbox(port = 5056) {
  const mails = [];
  const server = createServer((req, res) => {
    let text = "";
    req.on("data", (d) => { text += d; });
    req.on("end", () => {
      mails.push(JSON.parse(text));
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ id: "test" }));
    });
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  const to = (address) => mails.filter((m) => m.to.includes(address));
  return {
    to,
    /** Waits for the nth email to an address (the app answers first and sends after). */
    async next(address, n = 1) {
      for (let i = 0; i < 60; i++) {
        if (to(address).length >= n) return to(address)[n - 1];
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`no email number ${n} for ${address}`);
    },
    close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }),
  };
}

export const codeIn = (mail) => mail.text.match(/^\d{6}$/m)[0];
export const linksIn = (mail) => [...mail.text.matchAll(/^(http\S+)$/gm)].map((m) => m[1]);
export const tokenIn = (mail) => linksIn(mail)[0].split("#")[1];

/** Adds an email to a parent and types the code back, as in Setup. */
export async function confirmEmail(client, box, email, currentPassword) {
  const before = box.to(email).length;
  await client.ok("POST", "/api/auth/email", { email, currentPassword });
  await client.ok("POST", "/api/auth/email/confirm", { code: codeIn(await box.next(email, before + 1)) });
}

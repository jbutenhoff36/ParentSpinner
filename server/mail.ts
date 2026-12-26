// Sends the few emails KidSpin needs (password reset, email check), through Resend's web API.
// Off until RESEND_API_KEY and EMAIL_FROM are set on the host (see README, "Turn on password reset by email").
const apiUrl = () => process.env.RESEND_API_URL || "https://api.resend.com/emails"; // only the tests change this

/**
 * The app's own public address for links in emails. Never taken from the request: whoever asks for
 * a reset could otherwise make the link in someone else's email point at their own site.
 */
export function publicUrl(): string | null {
  const url = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || (process.env.NODE_ENV === "production" ? "" : `http://localhost:${process.env.PORT || 5000}`);
  return url ? url.replace(/\/+$/, "") : null;
}

export const mailReady = () => !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM && publicUrl());

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** One line of an email: plain words, a big code to type in, or a button with a link. */
export type MailLine = string | { code: string } | { button: string; url: string };

export async function sendMail(to: string, subject: string, lines: MailLine[]): Promise<boolean> {
  if (!mailReady()) return false;
  const text = lines.map((l) => (typeof l === "string" ? l : "code" in l ? l.code : `${l.button}:\n${l.url}`)).join("\n\n");
  const html = `<div style="max-width:480px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:16px;line-height:1.5;color:#17171f">
<p style="font-size:20px;font-weight:800;margin:0 0 16px">KidSpin</p>
${lines.map((l) => typeof l === "string" ? `<p style="margin:0 0 16px">${escapeHtml(l)}</p>`
    : "code" in l ? `<p style="margin:0 0 16px;font-size:32px;font-weight:800;letter-spacing:6px">${escapeHtml(l.code)}</p>`
    : `<p style="margin:0 0 16px"><a href="${escapeHtml(l.url)}" style="display:inline-block;background:#17171f;color:#ffffff;padding:14px 24px;border-radius:999px;font-weight:700;text-decoration:none">${escapeHtml(l.button)}</a></p>
<p style="margin:0 0 16px;font-size:13px;color:#55555f;word-break:break-all">Or copy this address: ${escapeHtml(l.url)}</p>`).join("\n")}
</div>`;
  try {
    const res = await fetch(apiUrl(), {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text, html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return true;
    // Resend's error name says what to fix (such as a domain that isn't verified yet). Addresses stay out of the logs.
    const why = (await res.json().catch(() => null)) as { name?: string } | null;
    console.error("Email not sent:", res.status, why?.name ?? "");
  } catch (err) {
    console.error("Email not sent:", err instanceof Error ? err.name : "unknown error");
  }
  return false;
}

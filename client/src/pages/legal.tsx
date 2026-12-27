import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { APP_NAME } from "@/lib/brand";
import type { Providers } from "@/lib/api";

const UPDATED = "December 26, 2026";
// Set these on the host (they're read at build time). Children's privacy rules expect the
// operator's name and a way to reach them; leave one blank and the page says so plainly.
const SUPPORT_EMAIL = (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined) || "";
const OPERATOR_NAME = (import.meta.env.VITE_OPERATOR_NAME as string | undefined) || "";
const OPERATOR_ADDRESS = (import.meta.env.VITE_OPERATOR_ADDRESS as string | undefined) || "";

function Contact() {
  return (
    <>
      {OPERATOR_NAME && <p>{APP_NAME} is run by {OPERATOR_NAME}{OPERATOR_ADDRESS ? `, ${OPERATOR_ADDRESS}` : ""}.</p>}
      {SUPPORT_EMAIL ? (
        <p>Questions or requests, including asking to see or delete your kids' information: email <a className="font-semibold text-primary underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p>
      ) : (
        <p>Questions or requests: contact the person who runs this {APP_NAME} site, or the parent who invited you.</p>
      )}
    </>
  );
}

function LegalLayout({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main id="main" tabIndex={-1} className="screen px-3 outline-none sm:px-5">
      <article className="surface mx-auto max-w-2xl p-5 md:p-10">
        <Link href="/" className="inline-flex items-center gap-2 min-h-11 text-sm font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to {APP_NAME}
        </Link>
        <div className="mt-6 flex items-center gap-3">
          <BrandMark className="h-10 w-10" />
          <h1 className="text-2xl font-extrabold md:text-3xl">{title}</h1>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">Last updated {UPDATED}</p>
        <div className="mt-6 space-y-4 leading-relaxed [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-bold [&_li]:ml-5 [&_li]:list-disc">
          {children}
        </div>
      </article>
    </main>
  );
}

export function PrivacyPage() {
  // Email is only sent once it's set up on the host, so the policy mentions it only then.
  const { data: providers } = useQuery<Providers>({ queryKey: ["/api/auth/providers"] });
  const mail = !!providers?.passwordReset;
  return (
    <LegalLayout title="Privacy Policy">
      <p>{APP_NAME} helps a family track good days, earn spins, and keep a list of rewards and chores. It's made for parents to run with their kids, including kids under 13. This page explains what we keep, who can see it, and what parents can do about it. We only keep what the app needs to work, and we never sell it, show ads, or share it for advertising.</p>

      <h2>Parents come first</h2>
      <p>A parent or guardian starts every family. Before a family can add kids, a parent agrees to this policy for their kids. Kids can only make their own login with the family code a parent gives them, and only after a parent has agreed. If this policy changes what we keep about kids or who sees it, we'll ask parents to agree again.</p>

      <h2>What we keep about parents</h2>
      <ul>
        <li>Username, a securely hashed password (if you set one), an optional email{mail && " (used only to help you reset your password)"}, and the name you show your family.</li>
        <li>If you use Sign in with Google: your Google account ID, name, and email. We don't get your Google password or anything else in your Google account.</li>
        <li>A record of each time you agree to this policy: when, which version, and whether it was at sign-up or later. We also keep the exact words of each version you saw.</li>
      </ul>

      <h2>What we keep about kids</h2>
      <ul>
        <li>First name, and a picture if a parent or the kid adds one. Pictures are saved in our database. A parent can also use a link to a picture on another website, which that website then serves.</li>
        <li>Good days, spins, prizes, chores, trades, spins a parent hands out, and the family goal.</li>
        <li>What kids type when they ask for a bonus spin (for example "I cleaned the garage").</li>
        <li>If a kid makes their own login: a username and a hashed PIN or password. A kid can also add an email, or use Continue with Google, which gives us their Google account ID, name, and email.</li>
        <li>When each person last signed in, their notification settings, and which tips they've seen.</li>
      </ul>

      <h2>Information kept automatically</h2>
      <ul>
        <li>A sign-in cookie that keeps you logged in for up to 30 days. We don't use advertising or tracking cookies, and the app has no analytics or ad code.</li>
        <li>If you turn on notifications: a push address for that device.</li>
        <li>Basic server records of which parts of the app were used and when, to keep it running. Our hosting provider may also keep standard request logs.</li>
      </ul>

      <h2>Who can see it</h2>
      <ul>
        <li>Every parent and guardian in a family can see all of that family's information.</li>
        <li>Each kid sees their own progress and list, the family wheels, and the family goal.</li>
        <li>Anyone with your family's kid code can see your kids' first names and pictures, and your username, on the kid sign-in screen. Keep the code private. A parent can make a new one at any time, which stops the old one working.</li>
      </ul>

      <h2>Who we share it with</h2>
      <p>Nobody, except services that run the app for us and may only use the information to do that:</p>
      <ul>
        <li>Render hosts the app, and Neon hosts its database.</li>
        <li>Google, when someone chooses Sign in with Google.</li>
        {mail && <li>Resend delivers the emails we send to parents who add an email: password reset links, codes, and notes that their password or email changed. Kids are never emailed.</li>}
        <li>Your device's push service (for example Google or Apple) delivers notifications you turn on. Messages are encrypted so the push service can't read them.</li>
      </ul>
      <p>We may also share information if the law requires it.</p>

      <h2>What parents can do</h2>
      <ul>
        <li>See and change your kids' names, pictures, and history in the app.</li>
        <li>Remove a kid: their profile, history, requests, and login are deleted.</li>
        <li>Delete your own account under Setup. If you started the family, the whole family's information is deleted.</li>
        <li>Stop us keeping anything more about a kid by removing them, and ask us to see or delete anything using the contact below.</li>
      </ul>
      <p>Kids can't delete their own login. A parent removes it.</p>

      <h2>How long we keep it</h2>
      <p>We keep information while the account it belongs to exists, and delete it when a parent removes it or deletes the account. Expired sign-ins are cleared from our database automatically.</p>

      <h2>Keeping it safe</h2>
      <p>Passwords and PINs are stored as secure hashes, connections use encryption, and only people in a family can sign in to see its information.</p>

      <h2>Contact</h2>
      <Contact />
    </LegalLayout>
  );
}

export function TermsPage() {
  return (
    <LegalLayout title="Terms of Service">
      <p>By using {APP_NAME}, you agree to these terms.</p>
      <h2>The service</h2>
      <p>{APP_NAME} is a free family tool for logging good days, spinning for rewards and consequences, and sharing chores. It's provided as is, without warranties, and may change or be unavailable at times.</p>
      <h2>Your account</h2>
      <ul>
        <li>Parents and guardians are responsible for their family's accounts, including the kids they add.</li>
        <li>Keep your password and invite codes private. Anyone with the parent invite code can join as a parent.</li>
        <li>Don't use the app for anything unlawful or to harm others.</li>
      </ul>
      <h2>Your content</h2>
      <p>What you enter stays yours. You let us store and show it so the app works for your family. See the <Link href="/privacy" className="font-semibold text-primary underline">Privacy Policy</Link>.</p>
      <h2>Ending use</h2>
      <p>You can stop using {APP_NAME} at any time. We may suspend accounts that misuse the service.</p>
      <h2>Liability</h2>
      <p>To the extent the law allows, we aren't liable for indirect or incidental losses from using the app.</p>
      <h2>Changes</h2>
      <p>We may update these terms. The date above shows the latest version.</p>
      <h2>Contact</h2>
      <Contact />
    </LegalLayout>
  );
}

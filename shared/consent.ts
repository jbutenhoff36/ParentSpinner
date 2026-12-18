/**
 * The parent privacy notice and consent.
 *
 * A parent agrees once when they sign up, and again whenever CONSENT_VERSION changes
 * (change it whenever the Privacy Policy changes what KidSpin collects about kids or who sees it).
 * Kids can't make a login until a parent in their family has agreed to the current version.
 */
export const CONSENT_VERSION = "2026-12-16";

/** Short list shown next to the checkbox. Keep it in step with the Privacy Policy. */
export const CONSENT_POINTS = [
  "Your kids' first names and any pictures you or they add, plus good days, spins, prizes, chores and the notes kids type when they ask for a bonus spin.",
  "A login for each kid who makes one: a username and PIN, or their Google name and email if they use Continue with Google.",
  "Anyone with your family code can see your kids' first names and pictures on the kid sign-in screen, so keep the code private.",
  "We use this only to run KidSpin for your family. We don't sell it, show ads or share it with anyone except the services that host the app.",
  "You can change or delete any of it, or delete your family's account, at any time from the app.",
];

/**
 * The words next to the checkbox, as a parent reads them (the component adds links on
 * "Privacy Policy" and "Terms"). Saved with each version in consent_notices, so keep them identical.
 */
export const CONSENT_STATEMENT =
  "I'm a parent or legal guardian, 18 or older. I've read the Privacy Policy and Terms, and I agree to KidSpin keeping this information about my kids so it can run for my family.";

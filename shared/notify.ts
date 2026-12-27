/**
 * Kinds of phone notification. Each person can turn any of these off for themselves
 * (stored in users.notify_prefs as { key: false }). In-app alerts still show while the app is open.
 */
export type NotifyCategory = "spins" | "badSpins" | "prizes" | "list" | "requests" | "kidSpins" | "family" | "recap" | "familyGoal";

export const NOTIFY_CATEGORIES: { key: NotifyCategory; role: "parent" | "child"; label: string; hint: string }[] = [
  { key: "spins", role: "child", label: "Spins I earn", hint: "Good days, a finished streak, bonus spins" },
  { key: "badSpins", role: "child", label: "Bad spins to do", hint: "When a parent gives you a Bad or Big Bad spin" },
  { key: "prizes", role: "child", label: "Answers from my parent", hint: "Prizes, bonus spins, trades and finished chores" },
  { key: "recap", role: "child", label: "My monthly recap", hint: "How your month went, on the 1st" },
  { key: "list", role: "child", label: "Things added to my list", hint: "Prizes and chores on My list" },
  { key: "familyGoal", role: "child", label: "Family goal", hint: "A new goal, or when the family wins it" },
  { key: "requests", role: "parent", label: "Kids asking for something", hint: "Keeping a prize, bonus spins, trades, finished chores" },
  { key: "kidSpins", role: "parent", label: "Kids spinning a Bad spin", hint: "What they landed on" },
  { key: "family", role: "parent", label: "Family updates", hint: "New parents, kid accounts, a family goal won" },
  { key: "recap", role: "parent", label: "Monthly recap", hint: "How the family's month went, on the 1st" },
];

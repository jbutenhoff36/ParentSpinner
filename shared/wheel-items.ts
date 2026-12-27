/** A Bad wheel item that lets the kid off, like "Mercy: no chore this time". There is nothing to do, so it never goes on a list. */
export const isMercy = (text: string | null | undefined) => /^\s*mercy\b/i.test(text ?? "");

/** What an item means when its name alone leaves people guessing who decides. */
export function whatItMeans(text: string, forKid: boolean): string | null {
  if (/^\s*kid['\u2019]?s['\u2019]? choice\s*$/i.test(text)) return forKid ? "You decide what it is. Check it with your parent." : "The kid decides what it is, and you OK it.";
  if (/^\s*parent['\u2019]?s['\u2019]? choice\s*$/i.test(text)) return forKid ? "Your parent decides what it is." : "You decide what it is.";
  if (isMercy(text)) return forKid ? "Lucky! Nothing goes on your list." : "Lucky one: nothing goes on their list.";
  return null;
}

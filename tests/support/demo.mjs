// Fills a made-up family with enough going on that every screen has something to show.
import { makeFamily, dayKey } from "./client.mjs";

export async function demoFamily(base) {
  const fam = await makeFamily(base, { kids: ["Robin", "Sam", "Alex"] });
  const { parent: p, kids: [robin, sam, alex] } = fam;
  await p.ok("POST", "/api/auth/onboarding", { done: true });
  await p.ok("POST", "/api/config", { goodDaysRequired: 5 });
  for (const d of [6, 5, 4, 3, 2, 1]) await p.ok("POST", `/api/children/${robin.id}/goodday`, { day: dayKey(d) });
  for (const d of [4, 2, 1]) await p.ok("POST", `/api/children/${sam.id}/goodday`, { day: dayKey(d) });
  for (const [kid, type, text] of [
    [robin, "good", "Pick the movie"], [robin, "good", "Stay up 30 minutes later"], [robin, "good", "Ice cream trip"],
    [robin, "good", "Choose dinner"], [robin, "bad", "Unload the dishwasher"], [robin, "bad", "Wipe the table"], [sam, "good", "Extra story at bedtime"],
    [sam, "bad", "Take out the trash"], [alex, "fighting", "No screens tonight"],
  ]) await p.ok("POST", "/api/pending", { childId: kid.id, type, text });
  // One chore a kid says is done, and one a parent sent back.
  const chore = async (kid, text) => (await kid.client.ok("GET", "/api/pending")).find((x) => x.text === text).id;
  await robin.client.ok("POST", `/api/pending/${await chore(robin, "Unload the dishwasher")}/did-it`);
  const trash = await chore(sam, "Take out the trash");
  await sam.client.ok("POST", `/api/pending/${trash}/did-it`);
  await p.ok("POST", `/api/pending/${trash}/not-yet`);
  await p.ok("POST", "/api/family-goal", { days: 14, prize: "Family trip to the water park" });
  await p.ok("POST", `/api/children/${sam.id}/bonus-spin`, {});
  await p.ok("POST", `/api/children/${alex.id}/assign-spin`, { type: "bad", reason: "Skipped homework" });
  const spin = await sam.client.ok("POST", "/api/spins", { type: "good" });
  await sam.client.ok("POST", "/api/spinrequests", { spinId: spin.spinId });
  await sam.client.ok("POST", "/api/bonus-requests", { reason: "I cleaned the garage without being asked" });
  const mine = await robin.client.ok("GET", `/api/children/${robin.id}/pending`);
  const goods = mine.filter((x) => x.type === "good").slice(0, 3).map((x) => x.id);
  await robin.client.ok("POST", "/api/trade-requests", { itemIds: goods });
  return fam;
}

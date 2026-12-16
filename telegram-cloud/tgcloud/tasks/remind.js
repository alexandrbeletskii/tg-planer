import { db, tasks } from "sdk";
import { load, persist, reminderJobs } from "../lib/store.js";
import { touches, timeLabel } from "../lib/time.js";
import { assignmentText } from "../lib/responsibility.js";
import { deliver } from "../lib/personal.js";
import { card, eventLink } from "../lib/telegram.js";
export async function processFamily(id, now) {
  const f = await load(id);
  if (!f || f.due == null || f.due > now) return;
  const jobs = reminderJobs(f, now)
    .filter((j) => j.at >= f.due && j.at <= now && !f.delivery[j.key])
    .slice(0, 10);
  for (const j of jobs) f.delivery[j.key] = true;
  // Reserve with a revision check before calling Telegram.
  await persist(f, now);
  for (const j of jobs) {
    const current = await load(id);
    const recipient = current?.people[j.slot];
    if (!recipient?.active || !recipient.uid || !current.delivery[j.key])
      continue;
    try {
      if (j.day) {
        const tomorrow = current.events
          .filter((e) => touches(e, j.day))
          .sort(
            (a, b) =>
              a.day.localeCompare(b.day) || a.time.localeCompare(b.time),
          );
        const links = tomorrow
          .filter((e) => e.ride && !e.owner && e.day === j.day)
          .slice(0, 6)
          .map((e) => [
            eventLink(
              current,
              e,
              "Кто поедет? · " + timeLabel(e) + " · " + e.title.slice(0, 24),
            ),
          ]);
        const lines = tomorrow.map(
          (e) =>
            timeLabel(e, j.day) +
            " · " +
            (e.who ? current.people[e.who].name + " · " : "") +
            e.title +
            (e.task ? " — " + assignmentText(e, current.people, j.slot) : ""),
        );
        if (lines.length)
          await deliver(recipient.uid, {
            ...(links.length
              ? { reply_markup: { inline_keyboard: links } }
              : {}),
            text: (
              current.name +
              " · Планы на завтра · " +
              j.day +
              "\n" +
              lines.join("\n")
            ).slice(0, 4000),
          });
      } else {
        const e = current.events.find((v) => v.id === j.id);
        if (e)
          await deliver(
            recipient.uid,
            card(current, e, "Через два часа\n", j.slot),
          );
      }
    } catch (err) {
      if (err.code === 429 || err.code >= 500) {
        const retry = await load(id);
        if (retry?.people[j.slot]?.active && retry.delivery[j.key]) {
          delete retry.delivery[j.key];
          retry.due = Math.min(retry.due ?? j.at, j.at);
          await persist(retry, now);
        }
      }
    }
  }
}
export default async function remind() {
  const now = Date.now();
  const rows = await db.all(
    "SELECT id FROM families WHERE due<=:now ORDER BY due LIMIT 12",
    { ":now": now },
  );
  for (const row of rows)
    try {
      await processFamily(row.id, now);
    } catch {
      console.warn("Reminder deferred", row.id);
    }
  if (rows.length === 12) await tasks.enqueue("remind", {}, { delay: 5 });
}

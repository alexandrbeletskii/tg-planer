import { deliver } from "./personal.js";
import {
  conflictText,
  assignmentText,
  canClaim,
  canDecline,
} from "./responsibility.js";
import { timeLabel } from "./time.js";
export const appURL = "https://t.me/FirstTimeHearingBot?startapp";
export const openApp = { text: "Открыть планер", url: appURL };
export const eventLink = (f, e, text) => ({
  text,
  url: appURL + "=event_" + f.id + "_" + e.id,
});
export function card(f, e, prefix = "", slot) {
  const actions = [];
  const clash =
    slot && (canClaim(e, slot) || e.owner === slot || e.who === slot)
      ? conflictText(f, e, [slot])
      : "";
  const add = (action, text) =>
    actions.push({
      text,
      callback_data: action + ":" + e.id + ":" + e.version + ":" + f.id,
    });
  if (!e.task) add("hear", "Слышу! · " + e.seen.length);
  else {
    if (canClaim(e, slot)) {
      if (clash)
        actions.push({
          text: e.task + " несмотря на планы",
          callback_data: ["accept", e.id, e.version, f.id, f.rev].join(":"),
        });
      else add("claim", e.task);
    }
    if (canDecline(e, slot)) add("decline", "Не смогу");
    if (slot != null && e.owner === slot) add("release", "Уже не смогу");
  }
  const rows = actions.length ? [actions] : [];
  rows.push([eventLink(f, e, "Открыть событие")]);
  const status = assignmentText(e, f.people, slot);
  return {
    text:
      f.name +
      " · " +
      prefix +
      e.day +
      " · " +
      timeLabel(e) +
      " · " +
      f.people[e.who].name +
      "\n" +
      e.title +
      (status ? "\n" + status : "") +
      (clash ? "\n⚠️ Пересечение с вашими планами\n" + clash : ""),
    reply_markup: { inline_keyboard: rows },
  };
}
const updates = {
  save: "План в календаре",
  claim: "Договорились!",
  decline: "Ответ на просьбу",
  release: "Снова нужна помощь",
};
function notification(f, e, name, action, slot, summary) {
  if (action === "stopSeries")
    return {
      text:
        f.name +
        " · " +
        name +
        " отменяет «" +
        e.title +
        "» с " +
        e.day +
        " и все следующие встречи серии.",
    };
  if (summary) return card(f, e, name + " · " + summary + "\n", slot);
  if (action === "cancel")
    return {
      text:
        f.name + " · Отмена · " + e.day + " " + timeLabel(e) + " · " + e.title,
    };
  if (action === "note")
    return {
      text:
        f.name +
        " · " +
        name +
        " о плане «" +
        e.title +
        "»\n" +
        e.notes.at(-1).text,
      reply_markup: { inline_keyboard: [[eventLink(f, e, "Обсудить")]] },
    };
  return card(f, e, name + " · " + updates[action] + "\n", slot);
}
export async function notify({ f, event: e, me, summary }, action) {
  if (
    ![
      "save",
      "stopSeries",
      "cancel",
      "note",
      "claim",
      "decline",
      "release",
    ].includes(action)
  )
    return;
  const name = f.people[me].name;
  let failed = false;
  for (const [i, p] of f.people.entries()) {
    if (!p.uid || !p.active || i === me) continue;
    try {
      await deliver(p.uid, notification(f, e, name, action, i, summary));
    } catch {
      failed = true;
    }
  }
  if (failed) throw Error("Delivery failed");
}

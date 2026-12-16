import { startMs, endMs, timeLabel, minute } from "./time.js";
export function verbs(title) {
  if (/забра|забер|забир/iu.test(title))
    return ["Я заберу", "Кто заберёт?", "Заберёт", "Вы забираете"];
  if (/отвез|отвоз/iu.test(title))
    return ["Я отвезу", "Кто отвезёт?", "Отвезёт", "Вы отвозите"];
  if (/купи|куплю/iu.test(title))
    return ["Я куплю", "Кто купит?", "Купит", "Вы покупаете"];
  return ["Я сделаю", "Кто сделает?", "Берёт", "Вы взяли это дело"];
}
export const canClaim = (e, me) =>
  !!e.task &&
  !e.owner &&
  (!e.requestedTo ||
    (e.requestedTo === me && !e.declinedBy) ||
    (!!e.declinedBy && e.requester === me));
export const canDecline = (e, me) =>
  !!e.task &&
  !e.owner &&
  !e.declinedBy &&
  !!e.requestedTo &&
  e.requestedTo === me;
export function assignmentText(e, people, me) {
  if (!e.task) return "";
  const [, question, verb, you] = verbs(e.title);
  const name = (i) => people[i]?.name || "Участник";
  if (e.ride) {
    if (e.owner) return e.owner === me ? "Вы едете" : "Поедет " + name(e.owner);
    if (e.declinedBy)
      return (
        (e.declinedBy === me
          ? "Вы отказались"
          : name(e.declinedBy) + " не сможет") + " · Кто поедет?"
      );
    if (canDecline(e, me))
      return name(e.requester) + " просит поехать. Сможете?";
    return e.requestedTo
      ? "Кто поедет? Ждём ответа · " + name(e.requestedTo)
      : "Кто поедет?";
  }
  if (e.childcare) {
    if (e.owner)
      return e.owner === me ? "Вы с детьми" : "С детьми — " + name(e.owner);
    if (e.declinedBy)
      return (
        (e.declinedBy === me
          ? "Вы отказались"
          : name(e.declinedBy) + " не сможет") +
        " · С детьми пока некому остаться"
      );
    if (canDecline(e, me))
      return name(e.requester) + " просит остаться с детьми. Сможете?";
    return e.requestedTo
      ? "Кто с детьми? Ждём ответа · " + name(e.requestedTo)
      : "Кто останется с детьми?";
  }
  if (e.owner) return e.owner === me ? you : verb + " " + name(e.owner);
  if (e.declinedBy)
    return (
      (e.declinedBy === me
        ? "Вы отказались"
        : name(e.declinedBy) + " не сможет") + " · Пока никто не взял"
    );
  if (canDecline(e, me)) return name(e.requester) + " просит вас. Сможете?";
  return e.requestedTo ? "Ждём ответа · " + name(e.requestedTo) : question;
}

// Intervals include their start but not their end. A plan with no duration
// occupies just its specified minute, never an assumed full hour.
export function conflicts(f, event, slot) {
  const start = startMs(event),
    end = Math.max(start + minute, endMs(event));
  if (!Number.isFinite(end)) return [];
  return f.events
    .filter((other) => {
      if (
        event.endDay &&
        other.endDay &&
        (other.day > event.endDay || other.endDay < event.day)
      )
        return false;
      if (event.id != null && other.id === event.id) return false;
      if (
        slot &&
        other.who !== slot &&
        other.owner !== slot &&
        !(other.who === 0 && !other.task)
      )
        return false;
      const from = startMs(other);
      return from < end && Math.max(from + minute, endMs(other)) > start;
    })
    .sort((a, b) => startMs(a) - startMs(b));
}
export function conflictText(f, event, slots) {
  const lines = [];
  for (const slot of new Set(slots)) {
    for (const other of conflicts(f, event, slot)) {
      const name =
        f.people[slot || other.who || other.owner || 0]?.name || "Все";
      const text =
        name +
        " · " +
        other.day.slice(8) +
        "." +
        other.day.slice(5, 7) +
        " · " +
        timeLabel(other) +
        " — " +
        (other.childcare && other.owner === slot ? "С детьми · " : "") +
        other.title;
      lines.push(text);
    }
  }
  return (
    lines.slice(0, 4).join("\n") +
    (lines.length > 4 ? "\nЕщё пересечений: " + (lines.length - 4) : "")
  );
}
export function planSlots(who, to) {
  return to > 0 ? (who ? [who, to] : [to]) : [who];
}

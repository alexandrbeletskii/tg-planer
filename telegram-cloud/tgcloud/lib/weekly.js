import { conflictText } from "./responsibility.js";
import { stamp, normalizePeriod, localDay, endMs, startMs } from "./time.js";
const dayMs = 86400000;
export const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
export const weekday = (day) =>
  (new Date(stamp(day, "00:00")).getUTCDay() + 6) % 7;
export const dayLabel = (day) => day.slice(8) + "." + day.slice(5, 7);
export function weekly(input, offset, now = Date.now()) {
  const { days, until } = input.repeat || {};
  const invalid = (error) => ({ error, items: [] });
  if (
    !Array.isArray(days) ||
    !days.length ||
    days.length > 7 ||
    days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)
  )
    return invalid("Выберите хотя бы один день недели");
  const base = normalizePeriod(input);
  if (!base) return invalid("Укажите начало и окончание");
  const first = stamp(base.day, "00:00"),
    last = stamp(until, "00:00");
  if (!Number.isFinite(last) || last < first || last - first > 365 * dayMs)
    return invalid("Выберите дату окончания в пределах года от начала");
  const delta = stamp(base.endDay, "00:00") - first;
  const items = [];
  for (let date = first; date <= last; date += dayMs) {
    const day = localDay(0, date);
    if (!days.includes(weekday(day))) continue;
    const item = normalizePeriod({
      ...base,
      day,
      endDay: localDay(0, date + delta),
    });
    if (!item) return invalid("Проверьте дату окончания");
    if (endMs(item, offset) <= now) continue;
    if (items.length && endMs(items.at(-1)) > startMs(item))
      return invalid(
        "Одна встреча заканчивается после начала следующей. Сократите интервал.",
      );
    items.push(item);
  }
  if (!items.length) return invalid("До указанной даты нет подходящих встреч");
  return {
    items,
    label:
      weekdays.filter((_, i) => days.includes(i)).join(", ") +
      " · до " +
      dayLabel(until) +
      "." +
      until.slice(0, 4),
  };
}

export function batchConflict(f, batch, slots) {
  const clashes = [];
  for (const period of batch.items) {
    const text = conflictText(f, period, slots);
    if (text) clashes.push(text);
  }
  return (
    clashes.slice(0, 3).join("\n") +
    (clashes.length > 3
      ? "\nЕщё дат с пересечениями — " + (clashes.length - 3)
      : "")
  );
}

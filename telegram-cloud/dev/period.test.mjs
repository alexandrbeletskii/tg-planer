import test from "node:test";
import assert from "node:assert/strict";
import {
  minute,
  normalizePeriod,
  startMs,
  endMs,
  touches,
  timeLabel,
  parsePlan,
} from "../tgcloud/lib/time.js";

const day = "2026-12-31",
  tomorrow = "2027-01-01";
const range = { kind: "range", day, time: "22:15", endTime: "02:30" };
const parse = (text) => parsePlan(text, 600, Date.UTC(2026, 11, 31, 0)); // 10:00 in UTC+10

test("legacy points keep their shape, including local midnight", () => {
  const e = { day, time: "00:00" };
  assert.deepEqual(normalizePeriod(e), {
    ...e,
    kind: "point",
    endDay: day,
    endTime: e.time,
  });
  assert.equal(startMs(e, 600), Date.UTC(2026, 11, 30, 14));
  assert.equal(endMs(e, 600), startMs(e, 600));
  assert.equal(timeLabel(e), "00:00");
  assert.ok(touches(e, day));
  assert.ok(!touches(e, tomorrow));
  assert.deepEqual(parse("Завтра в семь вечера ужин"), {
    title: "Ужин",
    time: "19:00",
    day: tomorrow,
    who: 0,
    task: "",
  });
});

test("all-day is half-open, shifts run for exactly 24 hours", () => {
  const all = normalizePeriod({ day, kind: "all", time: "15:15" });
  assert.deepEqual(all, {
    day,
    kind: "all",
    time: "00:00",
    endDay: tomorrow,
    endTime: "00:00",
  });
  assert.equal(timeLabel(all), "Весь день");
  assert.ok(touches(all, day));
  assert.ok(!touches(all, tomorrow));
  const shift = normalizePeriod({
    kind: "shift",
    day,
    time: "08:00",
    endTime: "14:00",
  });
  assert.equal(shift.endDay, tomorrow);
  assert.equal(shift.endTime, "08:00");
  assert.equal(endMs(shift, -210) - startMs(shift, -210), 1440 * minute);
  assert.ok(touches(shift, tomorrow));
  assert.equal(timeLabel(shift), "08:00–08:00 +1");
  assert.equal(timeLabel(shift, tomorrow), "До 08:00");
});

test("same-day, cross-midnight and multi-day intervals", () => {
  assert.equal(normalizePeriod({ ...range, endTime: "23:00" }).endDay, day);
  assert.equal(
    normalizePeriod({ ...range, endTime: range.time }).endDay,
    tomorrow,
  );
  assert.equal(endMs(range, 600) - startMs(range, 600), 255 * minute);
  assert.ok(touches(range, day));
  assert.ok(touches(range, tomorrow));
  assert.equal(timeLabel(range, tomorrow), "До 02:30");
  assert.ok(!touches({ ...range, endTime: "00:00" }, tomorrow));
  const multi = { ...range, endDay: "2027-01-03" };
  assert.ok(touches(multi, tomorrow));
  assert.ok(!touches(multi, "2027-01-04"));
  assert.match(timeLabel(multi, tomorrow), /продолжение/);
  assert.equal(
    normalizePeriod({ ...range, day: "2028-02-28" }).endDay,
    "2028-02-29",
  );
});

test("bad ranges fail validation rather than silently correcting explicit dates", () => {
  for (const value of [
    null,
    {},
    { ...range, kind: "other" },
    { ...range, day: "2027-02-29" },
    { ...range, endDay: day },
    { ...range, endDay: "2026-11-30" },
    { ...range, endTime: "24:00" },
    { ...range, endTime: "08:60" },
    { ...range, endTime: undefined },
  ]) {
    assert.equal(normalizePeriod(value), null);
    assert.ok(Number.isNaN(endMs(value)));
    assert.ok(!touches(value, day));
  }
});

test("Russian texts and dictated schedules", () => {
  assert.equal(parse("Сегодня на весь день прогулка").kind, "all");
  assert.equal(parse("Завтра весь день занятие").time, "00:00");
  assert.equal(parse("Завтра дежурство на сутки").time, "08:00");
  assert.equal(parse("Завтра сутки с 09:30 смена").endTime, "09:30");
  assert.equal(
    parse("Завтра смена с восьми утра до восьми вечера").endTime,
    "20:00",
  );
  assert.equal(parse("Завтра работа с 08:00 до 08:00").endDay, "2027-01-02");
  assert.equal(parse("Сегодня с 9 до 12 бассейн").title, "Бассейн");
  assert.equal(
    parse("31.12 с 21:00 до 01.01 в 08:00 праздник").endDay,
    tomorrow,
  );
  assert.equal(
    parse("Завтра от 11:30 до 12:00 забрать Лёву").title,
    "Забрать Лёву",
  );
  assert.equal(parse("Завтра 22:00–02:30 кино").endTime, "02:30");
  assert.equal(parse("Сегодня с 07:00 до 10:00 бассейн"), null);
  assert.equal(parse("Завтра с 08:00 до 26:00 кино"), null);
  assert.equal(parse("Завтра на сутки с 08:00 до 16:00 смена"), null);
  assert.equal(parse("31.02 на весь день праздник"), null);
});

test("dash typography and explicit next-day ending", () => {
  for (const separator of [" - ", " – ", " — ", "−"]) {
    const p = parse("Завтра смена 08:00" + separator + "08:00");
    assert.equal(p.endDay, "2027-01-02");
    assert.equal(p.title, "Смена");
  }
  const event = parse("Завтра с 9 до 12 следующего дня дежурство");
  assert.equal(event.endDay, "2027-01-02");
  assert.equal(event.title, "Дежурство");
});

import "./register.js";
await import("../tgcloud/schema.js");
const { sent, kv } = await import("sdk");
const { planner, persist, load } = await import("../tgcloud/lib/store.js");
const { setEnabled } = await import("../tgcloud/lib/personal.js");
const { processFamily } = await import("../tgcloud/tasks/remind.js");
const { draft } = await import("../tgcloud/lib/chat.js");

test("chat drafts keep the selected period and show its full label", async () => {
  const f = { name: "Семья", id: 42, offset: 600, events: [] };
  const user = { id: 414, first_name: "Аня" };
  for (const [text, kind, label] of [
    ["Завтра на весь день прогулка", "all", "Весь день"],
    ["Завтра с 22 до 8 смена", "range", "22:00–08:00 +1"],
    ["Завтра смена на сутки", "shift", "08:00–08:00 +1"],
  ]) {
    await draft(f, user.id, user, text);
    assert.ok(sent.at(-1).text.includes(label), sent.at(-1).text);
    const saved = await kv.get("draft:" + user.id + ":" + sent.length);
    assert.equal(saved.v.kind, kind);
    assert.equal(timeLabel(saved.v), label);
  }
});

test("daily digests cover ongoing events, reminders fire only before the start", async () => {
  const user = { id: 416, first_name: "Лена" };
  const { family } = await planner(
    { action: "create", name: "Семья", offset: 600 },
    user,
  );
  const f = await load(family);
  await setEnabled(user.id, true);
  const base = { who: 0, version: 1, seen: [], likes: [], notes: [] };
  f.events = [
    { ...base, id: 1, title: "Каникулы", day, kind: "all", time: "00:00" },
    { ...base, id: 2, title: "Смена", day, kind: "shift", time: "08:00" },
    { ...base, id: 3, title: "Поезд", ...range, endDay: "2027-01-03" },
    {
      ...base,
      id: 4,
      title: "Ужин",
      ...range,
      time: "23:00",
      endTime: "00:00",
    },
  ];
  const midnight = startMs(f.events[0], 600);
  await persist(f, midnight - 1440 * minute);
  const before = sent.length;
  for (const delta of [-240, -120, 360, 1200, 1215, 1260, 2640, 4080]) {
    const now = midnight + delta * minute;
    await processFamily(family, now);
    await processFamily(family, now + 1000);
  }
  const messages = sent.slice(before).map((m) => m.text);
  const digests = messages.filter((m) => m.includes("Планы на завтра"));
  assert.equal(digests.length, 4);
  assert.equal(messages.length, 7);
  assert.match(digests[0], /Весь день · Каникулы/);
  assert.match(digests[1], /До 08:00 · Смена/);
  assert.doesNotMatch(digests[1], /Каникулы|Ужин/);
  assert.match(digests[2], /продолжение · Поезд/);
  assert.match(digests[3], /До 02:30 · Поезд/);
  assert.equal((await load(family)).due, null);
});

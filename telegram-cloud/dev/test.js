import "../tgcloud/schema.js";
import test from "node:test";
import assert from "node:assert/strict";
import { sent, kv, api } from "sdk";
import endpoint from "../tgcloud/endpoints/planner.js";
import bot from "../tgcloud/handlers/message.js";
import callback from "../tgcloud/handlers/callback_query.js";
import { parsePlan, stamp, localDay, minute } from "../tgcloud/lib/time.js";
import { load, persist } from "../tgcloud/lib/store.js";
import { processFamily } from "../tgcloud/tasks/remind.js";
const user = (id) => ({ id, first_name: "User " + id });
const call = (id, action, p = {}) =>
  endpoint({ action, ...p }, { initData: { user: user(id) } });
const make = async (id = 1) => ({
  family: (await call(id, "create", { name: "Тест", offset: 600 })).family,
});
const invite = async (f, id = 1) => ({
  ...f,
  token: (await call(id, "invite", f)).code.split("_")[1],
});
const plan = (f) => ({
  ...f,
  title: "За ребёнком",
  task: "Я заберу",
  day: localDay(600, Date.now() + 86400000 * 2),
  time: "11:05",
  who: 0,
});
test("verified identity, family isolation, single-use invite, removing member", async () => {
  const f = await make(),
    g = await make(3);
  await assert.rejects(call(1, "read", { ...g, uid: 3 }));
  await assert.rejects(call(2, "invite", f));
  const link = await invite(f);
  assert.equal((await call(2, "preview", link)).events, undefined);
  await call(2, "join", link);
  await assert.rejects(call(3, "join", link));
  assert.equal((await call(2, "list")).families.length, 1);
  await assert.rejects(call(2, "removeMember", { ...f, who: 1 }));
  await call(1, "removeMember", { ...f, who: 2 });
  await assert.rejects(call(2, "read", f));
  assert.equal((await call(2, "list")).families.length, 0);
});
test("concurrent joining, revocation, stale family write", async () => {
  const f = await make();
  const link = await invite(f);
  const responses = await Promise.allSettled([
    call(2, "join", link),
    call(3, "join", link),
  ]);
  assert.equal(responses.filter((r) => r.status === "fulfilled").length, 1);
  const l = await invite(f);
  const stale = await load(f.family);
  await call(1, "revoke", f);
  await assert.rejects(persist(stale));
  await assert.rejects(call(2, "join", l));
});
test("claims, replies, reactions, reschedule invalidates agreements and old buttons", async () => {
  const f = await make();
  await call(2, "join", await invite(f));
  const e = (await call(2, "save", plan(f))).events[0],
    data = { ...f, id: e.id, version: e.version };
  await call(2, "hear", data);
  await call(1, "claim", data);
  await assert.rejects(call(2, "claim", data));
  await call(2, "note", { ...data, text: "На месте" });
  await call(2, "like", { ...data, note: -1 });
  const state = await call(1, "like", { ...data, note: 0 });
  assert.deepEqual(state.events[0].notes[0].likes, [1]);
  assert.deepEqual(state.events[0].likes, [2]);
  const moved = (await call(2, "save", { ...plan(f), ...data, time: "12:00" }))
    .events[0];
  assert.equal(moved.owner, null);
  assert.deepEqual(moved.seen, []);
  await assert.rejects(call(1, "claim", data));
  await call(1, "cancel", { ...data, version: moved.version });
  assert.equal((await call(2, "read", f)).events.length, 0);
});
test("child profiles, care journal and access", async () => {
  const f = await make();
  await call(2, "join", await invite(f));
  await call(1, "profile", { ...f, kind: "baby", name: "Мира" });
  const log = {
    ...f,
    who: 3,
    label: "Смесь",
    day: "2026-12-01",
    time: "15:30",
  };
  await assert.rejects(call(2, "log", { ...log, who: 2 }));
  const id = (await call(2, "log", log)).logs[0].id;
  await assert.rejects(call(1, "unlog", { ...f, id }));
  assert.deepEqual((await call(2, "unlog", { ...f, id })).logs, []);
});
test("digest 20:00 and reminder two hours before, midnight crossing, no duplicates", async () => {
  const f = await make(),
    v = { ...plan(f), time: "01:10" };
  await call(1, "save", v);
  await call(1, "personal", { ...f, on: true });
  const at = stamp(v.day, v.time, 600),
    digest = at - 310 * minute;
  const before = sent.length;
  await processFamily(f.family, digest - 1);
  assert.equal(sent.length, before);
  await processFamily(f.family, digest);
  await processFamily(f.family, digest + minute);
  assert.equal(sent.length, before + 1);
  assert.match(sent.at(-1).text, /на завтра/);
  await Promise.allSettled([
    processFamily(f.family, at - 120 * minute),
    processFamily(f.family, at - 120 * minute),
  ]);
  assert.equal(sent.length, before + 2);
  assert.match(sent.at(-1).text, /два часа/);
});
test("private drafts, group ignored, claim from another member", async () => {
  const f = await make(),
    chat = { id: 1, type: "private" };
  await call(2, "join", await invite(f));
  await call(2, "personal", { ...f, on: true });
  const count = sent.length;
  await bot({
    chat: { id: -900, type: "group" },
    from: user(1),
    text: "/plan завтра в 18:30 поход",
  });
  assert.equal(sent.length, count);
  await bot({ chat, from: user(1), text: "/plan завтра в 18:30 поход" });
  const message = { message_id: sent.length, chat };
  const q = { id: "test", from: user(1), message, data: "save:" + f.family };
  await callback({ ...q, from: user(2) });
  assert.equal((await load(f.family)).events.length, 0);
  await callback(q);
  await callback(q);
  assert.equal((await load(f.family)).events.length, 1);
  await call(1, "save", plan(f));
  const button = sent
    .at(-1)
    .reply_markup.inline_keyboard.flat()
    .find((b) => b.callback_data?.startsWith("claim:"));
  assert.equal(sent.at(-1).chat_id, 2);
  await callback({
    ...q,
    from: user(2),
    message: { chat: { id: 2, type: "private" }, message_id: sent.length },
    data: button.callback_data,
  });
  assert.equal((await load(f.family)).events.at(-1).owner, 2);
  await bot({
    chat,
    from: user(1),
    voice: { file_id: "a", duration: 3, file_size: 13000 },
    reply_to_message: { from: { username: "FirstTimeHearingBot" } },
  });
  assert.match(sent.at(-1).text, /Распознавание пройдёт на устройстве/);
});
test("Russian dates and numeric validation", () => {
  const parse = (t) => parsePlan(t, 600, Date.UTC(2026, 11, 31, 0));
  assert.deepEqual(parse("Завтра в семь вечера ужин"), {
    title: "Ужин",
    day: "2027-01-01",
    time: "19:00",
    task: "",
    who: 0,
  });
  assert.equal(parse("31.02 в 17:00 встреча"), null);
  assert.equal(parse("Ужин когда-нибудь"), null);
  assert.equal(parse("послезавтра в 09:15 тренировка").time, "09:15");
});
test("consent gate for voice and operator switch", async () => {
  const config = (await import("../tgcloud/tasks/configureSpeech.js")).default;
  const key = "x".repeat(40);
  await config({ key });
  const f = await make(32);
  const chat = { id: 32, type: "private" };
  await bot({
    chat,
    from: user(32),
    voice: { duration: 8, file_size: 1000, file_id: "test" },
  });
  assert.match(sent.at(-1).text, /Передать эту запись/);
  const q = {
    from: user(32),
    id: "42",
    data: "skip:" + f.family,
    message: { chat, message_id: sent.length },
  };
  await callback(q);
  assert.equal(sent.at(-1).text, "Отменено");
  await config({ remove: true });
  assert.equal(await kv.get("speech:deepgram"), null);
});
test("case preserved, edited and cancelled events do not alert at the old time", async () => {
  assert.equal(
    parsePlan("Завтра в 18:00 забрать Лёву", 600).title,
    "Забрать Лёву",
  );
  const f = await make();
  const item = (await call(1, "save", plan(f))).events[0];
  await call(2, "join", await invite(f));
  await call(2, "personal", { ...f, on: true });
  const at = stamp(item.day, item.time, 600);
  await call(1, "save", { ...plan(f), id: item.id, version: 1, time: "12:05" });
  const count = sent.length;
  await processFamily(f.family, at - 120 * minute);
  assert.equal(sent.length, count);
  await call(1, "cancel", { ...f, id: item.id, version: 2 });
  await processFamily(f.family, at - 60 * minute);
  assert.equal(sent.length, count + 1);
  assert.equal((await load(f.family)).due, null);
});
test("each subscribed member gets both reminders, not children or removed members", async () => {
  const f = await make(61);
  const start = async (id, text) =>
    bot({ chat: { type: "private", id }, from: user(id), text });
  for (const id of [62, 63, 64]) await call(id, "join", await invite(f, 61));
  await call(61, "profile", { ...f, name: "Лев", kind: "child" });
  await start(61, "/start");
  await start(62, "/start personal");
  await start(63, "/start");
  await start(63, "/stop");
  await start(64, "/start");
  const v = plan(f);
  await call(61, "save", v);
  await call(61, "removeMember", { ...f, who: 4 });
  const before = sent.length;
  await processFamily(f.family, stamp(v.day, "20:00", 600) - 86400000);
  const due = stamp(v.day, v.time, 600) - 120 * minute;
  await processFamily(f.family, due);
  await processFamily(f.family, due);
  assert.deepEqual(
    sent.slice(before).map((m) => m.chat_id),
    [61, 62, 61, 62],
  );
  assert.deepEqual((await call(62, "recipients", f)).active, [
    null,
    true,
    true,
    false,
    null,
    null,
  ]);
  await assert.rejects(call(64, "recipients", f));
});
test("blocked account does not interrupt deliveries; only temporary failures retry", async () => {
  const f = await make(71);
  for (const id of [72, 73]) await call(id, "join", await invite(f, 71));
  for (const id of [71, 72, 73]) await call(id, "personal", { ...f, on: true });
  const v = plan(f);
  await call(71, "save", v);
  const due = stamp(v.day, v.time, 600) - 120 * minute;
  const before = sent.length,
    send = api.sendMessage;
  try {
    api.sendMessage = async (m) => {
      if (m.chat_id === 71) throw { code: 403 };
      if (m.chat_id === 72) throw { code: 429 };
      return send(m);
    };
    await processFamily(f.family, due);
  } finally {
    api.sendMessage = send;
  }
  await processFamily(f.family, due + minute);
  assert.deepEqual(
    sent.slice(before).map((m) => m.chat_id),
    [73, 72],
  );
  assert.equal((await call(71, "read", f)).connected, false);
});
test("verified Telegram permission respects an explicit opt-out in all families", async () => {
  const actor = {
    initData: { user: { ...user(81), allows_write_to_pm: true } },
  };
  const a = await endpoint({ action: "create", name: "А", offset: 600 }, actor);
  const b = await endpoint({ action: "create", name: "Б", offset: 180 }, actor);
  assert.equal(a.connected, true);
  await endpoint({ action: "personal", family: a.family, on: false }, actor);
  assert.equal(
    (await endpoint({ action: "read", family: b.family }, actor)).connected,
    false,
  );
  await assert.rejects(call(82, "personal", { family: b.family, on: true }));
  await bot({
    from: user(81),
    chat: { type: "private", id: 81 },
    text: "/start",
  });
  assert.equal((await call(81, "read", { family: a.family })).connected, true);
});
test("Russian weekdays, spoken times and ambiguous input", () => {
  const parse = (text) => parsePlan(text, 600, Date.UTC(2026, 11, 16, 5));
  assert.deepEqual(parse("В пятницу в восемнадцать сорок пять забрать Лёву"), {
    day: "2026-12-18",
    time: "18:45",
    title: "Забрать Лёву",
    who: 0,
    task: "",
  });
  assert.equal(parse("завтра восемнадцать тридцать ужин").time, "18:30");
  assert.equal(parse("Во вторник в 20:00 спектакль").day, "2026-12-22");
  assert.equal(parse("в среду в 10:00 кофе").day, "2026-12-23");
  assert.equal(parse("заехать за памперсами"), null);
});
test("voice is scoped to author, expires, rejects ex-member, never saves before confirmation", async () => {
  const recording = (await import("../tgcloud/endpoints/recording.js")).default;
  const f = await make(100);
  await call(101, "join", await invite(f, 100));
  const chat = { id: 101, type: "private" };
  await bot({
    from: user(101),
    chat,
    voice: { duration: 2, file_id: "private-file", file_size: 6 },
  });
  const url = sent.at(-1).reply_markup.inline_keyboard[0][0].url;
  const code = url.split("_").at(-1);
  const read = (id) => recording({ code }, { initData: { user: user(id) } });
  const original = api.getFileContent;
  let downloads = 0;
  api.getFileContent = async (id) => {
    assert.equal(id, "private-file");
    downloads++;
    return new Uint8Array([0, 255, 1, 44, 3]);
  };
  try {
    await assert.rejects(read(100));
    const data = await read(101);
    assert.equal(data.family, f.family);
    assert.equal(
      data.audio,
      Buffer.from([0, 255, 1, 44, 3]).toString("base64"),
    );
    assert.equal((await load(f.family)).events.length, 0);
    await call(100, "removeMember", { ...f, who: 2 });
    await assert.rejects(read(101));
    await kv.delete("audio:101:" + code);
    await assert.rejects(read(101));
    assert.equal(downloads, 1);
  } finally {
    api.getFileContent = original;
  }
});

test("Own and child portraits, addressed requests and explicit fallback after decline", async () => {
  const f = await make(101);
  await call(102, "join", await invite(f, 101));
  await call(103, "join", await invite(f, 101));
  const family = await call(101, "profile", {
    ...f,
    name: "Мира",
    kind: "child",
    avatar: 5,
  });
  assert.deepEqual(
    family.people.slice(1).map((p) => p.avatar),
    [-1, -1, -1, 5],
  );
  await assert.rejects(call(101, "avatar", { ...f, who: 2, avatar: 6 }));
  await assert.rejects(call(102, "avatar", { ...f, who: 4, avatar: 6 }));
  await assert.rejects(call(102, "avatar", { ...f, who: 2, avatar: 11 }));
  assert.equal(
    (await call(102, "avatar", { ...f, who: 2, avatar: 10 })).people[2].avatar,
    10,
  );
  const input = {
    ...plan(f),
    who: 4,
    title: "Забрать Миру из сада",
    assignment: 2,
    kind: "range",
    endTime: "14:00",
  };
  await assert.rejects(call(101, "save", { ...input, assignment: 4 }));
  const e = (await call(101, "save", input)).events[0];
  const data = { ...f, id: e.id, version: e.version };
  assert.equal(e.owner, null);
  assert.equal(e.task, "Я заберу");
  await assert.rejects(call(103, "claim", data));
  await assert.rejects(call(103, "decline", data));
  const refused = (await call(102, "decline", data)).events[0];
  assert.equal(refused.owner, null);
  await assert.rejects(call(102, "claim", data));
  await assert.rejects(
    call(103, "claim", { ...data, version: refused.version }),
  );
  assert.equal(
    (await call(101, "claim", { ...data, version: refused.version })).events[0]
      .owner,
    1,
  );
  const conflict = await call(102, "save", {
    ...input,
    kind: "shift",
    assignment: 2,
  });
  assert.match(conflict.conflict, /Забрать Миру/);
  const shift = (
    await call(102, "save", {
      ...input,
      kind: "shift",
      assignment: 2,
      confirmRev: conflict.revision,
    })
  ).events.at(-1);
  assert.equal(shift.owner, 2);
  assert.equal(shift.endTime, shift.time);
});

test("Childcare conflict is checked twice, with explicit Telegram acceptance and a personal digest", async () => {
  const f = await make(201);
  await call(202, "join", await invite(f, 201));
  await call(202, "personal", { ...f, on: true });
  const trip = {
    ...plan(f),
    who: 2,
    kind: "range",
    time: "14:00",
    endTime: "16:00",
    title: "Рыбалка",
    assignment: -1,
  };
  await call(202, "save", trip);
  const care = {
    ...trip,
    who: 1,
    time: "15:00",
    endTime: "17:00",
    assignment: 2,
    title: "Маникюр",
    childcare: true,
  };
  const warning = await call(201, "save", care);
  assert.match(warning.conflict, /User 202.*Рыбалка/);
  assert.equal((await load(f.family)).events.length, 1);
  const saved = await call(201, "save", {
    ...care,
    confirmRev: warning.revision,
  });
  const e = saved.events.at(-1);
  assert.equal(e.owner, null);
  assert.match(sent.at(-1).text, /остаться с детьми/);
  assert.match(sent.at(-1).text, /Рыбалка/);
  const button = () =>
    sent.at(-1).reply_markup.inline_keyboard[0][0].callback_data;
  const old = button();
  assert.match(old, /^accept:/);
  const claim = { ...f, id: e.id, version: e.version };
  assert.match((await call(202, "claim", claim)).conflict, /Рыбалка/);
  await call(201, "note", { ...claim, text: "До пяти" });
  const click = (data) =>
    callback({
      id: "q",
      from: user(202),
      message: { chat: { id: 202, type: "private" }, message_id: 42 },
      data,
    });
  await click(old);
  assert.equal((await load(f.family)).events.at(-1).owner, null);
  assert.notEqual(button(), old);
  await click(button());
  assert.equal((await load(f.family)).events.at(-1).owner, 2);
  await processFamily(f.family, stamp(e.day, "20:00", 600) - 86400000);
  assert.match(sent.at(-1).text, /Маникюр — Вы с детьми/);
  const later = await call(202, "save", {
    ...trip,
    time: "16:30",
    endTime: "18:00",
  });
  assert.match(later.conflict, /С детьми · Маникюр/);
  await call(202, "release", claim);
  const free = await call(202, "save", {
    ...trip,
    time: "16:00",
    endTime: "18:00",
  });
  assert.equal(free.events.length, 3);
});
test("Overlap boundaries include overnight, all-day, shifts, points, self edits and other people", async () => {
  const { conflicts } = await import("../tgcloud/lib/responsibility.js");
  const a = {
    id: 1,
    who: 1,
    day: "2031-12-31",
    time: "22:00",
    kind: "range",
    endTime: "02:00",
  };
  const f = { events: [a] },
    at = (time, extra = {}) => ({ day: "2032-01-01", time, ...extra });
  assert.equal(conflicts(f, at("01:59"), 1).length, 1);
  assert.equal(conflicts(f, at("02:00"), 1).length, 0);
  assert.equal(conflicts(f, at("00:00"), 2).length, 0);
  assert.equal(conflicts(f, at("00:00", { kind: "all" }), 1).length, 1);
  assert.equal(conflicts(f, at("00:00", { kind: "shift" }), 1).length, 1);
  assert.equal(conflicts(f, a, 1).length, 0);
  f.events = [at("14:00", { who: 2 })];
  assert.equal(conflicts(f, at("14:00"), 2).length, 1);
  assert.equal(conflicts(f, at("14:01"), 2).length, 0);
});

test("Weekly rides have independent agreements, exceptions, comments, and cancellations", async () => {
  const f = await make(301);
  await call(302, "join", await invite(f, 301));
  await call(302, "personal", { ...f, on: true });
  await call(301, "profile", { ...f, name: "Мира", kind: "child" });
  const start = localDay(600, Date.now() + 86400000 * 3);
  const monday =
    stamp(start, "00:00") + ((8 - new Date(start).getUTCDay()) % 7) * 86400000;
  const date = (n) => localDay(0, monday + 86400000 * n);
  const base = {
    ...f,
    title: "Тренировка",
    who: 3,
    kind: "range",
    day: date(0),
    time: "18:00",
    endTime: "19:00",
    assignment: 0,
    ride: true,
  };
  const repeat = { days: [0, 2, 4], until: date(11) };
  const before = sent.length;
  const state = await call(301, "save", { ...base, repeat });
  assert.deepEqual(
    state.events.map((e) => e.day),
    [0, 2, 4, 7, 9, 11].map(date),
  );
  assert.equal(sent.length, before + 1);
  assert.match(sent.at(-1).text, /Пн, Ср, Пт/);
  const [mon, wed, fri] = state.events;
  const ref = (e) => ({ ...f, id: e.id, version: e.version });
  await call(301, "claim", ref(mon));
  await call(302, "claim", ref(wed));
  await call(301, "note", { ...ref(wed), text: "Новый зал" });
  const changed = await call(301, "save", {
    ...base,
    ...ref(wed),
    day: date(2),
    time: "19:00",
    endTime: "20:00",
  });
  assert.deepEqual(
    changed.events.map((e) => e.owner),
    [1, null, null, null, null, null],
  );
  assert.deepEqual(
    changed.events.map((e) => e.time),
    ["18:00", "19:00", "18:00", "18:00", "18:00", "18:00"],
  );
  assert.equal(changed.events[1].notes.length, 1);
  assert.equal(changed.events[0].notes.length, 0);
  await assert.rejects(call(302, "claim", ref(wed)));
  await call(302, "claim", ref(changed.events[1]));
  await call(301, "cancel", ref(fri));
  const latest = await call(301, "read", f);
  assert.equal(latest.events.length, 5);
  const stopped = await call(301, "stopSeries", {
    ...ref(latest.events[2]),
    rev: latest.rev,
  });
  assert.deepEqual(
    stopped.events.map((e) => e.owner),
    [1, 2],
  );
});
test("Series checks later conflicts before writing, skips past times, includes final date and preserves overnight duration", async () => {
  const { weekly } = await import("../tgcloud/lib/weekly.js");
  const batch = weekly(
    {
      kind: "range",
      time: "22:00",
      endTime: "01:00",
      day: "2025-12-29",
      repeat: { days: [0, 2, 4], until: "2026-01-02" },
    },
    600,
    Date.UTC(2025, 11, 30),
  );
  assert.deepEqual(
    batch.items.map((e) => e.endDay),
    ["2026-01-01", "2026-01-03"],
  );
  const f = await make(401);
  const day = (n) => localDay(600, Date.now() + 86400000 * n);
  const base = {
    ...f,
    who: 1,
    day: day(2),
    title: "Секция",
    time: "16:00",
    assignment: 0,
    ride: true,
  };
  await call(401, "save", {
    ...base,
    title: "Стоматолог",
    day: day(9),
    assignment: -1,
    ride: false,
  });
  const repeat = {
    days: [(new Date(day(2)).getUTCDay() + 6) % 7],
    until: day(9),
  };
  for (const invalid of [
    { days: [], until: day(9) },
    { ...repeat, until: day(500) },
    { ...repeat, days: [7] },
  ])
    await assert.rejects(call(401, "save", { ...base, repeat: invalid }));
  const warning = await call(401, "save", { ...base, repeat });
  assert.match(warning.conflict, /Стоматолог/);
  assert.equal((await load(f.family)).events.length, 1);
  assert.equal(
    (await call(401, "save", { ...base, repeat, confirmRev: warning.revision }))
      .events.length,
    3,
  );
});
test("Unclaimed rides have separate deep links in the evening summary and a dated two-hour action", async () => {
  const f = await make(501);
  await call(501, "personal", { ...f, on: true });
  const day = localDay(600, Date.now() + 3 * 86400000);
  const event = (
    await call(501, "save", {
      ...f,
      who: 1,
      day,
      time: "16:00",
      title: "Плавание",
      assignment: 0,
      ride: true,
      repeat: {
        days: [0, 1, 2, 3, 4, 5, 6],
        until: localDay(600, Date.now() + 6 * 86400000),
      },
    })
  ).events[0];
  await processFamily(f.family, stamp(day, "20:00", 600) - 86400000);
  assert.match(sent.at(-1).text, /Кто поедет/);
  assert.ok(
    sent
      .at(-1)
      .reply_markup.inline_keyboard[0][0].url.endsWith(
        "event_" + f.family + "_" + event.id,
      ),
  );
  await processFamily(f.family, stamp(day, "14:00", 600));
  assert.equal(
    sent.at(-1).reply_markup.inline_keyboard[0][0].callback_data,
    "claim:" + event.id + ":1:" + f.family,
  );
});

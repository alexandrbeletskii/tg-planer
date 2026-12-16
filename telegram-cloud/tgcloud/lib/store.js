import { weekly, batchConflict } from "./weekly.js";
import { conflictText, planSlots } from "./responsibility.js";
import { db } from "sdk";
import { check, member, person, create, edit, schedule } from "./core.js";
import { localDay, minute } from "./time.js";
export const run = (q, p) => db.run(q, p);
const decode = (r) =>
  r ? { ...JSON.parse(r.body), id: r.id, rev: r.rev, due: r.due } : null;
export const load = async (id) =>
  decode(await db.get("SELECT * FROM families WHERE id=:id", { ":id": id }));
const token = async () =>
  (await db.get("SELECT lower(hex(randomblob(16))) AS secret", {})).secret;
const encode = (f) => {
  const { id, rev, due, ...body } = f;
  const users =
    "," +
    f.people
      .filter((p) => p.active && p.uid)
      .map((p) => p.uid)
      .join(",") +
    ",";
  return {
    ":users": users,
    ":body": JSON.stringify(body),

    ":due": due ?? null,
  };
};
// Use the same minute boundary while reserving and delivering delayed reminders.
export const reminderJobs = (f, now) =>
  schedule(f, Math.floor(now / minute) * minute - 10 * minute);
export async function persist(f, now = Date.now()) {
  const jobs = reminderJobs(f, now);
  const keep = new Set(jobs.map((j) => j.key));
  for (const key of Object.keys(f.delivery))
    if (!keep.has(key)) delete f.delivery[key];
  f.due =
    jobs.find(
      (j) =>
        !f.delivery[j.key] &&
        (j.at >= Math.floor(now / minute) * minute ||
          (f.due != null && j.at >= f.due)),
    )?.at ?? null;
  const r = await run(
    "UPDATE families SET users=:users,body=:body,due=:due,rev=rev+1 WHERE id=:id AND rev=:rev",
    { ...encode(f), ":id": f.id, ":rev": f.rev },
  );
  check(
    r.rowsAffected === 1,
    "Изменения уже внесены. Обновите календарь и повторите",
  );
  f.rev++;
}
export function authorize(f, user) {
  check(f && Number.isSafeInteger(user?.id));
  const me = member(f, user.id);
  check(me > 0);
  return me;
}
function view(f, me) {
  return {
    family: f.id,
    rev: f.rev,
    name: f.name,
    offset: f.offset,
    today: localDay(f.offset),
    me,

    people: f.people.map(({ name, kind, active, avatar, avatarChosen }) => ({
      name,
      kind,
      active,
      avatar: avatarChosen || kind === "baby" ? avatar : -1,
    })),
    events: f.events,
    logs: f.logs,
  };
}
export async function planner(i, user) {
  check(Number.isSafeInteger(user?.id) && user.id > 0);
  if (i.action === "list") {
    const rows = await db.all(
      "SELECT id,body FROM families WHERE instr(users,:u)>0",
      { ":u": "," + user.id + "," },
    );
    return {
      families: rows.map((r) => ({ id: r.id, name: JSON.parse(r.body).name })),
    };
  }
  if (i.action === "create") {
    const f = create(i, user);
    const r = await run(
      "INSERT INTO families(rev,users,body,due) VALUES(1,:users,:body,:due)",
      encode(f),
    );
    return view({ ...f, id: r.lastInsertRowid, rev: 1 }, 1);
  }
  check(Number.isSafeInteger(i.family));
  const f = await load(i.family);
  if (i.action === "preview" || i.action === "join") {
    check(
      f &&
        typeof i.token === "string" &&
        f.links.some((l) => l.key === i.token && l.until > Date.now()),
      "Приглашение недействительно или уже использовано",
    );
    if (i.action === "preview") return { name: f.name, offset: f.offset };
    check(
      member(f, user.id) < 0 && f.people.length < 60,
      "Вы уже в семье или нет мест",
    );
    f.links = f.links.filter((l) => l.key !== i.token);
    f.people.push(person(user));
    await persist(f);
    return view(f, f.people.length - 1);
  }
  const me = authorize(f, user);
  if (i.action === "read")
    return i.rev === f.rev && i.today === localDay(f.offset)
      ? { unchanged: true }
      : view(f, me);
  if (i.action === "invite") {
    check(me === 1);
    const key = await token();
    f.links = f.links.filter((l) => l.until > Date.now()).slice(-29);
    f.links.push({ key, until: Date.now() + 7 * 86400000 });
    await persist(f);
    return { code: f.id + "_" + key };
  }
  let event,
    summary = "";
  if (i.action === "save" && i.repeat) {
    check(i.id == null, "Переносите только выбранную встречу");
    const now = Date.now(),
      batch = weekly(i, f.offset, now);
    check(!batch.error, batch.error);
    const slots = planSlots(i.who, i.assignment);
    if (i.confirmRev !== f.rev) {
      const conflict = batchConflict(f, batch, slots);
      if (conflict) return { conflict, revision: f.rev };
    }
    for (const period of batch.items) {
      const occurrence = edit(f, { ...i, ...period }, me, now);
      event ??= occurrence;
      occurrence.series = event.id;
      occurrence.originalDay = occurrence.day;
      occurrence.weekly = batch.label;
    }
    summary =
      "Повтор · " +
      batch.label +
      " · встреч: " +
      batch.items.length +
      "\nПервая встреча";
  } else event = edit(f, i, me);
  // The family object is a fresh snapshot. Never persist or notify until
  // the sender has acknowledged collisions in this exact revision.
  if (
    !summary &&
    (i.action === "claim" || i.action === "save") &&
    i.confirmRev !== f.rev
  ) {
    const slots =
      i.action === "claim"
        ? [me]
        : planSlots(event.who, event.owner || event.requestedTo);
    const conflict = conflictText(f, event, slots);
    if (conflict) return { conflict, revision: f.rev };
  }
  await persist(f);
  return {
    state: f.people[me].active ? view(f, me) : null,
    notification: event ? { f, event, me, summary } : null,
  };
}

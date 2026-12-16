import { normalizePeriod as periodOf, endMs as finish } from "./time.js";
import { verbs, canClaim, canDecline } from "./responsibility.js";
function validAvatar(n) {
  check(Number.isInteger(n) && n >= -1 && n <= 10, "Выберите аватар");
  return n;
}
import {
  startMs as reminderStart,
  localDay as digestDay,
  touches as occursOn,
} from "./time.js";
import { EndpointError } from "sdk";
import { stamp, minute } from "./time.js";
export function check(ok, message = "Нет доступа к этой семье") {
  if (!ok) throw new EndpointError(message, { code: "PLANNER" });
}
export function str(v, n, optional = false) {
  check(
    typeof v === "string" &&
      v.trim().length <= n &&
      (optional || v.trim().length),
    "Проверьте текст поля",
  );
  return v.trim();
}
export const member = (f, id) =>
  f.people.findIndex((p) => p.uid === id && p.active);
export function person(user, avatar = -1) {
  return {
    name: str(String(user.first_name || "Участник").slice(0, 48), 48),
    uid: user.id,
    active: true,
    avatar,
    kind: "user",
  };
}
export function create(i, user) {
  check(
    Number.isInteger(i.offset) && i.offset >= -720 && i.offset <= 840,
    "Проверьте часовой пояс",
  );
  return {
    name: str(i.name, 48),
    offset: i.offset,
    people: [{ name: "Все", kind: "all", active: true }, person(user)],
    events: [],
    logs: [],
    links: [],
    seq: 0,

    delivery: {},
  };
}
export function edit(f, i, me, now = Date.now()) {
  const admin = me === 1,
    p = f.people[i.who],
    e = i.id == null ? undefined : f.events.find((v) => v.id === i.id);
  const next = () => ++f.seq;
  switch (i.action) {
    case "avatar":
      check(
        Number.isInteger(i.who) &&
          p?.active &&
          (i.who === me || (admin && ["baby", "child"].includes(p.kind))),
      );
      p.avatar = validAvatar(i.avatar);
      p.avatarChosen = true;
      break;
    case "profile":
      check(
        admin && ["baby", "child"].includes(i.kind) && f.people.length < 60,
      );
      f.people.push({
        name: str(i.name, 32),
        kind: i.kind,
        active: true,
        avatar: validAvatar(i.avatar ?? (i.kind === "baby" ? 4 : -1)),
        avatarChosen: true,
      });
      break;
    case "revoke":
      check(admin);
      f.links = [];

      break;
    case "removeMember":
      check(
        Number.isInteger(i.who) &&
          i.who > 1 &&
          p?.active &&
          (admin || i.who === me),
      );
      p.active = false;
      f.links = [];
      for (const event of f.events)
        if (event.owner === i.who || event.requestedTo === i.who) {
          event.requestedTo = null;
          event.declinedBy = i.who;
          event.reminderVersion ??= event.version;
          event.version++;
          event.owner = null;
          event.agreed = false;
        }
      break;
    case "log":
      check(
        p?.kind === "baby" &&
          p.active &&
          Number.isInteger(i.who) &&
          Number.isFinite(stamp(i.day, i.time, f.offset)),
        "Проверьте время и профиль",
      );
      f.logs.push({
        id: next(),
        by: me,
        who: i.who,
        day: i.day,
        time: i.time,
        label: str(i.label, 60),
      });
      break;
    case "unlog":
      check(f.logs.some((l) => l.id === i.id && l.by === me));
      f.logs = f.logs.filter((l) => l.id !== i.id);
      break;
    case "save": {
      const period = periodOf(i);
      check(
        Number.isInteger(i.who) &&
          p?.active &&
          period &&
          finish(period, f.offset) > now,
        "Проверьте время окончания и профиль",
      );
      const title = str(i.title, 100);
      const to = i.assignment ?? (i.task ? 0 : -1);
      check(
        Number.isInteger(to) &&
          (to === -1 ||
            to === 0 ||
            (f.people[to]?.active && f.people[to].kind === "user")),
        "Выберите участника семьи",
      );
      const ride = i.ride === true;
      check(
        !ride || (!i.childcare && to >= 0),
        "Выберите сопровождающего или спросите семью",
      );
      const childcare = i.childcare === true;
      check(!childcare || to >= 0, "Выберите, кто останется с детьми");
      const v = {
        ...period,
        childcare,
        ride,
        title,
        who: i.who,
        task: ride
          ? "Я поеду"
          : childcare
            ? "Я с детьми"
            : to === -1
              ? ""
              : i.assignment == null
                ? str(i.task, 24)
                : verbs(title)[0],
        requestedTo: to > 0 && to !== me ? to : null,
        requester: to === -1 ? null : me,
        declinedBy: null,
        owner: to === me ? me : null,
        agreed: to === me,
      };
      if (i.id != null) {
        check(e && e.version === i.version, "План изменился. Откройте заново");
        if (
          e.owner &&
          e.owner === to &&
          [
            "title",
            "who",
            "childcare",
            "ride",
            "day",
            "time",
            "kind",
            "endDay",
            "endTime",
          ].every((k) => v[k] === e[k])
        )
          return e;
        if (Object.keys(v).some((k) => e[k] !== v[k]))
          Object.assign(e, v, {
            version: e.version + 1,
            reminderVersion: e.version + 1,

            seen: [],
          });
        return e;
      }
      const event = {
        ...v,
        id: next(),
        version: 1,
        by: me,
        notes: [],
        likes: [],
        seen: [],
      };
      f.events.push(event);
      return event;
    }
    default: {
      check(e && e.version === i.version, "План изменился. Откройте заново");
      if (i.action === "stopSeries") {
        check(
          e.series && i.rev === f.rev,
          "Расписание изменилось. Откройте план заново",
        );
        f.events = f.events.filter(
          (v) => v.series !== e.series || v.day < e.day,
        );
        return e;
      }
      if (i.action === "cancel") {
        f.events = f.events.filter((v) => v !== e);
        return e;
      }
      if (i.action === "note")
        e.notes.push({ by: me, text: str(i.text, 300), likes: [] });
      else if (i.action === "like" || i.action === "hear") {
        const list =
          i.action === "hear"
            ? e.seen
            : i.note === -1
              ? e.likes
              : e.notes[i.note]?.likes;
        check(Array.isArray(list), "Комментарий не найден");
        if (!list.includes(me)) list.push(me);
        else if (!i.once) list.splice(list.indexOf(me), 1);
      } else if (i.action === "claim") {
        check(canClaim(e, me), "Проверьте, кому адресована просьба");
        e.declinedBy = null;
        e.requestedTo = null;
        e.owner = me;
        e.agreed = true;
        if (!e.seen.includes(me)) e.seen.push(me);
      } else if (i.action === "decline") {
        check(canDecline(e, me), "Просьба уже закрыта");
        e.declinedBy = me;
        e.reminderVersion ??= e.version;
        e.version++;
      } else if (i.action === "release") {
        check(e.owner === me);
        e.declinedBy = me;
        e.reminderVersion ??= e.version;
        e.version++;
        e.owner = null;
        e.agreed = false;
      } else check(false, "Неизвестное действие");
      return e;
    }
  }
}
export function schedule(f, now) {
  const jobs = [];

  const days = new Set();
  const dayMs = 1440 * minute;
  const tonight = stamp(digestDay(f.offset, now), "20:00", f.offset);
  const firstDigest = tonight >= now ? tonight : tonight + dayMs;
  for (const e of f.events) {
    const at = reminderStart(e, f.offset) - 120 * minute;
    if (e.kind !== "all" && at >= now)
      jobs.push({
        at,
        key: "e" + e.id + "v" + (e.reminderVersion ?? e.version),
        id: e.id,
      });

    // Persist advances the queue after every delivery. Include the following
    // evening as well while the previous one is still in the cron retry window.
    const first = Math.max(
      firstDigest,
      stamp(e.day, "20:00", f.offset) - dayMs,
    );
    if (!Number.isFinite(first)) continue;
    for (const evening of [first, first + dayMs]) {
      const day = digestDay(f.offset, evening + dayMs);
      if (!occursOn(e, day)) break;
      days.add(day);
    }
  }
  for (const day of days) {
    const at = stamp(day, "20:00", f.offset) - dayMs;
    jobs.push({ at, key: "d" + day, day });
  }
  // Member slots are stable. A retry for one person cannot duplicate another's reminder.
  const recipients = f.people
    .map((p, i) => (p.active && p.uid ? i : 0))
    .filter(Boolean);
  return jobs
    .sort((a, b) => a.at - b.at)
    .flatMap((job) =>
      recipients.map((slot) => ({ ...job, slot, key: job.key + ":" + slot })),
    );
}

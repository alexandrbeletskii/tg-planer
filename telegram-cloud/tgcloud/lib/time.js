export const minute = 60000;
export const localDay = (offset, ms = Date.now()) =>
  new Date(ms + offset * minute).toISOString().slice(0, 10);
export function stamp(day, time, offset = 0) {
  if (typeof day !== "string" || typeof time !== "string") return NaN;
  const raw = day + "T" + time;
  const ms = Date.parse(raw + ":00Z");
  return /^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(raw) &&
    Number.isFinite(ms) &&
    new Date(ms).toISOString().slice(0, 16) === raw
    ? ms - offset * minute
    : NaN;
}
const dayMs = 1440 * minute;
const nextDay = (day) => localDay(0, stamp(day, "00:00") + dayMs);

// Periods are half-open in family-local calendar time. Older records have no kind.
export function normalizePeriod(input) {
  if (!input || typeof input !== "object") return null;
  const { day, kind = "point" } = input;
  const time = kind === "all" ? "00:00" : input.time;
  const start = stamp(day, time);
  if (!Number.isFinite(start)) return null;
  let endDay = day,
    endTime = time;
  switch (kind) {
    case "point":
      break;
    case "all":
    case "shift":
      endDay = nextDay(day);
      break;
    case "range":
      endTime = input.endTime;
      if (!Number.isFinite(stamp(day, endTime))) return null;
      endDay =
        input.endDay == null || input.endDay === ""
          ? endTime <= time
            ? nextDay(day)
            : day
          : input.endDay;
      break;
    default:
      return null;
  }
  if (kind !== "point" && !(stamp(endDay, endTime) > start)) return null;
  return { day, time, kind, endDay, endTime };
}

export function startMs(e, offset = 0) {
  const p = normalizePeriod(e);
  return p ? stamp(p.day, p.time, offset) : NaN;
}

export function endMs(e, offset = 0) {
  const p = normalizePeriod(e);
  return p ? stamp(p.endDay, p.endTime, offset) : NaN;
}

export function touches(e, day) {
  if (e?.endDay && (day < e.day || day > e.endDay)) return false;
  const p = normalizePeriod(e);
  if (!p || !Number.isFinite(stamp(day, "00:00"))) return false;
  return (
    day === p.day ||
    (day > p.day &&
      (day < p.endDay || (day === p.endDay && p.endTime !== "00:00")))
  );
}

export function timeLabel(e, day = e?.day) {
  const p = normalizePeriod(e);
  if (!p) return "";
  if (p.kind === "point") return p.time;
  if (p.kind === "all") return "Весь день";
  if (day > p.day && day <= p.endDay) {
    if (day === p.endDay) return "До " + p.endTime;
    return "Весь день · продолжение";
  }
  const days = (stamp(p.endDay, "00:00") - stamp(p.day, "00:00")) / dayMs;
  return p.time + "–" + p.endTime + (days ? " +" + days : "");
}

const words = [
  "ноль",
  "час",
  "два",
  "три",
  "четыре",
  "пять",
  "шесть",
  "семь",
  "восемь",
  "девять",
  "десять",
  "одиннадцать",
  "двенадцать",
  "тринадцать",
  "четырнадцать",
  "пятнадцать",
  "шестнадцать",
  "семнадцать",
  "восемнадцать",
  "девятнадцать",
  "двадцать",
  "двадцать один",
  "двадцать два",
  "двадцать три",
];
const minutes = [
  "ноль",
  "одна",
  "две",
  ...words.slice(3, 20),
  "двадцать",
  "тридцать",
  "сорок",
  "пятьдесят",
];
const units = minutes.slice(1, 10).join("|");
const spoken = new RegExp(
  "(?:^|\\s)(?:в\\s+)?(" +
    words.slice().reverse().join("|") +
    "|[0-9]{1,2})\\s+((?:двадцать|тридцать|сорок|пятьдесят)(?: (?:" +
    units +
    "))?|" +
    minutes.slice(10, 20).join("|") +
    "|ноль (?:" +
    units +
    "|один|два)|[0-9]{2})(?: мину(?:т|ты|та))?(?: (утра|дня|вечера|ночи))?(?=\\s|$|,)",
);

function asClock(t) {
  if (!t) return null;
  let h = Number.isNaN(+t[1]) ? words.indexOf(t[1]) : +t[1];
  const period = t[3] || t[2];
  if (h < 12 && ["дня", "вечера"].includes(period)) h += 12;
  if (h === 12 && period === "ночи") h = 0;
  let m = t.length === 4 ? t[2] : "00";
  if (!/^\d+$/.test(m)) {
    const [a, b] = m.split(" ");
    const ix = minutes.indexOf(a);
    m = String(
      (ix >= 20 ? (ix - 18) * 10 : ix) +
        (b ? (b === "один" ? 1 : b === "два" ? 2 : minutes.indexOf(b)) : 0),
    ).padStart(2, "0");
  }
  const time = String(h).padStart(2, "0") + ":" + m;
  return Number.isFinite(stamp("2000-01-01", time)) ? time : null;
}

// In “с восьми до девяти” both hours are in the genitive case.
const genitive = [
  "нуля",
  "часа",
  "двух",
  "трех",
  "четырех",
  "пяти",
  "шести",
  "семи",
  "восьми",
  "девяти",
  "десяти",
  "одиннадцати",
  "двенадцати",
  "тринадцати",
  "четырнадцати",
  "пятнадцати",
  "шестнадцати",
  "семнадцати",
  "восемнадцати",
  "девятнадцати",
  "двадцати",
  "двадцати одного",
  "двадцати двух",
  "двадцати трех",
];
const hours = [...genitive, ...words]
  .sort((a, b) => b.length - a.length)
  .join("|");
const intervalClock = String.raw`(?:\d{1,2}(?::\d{2})?|${hours})(?:\s+час(?:ов|а)?)?(?:\s+(?:утра|вечера|дня|ночи))?`;
const intervalPattern = new RegExp(
  String.raw`(?:^|[ ,])(?:(?:с|со|от|в)\s+)?(${intervalClock})\s*(?:[–—−-]\s*|(?:до|по)\s+)(?:(\d{1,2})\.(\d{1,2})(?:\.(20\d{2}))?\s+(?:в\s+)?)?(${intervalClock})(?: (следующего дня|на следующий день))?(?=\s|$|,)`,
);
const shiftPattern = new RegExp(
  String.raw`(?:^|[ ,])(?:с|со|от|в)\s+(${intervalClock})(?=\s|$|,)`,
);
function intervalTime(raw) {
  const [, number, period] = raw.match(
    /^(.+?)(?:\s+час(?:ов|а)?)?(?:\s+(утра|вечера|дня|ночи))?$/,
  );
  const [h, m = "00"] = number.split(":");
  const hour = genitive.indexOf(h);
  return asClock([raw, hour === -1 ? h : String(hour), m, period]);
}

export function parsePlan(text, offset = 0, now = Date.now()) {
  if (typeof text !== "string" || text.length > 1024) return null;
  let original = text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.,!?]+$/, "");
  let title = original.toLowerCase().replace(/ё/g, "е");
  let day = localDay(offset, now);
  const d = title.match(
    /(?<![а-я])(?:послезавтра|завтра|сегодня)(?![а-я])|\b(\d{1,2})\.(\d{1,2})(?:\.(20\d\d))?\b/,
  );
  if (d) {
    if (d[1]) {
      day =
        (d[3] || day.slice(0, 4)) +
        "-" +
        d[2].padStart(2, "0") +
        "-" +
        d[1].padStart(2, "0");
      if (!d[3] && day < localDay(offset, now))
        day = Number(day.slice(0, 4)) + 1 + day.slice(4);
    } else
      day = localDay(
        offset,
        now + dayMs * ["сегодня", "завтра", "послезавтра"].indexOf(d[0]),
      );
    original =
      original.slice(0, d.index) + " " + original.slice(d.index + d[0].length);
    title = original.toLowerCase().replace(/ё/g, "е");
  }
  let weekday = false;
  if (!d) {
    const match = title.match(
      /(?:^|\s)(?:во?\s+)?(воскресенье|понедельник|вторник|среду|четверг|пятницу|субботу)(?=\s|$|,)/,
    );
    if (match) {
      const idx = [
        "воскресенье",
        "понедельник",
        "вторник",
        "среду",
        "четверг",
        "пятницу",
        "субботу",
      ].indexOf(match[1]);
      const days = (7 + idx - new Date(stamp(day, "12:00")).getUTCDay()) % 7;
      weekday = true;
      day = localDay(offset, now + days * dayMs);
      original =
        original.slice(0, match.index) +
        " " +
        original.slice(match.index + match[0].length);
      title = original.toLowerCase().replace(/ё/g, "е");
    }
  }

  if (!Number.isFinite(stamp(day, "00:00"))) return null;
  let kind = "point",
    time,
    endDay,
    endTime;
  const marker = title.match(
    /(?:^|[ ,])(?:на )?(весь день|целый день|сутки|24 часа)(?=\s|$|,)/,
  );
  if (marker) {
    kind = ["сутки", "24 часа"].includes(marker[1]) ? "shift" : "all";
    original =
      original.slice(0, marker.index) +
      " " +
      original.slice(marker.index + marker[0].length);
    title = original.toLowerCase().replace(/ё/g, "е");
  }
  const interval = title.match(intervalPattern);
  if (interval) {
    if (kind === "all") return null;
    time = intervalTime(interval[1]);
    endTime = intervalTime(interval[5]);
    if (!time || !endTime) return null;
    if (interval[2]) {
      const mmdd =
        "-" + interval[3].padStart(2, "0") + "-" + interval[2].padStart(2, "0");
      endDay = (interval[4] || day.slice(0, 4)) + mmdd;
      if (!interval[4] && endDay < day)
        endDay = Number(day.slice(0, 4)) + 1 + mmdd;
    }
    if (interval[6] && !endDay) endDay = nextDay(day);
    if (kind === "shift") {
      if (time !== endTime || (endDay && endDay !== nextDay(day))) return null;
    } else kind = "range";
    original =
      original.slice(0, interval.index) +
      " " +
      original.slice(interval.index + interval[0].length);
  } else {
    if (
      /(?:^| )до (?:\d{1,2}:?\d*|$)/.test(title) &&
      /(?:^| )(?:с|от) \d/.test(title)
    )
      return null;
    const shiftTime = kind === "shift" && title.match(shiftPattern);
    const t =
      title.match(
        /(?:^|\s)(?:в\s+)?(\d{1,2})[:](\d\d)(?:\s*(утра|дня|вечера|ночи))?(?=\s|$|,)/,
      ) ||
      title.match(spoken) ||
      title.match(
        new RegExp(
          "(?:^|\\s)в\\s+(\\d{1,2}|" +
            words.slice().reverse().join("|") +
            ")(?:\\s+(?:часа|часов|час))?(?:\\s+(утра|дня|вечера|ночи))?(?=\\s|$|,)",
        ),
      );

    if (kind === "all") {
      if (t || /(?:^| )с \d/.test(title)) return null;
      time = "00:00";
    } else {
      const match = shiftTime || t;
      if (!match && kind !== "shift") return null;
      if (!match && /\d+:|(?:^| )(?:с|в) \d/.test(title)) return null;
      time = shiftTime ? intervalTime(shiftTime[1]) : t ? asClock(t) : "08:00";
      if (!time) return null;
      if (match)
        original =
          original.slice(0, match.index) +
          " " +
          original.slice(match.index + match[0].length);
    }
  }

  let period = normalizePeriod({ day, time, kind, endDay, endTime });
  if (!period) return null;
  if (weekday && endMs(period, offset) <= now) {
    day = localDay(0, stamp(day, "00:00") + 7 * dayMs);
    period = normalizePeriod({ day, time, kind, endDay, endTime });
  }
  title = original
    .trim()
    .replace(/^(?:добавь|запиши|напомни)\s+/i, "")
    .replace(/\s+/g, " ")
    .replace(/^[ ,]+|[ ,]+$/g, "");
  if (!title || title.length > 100 || !period || endMs(period, offset) <= now)
    return null;
  const event = {
    title: title[0].toUpperCase() + title.slice(1),
    who: 0,
    task: "",
  };
  return kind === "point" ? { ...event, day, time } : { ...event, ...period };
}

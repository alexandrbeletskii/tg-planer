import {
  weekly,
  batchConflict,
  weekday,
  weekdays,
  dayLabel,
} from "./weekly.js";
import {
  verbs,
  conflictText,
  planSlots,
  assignmentText,
  canClaim,
  canDecline,
} from "./responsibility.js";
import {
  parsePlan,
  touches,
  timeLabel,
  normalizePeriod,
  endMs,
} from "./time.js";
import { face as portrait, picker } from "./avatars.js";
const $ = (s) => document.querySelector(s),
  sheet = $("dialog");
let timer, cleanup;
const icons = {
  bell: "M5 10a7 7 0 0 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7M10 20q2 3 4 0",
  left: "M15 6l-6 6 6 6",
  right: "M9 6l6 6-6 6",
  add: "M5 12h14M12 5v14",
  close: "M6 6l12 12M6 18L18 6",
  mic: "M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6",
  calendar:
    "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M8 3v4m8-4v4M3 10h18m-13 5h2",
  heart: "M12 21C-9 7 6-2 12 7 18-2 33 7 12 21Z",
  health: "M2 12h5l3-9 4 18 3-9h5",
  home: "M3 11l9-8 9 8M5 10v11h5v-6h4v6h5V10",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
  task: "M4 6h16v15H4zM8 6V3h8v3m-8 7 3 3 5-6",
  send: "M3 3l19 9-19 9 3-9zM6 12h15",
};
const icon = (k) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="' +
  icons[k] +
  '"/></svg>';
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;")
    .replaceAll(">", "&gt;");
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) =>
  [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
const date = (s) => new Date(s + "T12:00:00");
const pretty = (s, opt = { day: "numeric", month: "long" }) =>
  date(s).toLocaleDateString("ru", opt);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
function toast(text) {
  const el = $("#toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (el.hidden = true), 3500);
}
function openSheet(title, html) {
  cleanup?.();
  cleanup = null;
  $("#content").innerHTML = "<h2>" + esc(title) + "</h2>" + html;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
$("#close").onclick = () => sheet.close();
sheet.onclose = () => {
  cleanup?.();
  cleanup = null;
};

const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();
let day,
  now,
  db,
  people,
  me,
  filter = 0,
  month = matchMedia("(min-width:761px)").matches,
  busy = false;
const face = (n) =>
  n === 0 ? "<i>" + icon("home") + "</i>" : portrait(db.people[n]);
const shift = (d, i) => {
  const v = date(d);
  v.setDate(v.getDate() + i);
  return iso(v);
};
const btn = (act, title, cls = "") =>
  '<button class="' + cls + '" data-act="' + act + '">' + title + "</button>";
function dates() {
  const first = month ? day.slice(0, 8) + "01" : day;
  const start = shift(first, -((date(first).getDay() + 6) % 7));
  const days = month
    ? 7 *
      Math.ceil(
        (new Date(
          date(day).getFullYear(),
          date(day).getMonth() + 1,
          0,
        ).getDate() +
          ((date(first).getDay() + 6) % 7)) /
          7,
      )
    : 7;
  return (
    '<div class="bar">' +
    btn(
      "expand",
      cap(pretty(day, { month: "long", year: "numeric" })).replace(" г.", "") +
        (month ? " ⌃" : " ⌄"),
    ) +
    '<button data-act="prev" aria-label="Назад">' +
    icon("left") +
    '</button><button data-act="next" aria-label="Вперёд">' +
    icon("right") +
    '</button></div><div class="grid">' +
    ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]
      .map((d) => "<small>" + d + "</small>")
      .join("") +
    Array.from({ length: days }, (_, i) => {
      const key = shift(start, i);
      const dots = db.events
        .filter(
          (e) =>
            touches(e, key) &&
            (filter === 0 ||
              e.who === filter ||
              e.owner === filter ||
              e.requestedTo === filter),
        )
        .slice(0, 3);
      return btn(
        "day:" + key,
        date(key).getDate() + "<i>" + "<b></b>".repeat(dots.length) + "</i>",
        key === day
          ? "active"
          : key === now
            ? "today"
            : key.slice(5, 7) !== day.slice(5, 7)
              ? "out"
              : "",
      );
    }).join("") +
    "</div>"
  );
}
const heard = (e) => e.seen.map((n) => esc(people[n])).join(", ");
const statusOf = (e) => esc(assignmentText(e, db.people, me) || people[e.who]);
function choices(e, inSheet = false) {
  const actions = [];
  if (!e.task)
    actions.push(
      btn("hear:" + e.id, e.seen.includes(me) ? "✓ Слышу!" : "Слышу!"),
    );
  if (canClaim(e, me))
    actions.push(btn("claim:" + e.id, esc(e.task), "primary"));
  if (canDecline(e, me)) actions.push(btn("decline:" + e.id, "Не смогу"));
  if (e.owner === me) actions.push(btn("release:" + e.id, "Уже не смогу"));
  if (
    !e.owner &&
    e.task &&
    e.requester === me &&
    (e.requestedTo || e.declinedBy)
  )
    actions.push(btn("edit:" + e.id, "Спросить другого"));
  if (!actions.length && !inSheet)
    actions.push(btn("view:" + e.id, "Обсудить"));
  const clash =
    canClaim(e, me) || e.owner === me || e.who === me
      ? conflictText(db, e, [me])
      : "";
  return (
    (clash
      ? '<div class="overlap"><strong>У вас уже есть планы</strong>' +
        esc(clash) +
        "</div>"
      : "") +
    (actions.length
      ? '<div class="actions">' + actions.join("") + "</div>"
      : "")
  );
}
function row(e, selected) {
  let sub = assignmentText(e, db.people, me) || people[e.who];
  if (e.seen.length && !e.task)
    sub += " · В курсе " + e.seen.map((i) => people[i]).join(", ");
  return btn(
    "view:" + e.id,
    "<time>" +
      timeLabel(e, selected) +
      "</time>" +
      face(e.who) +
      '<span class="grow"><strong>' +
      esc(e.title) +
      "</strong><small>" +
      (e.series ? "↻ " : "") +
      esc(sub) +
      "</small></span>" +
      icon("right"),
    "line",
  );
}
function render() {
  $("#family").innerHTML = esc(db.name) + " ⌄";
  $("#me").innerHTML = face(me) + esc(people[me]) + " ⌄";
  $("#dates").innerHTML = dates();
  $("#filters").innerHTML = people
    .map((_, i) => i)
    .filter((i) => db.people[i].active)
    .map((n) =>
      btn(
        "filter:" + n,
        face(n) + (n === 0 ? "Семья" : esc(people[n])),
        filter === n ? "on" : "",
      ),
    )
    .join("");
  const events = db.events
    .filter(
      (e) =>
        touches(e, day) &&
        (filter === 0 ||
          e.who === filter ||
          e.owner === filter ||
          e.requestedTo === filter),
    )
    .sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time));
  const focus =
    events.find((e) => e.task && e.owner === null) ||
    events.find((e) => e.task && e.agreed);
  const logs = db.logs
    .filter((l) => l.day === day)
    .sort((a, b) => b.time.localeCompare(a.time));
  let html =
    '<div class="heading"><h2>' +
    (day === now ? "Сегодня, " : day === shift(now, 1) ? "Завтра, " : "") +
    pretty(day) +
    "</h2>" +
    btn(
      day === now ? "summary" : "today",
      day === now ? "На завтра →" : "К сегодня",
    ) +
    "</div>";
  if (focus) {
    const e = focus,
      taken = e.owner != null;
    html +=
      '<div class="req ' +
      (taken ? "taken" : "") +
      '">' +
      btn(
        "view:" + e.id,
        "<b>" +
          (e.series ? "↻ " : "") +
          timeLabel(e, day) +
          " · " +
          statusOf(e) +
          "</b><h3>" +
          esc(e.title) +
          "</h3>",
        "intro",
      ) +
      choices(e) +
      "</div>";
  }
  db.people.forEach((p, i) => {
    if (p.kind !== "baby" || !p.active || (filter !== 0 && filter !== i))
      return;
    const recent = logs.filter((l) => l.who === i);
    html += btn(
      "care:" + i,
      face(i) +
        '<span class="grow"><strong>' +
        esc(p.name) +
        " · Уход</strong><small>" +
        (recent.length
          ? recent
              .slice(0, 2)
              .map(
                (l) => l.time + " " + esc(l.label.split(" ·")[0].toLowerCase()),
              )
              .join("  ·  ")
          : "Смесь, подгузник, сон") +
        "</small></span><b>＋</b>",
      "care",
    );
  });
  html += events
    .filter((e) => e !== focus)
    .map((e) => row(e, day))
    .join("");
  if (!events.length) html += "<p>Пока свободно. Только тсс!</p>";
  if (!db.connected)
    html += btn("personal", "Включить напоминания в личке →", "text");
  $("#agenda").innerHTML = html;
}
function reminder(e) {
  if (e.kind === "all")
    return '<p class="hint">Вечерняя сводка накануне в 20:00. Без ночного напоминания.</p>';

  const stamp = new Date(e.day + "T" + e.time + ":00Z");
  stamp.setUTCHours(stamp.getUTCHours() - 2);
  const when =
    (stamp.toISOString().slice(0, 10) === e.day ? "" : "Накануне, ") +
    stamp.toISOString().slice(11, 16);
  const msg = e.task
    ? statusOf(e)
    : e.who === 0
      ? "Да, это сегодня. Да, мы договаривались."
      : "До начала два часа.";
  return (
    '<div class="notice"><small>Напоминание · ' +
    when +
    (db.connected ? " · в личку" : " · уведомления выключены") +
    "</small><p>В " +
    timeLabel(e) +
    " — " +
    esc(e.title) +
    ". " +
    msg +
    "</p></div>"
  );
}
function details(e) {
  const choicesText = ["Первый раз слышу 👀", "Уже в обуви", "Ключи у тебя?"];
  const presets =
    '<div class="preset">' +
    choicesText.map((t, i) => btn("draft:" + i, t)).join("") +
    "</div>";

  const react = (item, k) =>
    btn(
      "like:" + e.id + ":" + k,
      (item.likes.includes(me) ? "❤️" : "♡") + " " + (item.likes.length || ""),
      "text",
    );
  openSheet(
    e.title,
    "<p>" +
      pretty(e.day) +
      " · " +
      (e.kind !== "all" && e.endDay && e.endDay !== e.day
        ? e.time + " — " + pretty(e.endDay) + " в " + e.endTime
        : timeLabel(e)) +
      " · " +
      esc(people[e.who]) +
      "</p>" +
      (e.series
        ? '<p class="seriesNote">↻ ' +
          esc(e.weekly) +
          (e.originalDay !== e.day
            ? " · Перенос с " + dayLabel(e.originalDay)
            : "") +
          "</p>"
        : "") +
      "<b>" +
      statusOf(e) +
      '</b><p class="hint">' +
      (e.task
        ? ""
        : e.seen.length
          ? "В курсе — " + heard(e)
          : "Пока без подтверждений") +
      "</p>" +
      choices(e, true) +
      '<div class="bar">' +
      react(e, -1) +
      btn(
        "cancel:" + e.id,
        e.series ? "Отменить эту встречу" : "Отменить план",
        "text",
      ) +
      btn(
        "edit:" + e.id,
        e.series ? "Изменить эту встречу" : "Изменить",
        "text",
      ) +
      "</div>" +
      (e.series
        ? btn("stopSeries:" + e.id, "Отменить эту и следующие встречи", "text")
        : "") +
      reminder(e) +
      "<h3>Обсуждение</h3>" +
      e.notes
        .map(
          (n, k) =>
            '<div class="chat">' +
            face(n.by) +
            "<div><small>" +
            esc(people[n.by]) +
            "</small>" +
            esc(n.text) +
            "<br>" +
            react(n, k) +
            "</div></div>",
        )
        .join("") +
      presets +
      '<form id="reply" class="talk"><input placeholder="Написать…" required maxlength="300" aria-label="Комментарий"><button class="primary">Отправить</button></form>',
  );
  $("#reply").onsubmit = (ev) => {
    ev.preventDefault();
    let text = $("#reply input").value.trim();
    if (text) {
      update(e, "note", { text });
    }
  };
}
function care(who) {
  const rows = db.logs
    .map((l, i) => ({ ...l, i }))
    .filter((l) => l.day === day && l.who === who)
    .sort((a, b) => b.time.localeCompare(a.time));
  openSheet(
    people[who] + " · " + pretty(day),
    '<form id="journal"><label>Что отмечаем<select name="what"><option>Смесь</option><option>Подгузник</option><option>Сон</option><option>Пробуждение</option><option>Кормление</option></select></label><label id="amount">Объём в мл, если известен<input name="ml" type="number" min="1" max="9999" placeholder="мл"></label><label>Время<input name="time" required type="time" value="' +
      new Date(Date.now() + db.offset * 60000)
        .toISOString()
        .slice(11)
        .slice(0, 5) +
      '"></label><button class="primary">Записать</button></form>' +
      rows
        .map(
          (l) =>
            '<div class="line"><time>' +
            l.time +
            '</time><div class="grow">' +
            esc(l.label) +
            "<small>" +
            esc(people[l.by]) +
            "</small></div>" +
            (l.by === me
              ? btn("unlog:" + l.id + ":" + who, "Убрать", "text")
              : "") +
            "</div>",
        )
        .join(""),
  );
  const f = $("#journal");
  f.elements.what.onchange = () =>
    ($("#amount").hidden = f.elements.ml.disabled =
      f.elements.what.value !== "Смесь");
  f.onsubmit = (ev) => {
    ev.preventDefault();
    const { what, ml, time } = Object.fromEntries(new FormData(f));
    change(
      {
        action: "log",
        who,
        label: what + (ml ? " · " + ml + " мл" : ""),
        day,
        time,
      },
      () => care(who),
    );
  };
}
function editor(e = {}) {
  const localTime = new Date(Date.now() + db.offset * 60000);
  const rounded = new Date(
    Math.ceil((localTime.getTime() + 30 * 60000) / 1800000) * 1800000,
  );
  const when =
    e.day || e.date || (day <= now ? rounded.toISOString().slice(0, 10) : day);
  const clock = e.uncertain
    ? ""
    : e.time || (day <= now ? rounded.toISOString().slice(11, 16) : "18:00");
  openSheet(
    e.series ? "Изменить одну встречу" : e.id ? "Изменить план" : "Новый план",
    '<form id="plan"><label>Что планируем<input required maxlength="100" name="title" value="' +
      esc(e.title || "") +
      '" placeholder="Например, на скалодром"></label><label>Кого касается<select name="who">' +
      people
        .map((n, i) =>
          !db.people[i].active
            ? ""
            : '<option value="' +
              i +
              '" ' +
              (i === (e.who ?? filter) ? "selected" : "") +
              ">" +
              esc(n) +
              "</option>",
        )
        .join("") +
      `</select></label>
      <div class="periods" role="group" aria-label="Длительность">${[
        ["point", "Ко времени"],
        ["all", "Весь день"],
        ["range", "Интервал"],
        ["shift", "Сутки"],
      ]
        .map(
          ([k, label]) =>
            `<label><input type="radio" name="kind" value="${k}" ${(e.kind || "point") === k ? "checked" : ""}><span>${label}</span></label>`,
        )
        .join("")}</div>
      <div class="when"><label>Дата<input required type="date" name="day" value="${when}"></label><label>Начало<input type="time" name="time" value="${clock}"></label></div>
      <div class="when" id="until"><label>Дата окончания<input type="date" name="endDay" value="${e.endDay || when}"></label><label>До<input type="time" name="endTime" value="${e.kind === "range" ? e.endTime : ""}"></label></div>
      <p class="hint" id="periodHint"></p>
      ${
        e.id
          ? e.series
            ? '<p class="seriesNote">↻ Меняем только эту встречу. Остальные даты и договорённости сохранятся.</p>'
            : ""
          : `
      <label class="careToggle"><input type="checkbox" name="weekly">Повторять каждую неделю</label>
      <div id="repeatBox" hidden>
        <div class="weekChoices" role="group" aria-label="Дни недели">${weekdays.map((w, i) => `<label><input type="checkbox" name="weekDay" value="${i}"><span>${w}</span></label>`).join("")}</div>
        <label>Повторять до включительно<input type="date" name="untilDate"></label>
        <p id="weekPreview" class="hint" role="status"></p>
        <label class="careToggle"><input type="checkbox" name="ride">Каждый раз решать, кто поедет</label>
      </div>`
      }
      <label class="careToggle"><input type="checkbox" name="childcare" ${e.childcare ? "checked" : ""}><span>Нужно присмотреть за детьми</span></label>
      <label><span id="question"></span><select name="assignment"><option value="-1">Только напомнить</option><option value="${me}">Я сделаю</option><option value="0">Спросить всех</option>${db.people.map((p, i) => (p.active && p.kind === "user" && i !== me ? `<option value="${i}">Попросить · ${esc(p.name)}</option>` : "")).join("")}</select></label><p class="hint" id="promise"></p>
      <div id="overlap" class="overlap" role="status" hidden></div>
      <button class="primary">Сохранить</button></form>`,
  );
  const form = $("#plan"),
    fields = form.elements,
    times = form.querySelector(".when");
  fields.day.min = e.id && when < now ? when : now;
  fields.assignment.value = String(
    e.task ? e.owner || (e.declinedBy ? 0 : e.requestedTo) || 0 : -1,
  );
  let manualEnd = e.kind === "range",
    customDays = false,
    customUntil = false;
  const repeats = () => fields.weekly?.checked;
  const rule = () => ({
    days: [...form.querySelectorAll("[name=weekDay]:checked")].map(
      (b) => +b.value,
    ),
    until: fields.untilDate.value,
  });
  const separate = () => repeats() && fields.ride.checked;
  function repeatPreview(d, check) {
    if (e.id) return;
    $("#repeatBox").hidden = !repeats();
    fields.untilDate.disabled = !repeats();
    if (!repeats() || !d) return;
    if (!customDays)
      for (const box of fields.weekDay) box.checked = +box.value === weekday(d);
    fields.untilDate.min = d;
    fields.untilDate.max = shift(d, 365);
    if (!customUntil) fields.untilDate.value = shift(d, 83);
    const batch = weekly({ ...check, repeat: rule() }, db.offset);
    $("#weekPreview").textContent =
      batch.error ||
      "Встреч — " +
        batch.items.length +
        " · " +
        batch.items
          .slice(0, 3)
          .map((item) => dayLabel(item.day))
          .join(", ") +
        (batch.items.length > 3 ? " …" : "");
    return batch;
  }
  const refreshPlan = () => {
    const kind = fields.kind.value,
      range = kind === "range",
      all = kind === "all",
      d = fields.day.value,
      t = fields.time.value;
    fields.time.parentElement.hidden = all;
    fields.time.disabled = all;
    fields.time.required = !all;
    $("#until").hidden = !range;
    for (const f of [fields.endDay, fields.endTime]) {
      f.required = range;
      f.disabled = !range;
    }
    if (d) {
      fields.endDay.min = d;
      if (range && !manualEnd)
        fields.endDay.value =
          fields.endTime.value && fields.endTime.value <= t ? shift(d, 1) : d;
    }
    $("#periodHint").textContent = all
      ? "В сводке накануне в 20:00, без ночного уведомления."
      : kind === "shift" && d && t
        ? "До " + pretty(shift(d, 1)) + " в " + t + " · 24 часа"
        : range && fields.endDay.value > d
          ? "Окончание в другой день"
          : "";
    const kids = fields.childcare.checked;
    const independent = separate();
    fields.assignment.parentElement.hidden = !!independent;
    fields.childcare.parentElement.hidden = !!independent;
    if (fields.ride) fields.ride.parentElement.hidden = kids;
    fields.assignment.options[0].disabled = kids;
    fields.assignment.options[0].hidden = kids;
    if (kids && fields.assignment.value === "-1") fields.assignment.value = "0";
    const [take, question] = kids
        ? ["Я с детьми", "Кто останется с детьми?"]
        : e.ride
          ? ["Я поеду", "Кто поедет?"]
          : verbs(fields.title.value),
      to = +fields.assignment.value;
    $("#question").textContent = question;
    if (e.ride && !kids)
      fields.assignment.options[2].textContent = "Спросить семью заново";
    fields.assignment.options[1].textContent = take;
    $("#promise").textContent =
      to === me
        ? "После сохранения семья увидит, что вы взяли дело."
        : to === 0
          ? "Кто первым откликнется, тот и берёт дело."
          : to > 0
            ? people[to] + " получит просьбу в планере. Ждём ответа."
            : "Просто добавим в общий календарь.";
    if (kids) {
      $("#promise").textContent =
        to === me
          ? "Семья увидит, что вы остаётесь с детьми."
          : to === 0
            ? "Спросим семью. Первое согласие закрепит договорённость."
            : "Договоримся, когда придёт ответ.";
      if (kind === "point")
        $("#promise").textContent +=
          " Выберите «Интервал», чтобы проверить всё время.";
    }
    const check = { ...Object.fromEntries(new FormData(form)), id: e.id };
    const batch = repeatPreview(d, check);
    if (independent)
      $("#promise").textContent =
        "У каждой даты своя кнопка «Я поеду». Ответ действует на одну поездку.";
    const slots = planSlots(+fields.who.value, independent ? 0 : to);
    const clash = repeats()
      ? batch
        ? batchConflict(db, batch, slots)
        : ""
      : conflictText(db, check, slots);
    const notice = $("#overlap");
    notice.hidden = !clash;
    notice.textContent = clash ? "Уже есть планы на это время\n" + clash : "";
    form.querySelector(".primary").textContent = clash
      ? to === me
        ? "Всё равно беру"
        : to >= 0
          ? "Всё равно спросить"
          : "Всё равно сохранить"
      : to === me
        ? "Беру на себя"
        : to === 0
          ? "Спросить семью"
          : to > 0
            ? "Отправить просьбу"
            : "Сохранить";
    if (repeats())
      form.querySelector(".primary").textContent = batch?.items.length
        ? (clash ? "Всё равно создать · " : "Создать серию · ") +
          batch.items.length
        : "Создать серию";
  };
  let previousAssignment = fields.childcare.checked
    ? "-1"
    : fields.assignment.value;
  form.oninput = (ev) => {
    if (ev.target.name === "weekDay") customDays = true;
    if (ev.target.name === "untilDate") customUntil = true;
    if (
      ev.target.name === "weekly" &&
      repeats() &&
      !fields.childcare.checked &&
      fields.assignment.value === "-1"
    ) {
      fields.ride.checked =
        ["baby", "child"].includes(db.people[+fields.who.value].kind) ||
        /трениров|секци|кружок/iu.test(fields.title.value);
    }
    if (ev.target === fields.childcare) {
      if (fields.ride && fields.childcare.checked) fields.ride.checked = false;
      if (fields.childcare.checked) {
        previousAssignment = fields.assignment.value;
        if (fields.who.value === "0") fields.who.value = String(me);
      } else fields.assignment.value = previousAssignment;
    }
    if (
      e.ride &&
      e.owner &&
      ["day", "time", "kind", "endDay", "endTime"].includes(ev.target.name) &&
      +fields.assignment.value === e.owner
    )
      fields.assignment.value = "0";
    if (ev.target === fields.endDay) manualEnd = true;
    if (ev.target === fields.day) manualEnd = false;
    refreshPlan();
  };
  const chips = document.createElement("div");
  chips.className = "preset quickDates";
  for (const [i, label] of ["Сегодня", "Завтра", "Послезавтра"].entries()) {
    const choice = document.createElement("button");
    choice.type = "button";
    choice.textContent = label;
    choice.onclick = () => {
      if (e.ride && e.owner && +fields.assignment.value === e.owner)
        fields.assignment.value = "0";
      form.elements.day.value = shift(now, i);
      form.elements.day.onchange();
    };
    chips.append(choice);
  }
  times.after(chips);
  fields.day.onchange = () => {
    manualEnd = false;
    refreshPlan();
    markDates();
  };
  function markDates() {
    [...chips.children].forEach((b, i) =>
      b.setAttribute(
        "aria-pressed",
        String(fields.day.value === shift(now, i)),
      ),
    );
  }
  markDates();
  refreshPlan();
  if (e.uncertain || e.id) {
    const msg = document.createElement("p");
    msg.className = "hint";
    msg.textContent = e.uncertain
      ? "Не удалось определить дату или время. Укажите их вручную."
      : "После изменения участники должны подтвердить договорённость заново.";
    form.querySelector(".primary").before(msg);
  }
  $("#plan").onsubmit = (ev) => {
    ev.preventDefault();
    const v = Object.fromEntries(new FormData(ev.target));
    v.who = +v.who;
    v.assignment = +v.assignment;
    v.childcare = fields.childcare.checked;
    if (!$("#overlap").hidden) v.confirmRev = db.rev;
    v.title = v.title.trim();
    if (!v.title) return fail(Error("Добавьте название плана"));
    if (!normalizePeriod(v))
      return fail(Error("Окончание должно быть позже начала"));
    let firstDay = v.day;
    v.ride = !!(separate() || (e.ride && !v.childcare && v.assignment >= 0));
    if (repeats()) {
      v.repeat = rule();
      const batch = weekly(v, db.offset);
      if (batch.error) return fail(Error(batch.error));
      firstDay = batch.items[0].day;
      if (separate()) v.assignment = 0;
    }
    if (!repeats() && endMs(v, db.offset) <= Date.now())
      return fail(Error("Время уже прошло. Выберите другое время или день."));
    change({ ...v, action: "save", id: e.id, version: e.version }, () => {
      day = firstDay;
      filter = 0;
      sheet.close();
      render();
    });
  };
}
const local = false;
const params = new URLSearchParams(location.search);
const bot = "https://t.me/FirstTimeHearingBot";
const request = async (input, name = "planner") => {
  if (!tg?.Serverless?.call)
    throw Error("Откройте планер через Telegram и обновите клиент.");
  return new Promise((resolve, reject) =>
    tg.Serverless.call(name, input, (err, data) =>
      err ? reject(Error(err.message)) : resolve(data),
    ),
  );
};
function fail(err) {
  if (!db && !sheet.open) {
    $("#agenda").innerHTML =
      '<div class="introPage"><h2>Не удалось открыть планер</h2><p>' +
      esc(err.message) +
      "</p>" +
      btn("reload", "Повторить", "primary") +
      '<a href="' +
      bot +
      '?startapp">Открыть в Telegram</a></div>';
    return;
  }
  if (!sheet.open) return toast(err.message);
  $("#content [role=alert]")?.remove();
  const msg = document.createElement("p");
  msg.role = "alert";
  msg.textContent = err.message;
  $("#content").prepend(msg);
  sheet.scrollTop = 0;
}
async function guarded(fn) {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } catch (err) {
    fail(err);
  } finally {
    busy = false;
  }
}
function display(data) {
  if (data.unchanged) {
    if (db.connected === data.connected) return;
    db.connected = data.connected;
    render();
    return;
  }
  if (day === now && data.today !== now) day = data.today;
  if (data.family !== db?.family) {
    day = data.today;
    filter = 0;
    sheet.close();
  }
  db = data;
  me = db.me;
  people = db.people.map((p) => p.name);
  now = db.today;
  if (!db.people[filter]?.active) filter = 0;
  $("footer").hidden = false;
  render();
  if (data.warning) toast(data.warning);
}
const change = (v, done) =>
  guarded(async () => {
    const input = { ...v, family: db?.family };
    let data = await request(input);
    while (data.conflict) {
      if (
        !confirm(
          "Уже есть планы на это время\n" +
            data.conflict +
            "\n\n" +
            (v.action === "claim"
              ? "Всё равно взять на себя?"
              : "Всё равно сохранить?"),
        )
      )
        return;
      data = await request({ ...input, confirmRev: data.revision });
    }
    if (data.left) {
      db = null;
      sheet.close();
      return home();
    }
    display(data);
    await done?.();
  });
const find = (id) => db.events.find((e) => e.id === id);
function update(e, action, extra = {}) {
  change({ action, id: e.id, version: e.version, ...extra }, () => {
    if (
      action === "cancel" ||
      action === "decline" ||
      action === "claim" ||
      action === "release"
    ) {
      sheet.close();
      if (action === "claim") toast("Договорились с первого раза!");
    } else if (sheet.open) {
      const draft = action !== "note" && $("#reply input")?.value;
      details(find(e.id));
      if (draft) $("#reply input").value = draft;
    }
  });
}
function zone(offset) {
  return (
    "UTC" +
    (offset < 0 ? "−" : "+") +
    pad(Math.floor(Math.abs(offset) / 60)) +
    ":" +
    pad(Math.abs(offset) % 60)
  );
}
function newFamily() {
  openSheet(
    "Создать семью",
    '<form id="new"><label>Название семьи<input name="name" placeholder="Семья Волковых" required maxlength="48"></label><label>Время семьи<select name="offset">' +
      Array.from({ length: 105 }, (_, i) => i * 15 - 720)
        .map(
          (v) =>
            '<option value="' +
            v +
            '" ' +
            (v === -new Date().getTimezoneOffset() ? "selected" : "") +
            ">" +
            zone(v) +
            "</option>",
        )
        .join("") +
      '</select></label><p class="hint">Смещение фиксированное. Сводка в 20:00 и напоминания за два часа приходят каждому в личный чат с ботом.</p><button class="primary">Создать семью</button></form>',
  );
  $("#new").onsubmit = (ev) => {
    ev.preventDefault();
    const f = ev.target.elements;
    change(
      { action: "create", name: f.name.value, offset: +f.offset.value },
      manage,
    );
  };
}
async function personal(on) {
  const settingsOpen = sheet.open;
  if (on && !local) {
    const fallback = () => tg.openTelegramLink(bot + "?start=personal");
    if (!tg?.requestWriteAccess || !tg.isVersionAtLeast("6.9"))
      return fallback();
    if (!tg.initDataUnsafe?.user?.allows_write_to_pm) {
      const granted = await new Promise((resolve) =>
        tg.requestWriteAccess(resolve),
      );
      if (!granted) return toast("Уведомления не включены");
    }
  }
  const data = await request({ action: "personal", family: db.family, on });
  db.connected = data.connected;
  render();
  if (settingsOpen) await manage();
  else toast(on ? "Напоминания включены" : "Напоминания выключены");
}
async function manage() {
  const { active } = await request({ action: "recipients", family: db.family });
  db.connected = active[me];
  render();
  const { families } = await request({ action: "list" });
  const admin = me === 1;
  openSheet(
    db.name,
    "<p>" +
      zone(db.offset) +
      " · " +
      "Время семьи</p>" +
      '<div class="notice"><strong>Личные уведомления</strong><p>Во всех ваших семьях · Сводка в 20:00 и напоминания за два часа.</p>' +
      btn(
        db.connected ? "mute" : "personal",
        db.connected ? "Выключить у меня" : "Включить у меня",
        db.connected ? "text" : "primary",
      ) +
      (!db.connected && !local
        ? " " + btn("startbot", "Открыть чат с ботом", "text")
        : "") +
      (local
        ? '<p><a href="/chat.html?demo=' +
          Number(params.get("demo") || 1) +
          '">Демо личного чата →</a></p>'
        : "") +
      "</div>" +
      db.people
        .map((p, n) =>
          !p.active || !n
            ? ""
            : '<div class="line">' +
              (n === me || (admin && p.kind !== "user")
                ? `<button class="avatar-edit" data-act="avatar:${n}" aria-label="Изменить аватар · ${esc(p.name)}">${face(n)}</button>`
                : face(n)) +
              '<span class="grow">' +
              esc(p.name) +
              (n === me ? " · вы" : "") +
              "<small>" +
              (p.kind !== "user"
                ? "Профиль без Telegram"
                : active[n]
                  ? "Уведомления включены"
                  : "Уведомления выключены") +
              "</small>" +
              "</span>" +
              (n > 1 && (admin || n === me)
                ? btn(
                    "removeMember:" + n,
                    n === me ? "Выйти" : "Убрать",
                    "text",
                  )
                : "") +
              "</div>",
        )
        .join("") +
      (admin
        ? '<div class="actions">' +
          btn("invite", "Пригласить", "primary") +
          btn("profile", "Добавить ребёнка") +
          "</div><p>" +
          btn("revoke", "Отозвать все приглашения", "text") +
          "</p>"
        : "") +
      "<p>Мои семьи</p>" +
      families
        .map((f) =>
          btn(
            "switch:" + f.id,
            esc(f.name) + (db.family === f.id ? " ✓" : ""),
            "line",
          ),
        )
        .join("") +
      btn("new", "＋ Создать семью", "line"),
  );
}
async function link(action) {
  const { code } = await request({ family: db.family, action });
  const url = local
    ? location.origin +
      "/?demo=" +
      (params.get("demo") === "2" ? 1 : 2) +
      "&startapp=join_" +
      code
    : bot + "?startapp=join_" + code;
  openSheet(
    "Пригласить в семью",
    "<p>" +
      "Один человек получит доступ ко всему календарю и журналу ухода. Отправьте ссылку лично. Она действует 7 дней." +
      '</p><input readonly id="url" value="' +
      esc(url) +
      '"><div class="actions">' +
      btn("copy", "Скопировать") +
      btn("send", local ? "Открыть гостем" : "Поделиться", "primary") +
      "</div>",
  );
}
function editAvatar(who) {
  const person = db.people[who];
  openSheet(
    person.name,
    '<form id="portrait">' +
      picker(person) +
      '<button class="primary">Сохранить</button></form>' +
      btn("manage", "Назад к семье", "text"),
  );
  $("#portrait").onsubmit = (ev) => {
    ev.preventDefault();
    const avatar = Number(new FormData(ev.target).get("avatar"));
    change({ action: "avatar", who, avatar }, manage);
  };
}
function profile() {
  openSheet(
    "Профиль ребёнка",
    '<form id="child"><label>Имя<input required maxlength="32" name="name"></label><label>Профиль<select name="kind"><option value="child">Ребёнок</option><option value="baby">Малыш с журналом ухода</option></select></label>' +
      picker(null) +
      '<p>Для профиля без Telegram. Участника с аккаунтом пригласите по ссылке.</p><button class="primary">Добавить</button></form>',
  );
  $("#child [name=name]").oninput = (ev) => {
    $("#child [value='-1'] + .avatar-sample").innerHTML = portrait({
      name: ev.target.value.trim() || "А Б",
    });
  };
  $("#child").onsubmit = (ev) => {
    ev.preventDefault();
    const values = Object.fromEntries(new FormData(ev.target));
    change(
      { action: "profile", ...values, avatar: Number(values.avatar) },
      () => sheet.close(),
    );
  };
}
const launch = tg?.initDataUnsafe?.start_param || params.get("startapp") || "";
const invite = launch.match(/^join_(\d+)_([a-f0-9]{32})$/);
async function home(useLink = false) {
  $("footer").hidden = true;
  $("#family").textContent = "Семейный планер";
  $("#me").textContent = "";
  for (const id of ["dates", "filters", "agenda"])
    $("#" + id).replaceChildren();
  const { families } = await request({ action: "list" });
  const target =
    useLink && launch.match(/^(event|voice)_(\d+)_(\d+|[a-f0-9]{32})$/);
  if (target && families.some((f) => f.id === +target[2])) {
    display(await request({ action: "read", family: +target[2] }));
    if (target[1] === "voice") return voice(target[3]);
    const e = find(+target[3]);
    if (!e) return toast("Событие отменено или недоступно");
    day = e.day;
    render();
    return details(e);
  }
  const landing = (html) =>
    ($("#agenda").innerHTML = '<div class="introPage">' + html + "</div>");
  if (useLink && invite && !families.some((f) => f.id === +invite[1])) {
    try {
      const data = await request({
        action: "preview",
        family: +invite[1],
        token: invite[2],
      });
      return landing(
        "<h2>" +
          esc(data.name) +
          "</h2><p>Вас приглашают в общий календарь · " +
          zone(data.offset) +
          "</p>" +
          btn("join", "Присоединиться", "primary") +
          btn("home", "Мои семьи"),
      );
    } catch (err) {
      toast(err.message);
    }
  }
  if (useLink && invite && families.some((f) => f.id === +invite[1]))
    return display(await request({ action: "read", family: +invite[1] }));
  if (families.length === 1)
    return display(await request({ action: "read", family: families[0].id }));
  landing(
    "<h2>" +
      (families.length ? "Мои семьи" : "Пусть запомнит планер") +
      "</h2>" +
      families.map((f) => btn("switch:" + f.id, esc(f.name), "line")).join("") +
      btn("new", "Создать семью", "primary") +
      "<p>Уже пригласили? Откройте ссылку из сообщения.</p>",
  );
}
function voice(code) {
  const remote = typeof code === "string";
  const canRecord =
    !!navigator.mediaDevices?.getUserMedia && !!window.MediaRecorder;
  openSheet(
    remote ? "Голосовое из чата" : "Надиктовать план",
    "<p>Например, «В пятницу в семь вечера забрать Лёву».</p>" +
      '<div class="notice"><strong>Распознавание на устройстве</strong><p>При первом запуске загрузится около 50 МБ. Можно воспользоваться диктовкой клавиатуры.</p></div>' +
      '<p id="hint" role="status"></p>' +
      (remote || canRecord
        ? '<button class="primary" id="listen">' +
          (remote ? "Распознать запись" : "Начать запись") +
          "</button>"
        : "") +
      '<label class="audioFile">Выбрать аудиофайл<input id="clip" type="file" accept="audio/*,.ogg,.opus,.m4a"></label>' +
      '<form id="dict"><label>Проверьте текст<textarea id="phrase" required maxlength="180" rows="2" placeholder="День, время и событие"></textarea></label><button class="primary">Проверить дату и время</button></form>',
  );
  const field = $("#phrase"),
    hint = $("#hint"),
    button = $("#listen"),
    clip = $("#clip");
  const valid = () => field.isConnected && sheet.open && !closed;
  let stream,
    rec,
    timeout,
    closed = false;
  function release() {
    clearTimeout(timeout);
    stream?.getTracks().forEach((t) => t.stop());
  }
  cleanup = () => {
    closed = true;
    release();
  };
  function pending(on) {
    if (button) button.disabled = on;
    field.disabled = clip.disabled = $("#dict button").disabled = on;
  }
  function failed(msg) {
    release();
    if (!valid()) return;
    hint.textContent =
      msg ||
      "Не удалось разобрать запись. Проверьте формат или введите план вручную.";
    if (button)
      button.textContent = remote ? "Попробовать ещё раз" : "Начать запись";
    pending(false);
  }
  async function decode(bytes) {
    if (!valid()) return;
    pending(true);
    hint.textContent = "Загружаю модель и разбираю речь…";
    try {
      const speech = await import("./speech.js");
      const value = await speech.transcribe(bytes);
      if (!valid()) return;
      field.value = value;
      hint.textContent = "Проверьте имена, день и время.";
      if (button)
        button.textContent = remote ? "Распознать снова" : "Записать заново";
      pending(false);
      field.focus();
    } catch {
      failed();
    }
  }
  clip.onchange = async () => {
    const file = clip.files?.[0];
    if (!file) return;
    if (file.size > 5000000)
      return failed("Выберите аудиофайл до 5 МБ и 30 секунд.");
    try {
      await decode(await file.arrayBuffer());
    } catch {
      failed();
    }
  };
  if (button)
    button.onclick = async () => {
      if (rec?.state === "recording") {
        rec.stop();
        return;
      }
      pending(true);
      if (remote) {
        hint.textContent = "Получаю ваше голосовое…";
        try {
          const audio = await request({ code }, "recording");
          if (audio.family !== db.family) throw Error("Откройте нужную семью.");
          await decode(
            Uint8Array.from(atob(audio.audio), (c) => c.charCodeAt(0)).buffer,
          );
        } catch (err) {
          failed(err.message);
        }
        return;
      }
      try {
        hint.textContent = "Разрешите доступ к микрофону.";
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!valid()) {
          release();
          return;
        }
        const chunks = [];
        rec = new MediaRecorder(stream);
        rec.ondataavailable = (ev) => {
          if (ev.data.size) chunks.push(ev.data);
        };
        rec.onerror = () => failed("Не удалось записать звук.");
        rec.onstop = async () => {
          release();
          if (valid()) await decode(await new Blob(chunks).arrayBuffer());
        };
        rec.start();
        hint.textContent = "Слушаю. У вас 30 секунд.";
        button.disabled = false;
        button.textContent = "Закончить запись";
        timeout = setTimeout(() => {
          if (rec.state === "recording") rec.stop();
        }, 30000);
      } catch {
        failed(
          "Микрофон недоступен. Выберите файл или воспользуйтесь клавиатурой.",
        );
      }
    };
  $("#dict").onsubmit = (ev) => {
    ev.preventDefault();
    const v = parsePlan(field.value, db.offset);
    editor(
      v
        ? { ...v, who: filter }
        : { title: field.value.slice(0, 100), uncertain: true },
    );
  };
}
$("#me").onclick = $("#family").onclick = () => db && guarded(manage);
$("#add").onclick = () => editor();
$("#speak").innerHTML = icon("mic");
$("#speak").onclick = voice;
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-act]");
  if (!b || busy) return;
  const [a, id, k] = b.dataset.act.split(":"),
    n = +id,
    e = db && find(n);
  switch (a) {
    case "reload":
      return guarded(() => home(true));
    case "home":
      return guarded(() => home());
    case "manage":
      return guarded(manage);
    case "new":
      return newFamily();
    case "profile":
      return profile();
    case "avatar":
      return editAvatar(n);
    case "switch":
      return guarded(async () => {
        display(await request({ family: n, action: "read" }));
        sheet.close();
      });
    case "join":
      return guarded(async () =>
        display(
          await request({
            action: "join",
            family: +invite[1],
            token: invite[2],
          }),
        ),
      );
    case "startbot":
      return tg.openTelegramLink(bot + "?start=personal");
    case "personal":
      return guarded(() => personal(true));
    case "mute":
      return guarded(() => personal(false));
    case "invite":
      return guarded(() => link(a));
    case "copy":
      return guarded(async () => {
        const input = $("#url");
        input.select();
        await navigator.clipboard.writeText(input.value);
        b.textContent = "Готово";
      });
    case "send": {
      const url = $("#url").value;
      if (local) {
        if (url.startsWith(location.origin + "/"))
          window.open(url, "_blank", "noopener");
        else b.textContent = "Только в Telegram";
        return;
      }
      return tg.openTelegramLink(
        "https://t.me/share/url?url=" + encodeURIComponent(url),
      );
    }
    case "removeMember":

    case "revoke":
      if (confirm("Подтвердить действие «" + b.textContent + "»?"))
        change({ action: a, who: n }, () => sheet.close());
      return;
    case "draft": {
      const field = $("#reply input");
      field.value = (field.value + " " + b.textContent).trim().slice(0, 300);
      field.focus();
      return;
    }
    case "expand":
      month = !month;
      break;
    case "prev":
    case "next": {
      const d = a === "prev" ? -1 : 1,
        v = date(day);
      day = month
        ? iso(new Date(v.getFullYear(), v.getMonth() + d, 1))
        : shift(day, 7 * d);
      break;
    }
    case "day":
      day = id;
      break;
    case "filter":
      filter = n;
      break;
    case "today":
      day = now;
      break;
    case "summary": {
      const tomorrow = shift(now, 1);
      openSheet(
        "Завтра, " + pretty(tomorrow),
        "<p>Коротко, чтобы не повторять тысячу раз.</p>" +
          (db.events
            .filter((x) => touches(x, tomorrow))
            .sort(
              (x, y) =>
                x.day.localeCompare(y.day) || x.time.localeCompare(y.time),
            )
            .map((e) => row(e, tomorrow))
            .join("") || "В календаре тихо."),
      );
      return;
    }
    case "view":
      return details(e);
    case "edit":
      return editor(e);
    case "care":
      return care(n);
    case "unlog":
      return change({ action: a, id: n }, () => care(+k));
    case "stopSeries": {
      const count = db.events.filter(
        (x) => x.series === e.series && x.day >= e.day,
      ).length;
      if (
        !confirm(
          "Отменить встречи с " +
            pretty(e.day) +
            " включительно? Будет удалено встреч — " +
            count +
            ". Вместе с ними удалятся комментарии и договорённости.",
        )
      )
        return;
      return change(
        { action: a, id: e.id, version: e.version, rev: db.rev },
        () => sheet.close(),
      );
    }
    case "cancel":
      if (
        !confirm(
          e.series
            ? "Отменить только встречу " + pretty(e.day) + "?"
            : "Отменить план?",
        )
      )
        return;
    case "like":
    case "hear":
    case "decline":
    case "claim":
    case "release":
      return update(e, a, { note: +k });
  }
  render();
});
guarded(() => home(true));
async function refresh() {
  if (!db || busy || document.hidden || sheet.open) return;
  const old = db;
  try {
    const data = await request({
      action: "read",
      family: db.family,
      rev: db.rev,
      today: now,
    });
    if (db === old && !busy && !sheet.open) display(data);
  } catch (err) {
    if (err.message.includes("Нет доступа")) {
      db = null;
      await guarded(() => home());
    } else toast("Не удалось обновить календарь");
  }
}
setInterval(refresh, 15000);
document.addEventListener("visibilitychange", refresh);

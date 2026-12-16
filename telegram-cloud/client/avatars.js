// Positions are stable profile IDs. Append new portraits rather than reordering.
const portraits = [
  "Мужчина с бородой",
  "Женщина с пучком",
  "Девушка в наушниках",
  "Рыжий мальчик",
  "Малыш с соской",
  "Девочка с бантиками",
  "Женщина с каре",
  "Звезда в тёмных очках",
  "Бабушка в круглых очках",
  "Дедушка с усами",
  "Женщина с кудрями",
];

function portraitId(value) {
  if (typeof value === "string" && /^\d{1,2}$/.test(value)) value = Number(value);
  return Number.isInteger(value) && value >= 0 && value < portraits.length
    ? value
    : -1;
}

function initials(name) {
  const words = name.normalize("NFC").match(/[\p{L}\p{N}]+/gu) || [];
  const first = Array.from(words[0] || "?")[0];
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] : "";
  // Re-filter after case conversion so even expanding letters fit the badge.
  return (first + last).toUpperCase().match(/[\p{L}\p{N}]/gu)?.slice(0, 2).join("") || "?";
}

export function face(p) {
  const id = portraitId(p?.avatar);
  if (id !== -1) return `<img class="face" alt="" src="face${id}.svg">`;
  const name = typeof p?.name === "string" ? p.name.trim() : "";
  let color = 0;
  for (const ch of name.toLowerCase()) color = (color * 31 + ch.codePointAt(0)) >>> 0;
  return `<span aria-hidden="true" class="face avatar-initials avatar-tone-${color % 7}">${initials(name)}</span>`;
}

export function picker(current) {
  const person = current && typeof current === "object" ? current : { avatar: current };
  const chosen = portraitId(person.avatar);
  const options = ["Инициалы", ...portraits].map((label, index) => {
    const id = index - 1;
    const preview = face({ avatar: id, name: person.name || "А Б" });
    return `<label class="avatar-option" title="${label}">
      <input type="radio" name="avatar" value="${id}" aria-label="${label}"${id === chosen ? " checked" : ""}>
      <span class="avatar-sample">${preview}</span>
    </label>`;
  });
  return `<fieldset class="avatar-picker">
    <legend>Аватар</legend>
    <div class="avatar-choices">${options.join("")}</div>
    <small>Первый вариант — инициалы из имени.</small>
  </fieldset>`;
}

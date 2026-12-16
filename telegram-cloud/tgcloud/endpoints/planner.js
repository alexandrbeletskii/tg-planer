import { api, kv } from "sdk";
import { planner, load, authorize } from "../lib/store.js";
import { notify } from "../lib/telegram.js";
import { check } from "../lib/core.js";
import { enabled, setEnabled } from "../lib/personal.js";
export default async function (input, ctx) {
  const user = ctx.initData.user;
  check(Number.isSafeInteger(user?.id) && user.id > 0);
  if (user.allows_write_to_pm === true) await kv.add("pm:" + user.id, "on");
  if (["personal", "recipients"].includes(input.action)) {
    check(Number.isSafeInteger(input.family));
    const f = await load(input.family);
    authorize(f, user);
    if (input.action === "recipients") {
      const active = await Promise.all(
        f.people.map((p) => (p.active && p.uid ? enabled(p.uid) : null)),
      );
      return { active };
    }
    if (input.on === true && !(await enabled(user.id))) {
      try {
        await api.sendMessage({
          chat_id: user.id,
          text: "Готово! Буду присылать планы на завтра в 20:00 и напоминать за два часа. Отключить — /stop.",
        });
      } catch {
        check(false, "Откройте чат с ботом и нажмите «Старт».");
      }
    }
    await setEnabled(user.id, input.on === true);
    return { connected: await enabled(user.id) };
  }
  const result = await planner(input, user);
  if (
    result.family &&
    ["create", "join", "read"].includes(input.action) &&
    !input.rev
  )
    await kv.set("selected:" + user.id, result.family);
  let warning = "";
  if (result.notification)
    try {
      await notify(result.notification, input.action);
    } catch {
      warning = "Планер обновлён. Часть уведомлений не доставлена.";
    }
  const data =
    "notification" in result ? result.state || { left: true } : result;
  if (data.family || data.unchanged)
    return { ...data, connected: await enabled(user.id), warning };
  return data;
}

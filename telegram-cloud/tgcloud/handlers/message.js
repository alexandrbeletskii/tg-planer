import { api, EndpointError } from "sdk";
import { resolve, offerVoice, draft, verifyChat } from "../lib/chat.js";
import { openApp } from "../lib/telegram.js";
import { setEnabled } from "../lib/personal.js";
export default async function (message) {
  const { chat, from: user } = message;
  if (
    !user ||
    user.is_bot ||
    message.sender_chat ||
    chat.type !== "private" ||
    chat.id !== user.id
  )
    return;
  const send = (text, extra = {}) =>
    api.sendMessage({ chat_id: user.id, text, ...extra });
  const text = (message.text || "")
    .trim()
    .replace(/^\/(start|plan|help|stop)@FirstTimeHearingBot\b/i, "/$1");
  try {
    if (text === "/stop") {
      await setEnabled(user.id, false);
      return send(
        "Личные уведомления отключены для всех ваших семей. Чтобы включить, отправьте /start.",
      );
    }
    const start = /^\/start(?:\s|$)/.test(text);
    if (start || message.write_access_allowed) await setEnabled(user.id, true);
    if (start || text === "/help")
      return send(
        (start
          ? "Личные уведомления включены. Сводка в 20:00 и напоминание за два часа по времени семьи.\n"
          : "") +
          "Откройте планер и выберите семью. Напишите «Завтра в 18:30 ужин» или отправьте голосовое до 30 секунд. Отключить уведомления — /stop.",
        { reply_markup: { inline_keyboard: [[openApp]] } },
      );
    if (!text && !message.voice) return;
    const f = await resolve(chat, user);
    if (!f)
      return send("Откройте нужную семью в планере.", {
        reply_markup: { inline_keyboard: [[openApp]] },
      });
    await verifyChat(f, chat, user);
    if (text === "/plan")
      return send(
        "Ответьте текстом или голосом. Например, «Завтра в 18:30 ужин».",
        { reply_markup: { force_reply: true } },
      );
    if (message.voice) return await offerVoice(f, message);
    return await draft(f, chat.id, user, text.replace(/^\/plan\s+/, ""));
  } catch (err) {
    if (err instanceof EndpointError) return send(err.message);
    throw err;
  }
}

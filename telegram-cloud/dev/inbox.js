import { api, sqlite } from "sdk";
import bot from "../tgcloud/handlers/message.js";
import callback from "../tgcloud/handlers/callback_query.js";
import reminder from "../tgcloud/tasks/remind.js";
sqlite.exec(
  "CREATE TABLE IF NOT EXISTS inbox(id INTEGER PRIMARY KEY AUTOINCREMENT,uid INTEGER NOT NULL,body TEXT NOT NULL)",
);
api.sendMessage = async (msg) => {
  const { lastInsertRowid } = sqlite
    .prepare("INSERT INTO inbox(uid,body) VALUES(?,?)")
    .run(msg.chat_id, JSON.stringify(msg));
  return { ...msg, message_id: lastInsertRowid };
};
api.editMessageText = async (msg) => {
  sqlite
    .prepare("UPDATE inbox SET body=? WHERE id=? AND uid=?")
    .run(JSON.stringify(msg), msg.message_id, msg.chat_id);
};
const timer = setInterval(
  () => reminder().catch(() => console.warn("Local reminder check failed")),
  30000,
);
timer.unref();
export async function demoChat(user, input) {
  const chat = { id: user.id, type: "private" };
  if (input.text) {
    if (typeof input.text !== "string" || input.text.length > 500)
      throw Error("Слишком длинное сообщение");
    await bot({ chat, from: user, text: input.text });
  }
  if (input.id) {
    const row = sqlite
      .prepare("SELECT body FROM inbox WHERE uid=? AND id=?")
      .get(user.id, input.id);
    const button =
      row &&
      JSON.parse(row.body)
        .reply_markup?.inline_keyboard?.flat()
        .find((b) => b.callback_data === input.callback);
    if (!button?.callback_data) throw Error("Эта кнопка уже недоступна.");
    await callback({
      id: "local-" + input.id,
      from: user,
      data: button.callback_data,
      message: { chat, message_id: input.id },
    });
  }
  return sqlite
    .prepare("SELECT id,body FROM inbox WHERE uid=? ORDER BY id DESC LIMIT 30")
    .all(user.id)
    .map(({ id, body }) => ({ id, ...JSON.parse(body) }));
}

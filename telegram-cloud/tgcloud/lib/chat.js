import { conflictText } from "./responsibility.js";
import { api, db, kv, fetch } from "sdk";
import { parsePlan, minute, timeLabel } from "./time.js";
import { check } from "./core.js";
import { authorize, load, planner } from "./store.js";
import { appURL } from "./telegram.js";
export async function resolve(chat, user) {
  check(chat.type === "private" && chat.id === user.id);
  const list = (await planner({ action: "list" }, user)).families;
  if (list.length === 1) return load(list[0].id);
  const selected = await kv.get("selected:" + user.id);
  if (list.some((item) => item.id === selected)) return load(selected);
  return null;
}
export async function draft(f, chat, user, text) {
  const v = parsePlan(text, f.offset);
  if (!v)
    return api.sendMessage({
      chat_id: chat,
      text: "Когда и что запланировать? Например, «Завтра в 18:30 забрать Лёву», «Завтра с 22 до 8 смена» или «Завтра весь день за городом».",
      reply_markup: { force_reply: true },
    });
  const clash = conflictText(f, v, [0]);
  const msg = await api.sendMessage({
    chat_id: chat,
    text:
      f.name +
      " · " +
      v.day +
      " · " +
      timeLabel(v) +
      "\n" +
      v.title +
      (clash ? "\n⚠️ На это время уже есть планы\n" + clash : "") +
      "\nДобавить в календарь?",
    reply_markup: {
      inline_keyboard: [
        [
          { text: "Добавить", callback_data: "save:" + f.id },
          { text: "Отмена", callback_data: "skip:" + f.id },
        ],
      ],
    },
  });
  await kv.set(
    "draft:" + chat + ":" + msg.message_id,
    { uid: user.id, family: f.id, v },
    { ttl: 900 },
  );
}
export async function offerVoice(f, message) {
  const key = await kv.get("speech:deepgram");
  check(
    message.voice.duration <= 30 &&
      (message.voice.file_size ?? 0) <= (key ? 2000000 : 512000),
    "Отправьте голосовое до 30 секунд.",
  );
  if (!key) {
    const { code } = await db.get(
      "SELECT lower(hex(randomblob(16))) AS code",
      {},
    );
    await kv.set(
      "audio:" + message.from.id + ":" + code,
      { family: f.id, file: message.voice.file_id },
      { ttl: 900 },
    );
    return api.sendMessage({
      chat_id: message.chat.id,
      text:
        f.name +
        " · Голосовой план\nОткройте запись в течение 15 минут. Распознавание пройдёт на устройстве. Перед сохранением проверьте время и текст.",
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "Разобрать голосовое",
              url: appURL + "=voice_" + f.id + "_" + code,
            },
          ],
        ],
      },
    });
  }
  const msg = await api.sendMessage({
    chat_id: message.chat.id,
    text: "Передать эту запись в Deepgram для распознавания? Текст можно проверить до добавления.",
    reply_markup: {
      inline_keyboard: [
        [
          { text: "Распознать", callback_data: "speech:" + f.id },
          { text: "Отмена", callback_data: "skip:" + f.id },
        ],
      ],
    },
  });
  await kv.set(
    "draft:" + message.chat.id + ":" + msg.message_id,
    { uid: message.from.id, family: f.id, file: message.voice.file_id },
    { ttl: 900 },
  );
}
export async function speech(d, f, chat, user) {
  const key = await kv.get("speech:deepgram");
  check(key && d.file);
  const count = await kv.incr(
    "voice:" + user.id + ":" + Math.floor(Date.now() / (60 * minute)),
    1,
    { ttl: 3700 },
  );
  check(count <= 10, "До 10 записей в час");
  const body = await api.getFileContent(d.file);
  const res = await fetch(
    "https://api.deepgram.com/v1/listen?model=nova-3&language=ru&smart_format=true",
    {
      method: "POST",
      headers: { Authorization: "Token " + key, "Content-Type": "audio/ogg" },
      body,
    },
  );
  check(res.ok, "Не получилось распознать запись");
  const text = (await res.json()).results?.channels?.[0]?.alternatives?.[0]
    ?.transcript;
  check(text, "Не удалось разобрать запись");
  await draft(f, chat, user, text);
}
export async function verifyChat(f, chat, user) {
  const me = authorize(f, user);
  check(chat.type === "private" && chat.id === user.id);
  return me;
}

import { conflictText, canClaim } from "../lib/responsibility.js";
import { api, kv, EndpointError } from "sdk";
import { load, persist } from "../lib/store.js";
import { verifyChat, speech } from "../lib/chat.js";
import { edit, check } from "../lib/core.js";
import { card, notify } from "../lib/telegram.js";
export default async function (q) {
  const user = q.from,
    chat = q.message?.chat;
  const answer = (text) =>
    api.answerCallbackQuery({ callback_query_id: q.id, text });
  if (chat?.type !== "private" || chat.id !== user.id || !q.data)
    return answer("Откройте планер");
  const [raw, id, version, family, rev] = q.data.split(":");
  const action = raw === "accept" ? "claim" : raw;
  const mid = q.message.message_id;
  let answered = false;
  try {
    if (["save", "skip", "speech"].includes(action)) {
      const key = "draft:" + chat.id + ":" + mid;
      const d = await kv.get(key);
      check(
        d && d.uid === user.id && d.family === +id,
        "Черновик чужой или устарел",
      );
      const f = await load(+id),
        me = await verifyChat(f, chat, user);
      check(
        await kv.add(key + ":working", true, { ttl: 60 }),
        "Уже обработано",
      );
      try {
        let event;
        if (action === "save") {
          check(d.v);
          event = edit(f, { ...d.v, action: "save" }, me);
          await persist(f);
        }
        await kv.delete(key);
        answered = true;
        await answer(
          action === "speech" ? "Распознаю…" : event ? "Записано" : "Отменено",
        );
        if (event) {
          await api
            .editMessageText({
              ...card(f, event, "Записано · ", me),
              chat_id: user.id,
              message_id: mid,
            })
            .catch(() => {});
          await notify({ f, event, me }, "save");
        } else {
          await api.editMessageText({
            chat_id: chat.id,
            message_id: mid,
            text:
              action === "skip" ? "Отменено" : "Запрос на распознавание принят",
          });
          if (action === "speech") await speech(d, f, chat.id, user);
        }
      } finally {
        await kv.delete(key + ":working");
      }
      return;
    }
    const answers = {
      hear: "Вы в курсе",
      claim: "Договорились с первого раза!",
      decline: "Вы отказались",
      release: "Дело снова свободно",
    };
    check(Object.hasOwn(answers, action));
    const f = await load(+family),
      me = await verifyChat(f, chat, user);
    check(f.id === +family);
    if (action === "claim") {
      const current = f.events.find((item) => item.id === +id);
      if (
        current?.version === +version &&
        canClaim(current, me) &&
        conflictText(f, current, [me]) &&
        !(raw === "accept" && +rev === f.rev)
      ) {
        await api.editMessageText({
          ...card(f, current, "", me),
          chat_id: user.id,
          message_id: mid,
        });
        return answer(
          "Есть пересечение. Проверьте время и подтвердите ещё раз.",
        );
      }
    }
    const event = edit(
      f,
      { action, id: +id, version: +version, once: true },
      me,
    );
    await persist(f);
    answered = true;
    await answer(answers[action]);
    await api
      .editMessageText({
        ...card(f, event, "", me),
        chat_id: user.id,
        message_id: mid,
      })
      .catch(() => {});
    if (action !== "hear") await notify({ f, event, me }, action);
  } catch (err) {
    const text =
      err instanceof EndpointError
        ? err.message
        : "Не получилось. Проверьте календарь.";
    if (!answered) return answer(text);
    if (action === "speech") await api.sendMessage({ chat_id: chat.id, text });
  }
}

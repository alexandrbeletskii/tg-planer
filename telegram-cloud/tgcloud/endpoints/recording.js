import { api, kv } from "sdk";
import { check } from "../lib/core.js";
import { load, authorize } from "../lib/store.js";

// The isolate does not require Node Buffer or browser btoa.
function base64(bytes) {
  const abc =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const x = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      abc[x >>> 18] +
      abc[(x >>> 12) & 63] +
      (i + 1 < bytes.length ? abc[(x >>> 6) & 63] : "=") +
      (i + 2 < bytes.length ? abc[x & 63] : "=");
  }
  return out;
}
export default async function recording({ code }, ctx) {
  const u = ctx.initData.user;
  check(
    Number.isSafeInteger(u?.id) &&
      typeof code === "string" &&
      /^[a-f0-9]{32}$/.test(code),
  );
  const key = "audio:" + u.id + ":" + code;
  const ref = await kv.get(key);
  check(
    ref,
    "Запись доступна только автору в течение 15 минут. Отправьте голосовое заново.",
  );
  const f = await load(ref.family);
  authorize(f, u);
  const audio = await api.getFileContent(ref.file);
  check(
    audio.length > 0 && audio.length <= 512000,
    "Нужно более короткое голосовое",
  );
  return { family: f.id, audio: base64(audio) };
}

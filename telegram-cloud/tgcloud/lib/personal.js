import { api, kv } from "sdk";
export const enabled = async (uid) => (await kv.get("pm:" + uid)) === "on";
export async function setEnabled(uid, on) {
  await kv.set("pm:" + uid, on ? "on" : "off");
}
export async function deliver(uid, payload) {
  if (!Number.isSafeInteger(uid) || uid <= 0 || !(await enabled(uid))) return;
  try {
    await api.sendMessage({ ...payload, chat_id: uid });
  } catch (err) {
    if (err.code === 403) {
      await setEnabled(uid, false);
      return;
    }
    throw err;
  }
}

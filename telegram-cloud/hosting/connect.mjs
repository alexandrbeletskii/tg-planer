import { readFile } from "node:fs/promises";
const { BOT_TOKEN, HOOK_SECRET } = JSON.parse(
  await readFile(process.argv[2], "utf8"),
);
const u = new URL(process.argv[3]);
if (
  u.protocol !== "https:" ||
  !u.hostname.startsWith("first-time-hearing-planner.") ||
  !u.hostname.endsWith(".workers.dev") ||
  u.pathname !== "/"
)
  throw Error("Unexpected domain");
const site = u.origin;
async function api(name, input = {}) {
  let data;
  try {
    const r = await fetch(
      "https://api.telegram.org/bot" + BOT_TOKEN + "/" + name,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(20000),
      },
    );
    data = await r.json();
  } catch {
    throw Error("Telegram connection failed: " + name);
  }
  if (!data.ok) throw Error(name + " failed: " + data.error_code);
  return data.result;
}
const me = await api("getMe");
if (me.username.toLowerCase() !== "firsttimehearingbot")
  throw Error("Unexpected bot");
const hook = await api("getWebhookInfo");
if (hook.url && hook.url !== site + "/hook")
  throw Error("A different webhook is connected");
const opts = { method: "POST", body: "{}" };
if ((await fetch(site + "/api/planner", opts)).status !== 401)
  throw Error("Cannot verify authentication");
if ((await fetch(site + "/hook", opts)).status !== 403)
  throw Error("Cannot verify webhook");
if (
  (
    await fetch(site + "/hook", {
      ...opts,
      headers: { "X-Telegram-Bot-Api-Secret-Token": HOOK_SECRET },
    })
  ).status !== 200
)
  throw Error("Worker invocation failed");
await api("setWebhook", {
  url: site + "/hook",
  secret_token: HOOK_SECRET,
  allowed_updates: ["message", "callback_query"],
  drop_pending_updates: false,
  max_connections: 5,
});
await api("setChatMenuButton", {
  menu_button: {
    type: "web_app",
    text: "Календарь",
    web_app: { url: site + "/" },
  },
});
await api("setMyCommands", {
  commands: [
    { command: "start", description: "Открыть планер и включить напоминания" },
    { command: "plan", description: "Добавить событие" },
    { command: "help", description: "Как пользоваться планером" },
    { command: "stop", description: "Отключить личные уведомления" },
  ],
});
const check = await api("getWebhookInfo");
const menu = await api("getChatMenuButton");
console.log({
  bot: me.username,
  webhook: check.url === site + "/hook",
  pending: check.pending_update_count,
  menu: menu.web_app?.url === site + "/",
  error: check.last_error_message?.slice(0, 140),
});

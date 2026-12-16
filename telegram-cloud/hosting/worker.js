import { DurableObject } from "cloudflare:workers";
import { scope, EndpointError, api, kv } from "./sdk.js";
import planner from "../tgcloud/endpoints/planner.js";
import recording from "../tgcloud/endpoints/recording.js";
import message from "../tgcloud/handlers/message.js";
import callback from "../tgcloud/handlers/callback_query.js";
import reminder from "../tgcloud/tasks/remind.js";

const enc = new TextEncoder();
const response = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function hmac(key) {
  return crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
async function authenticate(data, token) {
  if (!data || data.length > 12000 || !token) return;
  const fields = new URLSearchParams(data);
  const hash = fields.get("hash");
  if (
    !/^[0-9a-f]{64}$/.test(hash) ||
    new Set(fields.keys()).size !== Array.from(fields.keys()).length
  )
    return;
  fields.delete("hash");
  fields.sort();
  const check = Array.from(fields, ([k, v]) => k + "=" + v).join("\n");
  const key = await crypto.subtle.sign(
    "HMAC",
    await hmac(enc.encode("WebAppData")),
    enc.encode(token),
  );
  const valid = await crypto.subtle.verify(
    "HMAC",
    await hmac(key),
    Uint8Array.from(hash.match(/../g), (v) => parseInt(v, 16)),
    enc.encode(check),
  );
  if (!valid) return;
  const age = Date.now() / 1000 - Number(fields.get("auth_date"));
  if (!(age >= -60 && age < 86400)) return;
  const u = JSON.parse(fields.get("user"));
  return Number.isSafeInteger(u?.id) && u.id > 0 ? u : null;
}
async function assets(req, env, path) {
  const script = path === "/vosk.js",
    n = script ? 2 : 12;
  const stream = new ReadableStream({
    async start(ctrl) {
      try {
        for (let i = 0; i < n; i++) {
          const part = await env.ASSETS.fetch(
            new URL(path + ".p" + i, req.url),
          );
          if (!part.ok) throw Error("missing part");
          for await (const chunk of part.body) ctrl.enqueue(chunk);
        }
        ctrl.close();
      } catch (e) {
        ctrl.error(e);
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": script ? "application/javascript" : "application/gzip",
      "Cache-Control": "public,max-age=86400",
    },
  });
}
export default {
  async fetch(req, env) {
    const url = new URL(req.url),
      path = url.pathname;
    if (path === "/vosk.js" || path === "/ru-022.tar.gz")
      return assets(req, env, path);
    if (
      url.protocol !== "https:" &&
      !["localhost", "127.0.0.1"].includes(url.hostname)
    )
      return response({}, 403);
    if (req.method !== "POST") return response({}, 405);
    if (!env.BOT_TOKEN || !env.HOOK_SECRET)
      return response({ message: "Бот ещё не подключён" }, 503);
    let user;
    const hook = path === "/hook";
    if (hook) {
      if (
        req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.HOOK_SECRET
      )
        return response({}, 403);
    } else {
      if (!["/api/planner", "/api/recording"].includes(path))
        return response({}, 404);
      user = await authenticate(
        req.headers.get("X-Telegram-Init-Data"),
        env.BOT_TOKEN,
      );
      if (!user)
        return response(
          { message: "Откройте планер заново из чата с ботом." },
          401,
        );
    }
    const body = await req.text();
    if (body.length > (hook ? 128000 : 8192)) return response({}, 413);
    let input;
    try {
      input = JSON.parse(body);
    } catch {
      return response({}, 400);
    }
    if (!input || Array.isArray(input) || typeof input !== "object")
      return response({}, 400);
    const stub = env.PLANNER.getByName("calendar");
    return stub.fetch(url.origin + path, {
      method: "POST",
      body: JSON.stringify({ user, input }),
    });
  },
};
export class Planner extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec(
      "CREATE TABLE IF NOT EXISTS families(id INTEGER PRIMARY KEY AUTOINCREMENT,rev INTEGER NOT NULL,users TEXT NOT NULL,body TEXT NOT NULL,due INTEGER)",
    );
    sql.exec("CREATE INDEX IF NOT EXISTS next_due ON families(due)");
    sql.exec(
      "CREATE TABLE IF NOT EXISTS entries(k TEXT PRIMARY KEY,data TEXT NOT NULL,expiry INTEGER NOT NULL)",
    );
    sql.exec("CREATE INDEX IF NOT EXISTS expiry_index ON entries(expiry)");
  }
  async run(site, fn) {
    const storage = this.ctx.storage,
      sql = storage.sql;
    const context = { storage, site, token: this.env.BOT_TOKEN };
    return scope.run(context, async () => {
      try {
        return await fn();
      } finally {
        sql.exec("DELETE FROM entries WHERE expiry<=?", Date.now());
        const at = sql.exec("SELECT min(due) AS due FROM families").one().due;
        const expiry = sql
          .exec(
            "SELECT min(expiry) AS next FROM entries WHERE expiry<9007199254740991",
          )
          .one().next;
        const next = Math.min(at ?? Infinity, expiry ?? Infinity);
        if (Number.isFinite(next)) {
          const target = next <= Date.now() ? Date.now() + 15000 : next;
          const old = await storage.getAlarm();
          if (old === null || old > target) await storage.setAlarm(target);
        }
      }
    });
  }
  async fetch(req) {
    const url = new URL(req.url),
      { user, input } = await req.json();
    try {
      return await this.run(url.origin, async () => {
        if (url.pathname === "/hook") {
          if ((await kv.get("site")) !== url.origin)
            await kv.set("site", url.origin);
          const key = "update:" + input.update_id;
          if (
            !Number.isSafeInteger(input.update_id) ||
            !(await kv.add(key, true, { ttl: 86400 }))
          )
            return response({});
          const msg = input.message;
          if (msg?.chat.type === "private" && msg.from?.id === msg.chat.id) {
            const join = msg.text?.match(/^\/start join_(\d+_[a-f0-9]{32})$/);
            if (join) {
              await kv.add("pm:" + msg.from.id, "on");
              await api.sendMessage({
                chat_id: msg.chat.id,
                text: "Вас пригласили в семейный календарь. Проверьте название семьи и подтвердите вступление.",
                reply_markup: {
                  inline_keyboard: [
                    [
                      {
                        text: "Открыть приглашение",
                        web_app: {
                          url: url.origin + "/?startapp=join_" + join[1],
                        },
                      },
                    ],
                  ],
                },
              });
            } else await message(msg);
          } else if (input.callback_query) await callback(input.callback_query);
          return response({});
        }
        if ((await kv.get("site")) !== url.origin)
          await kv.set("site", url.origin);
        const handler = url.pathname === "/api/recording" ? recording : planner;
        return response(await handler(input, { initData: { user } }));
      });
    } catch (err) {
      if (err instanceof EndpointError)
        return response({ message: err.message }, 400);
      return response(
        { message: "Ошибка сервера. Откройте календарь заново." },
        500,
      );
    }
  }
  async alarm() {
    return this.run(this.env.SITE, async () => {
      scope.getStore().site = this.env.SITE || (await kv.get("site"));
      if (scope.getStore().site) await reminder();
    });
  }
}
